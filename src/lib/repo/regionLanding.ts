import { generateId } from "../id";
import { SHEET_TABS, type WriteOp } from "../sheets";
import { regionArrivalWrites, regionStoreInfo, type MoveBatchRow } from "../officeStore";
import { SHIP_LAND_PREFIX, landingParts } from "../regionTruck";

/**
 * Записи «отгрузка легла на склад города» (правило — `landingParts` в `regionTruck.ts`, 17.12.2026). Ничего не читает и
 * не пишет: возвращает операции, которые отгрузка кладёт в СВОЙ атомарный запрос (грабли 1.16) — стебли не могут уйти с
 * основного склада, не придя на склад города, и наоборот. `rows` — партии, прочитанные отгрузкой (остатки до неё:
 * партии городов отгрузка не трогает).
 */
export function regionLandingOps(input: {
  orders: { orderId: string; kind?: string | null; direction?: string | null }[];
  parts: { orderId: string; batchId: string; quantity: number }[];
  rows: MoveBatchRow[];
  byEmail: string;
  at: string;
}): WriteOp[] {
  const storeById = new Map(input.rows.map((r) => [r.batchId, r.store ?? ""]));
  const groups = landingParts({ orders: input.orders, parts: input.parts, batchStore: (id) => storeById.get(id) });
  const ops: WriteOp[] = [];
  for (const g of groups) {
    const info = regionStoreInfo(g.store);
    const arrival = regionArrivalWrites({ store: g.store, taken: g.parts, rows: input.rows, byEmail: input.byEmail, newId: () => generateId("BATCH") });
    for (const u of arrival.updates) ops.push({ kind: "update", tab: SHEET_TABS.BATCHES, rowNumber: u.rowNumber, changes: { QuantityRemaining: u.quantityRemaining } });
    if (arrival.appends.length) ops.push({ kind: "append", tab: SHEET_TABS.BATCHES, records: arrival.appends });
    if (arrival.moves.length) {
      ops.push({
        kind: "append",
        tab: SHEET_TABS.STOCK_MOVES,
        records: arrival.moves.map((m) => ({
          MoveID: generateId("MOVE"),
          CreatedAt: input.at,
          Direction: "to_region",
          FlowerType: m.flowerType,
          Variety: m.variety,
          Grade: m.grade,
          Quantity: m.quantity,
          FromBatchID: m.fromBatchId,
          ToBatchID: m.toBatchId,
          ByEmail: input.byEmail,
          Note: `${SHIP_LAND_PREFIX}: ${info?.label ?? g.store} · заявка ${m.orderId ?? ""}`,
        })),
      });
    }
  }
  return ops;
}
