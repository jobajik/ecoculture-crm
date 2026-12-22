/*
 * «Квалификация» (11.12.2026, владелец: «выдавать менеджерам по 20 клиентов, чтобы они звонили и делали квалификацию…
 * если клиент готов работать с менеджером — чтобы могли перевести к себе»). Стережём обе стороны: выдадим лишнего —
 * менеджер позвонит чужому клиенту или двое позвонят одному; не выдадим нужного — база останется неразобранной; дадим
 * забрать чужого — клиент тихо уйдёт к другому менеджеру вместе с выручкой.
 *
 * Запуск: npx tsx scripts/check-qualify.ts
 */
import type { BaseEntry } from "../src/lib/baseClass";
import { QUALIFY_MAX, QUALIFY_MORE, QUALIFY_POOL_PREFIX, managerTag, qualifyByDay, qualifyDayRecords, addDays, answerRefusal, cleanAnswer, dailyCount, doneLabel, parseQualifyPool, pickEvenly, pickerOf, poolCandidates, poolsFromSettings, qualifyPoolValue, planQualify, qualifyComment, qualifyOwner, qualifyQueue, qualifySkip, qualifyStates, qualifySummary, type Picker, type Qualification, type QualifyAnswer } from "../src/lib/qualify";
import { touchRefusal } from "../src/lib/leads";
import { canOpen } from "../src/lib/access";
import { parseManagerProfiles } from "../src/lib/managerProfile";
import { navLinksFor } from "../src/components/navLinks";
import type { Lead } from "../src/lib/types";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

const TODAY = "2026-12-12";
const ME = "ilyas@demo.kz";
const EMIL = "emil@demo.kz";
const SALT = "saltanat@demo.kz";
const GONE = "gone@demo.kz";
const pickers: Picker[] = [
  { email: ME, scope: "" },
  { email: EMIL, scope: "" },
  { email: SALT, scope: "astana" },
];
let seq = 0;
const entry = (over: Partial<BaseEntry>): BaseEntry =>
  ({
    key: String(7010000000 + ++seq), kind: "lead", cls: "silent", name: `Клиент ${seq}`, city: "Алматы", phone: "+77010000001", owner: "", ownerState: "none", ownerFrom: "",
    clientIds: [], leadIds: [`L${seq}`], orders: 0, revenue: 0, lastOrderDay: "", soldBy: "", chatWith: "", lines: [], waiting: false, optOut: false, off: false,
    duplicates: 0, callBase: false, fromAds: false, lastInAt: "", lastInText: "", lastInLine: "", lastAt: "", lastLine: "", pool: false, moveTo: "", moveWhy: "",
    msgIn: 0, msgOut: 0, inDays: 0, outAfterIn: 0, pastOrders: 0, firstSeen: "2026-10-01", priority: "wake", priorityWhy: "свежее обращение",
    ...over,
  }) as BaseEntry;
const lead = (leadId: string, over: Partial<Lead> = {}): Lead => ({ leadId, createdAt: "2026-11-01T05:00:00.000Z", name: "Лид", phone: "+77010000002", managerEmail: "", stage: "new", nextTouchAt: "", clientId: "", campaign: "", history: "", note: "", contactPerson: "", clientType: "", ...over }) as Lead;
const row = (personKey: string, verdict: string, over: Partial<Qualification> = {}): Qualification => ({ qualId: `Q${++seq}`, createdAt: `${TODAY}T04:00:00.000Z`, personKey, clientId: "", leadId: "", name: "", city: "", managerEmail: ME, verdict, clientType: "", flowers: "", volume: "", reason: "", note: "", took: false, prevOwner: "", nextTouchAt: "", ...over });

console.log("\n— Сколько в день —");
check("настройка: число, мусор и ноль — 20, слишком много — 20", [dailyCount("15"), dailyCount(""), dailyCount("много"), dailyCount("0"), dailyCount("500")], [15, 20, 20, 20, 20]);

