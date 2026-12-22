import { FLOWER_TYPE_LABELS, formatGrade, compareGrades, getFarmFor, FARM_LABELS } from "./constants";
import { kaspiPhone } from "./kaspiInvoice";
import { packFor } from "./packing";
import { isChrysanthemum } from "./constants";
import { PICKUP_POINTS, pickupPointFor } from "./pickupPoints";
import { regionStoreForCity, type StoreCode } from "./officeStore";

// ---------------------------------------------------------------------------
// Сайт-магазин для оптовых покупателей (09.12.2026, владелец: «сайт производителя, в котором можно будет купить
// цветы. Онлайн-магазин. Сам сайт стоки берёт с CRM. Есть опция доставки»; решения: опт, онлайн-оплата, самовывоз
// со складов и доставка по городу, отдельный сайт). Сам сайт — отдельное приложение в папке `shop/` (свой проект
// Vercel); CRM отдаёт ему витрину (`/api/shop/catalog`) и принимает заказ (`/api/shop/order`).
//
// Здесь — чистые правила: города, витрина из склада и прайса, проверка присланного заказа. Запись — `shopRunner.ts`.
// Сайту не верим (грабли 1.11): цена, остаток, пачка и день считаются на сервере тем же путём, что заказ бота
// (`planBotOrder`). Проверка — `scripts/check-shop.ts`.
// ---------------------------------------------------------------------------

export interface ShopCity {
  /** Код в адресе и в запросе сайта. */
  code: string;
  /** Город, как его пишет CRM. */
  label: string;
  /** Склад, с которого продаём в этом городе: "" — основной (Алматы), иначе склад города. */
  store: StoreCode;
  /** Адрес самовывоза. */
  pickup: string;
  /** С какого дня можно получить: 0 — сегодня (цветок уже лежит в городе), 1 — завтра (склад собирает). */
  minDays: number;
}

const CITY_CODES: Record<string, string> = {
  "Алматы": "almaty",
  "Астана": "astana",
  "Караганда": "karaganda",
  "Семей": "semey",
  "Усть-Каменогорск": "ust_kamenogorsk",
};

/** Города магазина — те, где есть склад самовывоза (`pickupPoints.ts`). Алматы первым. */
export const SHOP_CITIES: ShopCity[] = PICKUP_POINTS.filter((p) => CITY_CODES[p.city])
  .map((p) => {
    const store = regionStoreForCity(p.city);
    return { code: CITY_CODES[p.city], label: p.city, store, pickup: p.address, minDays: store ? 0 : 1 };
  })
  .sort((a, b) => (a.code === "almaty" ? -1 : b.code === "almaty" ? 1 : a.label.localeCompare(b.label, "ru")));

export function shopCity(code: string | null | undefined): ShopCity | null {
  const c = String(code ?? "").trim().toLowerCase();
  return SHOP_CITIES.find((x) => x.code === c) ?? null;
}

/** На сколько дней вперёд принимаем заказ (как у бота — `planBotOrder`). */
export const SHOP_MAX_DAYS = 14;

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export interface ShopItem {
  flowerType: string;
  flower: string;
  variety: string;
  grade: string;
  gradeLabel: string;
  /** Цена стебля по прайсу, ₸. */
  price: number;
  /** Пачка, шт.; 0 — пачек нет, шаг `step`. */
  pack: number;
  /** Шаг количества на сайте: пачка, а без неё — 10 шт. */
  step: number;
  /** Сколько в коробке, шт.; 0 — владелец не говорил, на сайте продаём пачками. */
  box: number;
  /** Сколько можно заказать: остаток вниз до целого шага. */
  available: number;
  /** От какого ТОО придёт счёт. */
  farm: string;
  farmLabel: string;
  photo: string;
}

const FLOWER_ORDER = ["rose", "chrysanthemum", "chrysanthemum_rf", "eustoma"];
const flowerRank = (f: string) => {
  const i = FLOWER_ORDER.indexOf(f);
  return i < 0 ? 99 : i;
};

