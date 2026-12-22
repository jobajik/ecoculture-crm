"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import {
  createOrder,
  getOrderById,
  saveOrderItems,
  setOrderManagerConfirmed,
  setOrderPaidTotals,
  updateOrderHeader,
  type NewOrderInput,
  updateOrderStatus,
} from "@/lib/repo/orders";
import { closeWaOrderDraft } from "@/lib/repo/waOrders";
import { logMoney } from "@/lib/repo/moneyLog";
import { cancelRefusal } from "@/lib/orderRules";
import {
  adminDeleteRefusal,
  adminDeleteSummary,
  describeAdminDeletion,
  describeDeletedOrder,
  type StockChoice,
} from "@/lib/orderDelete";
import { deleteOrderFully } from "@/lib/repo/orderDelete";
import { listPayments } from "@/lib/repo/payments";
import { listKaspiInvoices } from "@/lib/repo/kaspiInvoices";
import { OPEN_STATUSES as KASPI_OPEN_STATUSES } from "@/lib/kaspiInvoice";
import { listShipments } from "@/lib/repo/shipments";
import { listClaims } from "@/lib/repo/claims";
import {
  cleanDeliveryDate,
  describeItemChanges,
  editHeaderRefusal,
  editItemsRefusal,
  clientEditRefusal,
  editedItemsRefusal,
  newOrderDateRefusal,
  backdateDaysFor,
  type EditedItem,
} from "@/lib/orderEdit";
import { localDayKey } from "@/lib/timezone";
import { getClientById } from "@/lib/repo/clients";
import { canFillRegions, canOrderForShop, isOwnShop, isRetailRole } from "@/lib/retail";
import {
  cleanDirection,
  directionEditRefusal,
  directionFor,
  directionRefusal,
} from "@/lib/direction";
import {
  canFillRegionOrders,
  isRegionOrder,
  regionIncomeRefusal,
  regionFarmRefusal,
  regionOrderRefusal,
} from "@/lib/orderKind";
import {
  recomputeOrderStatusFromItems,
  setOrderPayment,
  updateOrderItemLine,
} from "@/lib/repo/orders";
import { invoiceByFarm } from "@/lib/orderMoney";
import {
  describeWarehouseChanges,
  moneyWarning,
  myItems,
  warehouseEditRefusal,
  warehouseEditedRefusal,
  type WarehouseEditedItem,
} from "@/lib/warehouseOrderEdit";
import { setOrderDirection, setOrderStore } from "@/lib/repo/orders";
import { MONEY_EPSILON, MONEY_LOG_ACTIONS, ORDER_KINDS, ORDER_STATUSES, ORDER_PAYMENT_METHODS, ROLES, getFarmFor } from "@/lib/constants";
import { guard } from "@/lib/actionResult";
// Действия, которые пишут число, посчитанное из прочитанного, — под общим замком.
import { exclusive } from "@/lib/dataLock";
import { forgetReads } from "@/lib/sheets";
import { isRegionStore, newOrderStore, normalizeStore, storeChangeRefusal, storeLabel } from "@/lib/officeStore";
import { regionStoreOfEmail } from "@/lib/repo/regionStore";
import { listUsers } from "@/lib/repo/users";
import { commitReturn } from "@/lib/repo/orderReturn";
import type { ReturnLineInput } from "@/lib/orderReturn";
import { getCurrentPrices } from "@/lib/repo/prices";
import { deleteOrder } from "@/lib/repo/orders";
import { listBatches } from "@/lib/repo/batches";
import { createOrderShipments } from "@/lib/repo/shipments";
import { RUB_DIRECTION, cleanRub, formatRub, planRubItems, rubNote, rubShipmentRefusal, rubTotal, type RubBatch, type RubLineInput } from "@/lib/rubShipment";
import { commitRfCancel, commitRfEdit } from "@/lib/repo/rfEdit";
import { commitFarmSwitch } from "@/lib/repo/farmSwitch";
import type { RfEditInput } from "@/lib/rfEdit";
import { PRICE_KINDS } from "@/lib/priceList";
import { kaspiPhoneEditRefusal, planKaspiPhoneChange } from "@/lib/orderKaspiPhone";
import { kaspiDueAmount, kaspiPhone, prettyKaspiPhone } from "@/lib/kaspiInvoice";
import { findKaspiInvoice, updateKaspiInvoiceRow } from "@/lib/repo/kaspiInvoices";
import { ApiPayError, apiPayConfig, cancelInvoice } from "@/lib/apipay";
import { issueKaspiInvoice } from "@/lib/kaspiIssue";
import { farmPayments } from "@/lib/orderMoney";
import { updateClient } from "@/lib/repo/clients";
import { setOrderKaspiPhone } from "@/lib/repo/orders";
import { FARM_LABELS } from "@/lib/constants";
import { clientInScope } from "@/lib/cityScope";
import { WAREHOUSE_CLIENTS_SETTING, parseWarehouseClients, warehouseClientRefusal, warehouseOwnerRefusal } from "@/lib/warehouseClients";
import { settingsMap } from "@/lib/repo/broadcasts";
import { directionForCity } from "@/lib/direction";

