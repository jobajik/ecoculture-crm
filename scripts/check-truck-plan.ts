/*
 * Предзаказ на фуру (22.12.2026, владелец: «директор, делая заказ, отправляет же его предварительно Разие», «менеджер
 * оптовый регионов тоже может участвовать»).
 *
 * Стережём обе стороны. Пропустим лишнее — в городе появятся два заказа на одну фуру, склад ответит за чужой цветок, город
 * подтвердит больше обещанного. Откажем зря — молчание склада остановит фуру.
 *
 * Запуск: npx tsx scripts/check-truck-plan.ts
 */
import { regionAccess } from "../src/lib/regionTruck";
import { stockKey } from "../src/lib/truckLoad";
import {
  answerDay,
  buildCityPlan,
  cityPlanAccess,
  currentPlanDay,
  finalDay,
  finalDefault,
  finalLate,
  finalLines,
  finalRefusal,
  needRefusal,
  needRemoveRefusal,
  planAnswer,
  planPack,
  planTruckDay,
  recallRefusal,
  shareShortage,
  suggestTruck,
  weeklyCitySales,
  type PlanRow,
} from "../src/lib/truckPlan";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}
const has = (text: unknown, part: string) => typeof text === "string" && text.includes(part);
const acc = (actor: { role: string; store?: string; director?: boolean }, store: string, directors: number) => cityPlanAccess(regionAccess(actor, store), actor, directors);

console.log("\n— Кто заказывает, кто подаёт спрос —");
const director = acc({ role: "manager", store: "astana", director: true }, "astana", 1);
const manager = acc({ role: "manager", store: "astana" }, "astana", 1);
const alone = acc({ role: "manager", store: "astana" }, "astana", 0);
const alien = acc({ role: "manager", store: "semey", director: true }, "astana", 1);
const wh = acc({ role: "warehouse" }, "astana", 1);
const admin = acc({ role: "admin" }, "astana", 1);
check("главный менеджер: заказ и спрос", [director.order, director.need], [true, true]);
check("менеджер при главном: только спрос", [manager.order, manager.need], [false, true]);
check("…склад города и приёмка при нём остаются", [manager.keeper, manager.accept], [true, true]);
check("один в городе: всё сам", [alone.order, alone.need], [true, true]);
check("менеджер другого города: ничего", [alien.view, alien.order, alien.need], [false, false, false]);
check("зав. складом: смотрит, но не заказывает", [wh.view, wh.order, wh.need], [true, false, false]);
check("администратор: всё", [admin.order, admin.need], [true, true]);

console.log("\n— Сроки: фура в понедельник 28.12.2026 —");
const DAY = "2026-12-28";
check("ответ — пятница, подтверждение — суббота", [answerDay(DAY), finalDay(DAY)], ["2026-12-25", "2026-12-26"]);
check("суббота 17:00 — успели, 18:00 — нет", [finalLate(DAY, "2026-12-26", 17), finalLate(DAY, "2026-12-26", 18)], [false, true]);
check("срок прошёл — собираем на следующую неделю", planTruckDay(DAY, "2026-12-27", 9), "2027-01-04");
check("срок не прошёл — на ближайшую", planTruckDay(DAY, "2026-12-24", 9), DAY);

console.log("\n— Подсказка —");
const RN = { flowerType: "rose", variety: "Red Naomi", grade: "60" };
const k = stockKey(RN.flowerType, RN.variety, RN.grade);
const sale = (over: object, quantity = 300) => ({ status: "confirmed", store: "astana", createdAt: "2026-12-15T06:00:00Z", items: [{ ...RN, quantity }], ...over });
const weekly = weeklyCitySales([sale({}), sale({}, 600), sale({ status: "cancelled" }), sale({ store: "semey" }), sale({ kind: "region" }), sale({ createdAt: "2026-11-20T06:00:00Z" })], "astana", "2026-12-22");
check("900 за три недели — 300 в неделю; отменённые, чужой город, сама фура и старое не в счёт", weekly, { [k]: 300 });
check("две недели минус склад и путь, вверх до пачки 15", suggestTruck({ ...RN, weekly: 300, city: 190, coming: 50, need: 0, demand: 0 }), 360);
check("лежит больше, чем продаётся, — не везём", suggestTruck({ ...RN, weekly: 60, city: 340, coming: 0, need: 0, demand: 0 }), 0);
check("спрос клиентов важнее пустой истории", suggestTruck({ ...RN, weekly: 0, city: 0, coming: 0, need: 100, demand: 200 }), 300);
check("пачки: роза 15, хризантема 5 и 10, эустома 10", [planPack("rose", "Red Naomi", "60"), planPack("chrysanthemum", "Altaj", "Первая"), planPack("chrysanthemum", "Altaj", "Четвёртая"), planPack("eustoma", "Alissa White", "Стандарт")], [15, 5, 10, 10]);