console.log("\n— Чей человек —");
const own = entry({ owner: ME, ownerState: "ok" });
const others = entry({ owner: EMIL, ownerState: "ok" });
const gone = entry({ owner: GONE, ownerState: "gone" });
check("мой — мой; другого действующего менеджера — не выдаём", [qualifyOwner(own, ME, pickers), qualifyOwner(others, ME, pickers)], ["own", "other"]);
check("хозяин ушёл — человек ничей: достаётся ровно одному менеджеру", [ME, EMIL].filter((m) => qualifyOwner(gone, m, pickers) === "free").length, 1);
const free = Array.from({ length: 200 }, () => entry({}));
const four: Picker[] = ["a@d.kz", "b@d.kz", "c@d.kz", "d@d.kz"].map((email) => ({ email, scope: "" }));
const spread = four.map((p) => Array.from({ length: 2000 }, (_, i) => pickerOf({ key: String(7010000000 + i * 7), city: "" }, four)).filter((m) => m === p.email).length);
check("четверо на 2 000 номеров подряд: у каждого от 420 до 580", spread.every((c) => c >= 420 && c <= 580), true);
const share = free.filter((e) => pickerOf(e, pickers) === ME).length;
check("ничьи делятся между менеджерами без города примерно поровну, а городскому не достаются", [share > 70 && share < 130, free.filter((e) => pickerOf(e, pickers) === SALT).length, free.every((e) => [ME, EMIL].includes(pickerOf(e, pickers)))], [true, 0, true]);
const astana = entry({ city: "г. Астана" });
check("ничей из Астаны — только менеджеру Астаны", [pickerOf(astana, pickers), qualifyOwner(astana, ME, pickers), qualifyOwner(astana, SALT, pickers)], [SALT, "share", "free"]);
check("в городе нет своего менеджера — человек идёт общим", [ME, EMIL].includes(pickerOf(entry({ city: "Семей" }), pickers)), true);
check("менеджеров нет — никому", pickerOf(entry({}), []), "");

console.log("\n— Кого не выдаём —");
const leadById = new Map<string, Lead>();
const withLead = (e: BaseEntry, over: Partial<Lead> = {}) => {
  for (const id of e.leadIds) leadById.set(id, lead(id, over));
  return e;
};
const regulars = new Map([["CREG", ME]]);
check("обычный человек с открытым лидом — выдаём", qualifySkip(withLead(entry({})), regulars, leadById), "");
check("покупает (заказ за 30 дней)", qualifySkip(withLead(entry({ priority: "buy", clientIds: ["C1"] })), regulars, leadById), "покупает");
check("заказывает регулярно", qualifySkip(withLead(entry({ priority: "back", clientIds: ["CREG"] })), regulars, leadById), "заказывает регулярно");
check("отказался, просил не писать, нет телефона", [qualifySkip(withLead(entry({ priority: "dead", priorityWhy: "отказ: есть поставщик" })), regulars, leadById), qualifySkip(withLead(entry({ optOut: true })), regulars, leadById), qualifySkip(withLead(entry({ phone: "" })), regulars, leadById)], ["отказ: есть поставщик", "просил не писать", "нет телефона"]);
check("не отвечает на сообщения — звонком проверить можно", qualifySkip(withLead(entry({ priority: "dead", priorityWhy: "не ответил ни разу на 4 сообщения" })), regulars, leadById), "");
check("ни карточки, ни открытого лида — писать некуда", qualifySkip(withLead(entry({}), { stage: "lost" }), regulars, leadById), "нет карточки и открытого лида");

console.log("\n— Состояние по строкам —");
const st = qualifyStates([
  row("A", "no_answer", { createdAt: "2026-12-09T04:00:00.000Z" }),
  row("A", "no_answer", { createdAt: "2026-12-10T04:00:00.000Z" }),
  row("B", "no_answer", { createdAt: "2026-12-08T04:00:00.000Z" }),
  row("B", "no_answer", { createdAt: "2026-12-09T04:00:00.000Z" }),
  row("B", "no_answer", { createdAt: "2026-12-10T04:00:00.000Z" }),
  row("C", "not_ours", { createdAt: "2026-12-09T04:00:00.000Z", reason: "retail" }),
  row("C", "fit", { createdAt: "2026-12-10T04:00:00.000Z", took: true }),
  row("D", "later", { createdAt: "2026-12-09T04:00:00.000Z" }),
  row("D", "no_answer", { createdAt: "2026-12-10T04:00:00.000Z" }),
]);
check("два «не дозвонился» — ещё выдаём; три — закрыт", [st.get("A")?.final ?? null, st.get("A")?.noAnswers, st.get("B")?.final?.verdict, st.get("B")?.noAnswers], [null, 2, "no_answer", 3]);
check("исправление: считается последний вердикт", [st.get("C")?.final?.verdict, st.get("C")?.final?.took], ["fit", true]);
check("«не дозвонился» после вердикта вердикт не снимает", st.get("D")?.final?.verdict, "later");

