import { exclusive } from "../dataLock";
import { sheetNumber } from "../sheetCell";
import { normalizeStore } from "../officeStore";
import { formatPhone } from "../phone";
import { statusAfterShipping } from "../shipRules";
import {
  changedCells,
  commitAtomic,
  pgMode,
  deleteWhere,
  prefetchTables,
  readTable,
  rowAs, rowToRecord,
  SHEET_TABS,
  updateWhere,
  type WriteOp,
} from "../sheets";
import { generateId } from "../id";
import { planItemSave } from "../orderEdit";
import { toIsoDate, toIsoDateTime } from "../sheetDate";
import { MONEY_EPSILON, ORDER_STATUSES, gradeForVariety, type FlowerType, type OrderStatus } from "../constants";
import { spreadByInvoice, type FarmMoney } from "../orderMoney";
import { cleanDirection } from "../direction";
import { cleanOrderKind } from "../orderKind";
import { invoiceFieldsOnSent } from "../paymentStage";
import type { Order, OrderItem, OrderWithItems } from "../types";

/** Пустая ячейка = «нет». Отмеченной считается только явная TRUE/ДА/1. */
function toFlag(value: string | undefined): boolean {
  const v = (value ?? "").toString().trim().toUpperCase();
  return v === "TRUE" || v === "ДА" || v === "1" || v === "YES";
}

/**
 * Даты заявки приводятся к нормальному виду ПРИ ЧТЕНИИ — грабли 1.9-bis.
 *
 * Таблица отдаёт то, что отображается: у ячейки с числовым форматом дата
 * доставки приходит как «46274», а `new Date("46274")` — это 1 января 46274
 * года. Ровно это и показала страница заявки. Чинить в местах использования
 * бесполезно: их полтора десятка, и следующее забудут.
 *
 * Если дату разобрать не удалось, поле остаётся пустым: «даты нет» честнее
 * выдуманной, а по пустому полю сразу видно, что с ячейкой что-то не так.
 */
export function toOrder(record: Record<string, string>): Order {
  return {
    orderId: record.OrderID,
    // Дата оформления не должна теряться совсем: по ней заявка попадает в
    // списки и периоды. Если разобрать не вышло — оставляем как записано.
    createdAt: toIsoDateTime(record.CreatedAt) || record.CreatedAt || "",
    managerEmail: (record.ManagerEmail || "").toLowerCase(),
    clientName: record.ClientName || "",
    clientPhone: record.ClientPhone || "",
    deliveryDate: toIsoDate(record.DeliveryDate),
    status: (record.Status || ORDER_STATUSES.NEW) as OrderStatus,
    notes: record.Notes || "",
    managerConfirmed: toFlag(record.ManagerConfirmed),
    managerConfirmedAt: toIsoDateTime(record.ManagerConfirmedAt),
    paid: toFlag(record.Paid),
    paidAt: toIsoDateTime(record.PaidAt),
    paymentMethod: record.PaymentMethod || "",
    accountantEmail: (record.AccountantEmail || "").toLowerCase(),
    paidAmount: toMoney(record.PaidAmount),
    paidRoseFarm: toMoney(record.PaidRoseFarm),
    paidEsentai: toMoney(record.PaidEsentai),
    promisedAt: toIsoDate(record.PromisedAt),
    collectionNote: record.CollectionNote || "",
    clientId: record.ClientID || "",
    retail: (record.Retail || "").trim(),
    // Неизвестное значение превращается в пустое: направление — закрытый
    // список, и опечатка в ячейке не должна заводить новое «направление»
    // на одну заявку (грабли 1.10 — ошибка закрывает, а не открывает).
    direction: cleanDirection(record.Direction),
    kind: cleanOrderKind(record.Kind),
    invoiceSentAt: toIsoDateTime(record.InvoiceSentAt),
    invoiceNote: (record.InvoiceNote || "").trim(),
    realization1c: (record.Realization1C || "").trim(),
    store: normalizeStore(record.Store),
    kaspiPhone: (record.KaspiPhone || "").trim(),
  };
}

/** «1 200,50» и «1200.5» — одно и то же число. Пустая ячейка — ноль (`sheetNumber`). */
const toMoney = (value: string | undefined): number => sheetNumber(value);

