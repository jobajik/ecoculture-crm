import type { TruckCatalogRow } from "@/components/TruckOrderForm";
import { listVarietiesByType } from "@/lib/repo/varieties";
import { listBatches } from "@/lib/repo/batches";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { FLOWER_TYPE_LABELS, compareGrades, formatGrade } from "@/lib/constants";
import { inStore, type StoreCode } from "@/lib/officeStore";
import { cityShortage } from "@/lib/regionTruck";
import { stockKey } from "@/lib/truckLoad";
import { suggestTruck, weeklyCitySales } from "@/lib/truckPlan";
import { loadTruckOrders } from "./load";

/**
 * Список для формы заказа и предзаказа на фуру: что лежит на производстве и в городе, что едет, чего не хватает под заявки,
 * сколько город продаёт в неделю и сколько стоит везти (`suggestTruck`). `demand` — спрос менеджеров по `stockKey`,
 * `extra` — его позиции: сорта может не быть ни на складе, ни в прошлых заявках.
 */
export async function loadTruckCatalog(
  store: StoreCode,
  today: string,
  demand: Record<string, number> = {},
  extra: { flowerType: string; variety: string; grade: string }[] = []
): Promise<{ varieties: Record<string, string[]>; retailCard: string; catalog: TruckCatalogRow[] }> {
  const [varieties, batches, orders, truck] = await Promise.all([listVarietiesByType(), listBatches(), listOrdersWithItems(), loadTruckOrders(store, today)]);

  const rows = new Map<string, TruckCatalogRow>();
  const rowOf = (flowerType: string, variety: string, grade: string) => {
    const key = stockKey(flowerType, variety, grade);
    let row = rows.get(key);
    if (!row) {
      row = { key, flowerType, flower: FLOWER_TYPE_LABELS[flowerType] ?? flowerType, variety: variety.trim(), grade: grade.trim(), gradeLabel: formatGrade(grade), main: 0, city: 0, coming: 0, need: 0 };
      rows.set(key, row);
    }
    return row;
  };
  for (const b of inStore(batches, "")) if (b.quantityRemaining > 0) rowOf(b.flowerType, b.variety, b.grade).main += b.quantityRemaining;
  const cityStock: Record<string, number> = {};
  for (const b of inStore(batches, store)) {
    if (b.quantityRemaining <= 0) continue;
    rowOf(b.flowerType, b.variety, b.grade).city += b.quantityRemaining;
    const k = stockKey(b.flowerType, b.variety, b.grade);
    cityStock[k] = (cityStock[k] ?? 0) + b.quantityRemaining;
  }
  // Что уже заказано на фуру (ждёт погрузки) или едет и не принято — только опт: он ляжет на склад города.
  const coming: Record<string, number> = {};
  for (const o of truck.orders) {
    if (o.kind !== "wholesale" || !["waiting", "loading", "transit"].includes(o.stage)) continue;
    for (const i of o.items) {
      const q = Math.max(0, i.quantity - i.shipped) + i.pending;
      if (q <= 0) continue;
      const k = stockKey(i.flowerType, i.variety, i.grade);
      coming[k] = (coming[k] ?? 0) + q;
      rowOf(i.flowerType, i.variety, i.grade).coming += q;
    }
  }
  const need = cityShortage({ store: store, orders, cityStock, coming });
  for (const o of orders) {
    for (const i of o.items) {
      const k = stockKey(i.flowerType, i.variety, i.grade);
      if (need[k] && !rows.has(k)) rowOf(i.flowerType, i.variety, i.grade);
    }
  }
  for (const [k, q] of Object.entries(need)) {
    const row = rows.get(k);
    if (row) row.need = q;
  }
  const weekly = weeklyCitySales(orders, store, today);
  // Продаётся в городе, но сейчас нигде не лежит: без строки город не увидел бы, что эту позицию пора везти.
  const wanted = new Set([...Object.keys(weekly).filter((k) => weekly[k] > 0), ...Object.keys(demand)]);
  for (const o of [...orders.flatMap((x) => x.items), ...extra]) {
    if (wanted.has(stockKey(o.flowerType, o.variety, o.grade))) rowOf(o.flowerType, o.variety, o.grade);
  }
  for (const row of rows.values()) {
    row.weekly = weekly[row.key] ?? 0;
    row.demand = demand[row.key] ?? 0;
    row.suggest = suggestTruck({ ...row, weekly: row.weekly, demand: row.demand });
  }
  const ORDER = ["rose", "chrysanthemum", "chrysanthemum_rf", "eustoma"];
  const catalog = Array.from(rows.values()).sort(
    (a, b) => ORDER.indexOf(a.flowerType) - ORDER.indexOf(b.flowerType) || a.variety.localeCompare(b.variety, "ru") || compareGrades(a.flowerType, a.grade, b.grade)
  );
  return { varieties, retailCard: truck.retailCard?.name ?? "", catalog };
}