console.log("\n— Список на день —");
seq = 100;
leadById.clear();
const mk = (over: Partial<BaseEntry>, l: Partial<Lead> = {}) => withLead(entry(over), l);
// Ничьих подбираем так, чтобы они попали в мою долю: правило деления проверено выше.
const mineFree = (over: Partial<BaseEntry>) => {
  for (;;) {
    const e = entry(over);
    if (pickerOf(e, pickers) === ME) return withLead(e);
  }
};
const people = {
  ownBack: mk({ name: "Свой: вернуть", owner: ME, ownerState: "ok", priority: "back", clientIds: ["C10"], revenue: 500000, orders: 6, lastOrderDay: "2026-10-01" }),
  ownBackSmall: mk({ name: "Свой: вернуть, мелкий", owner: ME, ownerState: "ok", priority: "back", clientIds: ["C11"], revenue: 20000, orders: 1, lastOrderDay: "2026-09-01" }),
  ownArchive: mk({ name: "Свой: архив", owner: ME, ownerState: "ok", priority: "archive" }),
  ownBuy: mk({ name: "Свой: покупает", owner: ME, ownerState: "ok", priority: "buy", clientIds: ["C12"] }),
  ownDoneBefore: mk({ name: "Свой: уже разобран", owner: ME, ownerState: "ok", priority: "press" }),
  ownNoAnswerYesterday: mk({ name: "Свой: вчера не дозвонились", owner: ME, ownerState: "ok", priority: "press" }),
  ownToday: mk({ name: "Свой: сегодня записан", owner: ME, ownerState: "ok", priority: "wake" }),
  freePress: mineFree({ name: "Ничей: дожать", priority: "press" }),
  freeWake: mineFree({ name: "Ничей: разбудить", priority: "wake" }),
  emils: mk({ name: "Эмиля", owner: EMIL, ownerState: "ok", priority: "back" }),
  refused: mk({ name: "Отказ", owner: ME, ownerState: "ok", priority: "dead", priorityWhy: "отказ: не оптовик" }),
};
const rows = [
  row(people.ownDoneBefore.key, "later", { createdAt: "2026-12-10T04:00:00.000Z" }),
  row(people.ownNoAnswerYesterday.key, "no_answer", { createdAt: "2026-12-11T04:00:00.000Z" }),
  row(people.ownToday.key, "fit", { createdAt: `${TODAY}T03:00:00.000Z`, took: false }),
  row(people.freeWake.key, "no_answer", { createdAt: `${TODAY}T03:30:00.000Z`, managerEmail: EMIL }),
];
const input = { entries: Object.values(people), leads: Array.from(leadById.values()), touches: [], clientTypeOf: (id: string) => (id === "C10" ? "Оптовик" : ""), me: ME, today: TODAY, regulars, rows, pickers, nameOf: (e: string) => e.split("@")[0], lineName: () => "основной" };
const q = qualifyQueue({ ...input, count: 20 });
check("порядок: свои (вернуть — крупный первым, дожать, архив), потом ничьи; сделанные сегодня — в конце", q.items.map((i) => i.name), ["Свой: вернуть", "Свой: вернуть, мелкий", "Свой: вчера не дозвонились", "Свой: архив", "Ничей: дожать", "Ничей: разбудить", "Свой: сегодня записан"]);
check("сделано сегодня считается и помечено", [q.doneToday, q.items[q.items.length - 1].done?.label], [1, "Наш клиент"]);
check("вчерашний «не дозвонился» выдан снова и это видно", q.items.find((i) => i.name === "Свой: вчера не дозвонились")?.noAnswers, 1);
check("тип точки берётся из карточки; свой помечен; ничьему можно стать моим", [q.items[0].clientType, q.items[0].own, q.items[4].own, q.items[4].ownerLabel], ["Оптовик", true, false, "ничей"]);
const small = qualifyQueue({ ...input, count: 3 });
check("список на 3: двое новых и сегодняшний; остальные — «дальше в очереди»", [small.items.map((i) => i.name), small.leftOwn, small.leftFree], [["Свой: вернуть", "Свой: вернуть, мелкий", "Свой: сегодня записан"], 2, 2]);
check("список не прыгает: записал первого — остальные те же", qualifyQueue({ ...input, rows: [...rows, row(people.ownBack.key, "not_ours", { createdAt: `${TODAY}T05:00:00.000Z` })], count: 3 }).items.map((i) => i.name), ["Свой: вернуть, мелкий", "Свой: сегодня записан", "Свой: вернуть"]);
const emil = qualifyQueue({ ...input, me: EMIL, count: 20 });
check("у Эмиля: его человек и сегодняшний ничей, которому он звонил; моих и моей доли нет", emil.items.map((i) => i.name).sort(), ["Ничей: разбудить", "Эмиля"]);

