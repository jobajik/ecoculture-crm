import { moneyExact } from "@/lib/formatNumber";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getOrderById } from "@/lib/repo/orders";
import { listShipments } from "@/lib/repo/shipments";
import { listWaybills } from "@/lib/repo/waybills";
import { settingsMap } from "@/lib/repo/broadcasts";
import { WAYBILL_STATUS_LABELS, planWaybill, uncoveredShipments, waybillAuto, waybillFileName, waybillOrderRefusal, waybillSendRefusal } from "@/lib/waybill";
import { publicWaybillUrl } from "@/lib/waFileSign";
import { siteOrigin } from "@/lib/waybillKick";
import OrderWaybills, { type WaybillView } from "@/components/OrderWaybills";
import { listClaims } from "@/lib/repo/claims";
import { listUsers } from "@/lib/repo/users";
import {
  FLOWER_TYPE_LABELS,
  KASPI_METHOD,
  ORDER_STATUSES,
  ROLES,
  farmLabel,
  formatGrade,
  getFarmFor,
} from "@/lib/constants";
import OrderStageBadge from "@/components/OrderStageBadge";
import OrderStoreSwitch from "@/components/OrderStoreSwitch";
import { isOfficeRole, normalizeStore, REGION_STORES, shipStoreRefusal, STORE_LABELS, storeChangeRefusal, type StoreCode } from "@/lib/officeStore";
import { orderStage } from "@/lib/orderStage";
import { localDayKey } from "@/lib/timezone";
import { nameIndex, personName } from "@/lib/personName";
import ReadyChecks from "@/components/ReadyChecks";
import RegionIncomePanel from "@/components/RegionIncomePanel";
import { canFillRegionOrders, isConsignment, isNotASale, isRegionOrder } from "@/lib/orderKind";
import { listKaspiInvoices } from "@/lib/repo/kaspiInvoices";
import { isOpenKaspiStatus, kaspiPhone, prettyKaspiPhone } from "@/lib/kaspiInvoice";
import { kaspiPhoneEditRefusal, kaspiPhoneOfOrder } from "@/lib/orderKaspiPhone";
import OrderKaspiPhone from "@/components/OrderKaspiPhone";
import { formatRub, hasRubPrices, rubTotal } from "@/lib/rubShipment";
import { isRfShipment, rfEditRefusal } from "@/lib/rfEdit";
import { switchableItems, switchTarget } from "@/lib/farmSwitch";
import FarmSwitch, { type FarmSwitchGroup } from "@/components/FarmSwitch";
import { listBatches } from "@/lib/repo/batches";
import OrderClaims, { type OrderClaimRow } from "@/components/OrderClaims";
import { formatDay, formatMoment } from "@/lib/formatDate";
import { isCreditTerms, isReadyToShip, notReadyReason } from "@/lib/orderReady";
import { cancelRefusal, confirmRefusal } from "@/lib/orderRules";
import { canEditOrder } from "@/lib/orderEdit";
import WarehouseItemsEdit from "@/components/WarehouseItemsEdit";
import { adjustOrderByWarehouseAction, returnOrderItemsAction } from "../actions";
import ReturnItems, { type ReturnShopOption } from "@/components/ReturnItems";
import { RETURN_CANCELLED, returnAccess } from "@/lib/orderReturn";
import { listClients } from "@/lib/repo/clients";
import { myItems, warehouseEditRefusal } from "@/lib/warehouseOrderEdit";
import { getClientById } from "@/lib/repo/clients";
import { farmPayments } from "@/lib/orderMoney";
import {
  canFillRegions,
  isOwnShop,
  farmScopeFor,
  isRetailOrder,
  isOwnClientOrder,
  isRetailRole,
  retailLabel,
  retailTerritoryFor,
} from "@/lib/retail";
import CancelOrder from "@/components/CancelOrder";
import DeleteOrder from "@/components/DeleteOrder";
import OrderDirection from "@/components/OrderDirection";
import { directionEditRefusal, directionForCity } from "@/lib/direction";
import { pickupPointFor } from "@/lib/pickupPoints";
import { adminDeleteSummary } from "@/lib/orderDelete";
import { listPayments } from "@/lib/repo/payments";
import PaymentPanel from "@/components/PaymentPanel";
import PageHeader from "@/components/PageHeader";
import Watermark from "@/components/Watermark";
import Section, { Fact, SECTION_TONE, type SectionTone } from "@/components/Section";
import Icon from "@/components/Icon";
import clsx from "clsx";
import { orderCode } from "@/lib/paymentStage";
import { DEBT_OVERDUE_DAYS } from "@/lib/constants";
import { canEditFinance } from "@/lib/financeAccess";
import { canOpen } from "@/lib/access";
import { paymentHistory, realizationsOf } from "@/lib/payments";
import { withBotName } from "@/lib/botIdentity";
import { canRepeatFrom, newClientOrderHref } from "@/lib/repeatOrder";
import { orderOutOfScope } from "@/lib/repo/cityScopeGate";

export const dynamic = "force-dynamic";

