/*
 * «Обзвон базы» (11.12.2026, владелец: «интерфейс для обзвона/написания всех клиентов кроме постоянников Ильяса,
 * Эмиля и Ильгара и Бауыржана»). Стережём обе стороны: пропустим постоянника — новый менеджер позвонит чужому
 * клиенту; спрячем лишнее — база останется необзвоненной. Запуск: npx tsx scripts/check-base-caller.ts
 */
import type { BaseEntry } from "../src/lib/baseClass";
import { OUTREACH_GROUPS, blockedWhy, buildOutreachQueue, outreachRef, outreachResults, protectedBy } from "../src/lib/baseCaller";
import { parseManagerProfiles } from "../src/lib/managerProfile";
import type { Lead, LeadTouch } from "../src/lib/types";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

const TODAY = "2026-12-11";
const ME = "natalya@demo.kz";
const ILYAS = "ilyas@demo.kz";
const EMIL = "emil@demo.kz";
const GONE = "gone@demo.kz";
const entry = (over: Partial<BaseEntry>): BaseEntry =>
  ({
    key: over.name ?? "k", kind: "client", cls: "cooling", name: "Клиент", city: "Алматы", phone: "+77010000001", owner: "", ownerState: "ok", ownerFrom: "card",
    clientIds: [], leadIds: [], orders: 0, revenue: 0, lastOrderDay: "", soldBy: "", chatWith: "", lines: [], waiting: false, optOut: false, off: false,
    duplicates: 0, callBase: false, fromAds: false, lastInAt: "", lastInText: "", lastInLine: "", lastAt: "", lastLine: "", pool: false, moveTo: "", moveWhy: "",
    msgIn: 0, msgOut: 0, inDays: 0, outAfterIn: 0, pastOrders: 0, firstSeen: "", priority: "back", priorityWhy: "покупал, не заказывает 43 дн.",
    ...over,
  }) as BaseEntry;
const lead = (over: Partial<Lead>): Lead => ({ leadId: "L1", createdAt: "2026-11-01T05:00:00.000Z", name: "Лид", phone: "+77010000002", managerEmail: "", stage: "new", nextTouchAt: "", clientId: "", campaign: "", history: "", note: "", contactPerson: "", ...over }) as Lead;
const touch = (over: Partial<LeadTouch>): LeadTouch => ({ touchId: "T", leadId: "L1", createdAt: `${TODAY}T05:00:00.000Z`, managerEmail: ME, channel: "Звонок", comment: "", stageFrom: "new", stageTo: "contact", nextTouchAt: "", outcome: "callback", ...over });

console.log("\n— Профиль —");
const profiles = parseManagerProfiles(JSON.stringify({ [ME]: { callBase: { except: [ILYAS, " Emil@Demo.kz ", "не почта", 5] } }, [ILYAS]: { city: "Астана" }, "all@demo.kz": { callBase: true }, "bad@demo.kz": { callBase: "да" } }));
check("исключения — почты в нижнем регистре, мусор отброшен", profiles[ME]?.callBase, [ILYAS, EMIL]);
check("true — открыт без исключений; нет поля или мусор — закрыт", [profiles["all@demo.kz"]?.callBase, profiles[ILYAS]?.callBase, profiles["bad@demo.kz"]?.callBase], [[], null, null]);

console.log("\n— Чей постоянник —");
const except = new Set([ILYAS, EMIL]);
const regulars = new Map([["C1", ILYAS], ["C9", GONE]]);
check("заказывает регулярно у Ильяса — не трогаем, даже если давно не брал", protectedBy(entry({ clientIds: ["C1"], priority: "back" }), except, regulars), ILYAS);
check("заказывал за 30 дней, карточка Эмиля — не трогаем", protectedBy(entry({ priority: "buy", owner: EMIL }), except, regulars), EMIL);
check("заказывал за 30 дней, оформлял Ильяс, карточка ничья — не трогаем", protectedBy(entry({ priority: "buy", soldBy: "Ilyas@demo.kz " }), except, regulars), ILYAS);
check("клиент Ильяса, но давно не покупает и не постоянник — в очередь", protectedBy(entry({ priority: "back", owner: ILYAS }), except, regulars), "");
check("постоянник менеджера не из списка — в очередь", protectedBy(entry({ clientIds: ["C9"], priority: "buy", owner: GONE }), except, regulars), "");
check("исключений нет — никого не прячем", protectedBy(entry({ clientIds: ["C1"], priority: "buy", owner: ILYAS }), new Set(), regulars), "");