/** Шаг, когда пачка не задана. */
export const SHOP_LOOSE_STEP = 10;

/**
 * Пачка и коробка хризантемы по категории — таблица владельца (23.11.2026): в пачке 5, у четвёртой 10; в коробке
 * 100 / 130 / 150 / 200 / 200, мини-микс 400. Сервер заказа пачку хризантемы не проверяет (`packFor` — null), это
 * правило только витрины.
 */
const CHRYS_PACK: Record<string, number> = { "Высшая": 5, "Первая": 5, "Вторая": 5, "Третья": 5, "Четвёртая": 10 };
const CHRYS_BOX: Record<string, number> = { "Высшая": 100, "Первая": 130, "Вторая": 150, "Третья": 200, "Четвёртая": 200, "Мини-микс": 400 };
/** Роза в коробке: владелец назвал диапазоны (40 см 360–450, 50 — 300–360, 60 — 210–300, 70 — 210–240); число внутри, кратное пачкам 10 и 15. */
const ROSE_BOX: Record<string, number> = { "40": 360, "50": 300, "60": 240, "70": 210 };

export function shopPack(flowerType: string, variety: string, grade: string): number {
  return packFor(flowerType, variety, grade) ?? (isChrysanthemum(flowerType) ? CHRYS_PACK[grade] ?? 0 : 0);
}

export function boxFor(flowerType: string, variety: string, grade: string): number {
  if (isChrysanthemum(flowerType)) return CHRYS_BOX[grade] ?? 0;
  const mini = /мини-?микс/i.test(`${variety} ${grade}`);
  if (flowerType === "rose") {
    if (!mini) return ROSE_BOX[grade] ?? 0;
    return /кустов/i.test(variety) ? 400 : /пионовид/i.test(variety) ? 240 : /одноголов/i.test(variety) ? 360 : 0;
  }
  if (flowerType === "eustoma") return mini ? 240 : grade === "50" ? 250 : grade === "Стандарт" || grade === "70" ? 150 : 0;
  return 0;
}

/** Не цветок на продажу: на сайте не показываем, даже если у него есть цена. */
const NOT_FOR_SHOP = new Set(["Брак", "Нераскрывшийся"]);

/**
 * Витрина: что лежит на складе города и имеет цену. Позиция без цены или меньше одного шага не показывается —
 * её нельзя купить. Остаток округляется ВНИЗ до целого шага: пачки не разбиваем.
 */
export function buildShopItems(input: {
  stock: { flower: string; variety: string; grade: string; qty: number }[];
  priceOf: (flowerType: string, variety: string, grade: string) => number;
  photoOf?: (flowerType: string, variety: string, grade: string) => string;
}): ShopItem[] {
  const out: ShopItem[] = [];
  for (const r of input.stock) {
    if (!r.variety || !FLOWER_TYPE_LABELS[r.flower] || NOT_FOR_SHOP.has(r.grade)) continue;
    const price = input.priceOf(r.flower, r.variety, r.grade);
    if (!(price > 0)) continue;
    const pack = shopPack(r.flower, r.variety, r.grade);
    const step = pack || SHOP_LOOSE_STEP;
    const available = Math.floor(r.qty / step) * step;
    if (available < step) continue;
    const farm = getFarmFor(r.flower) ?? "";
    out.push({
      flowerType: r.flower,
      flower: FLOWER_TYPE_LABELS[r.flower],
      variety: r.variety,
      grade: r.grade,
      gradeLabel: formatGrade(r.grade),
      price,
      pack,
      step,
      box: boxFor(r.flower, r.variety, r.grade),
      available,
      farm,
      farmLabel: FARM_LABELS[farm] ?? "",
      photo: input.photoOf?.(r.flower, r.variety, r.grade) ?? "",
    });
  }
  return out.sort(
    (a, b) => flowerRank(a.flowerType) - flowerRank(b.flowerType) || a.variety.localeCompare(b.variety, "ru") || compareGrades(a.flowerType, a.grade, b.grade)
  );
}