export function toOrderItem(record: Record<string, string>): OrderItem {
  return {
    orderId: record.OrderID,
    itemId: record.ItemID,
    flowerType: (record.FlowerType || "rose") as FlowerType,
    variety: record.Variety || "",
    grade: record.Grade || "",
    quantity: sheetNumber(record.Quantity),
    unitPrice: sheetNumber(record.UnitPrice),
    shippedQuantity: sheetNumber(record.ShippedQuantity),
    ...(sheetNumber(record.PriceRub) > 0 ? { priceRub: sheetNumber(record.PriceRub) } : {}),
    ...(sheetNumber(record.AskedQuantity) > 0 ? { askedQuantity: sheetNumber(record.AskedQuantity) } : {}),
    ...((record.StockNote || "").trim() ? { stockNote: (record.StockNote || "").trim() } : {}),
  };
}

export interface NewOrderItemInput {
  flowerType: FlowerType;
  variety: string;
  grade: string;
  quantity: number;
  unitPrice: number;
  /** Цена в рублях — только у отгрузки в РФ, которую заводит склад. */
  priceRub?: number;
}

export interface NewOrderInput {
  managerEmail: string;
  /** Заявка сразу согласована с клиентом — подтверждение ставится при записи. */
  confirmed?: boolean;
  /** Как клиент будет платить — ставит менеджер; пусто — не знает. */
  paymentMethod?: string;
  /**
   * Направление розницы, если заявка в наш магазин. Пишется снимком: карточку
   * магазина потом могут перевести в другое направление или закрыть, а старая
   * заявка обязана остаться такой, какой была, — по ней считают деньги.
   */
  retail?: string;
  /**
   * Направление оптовой отгрузки из закрытого списка. Ставит только РОП:
   * заявка в регион — его работа.
   */
  direction?: string;
  /**
   * Вид заявки. Пусто — обычная продажа; «region» — оптовый объём на город,
   * и тогда клиента нет вовсе.
   */
  kind?: string;
  /**
   * Клиент из базы — заявка без карточки не заводится. Единственное исключение
   * — городская оптовая заявка: там контрагента нет по замыслу.
   */
  clientId: string;
  /** Снимок имени на момент заявки: точка может переименоваться. */
  clientName: string;
  clientPhone: string;
  deliveryDate: string;
  notes?: string;
  /** Склад отгрузки: пусто — основной, «office» — подсклад «Офис». */
  store?: string;
  items: NewOrderItemInput[];
}

/**
 * Условия оплаты клиентов: ClientID → «Отсрочка 7 дней».
 *
 * Нужны правилу «можно ли отгрузить до оплаты» (`orderReady.ts`): клиенту с
 * отсрочкой или «по факту» цветок уезжает раньше денег — так договорились.
 * Не прочиталось — пустая карта: без условий отгрузка ждёт оплату, то есть
 * сбой закрывает, а не открывает (грабли 1.10).
 */
const toTerms = (r: Record<string, string>) => ({ clientId: r.ClientID || "", terms: (r.PaymentTerms || "").trim() });
async function readClientTerms(): Promise<Map<string, string>> {
  try {
    const table = await readTable(SHEET_TABS.CLIENTS);
    const out = new Map<string, string>();
    for (const row of table.rows) {
      const r = rowAs(SHEET_TABS.CLIENTS, row, toTerms);
      if (r.clientId) out.set(r.clientId, r.terms);
    }
    return out;
  } catch {
    return new Map();
  }
}

// Собранный список держится, пока не изменилась ни одна из трёх вкладок (на базе прочитанная вкладка — один и тот же объект
// до первой правки). Отдаётся копия массива: сортировать и фильтровать можно, менять поля самих заявок — нет (`rowAs`).
let assembled: { orders: object; items: object; clients: object; list: OrderWithItems[] } | null = null;