async function createOrderActionInner(
  withDraft: Omit<NewOrderInput, "managerEmail"> & { draftId?: string; assignTo?: string }
) {
  const { draftId, assignTo, ...input } = withDraft;
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const role = session.user.role;
  // Зав. складом производства заводит заявки в регионы — пока так решил
  // владелец. Что именно ей разрешено, проверяется ниже по самой карточке.
  if (
    role !== ROLES.MANAGER &&
    role !== ROLES.ADMIN &&
    role !== ROLES.SALES_HEAD &&
    !isRetailRole(role) &&
    !canFillRegions(role)
  ) {
    throw new Error("Недостаточно прав: заявки создают менеджеры");
  }
  if (!input.items || input.items.length === 0) {
    throw new Error("Добавьте хотя бы одну позицию в заявку");
  }
  // Позиции и дату проверяем по тем же правилам, что и при правке: раньше
  // оформление принимало что угодно — ноль и минус в количестве, отрицательную
  // цену, выдуманную градацию, дату с опечаткой в годе (аудит сентября).
  const itemsRefusal = editedItemsRefusal({
    current: [],
    next: input.items.map((i) => ({ ...i, itemId: "" })),
    region: false,
  });
  if (itemsRefusal) throw new Error(itemsRefusal);
  const dateRefusal = newOrderDateRefusal(input.deliveryDate, localDayKey(), backdateDaysFor(role));
  if (dateRefusal) throw new Error(dateRefusal);

  // На кого оформлена заявка — на клиента или на наш магазин, — решает КАРТОЧКА,
  // а не то, что прислал браузер (грабли 1.11). Отсюда же берётся направление
  // розницы: подставить его руками нельзя, иначе обычную продажу можно было бы
  // объявить внутренним перемещением и вывести из выручки и долгов.
  const client = input.clientId ? await getClientById(input.clientId) : null;
  if (!client) throw new Error("Выберите клиента из базы");

  const shop = isOwnShop(client);
  if (shop && !canOrderForShop(role, client)) {
    throw new Error("Это магазин другого направления");
  }
  // Менеджер розницы продаёт и клиентам — мелкие заказы (просьба Асем,
  // решение владельца). Склад клиентам не продаёт.
  // С 17.12.2026 есть исключение: клиенты из закрытого списка владельца (`warehouseClients.ts`) — цветок им уходит
  // прямо со склада, заявку заводит зав. складом, а продажа пишется на менеджера карточки.
  let warehouseFor = "";
  if (!shop && role === ROLES.WAREHOUSE) {
    const owner = (client.managerEmail || "").trim().toLowerCase();
    const manager = owner ? (await listUsers()).find((u) => u.email.toLowerCase() === owner) : undefined;
    const whRefusal = warehouseClientRefusal({
      farm: session.user.farm ?? null,
      client,
      allowed: parseWarehouseClients((await settingsMap())[WAREHOUSE_CLIENTS_SETTING]),
      flowerTypes: input.items.map((i) => i.flowerType),
      managerActive: !!manager && manager.active && manager.role === ROLES.MANAGER,
    });
    if (whRefusal) throw new Error(whRefusal);
    // Зав. складом сама выбирает, на кого заявка (поле «Чья заявка»), — и выбрать можно только того, кто ведёт клиента.
    const ownerRefusal = warehouseOwnerRefusal(assignTo, owner);
    if (ownerRefusal) throw new Error(ownerRefusal);
    warehouseFor = owner;
  }

  // Направление отгрузки ставит МЕНЕДЖЕР САМ — так решил владелец. Раньше это
  // была работа РОПа, и выходило глупо: менеджер договорился с клиентом из
  // Бишкека, а в план отгрузок заявка попадала только после того, как РОП это
  // заметит и пометит вручную. Форма подставляет направление по городу клиента
  // («Бишкек» → «Киргизия»), менеджер может поправить.
  //
  // У перемещения в наш магазин направления не бывает. Присланное теми, у кого
  // его не бывает вовсе (розница, склад), МОЛЧА отбрасывается, а не отвергается:
  // их формы про это поле не знают, но общий код заявки может его донести, и
  // отказ тогда упирался бы в поле, которого человек не видит.
  // Заявка зав. складом клиенту из списка: направление ставит сервер по городу карточки (у склада этого поля нет).
  const direction = warehouseFor ? directionForCity(client.city) : directionFor(role, input.direction);
  const refusal = warehouseFor ? "" : directionRefusal({ role, direction, isShop: shop });
  if (refusal) throw new Error(refusal);

  // РОП оформляет и клиентские заявки (02.10.2026, РОП: «добавь мне возможность
  // забивать заявки не только на регион»). На кого записать — выбирает в форме:
  // на себя или на менеджера (тогда продажа и бонус — менеджеру, и ведёт её он).
  // Почта проверяется по списку сотрудников: чужую подставить нельзя (грабли 1.11).
  const managerEmail = warehouseFor || (await orderOwnerEmail(role, session.user.email, assignTo));

  // Вид оплаты — из закрытого списка; чужое значение молча становится пустым
  // («не знаю»), как и прочие закрытые списки: отказывать из-за подсказки
  // бухгалтеру значило бы не дать завести заявку вовсе.
  const paymentMethod = ORDER_PAYMENT_METHODS.includes(input.paymentMethod ?? "")
    ? (input.paymentMethod as string)
    : "";

  // Склад: менеджер города продаёт только со склада своего города, со склада города — только он (`newOrderStore`).
  let orderStore: ReturnType<typeof normalizeStore> = "";
  if (!shop) {
    const seatStore = role === ROLES.MANAGER ? await regionStoreOfEmail(session.user.email) : "";
    const picked = newOrderStore({ role, seatStore, requested: input.store });
    if (picked.refusal) throw new Error(picked.refusal);
    orderStore = picked.store;
    // Менеджер города оформляет заявки своим клиентам и клиентам своего города (`cityScope.ts`): чужой базы в его
    // форме нет, но запрос можно послать и мимо формы (грабли 1.11).
    if (isRegionStore(seatStore) && !clientInScope(client, seatStore, session.user.email)) {
      throw new Error("Это клиент другого города — заявку ему оформляет его менеджер");
    }
  }

  const orderId = await createOrder({
    ...input,
    // Имя — из карточки, а не из браузера: это снимок на момент оформления.
    clientName: client.name,
    clientPhone: (input.clientPhone || "").trim() || client.phone || "",
    confirmed: input.confirmed === true,
    retail: shop ? client.retail : "",
    direction,
    paymentMethod: shop ? "" : paymentMethod,
    // Склад отгрузки — только у клиентской заявки и только у тех, кто его выбирает
    // (подсклад «Офис», `officeStore.ts`); чужое значение — основной склад. Менеджер города — только склад своего города.
    store: orderStore,
    managerEmail,
  });
  if (input.confirmed === true) {
    // Подтверждение при оформлении — такое же событие, как отдельная галочка,
    // и в журнале должно выглядеть так же.
    await logMoney({
      actorEmail: session.user.email,
      orderId,
      action: MONEY_LOG_ACTIONS.MANAGER_CONFIRMED,
      details: warehouseFor ? "Подтверждена при оформлении · заявку завёл зав. складом и повесил на того, кто ведёт клиента" : "Подтверждена при оформлении",
      amountBefore: 0,
      amountAfter: 0,
    });
  }
  // Заявка из заказа WhatsApp: черновик разобран. Не записалось — не беда,
  // черновик просто останется в списке, заявка уже есть.
  if (draftId) {
    try {
      await closeWaOrderDraft(String(draftId), "done", session.user.email.toLowerCase(), orderId);
    } catch (err) {
      console.error("wa draft close:", err instanceof Error ? err.message : err);
    }
  }
  revalidatePath("/orders");
  revalidatePath("/retail");
  revalidatePath("/plans/regions");
  return orderId;
}

/**
 * На кого записать новую заявку. Обычно — на того, кто её оформил. РОП может
 * записать на активного менеджера: тот её дальше и ведёт, ему продажа и бонус.
 */
async function orderOwnerEmail(role: string | null | undefined, me: string, assignTo?: string): Promise<string> {
  const mine = me.toLowerCase();
  const wanted = String(assignTo || "").trim().toLowerCase();
  if (role !== ROLES.SALES_HEAD || !wanted || wanted === mine) return me;
  const user = (await listUsers()).find((u) => u.email.toLowerCase() === wanted);
  if (!user || !user.active || user.role !== ROLES.MANAGER) throw new Error("Выберите менеджера из списка");
  return user.email.toLowerCase();
}

