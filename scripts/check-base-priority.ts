/**
 * Проверка «база по приоритетам» (02.12.2026): семь групп, каждый человек ровно в одной; покупатель и тот, с кем ещё
 * не говорили, мёртвыми не бывают.
 *   npx tsx scripts/check-base-priority.ts
 */
import { BASE_PRIORITIES, priorityOf, refusalWhy, sameSeason, type PriorityFacts } from "../src/lib/basePriority";
import { classifyBase, type BaseInput } from "../src/lib/baseClass";

let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK  " : "FAIL"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
  if (!ok) failed++;
}
const today = "2026-12-02";
const base: PriorityFacts = { cls: "untouched", orders: 0, lastOrderDay: "", phoneOk: true, optOut: false, waiting: false, msgIn: 0, msgOut: 0, inDays: 0, outAfterIn: 0, firstMsgAt: "", lastInAt: "", lastOutAt: "", lastInText: "", pastOrders: 0, firstSeen: "", listOnly: false, silentLost: false, lostReason: "", aiDecision: "", aiTemp: "", aiLost: "", today };
const P = (x: Partial<PriorityFacts>) => priorityOf({ ...base, ...x });
const G = (x: Partial<PriorityFacts>) => P(x).group;

// Покупатели.
check("заказ 30 дней назад — покупает, 31 — вернуть", [G({ cls: "active", orders: 3, lastOrderDay: "2026-11-02" }), G({ cls: "cooling", orders: 3, lastOrderDay: "2026-11-01" })], ["buy", "back"]);
check("причина возврата: 31–60 и больше 60 дней", [P({ cls: "cooling", orders: 1, lastOrderDay: "2026-10-03" }).why, P({ cls: "sleeping", orders: 1, lastOrderDay: "2026-10-02" }).why], ["не заказывает 31–60 дней", "не заказывает больше 60 дней"]);
check("покупатель мёртвым не бывает: «СТОП», отказ в переписке, без телефона", [G({ cls: "active", orders: 2, lastOrderDay: "2026-11-30", optOut: true }), G({ cls: "sleeping", orders: 1, lastOrderDay: "2026-09-20", lastInText: "не надо" }), G({ cls: "active", orders: 1, lastOrderDay: "2026-11-30", phoneOk: false })], ["buy", "back", "buy"]);

// Мёртвые.
check("городской номер — мёртвый", P({ phoneOk: false }), { group: "dead", why: "нет номера WhatsApp" });
check("«СТОП» — мёртвый", P({ cls: "refused", optOut: true, msgOut: 1 }), { group: "dead", why: "просил не писать" });
check("отказался — мёртвый", P({ cls: "refused", msgIn: 2, lastInText: "Спасибо, не надо" }), { group: "dead", why: "отказался" });
check("причины отказа словами", [
  refusalWhy({ cls: "refused", lostReason: "", aiLost: "Не оптовик (розница)", lastInText: "ок" }),
  refusalWhy({ cls: "refused", lostReason: "", aiLost: "", lastInText: "Здравствуйте, для себя" }),
  refusalWhy({ cls: "refused", lostReason: "", aiLost: "", lastInText: "Мне нужен с корнями для выращивания" }),
  refusalWhy({ cls: "refused", lostReason: "", aiLost: "", lastInText: "Маған далаға отырғызуға керек" }),
  refusalWhy({ cls: "not_ours", lostReason: "Неверный контакт", aiLost: "", lastInText: "" }),
  refusalWhy({ cls: "not_ours", lostReason: "Закрылись", aiLost: "", lastInText: "" }),
  refusalWhy({ cls: "not_ours", lostReason: "", aiLost: "", lastInText: "" }),
  refusalWhy({ cls: "refused", lostReason: "Дорого", aiLost: "", lastInText: "" }),
], ["не оптовик (для себя)", "не оптовик (для себя)", "нужны саженцы, а не срезка", "нужны саженцы, а не срезка", "не тот номер", "закрылся", "не наш клиент", "отказался"]);
check("три недозвона — «не выходит на связь»", P({ cls: "silent", silentLost: true }), { group: "dead", why: "не выходит на связь" });
const silent = { cls: "silent" as const, msgOut: 4, firstMsgAt: "2026-11-01T05:00:00Z", lastOutAt: "2026-11-15T05:00:00Z" };
check("4 наших сообщения за 14 дней без ответа — мёртвый", P(silent), { group: "dead", why: "не ответил ни разу" });
check("3 сообщения — ещё будим; 4 за один день — тоже", [G({ ...silent, msgOut: 3 }), G({ ...silent, lastOutAt: "2026-11-01T06:00:00Z" }), G({ ...silent, lastOutAt: "2026-11-14T05:00:00Z" })], ["wake", "wake", "wake"]);
const ghost = { cls: "warm" as const, msgIn: 1, inDays: 1, msgOut: 5, outAfterIn: 4, lastInAt: "2026-11-02T05:00:00Z", firstMsgAt: "2026-11-02T05:00:00Z", lastOutAt: "2026-11-20T05:00:00Z", lastInText: "Можете отправить прайс и фото хризантем" };
check("написал один раз, 4 наших сообщения, 30 дней тишины — мёртвый", P(ghost), { group: "dead", why: "написал один раз и пропал" });
check("29 дней — ещё дожимаем; 3 наших сообщения — тоже; писал в два разных дня — тоже", [G({ ...ghost, lastInAt: "2026-11-03T05:00:00Z" }), G({ ...ghost, outAfterIn: 3 }), G({ ...ghost, inDays: 2 })], ["press", "press", "press"]);
check("бывший покупатель прошлой CRM «пропавшим» не считается — его возвращаем", P({ ...ghost, pastOrders: 2 }), { group: "back", why: "покупал в прошлой CRM" });
check("с кем не говорили — не мёртвый, каким бы старым ни был", G({ firstSeen: "2025-03-10" }), "archive");