console.log("\n— Кому не звоним вовсе —");
check("нет телефона", blockedWhy(entry({ phone: "" })), "нет телефона");
check("просил не писать", blockedWhy(entry({ optOut: true })), "просил не писать");
check("отказался", blockedWhy(entry({ priority: "dead", priorityWhy: "отказ: есть поставщик" })), "отказ: есть поставщик");
check("не отвечает на сообщения и нет WhatsApp — позвонить можно", [blockedWhy(entry({ priority: "dead", priorityWhy: "не ответил ни разу на 4 сообщения" })), blockedWhy(entry({ priority: "dead", priorityWhy: "нет номера WhatsApp" })), blockedWhy(entry({ priority: "dead", priorityWhy: "написал один раз и пропал" }))], ["", "", ""]);
check("обычный человек — можно", blockedWhy(entry({})), "");

console.log("\n— Кому писать итог —");
const leads = [lead({ leadId: "L1" }), lead({ leadId: "L2", stage: "lost" }), lead({ leadId: "L3", nextTouchAt: "2026-12-20" })];
const byId = new Map(leads.map((l) => [l.leadId, l]));
check("открытый лид — в него", outreachRef(entry({ leadIds: ["L2", "L1"], clientIds: ["C5"] }), byId).ref, "l:L1");
check("лид закрыт, есть карточка — в карточку (лид заведёт действие)", outreachRef(entry({ leadIds: ["L2"], clientIds: ["C5"] }), byId).ref, "c:C5");
check("ни лида, ни карточки — некому", outreachRef(entry({ leadIds: ["L2"] }), byId).ref, "");

