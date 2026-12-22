/*
 * Сверка приезда фуры и итог города (22.12.2026, `regionTruck.ts`, `cityResult.ts`).
 *
 * Стережём деньги с обеих сторон: недовоз не должен ни пропасть, ни посчитаться дважды; прибыль не должна появиться там, где
 * себестоимость неизвестна; снять с города больше, чем лежит, нельзя.
 *
 * Запуск: npx tsx scripts/check-city-result.ts
 */
import { ARRIVAL_CHECK_FROM, SHIP_LAND_PREFIX, TRANSIT_LOSS_REASON, pendingReceipt, planTransitLoss, uncheckedLanding } from "../src/lib/regionTruck";
import { buildCityResult, costsRefusal, innerPrice, parseRegionCosts } from "../src/lib/cityResult";
import { currentPrices, type PriceRow } from "../src/lib/priceList";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}
const RN = { flowerType: "rose", variety: "Red Naomi", grade: "60" };

console.log("\n— Что сверять —");
const order = { orderId: "ORD-1", status: "confirmed", deliveryDate: ARRIVAL_CHECK_FROM };
const ship = (itemId: string, batchId: string, quantity: number, createdAt = "2026-12-28T04:00:00Z") => ({ orderId: "ORD-1", itemId, batchId, quantity, createdAt });
const land = (fromBatchId: string, quantity: number, note = `${SHIP_LAND_PREFIX}: Астана · заявка ORD-1`) => ({ direction: "to_region", fromBatchId, quantity, note, createdAt: "2026-12-28T04:00:00Z" });
const base = { order, shipments: [ship("I1", "B1", 200), ship("I1", "B2", 100)], moves: [land("B1", 200), land("B2", 100)], receipts: [] as never[] };
check("легло на склад города — спросить про все 300", uncheckedLanding(base), [{ itemId: "I1", quantity: 300, parts: [{ batchId: "B1", quantity: 200 }, { batchId: "B2", quantity: 100 }] }]);
check("…и «в пути» этого нет: второй раз не примут", pendingReceipt(base), []);
const receipt = { orderId: "ORD-1", itemId: "I1", shipped: 300, accepted: 280, createdAt: "2026-12-29T05:00:00Z" };
check("сверено — больше не спрашиваем", uncheckedLanding({ ...base, receipts: [receipt] }), []);
check("склад дослал после сверки — спросить только про новое", uncheckedLanding({ ...base, shipments: [...base.shipments, ship("I1", "B2", 40, "2026-12-30T04:00:00Z")], moves: [...base.moves, land("B2", 40)], receipts: [receipt] })[0]?.quantity, 40);
check("возврат уменьшает", uncheckedLanding({ ...base, shipments: [...base.shipments, ship("I1", "B2", -30, "2026-12-28T06:00:00Z")] })[0]?.quantity, 270);
check("фуры до начала сверки и отменённые не трогаем", [uncheckedLanding({ ...base, order: { ...order, deliveryDate: "2026-12-21" } }).length, uncheckedLanding({ ...base, order: { ...order, status: "cancelled" } }).length], [0, 0]);
check("в магазины (на склад города не легло) — это приёмка, а не сверка", [uncheckedLanding({ ...base, moves: [] }).length, pendingReceipt({ ...base, moves: [] })[0]?.quantity], [0, 300]);

console.log("\n— Снять недостачу с остатка —");
const row = (batchId: string, rowNumber: number, sourceBatchId: string, quantityRemaining: number, over = {}) => ({ batchId, rowNumber, store: "astana", sourceBatchId, quantityRemaining, ...RN, ...over });
const rows = [row("A0", 2, "OLD", 50), row("A1", 3, "B1", 60), row("S1", 4, "B1", 500, { store: "semey" }), row("A2", 5, "B1", 500, { grade: "70" })];
const loss = (quantity: number) => planTransitLoss({ store: "astana", losses: [{ ...RN, quantity, sources: ["B1"] }], rows });
check("сначала с приехавшей партии", loss(40), [{ rowNumber: 3, batchId: "A1", take: 40, left: 20 }]);
check("не хватило — с другой партии той же позиции", loss(90), [{ rowNumber: 3, batchId: "A1", take: 60, left: 0 }, { rowNumber: 2, batchId: "A0", take: 30, left: 20 }]);
check("больше, чем лежит в городе, — отказ; чужой город и другая длина не помогут", typeof loss(111), "string");
check("две позиции одного сорта не берут один стебель дважды", typeof planTransitLoss({ store: "astana", losses: [{ ...RN, quantity: 100, sources: ["B1"] }, { ...RN, quantity: 20, sources: ["B1"] }], rows }), "string");
check("нет недостачи — нечего снимать", loss(0), []);