/** Дней между двумя «ГГГГ-ММ-ДД»: сколько висит долг после доставки. */
function dayDiff(from: string, to: string): number {
  const [y1, m1, d1] = from.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  if (!y1 || !y2) return 0;
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export default async function OrderDetailPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  const loaded = await getOrderById(params.id);
  if (!loaded) notFound();

  // Менеджер города чужую заявку не открывает и по прямой ссылке (`cityScope.ts`).
  if (await orderOutOfScope(loaded, session?.user)) notFound();

  const role = session?.user?.role;
  // Карточка клиента открыта не всем, кто видит заявку (склад, маркетолог) — им имя клиента без ссылки.
  const clientLinks = canOpen(role, "/clients/x");
  const myEmail = session?.user?.email?.toLowerCase() ?? "";
  // Склад региона, который ведёт менеджер (Салтанат — «Астана», `officeStore.ts`).
  const myStore = normalizeStore(session?.user?.store);
  // Зав. складом видит только свой цветок — кроме СВОЕЙ заявки в регион: её она
  // составила сама, включая чужой цветок, и прятать от неё собственную заявку
  // было бы просто поломкой (`farmScopeFor`).
  const farm = farmScopeFor({ role, farm: session?.user?.farm, order: loaded, email: myEmail });

  // Розница и продажи наружу разделены и здесь, иначе прямая ссылка обходила бы
  // фильтр списка. Менеджер розницы видит только своё направление; обычный
  // менеджер и бухгалтер розничную заявку не открывают вовсе — им в ней нечего
  // делать, а бухгалтеру ещё и незачем: денег по ней не бывает.
  const territory = retailTerritoryFor(role);
  const retail = isRetailOrder(loaded);
  // Оптовый объём на город: клиента нет, счёта нет, а деньги подтверждает
  // бухгалтер отдельной суммой.
  const region = isRegionOrder(loaded);
  // Отгрузка в РФ с ценами в рублях (`rubShipment.ts`): та же заявка по региону, но с клиентом и рублёвыми ценами.
  const rub = region && hasRubPrices(loaded);
  // Своя клиентская заявка менеджера розницы (мелкий заказ) — открывается.
  // Склад офиса (Руслан — он же розница Алматы) открывает офисные заявки целиком.
  const officeOrder = isOfficeRole(role) && loaded.store === "office";
  if (!officeOrder && territory && !isOwnClientOrder(loaded, myEmail) && (!retail || loaded.retail !== territory)) {
    notFound();
  }
  if (retail && (role === ROLES.MANAGER || role === ROLES.ACCOUNTANT || role === ROLES.MARKETER)) notFound();

  // Зав. складом видит в заявке только свои позиции. Если своего цветка в заявке
  // нет — заявка для неё не существует, чтобы нельзя было открыть её по прямой ссылке.
  const ownItems = farm
    ? loaded.items.filter((i) => getFarmFor(i.flowerType) === farm)
    : loaded.items;
  if (farm && ownItems.length === 0) notFound();

  // Заявка для зав. складом урезается до её позиций, и сумма пересчитывается.
  // Полученные деньги надо урезать в той же пропорции: оплата приходит одной
  // суммой за всю заявку, и оставить её целиком значило бы показать зав.
  // складом Есентая «получено 800 000 из 300 000» — то есть деньги за розы.
  const scopedTotal = ownItems.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  const order = farm
    ? {
        ...loaded,
        items: ownItems,
        totalAmount: scopedTotal,
        paidAmount:
          loaded.totalAmount > 0 ? (loaded.paidAmount * scopedTotal) / loaded.totalAmount : 0,
      }
    : loaded;

  const [allShipments, allClaims, users, client, allPayments, allKaspiInvoices, allWaybills, settingsNow] = await Promise.all([
    listShipments(),
    listClaims(),
    listUsers(),
    loaded.clientId ? getClientById(loaded.clientId) : Promise.resolve(null),
    // Платежи нужны только тем, кто видит деньги заявки; складу — нет.
    farm || retail ? Promise.resolve([]) : listPayments(),
    // Счета Kaspi — для блока «на какой номер счёт» (`OrderKaspiPhone`); складу и рознице он не нужен.
    farm || retail || isNotASale(loaded) ? Promise.resolve([]) : listKaspiInvoices(),
    // Накладные клиенту (`waybill.ts`) — только у продажи клиенту.
    waybillOrderRefusal(loaded) ? Promise.resolve([]) : listWaybills(),
    waybillOrderRefusal(loaded) ? Promise.resolve({} as Record<string, string>) : settingsMap().catch(() => ({} as Record<string, string>)),
  ]);
  const orderPayments = allPayments
    .filter((p) => p.orderId === loaded.orderId)
    .map((p) => ({
      paymentId: p.paymentId,
      date: p.date,
      amount: p.amount,
      farm: p.farm,
      method: p.method,
      enteredOn: (p.createdAt || "").slice(0, 10),
      flowerType: p.flowerType || "",
    }));
  // Бухгалтер работает с оплатой прямо на заявке (просьба Юлии: «неудобно
  // заходить в заявку, потом искать её в неоплаченных и ставить отметку»).
  const canTakeMoney = canEditFinance(role) && !farm && !retail && !isRegionOrder(loaded);

  // Счёт по компаниям. Компанию не выбирают руками: роза и эустома идут от Rose
  // Farm, хризантема от Есентая, а в смешанной заявке счетов два, и клиент
  // платит двумя переводами. Считаем по ПОЛНОЙ заявке, а не по урезанной для
  // склада, и зав. складом этот блок не показываем: чужие деньги её не
  // касаются, а свои она видит в сумме своих позиций.
  // По заявке в наш магазин счетов нет вовсе — показывать нечего.
  const invoice = farm || retail ? [] : farmPayments(loaded);
  const kaspiOfClient =
    client && client.paymentMethod === KASPI_METHOD
      ? [client.kaspiPay1, client.kaspiPay2].filter(Boolean)
      : [];
  const shipments = allShipments.filter((s) => s.orderId === order.orderId);

  // Накладные клиенту (19.11.2026): что ушло в WhatsApp после отгрузки и что отгружено без накладной. Зав. складом —
  // только накладные на свой цветок (в `order` у неё и так только её позиции).
  const orderWaybills = allWaybills
    .filter((w) => w.orderId === loaded.orderId && w.status !== "duplicate" && w.doc)
    .filter((w) => !farm || w.doc!.lines.every((l) => l.farm === farm))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const ownItemIds = new Set(order.items.map((i) => i.itemId));
  const waybillPending = waybillOrderRefusal(loaded)
    ? 0
    : uncoveredShipments(shipments, allWaybills.filter((w) => w.orderId === loaded.orderId))
        .filter((s) => ownItemIds.has(s.itemId))
        .reduce((sum, s) => sum + s.quantity, 0);
  // «Отправляется» дольше пяти минут — отправка оборвалась (функцию сняли на полпути): показываем как неотправленную,
  // с кнопкой, иначе строка держала бы отгрузку за собой вечно.
  const waybillStuck = (w: { status: string; createdAt: string }) => w.status === "sending" && Date.now() - Date.parse(w.createdAt) > 5 * 60000;
  const waybillViews: WaybillView[] = orderWaybills.map((w) => ({
    waybillId: w.waybillId,
    number: w.number,
    when: formatMoment(w.sentAt || w.createdAt),
    stems: w.stems,
    amountText: moneyExact(w.amount),
    status: waybillStuck(w) ? "failed" : w.status,
    statusText: WAYBILL_STATUS_LABELS[waybillStuck(w) ? "failed" : w.status],
    note: w.status === "sent" ? "" : waybillStuck(w) ? "отправка оборвалась — нажмите «Отправить»" : w.note,
    sentTo:
      w.status === "sent" && w.phone
        ? `на …${w.phone.slice(-4)} · ${w.line === "leads" ? "с номера Земфиры" : w.line.startsWith("m-") ? "с номера менеджера" : "с основного номера"}`
        : "",
    url: publicWaybillUrl(siteOrigin(), w.waybillId, waybillFileName(w.doc!)),
  }));
  // «Уйдёт сама» пишем, только если автомат эту отгрузку действительно возьмёт: включён, и она не старше его пределов.
  const waybillAutoNow = waybillAuto(settingsNow);
  const waybillWillAuto =
    waybillAutoNow.on &&
    planWaybill({ order: loaded, shipments, waybills: allWaybills.filter((w) => w.orderId === loaded.orderId), mode: "auto", since: waybillAutoNow.since, now: new Date() }) !== null;
  const canSendWaybill = !waybillSendRefusal({ role, email: myEmail, order: loaded, cardManagerEmail: client?.managerEmail });

  // Номер Kaspi для счёта по заявке (19.11.2026, `orderKaspiPhone.ts`): на какой номер пойдёт счёт и кто может его
  // поменять. Блок есть, пока по заявке ждём денег; оплаченной он не нужен.
  const kaspiNow = kaspiPhoneOfOrder(loaded, client);
  const kaspiEditRefusal = kaspiPhoneEditRefusal({ role, email: myEmail, order: loaded, cardManagerEmail: client?.managerEmail });
  const showKaspiPhone =
    !farm && !retail && !isNotASale(loaded) && loaded.status !== ORDER_STATUSES.CANCELLED && loaded.totalAmount - loaded.paidAmount > 1;
  const kaspiBlock = showKaspiPhone ? (
    <OrderKaspiPhone
      orderId={loaded.orderId}
      current={kaspiNow.phone ? prettyKaspiPhone(kaspiNow.phone) : ""}
      source={kaspiNow.source === "order" ? "указан в заявке" : kaspiNow.source === "card" ? "из карточки клиента" : kaspiNow.source === "phone" ? "телефон клиента" : ""}
      cardNumbers={Array.from(new Set([client?.kaspiPay1, client?.kaspiPay2].map((n) => kaspiPhone(n)).filter(Boolean))).map(prettyKaspiPhone)}
      waiting={allKaspiInvoices
        .filter((i) => i.orderId === loaded.orderId && isOpenKaspiStatus(i.status) && i.status !== "cancelling")
        .map((i) => ({ phone: prettyKaspiPhone(kaspiPhone(i.phone) || i.phone), amount: Math.round(i.amount), farmLabel: farmLabel(i.farm) }))}
      canEdit={kaspiEditRefusal === ""}
      canRemember={!!client && (role === ROLES.ADMIN || role === ROLES.SALES_HEAD || client.managerEmail === myEmail)}
    />
  ) : null;

  // Рекламации показываем всем, кто видит заявку: складу тоже полезно знать,
  // что по этой отгрузке была жалоба. Заводить может только свой менеджер.
  const nameByEmail = withBotName(new Map(users.map((u) => [u.email, u.name || u.email])));
  const claims: OrderClaimRow[] = allClaims
    .filter((c) => c.orderId === order.orderId)
    .map((c) => ({
      claimId: c.claimId,
      createdAt: c.createdAt,
      reason: c.reason,
      comment: c.comment,
      status: c.status,
      decidedAt: c.decidedAt,
      decision: c.decision,
      managerName: nameByEmail.get(c.managerEmail) ?? c.managerEmail,
    }));
  const canCreateClaim =
    role === ROLES.ADMIN ||
    (role === ROLES.MANAGER && order.managerEmail === session?.user?.email?.toLowerCase());
  // Отгружает только склад, и только по заявке, которую подтвердил менеджер и
  // провёл бухгалтер. Менеджеру кнопка не нужна вовсе: он не собирает цветок.
  const isWarehouse = role === "warehouse" || role === "admin";
  const openOrder = order.status !== "shipped" && order.status !== "cancelled";
  const ready = isReadyToShip(order);
  // Офисную заявку отгружает склад офиса (`officeStore.ts`) — у основного склада кнопки нет.
  // Заявку регионального склада отгружает менеджер региона (Салтанат — склад Астаны).
  const storeKeeper = role === ROLES.MANAGER && myStore !== "" && normalizeStore(loaded.store) === myStore;
  const canShip = (isWarehouse || storeKeeper) && openOrder && ready && shipStoreRefusal(role, loaded.store, myStore) === "";
  const shipBlockedReason = isWarehouse && openOrder && !ready ? notReadyReason(order) : "";
  // Этап и «чей ход» — та же функция, что в списках (`orderStage`).
  const stage = orderStage(order, localDayKey());
  const managerNames = nameIndex(users);
  // Кнопку отмены показываем только тому, кто действительно может отменить, —
  // правила те же, что проверит сервер (src/lib/orderRules.ts).
  const canCancel = cancelRefusal(order, role, session?.user?.email) === "";
  // Кнопка правки — по тому же правилу, что проверит сервер. Заявку, урезанную
  // до своего цветка (зав. складом), править отсюда нельзя: она видит не всю
  // заявку, и «сохранить» стёрло бы чужие позиции. Поэтому правила спрашиваем
  // по ПОЛНОЙ заявке, а кнопку показываем, только когда показана она вся.
  // Исключение — свой опт на город у зав. складом: он заведён только её цветком,
  // значит показан целиком, и править его ей можно.
  const shownWhole = !farm || (region && order.items.length === loaded.items.length);
  // Отгрузку в РФ правят по своим правилам (`rfEdit.ts`): она отгружена с первой минуты, и обычное «отгруженное не
  // правится» закрыло бы её от всех, кроме администратора.
  const rf = isRfShipment(loaded);
  const canEdit = rf
    ? rfEditRefusal(loaded, role, role === ROLES.WAREHOUSE ? session?.user?.farm ?? "" : null) === ""
    : shownWhole && canEditOrder(loaded, role, session?.user?.email);
  // «Повторить» — новая заявка тому же клиенту с теми же позициями (цены — текущие).
  const repeatHref =
    !farm && canRepeatFrom(loaded, role, myEmail) ? newClientOrderHref(role, loaded.clientId, loaded.orderId) : "";

  // Правка склада — отдельная дверь с отдельными правилами: свой цветок, только
  // количество, ростовка и цена. Считаем по ПОЛНОЙ заявке (`loaded`), а не по
  // урезанной под производство: чужие позиции не правятся, но их сумма входит
  // в итог, и без неё «сумма станет» показывала бы не ту цифру.
  const canWarehouseAdjust = warehouseEditRefusal(loaded, role, session?.user?.farm ?? null) === "";
  const warehouseItems = myItems(loaded, session?.user?.farm ?? null);
  const otherItemsTotal = loaded.items
    .filter((i) => !warehouseItems.some((m) => m.itemId === i.itemId))
    .reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);
  // Возврат и перемещение в наш магазин (src/lib/orderReturn.ts): менеджер своей
  // заявки, зав. складом по своему цветку, администратор. Правила считаются по
  // ПОЛНОЙ заявке: без чужих строк не понять, опустеет ли она после возврата.
  const returnRights = returnAccess(loaded, role, myEmail, session?.user?.farm ?? null);
  const returnShops: ReturnShopOption[] =
    returnRights.refusal === "" && returnRights.canMove
      ? (await listClients())
          .filter((c) => isOwnShop(c) && c.active)
          .sort((a, b) => a.name.localeCompare(b.name, "ru"))
          .map((c) => ({ clientId: c.clientId, name: c.name, retail: c.retail }))
      : [];
  // Складу чужие строки нужны только чтобы понять «опустеет ли заявка»: цену,
  // сорт и ростовку чужого цветка в страницу не отдаём (грабли 1.1-ter).
  const returnOrder = {
    ...loaded,
    items: loaded.items.map((i) =>
      returnRights.itemIds.includes(i.itemId) ? i : { ...i, unitPrice: 0, variety: "", grade: "" }
    ),
  };

  // Удалять заявку совсем может администратор — любую (решение владельца):
  // вместе с ней уходят платежи и рекламации, а про отгруженное окно спросит,
  // вернуть ли стебли. Что именно уйдёт — считается здесь и показывается ДО
  // нажатия; сервер пересчитывает то же самое сам (src/lib/orderDelete.ts).
  const canDelete = role === ROLES.ADMIN;
  const deleteInfo = adminDeleteSummary({
    order: loaded,
    shipments: allShipments.filter((s) => s.orderId === loaded.orderId),
    payments: allPayments.filter((p) => p.orderId === loaded.orderId).length,
    claims: allClaims.filter((c) => c.orderId === loaded.orderId).length,
  });
  // Направление отгрузки менеджер ставит и правит сам (решение владельца:
  // «пусть менеджер сам заявку по Киргизии делает, без РОПа»). Правило то же,
  // что проверит сервер, и считается по ПОЛНОЙ заявке: зав. складом видит её
  // урезанной до своего цветка, и трогать направление оттуда незачем.
  // Склад отгрузки (подсклад «Офис») — показываем у клиентских заявок; менять
  // можно, пока ничего не отгружено (`storeChangeRefusal` — то же, что на сервере).
  const showStore = !loaded.kind && !loaded.retail;
  const storeTargets: { code: StoreCode; label: string }[] = showStore
    ? (["", "office", ...REGION_STORES.map((r) => r.code)] as StoreCode[])
        .filter(
          (to) =>
            storeChangeRefusal({ role: role ?? "", isOwner: loaded.managerEmail.toLowerCase() === myEmail, order: loaded, to, actorStore: role === "manager" ? session?.user?.store : "" }) === ""
        )
        .map((code) => ({ code, label: STORE_LABELS[code] }))
    : [];
  const canChangeStore = storeTargets.length > 0;
  const canSetOrderDirection =
    !farm &&
    directionEditRefusal({
      role,
      actorEmail: myEmail,
      orderManagerEmail: loaded.managerEmail,
      direction: loaded.direction,
      isShop: Boolean((loaded.retail || "").trim()),
      isRegion: region,
    }) === "";
  // Пока направления нет, подставляем угаданное по городу клиента — как в
  // списке РОПа: предложенное уже выбрано, и нажатие ровно одно. Записывать оно
  // ничего не записывает, человек видит его до сохранения.
  const suggestedDirection = directionForCity(client?.city);
  const directionHint = client?.city ? `Город клиента — ${client.city}` : "";
  // Склад для самовывоза в городе клиента (16.11.2026, адреса владельца — `pickupPoints.ts`).
  const pickup = pickupPointFor(client?.city);

  // Склад отгрузки хризантемы: Есентай ⇄ Rose Farm (`farmSwitch.ts`). Зав. складом отдаёт соседу позиции своего
  // производства, администратор — любые. Остаток соседнего склада цифрой не показываем — только «есть / не хватает».
  const switchable = switchableItems(loaded, role, role === ROLES.WAREHOUSE ? session?.user?.farm ?? "" : null);
  let farmSwitchGroups: FarmSwitchGroup[] = [];
  if (switchable.length > 0) {
    const stock = new Map<string, number>();
    for (const b of await listBatches()) {
      if ((b.store || "").trim() || b.quantityRemaining <= 0) continue;
      const key = `${b.flowerType}|${b.variety}|${b.grade}`;
      stock.set(key, (stock.get(key) ?? 0) + b.quantityRemaining);
    }
    const byTarget = new Map<string, FarmSwitchGroup>();
    for (const i of switchable) {
      const to = switchTarget(i.flowerType);
      const group: FarmSwitchGroup = byTarget.get(to) ?? { toLabel: farmLabel(getFarmFor(to)), fromLabel: farmLabel(getFarmFor(i.flowerType)), items: [] };
      group.items.push({
        itemId: i.itemId,
        title: `${i.variety} · ${formatGrade(i.grade)}`,
        quantity: i.quantity,
        enough: (stock.get(`${to}|${i.variety}|${i.grade}`) ?? 0) >= i.quantity,
      });
      byTarget.set(to, group);
    }
    farmSwitchGroups = Array.from(byTarget.values());
  }

  // Цвет денежных разделов — по состоянию: оплачено — зелёный, ждём — жёлтый,
  // долг старше срока — красный (DEBT_OVERDUE_DAYS после доставки).
  const leftToPay = order.totalAmount - order.paidAmount;
  const hasInvoice = !region && !retail && !farm;
  const debtDays = order.deliveryDate ? Math.max(0, dayDiff(order.deliveryDate, localDayKey())) : 0;
  const moneyTone: SectionTone = !hasInvoice
    ? "neutral"
    : leftToPay <= 1 && order.paidAmount > 0
      ? "good"
      : isConsignment(order)
        ? "neutral"
        : debtDays > DEBT_OVERDUE_DAYS
          ? "bad"
          : "warn";
  const stems = order.items.reduce((s, i) => s + i.quantity, 0);

  return (
    <div>
      {/* Новый вид по прототипу владельца (19.10.2026): белая полоса сверху с номером и кнопками, ниже две колонки —
          слева сводка заявки и что делать дальше, справа позиции, деньги и отгрузки. */}
      <PageHeader
        area="orders"
        title={`№ ${orderCode(order.orderId)}`}
        eyebrow={rub ? "Отгрузка в РФ · цены в рублях" : rf ? "Отгрузка в РФ · цены в рублях не указаны" : region ? "Опт в регион" : retail ? "Заявка магазину" : undefined}
        subtitle={
          <>
            {retail && `${retailLabel(order.retail)} · наш магазин · `}
            Создана {formatMoment(order.createdAt)} · {personName(order.managerEmail, managerNames)}
          </>
        }
        actions={
          <>
            {repeatHref && (
              <Link href={repeatHref} className="btn-secondary" title="Новая заявка с теми же позициями">
                Повторить
              </Link>
            )}
            {canEdit && (
              <Link href={`/orders/${order.orderId}/edit`} className="btn-secondary">
                Изменить
              </Link>
            )}
          </>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[380px_minmax(0,1fr)] items-start">
      <div className="min-w-0">
      <div className="card mb-5 relative overflow-hidden">
        <Watermark />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-ink-muted">{rub ? "Сумма в рублях" : region ? "Объём" : "Сумма"}</div>
            <div className="font-display text-[30px] leading-tight font-extrabold tabular-nums">
              {rub ? formatRub(rubTotal(order.items)) : region ? `${stems.toLocaleString("ru-RU")} шт.` : moneyExact(order.totalAmount)}
            </div>
            {rf && !rub && canEdit && (
              <Link href={`/orders/${order.orderId}/edit`} className="mt-1 inline-block text-sm text-accent hover:underline">
                Указать клиента и цены в рублях
              </Link>
            )}
            {hasInvoice && (
              <span className={clsx("badge mt-1", SECTION_TONE[moneyTone].chip)}>
                {moneyTone === "good"
                  ? "оплачено"
                  : isConsignment(order)
                    ? "на точку"
                    : order.paidAmount > 0
                      ? `остаток ${moneyExact(leftToPay)}`
                      : moneyTone === "bad"
                        ? `не оплачено · ${debtDays} дн.`
                        : "не оплачено"}
              </span>
            )}
          </div>
          <OrderStageBadge stage={stage} />
        </div>
        <div className="mt-4 pt-4 border-t border-line-hairline">
          <div className="text-xs text-ink-muted">{region ? "Регион" : "Клиент"}</div>
          <div className="font-display text-[17px] font-bold leading-snug mt-0.5 break-words">
            {rub ? (
              `${order.direction} · ${order.clientName}`
            ) : region ? (
              order.direction || "—"
            ) : order.clientId && clientLinks ? (
              <Link href={`/clients/${order.clientId}`} className="hover:text-accent">
                {order.clientName}
              </Link>
            ) : (
              order.clientName
            )}
          </div>
          <div className="text-xs text-ink-muted font-mono mt-1">{order.orderId}</div>
          {farm && <p className="text-xs text-ink-muted mt-1">показаны только позиции {farmLabel(farm)}</p>}
        </div>
        {canEdit && !order.deliveryDate && (
          <div className="mt-4 rounded-xl bg-status-warning/10 px-3 py-2.5 text-sm text-status-warning-ink flex items-center gap-2">
            <Icon name="calendar" className="w-4 h-4 flex-none" />
            <span>
              Нет даты доставки — склад не увидит заявку.{" "}
              <Link href={`/orders/${order.orderId}/edit`} className="underline font-medium">
                Указать дату
              </Link>
            </span>
          </div>
        )}
      </div>

      {/* Где заявка и чей ход — одной строкой над всем остальным. Раньше
          статус «Новая» стоял у каждой заявки, а что мешает её собрать и от
          кого это зависит, приходилось собирать из трёх блоков ниже. */}
      {stage.actor && (
        <div
          className={clsx(
            "card !py-3 mb-5 flex flex-wrap items-center justify-between gap-3 border-l-4",
            stage.lateDays > 0 ? "!border-l-status-critical" : stage.tone === "ready" ? "!border-l-accent" : "!border-l-status-warning"
          )}
        >
          <div className="text-sm flex items-start gap-3">
            <span
              className={clsx(
                "w-8 h-8 rounded-full grid place-items-center flex-none",
                stage.lateDays > 0
                  ? "bg-status-critical/10 text-status-critical"
                  : stage.tone === "ready"
                    ? "bg-accent-soft text-accent"
                    : "bg-status-warning/15 text-status-warning-ink"
              )}
            >
              <Icon name={stage.tone === "ready" ? "truck" : "arrow"} className="w-4 h-4" />
            </span>
            <div>
            <div className="text-xs uppercase tracking-[0.12em] text-ink-muted">Следующий шаг · {stage.actor}</div>
            <div className="font-medium text-[15px]">{stage.next}</div>
            {stage.lateDays > 0 && (
              <div className="text-status-critical mt-0.5">
                Доставка была {formatDay(order.deliveryDate)} — {stage.lateDays} дн. назад, а заявка не отгружена
              </div>
            )}
            </div>
          </div>
          {canShip && (
            <Link href={`/warehouse/ship/${order.orderId}`} className="btn-primary">
              Отгрузить
            </Link>
          )}
        </div>
      )}

      <ReadyChecks
        orderId={order.orderId}
        managerConfirmed={order.managerConfirmed}
        paid={order.paid}
        paidAt={order.paidAt}
        paymentMethod={order.paymentMethod}
        paidAmount={order.paidAmount}
        totalAmount={order.totalAmount}
        retail={order.retail}
        kind={order.kind}
        consignment={isConsignment(order)}
        creditTerms={isCreditTerms(order.clientPaymentTerms) ? order.clientPaymentTerms : ""}
        invoiceSentAt={order.invoiceSentAt}
        // Та же функция, что проверяет сервер: своя копия условия здесь отстала
        // и не пустила РОПа (02.10.2026, «не могу подтверждение сделать»).
        canConfirm={confirmRefusal(order, role, myEmail, !order.managerConfirmed) === ""}
      />

      {shipBlockedReason && (
        <div className="card mb-5 text-sm text-ink-secondary">
          <span className="font-medium text-ink-primary">Отгрузка закрыта:</span>{" "}
          {shipBlockedReason}
        </div>
      )}

      <Section
        tone={region ? "order" : "client"}
        icon={region ? "route" : "client"}
        title={region ? "Регион и доставка" : "Клиент и доставка"}
      >
        <div className="grid gap-y-3">
          {/* У городской заявки контрагента нет по замыслу: показывать «Клиент —
              Астана» значило бы выдумать клиента, которого не существует. */}
          {region ? (
            <>
              <Fact icon="route" label="Регион">
                <span className="font-medium">{order.direction || "—"}</span>
              </Fact>
              {rub && (
                <Fact icon="client" label="Клиент">
                  <span className="font-medium">{order.clientName}</span>
                </Fact>
              )}
              {rub && order.notes && (
                <Fact icon="note" label="Комментарий">
                  <span className="whitespace-pre-wrap">{order.notes}</span>
                </Fact>
              )}
            </>
          ) : (
            <>
              <Fact icon="client" label="Клиент">
                {order.clientId && clientLinks ? (
                  <Link href={`/clients/${order.clientId}`} className="font-medium text-section-client hover:underline">
                    {order.clientName}
                  </Link>
                ) : (
                  <span className="font-medium">{order.clientName}</span>
                )}
              </Fact>
              <Fact icon="phone" label="Телефон">
                {order.clientPhone ? (
                  <a href={`tel:${order.clientPhone.replace(/[^\d+]/g, "")}`} className="tabular-nums hover:text-accent">
                    {order.clientPhone}
                  </a>
                ) : (
                  "—"
                )}
              </Fact>
              {pickup && (
                <Fact icon="route" label="Самовывоз">
                  {pickup.address} <span className="text-ink-muted">· {pickup.city}</span>
                </Fact>
              )}
            </>
          )}
          <Fact icon="calendar" label="Дата доставки" tone={!order.deliveryDate ? "warn" : undefined}>
            {order.deliveryDate ? (
              <span className="font-medium">{formatDay(order.deliveryDate)}</span>
            ) : (
              <span className="text-status-warning-ink">не указана</span>
            )}
          </Fact>
          {!region && (order.direction || canSetOrderDirection) && (
            <div className="min-w-0">
              <div className="min-w-0">
                <OrderDirection
                  orderId={order.orderId}
                  direction={order.direction}
                  editable={canSetOrderDirection}
                  suggested={suggestedDirection}
                  hint={directionHint}
                />
              </div>
            </div>
          )}
          {showStore && (loaded.store || canChangeStore) && (
            <div className="min-w-0">
              <div className="min-w-0">
                <OrderStoreSwitch orderId={order.orderId} store={loaded.store} targets={storeTargets} />
              </div>
            </div>
          )}
          {!region && order.notes && (
            <div>
              <Fact icon="note" label="Комментарий">
                {order.notes}
              </Fact>
            </div>
          )}
        </div>
      </Section>

      {(canCancel || canDelete) && (
        <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2">
          {canCancel && <CancelOrder orderId={order.orderId} />}
          {canDelete && (
            <DeleteOrder
              orderId={order.orderId}
              paidAmount={deleteInfo.paidAmount}
              payments={deleteInfo.payments}
              claims={deleteInfo.claims}
              shippedStems={deleteInfo.shippedStems}
            />
          )}
        </div>
      )}
      </div>

      <div className="min-w-0">
      <Section
        tone="stock"
        icon="box"
        title="Позиции"
        aside={
          <span className="text-ink-muted tabular-nums">
            {order.items.length} поз. · {stems.toLocaleString("ru-RU")} шт.
          </span>
        }
        flush
      >
      <div className="table-scroll table-cards border-t border-line-hairline">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-ink-secondary border-b border-line-hairline bg-surface-plane/60">
              <th className="px-4 py-3 font-medium">Позиция</th>
              <th className="px-4 py-3 font-medium">Заказано</th>
              <th className="px-4 py-3 font-medium">Отгружено</th>
              {/* У городской заявки цены нет по замыслу — две колонки нулей
                  только заставляли бы гадать, не забыли ли их заполнить. */}
              {!region && <th className="px-4 py-3 font-medium">Цена</th>}
              {!region && <th className="px-4 py-3 font-medium">Сумма</th>}
              {rub && <th className="px-4 py-3 font-medium">Цена, ₽</th>}
              {rub && <th className="px-4 py-3 font-medium">Сумма, ₽</th>}
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.itemId} className="border-b border-line-hairline last:border-0">
                <td className="px-4 py-3 font-medium">
                  {FLOWER_TYPE_LABELS[item.flowerType]} {item.variety} · {formatGrade(item.grade)}
                </td>
                <td className="px-4 py-3 tabular-nums" data-label="Заказано">{item.quantity.toLocaleString("ru-RU")}</td>
                <td className="px-4 py-3 tabular-nums" data-label="Отгружено">
                  {item.shippedQuantity.toLocaleString("ru-RU")} / {item.quantity.toLocaleString("ru-RU")}
                </td>
                {!region && (
                  <td className="px-4 py-3 tabular-nums" data-label="Цена">{moneyExact(item.unitPrice)}</td>
                )}
                {!region && (
                  <td className="px-4 py-3 font-medium tabular-nums" data-label="Сумма">
                    {moneyExact(item.quantity * item.unitPrice)}
                  </td>
                )}
                {rub && (
                  <td className="px-4 py-3 tabular-nums" data-label="Цена, ₽">{item.priceRub ? formatRub(item.priceRub) : "—"}</td>
                )}
                {rub && (
                  <td className="px-4 py-3 font-medium tabular-nums" data-label="Сумма, ₽">
                    {item.priceRub ? formatRub(item.quantity * item.priceRub) : "—"}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={region ? 1 : 4} className="px-4 py-3 text-right text-ink-secondary">
                Итого
              </td>
              {rub ? (
                <>
                  <td colSpan={3} className="px-4 py-3 font-semibold">
                    {order.items.reduce((s, i) => s + i.quantity, 0).toLocaleString("ru-RU")} шт.
                  </td>
                  <td className="px-4 py-3 font-display text-base font-extrabold tabular-nums whitespace-nowrap">
                    {formatRub(rubTotal(order.items))}
                  </td>
                </>
              ) : region ? (
                <td colSpan={2} className="px-4 py-3 font-semibold">
                  {order.items.reduce((s, i) => s + i.quantity, 0).toLocaleString("ru-RU")} шт.
                </td>
              ) : (
                <td className="px-4 py-3 font-display text-base font-extrabold tabular-nums whitespace-nowrap">
                  {moneyExact(order.totalAmount)}
                </td>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
      </Section>

      {farmSwitchGroups.length > 0 && (
        <Section tone="neutral" icon="box" title="Склад отгрузки хризантемы">
          <FarmSwitch orderId={order.orderId} groups={farmSwitchGroups} />
        </Section>
      )}

      {!region && invoice.length > 0 && !canTakeMoney && (
        <Section tone={moneyTone} icon="wallet" title={invoice.length > 1 ? "Счета по компаниям" : "Счёт"}>
          <div className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-2 gap-3 text-sm">
            {invoice.map((f) => {
              const left = Math.max(0, f.amount - f.paidAmount);
              return (
                <div key={f.farm}>
                  <div className="label">{f.farmLabel}</div>
                  <div className="font-medium tabular-nums">
                    {Math.round(f.amount).toLocaleString("ru-RU")} ₸
                  </div>
                  <div
                    className={
                      left <= 1
                        ? "text-xs text-status-good-ink"
                        : f.paidAmount > 0
                          ? "text-xs text-status-warning-ink"
                          : "text-xs text-ink-muted"
                    }
                  >
                    {left <= 1
                      ? "оплачено"
                      : f.paidAmount > 0
                        ? `получено ${Math.round(f.paidAmount).toLocaleString("ru-RU")} ₸ · остаток ${Math.round(left).toLocaleString("ru-RU")} ₸`
                        : "не оплачено"}
                  </div>
                </div>
              );
            })}
          </div>
          {(kaspiOfClient.length > 0 || order.paymentMethod) && (
            <p className="text-xs text-ink-muted mt-2">
              {order.paymentMethod && `Оплата: ${order.paymentMethod}.`}
              {kaspiOfClient.length > 0 && ` Kaspi клиента: ${kaspiOfClient.join(" / ")}.`}
            </p>
          )}
          {kaspiBlock && <div className="mt-3">{kaspiBlock}</div>}
          {/* Реализации 1С — по одной на цветок: розу и эустому продаёт одна
              компания, но в 1С это два документа, и у каждого своя сумма
              (просьба бухгалтера). У заявки из одного цветка — одна строка. */}
          {(() => {
            const list = realizationsOf(loaded.items, loaded.realization1c);
            if (list.length < 2 && !loaded.realization1c) return null;
            return (
              <div className="mt-3 text-sm">
                <div className="label">{list.length > 1 ? "Реализации в 1С" : "Реализация в 1С"}</div>
                <ul className="space-y-0.5">
                  {list.map((r) => (
                    <li key={r.flowerType} className="tabular-nums">
                      <span className="capitalize">{r.label}</span> — {Math.round(r.amount).toLocaleString("ru-RU")} ₸
                      <span className="text-ink-muted"> · № {r.number || "не вписан"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()}
          {/* Какими частями платил клиент — видно всем, кто видит счёт. */}
          {!canTakeMoney && orderPayments.length > 0 && (
            <div className="mt-3 text-sm">
              <div className="label">Платежи</div>
              <ul className="space-y-0.5">
                {paymentHistory(loaded.paidAmount, orderPayments).rows.map((p) => (
                  <li key={p.paymentId} className="tabular-nums">
                    {Math.round(p.amount).toLocaleString("ru-RU")} ₸
                    <span className="text-ink-muted">
                      {" "}
                      · {formatDay(p.date)} · {p.method}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>
      )}

      {canTakeMoney && (
        <Section
          tone={moneyTone}
          icon="wallet"
          title={invoice.length > 1 ? "Оплата · счета по компаниям" : "Оплата"}
          aside={
            (kaspiOfClient.length > 0 || order.paymentMethod) && (
              <span className="text-xs text-ink-muted">
                {order.paymentMethod && `менеджер указал: ${order.paymentMethod}`}
              </span>
            )
          }
        >
          {invoice.length > 1 && (
            <div className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-2 gap-3 text-sm mb-4">
              {invoice.map((f) => {
                const left = Math.max(0, f.amount - f.paidAmount);
                return (
                  <div key={f.farm} className="rounded-lg bg-surface-plane px-3 py-2">
                    <div className="text-xs text-ink-muted">{f.farmLabel}</div>
                    <div className="font-display font-bold tabular-nums">{Math.round(f.amount).toLocaleString("ru-RU")} ₸</div>
                    <div className={left <= 1 ? "text-xs text-status-good-ink" : "text-xs text-status-warning-ink"}>
                      {left <= 1 ? "оплачено" : `остаток ${Math.round(left).toLocaleString("ru-RU")} ₸`}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {isConsignment(loaded) ? (
            <div className="space-y-2 text-sm">
              <p>
                Это перемещение на нашу точку на базаре — не продажа. Деньги точки бухгалтер вносит отчётом за
                день: сколько пришло на Kaspi и наличными.
              </p>
              {loaded.paidAmount > 0 && (
                <p className="text-ink-secondary">
                  По этой заявке раньше внесено {Math.round(loaded.paidAmount).toLocaleString("ru-RU")} ₸ — эти
                  деньги учтены в выручке точки. Если вы вносите выручку по дням, снимите их на странице точки — блок
                  «Деньги, внесённые на перемещения».
                </p>
              )}
              <Link href="/finance/point" className="text-accent hover:underline">
                Открыть «Точку на базаре» →
              </Link>
            </div>
          ) : (
          <>
          {kaspiBlock && <div className="mb-4">{kaspiBlock}</div>}
          <PaymentPanel
            orderId={loaded.orderId}
            totalAmount={loaded.totalAmount}
            paidAmount={loaded.paidAmount}
            farms={farmPayments(loaded)}
            invoiceSentAt={loaded.invoiceSentAt}
            payments={orderPayments}
            realizations={realizationsOf(loaded.items, loaded.realization1c)}
            defaultMethod={loaded.paymentMethod}
            status={loaded.status}
            consignment={isConsignment(loaded)}
          />
          </>
          )}
        </Section>
      )}

      {region && (
        <RegionIncomePanel
          orderId={order.orderId}
          direction={order.direction || "—"}
          stems={order.items.reduce((s, i) => s + i.quantity, 0)}
          income={order.paidAmount}
          canEdit={role === ROLES.ACCOUNTANT || role === ROLES.ADMIN}
        />
      )}

      {/* У городской заявки клиента нет, значит и рекламации от него не бывает:
          пересчитывать нечего — счёта тоже нет. */}
      {!region && (
        <OrderClaims orderId={order.orderId} claims={claims} canCreate={canCreateClaim} />
      )}

      {/* Зав. складом правит СВОИ позиции: заказали шестидесятку, а в
          холодильнике пятидесятка. Всё остальное — чужой цветок, сорт, состав —
          остаётся за менеджером (src/lib/warehouseOrderEdit.ts). */}
      {canWarehouseAdjust && (
        <WarehouseItemsEdit
          orderId={order.orderId}
          items={warehouseItems}
          otherItemsTotal={otherItemsTotal}
          paidAmount={loaded.paidAmount}
          totalBefore={loaded.totalAmount}
          region={region}
          farm={farm ?? ""}
          save={adjustOrderByWarehouseAction}
        />
      )}

      {/* Показывается и без прав: после возврата, отменившего заявку, прав уже
          нет, а итог (и ссылку на заявку магазину) человек увидеть должен. Без
          сделанного в этот раз возврата компонент ничего не рисует. */}
      {(returnRights.refusal === "" || returnRights.refusal === RETURN_CANCELLED) && (
        <ReturnItems
          order={returnOrder}
          access={returnRights}
          shops={returnShops}
          showMoney={!farm && !retail && !region}
          save={returnOrderItemsAction}
        />
      )}

      {(waybillViews.length > 0 || waybillPending > 0) && (
        <Section tone="stock" icon="order" title="Накладные клиенту" aside={waybillViews.length > 0 && <span className="text-ink-muted">{waybillViews.length}</span>}>
          <OrderWaybills orderId={loaded.orderId} waybills={waybillViews} pendingStems={waybillPending} canSend={canSendWaybill} autoOn={waybillWillAuto} />
        </Section>
      )}

      <Section
        tone="stock"
        icon="truck"
        title="История отгрузок"
        aside={shipments.length > 0 && <span className="text-ink-muted">{shipments.length}</span>}
        flush
      >
      <div className="table-scroll border-t border-line-hairline">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-ink-secondary border-b border-line-hairline">
              <th className="px-4 py-3 font-medium">Дата</th>
              <th className="px-4 py-3 font-medium">Партия</th>
              <th className="px-4 py-3 font-medium">Кол-во</th>
              <th className="px-4 py-3 font-medium">Кладовщик</th>
            </tr>
          </thead>
          <tbody>
            {shipments.map((s) => (
              <tr key={s.shipmentId} className="border-b border-line-hairline last:border-0">
                <td className="px-4 py-3">{formatMoment(s.createdAt)}</td>
                <td className="px-4 py-3">{s.batchId}</td>
                <td className="px-4 py-3">
                  {s.quantity < 0 ? <span className="text-status-warning-ink">возврат {-s.quantity}</span> : s.quantity}
                </td>
                <td className="px-4 py-3 text-ink-secondary">{s.warehouseEmail ? personName(s.warehouseEmail, managerNames) : (s.notes ? "восстановлено" : "—")}</td>
              </tr>
            ))}
            {shipments.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-ink-muted">
                  Отгрузок ещё не было
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </Section>

      </div>
      </div>
    </div>
  );
}
