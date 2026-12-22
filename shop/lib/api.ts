export const CRM_URL = (process.env.NEXT_PUBLIC_CRM_URL || "https://www.crm-ecoculture.kz").replace(/\/+$/, "");
export const WHATSAPP = (process.env.NEXT_PUBLIC_WHATSAPP || "").replace(/\D/g, "");

export interface ShopItem {
  flowerType: string;
  flower: string;
  variety: string;
  grade: string;
  gradeLabel: string;
  price: number;
  pack: number;
  step: number;
  /** Сколько в коробке; 0 — не задано, продаём пачками. */
  box: number;
  available: number;
  farm: string;
  farmLabel: string;
  photo: string;
}

export interface Catalog {
  city: string;
  cityLabel: string;
  updatedAt: string;
  today: string;
  minDate: string;
  maxDate: string;
  cities: { code: string; label: string; pickup: string }[];
  items: ShopItem[];
  ordersOpen: boolean;
  discounts: { flowerType: string; from: number; upToPercent: number }[];
}

export interface OrderLine {
  flowerType: string;
  variety: string;
  grade: string;
  quantity: number;
  unitPrice: number;
}

export interface OrderResult {
  ok: boolean;
  message: string;
  items?: OrderLine[];
  total?: number;
  deliveryDate?: string;
  code?: string;
  invoices?: { farmLabel: string; amount: number; result: "sent" | "manual" | "failed"; phone: string }[];
  parts?: { farmLabel: string; amount: number }[];
  /** Скидка от объёма: цену назовёт менеджер, счёт сразу не выставляется. */
  manager?: boolean;
}

export async function fetchCatalog(city: string, init?: RequestInit): Promise<Catalog> {
  const res = await fetch(`${CRM_URL}/api/shop/catalog?city=${encodeURIComponent(city)}`, init);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !Array.isArray(data.items)) throw new Error((data && data.error) || "Наличие сейчас не загрузилось");
  return data as Catalog;
}

export async function sendOrder(body: Record<string, unknown>): Promise<OrderResult> {
  try {
    const res = await fetch(`${CRM_URL}/api/shop/order`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => null)) as OrderResult | null;
    if (data && typeof data.ok === "boolean") return data;
    return { ok: false, message: "Сервер не ответил. Попробуйте ещё раз через минуту." };
  } catch {
    return { ok: false, message: "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз." };
  }
}

export const itemKey = (i: { flowerType: string; variety: string; grade: string }) => `${i.flowerType}|${i.variety}|${i.grade}`;
export const money = (n: number) => `${Math.round(n).toLocaleString("ru-RU").replace(/ /g, " ")} ₸`;
export const stems = (n: number) => `${n.toLocaleString("ru-RU").replace(/ /g, " ")} шт.`;

const DAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
export function dayLabel(iso: string, today: string): string {
  const d = new Date(`${iso}T12:00:00`);
  const diff = Math.round((d.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000);
  const base = `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return diff === 0 ? `сегодня, ${base}` : diff === 1 ? `завтра, ${base}` : base;
}
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  while (d <= end && out.length < 20) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export const plural = (n: number, one: string, few: string, many: string) =>
  `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? few : many}`;
export const boxes = (n: number) => plural(n, "коробка", "коробки", "коробок");

/** Три культуры сайта. Хризантема двух хозяйств для покупателя — одна. */
export type CropKey = "r" | "a" | "e";
export const cropOf = (flowerType: string): CropKey | null => (flowerType === "rose" ? "r" : flowerType.startsWith("chrysanthemum") ? "a" : flowerType === "eustoma" ? "e" : null);