console.log("\n— Внутренняя цена —");
const p = (price: number, over: Partial<PriceRow> = {}) => ({ date: "2026-12-01", flowerType: "rose", variety: "", grade: "60", price, ...over }) as PriceRow;
const client = currentPrices([p(400)], "2026-12-22");
const inner = currentPrices([p(250)], "2026-12-22");
const none = currentPrices([], "2026-12-22");
check("внутренний прайс важнее процента", innerPrice({ inner, client, pct: 70 }, "rose", "Red Naomi", "60"), 250);
check("нет его — процент от клиентского", innerPrice({ inner: none, client, pct: 70 }, "rose", "Red Naomi", "60"), 280);
check("ничего не задано — неизвестно, а не бесплатно", innerPrice({ inner: none, client, pct: null }, "rose", "Red Naomi", "60"), 0);
check("настройка с мусором не ломает страницу", [parseRegionCosts("{"), parseRegionCosts('{"pricePct":170,"truck":{"astana":-5,"semey":400000}}')], [{ pricePct: null, truck: {} }, { pricePct: null, truck: { semey: 400000 } }]);
check("вписать: 70 % и фура — можно; 0, 101 и чужой город — нет", [costsRefusal({ pricePct: 70, truck: { astana: 350000 } }, ["astana"]), costsRefusal({ pricePct: 0, truck: {} }, []) !== "", costsRefusal({ pricePct: 101, truck: {} }, []) !== "", costsRefusal({ pricePct: 70, truck: { almaty: 1 } }, ["astana"]) !== ""], ["", true, true, true]);

console.log("\n— Итог —");
const item = (over = {}) => ({ itemId: "I1", ...RN, asked: 300, quantity: 300, shipped: 300, pending: 0, check: 0, shortage: 20, accepted: 280, note: "", extra: false, ...over });
const truck = (deliveryDate: string, over = {}) => ({ deliveryDate, shipped: 300, stage: "received" as const, items: [item()], ...over });
const input = {
  month: "2026-12",
  orders: [
    { status: "confirmed", day: "2026-12-10", totalAmount: 400_000, items: [{ ...RN, quantity: 1000 }] },
    { status: "cancelled", day: "2026-12-11", totalAmount: 999_999, items: [{ ...RN, quantity: 999 }] },
    { status: "confirmed", day: "2026-11-30", totalAmount: 999_999, items: [{ ...RN, quantity: 999 }] },
  ],
  trucks: [truck("2026-12-28"), truck("2026-12-28", { items: [item({ shortage: 0 })] }), truck("2026-12-21", { shipped: 0, items: [] })],
  writeoffs: [
    { ...RN, day: "2026-12-29", quantity: 20, reason: TRANSIT_LOSS_REASON },
    { ...RN, day: "2026-12-20", quantity: 30, reason: "Брак" },
    { ...RN, day: "2026-11-20", quantity: 500, reason: "Брак" },
  ],
  price: () => 250,
  truckFee: 50_000,
};
const r = buildCityResult(input);
check("продано 400 000, цветок 250 000", [r.sales, r.flower, r.orders], [400_000, 250_000, 1]);
check("опт и магазины одного дня — одна фура; неотгруженная не считается", [r.trucks, r.truckCost], [1, 50_000]);
check("потери в пути 20 — один раз, а не ещё и списанием", [r.transitStems, r.transitCost, r.lossStems, r.lossCost], [20, 5_000, 30, 7_500]);
check("прибыль = 400 − 250 − 50 − 5 − 7,5 тыс.", r.profit, 87_500);
check("нет внутренней цены — прибыли нет, а не «всё заработали»", [buildCityResult({ ...input, price: () => 0 }).profit, buildCityResult({ ...input, price: () => 0 }).unpriced], [null, 1050]);
check("цена рейса не вписана — прибыли нет", [buildCityResult({ ...input, truckFee: 0 }).profit, buildCityResult({ ...input, truckFee: 0 }).truckUnknown], [null, true]);
check("минус остаётся минусом", buildCityResult({ ...input, truckFee: 200_000 }).profit, -62_500);
check("пустой месяц — не ноль прибыли", buildCityResult({ ...input, month: "2027-02" }).profit, null);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nПровалено: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