// Живые.
check("покупал в прошлой CRM, не тронут — вернуть", P({ pastOrders: 1, firstSeen: "2026-01-27" }), { group: "back", why: "покупал в прошлой CRM" });
check("писал 14 дней назад — горячий, 15 — дожать", [P({ cls: "talking", msgIn: 3, inDays: 2, lastInAt: "2026-11-18T05:00:00Z" }), P({ cls: "warm", msgIn: 3, inDays: 2, lastInAt: "2026-11-17T05:00:00Z" })], [{ group: "hot", why: "переписка идёт" }, { group: "press", why: "отвечал и затих" }]);
check("ждёт ответа 45 дней — горячий, 46 — дожать", [P({ cls: "warm", msgIn: 2, inDays: 2, waiting: true, lastInAt: "2026-10-18T05:00:00Z" }), G({ cls: "warm", msgIn: 2, inDays: 2, waiting: true, lastInAt: "2026-10-17T05:00:00Z" })], [{ group: "hot", why: "ждёт ответа" }, "press"]);
check("ИИ: «продавать» или «горячий» — горячий и через два месяца", [P({ cls: "warm", msgIn: 4, inDays: 2, lastInAt: "2026-10-01T05:00:00Z", aiDecision: "sell" }).why, G({ cls: "warm", msgIn: 4, inDays: 2, lastInAt: "2026-10-01T05:00:00Z", aiTemp: "hot" })], ["ИИ: готов купить", "hot"]);
check("писали раз, ответа нет — разбудить", P({ cls: "silent", msgOut: 1, firstMsgAt: "2026-11-30T05:00:00Z", lastOutAt: "2026-11-30T05:00:00Z" }), { group: "wake", why: "писали, ответа пока нет" });
check("обращался 184 дня назад — свежий, 185 — уже нет", [P({ firstSeen: "2026-06-01" }), G({ firstSeen: "2026-05-31" })], [{ group: "wake", why: "свежее обращение" }, "archive"]);
check("сезон: декабрь и январь год назад — разбудить; февраль и ноябрь — архив", [P({ firstSeen: "2025-12-15" }), G({ firstSeen: "2026-01-20" }), G({ firstSeen: "2026-02-10" }), G({ firstSeen: "2025-11-20" })], [{ group: "wake", why: "обращался год назад" }, "wake", "archive", "archive"]);
check("сезон в феврале: февральские и мартовские", [sameSeason("2026-02-10", "2027-02-01"), sameSeason("2026-03-05", "2027-02-01"), sameSeason("2026-04-05", "2027-02-01"), sameSeason("", "2027-02-01")], [true, true, false, false]);
check("купленный список без даты обращения — архив", P({ listOnly: true, firstSeen: "2026-10-20" }), { group: "archive", why: "загружен списком, сам не обращался" });
check("дата неизвестна — архив", P({}), { group: "archive", why: "дата обращения неизвестна" });

