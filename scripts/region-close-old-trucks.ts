import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Старые фуры «в пути» — разом (21.12.2026, решение владельца «Положить только 15.12»). С 17.11 по 17.12 опт ложился на
 * склад города только приёмкой, а в Караганде, Семее и Усть-Каменогорске её не делал никто: на 17.12 «в пути» висели фуры
 * с 16.11 (больше 100 тыс. стеблей). С 17.12 отгрузка ложится на склад города сразу (`regionLandingOps`), а хвост решён так:
 *
 * - фура дня `landDay` (последняя, свежая) — ложится на склад города целиком, как приёмка без недостачи
 *   (строки `RegionReceipts` и журнал перемещений «Приёмка фуры: …», партии-отрезки основных — `regionArrivalWrites`);
 * - фуры раньше `landDay` — закрываются строками приёмки БЕЗ прихода на склад: этот цветок давно продан или списан, а
 *   положить его значило бы показать в городе десятки тысяч стеблей старше срока хранения. В строке — пометка словами;
 * - только опт («объём на город»). Заказы в магазины города не трогаются — на склад города они не ложатся.
 *
 * Читает всё одним пакетом (грабли 1.17), пишет одним атомарным запросом (грабли 1.16). Без --yes — только показ.
 *
 *   npx tsx scripts/region-close-old-trucks.ts <файл JSON> [--yes]      {"landDay":"2026-12-15"}
 */
import { readFileSync } from "fs";
import { commitAtomic, prefetchTables, readTable, rowToRecord, SHEET_TABS, type WriteOp } from "../src/lib/sheets";
import { sheetNumber } from "../src/lib/sheetCell";
import { toIsoDateTime } from "../src/lib/sheetDate";
import { generateId } from "../src/lib/id";
import { REGION_STORES, regionArrivalWrites, type MoveBatchRow } from "../src/lib/officeStore";
import { RECEIPT_MOVE_PREFIX, pendingReceipt, retailCardsOf, truckKindOf, type TruckMoveRow, type TruckReceiptRow, type TruckShipRow } from "../src/lib/regionTruck";
import { toBatch } from "../src/lib/repo/batches";
import { toOrder, toOrderItem } from "../src/lib/repo/orders";
import { listClients } from "../src/lib/repo/clients";
import { orderCode } from "../src/lib/paymentStage";

const BY = "script:region-close-old-trucks";
const nf = (n: number) => Math.round(n).toLocaleString("ru-RU");

