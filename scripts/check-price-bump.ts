/*
 * Прайс разом на сумму (23.11.2026, владелец: «подними прайс на розы на 10 тенге на все виды и ростовки, эустому
 * стандартную — на 100»). Стережём обе стороны: пропустим строку сорта — он останется на старой цене и перебьёт
 * поднятую общую; тронем лишнее — у позиции без цены появится цена 10 ₸, сдвинется другая длина или чужой цветок.
 *
 * Запуск: npx tsx scripts/check-price-bump.ts
 */
import { currentPrices, priceFor, type PriceRow } from "../src/lib/priceList";
import { planPriceBump, repriceText } from "../src/lib/priceBump";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}
const R = (flowerType: string, variety: string, grade: string, price: number, date = "2026-11-01"): PriceRow => ({ date, flowerType, variety, grade, price });
const rows = [
  R("rose", "", "40", 170), R("rose", "", "60", 235), R("rose", "", "Мини-микс", 60), R("rose", "", "2 сорт 40", 90),
  R("rose", "Red Naomi", "60", 410), R("rose", "Catalina", "60", 800), R("rose", "", "100", 0),
  R("rose", "", "60", 220, "2026-10-01"),
  R("eustoma", "", "Стандарт", 570), R("eustoma", "", "50", 400), R("eustoma", "Alissa White", "Стандарт", 630), R("eustoma", "", "Мини-микс", 150),
  R("chrysanthemum", "", "Третья", 180), R("chrysanthemum", "Altaj", "Третья", 195),
];
const prices = currentPrices(rows, "2026-11-23");
const plan = planPriceBump(prices, [{ flowerType: "rose", delta: 10 }, { flowerType: "eustoma", grade: "Стандарт", delta: 100 }]);
if (typeof plan === "string") throw new Error(plan);
const of = (v: string, g: string, f = "rose") => plan.lines.find((l) => l.flowerType === f && l.variety === v && l.grade === g);

check("роза: все длины и виды, общие и по сортам", plan.lines.filter((l) => l.flowerType === "rose").map((l) => `${l.variety || "все"}·${l.grade}:${l.before}→${l.after}`).sort(), ["Catalina·60:800→810", "Red Naomi·60:410→420", "все·2 сорт 40:90→100", "все·40:170→180", "все·60:235→245", "все·Мини-микс:60→70"].sort());
check("берётся действующая цена, а не старая строка истории", of("", "60")?.before, 235);
check("позиция без цены не трогается", of("", "100"), undefined);
check("эустома: только Стандарт — общая и сорт", plan.lines.filter((l) => l.flowerType === "eustoma").map((l) => `${l.variety || "все"}·${l.grade}:${l.after}`), ["все·Стандарт:670", "Alissa White·Стандарт:730"]);
check("эустома 50 см и мини-микс не тронуты", [of("", "50", "eustoma"), of("", "Мини-микс", "eustoma")], [undefined, undefined]);
check("хризантема не тронута", plan.lines.some((l) => l.flowerType === "chrysanthemum"), false);
check("пустых правил нет", plan.empty, []);

// после записи сорт со своей ценой по-прежнему перебивает общую, и обе выросли
const after = currentPrices([...rows, ...plan.lines.map((l) => R(l.flowerType, l.variety, l.grade, l.after, "2026-11-23"))], "2026-11-23");
check("после: общая роза 60 — 245, Red Naomi — 420, неизвестный сорт — общая", [priceFor(after, "rose", "Jana", "60"), priceFor(after, "rose", "Red Naomi", "60"), priceFor(after, "rose", "Новый", "40")], [245, 420, 180]);
check("после: эустома Стандарт 670 / Alissa White 730 / 50 см как было", [priceFor(after, "eustoma", "Corelli Pink", "Стандарт"), priceFor(after, "eustoma", "Alissa White", "Стандарт"), priceFor(after, "eustoma", "Corelli Pink", "50")], [670, 730, 400]);
check("вчера цены прежние (история цела)", priceFor(currentPrices([...rows, ...plan.lines.map((l) => R(l.flowerType, l.variety, l.grade, l.after, "2026-11-23"))], "2026-11-22"), "rose", "Jana", "60"), 235);

