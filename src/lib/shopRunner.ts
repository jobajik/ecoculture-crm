import { prefetchTables, SHEET_TABS } from "./sheets";
import { localDayKey } from "./timezone";
import { FARM_LABELS, MONEY_LOG_ACTIONS, ORDER_STATUSES, ROLES, baseFlowerType, getFarmFor } from "./constants";
import { listSellableBatches } from "./repo/sellable";
import { getSettings } from "./repo/settings";
import { getCurrentPrices } from "./repo/prices";
import { priceFor } from "./priceList";
import { settingsMap } from "./repo/broadcasts";
import { parsePush, pushUnitPrice, SALES_PUSH_SETTING } from "./salesPush";
import { parseVolumeDiscount, volumeDiscountHit, volumeDiscountNote, VOLUME_DISCOUNT_SETTING } from "./volumeDiscount";
import { createClient, listClients } from "./repo/clients";
import { listLeads } from "./repo/leads";
import { createOrder, getOrderById, listOrdersWithItems } from "./repo/orders";
import { logMoney } from "./repo/moneyLog";
import { listUsers } from "./repo/users";
import { listBotPhotos } from "./repo/botPhotos";
import { isInfoPhoto } from "./botPhotos";
import { photoFileUrl } from "./catalogFiles";
import { ensureClientForLead } from "./leadConvert";
import { clientForPhone } from "./waOrder";
import { phoneKey } from "./leads";
import { directionForCity } from "./direction";
import { orderCode } from "./paymentStage";
import { inStore } from "./officeStore";
import { stockMap } from "./botKnowledge";
import { planBotOrder, botSaleAlertText, type InvoiceOutcome, type PlannedItem } from "./botOrder";
import { dueParts, invoicePart } from "./botOrderRunner";
import { notifyBotSale, notifyClientManager } from "./botSalesAlert";
import { BOT_CHANNEL, botSaleOwner } from "./sellerChannel";
import { BOT_MANAGER_EMAIL } from "./botIdentity";
import { kaspiPhone } from "./kaspiInvoice";
import {
  SHOP_CITIES,
  SHOP_MAX_DAYS,
  SHOP_MAX_UNPAID,
  addDays,
  buildShopItems,
  isShopOrder,
  shopCity,
  shopOrderNote,
  shopOrderRefusal,
  type ShopItem,
  type ShopOrderInput,
} from "./shop";

// ---------------------------------------------------------------------------
// Сайт-магазин: витрина и заказ (правила — `shop.ts`). Заказ идёт тем же путём, что заказ бота: склад города за
// вычетом обещанного, цена прайса (и цена от объёма), пачки, карточка клиента, заявка, счёт Kaspi, сообщение
// команде. Витрина читает таблицу не чаще раза в две минуты на город — лимит Google общий (грабли 1.17), а
// посетителей сайта мы не считаем.
// ---------------------------------------------------------------------------

export interface ShopCatalog {
  city: string;
  cityLabel: string;
  updatedAt: string;
  today: string;
  minDate: string;
  maxDate: string;
  cities: { code: string; label: string; pickup: string }[];
  items: ShopItem[];
  /** Заказы принимаются (`SHOP_ORDERS=on` на сервере CRM). Нет — сайт показывает витрину и контакты. */
  ordersOpen: boolean;
  /** Скидка от объёма: с какого количества цветка её размер называет менеджер. */
  discounts: { flowerType: string; from: number; upToPercent: number }[];
}

const CATALOG_TTL_MS = 120_000;
type Memo = Map<string, { at: number; value: ShopCatalog }>;
const memo: Memo = ((globalThis as unknown as { __shopCatalogMemo?: Memo }).__shopCatalogMemo ??= new Map());

/** Приём заказов включает владелец: переменная `SHOP_ORDERS=on` в Vercel. Без неё — только витрина и расчёт. */
export const shopOrdersOpen = () => (process.env.SHOP_ORDERS || "").trim().toLowerCase() === "on";