async function main() {
  const file = process.argv[2];
  const yes = process.argv.includes("--yes");
  if (!file) throw new Error("Укажите файл JSON: {\"landDay\":\"2026-12-15\"}");
  const cfg = JSON.parse(readFileSync(file, "utf8")) as { landDay?: string };
  const landDay = String(cfg.landDay ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(landDay)) throw new Error("landDay — день фуры ГГГГ-ММ-ДД");

  await prefetchTables([SHEET_TABS.ORDERS, SHEET_TABS.ORDER_ITEMS, SHEET_TABS.CLIENTS, SHEET_TABS.SHIPMENTS, SHEET_TABS.STOCK_MOVES, SHEET_TABS.REGION_RECEIPTS, SHEET_TABS.BATCHES]);
  const [orderTable, itemTable, shipTable, moveTable, receiptTable, batchTable, clients] = await Promise.all([
    readTable(SHEET_TABS.ORDERS),
    readTable(SHEET_TABS.ORDER_ITEMS),
    readTable(SHEET_TABS.SHIPMENTS),
    readTable(SHEET_TABS.STOCK_MOVES),
    readTable(SHEET_TABS.REGION_RECEIPTS),
    readTable(SHEET_TABS.BATCHES),
    listClients(),
  ]);
  const orders = orderTable.rows.map((row) => toOrder(rowToRecord(SHEET_TABS.ORDERS, row)));
  const items = itemTable.rows.map((row) => toOrderItem(rowToRecord(SHEET_TABS.ORDER_ITEMS, row)));
  const shipments: TruckShipRow[] = shipTable.rows
    .map((row) => rowToRecord(SHEET_TABS.SHIPMENTS, row))
    .map((r) => ({ orderId: r.OrderID, itemId: r.ItemID, batchId: r.BatchID, quantity: sheetNumber(r.Quantity), createdAt: toIsoDateTime(r.CreatedAt) || r.CreatedAt || "" }));
  const moves: TruckMoveRow[] = moveTable.rows
    .map((row) => rowToRecord(SHEET_TABS.STOCK_MOVES, row))
    .map((r) => ({ direction: r.Direction || "", fromBatchId: r.FromBatchID || "", quantity: sheetNumber(r.Quantity), note: r.Note || "", createdAt: toIsoDateTime(r.CreatedAt) || r.CreatedAt || "" }));
  const receipts: TruckReceiptRow[] = receiptTable.rows
    .map((row) => rowToRecord(SHEET_TABS.REGION_RECEIPTS, row))
    .map((r) => ({ orderId: r.OrderID, itemId: r.ItemID, shipped: sheetNumber(r.Shipped), accepted: sheetNumber(r.Accepted), createdAt: toIsoDateTime(r.CreatedAt) || r.CreatedAt || "" }));
  const rows: MoveBatchRow[] = batchTable.rows.map((row, i) => ({ ...toBatch(rowToRecord(SHEET_TABS.BATCHES, row)), rowNumber: batchTable.rowNumbers[i] }));
  const known = new Set(rows.map((r) => r.batchId));

  const now = new Date().toISOString();
  const ops: WriteOp[] = [];
  const receiptRows: Record<string, unknown>[] = [];
  const moveRows: Record<string, unknown>[] = [];
  const batchUpdates = new Map<number, number>();
  const batchAppends: Record<string, unknown>[] = [];
  let landedAll = 0;
  let closedAll = 0;

  for (const info of REGION_STORES) {
    const retailIds = new Set(retailCardsOf(clients, info.code).map((c) => c.clientId));
    const wholesale = orders.filter((o) => truckKindOf(o, info.code, retailIds) === "wholesale").sort((a, b) => (a.deliveryDate < b.deliveryDate ? -1 : 1));
    let landed = 0;
    let closed = 0;
    for (const o of wholesale) {
      const pending = pendingReceipt({ order: o, shipments, moves, receipts });
      if (pending.length === 0) continue;
      const qty = pending.reduce((s, p) => s + p.quantity, 0);
      const land = o.deliveryDate === landDay;
      const later = o.deliveryDate > landDay;
      if (later) {
        console.log(`   ${o.deliveryDate} № ${orderCode(o.orderId)} — позже ${landDay}, не трогаю (${nf(qty)} шт.)`);
        continue;
      }
      const itemOf = new Map(items.filter((i) => i.orderId === o.orderId).map((i) => [i.itemId, i]));
      const note = land
        ? `Положено на склад города по решению владельца 21.12.2026 (фура ${landDay}, в городе не принималась)`
        : `Закрыто без прихода на склад по решению владельца 21.12.2026: фура до ${landDay} в городе не принималась, цветок продан или списан до учёта`;
      for (const p of pending) {
        const it = itemOf.get(p.itemId);
        receiptRows.push({
          ReceiptID: generateId("RCPT"),
          CreatedAt: now,
          OrderID: o.orderId,
          Store: info.code,
          ItemID: p.itemId,
          FlowerType: it?.flowerType ?? "",
          Variety: it?.variety ?? "",
          Grade: it?.grade ?? "",
          Shipped: p.quantity,
          Accepted: p.quantity,
          ByEmail: BY,
          Note: note,
        });
      }
      if (land) {
        const taken = pending.flatMap((p) => p.parts).filter((p) => known.has(p.batchId));
        const lost = pending.flatMap((p) => p.parts).filter((p) => !known.has(p.batchId)).reduce((s, p) => s + p.quantity, 0);
        // Партии-отрезки, заведённые раньше в этом же проходе, тоже должны находиться: считаем по общему списку строк.
        const arrival = regionArrivalWrites({ store: info.code, taken, rows, byEmail: BY, newId: () => generateId("BATCH") });
        for (const u of arrival.updates) {
          const row = rows.find((r) => r.rowNumber === u.rowNumber)!;
          const plus = u.quantityRemaining - row.quantityRemaining;
          batchUpdates.set(u.rowNumber, (batchUpdates.get(u.rowNumber) ?? row.quantityRemaining) + plus);
        }
        batchAppends.push(...arrival.appends);
        for (const m of arrival.moves) {
          moveRows.push({
            MoveID: generateId("MOVE"),
            CreatedAt: now,
            Direction: "to_region",
            FlowerType: m.flowerType,
            Variety: m.variety,
            Grade: m.grade,
            Quantity: m.quantity,
            FromBatchID: m.fromBatchId,
            ToBatchID: m.toBatchId,
            ByEmail: BY,
            Note: `${RECEIPT_MOVE_PREFIX}: ${info.label} · заявка ${o.orderId} · по решению владельца`,
          });
        }
        landed += qty - lost;
        console.log(`   ${o.deliveryDate} № ${orderCode(o.orderId)} — ложится на склад: ${nf(qty - lost)} шт.${lost ? ` (партий на ${nf(lost)} шт. уже нет в таблице — не кладу)` : ""}`);
      } else {
        closed += qty;
        console.log(`   ${o.deliveryDate} № ${orderCode(o.orderId)} — закрываю без прихода: ${nf(qty)} шт.`);
      }
    }
    if (landed || closed) console.log(`== ${info.label}: на склад ${nf(landed)} шт., закрыто без прихода ${nf(closed)} шт.\n`);
    landedAll += landed;
    closedAll += closed;
  }

  console.log(`Итого: на склады городов ${nf(landedAll)} шт.; закрыто без прихода ${nf(closedAll)} шт.; строк приёмки ${receiptRows.length}, новых партий ${batchAppends.length}`);
  if (receiptRows.length === 0) return console.log("Делать нечего.");
  if (!yes) return console.log("Это показ. Чтобы записать — добавьте --yes.");

  ops.push({ kind: "append", tab: SHEET_TABS.REGION_RECEIPTS, records: receiptRows });
  for (const [rowNumber, q] of batchUpdates) ops.push({ kind: "update", tab: SHEET_TABS.BATCHES, rowNumber, changes: { QuantityRemaining: q } });
  if (batchAppends.length) ops.push({ kind: "append", tab: SHEET_TABS.BATCHES, records: batchAppends });
  if (moveRows.length) ops.push({ kind: "append", tab: SHEET_TABS.STOCK_MOVES, records: moveRows });
  await commitAtomic(ops);
  console.log("Записано.");
}

main().catch((e) => {
  console.error("Ошибка:", e instanceof Error ? e.message : e);
  process.exit(1);
});