console.log("\n— Поставить цену (26.11.2026: «эустома 50 см — 250 тенге») —");
const rows2 = [...rows, R("eustoma", "Corelli Pink", "50", 155), R("eustoma", "Alissa Pink", "50", 250)];
const set = planPriceBump(currentPrices(rows2, "2026-11-26"), [{ flowerType: "eustoma", grade: "50", set: 250 }]);
if (typeof set === "string") throw new Error(set);
check("ставится общей строке и сорту со своей ценой; где уже 250 — не пишем", set.lines.map((l) => `${l.variety || "все"}·${l.grade}:${l.before}→${l.after}`), ["все·50:400→250", "Corelli Pink·50:155→250"]);
check("Стандарт и мини-микс не тронуты", set.lines.some((l) => l.grade !== "50"), false);
const same = planPriceBump(currentPrices([R("eustoma", "", "50", 250)], "2026-11-26"), [{ flowerType: "eustoma", grade: "50", set: 250 }]);
check("цена уже такая — писать нечего, но правило не «пустое»", typeof same === "string" ? same : [same.lines.length, same.empty.length], [0, 0]);
check("поставить ноль — отказ", typeof planPriceBump(prices, [{ flowerType: "eustoma", grade: "50", set: 0 }]), "string");
check("и прибавить, и поставить — отказ", typeof planPriceBump(prices, [{ flowerType: "eustoma", grade: "50", set: 250, delta: 10 }]), "string");
const afterSet = currentPrices([...rows2, ...set.lines.map((l) => R(l.flowerType, l.variety, l.grade, l.after, "2026-11-26"))], "2026-11-26");
check("после: любой сорт 50 см — 250, Стандарт как был", [priceFor(afterSet, "eustoma", "Corelli Pink", "50"), priceFor(afterSet, "eustoma", "Новый", "50"), priceFor(afterSet, "eustoma", "Corelli Pink", "Стандарт")], [250, 250, 570]);

console.log("\n— Один сорт (09.12.2026: названы цены Altaj, у остальных сортов они другие) —");
const chr = [R("chrysanthemum", "Altaj", "Высшая", 580), R("chrysanthemum", "Altaj", "Третья", 270), R("chrysanthemum", "Bacardy", "Высшая", 440), R("chrysanthemum", "Bacardy", "Третья", 220), R("chrysanthemum", "", "Высшая", 440)];
const one = planPriceBump(currentPrices(chr, "2026-12-10"), [{ flowerType: "chrysanthemum", variety: "Altaj", grade: "Высшая", set: 530 }, { flowerType: "chrysanthemum", variety: "Altaj", grade: "Третья", set: 250 }]);
if (typeof one === "string") throw new Error(one);
check("трогается только названный сорт", one.lines.map((l) => `${l.variety}·${l.grade}:${l.before}→${l.after}`), ["Altaj·Высшая:580→530", "Altaj·Третья:270→250"]);
const allSet = planPriceBump(currentPrices(chr, "2026-12-10"), [{ flowerType: "chrysanthemum", grade: "Высшая", set: 530 }]);
check("без сорта то же правило подняло бы остальные — поэтому сорт и называем", typeof allSet === "string" ? allSet : allSet.lines.filter((l) => l.after > l.before).map((l) => l.variety || "все"), ["все", "Bacardy"]);
const afterOne = currentPrices([...chr, ...one.lines.map((l) => R(l.flowerType, l.variety, l.grade, l.after, "2026-12-10"))], "2026-12-10");
check("после: Altaj 530 / 250, Bacardy 440 / 220 как были", [priceFor(afterOne, "chrysanthemum", "Altaj", "Высшая"), priceFor(afterOne, "chrysanthemum", "Altaj", "Третья"), priceFor(afterOne, "chrysanthemum", "Bacardy", "Высшая"), priceFor(afterOne, "chrysanthemum", "Bacardy", "Третья")], [530, 250, 440, 220]);
check("накануне цена Altaj прежняя", priceFor(currentPrices([...chr, ...one.lines.map((l) => R(l.flowerType, l.variety, l.grade, l.after, "2026-12-10"))], "2026-12-09"), "chrysanthemum", "Altaj", "Высшая"), 580);
const noVar = planPriceBump(currentPrices(chr, "2026-12-10"), [{ flowerType: "chrysanthemum", variety: "Алтай", grade: "Высшая", set: 530 }]);
check("сорта с таким названием нет — правило пустое, ничего не пишется", typeof noVar === "string" ? noVar : [noVar.lines.length, noVar.empty.length], [0, 1]);