console.log("\n— Ответ и запись —");
const A = (over: Partial<QualifyAnswer>): QualifyAnswer => ({ ...cleanAnswer({}), ...over });
check("чужое из браузера отбрасывается", cleanAnswer({ verdict: "удалить", clientType: "Магазин", flowers: ["Роза", "Тюльпан"], volume: "много", reason: "x", note: "  два   слова ", take: "yes", date: "завтра" }), { verdict: "", clientType: "", flowers: ["Роза"], volume: "", reason: "", note: "два слова", take: false, date: "" });
const ctx = { today: TODAY, canTake: true };
check("без итога; «наш» без типа точки; «не наш» без причины; «другое» без пояснения", [answerRefusal(A({}), ctx), answerRefusal(A({ verdict: "fit" }), ctx), answerRefusal(A({ verdict: "not_ours" }), ctx), answerRefusal(A({ verdict: "not_ours", reason: "other" }), ctx)].map((x) => !!x), [true, true, true, true]);
check("полный ответ проходит; «не дозвонился» — без полей", [answerRefusal(A({ verdict: "fit", clientType: "Оптовик", take: true }), ctx), answerRefusal(A({ verdict: "no_answer" }), ctx), answerRefusal(A({ verdict: "not_ours", reason: "retail" }), ctx)], ["", "", ""]);
check("забрать чужого нельзя; забрать «позже» и «не наш» нельзя; день в прошлом нельзя", [answerRefusal(A({ verdict: "fit", clientType: "Оптовик", take: true }), { today: TODAY, canTake: false }), answerRefusal(A({ verdict: "later", clientType: "Оптовик", take: true }), ctx), answerRefusal(A({ verdict: "fit", clientType: "Оптовик", date: "2026-12-01" }), ctx)].map((x) => !!x), [true, true, true]);