/**
 * Правка уже оформленной заявки менеджером.
 *
 * До неё исправить ошибку в заявке было нельзя вовсе: забыл дату доставки,
 * ошибся в количестве, клиент попросил добавить позицию — и оставалось отменить
 * заявку и завести заново либо править Google-таблицу руками, в обход всех
 * проверок. Владелец попросил дать нормальный путь.
 *
 * Все границы — в `src/lib/orderEdit.ts`, чистыми функциями под тестом: кто
 * правит, до какого момента, и что вообще можно прислать. Здесь остаётся
 * последовательность и след в журнале.
 */
async function updateOrderActionInner(
  orderId: string,
  input: {
    deliveryDate: string;
    clientPhone?: string;
    notes?: string;
    /** Не передан — позиции не трогаем вовсе (их могли и не показать). */
    items?: EditedItem[];
    /** Новый клиент — только администратор. Не передан или тот же — не трогаем. */
    clientId?: string;
  }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const role = session.user.role;
  const email = session.user.email.toLowerCase();

  const order = await getOrderById(orderId);
  if (!order) throw new Error("Заявка не найдена");

  const headerRefusal = editHeaderRefusal(order, role, email);
  if (headerRefusal) throw new Error(headerRefusal);

  const region = isRegionOrder(order);
  const deliveryDate = cleanDeliveryDate(input.deliveryDate);
  if (input.deliveryDate.trim() && !deliveryDate) {
    throw new Error("Дата доставки указана неверно");
  }
  // У городской заявки день отгрузки — это вся её суть: по нему она попадает в
  // план недели. Пустой он там значит «объём никуда не отнесён».
  if (region && !deliveryDate) throw new Error("Укажите день отгрузки");

  const before = order.totalAmount;
  let changes: string[] = [];
  let unconfirmed = false;
  const shippedBefore = order.items.reduce((sum, i) => sum + (i.shippedQuantity || 0), 0);

  // Замена клиента (администратор). Проверяется до любой записи.
  let newClient: { clientId: string; clientName: string; retail: string } | undefined;
  const askedClient = (input.clientId ?? "").trim();
  if (askedClient && askedClient !== order.clientId) {
    const card = await getClientById(askedClient);
    const clientRefusal = clientEditRefusal(order, role, card);
    if (clientRefusal) throw new Error(clientRefusal);
    newClient = { clientId: card!.clientId, clientName: card!.name, retail: card!.retail || "" };
  }

  if (input.items) {
    const itemsRefusal = editItemsRefusal(order, role, email);
    if (itemsRefusal) throw new Error(itemsRefusal);

    const next = input.items.map((item) => ({
      itemId: (item.itemId || "").trim(),
      flowerType: item.flowerType,
      variety: (item.variety || "").trim(),
      grade: (item.grade || "").trim(),
      quantity: Math.round(Number(item.quantity)),
      // Цены у городской заявки нет по замыслу: ноль здесь — не «забыли
      // заполнить», а её природа. Присланное значение не проверяем, а стираем.
      unitPrice: region ? 0 : Math.round(Number(item.unitPrice) * 100) / 100,
    }));

    const refusal = editedItemsRefusal({ current: order.items, next, region });
    if (refusal) throw new Error(refusal);
    // Зав. складом правит свой объём на город — и только своим цветком.
    if (region) {
      const farmRefusal = regionFarmRefusal(role, session.user.farm ?? null, next);
      if (farmRefusal) throw new Error(farmRefusal);
    }

    changes = describeItemChanges({ current: order.items, next, region });
    if (changes.length > 0) {
      await saveOrderItems(
        orderId,
        next.map((item) => ({
          ...item,
          flowerType: item.flowerType as NewOrderInput["items"][number]["flowerType"],
        }))
      );

      // Состав изменился — подтверждение менеджера снимается. Так решил
      // владелец: склад видит «✓» и собирает по нему, а подтверждён был другой
      // состав. Согласиться с новым менеджер должен осознанно. Если сборка уже
      // началась (правит администратор), снимать поздно — это заперло бы остаток.
      if (order.managerConfirmed && shippedBefore === 0) {
        await setOrderManagerConfirmed(orderId, false);
        unconfirmed = true;
      }
    }
  }

  // Пишем только те поля, которые правка ДЕЙСТВИТЕЛЬНО прислала. Иначе форма,
  // где телефона и комментария нет вовсе (городская заявка, заявка в наш
  // магазин), молча стёрла бы их значения: «не прислали» превратилось бы в
  // «прислали пустое».
  await updateOrderHeader(orderId, {
    deliveryDate,
    ...(!region && input.clientPhone !== undefined ? { clientPhone: input.clientPhone.trim() } : {}),
    ...(!region && input.notes !== undefined ? { notes: input.notes.trim() } : {}),
    ...(newClient ? { client: newClient } : {}),
  });
  if (newClient) changes.push(`клиент: ${order.clientName || "—"} → ${newClient.clientName}`);

  // Администратор поправил оплаченную или отгруженную заявку: флаг «оплачено»
  // и этап считаются от НОВОЙ суммы и нового состава — иначе выросшая заявка
  // осталась бы «оплаченной», а увеличенная после отгрузки — «отгруженной».
  if (input.items && changes.length > 0) {
    const fresh = await getOrderById(orderId);
    if (fresh && order.paidAmount > MONEY_EPSILON) {
      await setOrderPaidTotals(orderId, {
        amount: order.paidAmount,
        totalAmount: fresh.totalAmount,
        accountantEmail: order.accountantEmail || email,
        paymentMethod: "",
        byField: {},
        paidAt: order.paidAt,
      });
    }
    if (shippedBefore > 0 || order.status === ORDER_STATUSES.SHIPPED) await recomputeOrderStatusFromItems(orderId);
  }

  // В журнал идёт только то, что меняет ДЕНЬГИ. Дописанная дата доставки —
  // это доведение заявки до ума, а не событие, о котором через месяц спорят;
  // заваливать ими журнал бухгалтера значит сделать его нечитаемым.
  const after = await getOrderById(orderId);
  const total = after?.totalAmount ?? before;
  if (Math.abs(total - before) > MONEY_EPSILON || newClient) {
    await logMoney({
      actorEmail: email,
      orderId,
      action: MONEY_LOG_ACTIONS.ORDER_EDITED,
      details: `${changes.join("; ")}${unconfirmed ? " · подтверждение снято" : ""}`,
      amountBefore: before,
      amountAfter: total,
    });
  }

  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/warehouse");
  revalidatePath("/retail");
  revalidatePath("/plans/regions");
  revalidatePath("/analytics");

  return { changes, unconfirmed };
}