console.log("\n— Спрос менеджера —");
const row = (over: Partial<PlanRow>): PlanRow => ({ planId: "P1", createdAt: "2026-12-24T05:00:00Z", kind: "pre", store: "astana", truckDay: DAY, ...RN, wholesale: 300, retail: 60, note: "", byEmail: "dir@x.kz", status: "open", answer: null, answerNote: "", answeredAt: "", answeredBy: "", ...over });
const need = row({ planId: "N1", kind: "need", wholesale: 300, retail: 0, note: "Айгуль", byEmail: "m@x.kz" });
const collect = buildCityPlan([need, row({ planId: "N2", kind: "need", wholesale: 100, retail: 0, status: "cancelled" }), row({ planId: "N3", kind: "need", store: "semey" })], "astana", DAY);
check("снятый и чужой спрос не считаются", [collect.stage, collect.demand], ["collect", { [k]: 300 }]);
const ask = (over: object) => needRefusal({ access: manager, truckDay: DAY, today: "2026-12-24", plan: collect, ...RN, quantity: 100, client: "Айгуль", ...over });
check("обычный спрос принимается", ask({}), "");
check("без клиента, ноль, дробное, чужая длина — отказ", [ask({ client: " " }), ask({ quantity: 0 }), ask({ quantity: 1.5 }), ask({ grade: "Высшая" })].map((x) => x !== ""), [true, true, true, true]);
const asked = buildCityPlan([need, row({})], "astana", DAY);
check("предзаказ у склада — спрос закрыт", has(ask({ plan: asked }), "уже у склада"), true);
check("свой спрос убирает сам, чужой — только главный", [needRemoveRefusal({ access: manager, email: "m@x.kz", row: need, plan: collect }), needRemoveRefusal({ access: manager, email: "z@x.kz", row: need, plan: collect }) !== "", needRemoveRefusal({ access: director, email: "dir@x.kz", row: need, plan: collect })], ["", true, ""]);

console.log("\n— Ответ склада —");
const chr = row({ planId: "P2", flowerType: "chrysanthemum", variety: "Altaj", grade: "Первая", wholesale: 500, retail: 0 });
const answer = (lines: { planId: string; quantity: number; note: string }[], farm: string | null = "rose_farm", today = "2026-12-25") => planAnswer({ rows: [row({}), chr, need, row({ planId: "P9", status: "done" })], lines, farm, today });
check("меньше с причиной — принято", typeof answer([{ planId: "P1", quantity: 200, note: "не срежем столько" }]), "object");
check("меньше без причины — отказ", has(answer([{ planId: "P1", quantity: 200, note: "" }]), "причину"), true);
check("больше, чем просят, — отказ", has(answer([{ planId: "P1", quantity: 361, note: "" }]), "просит 360"), true);
check("роза не отвечает за хризантему", has(answer([{ planId: "P2", quantity: 500, note: "" }]), "своего производства"), true);
check("администратор отвечает за всё", typeof answer([{ planId: "P2", quantity: 500, note: "" }], null), "object");
check("подтверждённый, спрос, дубль, ушедшая фура — отказ", [answer([{ planId: "P9", quantity: 1, note: "x" }]), answer([{ planId: "N1", quantity: 1, note: "x" }]), answer([{ planId: "P1", quantity: 360, note: "" }, { planId: "P1", quantity: 360, note: "" }]), answer([{ planId: "P1", quantity: 360, note: "" }], null, "2026-12-29")].map((x) => typeof x), ["string", "string", "string", "string"]);

