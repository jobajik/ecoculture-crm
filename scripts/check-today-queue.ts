// Проверка очереди «Клиенты → Сегодня» (`src/lib/todayQueue.ts`). Запуск: npx tsx scripts/check-today-queue.ts
import type { BaseEntry } from "../src/lib/baseClass";
import { workLists } from "../src/lib/baseClass";
import { addTodayDone, buildTodayQueue, parseTodayDone, regularDue, todayDoneSetting, waitLabel, TODAY_LIMITS, type TodayHabit } from "../src/lib/todayQueue";

let failed = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed += 1;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `\n    получили: ${JSON.stringify(got)}\n    ждали:    ${JSON.stringify(want)}`}`);
}

const TODAY = "2026-12-02";
const NOW = "2026-12-02T09:00:00.000Z";
const entry = (over: Partial<BaseEntry>): BaseEntry =>
  ({
    key: "k",
    kind: "client",
    cls: "active",
    name: "Клиент",
    city: "Алматы",
    phone: "+77010000000",
    owner: "ilyas@demo.kz",
    ownerState: "ok",
    ownerFrom: "card",
    clientIds: [],
    leadIds: [],
    orders: 0,
    revenue: 0,
    lastOrderDay: "",
    soldBy: "",
    chatWith: "",
    lines: [],
    waiting: false,
    optOut: false,
    off: false,
    duplicates: 0,
    callBase: false,
    fromAds: false,
    lastInAt: "",
    lastInText: "",
    lastInLine: "",
    lastAt: "",
    lastLine: "",
    pool: false,
    moveTo: "",
    moveWhy: "",
    msgIn: 0,
    msgOut: 0,
    inDays: 0,
    outAfterIn: 0,
    ...over,
  }) as BaseEntry;
const habit = (over: Partial<TodayHabit> = {}): TodayHabit => ({ clientId: "C1", regular: true, medianGapDays: 7, lastAt: "2026-11-24", nextExpectedAt: "2026-12-01", usual: "Хризантема Altaj, Третья, 300 шт.", ...over });

console.log("\n— Сколько ждёт —");
check("40 минут — не поздно", waitLabel("2026-12-02T08:20:00.000Z", NOW), { text: "ждёт 40 мин", late: false });
check("2 часа — ещё не красным", waitLabel("2026-12-02T07:00:00.000Z", NOW), { text: "ждёт 2 ч", late: false });
check("3 часа — красным", waitLabel("2026-12-02T06:00:00.000Z", NOW), { text: "ждёт 3 ч", late: true });
check("двое суток — днями и красным", waitLabel("2026-11-30T08:00:00.000Z", NOW), { text: "ждёт 2 дн.", late: true });
check("кривое время не роняет", waitLabel("", NOW), { text: "ждёт", late: false });

console.log("\n— Постоянник: пора или нет —");
const reg = entry({ key: "r", clientIds: ["C1"], orders: 6, revenue: 500000, lastOrderDay: "2026-11-24" });
check("ждали вчера — пора", regularDue(reg, habit(), TODAY), true);
check("ждём завтра — рано", regularDue(reg, habit({ nextExpectedAt: "2026-12-03" }), TODAY), false);
check("опаздывает на 15 дней — это уже «Вернуть»", regularDue(reg, habit({ nextExpectedAt: "2026-11-17" }), TODAY), false);
check("заказал вчера (заявка новее привычки) — не трогаем", regularDue(entry({ ...reg, lastOrderDay: "2026-12-01" }), habit(), TODAY), false);
check("не постоянник — нет", regularDue(reg, habit({ regular: false }), TODAY), false);
check("просил не писать — нет", regularDue(entry({ ...reg, optOut: true }), habit(), TODAY), false);
check("сам написал и ждёт — он в «Ответить», не здесь", regularDue(entry({ ...reg, waiting: true }), habit(), TODAY), false);
check("привычки нет — нет", regularDue(reg, undefined, TODAY), false);

console.log("\n— Очередь —");
const people: BaseEntry[] = [
  entry({ key: "a", name: "Ждёт давно", cls: "talking", waiting: true, lastInAt: "2026-12-01T03:00:00.000Z", lastInText: "Есть Алтай 3 кат?" }),
  entry({ key: "b", name: "Ждёт недавно", cls: "active", waiting: true, lastInAt: "2026-12-02T08:30:00.000Z", clientIds: ["C9"], orders: 3, revenue: 90000, lastOrderDay: "2026-11-28" }),
  reg,
  entry({ key: "c", name: "Остывает", cls: "cooling", clientIds: ["C2"], orders: 4, revenue: 800000, lastOrderDay: "2026-10-20" }),
  entry({ key: "d", name: "Спит, он же постоянник", cls: "sleeping", clientIds: ["C3"], orders: 5, revenue: 300000, lastOrderDay: "2026-11-25" }),
  entry({ key: "e", name: "Разговор", cls: "talking", lastInAt: "2026-11-28T05:00:00.000Z", lastInText: "Подумаю" }),
  entry({ key: "f", name: "Отказался", cls: "refused", waiting: true, lastInAt: "2026-12-02T08:00:00.000Z" }),
  entry({ key: "g", name: "Давно писал", cls: "warm", waiting: true, lastInAt: "2026-10-01T05:00:00.000Z" }),
  entry({ key: "h", name: "Покупает, не пора", cls: "active", clientIds: ["C4"], orders: 2, revenue: 50000, lastOrderDay: "2026-11-30" }),
];
const habits = new Map<string, TodayHabit>([
  ["C1", habit()],
  ["C3", habit({ clientId: "C3", lastAt: "2026-11-25", nextExpectedAt: "2026-12-02" })],
]);
const q = buildTodayQueue({ entries: people, today: TODAY, nowIso: NOW, habits });
check("порядок: ответить (кто ждёт дольше — первым) → постоянники → вернуть → дожать", q.items.map((i) => `${i.group}:${i.key}`), ["reply:a", "reply:b", "regular:r", "regular:d", "back:c", "push:e"]);
check("каждый стоит в очереди один раз", new Set(q.items.map((i) => i.key)).size, q.items.length);
check("отказавшегося и не готового к заказу в очереди нет", q.items.some((i) => i.key === "f" || i.key === "h"), false);
check("написал давно — не в очереди, а отдельным числом", [q.items.some((i) => i.key === "g"), q.stale], [false, 1]);
check("числа групп", q.totals, { reply: 2, regular: 2, back: 1, push: 1 });
const lists = workLists(people, TODAY);
check("«Ответить» сходится с «Базой»", q.totals.reply, lists.reply.length);
check("«Вернуть» + ушедшие в постоянники = «Вернуть» в «Базе»", q.totals.back + 1, lists.back.length);
check("почему: что написал", q.items[0].why, "Написал: Есть Алтай 3 кат?");
check("почему: постоянник", q.items[2].why, "Берёт раз в 7 дн., последний заказ 24.11. Обычно: Хризантема Altaj, Третья, 300 шт.");
check("постоянник: сколько опаздывает", [q.items[2].wait, q.items[3].wait], ["пора 1 дн.", "пора сегодня"]);
check("вернуть: сколько без заказа", q.items[4].wait, "43 дн. без заказа");
check("дожать: сколько молчит", q.items[5].wait, "молчит 4 дн.");

console.log("\n— Сделано сегодня —");
const done = buildTodayQueue({ entries: people, today: TODAY, nowIso: NOW, habits, done: new Set(["a", "r"]) });
check("отмеченных в очереди нет", done.items.map((i) => i.key), ["b", "d", "c", "e"]);
check("и в числах тоже", done.totals, { reply: 1, regular: 1, back: 1, push: 1 });
let raw = addTodayDone("", TODAY, "a");
raw = addTodayDone(raw, TODAY, "r");
raw = addTodayDone(raw, TODAY, "a");
check("отметка без повторов", parseTodayDone(raw, TODAY), ["r", "a"]);
check("вчерашняя отметка сегодня не действует", parseTodayDone(raw, "2026-12-03"), []);
check("новый день начинает список заново", parseTodayDone(addTodayDone(raw, "2026-12-03", "x"), "2026-12-03"), ["x"]);
check("мусор в настройке читается как пусто", parseTodayDone("{не json", TODAY), []);
check("ключ настройки свой у каждого", todayDoneSetting(" Ilyas@Demo.kz "), "TodayDone:ilyas@demo.kz");

console.log("\n— Длинная очередь —");
const many = Array.from({ length: 100 }, (_, n) => entry({ key: `w${n}`, cls: "talking", waiting: true, lastInAt: `2026-12-01T${String(n % 24).padStart(2, "0")}:00:00.000Z` }));
const big = buildTodayQueue({ entries: many, today: TODAY, nowIso: NOW });
check("показываем не больше предела, а число честное", [big.shown.reply, big.totals.reply], [TODAY_LIMITS.reply, 100]);

console.log(failed ? `\nНе прошло проверок: ${failed}` : "\nВсе проверки прошли");
process.exit(failed ? 1 : 0);