/**
 * Проставить (или поправить) направление уже оформленной заявке.
 *
 * Два случая, и оба настоящие: менеджер забыл выбрать направление или выбрал не
 * то — правит у себя на заявке; РОП досматривает базу и помечает то, что
 * осталось без направления, одним нажатием в своём разделе.
 *
 * Кто и какую заявку может трогать — `directionEditRefusal()`: менеджер только
 * свою, РОП и администратор любую, а городскую и магазинную не трогает никто.
 */
async function setOrderDirectionActionInner(orderId: string, direction: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");

  const order = await getOrderById(orderId);
  if (!order) throw new Error("Заявка не найдена");

  const clean = cleanDirection(direction);
  const refusal = directionEditRefusal({
    role: session.user.role,
    actorEmail: session.user.email,
    orderManagerEmail: order.managerEmail,
    direction: clean,
    isShop: Boolean((order.retail || "").trim()),
    isRegion: isRegionOrder(order),
  });
  if (refusal) throw new Error(refusal);

  await setOrderDirection(orderId, clean);
  revalidatePath("/plans/regions");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
}

/**
 * Отмена заявки — единственный способ поменять статус руками.
 *
 * Раньше здесь была `updateOrderStatusAction`, которая ставила ЛЮБОЙ статус,
 * ЛЮБОМУ залогиненному, в любой момент, и не проверяла даже, что переданная
 * строка — вообще статус. Кнопки в интерфейсе не было ни одной: то есть
 * функция была одновременно открытой дверью и недоделанной возможностью.
 * Клиент отказывается от заявки — обычное дело, и системе нужен для этого
 * честный путь, а не правка Google-таблицы руками.
 *
 * Правила отмены живут в `src/lib/orderRules.ts` и покрыты тестами.
 */
async function cancelOrderActionInner(orderId: string, reason: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");

  const order = await getOrderById(orderId);
  if (!order) throw new Error("Заявка не найдена");

  const refusal = cancelRefusal(order, session.user.role, session.user.email);
  if (refusal) throw new Error(refusal);

  if (!reason.trim()) throw new Error("Напишите, почему заявка отменяется");

  const amount = order.items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  await updateOrderStatus(orderId, ORDER_STATUSES.CANCELLED);
  // Отмена убирает из выручки, долгов и бонусов целую заявку — такое обязано
  // оставлять след, иначе «куда делись деньги за сентябрь» не разобрать.
  await logMoney({
    actorEmail: session.user.email,
    orderId,
    action: MONEY_LOG_ACTIONS.ORDER_CANCELLED,
    details: reason.trim(),
    amountBefore: amount,
    amountAfter: 0,
  });

  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/warehouse");
  revalidatePath("/finance");
  revalidatePath("/analytics");
}

/**
 * Удаление заявки СОВСЕМ — только администратору и только «чистой».
 *
 * Обычный путь — отмена: заявка остаётся в базе, помечается отменённой и
 * выходит из выручки, долгов и бонусов. Но заявку, заведённую по ошибке или
 * дважды, отмена не убирает — она копится в списках и каждый раз заставляет
 * вспоминать, что это было. Владелец попросил дать возможность убирать такие
 * совсем.
 *
 * Вернуть удалённое НЕЛЬЗЯ: в Google-таблице нет корзины. Поэтому границы —
 * в `src/lib/orderDelete.ts`, чистой функцией под тестом, а здесь остаётся
 * порядок действий и запись в журнал.
 */
/** Всё, что по заявке случилось, — прочитанное сервером САМ (грабли 1.11). */
async function readDeleteInput(orderId: string, role: string, stock: StockChoice | "") {
  const order = await getOrderById(orderId);
  if (!order) throw new Error("Заявка не найдена");
  const [shipments, claims, payments, kaspi] = await Promise.all([
    listShipments(),
    listClaims(),
    listPayments({ fresh: true }),
    listKaspiInvoices({ fresh: true }),
  ]);
  return {
    order,
    input: {
      role,
      order,
      shipments: shipments.filter((s) => s.orderId === orderId),
      payments: payments.filter((p) => p.orderId === orderId).length,
      claims: claims.filter((c) => c.orderId === orderId).length,
      openKaspi: kaspi.filter((k) => k.orderId === orderId && KASPI_OPEN_STATUSES.includes(k.status)).length,
      stock,
    },
  };
}

/**
 * Что уйдёт вместе с заявкой — для окна удаления в СПИСКЕ заявок: список
 * отгрузок и платежей не читает, а спросить про склад надо до нажатия.
 */
async function orderDeleteInfoActionInner(orderId: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  if (session.user.role !== ROLES.ADMIN) throw new Error("Удалять заявки может только администратор");
  const { input } = await readDeleteInput(orderId, session.user.role, "");
  return { ...adminDeleteSummary(input), openKaspi: input.openKaspi };
}

async function deleteOrderActionInner(orderId: string, reason: string, stock: StockChoice | "" = "") {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  if (session.user.role !== ROLES.ADMIN) {
    throw new Error("Удалять заявки может только администратор. Обычный путь — отменить заявку.");
  }

  // Отгрузки, платежи, рекламации и Kaspi-счета читаем ЗДЕСЬ, а не доверяем
  // присланному (грабли 1.11): от них зависит, что уйдёт вместе с заявкой.
  const { order, input } = await readDeleteInput(orderId, session.user.role ?? "", stock);
  const refusal = adminDeleteRefusal(input);
  if (refusal) throw new Error(refusal);

  const why = (reason || "").trim();
  if (!why) throw new Error("Напишите, почему удаляете заявку");
  const summary = adminDeleteSummary(input);

  // Запись в журнал идёт ПОСЛЕ удаления: если удалить не получится, в журнале
  // не должно остаться следа о том, чего не было. Журнал только дописывается —
  // он и будет единственным, что останется от этой заявки.
  const done = await deleteOrderFully(orderId, summary.shippedStems > 0 ? stock : "");

  const extra = describeAdminDeletion(summary, stock, stock === "return" ? done.returned : undefined);
  await logMoney({
    actorEmail: session.user.email,
    orderId,
    action: MONEY_LOG_ACTIONS.ORDER_DELETED,
    details: `${describeDeletedOrder({
      orderId,
      clientName: order.clientName,
      managerEmail: order.managerEmail,
      totalAmount: order.totalAmount,
      items: order.items,
      reason: why,
    })}${extra ? ` · ${extra}` : ""}`,
    amountBefore: order.totalAmount,
    amountAfter: 0,
  });

  revalidatePath("/warehouse/batches");
  revalidatePath("/finance/status");
  revalidatePath("/orders");
  revalidatePath("/retail");
  revalidatePath("/warehouse");
  revalidatePath("/warehouse/picklist");
  revalidatePath("/finance");
  revalidatePath("/finance/log");
  revalidatePath("/plans/regions");
  revalidatePath("/sales");
  revalidatePath("/analytics");
}