const waPhoneText = (phone: string) => {
  const k = kaspiPhone(phone);
  return k ? `+7${k.slice(1)}` : "";
};

async function loadStock(store: ReturnType<typeof shopCity> & object) {
  await prefetchTables([SHEET_TABS.BATCHES, SHEET_TABS.SETTINGS, SHEET_TABS.PRICE_HISTORY, SHEET_TABS.ORDERS, SHEET_TABS.ORDER_ITEMS]);
  const today = localDayKey();
  const [batches, settings, prices, map] = await Promise.all([listSellableBatches(), getSettings(), getCurrentPrices(today), settingsMap()]);
  const stock = Array.from(stockMap(inStore(batches, store.store), settings, new Date()).values());
  return { today, stock, prices, map };
}

export async function getShopCatalog(cityCode: string): Promise<ShopCatalog | null> {
  const city = shopCity(cityCode);
  if (!city) return null;
  const hit = memo.get(city.code);
  if (hit && Date.now() - hit.at < CATALOG_TTL_MS) return { ...hit.value, ordersOpen: shopOrdersOpen() };
  const { today, stock, prices, map } = await loadStock(city);
  // Фото — живые снимки из «Фото для бота»: сорт совпал — его фото, иначе любое фото этого цветка не показываем.
  const photos = (await listBotPhotos().catch(() => [])).filter((p) => p.active && p.fileId && !isInfoPhoto(p) && !p.fileId.startsWith("@"));
  const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е");
  const photoOf = (flowerType: string, variety: string, grade: string) => {
    const same = photos.filter((p) => p.flowerType === baseFlowerType(flowerType) && norm(p.variety) === norm(variety));
    const best = same.find((p) => norm(p.grade) === norm(grade)) ?? same.find((p) => !p.grade) ?? same[0];
    return best ? photoFileUrl(best) : "";
  };
  const value: ShopCatalog = {
    city: city.code,
    cityLabel: city.label,
    updatedAt: new Date().toISOString(),
    today,
    minDate: addDays(today, city.minDays),
    maxDate: addDays(today, SHOP_MAX_DAYS),
    cities: SHOP_CITIES.map((c) => ({ code: c.code, label: c.label, pickup: c.pickup })),
    items: buildShopItems({ stock, priceOf: (f, v, g) => priceFor(prices, f, v, g), photoOf }),
    ordersOpen: shopOrdersOpen(),
    discounts: parseVolumeDiscount(map[VOLUME_DISCOUNT_SETTING]).map((d) => ({ flowerType: d.flowerType, from: d.from, upToPercent: d.upToPercent })),
  };
  memo.set(city.code, { at: Date.now(), value });
  return value;
}

export interface ShopOrderResult {
  ok: boolean;
  /** Что сказать человеку, когда не вышло (или что уточнить). */
  message: string;
  /** Расчёт сервера: позиции с ценой, сумма. Есть и у предпросмотра, и у оформленного заказа. */
  items?: PlannedItem[];
  total?: number;
  deliveryDate?: string;
  /** Оформленный заказ. */
  code?: string;
  invoices?: { farmLabel: string; amount: number; result: "sent" | "manual" | "failed"; phone: string }[];
  /** Счета по компаниям в предпросмотре: от кого и на сколько придут. */
  parts?: { farmLabel: string; amount: number }[];
  /** Цену называет менеджер (скидка от объёма): заявка в CRM не заведена, команде ушло сообщение. */
  manager?: boolean;
}

const money = (n: number) => `${Math.round(n).toLocaleString("ru-RU").replace(/\s/g, " ")} ₸`;
const signature = (items: { flowerType: string; variety: string; grade: string; quantity: number }[]) =>
  items.map((i) => `${i.flowerType}|${i.variety}|${i.grade}|${i.quantity}`).sort().join(";");

function partsOf(items: PlannedItem[]): { farmLabel: string; amount: number }[] {
  const sums = new Map<string, number>();
  for (const i of items) {
    const farm = getFarmFor(i.flowerType) ?? "";
    sums.set(farm, (sums.get(farm) ?? 0) + i.quantity * i.unitPrice);
  }
  return Array.from(sums, ([farm, amount]) => ({ farmLabel: FARM_LABELS[farm] ?? farm, amount }));
}