export type ShopReceive = "pickup" | "delivery";

/** Что присылает сайт. */
export interface ShopOrderInput {
  city: string;
  items: { flowerType: string; variety: string; grade: string; quantity: number }[];
  name: string;
  shopName: string;
  phone: string;
  kaspiPhone: string;
  receive: ShopReceive;
  address: string;
  date: string;
  note: string;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Присланное сайтом → заказ. Чужие поля отбрасываются, длины режутся. */
export function parseShopOrder(raw: unknown): ShopOrderInput {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const items = (Array.isArray(r.items) ? r.items : [])
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .slice(0, 40)
    .map((x) => ({ flowerType: text(x.flowerType, 30).toLowerCase(), variety: text(x.variety, 80), grade: text(x.grade, 40), quantity: Math.round(Number(x.quantity)) }));
  return {
    city: text(r.city, 30).toLowerCase(),
    items,
    name: text(r.name, 80),
    shopName: text(r.shopName, 100),
    phone: text(r.phone, 30),
    kaspiPhone: text(r.kaspiPhone, 30),
    receive: r.receive === "delivery" ? "delivery" : "pickup",
    address: text(r.address, 200),
    date: text(r.date, 10),
    note: text(r.note, 300),
  };
}

/** Почему заказ нельзя принять; пусто — можно. `today` — день по Алматы. */
export function shopOrderRefusal(o: ShopOrderInput, today: string): string {
  const city = shopCity(o.city);
  if (!city) return "Выберите город получения.";
  if (o.items.length === 0) return "В заказе нет ни одной позиции.";
  if (o.items.some((i) => !Number.isFinite(i.quantity) || i.quantity <= 0)) return "Укажите количество у каждой позиции.";
  if (o.name.length < 2) return "Напишите, как к вам обращаться.";
  if (!kaspiPhone(o.phone)) return "Укажите мобильный номер Казахстана — на него придёт подтверждение.";
  if (o.kaspiPhone && !kaspiPhone(o.kaspiPhone)) return "Номер Kaspi должен быть мобильным номером Казахстана.";
  if (o.receive === "delivery" && o.address.length < 5) return "Для доставки нужен адрес.";
  const from = addDays(today, city.minDays);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date) || o.date < from || o.date > addDays(today, SHOP_MAX_DAYS)) {
    return city.minDays > 0 ? "Выберите день получения: с завтрашнего дня и не дальше двух недель." : "Выберите день получения: с сегодняшнего дня и не дальше двух недель.";
  }
  return "";
}

/** Первая фраза заметки заявки — по ней заказы сайта видны в CRM. */
export const SHOP_ORDER_MARK = "Заказ с сайта-магазина";

export function isShopOrder(order: { notes?: string | null }): boolean {
  return (order.notes || "").includes(SHOP_ORDER_MARK);
}

/** Заметка заявки: откуда заказ, как получает, кто оформил. */
export function shopOrderNote(o: ShopOrderInput): string {
  const city = shopCity(o.city);
  const receive = o.receive === "delivery" ? `Доставка по городу (${city?.label ?? ""}): ${o.address}.` : `Самовывоз: ${city?.label ?? ""}, ${city?.pickup ?? pickupPointFor(city?.label)?.address ?? ""}.`;
  return [`${SHOP_ORDER_MARK}.`, receive, `Оформил: ${o.name}${o.shopName ? `, ${o.shopName}` : ""}.`, o.note ? `Пожелания: ${o.note}.` : ""].filter(Boolean).join(" ");
}

/** Сколько неоплаченных заказов сайта держим на один номер: дальше — «оплатите или напишите менеджеру». */
export const SHOP_MAX_UNPAID = 2;

/**
 * Частота заказов с одного адреса сети: не больше `limit` за `windowMs`. Память — на экземпляр сервера, это
 * защита от заполнения формы скриптом, а не учёт. Возвращает true, если можно.
 */
export function rateOk(hits: Map<string, number[]>, key: string, now: number, limit = 6, windowMs = 3600_000): boolean {
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  return true;
}