console.log("\n— Тексты рассылок, которые ещё не ушли —");
const names = { flower: (f: string) => (f === "eustoma" ? "Эустома" : f === "rose" ? "Роза" : f), grade: (g: string) => (/^\d+$/.test(g) ? `${g} см` : g) };
const draft = ["Здравствуйте, {имя}!", "Свежий срез:", "", "• Эустома Corelli Pink, 50 см — *155 ₸*", "• Эустома Alissa White, 50 см — *400 ₸*", "• Эустома Alissa White, Стандарт — *630 ₸*", "• Роза Jumilia, 50 см — *155 ₸*", "", "Поставить вам на завтра?"].join("\n");
const fixed = repriceText(draft, set.lines, names);
check("сорт со своей ценой — новая цена", fixed.includes("• Эустома Corelli Pink, 50 см — *250 ₸*"), true);
check("сорт без своей цены шёл по общей — новая цена", fixed.includes("• Эустома Alissa White, 50 см — *250 ₸*"), true);
check("другая длина и другой цветок с той же цифрой не тронуты", [fixed.includes("• Эустома Alissa White, Стандарт — *630 ₸*"), fixed.includes("• Роза Jumilia, 50 см — *155 ₸*")], [true, true]);
check("остальной текст слово в слово", fixed.split("\n").filter((l) => !l.includes("Эустома")), draft.split("\n").filter((l) => !l.includes("Эустома")));
check("в строке не прежняя цена — не трогаем (текст уже переписан или цена своя)", repriceText("• Эустома Corelli Pink, 50 см — *300 ₸*", set.lines, names), "• Эустома Corelli Pink, 50 см — *300 ₸*");
check("ушедший текст копирайтера (дефис, без звёздочек) тоже понимается", repriceText("• Эустома Corelli Pink, 50 см - 155 ₸", set.lines, names), "• Эустома Corelli Pink, 50 см - 250 ₸");
check("цена с тысячами", repriceText("• Роза Catalina, 60 см — *1 200 ₸*", [{ flowerType: "rose", variety: "Catalina", grade: "60", before: 1200, after: 1350 }], names), "• Роза Catalina, 60 см — *1 350 ₸*");
check("текст без цен возвращается как был", repriceText("Здравствуйте!", set.lines, names), "Здравствуйте!");

console.log("\n— Отказы —");
check("правило без суммы", typeof planPriceBump(prices, [{ flowerType: "rose", delta: 0 }]), "string");
check("цена ушла бы в ноль", typeof planPriceBump(prices, [{ flowerType: "rose", delta: -60 }]), "string");
check("пересечение правил", typeof planPriceBump(prices, [{ flowerType: "rose", delta: 10 }, { flowerType: "rose", grade: "60", delta: 5 }]), "string");
const none = planPriceBump(prices, [{ flowerType: "eustoma", grade: "Стандартная", delta: 100 }]);
check("длины нет в прайсе — правило названо пустым, а не молча пропущено", typeof none === "string" ? none : none.empty.length, 1);
// взятые цены хризантемы Rose Farm (у Есентая) не пишутся отдельными строками
const borrowed = planPriceBump(prices, [{ flowerType: "chrysanthemum_rf", delta: 10 }]);
check("взятые у другого цветка цены не пишутся", typeof borrowed === "string" ? borrowed : [borrowed.lines.length, borrowed.empty.length], [0, 1]);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nПровалено: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