// Сборка: classifyBase кладёт группу в каждую запись.
const input: BaseInput = {
  cards: [{ clientId: "C1", name: "Цветы 24", city: "Алматы", phone: "+7 701 111 22 33", messenger: "", managerEmail: "ilyas@x.kz", retail: "", active: true }],
  leads: [
    { leadId: "L1", name: "Старая заявка", city: "Алматы", phone: "+7 702 000 00 01", managerEmail: "", stage: "new", lostReason: "", clientId: "", origin: "", campaign: "Обзвон", firstSeenAt: "2026-03-02", pastOrders: 0, createdAt: "2026-10-20T05:00:00Z" },
    { leadId: "L2", name: "Покупал раньше", city: "Алматы", phone: "+7 702 000 00 02", managerEmail: "", stage: "new", lostReason: "", clientId: "", origin: "", campaign: "Обзвон", firstSeenAt: "2026-01-27", pastOrders: 3, createdAt: "2026-10-20T05:00:00Z" },
    { leadId: "L3", name: "Список", city: "", phone: "+7 702 000 00 03", managerEmail: "", stage: "new", lostReason: "", clientId: "", origin: "", campaign: "SkyGroup", firstSeenAt: "", pastOrders: 0, createdAt: "2026-10-25T05:00:00Z" },
    { leadId: "L4", name: "С рекламы", city: "", phone: "+7 702 000 00 04", managerEmail: "z@x.kz", stage: "new", lostReason: "", clientId: "", origin: "ads", campaign: "", createdAt: "2026-10-20T05:00:00Z" },
    { leadId: "L5", name: "Городской", city: "", phone: "8 (7272) 50-10-20", managerEmail: "", stage: "new", lostReason: "", clientId: "", origin: "", campaign: "Обзвон", firstSeenAt: "2026-06-10", createdAt: "2026-10-20T05:00:00Z" },
    { leadId: "L6", name: "Горячий", city: "", phone: "+7 702 000 00 06", managerEmail: "z@x.kz", stage: "contact", lostReason: "", clientId: "", origin: "ads", campaign: "", createdAt: "2026-10-01T05:00:00Z" },
  ],
  orders: [{ clientId: "C1", clientPhone: "", managerEmail: "ilyas@x.kz", day: "2026-11-25", amount: 50000 }],
  messages: [
    { phone: "77020000004", at: "2026-10-20T06:00:00Z", direction: "in", line: "leads", text: "Можете отправить прайс и фото хризантем" },
    ...["2026-10-20T06:05:00Z", "2026-10-22T06:00:00Z", "2026-10-27T06:00:00Z", "2026-11-05T06:00:00Z"].map((at) => ({ phone: "77020000004", at, direction: "out" as const, line: "leads" })),
    { phone: "77020000006", at: "2026-10-01T06:00:00Z", direction: "in", line: "leads", text: "Хризантема 500 штук" },
    { phone: "77020000006", at: "2026-10-01T06:10:00Z", direction: "out", line: "leads" },
  ],
  touches: [],
  ai: new Map([["L6", { decision: "sell", temperature: "hot", lostReason: "" }]]),
  staff: new Set(),
  optedOut: new Set(),
  sellers: new Set(["ilyas@x.kz", "z@x.kz"]),
  lineOwner: new Map([["leads", "z@x.kz"]]),
  today,
};
const res = classifyBase(input);
const by = (name: string) => res.entries.find((e) => e.name === name);
check("сборка: покупатель, старая заявка, бывший покупатель, список, пропавший, городской, горячий", ["Цветы 24", "Старая заявка", "Покупал раньше", "Список", "С рекламы", "Городской", "Горячий"].map((n) => by(n)?.priority), ["buy", "archive", "back", "archive", "dead", "dead", "hot"]);
check("сборка: переписка в числах у «пропавшего»", [by("С рекламы")?.msgIn, by("С рекламы")?.msgOut, by("С рекламы")?.inDays, by("С рекламы")?.outAfterIn, by("С рекламы")?.priorityWhy], [1, 4, 1, 4, "написал один раз и пропал"]);
check("сборка: у бывшего покупателя — заказы прошлой CRM и день первого обращения", [by("Покупал раньше")?.pastOrders, by("Покупал раньше")?.firstSeen, by("С рекламы")?.firstSeen], [3, "2026-01-27", "2026-10-20"]);
check("каждый — ровно в одной из семи групп", res.entries.every((e) => BASE_PRIORITIES.includes(e.priority) && !!e.priorityWhy), true);

console.log(failed ? `\nНЕ ПРОШЛО: ${failed}` : "\nВсе проверки приоритетов прошли.");
process.exit(failed ? 1 : 0);