const L = lead("LX");
const fit = planQualify(A({ verdict: "fit", clientType: "Флористический салон", flowers: ["Роза", "Эустома"], volume: "100–500 шт. в неделю", take: true, note: "Говорил с Айгуль" }), L, { today: TODAY, noAnswersBefore: 0, own: false });
check("«наш, записать на меня»: лид в «Контакт», звонок послезавтра, забирает", [fit.touch.stage, fit.touch.nextTouchAt, fit.take, fit.record.took, fit.closed, fit.outcome], ["contact", addDays(TODAY, 2), true, true, false, "callback"]);
check("касание читается без вкладки квалификации", fit.touch.comment, "Квалификация: наш клиент · флористический салон · берёт: роза, эустома · 100–500 шт. в неделю · записан на меня. Говорил с Айгуль");
check("касание проходит правило касаний", touchRefusal(fit.touch, L, TODAY), "");
check("свой клиент: галочка ничего не меняет", [planQualify(A({ verdict: "fit", clientType: "Оптовик", take: true }), L, { today: TODAY, noAnswersBefore: 0, own: true }).take, planQualify(A({ verdict: "fit", clientType: "Оптовик", take: true }), L, { today: TODAY, noAnswersBefore: 0, own: true }).touch.comment.includes("записан на меня")], [false, false]);
const later = planQualify(A({ verdict: "later", clientType: "Оптовик" }), lead("LY", { stage: "offer" }), { today: TODAY, noAnswersBefore: 0, own: true });
check("«позже»: стадия не падает, звонок через две недели", [later.touch.stage, later.touch.nextTouchAt, later.outcome, later.closed], ["offer", addDays(TODAY, 14), "seasonal", false]);
const not = planQualify(A({ verdict: "not_ours", reason: "retail", clientType: "Оптовик", take: true }), L, { today: TODAY, noAnswersBefore: 0, own: false });
check("«не наш»: лид закрыт причиной, которую база читает как «не наш»; тип точки и «на меня» не пишутся", [not.touch.stage, not.touch.lostReason, not.closed, not.take, not.record.clientType, not.record.reason, touchRefusal(not.touch, L, TODAY)], ["lost", "Не оптовик (розница)", true, false, "", "retail", ""]);
const na1 = planQualify(A({ verdict: "no_answer" }), L, { today: TODAY, noAnswersBefore: 0, own: false });
const na3 = planQualify(A({ verdict: "no_answer" }), L, { today: TODAY, noAnswersBefore: 2, own: false });
check("не дозвонился: первый раз — завтра снова, третий — закрыт «не выходит на связь»", [na1.closed, na1.touch.nextTouchAt, na1.touch.stage, na3.closed, na3.touch.stage, na3.touch.lostReason, touchRefusal(na1.touch, L, TODAY), touchRefusal(na3.touch, L, TODAY)], [false, addDays(TODAY, 1), "new", true, "lost", "Не выходит на связь", "", ""]);
check("«Пробный» без карточки клиента — пишем «Отправили прайс», а не застреваем", [planQualify(A({ verdict: "later", clientType: "Оптовик" }), lead("LZ", { stage: "trial" }), { today: TODAY, noAnswersBefore: 0, own: true }).touch.stage, planQualify(A({ verdict: "fit", clientType: "Оптовик" }), lead("LW", { stage: "trial", clientId: "C1" }), { today: TODAY, noAnswersBefore: 0, own: true }).touch.stage], ["offer", "trial"]);
check("исправление закрытого: «наш» открывает лид снова", planQualify(A({ verdict: "fit", clientType: "Оптовик" }), lead("LV", { stage: "lost" }), { today: TODAY, noAnswersBefore: 0, own: true }).touch.stage, "contact");
check("подписи сделанного", [doneLabel(row("X", "fit", { took: true })), doneLabel(row("X", "not_ours", { reason: "wrong" })), doneLabel(row("X", "no_answer")), qualifyComment(A({ verdict: "no_answer" }), { attempt: 3, closed: true })], ["Наш клиент · записан на вас", "Не наш: неверный номер", "Не дозвонился", "Квалификация: не дозвонился (попытка 3 из 3) — закрываю"]);

console.log("\n— Сводка —");
const sum = qualifySummary(
  [
    row("P1", "no_answer", { createdAt: `${TODAY}T03:00:00.000Z` }),
    row("P1", "fit", { createdAt: `${TODAY}T03:10:00.000Z`, took: true }),
    row("P2", "not_ours", { createdAt: "2026-12-10T04:00:00.000Z" }),
    row("P3", "later", { createdAt: "2026-12-01T04:00:00.000Z" }),
    row("P4", "fit", { createdAt: `${TODAY}T05:00:00.000Z`, managerEmail: EMIL }),
  ],
  [ME, EMIL, SALT],
  TODAY,
  7
);
check("человек, записанный дважды за день, считается раз — по последней записи; старше недели не в счёт", sum.find((r) => r.email === ME), { email: ME, today: 1, week: 2, fit: 1, later: 0, notOurs: 1, noAnswer: 0, took: 1 });
check("менеджер без записей в сводке есть — нулями", sum.find((r) => r.email === SALT)?.week, 0);

