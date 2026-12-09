/*
 * Скидка от объёма (09.12.2026, владелец: «На заказы от 500 шт индивидуальная скидка до 10%»). Стережём обе стороны:
 * пропустим большой заказ — бот оформит его и выставит счёт по полной цене, хотя клиенту положена скидка; остановим
 * лишнее — бот перестанет оформлять обычные заказы.
 *
 * Запуск: npx tsx scripts/check-volume-discount.ts
 */
import { parseVolumeDiscount, volumeDiscountHit, volumeDiscountNote, volumeDiscountOnce, volumeDiscountPromptBlock, volumeDiscountReply, volumeDiscountTalkNote, volumeDiscountTalkReply } from "../src/lib/volumeDiscount";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}
const rules = parseVolumeDiscount('[{"flowerType":"chrysanthemum","from":500,"upToPercent":10}]');
check("настройка читается", rules, [{ flowerType: "chrysanthemum", from: 500, upToPercent: 10 }]);
check("пусто, мусор, не список, незнакомый цветок, ноль — правил нет", [parseVolumeDiscount(""), parseVolumeDiscount("{"), parseVolumeDiscount('{"a":1}'), parseVolumeDiscount('[{"flowerType":"tulip","from":500,"upToPercent":10}]'), parseVolumeDiscount('[{"flowerType":"rose","from":0,"upToPercent":10}]')].map((x) => x.length), [0, 0, 0, 0, 0]);

const I = (flowerType: string, quantity: number, variety = "Altaj", grade = "Третья", unitPrice = 250) => ({ flowerType, variety, grade, quantity, unitPrice });
check("499 шт. — обычный заказ", volumeDiscountHit(rules, [I("chrysanthemum", 499)]), null);
check("ровно 500 — под скидку", volumeDiscountHit(rules, [I("chrysanthemum", 500)])?.quantity, 500);
check("две позиции хризантемы по 300 — вместе 600", volumeDiscountHit(rules, [I("chrysanthemum", 300), I("chrysanthemum", 300, "Bacardy", "Вторая", 350)])?.quantity, 600);
check("хризантема Есентая и Rose Farm считаются вместе", volumeDiscountHit(rules, [I("chrysanthemum", 300), I("chrysanthemum_rf", 250)])?.quantity, 550);
check("роза в счёт хризантемы не идёт", volumeDiscountHit(rules, [I("rose", 2000, "Jumilia", "60", 235), I("chrysanthemum", 100)]), null);
check("правил нет — никого не останавливаем", volumeDiscountHit([], [I("chrysanthemum", 5000)]), null);

const hit = volumeDiscountHit(rules, [I("chrysanthemum", 600)])!;
const reply = volumeDiscountReply(hit);
check("клиенту: скидка названа, размер по его заказу — нет", [reply.includes("от 500 шт."), reply.includes("до 10 %"), /уточню размер/i.test(reply), /\d+\s*₸/.test(reply)], [true, true, true, false]);
const note = volumeDiscountNote(hit, [I("chrysanthemum", 600)], "2026-12-10");
check("команде: состав, день, сумма по прайсу и что делать", [note.startsWith("внимание: скидка от объёма"), note.includes("Altaj Третья 600 шт. по 250 ₸"), note.includes("на 10.12"), note.includes("150 000 ₸"), note.includes("НЕ оформлен")], [true, true, true, true, true]);

check("разговор об объёме: первый раз — про скидку, потом — что уточняем (не повторяемся)", [volumeDiscountTalkReply(hit, []) === reply, volumeDiscountTalkReply(hit, ["Здравствуйте!", reply]).includes("ещё уточняю")], [true, true]);
const talk = volumeDiscountTalkNote(hit, [{ flowerType: "chrysanthemum", variety: "Altaj", grade: "Третья", quantity: 600 }]);
check("команде о разговоре: состав без цен и что делать", [talk.startsWith("внимание: скидка от объёма"), talk.includes("Altaj Третья 600 шт."), talk.includes("ответьте клиенту")], [true, true, true]);
check("заказ остановлен, а про скидку уже сказано — не повторяемся; обычный текст заказа не трогаем", [volumeDiscountOnce(reply, [reply]).includes("ещё уточняю"), volumeDiscountOnce(reply, ["Здравствуйте!"]) === reply, volumeDiscountOnce("Заказ №AB12C оформлен.", [reply])], [true, true, "Заказ №AB12C оформлен."]);
const block = volumeDiscountPromptBlock(rules);
check("подсказка: условие, запрет называть размер и оформлять, позвать человека", [block.includes("Хризантема: на заказ от 500 шт."), block.includes("до 10 %"), block.includes("НЕ называй"), block.includes("order не заполняй"), block.includes("скидка от объёма: позиция, количество"), block.includes("НЕ говори, что скидки нет")], [true, true, true, true, true, true]);
check("правил нет — блока нет", volumeDiscountPromptBlock([]), "");

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nПровалено: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
