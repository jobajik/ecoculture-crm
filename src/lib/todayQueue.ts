// «Клиенты → Сегодня»: одна очередь дел на день (02.12.2026).
//
// Владелец: «Я бы вкладку клиенты всю переосмыслил». Раздел рос слоями: на вопрос «кому писать сегодня» отвечали
// три вкладки сразу — «База» (ответить, вернуть, дожать), «Решения ИИ» и «Постоянники», а сама переписка лежала
// в четвёртой. Здесь это одна очередь, и у каждого человека переписка открывается рядом.
//
// Правила очереди — чистые, без таблицы: на вход уже посчитанная база (`baseClass.ts`) и привычки постоянников
// (`clientHabits.ts`). Новых правил «кто есть кто» здесь НЕТ: группы «ответить», «вернуть» и «дожать» берутся
// из `workLists`, чтобы число на этой странице сходилось с «Базой» (одно и то же число на двух страницах обязано
// совпадать).

import { workLists, type BaseEntry } from "./baseClass";

export type TodayGroup = "reply" | "regular" | "back" | "push";
export const TODAY_GROUPS: TodayGroup[] = ["reply", "regular", "back", "push"];
export const TODAY_GROUP_LABELS: Record<TodayGroup, string> = {
  reply: "Ответить",
  regular: "Постоянники",
  back: "Вернуть",
  push: "Дожать",
};
export const TODAY_GROUP_HINTS: Record<TodayGroup, string> = {
  reply: "Написал последним и ждёт ответа",
  regular: "Заказывает регулярно, по его привычке уже пора",
  back: "Покупал и перестал",
  push: "Разговор шёл, последнее слово за нами",
};

/** Сколько человек группы показываем в очереди дня. Остальные никуда не деваются — они в «Базе». */
export const TODAY_LIMITS: Record<TodayGroup, number> = { reply: 60, regular: 20, back: 15, push: 20 };
/** Ждёт дольше стольких часов — красным: это уже не «в работе», а «забыли». */
export const LATE_HOURS = 3;
/** Постоянник опаздывает дольше стольких дней — это уже не «пора», а «остывает»: им занимается группа «Вернуть». */
export const REGULAR_MAX_OVERDUE_DAYS = 14;
/** Заказал за последние столько дней — про обычный заказ не напоминаем. */
export const REGULAR_QUIET_DAYS = 3;

/** Привычка постоянника — ровно то, что нужно очереди (из `ClientHabit`). */
export interface TodayHabit {
  clientId: string;
  regular: boolean;
  medianGapDays: number;
  /** День последней заявки и день, когда ждём следующую («ГГГГ-ММ-ДД»). */
  lastAt: string;
  nextExpectedAt: string;
  /** Что обычно берёт, словами: «Altaj Третья 300 шт.». */
  usual: string;
}

export interface TodayItem {
  key: string;
  group: TodayGroup;
  /** Сколько ждёт или сколько молчит — короткая метка справа. */
  wait: string;
  late: boolean;
  /** Почему человек в очереди, одной строкой. */
  why: string;
}