/**
 * Оптовый объём на город — заявка без клиента и без цены.
 *
 * Отдельное действие, а не ветка в `createOrderAction`: у этой заявки другой
 * состав полей (нет клиента, нет телефона, нет цены), другие права и другая
 * проверка. Ветка внутри чужого действия означала бы, что половина проверок
 * клиентской заявки выполняется вхолостую, а половина — мешает.
 */
async function createRegionOrderActionInner(input: {
  direction: string;
  deliveryDate: string;
  items: { flowerType: string; variety: string; grade: string; quantity: number }[];
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const role = session.user.role;

  const direction = cleanDirection(input.direction);
  const refusal = regionOrderRefusal({
    role,
    farm: role === "warehouse" ? session.user.farm ?? null : null,
    direction,
    deliveryDate: input.deliveryDate,
    items: input.items,
  });
  if (refusal) throw new Error(refusal);

  const orderId = await createOrder({
    kind: ORDER_KINDS.REGION,
    direction,
    // Клиента нет — это и есть смысл такой заявки. В имени стоит город: по
    // спискам заявок человек должен понимать, о чём строка, не открывая её.
    clientId: "",
    clientName: direction,
    clientPhone: "",
    deliveryDate: input.deliveryDate,
    items: input.items.map((i) => ({
      flowerType: i.flowerType as NewOrderInput["items"][number]["flowerType"],
      variety: i.variety.trim(),
      grade: i.grade,
      quantity: i.quantity,
      // Цены нет по замыслу. Ноль здесь — не «забыли заполнить», а природа
      // заявки: город получает объём, а деньги подтверждаются отдельно.
      unitPrice: 0,
    })),
    managerEmail: session.user.email,
  });

  revalidatePath("/orders");
  revalidatePath("/plans/regions");
  return orderId;
}

/**
 * Отгрузка в РФ с ценами в рублях: заявка и отгрузка одним шагом (13.11.2026, правила — `rubShipment.ts`).
 *
 * Зав. складом выбирает клиента из базы и партии, которые реально уехали, ставит количество и цену в рублях. Заявка
 * заводится как «объём на регион» с направлением «РФ» (счёта и долга в тенге нет, поступления потом вписывает
 * бухгалтер) и сразу отгружается из выбранных партий обычной отгрузкой — со всеми её проверками и одной атомарной
 * записью. Если отгрузка не прошла (остаток партии изменился за секунду до нажатия), только что созданная заявка
 * удаляется: пустая заявка без отгрузки никому не нужна.
 */
async function createRubShipmentActionInner(input: { clientId: string; deliveryDate: string; note?: string; lines: RubLineInput[] }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const role = session.user.role;
  const farm = role === ROLES.WAREHOUSE ? session.user.farm ?? null : null;

  const lines: RubLineInput[] = (input.lines ?? []).map((l) => ({
    batchId: String(l.batchId || ""),
    quantity: Number(l.quantity),
    priceRub: cleanRub(Number(l.priceRub)),
  }));
  forgetReads(); // остатки нужны свежие: по ним проверяем и из них же отгружаем
  const [client, allBatches] = await Promise.all([input.clientId ? getClientById(input.clientId) : null, listBatches()]);
  const batches = new Map<string, RubBatch>(allBatches.map((b) => [b.batchId, b]));
  const refusal = rubShipmentRefusal({ role, farm, client, deliveryDate: input.deliveryDate, today: localDayKey(), lines, batches });
  if (refusal) throw new Error(refusal);
  if (!client) throw new Error("Выберите клиента из базы");

  const plan = planRubItems(lines, batches);
  const note = String(input.note ?? "").trim().slice(0, 300);
  const orderId = await createOrder({
    kind: ORDER_KINDS.REGION,
    direction: RUB_DIRECTION,
    clientId: client.clientId,
    clientName: client.name,
    clientPhone: client.phone || "",
    deliveryDate: input.deliveryDate,
    confirmed: true,
    notes: rubNote(rubTotal(plan), note),
    items: plan.map((i) => ({
      flowerType: i.flowerType as NewOrderInput["items"][number]["flowerType"],
      variety: i.variety,
      grade: i.grade,
      quantity: i.quantity,
      unitPrice: 0, // в тенге цены нет: рубли считаются отдельно, поступления вписывает бухгалтер
      priceRub: i.priceRub,
    })),
    managerEmail: session.user.email,
  });

  try {
    await createOrderShipments({
      orderId,
      warehouseEmail: session.user.email,
      lines: plan.map((i, idx) => ({ itemId: `${orderId}-I${idx + 1}`, parts: i.parts })),
    });
  } catch (err) {
    await deleteOrder(orderId).catch(() => {});
    throw new Error(`Отгрузка не записана: ${err instanceof Error ? err.message : String(err)}. Заявка не создана — проверьте остатки и повторите.`);
  }

  revalidatePath("/orders");
  revalidatePath("/warehouse");
  revalidatePath("/plans/regions");
  return orderId;
}

const RF_PATHS = ["/orders", "/warehouse", "/warehouse/stock", "/plans/regions", "/retail/regions"];

/**
 * Правка отгрузки в РФ (16.11.2026, правила — `rfEdit.ts`, запись одним запросом — `repo/rfEdit.ts`): день, клиент,
 * комментарий, цена в рублях; количество вниз — с возвратом в партии; больше цветка — из партий. Роль и производство
 * берутся из сессии, клиент и остатки читаются сервером заново.
 */
async function updateRfShipmentActionInner(orderId: string, input: RfEditInput) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const email = session.user.email.toLowerCase();
  const role = session.user.role;
  const farm = role === ROLES.WAREHOUSE ? session.user.farm ?? "" : null;

  const edit: RfEditInput = {
    deliveryDate: String(input.deliveryDate ?? ""),
    clientId: String(input.clientId ?? "").trim(),
    comment: String(input.comment ?? ""),
    items: (input.items ?? []).map((i) => ({ itemId: String(i.itemId || ""), quantity: Number(i.quantity), priceRub: cleanRub(Number(i.priceRub)) })),
    add: (input.add ?? []).map((l) => ({ batchId: String(l.batchId || ""), quantity: Number(l.quantity), priceRub: cleanRub(Number(l.priceRub)) })),
  };
  forgetReads();
  const client = edit.clientId ? await getClientById(edit.clientId) : null;
  const plan = await commitRfEdit({ orderId, actor: { email, role, farm }, edit, client, today: localDayKey() });

  if (plan.describe.length > 0) {
    // В тенге у такой заявки сумма ноль по замыслу — рубли идут словами, чтобы журнал отвечал «кто и что поменял».
    await logMoney({
      actorEmail: email,
      orderId,
      action: MONEY_LOG_ACTIONS.ORDER_EDITED,
      details: `Отгрузка в РФ: ${plan.describe.join("; ")}`,
      amountBefore: 0,
      amountAfter: 0,
    });
    for (const path of [...RF_PATHS, `/orders/${orderId}`]) revalidatePath(path);
  }
  return { changes: plan.describe, backToStock: plan.backToStock, added: plan.added, total: formatRub(plan.rubAfter) };
}

