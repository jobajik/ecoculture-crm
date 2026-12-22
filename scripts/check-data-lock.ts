/*
 * Одновременные записи на своей базе (`src/lib/dataLock.ts`, 22.12.2026): оплаты, отгрузки, списания и повторные
 * уведомления Kaspi в одну и ту же долю секунды ничего не теряют и не проводят дважды. Нужна ПУСТАЯ база:
 *   CHECK_DATABASE_URL=postgresql:///crm_check npx tsx scripts/check-data-lock.ts
 * Без адреса пропускается. Рабочую базу не примет: в ней есть вкладки. Наружу ничего не уходит — ключей здесь нет.
 */
import { spawn } from "child_process";
const url = process.env.CHECK_DATABASE_URL || "";
if (!url) {
  console.log("Пропущено: не задан CHECK_DATABASE_URL (нужна пустая база).");
  process.exit(0);
}
process.env.DATA_STORE = "pg";
process.env.CRM_DATABASE_URL = url;
import "../src/lib/timezone";
import { appendRows, readTable, rowToRecord, SHEET_TABS } from "../src/lib/sheets";
import { closePg } from "../src/lib/pgTables";
import { recordPayment } from "../src/lib/paymentWrite";
import { createOrderShipments } from "../src/lib/repo/shipments";
import { createWriteoff, createWriteoffsByPlan } from "../src/lib/repo/writeoffs";
import { applyApiPayInvoice } from "../src/lib/kaspiSync";
import type { ApiPayInvoice } from "../src/lib/apipay";

