/*
 * Проверка вечернего отчёта по чату Земфиры (`src/lib/zemfiraDay.ts`): сутки 20:00–20:00, кто впервые, кто ждёт
 * ответа, готовый текст рекламы, молчание номера, разбор ответа ИИ и текст с ИИ и без него.
 * Запуск: npx tsx scripts/check-zemfira-day.ts
 */
import "../src/lib/timezone";
import { buildZemfiraDay, parseNotes, peopleWords, zemfiraParts, zemfiraWindow } from "../src/lib/zemfiraDay";
import type { Lead, WaMessage } from "../src/lib/types";

let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK  " : "FAIL"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
  if (!ok) failed++;
}

const at = (day: number, time: string) => new Date(`2026-12-${String(day).padStart(2, "0")}T${time}:00+05:00`).toISOString();
let id = 0;
const msg = (phone: string, day: number, time: string, direction: "in" | "out", text: string, extra: Partial<WaMessage> = {}): WaMessage => ({
  messageId: `m${++id}`, at: at(day, time), chatId: "", phone, direction, type: "text", text, mediaUrl: "", senderName: "", source: "webhook", line: "leads", ...extra,
});
const lead = (o: Partial<Lead>): Lead => ({ leadId: "L", createdAt: "", createdByEmail: "", name: "", city: "", phone: "", managerEmail: "", stage: "new", stageChangedAt: "", clientId: "", origin: "ads", handedOverAt: "", handedOverBy: "", ...o }) as Lead;

const w = zemfiraWindow(new Date(at(22, "20:03")), true);
check("расписание в 20:03 — сутки до 20:00", [w.from, w.to, w.partial], [at(21, "20:00"), at(22, "20:00"), false]);
check("расписание опоздало до 20:55 — те же сутки", zemfiraWindow(new Date(at(22, "20:55")), true).to, at(22, "20:00"));
check("кнопка днём — с прошлых 20:00 до сейчас", zemfiraWindow(new Date(at(22, "14:00")), false), { from: at(21, "20:00"), to: at(22, "14:00"), partial: true });
check("кнопка сразу после 20:00 — закончившиеся сутки", zemfiraWindow(new Date(at(22, "20:20")), false).to, at(22, "20:00"));

const AD = "Какой минимальный закуп для опта в Узбекистан?";
const messages: WaMessage[] = [
  // Старый собеседник, вчера и сегодня; ответили через 10 минут.
  msg("77010000001", 21, "12:00", "in", "Здравствуйте, вы работаете?"),
  msg("77010000001", 22, "10:00", "in", "Какая цена на хризантему?", { senderName: "Айгуль" }),
  msg("77010000001", 22, "10:10", "out", "От 450 ₸"),
  msg("77010000001", 22, "10:12", "in", "Спасибо"),
  // Двое с одинаковым текстом рекламы: одному ответил помощник, другой ждёт.
  msg("998900000002", 22, "11:00", "in", "{{SWE001}}"),
  msg("998900000002", 22, "11:00", "in", AD),
  msg("998900000002", 22, "11:20", "out", "От 50 штук", { messageId: "auto1" }),
  msg("998900000003", 22, "18:00", "in", AD),
  msg("998900000003", 22, "18:01", "in", "Город Самарканд"),
  // Писали мы, человек молчит; сотрудник; чужая линия; после 20:00 — в завтрашний отчёт.
  msg("77010000004", 22, "12:00", "out", "Ваш запрос актуален?"),
  msg("77010000009", 22, "12:00", "in", "Свои"),
  msg("77010000005", 22, "12:00", "in", "На основной номер", { line: "" }),
  msg("77010000006", 22, "20:01", "in", "Поздно"),
  // Отказ — не ждёт ответа.
  msg("77010000007", 22, "13:00", "in", "Уже неактуально, не нужно"),
];
// Повтор вебхука не удваивает счёт.
messages.push({ ...messages[1] });
const base = {
  messages,
  leads: [
    lead({ leadId: "L2", phone: "998900000002", name: "Клиент WhatsApp 0002", createdAt: at(22, "11:00"), handedOverAt: at(22, "15:00"), managerEmail: "i@x" }),
    lead({ leadId: "L7", phone: "77010000007", createdAt: at(10, "11:00"), stage: "lost", stageChangedAt: at(22, "13:05"), clientId: "C7" }),
  ],
  clients: [{ phoneKeys: ["7010000001"], name: "Роза-маркет" }],
  orders: [
    { clientId: "C7", createdAt: at(22, "14:00"), totalAmount: 50000 },
    { clientId: "C1", createdAt: at(22, "14:00"), totalAmount: 70000 },
  ],
  autoIds: new Set(["auto1"]),
  staff: new Set(["7010000009"]),
  names: { "i@x": "Ильгар" },
  window: w,
};
const d = buildZemfiraDay(base);
check("людей", d.people, 4);
check("впервые — двое из рекламы (старый лид и клиент — нет)", d.newPeople, 2);
check("с карточкой клиента", d.clients, 1);
check("сообщений: от них и наших, повтор не считается", [d.inCount, d.outCount, d.byAssistant], [7, 3, 1]);
check("писали мы — не ответили", d.silent, 1);
check("обычно отвечали: 10 и 20 минут", d.replyMinutes, 15);
check("ждёт один: «спасибо» и отказ — не ждут", d.waiting.map((c) => c.phone), ["998900000003"]);
const waits = (t: string) => buildZemfiraDay({ ...base, messages: [msg("77010000001", 22, "10:00", "in", t)] }).waiting.length;
check("«Хорошо», «Yo Rahmat», «👍» — не ждут; вопрос и «Да» — ждут", ["Хорошо", "Yo Rahmat", "👍", "Башкирия", "Да", "Хорошо, а цена?"].map(waits), [0, 0, 0, 1, 1, 1]);
check("текст рекламы — двое", d.adTexts, [{ text: AD, people: 2 }]);
check("за прошлые сутки", d.prevPeople, 1);
check("лиды: новых, передано, отказов", [d.leadsCreated, d.handed, d.lost], [1, [{ name: "Ильгар", count: 1 }], 1]);
check("заявки — только от её клиентов", d.orders, { count: 1, sum: 50000 });
check("паузы дольше суток нет", d.gap, null);