/** Отмена отгрузки в РФ целиком: всё уехавшее возвращается в свои партии, заявка остаётся отменённой. */
async function cancelRfShipmentActionInner(orderId: string, reason: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const email = session.user.email.toLowerCase();
  const role = session.user.role;
  const farm = role === ROLES.WAREHOUSE ? session.user.farm ?? "" : null;

  forgetReads();
  const plan = await commitRfCancel({ orderId, actor: { email, role, farm }, reason: String(reason ?? "") });
  await logMoney({
    actorEmail: email,
    orderId,
    action: MONEY_LOG_ACTIONS.ORDER_CANCELLED,
    details: plan.describe,
    amountBefore: 0,
    amountAfter: 0,
  });
  for (const path of [...RF_PATHS, `/orders/${orderId}`]) revalidatePath(path);
  return { backToStock: plan.backToStock };
}

/**
 * Склад отгрузки хризантемы: Есентай ⇄ Rose Farm (17.11.2026, правила — `farmSwitch.ts`). Зав. складом переводит
 * позиции своего производства соседу, администратор — любые. Роль и производство — из сессии.
 */
async function switchItemsFarmActionInner(orderId: string, itemIds: string[]) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const role = session.user.role;
  const farm = role === ROLES.WAREHOUSE ? session.user.farm ?? "" : null;
  forgetReads();
  const { plan } = await commitFarmSwitch({
    orderId,
    itemIds: (itemIds ?? []).map((v) => String(v || "")),
    actor: { email: session.user.email.toLowerCase(), role, farm },
  });
  for (const path of ["/orders", `/orders/${orderId}`, "/warehouse", "/warehouse/picklist", "/finance", "/analytics", "/"]) revalidatePath(path);
  // Зав. складом после перевода может не увидеть заявку вовсе — её цветка в ней не осталось.
  const after = await getOrderById(orderId);
  const stillMine = role !== ROLES.WAREHOUSE || Boolean(after?.items.some((i) => getFarmFor(i.flowerType) === farm));
  return { moved: plan.itemIds.length, toFarm: plan.toFarm, stillMine };
}

/**
 * Сколько по этой городской заявке поступило денег. Вписывает бухгалтер.
 *
 * Сумма НЕ сверяется с суммой заявки: суммы у заявки нет — цены в позициях
 * тоже. Поэтому обычная панель оплаты здесь не годится: она считает долг как
 * «счёт минус внесено» и на нулевом счёте показала бы переплату.
 */
async function setRegionIncomeActionInner(orderId: string, amount: number) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");

  const order = await getOrderById(orderId);
  if (!order) throw new Error("Заявка не найдена");
  if (!isRegionOrder(order)) {
    throw new Error("Это не заявка по региону — оплата проводится обычным порядком");
  }

  const refusal = regionIncomeRefusal({
    role: session.user.role,
    amount,
    status: order.status,
    cancelledStatus: ORDER_STATUSES.CANCELLED,
  });
  if (refusal) throw new Error(refusal);

  const clean = Math.round(amount * 100) / 100;
  // Пишем в то же поле, что и обычную оплату: это «сколько денег пришло по
  // этой строке», и заводить ради городской заявки вторую колонку с тем же
  // смыслом значило бы получить два числа об одном и том же.
  //
  // Вторым числом передаём саму сумму: тогда флаг «оплачено» встанет верно и
  // заявка не будет вечно выглядеть недоплаченной. Долга по ней всё равно нет —
  // в расчёты долгов городские заявки не попадают вовсе.
  await setOrderPayment(orderId, clean, clean, session.user.email, "", []);

  await logMoney({
    actorEmail: session.user.email,
    orderId,
    action: MONEY_LOG_ACTIONS.PAYMENT,
    details: `Поступления по региону ${order.direction}: ${clean.toLocaleString("ru-RU")} ₸`,
    amountBefore: order.paidAmount,
    amountAfter: clean,
  });

  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/plans/regions");
}

// ---------------------------------------------------------------------------
// Обёртки: отказ ВОЗВРАЩАЕТСЯ, а не бросается.
//
// Next.js в боевой сборке подменяет текст любой брошенной ошибки на
// английскую заглушку, и человек вместо «сначала снимите оплату» видит абзац
// про Server Components. Возвращённое значение он не трогает — поэтому
// наружу смотрят эти обёртки, а вся работа осталась в функциях выше.
//
// Подробности и правило целиком — в src/lib/actionResult.ts.
// В браузере вызов оборачивается unwrap(); за этим следит
// scripts/check-action-refusals.ts.
// ---------------------------------------------------------------------------

export async function createOrderAction(...args: Parameters<typeof createOrderActionInner>) {
  return guard(() => createOrderActionInner(...args));
}

export async function updateOrderAction(...args: Parameters<typeof updateOrderActionInner>) {
  return guard(() => exclusive(() => updateOrderActionInner(...args)));
}

export async function setOrderDirectionAction(...args: Parameters<typeof setOrderDirectionActionInner>) {
  return guard(() => setOrderDirectionActionInner(...args));
}

export async function cancelOrderAction(...args: Parameters<typeof cancelOrderActionInner>) {
  return guard(() => cancelOrderActionInner(...args));
}

export async function deleteOrderAction(...args: Parameters<typeof deleteOrderActionInner>) {
  return guard(() => deleteOrderActionInner(...args));
}

export async function orderDeleteInfoAction(...args: Parameters<typeof orderDeleteInfoActionInner>) {
  return guard(() => orderDeleteInfoActionInner(...args));
}

export async function createRubShipmentAction(...args: Parameters<typeof createRubShipmentActionInner>) {
  return guard(() => createRubShipmentActionInner(...args));
}

export async function updateRfShipmentAction(...args: Parameters<typeof updateRfShipmentActionInner>) {
  return guard(() => updateRfShipmentActionInner(...args));
}

export async function cancelRfShipmentAction(...args: Parameters<typeof cancelRfShipmentActionInner>) {
  return guard(() => cancelRfShipmentActionInner(...args));
}

export async function switchItemsFarmAction(...args: Parameters<typeof switchItemsFarmActionInner>) {
  return guard(() => switchItemsFarmActionInner(...args));
}

/**
 * Номер Kaspi для счёта по заявке (19.11.2026, правила — `orderKaspiPhone.ts`): менеджер вписывает номер, на который
 * клиент просит выставить счёт. Номер пишется в заявку, по желанию — в карточку клиента; счета, которые ждут оплаты на
 * прежнем номере, отменяются в ApiPay и выставляются заново на новый (решение владельца: без бухгалтера).
 *
 * Порядок важен: сначала номер в заявке (это главное, что просили), потом карточка, потом счета. Не вышло отменить
 * старый счёт — новый НЕ выставляем: два живых счёта на одну сумму клиент может оплатить дважды.
 */