export async function listOrdersWithItems(): Promise<OrderWithItems[]> {
  // Три вкладки — одним запросом к Google: лимит чтений у всех сотрудников
  // общий (один доступ на всю компанию), а заявки читает почти каждая страница.
  await prefetchTables([SHEET_TABS.ORDERS, SHEET_TABS.ORDER_ITEMS, SHEET_TABS.CLIENTS]);
  const [ordersTable, itemsTable, termsByClient, clientsTable] = await Promise.all([
    readTable(SHEET_TABS.ORDERS),
    readTable(SHEET_TABS.ORDER_ITEMS),
    readClientTerms(),
    pgMode() ? readTable(SHEET_TABS.CLIENTS) : Promise.resolve(null),
  ]);
  if (clientsTable && assembled && assembled.orders === ordersTable && assembled.items === itemsTable && assembled.clients === clientsTable) return assembled.list.slice();

  const orders = ordersTable.rows.map((row) => rowAs(SHEET_TABS.ORDERS, row, toOrder));
  const items = itemsTable.rows.map((row) => rowAs(SHEET_TABS.ORDER_ITEMS, row, toOrderItem));

  // Позиции раскладываются по заявкам через словарь, а не поиском для каждой
  // заявки: на тысячах заявок перебор «каждая с каждой» стоил бы секунд.
  const itemsByOrder = new Map<string, OrderItem[]>();
  for (const i of items) {
    const list = itemsByOrder.get(i.orderId);
    if (list) list.push(i);
    else itemsByOrder.set(i.orderId, [i]);
  }

  const list = orders
    .map((order) => {
      const orderItems = itemsByOrder.get(order.orderId) ?? [];
      const totalAmount = orderItems.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
      // Заявки, оплаченные ДО появления частичной оплаты, несут только галочку —
      // колонка PaidAmount у них пустая. Считаем их оплаченными целиком, иначе
      // после обновления вся прошлая выручка разом уехала бы в долги.
      const paidAmount =
        order.paidAmount > 0 ? order.paidAmount : order.paid ? totalAmount : 0;
      return {
        ...order,
        paidAmount,
        items: orderItems,
        totalAmount,
        clientPaymentTerms: termsByClient.get(order.clientId) ?? "",
      };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  if (clientsTable) {
    if (process.env.DB_FREEZE) list.forEach((o) => (Object.freeze(o.items), Object.freeze(o)));
    assembled = { orders: ordersTable, items: itemsTable, clients: clientsTable, list };
  }
  return list.slice();
}

export async function getOrderById(orderId: string): Promise<OrderWithItems | null> {
  const all = await listOrdersWithItems();
  return all.find((o) => o.orderId === orderId) ?? null;
}

/**
 * Строки новой заявки — шапка и позиции — без записи. Нужны отдельно, чтобы
 * новую заявку можно было положить в ОДИН атомарный запрос вместе с другими
 * правками (перемещение в магазин: клиентская заявка уменьшается, заявка
 * магазину появляется — целиком или никак).
 */
export function buildNewOrder(
  input: NewOrderInput,
  orderId: string = generateId("ORD"),
  createdAt: string = new Date().toISOString()
): { orderId: string; orderRecord: Record<string, unknown>; itemRecords: Record<string, unknown>[] } {
  const orderRecord = {
    OrderID: orderId,
    CreatedAt: createdAt,
    ManagerEmail: input.managerEmail,
    ClientName: input.clientName,
    ClientPhone: formatPhone(input.clientPhone),
    DeliveryDate: input.deliveryDate,
    Status: ORDER_STATUSES.NEW,
    Notes: input.notes ?? "",
    // Подтверждение можно поставить сразу при оформлении: по живой базе
    // медиана между оформлением и отдельной галочкой — ноль часов, то есть
    // менеджер всегда жал её следом. Шаг остаётся для заявок, которые ещё
    // не согласованы с клиентом.
    ManagerConfirmed: input.confirmed ? "TRUE" : "FALSE",
    ManagerConfirmedAt: input.confirmed ? createdAt : "",
    Paid: "FALSE",
    PaidAt: "",
    PaymentMethod: input.paymentMethod || "",
    AccountantEmail: "",
    PaidAmount: 0,
    PromisedAt: "",
    CollectionNote: "",
    ClientID: input.clientId,
    PaidRoseFarm: 0,
    PaidEsentai: 0,
    Retail: input.retail || "",
    Direction: input.direction || "",
    Kind: input.kind || "",
    InvoiceSentAt: "",
    InvoiceNote: "",
    Store: normalizeStore(input.store),
  };

  const itemRecords = input.items.map((item, idx) => ({
    OrderID: orderId,
    ItemID: `${orderId}-I${idx + 1}`,
    FlowerType: item.flowerType,
    Variety: item.variety,
    Grade: gradeForVariety(item.flowerType, item.variety, item.grade),
    Quantity: item.quantity,
    UnitPrice: item.unitPrice,
    ShippedQuantity: 0,
    PriceRub: item.priceRub && item.priceRub > 0 ? item.priceRub : "",
  }));
  return { orderId, orderRecord, itemRecords };
}

export async function createOrder(input: NewOrderInput): Promise<string> {
  const { orderId, orderRecord, itemRecords } = buildNewOrder(input);
  // Шапка и позиции — одной атомарной записью: раньше это были два запроса, и
  // при отказе Google на втором в базе оставалась заявка без единой позиции.
  await commitAtomic([
    { kind: "append", tab: SHEET_TABS.ORDERS, records: [orderRecord] },
    { kind: "append", tab: SHEET_TABS.ORDER_ITEMS, records: itemRecords },
  ]);

  // ЗАЯВКА В ПРАЙС НЕ ПИШЕТ. Раньше писала: каждая цена из заявки уезжала во
  // вкладку PriceHistory «для аналитики динамики цен». На деле PriceHistory —
  // это и есть прайс-лист, а цена по конкретному сорту перебивает строку «Все
  // сорта». Получалось так: РОП поставил розу 60 см по 300, менеджер один раз
  // договорился с крупным клиентом на 240 — и с этой секунды 240 подставляется
  // всем менеджерам как обычная цена, у РОПа на странице прайса тоже 240, а
  // бенчмарк «отклонение от прайса» сравнивает факт с ценой, которую сама же
  // заявка и записала, и всегда показывает нулевую скидку. Прайс полз бы вниз
  // сам, а отчёт, ради которого владелец просил бенчмарк, ничего бы не заметил.
  //
  // Прайс задаёт РОП, и только через `savePricesAction` (requirePricer).
  // Фактические цены сделок и так лежат в OrderItems — аналитика считает
  // отклонение по ним, отдельная запись для этого не нужна.

  return orderId;
}

export async function updateOrderStatus(orderId: string, status: OrderStatus): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({ Status: status })
  );
}

