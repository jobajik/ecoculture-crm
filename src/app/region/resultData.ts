import { PRICE_KINDS } from "@/lib/priceList";
import { REGION_COSTS_SETTING, buildCityResult, innerPrice, parseRegionCosts, type CityResult, type RegionCosts } from "@/lib/cityResult";
import { addDaysToKey } from "@/lib/dayKey";
import { REGION_STORES, normalizeStore, type StoreCode } from "@/lib/officeStore";
import { orderPayState } from "@/lib/orderPay";
import { ORDER_STATUSES } from "@/lib/constants";
import { buildTruckOrders, cityClientOrders, regionSeat, retailCardsOf } from "@/lib/regionTruck";
import { listBatches } from "@/lib/repo/batches";
import { settingsMap } from "@/lib/repo/broadcasts";
import { listClients } from "@/lib/repo/clients";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { getPlansForPeriod } from "@/lib/repo/plans";
import { getCurrentPrices } from "@/lib/repo/prices";
import { managerProfiles } from "@/lib/repo/regionStore";
import { listRegionReceipts } from "@/lib/repo/regionTruck";
import { listShipments } from "@/lib/repo/shipments";
import { listStockMoves } from "@/lib/repo/stockMoves";
import { listWriteoffs } from "@/lib/repo/writeoffs";
import { localDayKey } from "@/lib/timezone";

export interface CityRow {
  store: StoreCode;
  label: string;
  result: CityResult;
  /** План менеджеров города на месяц, ₸; 0 — не поставлен. */
  plan: number;
  debt: number;
  late: number;
}

/** Итоги городов за месяц (`cityResult.ts`): для страницы города и для сравнения всех у владельца. */
export async function loadCityResults(month: string, only?: StoreCode): Promise<{ rows: CityRow[]; costs: RegionCosts }> {
  const today = localDayKey();
  // Прайс — на конец месяца (или на сегодня): задним числом поднятая цена не должна менять прошлый итог.
  const monthEnd = addDaysToKey(`${month}-28`, 4).slice(0, 7) + "-01";
  const last = addDaysToKey(monthEnd, -1);
  const asOf = last < today ? last : today;
  const [orders, clients, shipments, moves, receipts, batches, writeoffs, profiles, plans, inner, client, settings] = await Promise.all([
    listOrdersWithItems(),
    listClients(),
    listShipments(),
    listStockMoves(),
    listRegionReceipts(),
    listBatches(),
    listWriteoffs(),
    managerProfiles(),
    getPlansForPeriod(month),
    getCurrentPrices(asOf, PRICE_KINDS.RETAIL),
    getCurrentPrices(asOf),
    settingsMap(),
  ]);
  const costs = parseRegionCosts(settings[REGION_COSTS_SETTING]);
  const cityOf = new Map(clients.map((c) => [c.clientId, c.city]));
  const batchOf = new Map(batches.map((b) => [b.batchId, b]));
  const day = (iso: string) => (iso ? localDayKey(new Date(iso)) : "");
  const rows = REGION_STORES.filter((r) => !only || r.code === only).map((info) => {
    const mine = cityClientOrders(orders, info.code, (id) => cityOf.get(id));
    const seat = regionSeat(profiles, info.code);
    const pays = mine.filter((o) => o.status !== ORDER_STATUSES.CANCELLED).map((o) => orderPayState(o, today));
    return {
      store: info.code,
      label: info.label,
      result: buildCityResult({
        month,
        orders: mine.map((o) => ({ status: o.status, day: day(o.createdAt), totalAmount: o.totalAmount, items: o.items })),
        trucks: buildTruckOrders({ store: info.code, orders, retailCardIds: new Set(retailCardsOf(clients, info.code).map((c) => c.clientId)), shipments, moves, receipts, from: `${month}-01` }),
        writeoffs: writeoffs.flatMap((w) => {
          const b = batchOf.get(w.batchId);
          return b && normalizeStore(b.store) === info.code ? [{ day: day(w.createdAt), quantity: w.quantity, reason: w.reason, flowerType: b.flowerType, variety: b.variety, grade: b.grade }] : [];
        }),
        price: (p) => innerPrice({ inner, client, pct: costs.pricePct }, p.flowerType, p.variety, p.grade),
        truckFee: costs.truck[info.code] ?? 0,
      }),
      plan: [...seat.directors, ...seat.managers].reduce((s, e) => s + (plans.get(e.toLowerCase())?.targetAmount ?? 0), 0),
      debt: pays.reduce((s, p) => s + p.debt, 0),
      late: pays.filter((p) => p.late).reduce((s, p) => s + p.debt, 0),
    };
  });
  return { rows, costs };
}