async function setOrderKaspiPhoneActionInner(orderId: string, input: { phone: string; remember?: boolean }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const role = session.user.role;
  const email = session.user.email.toLowerCase();

  forgetReads(); // оплата и счета — свежие: по ним решаем, что отменять
  const order = await getOrderById(String(orderId || ""));
  if (!order) throw new Error("Заявка не найдена");
  const client = order.clientId ? await getClientById(order.clientId) : null;
  const refusal = kaspiPhoneEditRefusal({ role, email, order, cardManagerEmail: client?.managerEmail });
  if (refusal) throw new Error(refusal);

  const invoices = (await listKaspiInvoices({ fresh: true })).filter((i) => i.orderId === order.orderId);
  const all = role === ROLES.ADMIN || role === ROLES.SALES_HEAD;
  const plan = planKaspiPhoneChange({
    order,
    phone: input.phone,
    remember: input.remember === true,
    client,
    // Карточку правит её менеджер, РОП и админ — то же правило, что у самой карточки (`updateClientAction`).
    canEditCard: !!client && (all || client.managerEmail === email),
    invoices,
    due: farmPayments(order).map((f) => ({ farm: f.farm, due: kaspiDueAmount(f) })),
  });
  if (typeof plan === "string") throw new Error(plan);

  const pretty = plan.phone ? prettyKaspiPhone(plan.phone) : "";
  const before = kaspiPhone(order.kaspiPhone);
  const lines: string[] = [];
  if (plan.phone !== before) {
    await setOrderKaspiPhone(order.orderId, pretty);
    lines.push(plan.phone ? `Счёт по этой заявке — на номер ${pretty}.` : "Свой номер заявки убран — счёт пойдёт на номер из карточки клиента.");
  }
  if (plan.card && client) {
    await updateClient(client.clientId, plan.card);
    lines.push("Номер записан в карточку клиента как основной Kaspi.");
  } else if (plan.cardNote) {
    lines.push(`Карточка не изменена: ${plan.cardNote}.`);
  }

  for (const part of plan.reissue) {
    const label = FARM_LABELS[part.farm] ?? part.farm;
    const cfg = apiPayConfig(part.farm);
    if (!cfg) {
      lines.push(`Счёт ${label} не перевыставлен: касса не подключена — попросите бухгалтера.`);
      continue;
    }
    let cancelled = true;
    for (const id of part.cancel) {
      try {
        const res = await cancelInvoice(cfg, id);
        const found = await findKaspiInvoice(id);
        if (found) await updateKaspiInvoiceRow(found.rowNumber, { Status: String(res?.status || "cancelling"), UpdatedAt: new Date().toISOString() });
      } catch (err) {
        cancelled = false;
        lines.push(`Не удалось отменить прежний счёт ${label} №${id}${err instanceof ApiPayError ? ` (${err.message})` : ""} — новый не выставлен, попросите бухгалтера.`);
        break;
      }
    }
    if (!cancelled) continue;
    if (part.amount < 1) {
      lines.push(`Прежний счёт ${label} отменён; новый не нужен — остатка к оплате нет.`);
      continue;
    }
    try {
      // Действие менеджера, которое разрешил владелец: право «кто выставляет счёт» здесь — как у бота, системное.
      await issueKaspiInvoice({ orderId: order.orderId, farm: part.farm, phone: plan.phone, amount: part.amount, email, role: ROLES.ADMIN, replacing: part.cancel });
      lines.push(`Счёт ${label} на ${part.amount.toLocaleString("ru-RU")} ₸ перевыставлен на ${pretty}; прежний отменён.`);
    } catch (err) {
      lines.push(`Прежний счёт ${label} отменён, а новый не ушёл: ${err instanceof Error ? err.message : "ошибка"} — попросите бухгалтера выставить его.`);
    }
  }
  for (const farm of plan.kept) lines.push(`По ${FARM_LABELS[farm] ?? farm} на этом номере счёт уже ждёт оплаты — оставлен как есть.`);

  await logMoney({
    actorEmail: email,
    orderId: order.orderId,
    action: MONEY_LOG_ACTIONS.INVOICE_SENT,
    details: `Номер Kaspi для счёта: ${before ? prettyKaspiPhone(before) : "из карточки"} → ${pretty || "из карточки"}. ${lines.join(" ")}`.slice(0, 900),
    amountBefore: order.paidAmount,
    amountAfter: order.paidAmount,
  });
  revalidatePath(`/orders/${order.orderId}`);
  revalidatePath("/orders");
  revalidatePath("/finance");
  revalidatePath("/finance/debts");
  if (client) revalidatePath(`/clients/${client.clientId}`);
  return { phone: pretty, lines };
}

export async function setOrderKaspiPhoneAction(...args: Parameters<typeof setOrderKaspiPhoneActionInner>) {
  return guard(() => setOrderKaspiPhoneActionInner(...args));
}

export async function createRegionOrderAction(...args: Parameters<typeof createRegionOrderActionInner>) {
  return guard(() => createRegionOrderActionInner(...args));
}

export async function setRegionIncomeAction(...args: Parameters<typeof setRegionIncomeActionInner>) {
  return guard(() => exclusive(() => setRegionIncomeActionInner(...args)));
}

/**
 * Зав. складом правит свои позиции в заявке.
 *
 * Владелец попросил дать складу менять данные по заявкам «по цветкам
 * сотрудников»: менеджер записал 800 шестидесятки, а утром в холодильнике 640,
 * и половина из них пятидесятка. Видит это зав. складом, собирает тоже она, а
 * до сих пор ей оставалось звонить менеджеру и ждать.
 *
 * Все границы — в `src/lib/warehouseOrderEdit.ts` (свой цветок, только
 * количество/ростовка/цена, не ниже отгруженного, причина обязательна), и
 * проверяются они ЗДЕСЬ: форма — подсказка, запрещает сервер (грабли 1.11).
 *
 * После правки обязательно пересчитываются флаг оплаты и статус. Без этого
 * выросшая заявка осталась бы «оплаченной» и уехала бы к клиенту раньше денег,
 * а уменьшенная ниже отгруженного вечно висела бы в «можно отгружать».
 */