export async function updateOrderNotes(orderId: string, notes: string): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({ Notes: notes })
  );
}

/**
 * Записывает, сколько денег по заявке получено.
 *
 * Флаг `Paid` («вторая зелёная галочка») здесь не вводится руками, а СЧИТАЕТСЯ
 * из суммы: оплачено целиком — значит внесено не меньше суммы заявки. Так два
 * поля не могут разойтись, а разошедшись, они дали бы худший из возможных
 * споров: галочка стоит, а денег нет.
 *
 * Допуск в одну тенге — из-за округления при пересчёте заявки: без него заявка
 * зависла бы в долгах из-за копейки.
 */
export async function setOrderPayment(
  orderId: string,
  paidAmount: number,
  totalAmount: number,
  accountantEmail: string,
  paymentMethod = "",
  /**
   * Счёт по компаниям — чтобы разложить внесённую сумму по ТОО. Пустой список
   * значит «разбивки нет»: колонки компаний тогда не трогаем.
   */
  invoice: FarmMoney[] = []
): Promise<boolean> {
  const amount = Math.max(0, Math.round(paidAmount * 100) / 100);
  const spread = spreadByInvoice(amount, invoice);
  return writePayment(orderId, {
    amount,
    totalAmount,
    accountantEmail,
    paymentMethod,
    byField: fieldAmounts(invoice, spread),
  });
}

/**
 * Оплата ПО КОМПАНИЯМ: бухгалтер отмечает Rose Farm и Есентай по отдельности.
 *
 * Общая сумма здесь не вводится, а складывается из частей — иначе два поля
 * разошлись бы, и «получено всего» перестало бы отвечать за себя. Флаг
 * «оплачено целиком» по-прежнему считается из итога.
 */
export async function setOrderPaymentByFarm(
  orderId: string,
  byFarm: Record<string, number>,
  invoice: FarmMoney[],
  totalAmount: number,
  accountantEmail: string,
  paymentMethod = ""
): Promise<boolean> {
  const byField: Partial<Record<FarmMoney["field"], number>> = {};
  let amount = 0;
  for (const row of invoice) {
    const value = Math.max(0, Math.round((Number(byFarm[row.farm]) || 0) * 100) / 100);
    byField[row.field] = value;
    amount += value;
  }
  amount = Math.round(amount * 100) / 100;
  return writePayment(orderId, { amount, totalAmount, accountantEmail, paymentMethod, byField });
}

/**
 * Итог оплаты после отдельного платежа (журнал Payments).
 *
 * `paidAt` — день ПЕРВОГО поступления по журналу: платёж вносят и задним
 * числом, и тогда «когда пришли деньги» должно быть днём денег, а не днём,
 * когда бухгалтер добралась до заявки.
 */
export async function setOrderPaidTotals(
  orderId: string,
  input: {
    amount: number;
    totalAmount: number;
    accountantEmail: string;
    paymentMethod: string;
    byField: Partial<Record<FarmMoney["field"], number>>;
    paidAt: string;
  }
): Promise<boolean> {
  return writePayment(orderId, input);
}

