import { ORDER_STATUSES } from "./constants";
import { priceFor, type PriceRow } from "./priceList";
import { TRANSIT_LOSS_REASON, type TruckOrderView } from "./regionTruck";

/**
 * Итог города за месяц (22.12.2026, владелец: «делай на свой взгляд»): сколько город заработал после цветка, фуры и потерь.
 *
 * До этого по городу были видны выручка и долг: Семей с фурой за сотни тысяч и Караганда рядом выглядели одинаково хорошо.
 * Себестоимость здесь — ВНУТРЕННЯЯ ЦЕНА: по ней город как бы покупает цветок у хозяйства. Берётся внутренний прайс (он же у
 * наших магазинов), нет цены в нём — доля от клиентского прайса, которую владелец задал одним числом (`RegionCosts`). Не
 * задано ни того, ни другого — прибыль НЕ показываем: число без себестоимости было бы выручкой под чужим именем.
 *
 * Не входит (и на странице об этом сказано): зарплата и аренда города, продажи наших магазинов — CRM их не знает.
 *
 * Модуль чистый — проверка `scripts/check-city-result.ts`.
 */

export const REGION_COSTS_SETTING = "RegionCosts";

export interface RegionCosts {
  /** Внутренняя цена в процентах от клиентского прайса; null — не задана. */
  pricePct: number | null;
  /** Во что обходится одна фура в город, ₸, по коду склада. */
  truck: Record<string, number>;
}

export function parseRegionCosts(raw: string | null | undefined): RegionCosts {
  const out: RegionCosts = { pricePct: null, truck: {} };
  let data: unknown;
  try {
    data = JSON.parse(raw || "{}");
  } catch {
    return out;
  }
  if (!data || typeof data !== "object") return out;
  const d = data as { pricePct?: unknown; truck?: unknown };
  if (typeof d.pricePct === "number" && d.pricePct > 0 && d.pricePct <= 100) out.pricePct = d.pricePct;
  if (d.truck && typeof d.truck === "object") for (const [k, v] of Object.entries(d.truck)) if (typeof v === "number" && v > 0) out.truck[k] = v;
  return out;
}

/** Проверка того, что вписал владелец. Пусто — можно. */
export function costsRefusal(input: { pricePct: number | null; truck: Record<string, number> }, stores: string[]): string {
  if (input.pricePct !== null && !(Number.isFinite(input.pricePct) && input.pricePct > 0 && input.pricePct <= 100)) return "Внутренняя цена: процент от прайса, от 1 до 100";
  for (const [k, v] of Object.entries(input.truck)) {
    if (!stores.includes(k)) return "Город не из списка регионов";
    if (!Number.isFinite(v) || v < 0 || v > 50_000_000) return "Стоимость фуры: сумма в тенге, не меньше нуля";
  }
  return "";
}

/** Внутренняя цена стебля; 0 — неизвестна. */
export function innerPrice(prices: { inner: Map<string, PriceRow>; client: Map<string, PriceRow>; pct: number | null }, flowerType: string, variety: string, grade: string): number {
  const own = priceFor(prices.inner, flowerType, variety, grade);
  if (own > 0) return own;
  return prices.pct ? (priceFor(prices.client, flowerType, variety, grade) * prices.pct) / 100 : 0;
}

interface Pos {
  flowerType: string;
  variety: string;
  grade: string;
}

export interface CityResult {
  sales: number;
  stems: number;
  orders: number;
  flower: number;
  trucks: number;
  truckCost: number;
  /** Фура ездила, а цена не вписана. */
  truckUnknown: boolean;
  transitStems: number;
  transitCost: number;
  lossStems: number;
  lossCost: number;
  /** Стеблей, у которых внутренней цены нет ни в одном прайсе. */
  unpriced: number;
  /** null — посчитать честно нельзя. */
  profit: number | null;
}

export function buildCityResult(input: {
  /** «ГГГГ-ММ». */
  month: string;
  /** Клиентские заявки города (`cityClientOrders`), день оформления — местный. */
  orders: { status: string; day: string; totalAmount: number; items: (Pos & { quantity: number })[] }[];
  trucks: Pick<TruckOrderView, "deliveryDate" | "shipped" | "stage" | "items">[];
  /** Списания с партий этого города. */
  writeoffs: (Pos & { day: string; quantity: number; reason: string })[];
  price: (p: Pos) => number;
  truckFee: number;
}): CityResult {
  const inMonth = (day: string) => day.slice(0, 7) === input.month;
  let unpriced = 0;
  const cost = (p: Pos, q: number) => {
    const price = input.price(p);
    if (!(price > 0)) unpriced += q;
    return price * q;
  };
  const out: CityResult = { sales: 0, stems: 0, orders: 0, flower: 0, trucks: 0, truckCost: 0, truckUnknown: false, transitStems: 0, transitCost: 0, lossStems: 0, lossCost: 0, unpriced: 0, profit: null };
  for (const o of input.orders) {
    if (o.status === ORDER_STATUSES.CANCELLED || !inMonth(o.day)) continue;
    out.sales += o.totalAmount;
    out.orders += 1;
    for (const i of o.items) {
      out.stems += i.quantity;
      out.flower += cost(i, i.quantity);
    }
  }
  // Опт и магазины едут одной машиной: считаем дни фуры, а не заявки.
  const days = new Set<string>();
  for (const t of input.trucks) {
    if (!inMonth(t.deliveryDate) || t.shipped <= 0) continue;
    days.add(t.deliveryDate);
    for (const i of t.items) {
      if (i.shortage <= 0) continue;
      out.transitStems += i.shortage;
      out.transitCost += cost(i, i.shortage);
    }
  }
  out.trucks = days.size;
  out.truckCost = days.size * input.truckFee;
  out.truckUnknown = days.size > 0 && !(input.truckFee > 0);
  for (const w of input.writeoffs) {
    // Потери в пути уже посчитаны по сверке: второй раз тем же списанием не берём.
    if (!inMonth(w.day) || w.reason === TRANSIT_LOSS_REASON) continue;
    out.lossStems += w.quantity;
    out.lossCost += cost(w, w.quantity);
  }
  out.unpriced = unpriced;
  if (unpriced === 0 && !out.truckUnknown && (out.sales > 0 || out.trucks > 0)) out.profit = out.sales - out.flower - out.truckCost - out.transitCost - out.lossCost;
  return out;
}