async function adjustOrderByWarehouseActionInner(
  orderId: string,
  input: { items: WarehouseEditedItem[]; reason: string }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const role = session.user.role;
  const email = session.user.email.toLowerCase();
  const farm = session.user.farm ?? null;

  const order = await getOrderById(orderId);
  if (!order) throw new Error("Заявка не найдена");

  const refusal = warehouseEditRefusal(order, role, farm);
  if (refusal) throw new Error(refusal);

  const region = isRegionOrder(order);
  const next = input.items.map((item) => ({
    itemId: (item.itemId || "").trim(),
    grade: (item.grade || "").trim(),
    quantity: Math.round(Number(item.quantity)),
    unitPrice: region ? 0 : Math.round(Number(item.unitPrice) * 100) / 100,
  }));

  const itemsRefusal = warehouseEditedRefusal({
    current: order.items,
    next,
    farm,
    reason: input.reason,
    region,
  });
  if (itemsRefusal) throw new Error(itemsRefusal);

  const changes = describeWarehouseChanges({ current: order.items, next, region });
  const before = order.totalAmount;

  // Пишем ТОЛЬКО свои строки. Чужие позиции не переписываются даже теми же
  // значениями: лишняя запись в чужую строку — это лишний повод ей измениться.
  const byId = new Map(next.map((i) => [i.itemId, i]));
  for (const item of myItems(order, farm)) {
    const edit = byId.get(item.itemId);
    if (!edit) continue;
    await updateOrderItemLine(item.itemId, {
      grade: edit.grade,
      quantity: edit.quantity,
      unitPrice: edit.unitPrice,
    });
  }

  const after = await getOrderById(orderId);
  const total = after?.totalAmount ?? before;

  // Флаг «оплачено целиком» — вывод из суммы, и после правки он обязан быть
  // пересчитан. Деньги при этом не трогаются: сколько внесли, столько и внесли.
  await setOrderPayment(
    orderId,
    order.paidAmount,
    total,
    order.accountantEmail || email,
    order.paymentMethod,
    invoiceByFarm(after?.items ?? order.items)
  );
  await recomputeOrderStatusFromItems(orderId);

  await logMoney({
    actorEmail: email,
    orderId,
    action: MONEY_LOG_ACTIONS.WAREHOUSE_ADJUSTED,
    details: `${changes.join("; ")} · причина: ${input.reason.trim()}`,
    amountBefore: before,
    amountAfter: total,
  });

  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/warehouse");
  revalidatePath("/warehouse/picklist");
  revalidatePath("/finance");
  revalidatePath("/analytics");

  return { changes, total, warning: moneyWarning(order.paidAmount, before, total) };
}

export async function adjustOrderByWarehouseAction(
  ...args: Parameters<typeof adjustOrderByWarehouseActionInner>
) {
  return guard(() => exclusive(() => adjustOrderByWarehouseActionInner(...args)));
}

/**
 * Возврат и перемещение в наш магазин — по строкам заявки.
 *
 * Просьба менеджера Ильяса: «из-за неоплаты вернул хризантемы на теплицу — как
 * возврат оформить?» и «45 шт. Love Lydia переместил на Спутник — как
 * перемещение сделать?». Правила (кто, что и сколько) — `src/lib/orderReturn.ts`,
 * запись одним атомарным запросом — `src/lib/repo/orderReturn.ts`. Здесь —
 * сессия, магазин, внутренний прайс и след в журнале.
 */
async function returnOrderItemsActionInner(
  orderId: string,
  input: { lines: ReturnLineInput[]; reason: string; shopClientId?: string; shipNow?: boolean }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const email = session.user.email.toLowerCase();
  const today = localDayKey();

  const moving = input.lines.some((l) => Number(l.toShop) > 0);
  let shop = null;
  if (moving) {
    shop = input.shopClientId ? await getClientById(input.shopClientId) : null;
    // Только НАША точка и только действующая: перемещение к клиенту — это
    // продажа, её оформляют заявкой, а не этой кнопкой.
    if (!shop || !isOwnShop(shop) || !shop.active) throw new Error("Выберите наш магазин из списка");
  }
  const retailPrices = moving ? await getCurrentPrices(today, PRICE_KINDS.RETAIL) : new Map();

  const result = await commitReturn({
    orderId,
    actor: { email, role: session.user.role, farm: session.user.farm ?? null },
    lines: input.lines,
    reason: input.reason,
    shop,
    shipNow: Boolean(input.shipNow),
    retailPrices,
    today,
  });
  const { plan } = result;

  const details =
    `${plan.describe.join("; ")}` +
    (result.shopOrderId && shop ? ` · в магазин «${shop.name}», заявка ${result.shopOrderId}` : "") +
    (plan.outcome === "cancel" ? " · в заявке ничего не осталось — отменена" : "") +
    ` · причина: ${input.reason.trim()}`;
  await logMoney({
    actorEmail: email,
    orderId,
    action: plan.outcome === "cancel" ? MONEY_LOG_ACTIONS.ORDER_CANCELLED : MONEY_LOG_ACTIONS.ITEMS_RETURNED,
    details,
    amountBefore: plan.totalBefore,
    amountAfter: plan.totalAfter,
  });

  for (const path of ["/orders", `/orders/${orderId}`, "/warehouse", "/warehouse/picklist", "/finance", "/analytics", "/retail", "/"]) {
    revalidatePath(path);
  }
  if (result.shopOrderId) revalidatePath(`/orders/${result.shopOrderId}`);

  return {
    outcome: plan.outcome,
    describe: plan.describe,
    shopOrderId: result.shopOrderId,
    shopName: shop?.name ?? "",
    shippedNow: result.shippedNow,
    backToStock: plan.backToStock,
  };
}

export async function returnOrderItemsAction(...args: Parameters<typeof returnOrderItemsActionInner>) {
  return guard(() => returnOrderItemsActionInner(...args));
}

/**
 * Склад заявки: основной ⇄ «Офис» (`officeStore.ts`). Пока ничего не отгружено:
 * в офисе не хватило — склад офиса отдаёт заявку на основной, и наоборот.
 */
async function setOrderStoreActionInner(orderId: string, to: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  // Свежее чтение: отгрузка секунду назад обязана запретить смену склада.
  forgetReads();
  const order = await getOrderById(String(orderId || ""));
  if (!order) throw new Error("Заявка не найдена");
  const refusal = storeChangeRefusal({
    role: session.user.role ?? "",
    isOwner: order.managerEmail.toLowerCase() === session.user.email.toLowerCase(),
    order,
    to,
    actorStore: session.user.role === ROLES.MANAGER ? await regionStoreOfEmail(session.user.email) : "",
  });
  if (refusal) throw new Error(refusal);
  await setOrderStore(order.orderId, normalizeStore(to));
  revalidatePath(`/orders/${order.orderId}`);
  revalidatePath("/orders");
  revalidatePath("/warehouse");
  revalidatePath("/warehouse/picklist");
  revalidatePath("/office/ship");
  revalidatePath("/region", "layout");
  return storeLabel(to);
}

export async function setOrderStoreAction(...args: Parameters<typeof setOrderStoreActionInner>) {
  return guard(() => setOrderStoreActionInner(...args));
}