/** Общая часть всех записей оплаты: итог, флаг, дата, способ, кто внёс. */
async function writePayment(
  orderId: string,
  input: {
    amount: number;
    totalAmount: number;
    accountantEmail: string;
    paymentMethod: string;
    byField: Partial<Record<FarmMoney["field"], number>>;
    /** Явный день первого поступления; не задан — прежний или сегодня. */
    paidAt?: string;
  }
): Promise<boolean> {
  const { amount, totalAmount, accountantEmail, paymentMethod, byField } = input;
  const fully = amount > 0 && amount >= totalAmount - MONEY_EPSILON;

  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    (record) => ({
      PaidAmount: amount,
      ...(byField.paidRoseFarm !== undefined ? { PaidRoseFarm: byField.paidRoseFarm } : {}),
      ...(byField.paidEsentai !== undefined ? { PaidEsentai: byField.paidEsentai } : {}),
      Paid: fully ? "TRUE" : "FALSE",
      // Дату первой оплаты не перетираем: она отвечает на вопрос «когда пришли
      // деньги», а не «когда бухгалтер последний раз трогала строку».
      PaidAt:
        amount > 0
          ? input.paidAt !== undefined
            ? input.paidAt
            : (record.PaidAt || "").trim() || new Date().toISOString()
          : "",
      // Способ оплаты ставит и менеджер, когда оформляет заявку («клиент
      // платит наличными»), поэтому снятие оплаты его НЕ стирает: вместе с
      // деньгами пропало бы и то, что знал только менеджер.
      PaymentMethod: paymentMethod || record.PaymentMethod || "",
      AccountantEmail: accountantEmail,
    })
  );
}

/** Разложенную по производствам сумму — в имена колонок заявки. */
function fieldAmounts(
  invoice: FarmMoney[],
  spread: Record<string, number>
): Partial<Record<FarmMoney["field"], number>> {
  const byField: Partial<Record<FarmMoney["field"], number>> = {};
  for (const row of invoice) byField[row.field] = spread[row.farm] ?? 0;
  return byField;
}

/** Оплата целиком или снятие оплаты — частый случай, обёртка над суммой. */
export async function setOrderPaid(
  orderId: string,
  paid: boolean,
  accountantEmail: string,
  paymentMethod = "",
  totalAmount = 0,
  invoice: FarmMoney[] = []
): Promise<boolean> {
  return setOrderPayment(
    orderId,
    paid ? totalAmount : 0,
    totalAmount,
    accountantEmail,
    paymentMethod,
    invoice
  );
}

/** Обещание клиента заплатить и заметка бухгалтера по взысканию. */
export async function setOrderPromise(
  orderId: string,
  promisedAt: string,
  note: string
): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({ PromisedAt: promisedAt, CollectionNote: note })
  );
}

/**
 * Пересчёт позиции заявки — количество и цена.
 *
 * Нужен для рекламации: клиент получил тысячу стеблей, двести пришли с браком,
 * платит за восемьсот. Отгруженное количество при этом НЕ меняется — цветок со
 * склада действительно уехал, и подчищать историю склада ради счёта нельзя.
 */
export async function updateOrderItemAmounts(
  itemId: string,
  quantity: number,
  unitPrice: number
): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDER_ITEMS,
    (record) => record.ItemID === itemId,
    () => ({
      Quantity: Math.max(0, Math.round(quantity)),
      UnitPrice: Math.max(0, Math.round(unitPrice * 100) / 100),
    })
  );
}

/**
 * Правка позиции зав. складом: ростовка, количество и цена.
 *
 * Отдельно от `updateOrderItemAmounts`, потому что у склада меняется ещё и
 * ростовка: заказали шестидесятку, а в холодильнике пятидесятка. Сорт и тип
 * цветка тут не трогаются намеренно — другой сорт это другая договорённость с
 * клиентом, а другой цветок вообще другое производство.
 *
 * Отгруженное количество не меняется: цветок уехал.
 */
export async function updateOrderItemLine(
  itemId: string,
  input: { grade: string; quantity: number; unitPrice: number }
): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDER_ITEMS,
    (record) => record.ItemID === itemId,
    () => ({
      Grade: input.grade,
      Quantity: Math.max(0, Math.round(input.quantity)),
      UnitPrice: Math.max(0, Math.round(input.unitPrice * 100) / 100),
    })
  );
}