console.log("\n— Закреплённый пул и выключенная квалификация (14.12.2026) —");
const AIDANA = "aidana@demo.kz";
check("настройка пула: число в день и номера; мусор и пустой список — пула нет", [parseQualifyPool(AIDANA, qualifyPoolValue(80, ["7010000001", "7010000002", "7010000001"])), parseQualifyPool(AIDANA, "мусор"), parseQualifyPool(AIDANA, qualifyPoolValue(80, []))], [{ email: AIDANA, daily: 80, keys: ["7010000001", "7010000002"] }, null, null]);
const settings = { [`${QUALIFY_POOL_PREFIX}${AIDANA}`]: qualifyPoolValue(80, [people.freePress.key, people.ownArchive.key]), QualifyDaily: "20" };
const pooled = poolsFromSettings(settings);
check("пулы из настроек: чей человек", [pooled.pools.length, pooled.ownerOf.get(people.freePress.key), pooled.ownerOf.get(people.freeWake.key) ?? null], [1, AIDANA, null]);
check("человек из пула — только хозяину пула: ни менеджеру, в чьей он доле, ни даже своему менеджеру", [qualifyOwner(people.freePress, AIDANA, pickers, pooled.ownerOf), qualifyOwner(people.freePress, ME, pickers, pooled.ownerOf), qualifyOwner(people.ownArchive, ME, pickers, pooled.ownerOf)], ["free", "share", "share"]);
check("без пула хозяину пула не достаётся никто: чужая доля и чужие клиенты", [qualifyOwner(people.freeWake, AIDANA, pickers, pooled.ownerOf), qualifyOwner(people.emils, AIDANA, pickers, pooled.ownerOf)], ["share", "other"]);
const hers = qualifyQueue({ ...input, me: AIDANA, pools: pooled.ownerOf, count: 80 });
check("список хозяина пула — только пул, «своих» в нём нет", [hers.items.map((i) => i.name).sort(), hers.items.some((i) => i.own)], [["Ничей: дожать", "Свой: архив"], false]);
const mineAfter = qualifyQueue({ ...input, pools: pooled.ownerOf, count: 20 });
check("у менеджера люди из пула из списка ушли, остальные на месте", [mineAfter.items.some((i) => ["Ничей: дожать", "Свой: архив"].includes(i.name)), mineAfter.items.some((i) => i.name === "Свой: вернуть")], [false, true]);
const cand = poolCandidates({ entries: Object.values(people), leads: Array.from(leadById.values()), regulars, rows, me: AIDANA });
check("в пул годятся только ничьи, которых квалификация ещё не касалась: клиенты менеджеров и начатые — нет", cand.map((e) => e.name), ["Ничей: дожать"]);
check("человек из чужого пула в кандидаты не идёт, из своего — идёт", [poolCandidates({ entries: Object.values(people), leads: Array.from(leadById.values()), regulars, rows, me: AIDANA, pools: new Map([[people.freePress.key, "other@demo.kz"]]) }).length, poolCandidates({ entries: Object.values(people), leads: Array.from(leadById.values()), regulars, rows, me: AIDANA, pools: pooled.ownerOf }).length], [0, 1]);
const ten = Array.from({ length: 10 }, (_, i) => i);
check("равномерный срез: ровно столько, сколько просили, по всей длине списка", [pickEvenly(ten, 4), pickEvenly(ten, 10).length, pickEvenly(ten, 25).length, pickEvenly(ten, 0)], [[2, 4, 7, 9], 10, 10, []]);
check("срез из 4 175 на 2 000 — ровно 2 000", pickEvenly(Array.from({ length: 4175 }, (_, i) => i), 2000).length, 2000);
// Выключенный менеджер в `pickers` не попадает (`qualifyRunner.ts`): его доля ничьих расходится по остальным.
const without = pickers.filter((p) => p.email !== SALT);
check("менеджер города снят с квалификации — ничей из его города идёт общим менеджерам", [ME, EMIL].includes(pickerOf(astana, without)), true);
check("снятому менеджеру ничьи не достаются, его собственные клиенты остаются его", [free.filter((e) => pickerOf(e, without) === SALT).length, qualifyOwner(entry({ owner: SALT, ownerState: "ok" }), ME, without)], [0, "other"]);
check("профиль: квалификация выключена только явным false", [parseManagerProfiles(JSON.stringify({ "a@d.kz": { city: "Астана", qualify: false }, "b@d.kz": { city: "Астана" }, "c@d.kz": { qualify: "нет" } }))["a@d.kz"].qualify, parseManagerProfiles(JSON.stringify({ "b@d.kz": { city: "Астана" } }))["b@d.kz"].qualify, parseManagerProfiles(JSON.stringify({ "c@d.kz": { qualify: "нет" } }))["c@d.kz"].qualify], [false, true, true]);
check("тип «Берёт для себя» принимается и пишется в касание; незнакомый тип — пусто", [cleanAnswer({ verdict: "fit", clientType: "Берёт для себя" }).clientType, cleanAnswer({ verdict: "fit", clientType: "Частник" }).clientType, answerRefusal(A({ verdict: "fit", clientType: "Берёт для себя" }), ctx), qualifyComment(A({ verdict: "later", clientType: "Берёт для себя" }))], ["Берёт для себя", "", "", "Квалификация: наш, но позже · берёт для себя"]);
check("«Добавить ещё» добавляет 20, дневной предел — 160", [QUALIFY_MORE, QUALIFY_MAX], [20, 160]);
check("число в день до 160: пул на 80 в день принимается", [dailyCount("80"), dailyCount("160"), dailyCount("161")], [80, 160, 20]);