export interface TodayQueue {
  items: TodayItem[];
  /** Сколько в группе всего и сколько показано. */
  totals: Record<TodayGroup, number>;
  shown: Record<TodayGroup, number>;
  /** Написали давно и так и не получили ответа — отдельным числом, как в «Базе». */
  stale: number;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const dm = (day: string) => (day.length >= 10 ? `${day.slice(8, 10)}.${day.slice(5, 7)}` : "");
const days = (n: number) => `${n} дн.`;

/** «ждёт 40 мин», «ждёт 3 ч», «ждёт 2 дн.» — от последнего сообщения человека до сейчас. */
export function waitLabel(lastInAt: string, nowIso: string): { text: string; late: boolean } {
  const ms = Date.parse(nowIso) - Date.parse(lastInAt);
  if (!Number.isFinite(ms) || ms < 0) return { text: "ждёт", late: false };
  const minutes = Math.floor(ms / 60000);
  if (minutes < 60) return { text: `ждёт ${Math.max(1, minutes)} мин`, late: false };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { text: `ждёт ${hours} ч`, late: hours >= LATE_HOURS };
  return { text: `ждёт ${days(Math.floor(hours / 24))}`, late: true };
}

/** Пора ли напомнить постояннику про обычный заказ. */
export function regularDue(entry: BaseEntry, habit: TodayHabit | undefined, today: string): boolean {
  if (!habit || !habit.regular || !habit.nextExpectedAt) return false;
  if (entry.optOut || entry.off || entry.waiting) return false;
  if (entry.cls === "refused" || entry.cls === "not_ours") return false;
  const lastOrder = entry.lastOrderDay && entry.lastOrderDay > habit.lastAt ? entry.lastOrderDay : habit.lastAt;
  if (dayDiff(lastOrder, today) < REGULAR_QUIET_DAYS) return false;
  const overdue = dayDiff(habit.nextExpectedAt, today);
  return overdue >= 0 && overdue <= REGULAR_MAX_OVERDUE_DAYS;
}

const money = (v: number) => `${Math.round(v).toLocaleString("ru-RU")} ₸`;

/**
 * Очередь на день. Человек стоит ровно в ОДНОЙ группе, по порядку срочности: ответить → постоянник → вернуть → дожать.
 * `done` — кого сегодня уже отработали: их в очереди нет.
 */
export function buildTodayQueue(input: {
  entries: BaseEntry[];
  today: string;
  nowIso: string;
  habits?: Map<string, TodayHabit>;
  done?: Set<string>;
}): TodayQueue {
  const { entries, today, nowIso } = input;
  const done = input.done ?? new Set<string>();
  const habits = input.habits ?? new Map<string, TodayHabit>();
  const lists = workLists(entries, today);
  const taken = new Set<string>();
  const totals: Record<TodayGroup, number> = { reply: 0, regular: 0, back: 0, push: 0 };
  const shown: Record<TodayGroup, number> = { reply: 0, regular: 0, back: 0, push: 0 };
  const items: TodayItem[] = [];
  const habitOf = (e: BaseEntry) => e.clientIds.map((id) => habits.get(id)).find((h) => !!h);

  const add = (group: TodayGroup, list: BaseEntry[], describe: (e: BaseEntry) => Omit<TodayItem, "key" | "group">) => {
    const free = list.filter((e) => !taken.has(e.key) && !done.has(e.key));
    totals[group] = free.length;
    for (const e of free) taken.add(e.key);
    for (const e of free.slice(0, TODAY_LIMITS[group])) {
      items.push({ key: e.key, group, ...describe(e) });
      shown[group] += 1;
    }
  };

  add("reply", lists.reply, (e) => {
    const w = waitLabel(e.lastInAt, nowIso);
    return { wait: w.text, late: w.late, why: e.lastInText ? `Написал: ${e.lastInText}` : "Написал последним и ждёт ответа" };
  });

  const regulars = entries
    .filter((e) => regularDue(e, habitOf(e), today))
    .sort((a, b) => (habitOf(a)!.nextExpectedAt || "").localeCompare(habitOf(b)!.nextExpectedAt || "") || b.revenue - a.revenue);
  add("regular", regulars, (e) => {
    const h = habitOf(e)!;
    const overdue = dayDiff(h.nextExpectedAt, today);
    return {
      wait: overdue === 0 ? "пора сегодня" : `пора ${days(overdue)}`,
      late: false,
      why: `Берёт раз в ${days(h.medianGapDays)}, последний заказ ${dm(h.lastAt)}${h.usual ? `. Обычно: ${h.usual}` : ""}`,
    };
  });

  add("back", lists.back, (e) => ({
    wait: e.lastOrderDay ? `${days(Math.max(0, dayDiff(e.lastOrderDay, today)))} без заказа` : "",
    late: false,
    why: `Заявок ${e.orders} на ${money(e.revenue)}, последняя ${dm(e.lastOrderDay)}`,
  }));

  add("push", lists.push, (e) => ({
    wait: e.lastInAt ? `молчит ${days(Math.max(0, dayDiff(e.lastInAt.slice(0, 10), today)))}` : "",
    late: false,
    why: e.lastInText ? `Последнее от него: ${e.lastInText}` : "Отвечал и затих, последнее слово за нами",
  }));

  return { items, totals, shown, stale: lists.stale };
}

// --- «Сделано сегодня» ----------------------------------------------------------------------------------------

/** Ключ настройки: у каждого сотрудника своя отметка, чужую очередь она не трогает. */
export const todayDoneSetting = (email: string) => `TodayDone:${email.trim().toLowerCase()}`;
export const TODAY_DONE_LIMIT = 400;

/** Кого сегодня отработали. Отметка живёт один день: вчерашняя читается как пустая. */
export function parseTodayDone(raw: string | null | undefined, today: string): string[] {
  try {
    const v = JSON.parse(raw || "{}") as { day?: unknown; keys?: unknown };
    if (v.day !== today || !Array.isArray(v.keys)) return [];
    return v.keys.filter((k): k is string => typeof k === "string" && !!k).slice(-TODAY_DONE_LIMIT);
  } catch {
    return [];
  }
}

export function addTodayDone(raw: string | null | undefined, today: string, key: string): string {
  const keys = parseTodayDone(raw, today).filter((k) => k !== key);
  keys.push(key);
  return JSON.stringify({ day: today, keys: keys.slice(-TODAY_DONE_LIMIT) });
}