console.log("\n— Очередь —");
const entries = [
  entry({ name: "Архив", priority: "archive", priorityWhy: "старое обращение", leadIds: ["A1"] }),
  entry({ name: "Вернуть-малый", clientIds: ["C2"], revenue: 50000, orders: 2, lastOrderDay: "2026-10-01" }),
  entry({ name: "Вернуть-крупный", clientIds: ["C3"], revenue: 900000, orders: 12, lastOrderDay: "2026-10-20", owner: ILYAS }),
  entry({ name: "Постоянник Ильяса", clientIds: ["C1"], priority: "buy", owner: ILYAS }),
  entry({ name: "Покупает у ушедшего", clientIds: ["C9"], priority: "buy", owner: GONE, lastOrderDay: "2026-12-05" }),
  entry({ name: "Покупает у Бауржана", clientIds: ["C8"], priority: "buy", owner: "baur@demo.kz", lastOrderDay: "2026-12-08" }),
  entry({ name: "Отказ", priority: "dead", priorityWhy: "отказ: не оптовик", leadIds: ["A2"] }),
  entry({ name: "Молчит", priority: "dead", priorityWhy: "не ответил ни разу на 3 сообщения", leadIds: ["A3"] }),
  entry({ name: "Перезвон", priority: "wake", leadIds: ["D1"] }),
  entry({ name: "Отложен", priority: "wake", leadIds: ["D2"] }),
  entry({ name: "Сегодня звонила", priority: "press", leadIds: ["D3"] }),
  entry({ name: "Отказал ей", clientIds: ["C7"], leadIds: ["D4"] }),
  entry({ name: "Чужой горячий", priority: "hot", owner: EMIL, leadIds: ["A4"], lastInAt: "2026-12-10T06:00:00.000Z", lastInText: "Есть Алтай?", lastInLine: "m-emil" }),
  entry({ name: "Без телефона", phone: "", leadIds: ["A5"] }),
];
const qLeads = ["A1", "A2", "A3", "A4", "A5", "D1", "D2", "D3"].map((id) => lead({ leadId: id, stage: id === "A2" ? "lost" : "new", nextTouchAt: id === "D1" ? "2026-12-10" : id === "D2" ? "2026-12-15" : "", managerEmail: id === "A4" ? EMIL : "" })).concat(lead({ leadId: "D4", stage: "lost", clientId: "C7" }));
const touches = [
  touch({ leadId: "D1", createdAt: "2026-12-09T05:00:00.000Z", nextTouchAt: "2026-12-10" }),
  touch({ leadId: "D2", createdAt: "2026-12-09T05:00:00.000Z", nextTouchAt: "2026-12-15" }),
  touch({ leadId: "D3", createdAt: `${TODAY}T04:00:00.000Z`, outcome: "price_sent", nextTouchAt: "2026-12-13" }),
  touch({ leadId: "D4", createdAt: "2026-12-08T05:00:00.000Z", outcome: "not_interested", stageTo: "lost" }),
  touch({ leadId: "A1", createdAt: "2026-12-01T05:00:00.000Z", managerEmail: ILYAS, outcome: "no_answer" }),
];
const nameOf = (e: string) => ({ [ILYAS]: "Ильяс", [EMIL]: "Эмиль", "baur@demo.kz": "Бауржан", [ME]: "Наталья" })[e] ?? e;
const q = buildOutreachQueue({ entries, leads: qLeads, touches, me: ME, except: [ILYAS, EMIL], regulars, today: TODAY, nameOf, lineName: (l) => (l === "m-emil" ? "Эмиль" : "основной"), working: new Set([ILYAS, EMIL, "baur@demo.kz", ME]) });
check("порядок: перезвон → вернуть (крупный первым) → разбудить… → архив → молчат → чужой разговор → чужие покупатели", q.items.map((i) => i.name), ["Перезвон", "Вернуть-крупный", "Вернуть-малый", "Архив", "Молчит", "Чужой горячий", "Покупает у Бауржана", "Покупает у ушедшего"]);
check("числа по группам сходятся с очередью", [OUTREACH_GROUPS.reduce((s, g) => s + q.counts[g], 0), q.counts.due, q.counts.back, q.counts.buy], [q.items.length, 1, 2, 2]);
check("постоянник спрятан и посчитан у своего менеджера", [q.protectedCount, Array.from(q.protectedByManager.entries())], [1, [[ILYAS, 1]]]);
check("отказ, без телефона и отказавший ей самой — не в очереди", q.blocked, 3);
check("звонила сегодня и отложенные — не в очереди, но посчитаны", [q.doneToday, q.later], [1, 1]);
const hot = q.items.find((i) => i.name === "Чужой горячий")!;
check("чужой живой разговор — с предупреждением и именем менеджера", [(hot.warn ?? "").includes("Эмиль"), (hot.warn ?? "").includes("договоритесь"), hot.tags?.some((t) => t === "менеджер: Эмиль")], [true, true, true]);
const buy = q.items.find((i) => i.name === "Покупает у Бауржана")!;
check("чужой покупатель (менеджер не в списке) — показан, но с предупреждением", [(buy.warn ?? "").includes("Бауржан"), (buy.warn ?? "").includes("08.12.2026")], [true, true]);
check("покупатель ушедшего менеджера — без предупреждения", q.items.find((i) => i.name === "Покупает у ушедшего")!.warn, "");
const big = q.items.find((i) => i.name === "Вернуть-крупный")!;
check("что известно: заявки и деньги; карточка — клиентская; итог пишется в карточку", [big.facts?.[0].includes("заявок 12"), big.cardHref, big.ref], [true, "/clients/C3", "c:C3"]);
check("перезвон: ссылка на лид, причина «due», дата", [q.items[0].ref, q.items[0].why, q.items[0].nextTouchAt], ["l:D1", "due", "2026-12-10"]);
check("чужое «не дозвонился» в счёт попыток идёт, а её очередь не меняет", [q.items.find((i) => i.name === "Архив")!.attempts, q.items.find((i) => i.name === "Архив")!.group], [1, "archive"]);
const all = buildOutreachQueue({ entries, leads: qLeads, touches: [], me: ME, except: [], regulars, today: TODAY, nameOf, lineName: () => "", working: new Set([ILYAS]) });
check("без исключений постоянник Ильяса тоже в очереди — в самом конце, с предупреждением", [all.protectedCount, all.items.some((i) => i.name === "Постоянник Ильяса" && (i.warn ?? "").includes("Ильяс"))], [0, true]);

console.log("\n— Итоги для владельца —");
const res = outreachResults(touches, ME, TODAY, 7);
check("семь дней, сегодня первым", [res.length, res[0].day, res[6].day], [7, TODAY, "2026-12-05"]);
check("считаются только её итоги", [res[0].total, res[2].total, res[2].byOutcome.get("callback"), res[3].byOutcome.get("not_interested")], [1, 2, 2, 1]);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nПровалено: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