const g = buildZemfiraDay({ ...base, messages: [msg("77010000001", 15, "14:00", "in", "Привет"), msg("77010000001", 22, "15:22", "in", "Ещё раз")] });
check("номер молчал неделю — видно с какого по какое", g.gap, { from: at(15, "14:00"), to: at(22, "15:22") });
check("номер молчит до сих пор", buildZemfiraDay({ ...base, messages: [msg("77010000001", 15, "14:00", "in", "Привет")] }).gap, { from: at(15, "14:00"), to: null });

const notes = parseNotes(
  { chats: [
    { n: 1, city: "", buyer: "wholesale", topics: ["price", "price", "чужое"], wants: "магазин, спросил цену.", result: "назвали цену" },
    { n: 1, city: "дубль", buyer: "personal", topics: [], wants: "", result: "" },
    { n: 99, city: "", buyer: "personal", topics: [], wants: "нет такого чата", result: "" },
    { n: 2, city: "Ташкент", buyer: "что-то", topics: ["minimum"], wants: "оптовик", result: "" },
  ] },
  d.chats
);
check("ответ ИИ: лишнее отброшено", notes.map((n) => [n.buyer, n.topics, n.wants]), [["wholesale", ["price"], "Магазин, спросил цену"], ["unclear", ["minimum"], "Оптовик"]]);
check("мусор вместо ответа", parseNotes("x", d.chats), []);

const text = zemfiraParts(d, notes, { site: "https://s" }).join("\n\n");
const has = (s: string) => text.includes(s);
check("числа в тексте", [has("*4 человека*"), has("впервые: *2*"), has("Ждут ответа: 1"), has("Ильгар 1"), has("на *50"), has("цены, прайс: 1")], [true, true, true, true, true, true]);
check("полных номеров в тексте нет", /\d{9,}/.test(text), false);
check("номер в имени карточки прячется", zemfiraParts(buildZemfiraDay({ ...base, clients: [{ phoneKeys: ["7010000001"], name: "Земфира (77010000001)" }] }), [], { site: "" }).join("\n").includes("*Земфира (…0001)*"), true);
check("без ИИ — слова клиента", zemfiraParts(d, [], { site: "https://s" }).join("\n").includes("«Город Самарканд»"), true);
check("отключён — первой строкой", zemfiraParts(d, [], { site: "https://s", lineOff: true })[0].includes("сейчас отключён"), true);
check("молчание названо", zemfiraParts(g, [], { site: "https://s" })[0].includes("Отчёт неполный"), true);
const many = buildZemfiraDay({ ...base, messages: Array.from({ length: 60 }, (_, i) => msg(`7702${String(1000000 + i)}`, 22, "12:00", "in", `Вопрос номер ${i} ${"длинный ".repeat(20)}`)) });
const parts = zemfiraParts(many, [], { site: "https://s" });
check("много людей — несколько сообщений, каждое влезает, никто не потерян", [parts.length > 2, parts.every((p) => p.length < 4000), (parts.join("").match(/Вопрос номер/g) ?? []).length >= 60], [true, true, true]);
check("людей словами", [1, 3, 5, 11, 13, 22].map(peopleWords), ["1 человек", "3 человека", "5 человек", "11 человек", "13 человек", "22 человека"]);

console.log(failed ? `\nПРОВАЛЕНО: ${failed}` : "\nВсё сходится");
process.exit(failed ? 1 : 0);