/**
 * Правка «шапки» заявки менеджером: дата доставки, телефон, комментарий.
 *
 * Клиент, направление, статус и всё денежное сюда не попадают намеренно: это
 * разные разговоры с разными правилами, и один общий «сохранить что прислали»
 * рано или поздно записал бы в заявку то, чего в форме и не было.
 */
export async function updateOrderHeader(
  orderId: string,
  fields: {
    deliveryDate?: string;
    clientPhone?: string;
    notes?: string;
    /** Замена клиента — только администратор (`clientEditRefusal`). Имя пишется снимком. */
    client?: { clientId: string; clientName: string; retail: string };
  }
): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({
      ...(fields.deliveryDate !== undefined ? { DeliveryDate: fields.deliveryDate } : {}),
      ...(fields.clientPhone !== undefined ? { ClientPhone: formatPhone(fields.clientPhone) } : {}),
      ...(fields.notes !== undefined ? { Notes: fields.notes } : {}),
      ...(fields.client
        ? { ClientID: fields.client.clientId, ClientName: fields.client.clientName, Retail: fields.client.retail }
        : {}),
    })
  );
}

export interface SaveOrderItemInput {
  /** Пусто — новая позиция. */
  itemId: string;
  flowerType: FlowerType;
  variety: string;
  grade: string;
  quantity: number;
  unitPrice: number;
}

/**
 * Записывает новый состав заявки: правит, что осталось, дописывает новое,
 * удаляет убранное.
 *
 * `ShippedQuantity` не трогается никогда — это история склада, а не заявки.
 * Правила, по которым состав вообще разрешено менять (и кому), лежат в
 * `src/lib/orderEdit.ts`; здесь только запись.
 */
async function saveOrderItemsNow(
  orderId: string,
  items: SaveOrderItemInput[]
): Promise<{ updated: number; created: number; deleted: number }> {
  // Свежее чтение: раньше бралось запомненное (до трёх секунд старины), и если
  // склад в эти секунды отгружал, правка возвращала «отгружено» назад.
  const table = await readTable(SHEET_TABS.ORDER_ITEMS, { fresh: true });
  const existing = table.rows
    .map((row, idx) => ({ record: rowToRecord(SHEET_TABS.ORDER_ITEMS, row), rowNumber: table.rowNumbers[idx] }))
    .filter((r) => r.record.OrderID === orderId);

  const rowByItemId = new Map(existing.map((r) => [r.record.ItemID, r]));
  // Что оставить, что завести, что убрать, считает чистая функция под тестом —
  // в том числе потому, что в «оставить» обязаны попасть и ТОЛЬКО ЧТО ВЫДАННЫЕ
  // номера новых позиций. Без этого удаление, идущее следом, снесло бы их сразу
  // после добавления.
  const plan = planItemSave(
    orderId,
    existing.map((r) => r.record.ItemID),
    items
  );
  const keep = new Set(plan.keep);

  const updates: { rowNumber: number; changes: Record<string, unknown> }[] = [];
  const creates: Record<string, unknown>[] = [];
  const newIds = plan.newIds;
  let newIdx = 0;

  for (const item of items) {
    const row = item.itemId ? rowByItemId.get(item.itemId) : undefined;
    const base = {
      OrderID: orderId,
      FlowerType: item.flowerType,
      Variety: item.variety.trim(),
      Grade: gradeForVariety(item.flowerType, item.variety, item.grade),
      Quantity: Math.max(0, Math.round(item.quantity)),
      UnitPrice: Math.max(0, Math.round(item.unitPrice * 100) / 100),
    };
    if (row) {
      // Пишем только изменившиеся ячейки. «Отгружено» не пишем вовсе: заявку
      // правят, склад — нет.
      const changes = changedCells(row.record, base);
      if (Object.keys(changes).length > 0) updates.push({ rowNumber: row.rowNumber, changes });
    } else {
      creates.push({ ...base, ItemID: newIds[newIdx++], ShippedQuantity: 0 });
    }
  }

  // Порядок важен: сначала правки и дописывание, и только потом удаление.
  // Удаление сдвигает строки, и номера, собранные до него, стали бы чужими.
  await commitAtomic([
    ...updates.map((u): WriteOp => ({ kind: "update", tab: SHEET_TABS.ORDER_ITEMS, rowNumber: u.rowNumber, changes: u.changes })),
    { kind: "append", tab: SHEET_TABS.ORDER_ITEMS, records: creates },
  ]);

  const deleted =
    plan.deleted.length > 0
      ? await deleteWhere(
          SHEET_TABS.ORDER_ITEMS,
          (record) => record.OrderID === orderId && !keep.has(record.ItemID)
        )
      : 0;

  return { updated: updates.length, created: creates.length, deleted };
}