console.log("\n— Роль «Квалификация клиентов»: открыта одна страница —");
const closed = ["/orders", "/orders/new", "/clients", "/clients/x", "/clients/people", "/clients/today", "/clients/base", "/clients/outreach", "/clients/chats", "/clients/leads", "/clients/leads/x", "/clients/broadcasts", "/clients/analytics", "/sales", "/prices", "/finance", "/warehouse", "/warehouse/stock", "/office", "/region/astana", "/analytics", "/plans", "/forecast", "/admin", "/payroll", "/greenhouse", "/retail"];
check("квалификация открыта", canOpen("qualifier", "/clients/qualify"), true);
check("всё остальное закрыто", closed.filter((path) => canOpen("qualifier", path)), []);
const menu = navLinksFor("qualifier");
check("в меню один пункт без вкладок", menu.map((l) => [l.href, l.label, l.subs.length]), [["/clients/qualify", "Квалификация", 0]]);
const has = (links: ReturnType<typeof navLinksFor>) => links.some((l) => l.href === "/clients/qualify" || l.subs.some((t) => t.href === "/clients/qualify"));
check("менеджеру вкладка есть; снятому с квалификации — нет; владельцу — есть", [has(navLinksFor("manager")), has(navLinksFor("manager", undefined, undefined, undefined, undefined, false, false, true)), has(navLinksFor("manager", undefined, undefined, undefined, "astana", true, false, true)), has(navLinksFor("admin"))], [true, false, false, true]);

console.log("\n— Учёт по дням (14.12.2026) —");
const ledger = [
  row("P1", "no_answer", { createdAt: `${TODAY}T03:00:00.000Z` }),
  row("P1", "fit", { createdAt: `${TODAY}T03:10:00.000Z`, took: true }),
  row("P2", "not_ours", { createdAt: `${TODAY}T04:00:00.000Z` }),
  row("P2", "later", { createdAt: `${TODAY}T04:30:00.000Z`, managerEmail: EMIL }),
  row("P5", "fit", { createdAt: "2026-12-11T04:00:00.000Z" }),
  row("P6", "no_answer", { createdAt: "2026-12-01T04:00:00.000Z" }),
];
const todayRecords = qualifyDayRecords(ledger, TODAY);
check("записи дня: исправление заменяет первую запись, разные сотрудники по одному человеку — обе; свежие сверху", todayRecords.map((q) => [q.personKey, q.verdict, q.managerEmail]), [["P2", "later", EMIL], ["P2", "not_ours", ME], ["P1", "fit", ME]]);
const days = qualifyByDay(ledger, TODAY, 3);
check("учёт по дням: сегодня, вчера, позавчера — у каждого своё число, пустой день нулём", days.map((d) => [d.day, d.total, d.by[ME] ?? 0, d.by[EMIL] ?? 0]), [[TODAY, 3, 2, 1], ["2026-12-11", 1, 1, 0], ["2026-12-10", 0, 0, 0]]);
check("учёт дня сходится со сводкой за этот день", [qualifySummary(ledger, [ME, EMIL], TODAY, 1).map((r) => r.today), qualifySummary(ledger, [ME], "2026-12-11", 1)[0].fit], [[2, 1], 1]);
check("метка сотрудника для адреса: без почты, одна и та же у одной почты, разная у разных", [managerTag(ME).includes("@"), managerTag(ME) === managerTag(` ${ME.toUpperCase()} `), managerTag(ME) === managerTag(EMIL)], [false, true, false]);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nПровалено: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