console.log("\n— Поделить нехватку —");
check("хватает — всем сколько просят", shareShortage(1000, [{ id: "a", asked: 300, weight: 1 }, { id: "b", asked: 200, weight: 9 }], 15), { a: 300, b: 200 });
const cut = shareShortage(300, [{ id: "a", asked: 400, weight: 200 }, { id: "b", asked: 400, weight: 100 }], 15);
check("не хватает — по продажам 2 к 1, пачками", cut, { a: 195, b: 105 });
check("нет продаж хотя бы у одного — делим по запросу", shareShortage(300, [{ id: "a", asked: 400, weight: 200 }, { id: "b", asked: 200, weight: 0 }], 15), { a: 195, b: 105 });
const over = [0, 1, 14, 15, 100, 299, 555].map((stock) => {
  const asks = [{ id: "a", asked: 90, weight: 500 }, { id: "b", asked: 333, weight: 20 }, { id: "c", asked: 60, weight: 70 }];
  const p = shareShortage(stock, asks, 15);
  const sum = Object.values(p).reduce((s, x) => s + x, 0);
  return sum <= Math.max(0, stock) && asks.every((a) => p[a.id] >= 0 && p[a.id] <= a.asked);
});
check("никогда не раздаём больше, чем есть и чем просят", over.every(Boolean), true);

console.log("\n— Подтверждение —");
const fin = (plan: ReturnType<typeof buildCityPlan>, today: string, access = director) => finalRefusal({ access, plan, truckDay: DAY, today });
check("склад отвечает: в день ответа ждём, с субботы — можно без него", [has(fin(asked, "2026-12-25"), "26.12"), fin(asked, "2026-12-26")], [true, ""]);
const answered = buildCityPlan([row({ answer: 200, answerNote: "не срежем столько" })], "astana", DAY);
check("склад ответил — можно сразу", [answered.stage, fin(answered, "2026-12-24")], ["answered", ""]);
check("менеджер при главном не подтверждает и не отзывает", [fin(answered, "2026-12-26", manager) !== "", recallRefusal(manager, answered) !== "", recallRefusal(director, answered)], [true, true, ""]);
check("будет 200 из 300+60 — опту 200, магазинам 0", finalDefault(answered.lines[0]), { wholesale: 200, retail: 0 });
check("будет 330 — опту 300, магазинам 30", finalDefault(row({ answer: 330 })), { wholesale: 300, retail: 30 });
check("нет ответа — сколько просили", finalDefault(row({})), { wholesale: 300, retail: 60 });
check("ноль — это ответ, а не молчание", [finalDefault(row({ answer: 0 })), buildCityPlan([row({ answer: 0 })], "astana", DAY).stage], [{ wholesale: 0, retail: 0 }, "answered"]);
check("переложить между оптом и магазинами можно", finalLines(answered, [{ planId: "P1", wholesale: 150, retail: 50 }]), [{ ...RN, wholesale: 150, retail: 50 }]);
check("больше обещанного — отказ", has(finalLines(answered, [{ planId: "P1", wholesale: 200, retail: 1 }]), "подтвердил 200"), true);
check("пропала или задвоилась строка — отказ", [typeof finalLines(answered, []), typeof finalLines(answered, [{ planId: "P1", wholesale: 1, retail: 0 }, { planId: "P1", wholesale: 1, retail: 0 }])], ["string", "string"]);

const cur = (rows: PlanRow[], today = "2026-12-24", hour = 9) => currentPlanDay(rows, "astana", DAY, today, hour);
check("подтверждён — собираем следующую фуру; другой город не мешает", [cur([row({ status: "done" })]), cur([row({ status: "done", store: "semey" })]), cur([row({ status: "cancelled" })])], ["2027-01-04", DAY, DAY]);
check("у склада — показываем его и после срока", cur([row({})], "2026-12-27", 20), DAY);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nПровалено: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