/**
 * Заказ с сайта. `preview` — только расчёт (склад, цены, пачки, день), ничего не пишется: сайт показывает его
 * человеку перед кнопкой «Оформить». Ничего не бросает: сбой — понятный текст.
 */
export async function placeShopOrder(input: ShopOrderInput, opts: { preview?: boolean } = {}): Promise<ShopOrderResult> {
  try {
    const city = shopCity(input.city);
    const refusal = shopOrderRefusal(input, localDayKey());
    if (refusal || !city) return { ok: false, message: refusal || "Выберите город получения." };
    const { today, stock, prices, map } = await loadStock(city);
    const push = parsePush(map[SALES_PUSH_SETTING]);
    const plan = planBotOrder({
      draft: { confirmed: true, items: input.items, deliveryDate: input.date, city: city.label, shopName: input.shopName, address: input.address, note: input.note },
      stock,
      priceOf: (f, v, g) => priceFor(prices, f, v, g),
      volumePrice: (f, g, q, list) => pushUnitPrice(push, f, g, q, list),
      today,
    });
    // Вопрос бота («…сейчас есть около 300 шт. Поставить 300?») для сайта — отказ с тем же текстом: витрина
    // обновится, человек поправит количество сам.
    if (!plan.ok) return { ok: false, message: `${plan.question} Обновите страницу — наличие могло измениться.` };
    const total = plan.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
    const base = { items: plan.items, total, deliveryDate: plan.deliveryDate };
    // Скидка от объёма — её размер решает человек (`volumeDiscount.ts`): счёт по полной цене не выставляем.
    const hit = volumeDiscountHit(parseVolumeDiscount(map[VOLUME_DISCOUNT_SETTING]), plan.items);
    if (opts.preview) return { ok: true, message: "", ...base, parts: partsOf(plan.items), manager: !!hit };
    if (!shopOrdersOpen()) return { ok: false, message: "Приём заказов на сайте ещё не открыт. Напишите нам в WhatsApp — оформим заказ вручную.", ...base };

    const phone = waPhoneText(input.phone);
    const client = clientForPhone(await listClients(), phone);
    if (client?.retail) return { ok: false, message: "Этот номер записан у нас как наш магазин — заявку оформит менеджер розницы." };
    const orders = await listOrdersWithItems();
    const key = phoneKey(phone);
    const mine = orders.filter((o) => o.status !== ORDER_STATUSES.CANCELLED && ((key && phoneKey(o.clientPhone) === key) || (client && o.clientId === client.clientId)));
    // Повторное нажатие «Оформить»: тот же состав с того же номера за полчаса — второй заявки не будет.
    const again = mine.find((o) => Date.now() - Date.parse(o.createdAt) < 30 * 60000 && signature(o.items) === signature(plan.items));
    if (again) {
      return { ok: true, message: "Этот заказ уже оформлен — второй счёт выставлять не будем.", ...base, code: orderCode(again.orderId), invoices: [] };
    }
    const unpaid = mine.filter((o) => isShopOrder(o) && !o.paid && o.status !== ORDER_STATUSES.SHIPPED && Date.now() - Date.parse(o.createdAt) < 3 * 86_400_000);
    if (unpaid.length >= SHOP_MAX_UNPAID) {
      return { ok: false, message: `У вас уже есть неоплаченные заказы (№${unpaid.map((o) => orderCode(o.orderId)).join(", №")}). Оплатите их по счёту Kaspi или напишите нам — поможем.` };
    }
    if (hit) {
      const text = `*Сайт-магазин: заказ со скидкой от объёма*\n\nКлиент: ${[input.name, input.shopName, phone, city.label].filter(Boolean).join(", ")}\n${volumeDiscountNote(hit, plan.items, plan.deliveryDate)}`;
      const [sent, toManager] = await Promise.all([notifyBotSale(text), notifyClientManager(phone, text)]);
      // Заявки в CRM нет — если сообщение никому не ушло, говорить «получили» нельзя: заказ потерялся бы.
      if (!sent && !toManager) return { ok: false, message: "Не получилось передать заказ менеджеру. Попробуйте ещё раз через минуту или напишите нам в WhatsApp.", ...base };
      return { ok: true, manager: true, message: "На такой объём у нас действует скидка, её считает менеджер. Мы получили ваш заказ и напишем вам в WhatsApp с ценой.", ...base };
    }

    let clientId = client?.clientId ?? "";
    let clientName = client?.name ?? "";
    let cardManager = client?.managerEmail ?? "";
    if (!client) {
      const lead = key ? (await listLeads()).find((l) => phoneKey(l.phone) === key && l.stage !== "lost") : undefined;
      if (lead) {
        cardManager = lead.managerEmail || "";
        clientId = (await ensureClientForLead(lead, BOT_MANAGER_EMAIL, { city: city.label })).clientId;
        clientName = lead.name;
      } else {
        clientName = input.shopName || input.name;
        clientId = await createClient({
          name: clientName,
          city: city.label,
          shopName: input.shopName,
          clientType: "",
          contactPerson: input.name,
          phone,
          messenger: "WhatsApp",
          address: input.receive === "delivery" ? input.address : "",
          paymentTerms: "",
          source: "Сайт-магазин",
          note: "Клиент сам оформил заказ на сайте-магазине",
          managerEmail: BOT_MANAGER_EMAIL,
          paymentMethod: "Каспи",
          kaspiPay1: input.kaspiPhone && phoneKey(input.kaspiPhone) !== key ? input.kaspiPhone : "",
          kaspiPay2: "",
          retail: "",
        });
      }
    }
    // Клиент менеджера — продажа менеджера, новый человек — продажа без бонуса (как у бота, `botSaleOwner`).
    const owner = botSaleOwner({
      channel: BOT_CHANNEL,
      cardManagerEmail: cardManager,
      activeManagers: (await listUsers().catch(() => [])).filter((u) => u.active && u.role === ROLES.MANAGER).map((u) => u.email),
    });
    const orderId = await createOrder({
      managerEmail: owner,
      confirmed: true,
      paymentMethod: "Каспи",
      clientId,
      clientName,
      clientPhone: phone,
      deliveryDate: plan.deliveryDate,
      direction: directionForCity(city.label),
      notes: shopOrderNote(input),
      store: city.store,
      items: plan.items.map((i) => ({ ...i, flowerType: i.flowerType as never })),
    });
    await logMoney({ actorEmail: BOT_MANAGER_EMAIL, orderId, action: MONEY_LOG_ACTIONS.MANAGER_CONFIRMED, details: "Оформлена клиентом на сайте-магазине", amountBefore: 0, amountAfter: 0 });

    const order = await getOrderById(orderId);
    const invoices: InvoiceOutcome[] = [];
    if (order) for (const part of dueParts(order)) invoices.push(await invoicePart(order, part.farm, part.due, input.kaspiPhone || phone, BOT_MANAGER_EMAIL));
    const code = orderCode(orderId);
    await notifyBotSale(
      [
        botSaleAlertText({ code, clientName, phone, city: city.label, items: plan.items, deliveryDate: plan.deliveryDate, store: city.store, invoices, who: "Сайт-магазин" }),
        input.receive === "delivery" ? `Доставка по адресу: ${input.address}` : `Самовывоз: ${city.pickup}`,
      ].join("\n")
    );
    memo.delete(city.code);
    return {
      ok: true,
      message: "",
      ...base,
      code,
      invoices: invoices.map((i) => ({ farmLabel: i.farmLabel, amount: i.amount, result: i.result, phone: i.phone })),
    };
  } catch (err) {
    console.error("shop order:", err instanceof Error ? err.message : err);
    return { ok: false, message: "Не получилось оформить заказ — попробуйте ещё раз через минуту или напишите нам в WhatsApp." };
  }
}

export { money as shopMoney };