/**
 * Отметка «счёт отправлен клиенту». Ставит бухгалтер.
 *
 * Хранится ДАТА, а не галочка: «отправлен» без дня не отвечает на вопрос «когда
 * мы вообще про эти деньги напоминали», а он и есть главный в разговоре с
 * должником. Снятие отметки стирает дату целиком — полуправда «отправляли, но
 * когда, не знаем» хуже честного «не отправляли».
 */
export async function setOrderInvoiceSent(orderId: string, sent: boolean): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    (record) => {
      // Правила (дата не двигается, заметка стирается) живут чистой функцией в
      // paymentStage.ts и покрыты тестом: здесь только запись.
      const next = invoiceFieldsOnSent(sent, { invoiceSentAt: record.InvoiceSentAt });
      return {
        InvoiceSentAt: next.invoiceSentAt,
        ...(next.invoiceNote !== undefined ? { InvoiceNote: next.invoiceNote } : {}),
      };
    }
  );
}

/**
 * Заметка о том, почему счёт ещё не отправлен.
 *
 * Появилась после случая владельца: два счёта не ушли из-за неверных телефонов
 * клиентов, а в списке они ничем не отличались от остальных неотмеченных — и
 * бухгалтеру пришлось вспоминать, какие именно. Заметка отвечает ровно на этот
 * вопрос и живёт ровно до отправки счёта.
 */
export async function setOrderInvoiceNote(orderId: string, note: string): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({ InvoiceNote: note.trim().slice(0, 200) })
  );
}

/**
 * Удаляет заявку вместе с её позициями. Вернуть нельзя — корзины в
 * Google-таблице нет, поэтому КОМУ и ЧТО можно удалять решает
 * `src/lib/orderDelete.ts`, а здесь только запись.
 *
 * Порядок важен: сначала исчезает строка заявки, потом её позиции. Если второй
 * запрос не дойдёт, останутся «осиротевшие» позиции — их никто никогда не
 * прочитает (позиции всегда берутся по номеру существующей заявки), и это куда
 * лучше обратного порядка, при котором в списках повисла бы пустая заявка без
 * единой позиции, и человеку пришлось бы гадать, что с ней случилось.
 */
export async function deleteOrder(orderId: string): Promise<{ orders: number; items: number }> {
  const orders = await deleteWhere(SHEET_TABS.ORDERS, (record) => record.OrderID === orderId);
  const items = await deleteWhere(SHEET_TABS.ORDER_ITEMS, (record) => record.OrderID === orderId);
  return { orders, items };
}

/** Первая «зелёная галочка»: менеджер согласовал заявку с клиентом окончательно. */
export async function setOrderManagerConfirmed(orderId: string, confirmed: boolean): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () =>
      confirmed
        ? { ManagerConfirmed: "TRUE", ManagerConfirmedAt: new Date().toISOString() }
        : { ManagerConfirmed: "FALSE", ManagerConfirmedAt: "" }
  );
}

/** Увеличивает ShippedQuantity у конкретной позиции заявки. Используется при регистрации отгрузки. */
export async function incrementItemShippedQuantity(itemId: string, addQuantity: number): Promise<OrderItem | null> {
  let updatedRecord: Record<string, string> | null = null;
  await updateWhere(
    SHEET_TABS.ORDER_ITEMS,
    (record) => record.ItemID === itemId,
    (record) => {
      const newShipped = sheetNumber(record.ShippedQuantity) + addQuantity;
      updatedRecord = { ...record, ShippedQuantity: String(newShipped) };
      return { ShippedQuantity: newShipped };
    }
  );
  return updatedRecord ? toOrderItem(updatedRecord) : null;
}

/** Пересчитывает статус заявки на основе того, сколько позиций отгружено полностью. */
async function recomputeOrderStatusFromItemsNow(orderId: string): Promise<void> {
  const order = await getOrderById(orderId);
  if (!order) return;
  if (order.status === ORDER_STATUSES.CANCELLED) return;

  const nextStatus = statusAfterShipping(order.status, order.items) as OrderStatus;

  if (nextStatus !== order.status) {
    await updateOrderStatus(orderId, nextStatus);
  }
}