let fails = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}: ${JSON.stringify(got)}${ok ? "" : ` вместо ${JSON.stringify(want)}`}`);
};
const all = async (tab: string) => (await readTable(tab)).rows.map((r) => rowToRecord(tab, r));
const one = async (tab: string, key: string, id: string) => (await all(tab)).find((r) => r[key] === id)!;
const sum = (rows: Record<string, string>[], f: string) => rows.reduce((s, r) => s + Number(r[f] || 0), 0);
const pay = (orderId: string, amount: number) =>
  recordPayment({ orderId, farm: "esentai", date: "2026-12-22", amount, method: "Каспи", note: "", actorEmail: "a@x" });
const ship = (orderId: string, itemId: string, batchId: string, quantity: number) =>
  createOrderShipments({ orderId, warehouseEmail: "w@x", lines: [{ itemId, parts: [{ batchId, quantity }] }] });

async function main() {
  // Второй процесс (скрипт на сервере рядом с сайтом) — платит по той же заявке.
  if (process.argv[2] === "--pay") {
    for (let i = 0; i < 10; i++) await pay("O1", 100);
    await closePg();
    return;
  }
  if ((await readTable(SHEET_TABS.ORDERS)).rows.length) throw new Error("База не пустая — для проверки нужна пустая");
  const order = (OrderID: string) => ({ OrderID, CreatedAt: new Date().toISOString(), ManagerEmail: "m@x", ClientName: "Проверка", Status: "new", ManagerConfirmed: "TRUE" });
  const item = (OrderID: string, ItemID: string, Quantity: number) => ({ OrderID, ItemID, FlowerType: "chrysanthemum", Variety: "Altaj", Grade: "1", Quantity, UnitPrice: 1000, ShippedQuantity: 0 });
  const batch = (BatchID: string, q: number) => ({ BatchID, ReceivedAt: "2026-12-20", HarvestDate: "2026-12-20", FlowerType: "chrysanthemum", Variety: "Altaj", Grade: "1", QuantityIn: q, QuantityRemaining: q });
  const orders = ["O1", "O2", "O3", ...Array.from({ length: 10 }, (_, i) => `S${i}`)];
  await appendRows(SHEET_TABS.ORDERS, orders.map(order));
  await appendRows(SHEET_TABS.ORDER_ITEMS, orders.map((o) => item(o, `I-${o}`, 1000)));
  await appendRows(SHEET_TABS.BATCHES, [batch("B1", 1000), batch("B2", 100), batch("B3", 1000)]);
  await appendRows(SHEET_TABS.KASPI_INVOICES, [{ InvoiceID: "77", CreatedAt: new Date().toISOString(), OrderID: "O2", Farm: "esentai", Amount: 5000, Phone: "87010000000", Status: "pending" }]);

  // 1. Двадцать платежей разом здесь и десять — из другого процесса.
  const child = spawn(process.execPath, [...process.execArgv, __filename, "--pay"], { env: process.env, stdio: "inherit" });
  const childDone = new Promise((r) => child.on("exit", r));
  await Promise.all(Array.from({ length: 20 }, () => pay("O1", 100)));
  await childDone;
  const o1 = await one(SHEET_TABS.ORDERS, "OrderID", "O1");
  check("30 платежей по 100 разом (из двух процессов): в журнале и в итоге поровну", [sum((await all(SHEET_TABS.PAYMENTS)).filter((p) => p.OrderID === "O1"), "Amount"), Number(o1.PaidAmount)], [3000, 3000]);

  // 2. Одно уведомление Kaspi пришло десять раз в одну секунду.
  const inv = { id: 77, status: "paid", amount: 5000, paid_at: new Date().toISOString() } as unknown as ApiPayInvoice;
  await Promise.all(Array.from({ length: 10 }, () => applyApiPayInvoice(inv).catch((e) => String(e))));
  const o2 = await one(SHEET_TABS.ORDERS, "OrderID", "O2");
  const paid2 = (await all(SHEET_TABS.PAYMENTS)).filter((p) => p.OrderID === "O2");
  check("десять одинаковых уведомлений Kaspi — платёж один", [paid2.length, Number(o2.PaidAmount)], [1, 5000]);

  // 3. Десять отгрузок из одной партии и списания из неё же.
  await Promise.all([...Array.from({ length: 10 }, (_, i) => ship(`S${i}`, `I-S${i}`, "B1", 50)), ...Array.from({ length: 5 }, () => createWriteoff({ batchId: "B1", quantity: 10, reason: "брак", warehouseEmail: "w@x" }))]);
  check("10 отгрузок по 50 и 5 списаний по 10 из партии 1000 — осталось 450", Number((await one(SHEET_TABS.BATCHES, "BatchID", "B1")).QuantityRemaining), 450);

  // 4. На партию из 100 претендуют трое по 60: проходит один, остальным отказ, в минус не уходит.
  const res = await Promise.allSettled([0, 1, 2].map((i) => ship(`S${i}`, `I-S${i}`, "B2", 60)));
  check("трое по 60 из партии 100: прошёл один, остаток 40", [res.filter((r) => r.status === "fulfilled").length, Number((await one(SHEET_TABS.BATCHES, "BatchID", "B2")).QuantityRemaining)], [1, 40]);

  // 5. Одну позицию на 1000 отгружают двое по 600 (телефон и компьютер): второй — отказ.
  const twice = await Promise.allSettled([ship("O3", "I-O3", "B3", 600), ship("O3", "I-O3", "B3", 600)]);
  check("одну позицию дважды: второй отказ", [twice.filter((r) => r.status === "fulfilled").length, Number((await one(SHEET_TABS.ORDER_ITEMS, "ItemID", "I-O3")).ShippedQuantity)], [1, 600]);

  // 6. Списание общим количеством вперемешку с отгрузкой.
  const before = sum(await all(SHEET_TABS.BATCHES), "QuantityRemaining");
  await Promise.all([0, 1, 2, 3].map(() => createWriteoffsByPlan({ lines: [{ flowerType: "chrysanthemum", variety: "Altaj", grade: "1", quantity: 25, reason: "брак" }] as never, farm: "esentai", store: "" as never, warehouseEmail: "w@x" })));
  check("4 списания по 25 общим количеством", before - sum(await all(SHEET_TABS.BATCHES), "QuantityRemaining"), 100);

  await closePg();
  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : "\nВсе проверки прошли");
  process.exit(fails ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await closePg().catch(() => undefined);
  process.exit(1);
});