/**
 * Проставляет направление уже оформленной заявке.
 *
 * Нужно потому, что менеджер направление не ставит вовсе: он возит по Алматы,
 * и лишнее поле в его форме — это лишний способ ошибиться. Но заявка в регион
 * иногда всё-таки приходит через него, и тогда РОП помечает её сам, одним
 * нажатием из своего раздела. Без этого его отчёт по регионам был бы неполным,
 * а причину — «менеджер не ту кнопку нажал» — никто бы не нашёл.
 */
export async function setOrderDirection(orderId: string, direction: string): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({ Direction: cleanDirection(direction) })
  );
}

/** Номер реализации 1С — вписывает бухгалтер. */
export async function setOrderRealization(orderId: string, value: string): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({ Realization1C: value })
  );
}

/**
 * Снять деньги, внесённые прямо на заявки-перемещения точки на базаре
 * (`clearPointOrderMoneyAction`, октябрь 2026, бухгалтер: «удалить оплаченные
 * суммы из перемещения» — она вносит их заново отчётом за день). Одним
 * атомарным запросом (грабли 1.16): итог, части по компаниям, флаг и день
 * оплаты у заявок обнуляются, строки журнала платежей этих заявок удаляются.
 * Какие заявки можно трогать, решает вызывающий (`pointMoneyClearRefusal`).
 */
async function clearOrdersPaidNow(orderIds: string[], accountantEmail: string): Promise<number> {
  const ids = new Set(orderIds);
  await prefetchTables([SHEET_TABS.ORDERS, SHEET_TABS.PAYMENTS]);
  const [orders, payments] = await Promise.all([
    readTable(SHEET_TABS.ORDERS, { fresh: true }),
    readTable(SHEET_TABS.PAYMENTS, { fresh: true }),
  ]);
  const ops: WriteOp[] = [];
  let touched = 0;
  orders.rows.forEach((row, i) => {
    const record = rowToRecord(SHEET_TABS.ORDERS, row);
    if (!ids.has(record.OrderID)) return;
    const changes = changedCells(record, {
      PaidAmount: 0,
      PaidRoseFarm: 0,
      PaidEsentai: 0,
      Paid: "FALSE",
      PaidAt: "",
      AccountantEmail: accountantEmail,
    });
    if (Object.keys(changes).length > 0) {
      ops.push({ kind: "update", tab: SHEET_TABS.ORDERS, rowNumber: orders.rowNumbers[i], changes });
      touched++;
    }
  });
  const paymentRows: number[] = [];
  payments.rows.forEach((row, i) => {
    if (ids.has(rowToRecord(SHEET_TABS.PAYMENTS, row).OrderID)) paymentRows.push(payments.rowNumbers[i]);
  });
  if (paymentRows.length > 0) ops.push({ kind: "delete", tab: SHEET_TABS.PAYMENTS, rowNumbers: paymentRows });
  if (ops.length > 0) await commitAtomic(ops);
  return touched;
}

/** Склад отгрузки заявки: пусто — основной, «office» — подсклад «Офис», «astana» — склад Астаны. */
/** Номер Kaspi для счёта по заявке (`orderKaspiPhone.ts`); пусто — убрать. Пишется как текст «8701…». */
export async function setOrderKaspiPhone(orderId: string, phone: string): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({ KaspiPhone: phone })
    // Пишется с пробелами («8 701 555 20 30»): строку из одних цифр таблица приняла бы за число.
  );
}

export async function setOrderStore(orderId: string, store: string): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.ORDERS,
    (record) => record.OrderID === orderId,
    () => ({ Store: normalizeStore(store) })
  );
}

// Чтение, расчёт и запись — под общим замком (`dataLock.ts`): двое одновременно не затирают друг друга.
export async function saveOrderItems(...args: Parameters<typeof saveOrderItemsNow>): ReturnType<typeof saveOrderItemsNow> {
  return exclusive(() => saveOrderItemsNow(...args));
}
export async function recomputeOrderStatusFromItems(...args: Parameters<typeof recomputeOrderStatusFromItemsNow>): ReturnType<typeof recomputeOrderStatusFromItemsNow> {
  return exclusive(() => recomputeOrderStatusFromItemsNow(...args));
}
export async function clearOrdersPaid(...args: Parameters<typeof clearOrdersPaidNow>): ReturnType<typeof clearOrdersPaidNow> {
  return exclusive(() => clearOrdersPaidNow(...args));
}
