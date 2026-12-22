import type { BaseEntry } from "./baseClass";
import { BASE_PRIORITY_LABELS, type BasePriority } from "./basePriority";
import { blockedWhy, entryFacts, outreachRef } from "./baseCaller";
import { CLIENT_TYPES } from "./constants";
import { CLIENT_STAGES, cleanStage, type TouchInput } from "./leads";
import { regionStoreForCity } from "./officeStore";
import type { Lead, LeadTouch } from "./types";

// ---------------------------------------------------------------------------
// Квалификация клиентской базы (11.12.2026). Владелец: «С завтрашнего дня нужно выдавать в интерфейсе менеджеров по 20
// клиентов, чтобы они звонили и делали квалификацию по клиенту: понять, что за клиент, чем занимается и нужен ли он
// нам. Нам надо „подчистить“ клиентов. Сделай отдельную вкладку… И, если клиент готов работать с менеджером, сделай
// так, чтобы они могли его перевести к себе».
//
// Каждый менеджер каждый день получает список из 20 человек («Клиенты → Квалификация»): звонит, отмечает кнопками, кто
// это и сколько берёт, и ставит вердикт — «наш клиент», «наш, но позже», «не наш» или «не дозвонился».
//
// Кого выдаём (`qualifyQueue`):
//   • сначала СВОИХ (менеджер — хозяин человека), потом свою долю НИЧЬИХ (хозяина нет или он с клиентами не работает).
//     Ничьи делятся между менеджерами поровну и без пересечений — по номеру телефона (`pickerOf`), поэтому двое одному
//     не позвонят. Ничьи из города, где сидит свой менеджер (Астана, Караганда), идут только ему;
//   • людей другого действующего менеджера не выдаём никому, кроме него;
//   • не выдаём тех, с кем всё и так ясно: покупает (заказ за 30 дней) или заказывает регулярно; отказался, просил не
//     писать, не оптовик, нет телефона (`blockedWhy`); уже квалифицирован.
// Порядок: вернуть → дожать → идёт разговор → разбудить → архив → молчат; внутри — кто больше покупал и кто свежее.
// Список дня не хранится: это те, с кем менеджер сегодня уже закончил, плюс первые из оставшихся — он не «прыгает»
// после каждого звонка и одинаков с любого устройства.
//
// Что пишется (`planQualify`): строка во вкладку `Qualifications`, касание в лид (звонок с итогом) и стадия лида;
// «не наш» закрывает лид отказом с причиной — человек уходит из рассылок и очередей сам (`baseClass.ts`); «наш клиент»
// с галочкой «записать на меня» ставит менеджера в карточку клиента и в лид. Забрать можно только ничьего: чужой в
// список не попадает. Три «не дозвонился» подряд закрывают человека как «не выходит на связь».
//
// Модуль чистый; проверка — `scripts/check-qualify.ts`.
// ---------------------------------------------------------------------------

export type QualifyVerdict = "fit" | "later" | "not_ours" | "no_answer";
export const QUALIFY_VERDICTS: QualifyVerdict[] = ["fit", "later", "not_ours", "no_answer"];
export const QUALIFY_VERDICT_LABELS: Record<QualifyVerdict, string> = {
  fit: "Наш клиент",
  later: "Наш, но позже",
  not_ours: "Не наш",
  no_answer: "Не дозвонился",
};

/**
 * Сколько человек в день и сколько добавляет кнопка «Добавить ещё 20 клиентов» (15.12.2026, владелец: «дай возможность
 * менеджерам добавлять ещё 20 клиентов, если они отработали всех своих»; до этого кнопка добавляла 10 и на телефоне была
 * не видна). Число в день можно поменять настройкой `QualifyDaily`; больше `QUALIFY_MAX` за день не выдаём.
 */
export const QUALIFY_DAILY = 20;
export const QUALIFY_MORE = 20;
export const QUALIFY_MAX = 160;
export const QUALIFY_DAILY_SETTING = "QualifyDaily";
/** После стольких «не дозвонился» человек закрыт как «не выходит на связь». */
export const QUALIFY_NO_ANSWER_MAX = 3;

export const QUALIFY_FLOWERS = ["Роза", "Хризантема", "Эустома"] as const;
export const QUALIFY_VOLUMES = ["до 100 шт. в неделю", "100–500 шт. в неделю", "500–2 000 шт. в неделю", "больше 2 000 шт. в неделю", "редко, к праздникам"] as const;

/** Почему «не наш»: что видит менеджер → причина отказа лида (`LEAD_LOST_REASONS`) и итог звонка (`CALL_OUTCOMES`). */
export const QUALIFY_NOT_OURS = [
  { key: "retail", label: "Не оптовик: розница, для себя", lostReason: "Не оптовик (розница)", outcome: "retail" },
  { key: "closed", label: "Закрылся, цветами не занимается", lostReason: "Закрылись", outcome: "not_interested" },
  { key: "wrong", label: "Неверный номер", lostReason: "Неверный контакт", outcome: "wrong_number" },
  { key: "supplier", label: "Свой поставщик, менять не будет", lostReason: "Есть поставщик", outcome: "other_supplier" },
  { key: "no_need", label: "Наш цветок не нужен", lostReason: "Не нужен наш цветок", outcome: "not_interested" },
  { key: "other", label: "Другое", lostReason: "Другое", outcome: "not_interested" },
] as const;
export const notOursLabel = (key: string) => QUALIFY_NOT_OURS.find((r) => r.key === key)?.label ?? "";

/** Строка вкладки `Qualifications`. */
export interface Qualification {
  qualId: string;
  createdAt: string;
  /** Ключ человека — последние 10 цифр телефона (`BaseEntry.key`). */
  personKey: string;
  clientId: string;
  leadId: string;
  name: string;
  city: string;
  managerEmail: string;
  verdict: string;
  clientType: string;
  flowers: string;
  volume: string;
  /** Ключ причины «не наш» (`QUALIFY_NOT_OURS`). */
  reason: string;
  note: string;
  took: boolean;
  prevOwner: string;
  nextTouchAt: string;
}

const low = (s: string | null | undefined) => (s || "").trim().toLowerCase();
const dayOf = (iso: string) => (iso || "").slice(0, 10);
const isFinal = (v: string) => v === "fit" || v === "later" || v === "not_ours";

export function addDays(day: string, n: number): string {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** Число людей в день из настройки; мусор — 20. */
export function dailyCount(setting: string | null | undefined): number {
  const n = Math.round(Number(String(setting ?? "").trim()));
  return Number.isFinite(n) && n >= 1 && n <= QUALIFY_MAX ? n : QUALIFY_DAILY;
}

export interface QualifyState {
  /** Окончательный вердикт (последний из «наш / позже / не наш»; либо третье «не дозвонился»). Пусто — ещё выдаём. */
  final: Qualification | null;
  last: Qualification;
  /** «Не дозвонился» подряд с последнего окончательного вердикта. */
  noAnswers: number;
}

/** Состояние каждого человека по строкам квалификации. */
export function qualifyStates(rows: Qualification[]): Map<string, QualifyState> {
  const out = new Map<string, QualifyState>();
  for (const q of [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (!q.personKey) continue;
    const prev = out.get(q.personKey);
    if (isFinal(q.verdict)) out.set(q.personKey, { final: q, last: q, noAnswers: 0 });
    else if (q.verdict === "no_answer") {
      const noAnswers = (prev?.noAnswers ?? 0) + 1;
      out.set(q.personKey, { final: prev?.final ?? (noAnswers >= QUALIFY_NO_ANSWER_MAX ? q : null), last: q, noAnswers });
    }
  }
  return out;
}

/** Кто из менеджеров получает людей: действующие, не простаивающие; `scope` — склад города, куда посажен («» — нет). */
export interface Picker {
  email: string;
  scope: string;
}

/** Ровное перемешивание номера (FNV-1a с доводкой): простая сумма цифр делила бы людей по остатку суммы — неровно. */
function hash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

/** Кому достаётся ничей человек: менеджеру его города, если такой посажен, иначе одному из остальных — по номеру. */
export function pickerOf(entry: Pick<BaseEntry, "key" | "city">, pickers: Picker[]): string {
  const store = regionStoreForCity(entry.city);
  const local = store ? pickers.filter((p) => p.scope === store) : [];
  const pool = (local.length ? local : pickers.filter((p) => !p.scope)).map((p) => low(p.email)).sort();
  return pool.length ? pool[hash(entry.key) % pool.length] : "";
}

/**
 * Закреплённый пул (14.12.2026, владелец про Айдану: «дай ей пул из 2000 клиентов по 80 в день. Забери из базы у
 * остальных… у Айданы должно быть ровно 2000»): список людей (ключи — номера), которых на квалификацию получает только
 * один сотрудник, и его число в день. Лежит настройкой `QualifyPool:<почта>` — JSON `{"daily":80,"keys":"ключ,ключ,…"}`
 * (ключи одной строкой: 2 000 номеров — это 22 тыс. знаков, в ячейку помещается до 50 тыс.).
 */
export const QUALIFY_POOL_PREFIX = "QualifyPool:";
export interface QualifyPool {
  email: string;
  daily: number;
  keys: string[];
}
export function parseQualifyPool(email: string, value: string | null | undefined): QualifyPool | null {
  try {
    const o = JSON.parse(value || "") as { daily?: unknown; keys?: unknown };
    const keys = String(o?.keys ?? "").split(",").map((k) => k.replace(/\D/g, "").slice(-10)).filter((k) => k.length === 10);
    if (!keys.length) return null;
    return { email: low(email), daily: dailyCount(String(o?.daily ?? "")), keys: Array.from(new Set(keys)) };
  } catch {
    return null;
  }
}
export function qualifyPoolValue(daily: number, keys: string[]): string {
  return JSON.stringify({ daily, keys: keys.join(",") });
}
/** Все пулы из настроек: человек → чей он. Один человек в двух пулах — остаётся у первого. */
export function poolsFromSettings(map: Record<string, string>): { pools: QualifyPool[]; ownerOf: Map<string, string> } {
  const pools: QualifyPool[] = [];
  const ownerOf = new Map<string, string>();
  for (const key of Object.keys(map).sort()) {
    if (!key.startsWith(QUALIFY_POOL_PREFIX)) continue;
    const pool = parseQualifyPool(key.slice(QUALIFY_POOL_PREFIX.length), map[key]);
    if (!pool) continue;
    pools.push(pool);
    for (const k of pool.keys) if (!ownerOf.has(k)) ownerOf.set(k, pool.email);
  }
  return { pools, ownerOf };
}

/**
 * Чей это человек для квалификации: свой, ничей в моей доле, ничей в чужой доле или другого менеджера. Человек из
 * закреплённого пула (`pools`: номер → почта) достаётся только хозяину пула — ни его менеджер, ни чья-то доля его не
 * получают.
 */
export function qualifyOwner(entry: BaseEntry, me: string, pickers: Picker[], pools?: Map<string, string>): "own" | "free" | "share" | "other" {
  const pooled = pools?.get(entry.key);
  if (pooled) return pooled === low(me) ? "free" : "share";
  const owner = low(entry.owner);
  if (owner && owner === low(me)) return "own";
  if (owner && entry.ownerState === "ok") return "other";
  return pickerOf(entry, pickers) === low(me) ? "free" : "share";
}

/** Почему человека не выдаём на квалификацию никому; пусто — выдаём. */
export function qualifySkip(entry: BaseEntry, regulars: Map<string, string>, leadById: Map<string, Lead>): string {
  if (!outreachRef(entry, leadById).ref) return "нет карточки и открытого лида";
  const blocked = blockedWhy(entry);
  if (blocked) return blocked;
  if (entry.priority === "buy") return "покупает";
  if (entry.clientIds.some((id) => regulars.has(id))) return "заказывает регулярно";
  return "";
}

const GROUP_ORDER: BasePriority[] = ["back", "press", "hot", "wake", "archive", "dead"];

/** Порядок людей в очереди: группа (вернуть → … → молчат), кто больше покупал, кто свежее, имя. */
function queueOrder(a: BaseEntry, b: BaseEntry): number {
  const value = (e: BaseEntry) => e.revenue + e.pastOrders * 1000;
  const fresh = (e: BaseEntry) => e.lastInAt || e.firstSeen || "";
  return GROUP_ORDER.indexOf(a.priority) - GROUP_ORDER.indexOf(b.priority) || value(b) - value(a) || fresh(b).localeCompare(fresh(a)) || a.name.localeCompare(b.name, "ru") || a.key.localeCompare(b.key);
}

/**
 * Кого можно закрепить в пул сотрудника `me`: НИЧЬИХ людей (хозяина нет или он с клиентами не работает), которых мы и
 * так выдаём на квалификацию, с номером телефона, ещё не тронутых квалификацией и не стоящих в чужом пуле. Клиентов
 * действующих менеджеров в пул не берём — это по-прежнему их люди. Порядок — как в очереди.
 */
export function poolCandidates(input: { entries: BaseEntry[]; leads: Lead[]; regulars: Map<string, string>; rows: Qualification[]; pools?: Map<string, string>; me: string }): BaseEntry[] {
  const leadById = new Map(input.leads.map((l) => [l.leadId, l]));
  const states = qualifyStates(input.rows);
  const me = low(input.me);
  return input.entries
    .filter((e) => {
      if (!/^\d{10}$/.test(e.key)) return false;
      const pooled = input.pools?.get(e.key);
      if (pooled && pooled !== me) return false;
      if (low(e.owner) && e.ownerState === "ok") return false;
      if (states.has(e.key)) return false;
      return !qualifySkip(e, input.regulars, leadById);
    })
    .sort(queueOrder);
}

/**
 * Взять `size` человек из отсортированного списка РАВНОМЕРНО (каждого N-го), а не первых: так пул — срез всей очереди
 * (и «вернуть», и «архив» в той же пропорции), а у менеджеров из их долей уходит поровну, а не одни лучшие.
 */
export function pickEvenly<T>(sorted: T[], size: number): T[] {
  const n = sorted.length;
  if (size >= n) return [...sorted];
  if (size <= 0) return [];
  return sorted.filter((_, i) => Math.floor(((i + 1) * size) / n) > Math.floor((i * size) / n));
}

export interface QualifyItem {
  key: string;
  /** «l:<лид>» или «c:<карточка>» — куда пишется касание (`outreachRef`). */
  ref: string;
  name: string;
  city: string;
  phone: string;
  contactPerson: string;
  own: boolean;
  /** Чей сейчас — словами: «ваш», «ничей», «общий пул», «был у …». */
  ownerLabel: string;
  group: string;
  why: string;
  facts: string[];
  note: string;
  recent: { at: string; comment: string }[];
  /** Тип точки, если он уже записан в карточке или лиде. */
  clientType: string;
  cardHref: string;
  /** Сколько раз уже не дозвонились. */
  noAnswers: number;
  /** С человеком сегодня закончили: что записано. */
  done: { verdict: string; label: string; took: boolean } | null;
}

export interface QualifyQueue {
  items: QualifyItem[];
  doneToday: number;
  /** Сколько ещё осталось после сегодняшнего списка: своих и ничьих в моей доле. */
  leftOwn: number;
  leftFree: number;
}

export interface QualifyInput {
  entries: BaseEntry[];
  leads: Lead[];
  touches: LeadTouch[];
  clientTypeOf: (clientId: string) => string;
  me: string;
  today: string;
  regulars: Map<string, string>;
  rows: Qualification[];
  pickers: Picker[];
  /** Закреплённые пулы: номер → почта того, кому человек закреплён. */
  pools?: Map<string, string>;
  count: number;
  nameOf: (email: string) => string;
  lineName: (line: string) => string;
}

/** Подпись сделанного: «Наш клиент · записан на вас», «Не наш: неверный номер». */
export function doneLabel(q: Pick<Qualification, "verdict" | "reason" | "took" | "nextTouchAt">): string {
  const v = (QUALIFY_VERDICTS as string[]).includes(q.verdict) ? QUALIFY_VERDICT_LABELS[q.verdict as QualifyVerdict] : q.verdict;
  if (q.verdict === "not_ours") return `${v}: ${notOursLabel(q.reason).toLowerCase() || "без причины"}`;
  if (q.verdict === "fit" && q.took) return `${v} · записан на вас`;
  return v;
}

/** Список менеджера на сегодня: с кем он сегодня уже закончил и первые из оставшихся, всего `count`. */
export function qualifyQueue(input: QualifyInput): QualifyQueue {
  const me = low(input.me);
  const leadById = new Map(input.leads.map((l) => [l.leadId, l]));
  const byLead = new Map<string, LeadTouch[]>();
  for (const t of input.touches) {
    const list = byLead.get(t.leadId) ?? [];
    list.push(t);
    byLead.set(t.leadId, list);
  }
  const states = qualifyStates(input.rows);
  // Последняя сегодняшняя запись этого менеджера по человеку.
  const mineToday = new Map<string, Qualification>();
  for (const q of input.rows) {
    if (low(q.managerEmail) !== me || dayOf(q.createdAt) !== input.today) continue;
    const prev = mineToday.get(q.personKey);
    if (!prev || prev.createdAt < q.createdAt) mineToday.set(q.personKey, q);
  }

  const item = (e: BaseEntry, own: boolean): QualifyItem => {
    const { ref, lead } = outreachRef(e, leadById);
    const all = e.leadIds.flatMap((id) => byLead.get(id) ?? []).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const owner = low(e.owner);
    const done = mineToday.get(e.key) ?? null;
    const state = states.get(e.key);
    return {
      key: e.key,
      ref,
      name: e.name || (e.phone ? `Номер …${e.phone.replace(/\D/g, "").slice(-4)}` : "Без имени"),
      city: e.city,
      phone: e.phone,
      contactPerson: lead?.contactPerson ?? "",
      own,
      ownerLabel: own ? "ваш" : e.pool ? "общий пул" : owner ? `был у: ${input.nameOf(owner)}` : "ничей",
      group: e.priority === "dead" ? "Молчит" : BASE_PRIORITY_LABELS[e.priority],
      why: e.priorityWhy,
      facts: entryFacts(e, { nameOf: input.nameOf, lineName: input.lineName, touched: all.length > 0 }),
      note: lead?.note ?? "",
      recent: all.slice(0, 3).map((t) => ({ at: t.createdAt, comment: t.comment })),
      clientType: e.clientIds.map(input.clientTypeOf).find(Boolean) || lead?.clientType || "",
      cardHref: e.clientIds[0] ? `/clients/${e.clientIds[0]}` : lead && (!lead.managerEmail || low(lead.managerEmail) === me) ? `/clients/leads/${lead.leadId}` : "",
      noAnswers: state && !state.final ? state.noAnswers : done?.verdict === "no_answer" ? (state?.noAnswers ?? 0) : 0,
      done: done ? { verdict: done.verdict, label: doneLabel(done), took: done.took } : null,
    };
  };

  const done: { at: string; item: QualifyItem }[] = [];
  const pending: { sort: [number, number, number, string, string]; e: BaseEntry; own: boolean }[] = [];
  for (const e of input.entries) {
    const mine = mineToday.get(e.key);
    const whose = qualifyOwner(e, me, input.pickers, input.pools);
    if (mine) {
      // Сегодняшний человек остаётся в списке до конца дня, что бы с ним ни стало после записи.
      if (outreachRef(e, leadById).ref || e.clientIds[0] || e.leadIds[0]) done.push({ at: mine.createdAt, item: item(e, whose === "own") });
      continue;
    }
    if (whose === "other" || whose === "share") continue;
    if (states.get(e.key)?.final) continue;
    if (qualifySkip(e, input.regulars, leadById)) continue;
    const value = e.revenue + e.pastOrders * 1000;
    pending.push({ sort: [whose === "own" ? 0 : 1, GROUP_ORDER.indexOf(e.priority), -value, e.lastInAt || e.firstSeen || "", e.name], e, own: whose === "own" });
  }
  pending.sort((a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1] || a.sort[2] - b.sort[2] || b.sort[3].localeCompare(a.sort[3]) || a.sort[4].localeCompare(b.sort[4], "ru") || a.e.key.localeCompare(b.e.key));
  done.sort((a, b) => a.at.localeCompare(b.at));
  // Человек, записанный сегодня, но уже ушедший из базы (карточку удалили), в счёт дня всё равно идёт.
  const doneToday = mineToday.size;
  const take = pending.slice(0, Math.max(0, input.count - doneToday));
  const rest = pending.slice(take.length);
  return {
    items: [...take.map((p) => item(p.e, p.own)), ...done.map((d) => d.item)],
    doneToday,
    leftOwn: rest.filter((p) => p.own).length,
    leftFree: rest.filter((p) => !p.own).length,
  };
}

// --- Запись --------------------------------------------------------------------------------------------------

export interface QualifyAnswer {
  verdict: string;
  clientType: string;
  flowers: string[];
  volume: string;
  /** Ключ причины «не наш». */
  reason: string;
  note: string;
  /** «Готов работать со мной — записать на меня». */
  take: boolean;
  /** Когда звонить снова, «ГГГГ-ММ-ДД» (для «наш» и «позже»). */
  date: string;
}

/** Привести присланное из браузера к известным значениям (грабли 1.11): чужое — пусто. */
export function cleanAnswer(raw: Partial<Record<keyof QualifyAnswer, unknown>> | null | undefined): QualifyAnswer {
  const s = (v: unknown) => String(v ?? "").trim();
  const flowers = Array.isArray(raw?.flowers) ? raw!.flowers.map(s).filter((f) => (QUALIFY_FLOWERS as readonly string[]).includes(f)) : [];
  return {
    verdict: (QUALIFY_VERDICTS as string[]).includes(s(raw?.verdict)) ? s(raw?.verdict) : "",
    clientType: (CLIENT_TYPES as readonly string[]).includes(s(raw?.clientType)) ? s(raw?.clientType) : "",
    flowers: QUALIFY_FLOWERS.filter((f) => flowers.includes(f)),
    volume: (QUALIFY_VOLUMES as readonly string[]).includes(s(raw?.volume)) ? s(raw?.volume) : "",
    reason: QUALIFY_NOT_OURS.some((r) => r.key === s(raw?.reason)) ? s(raw?.reason) : "",
    note: s(raw?.note).replace(/\s+/g, " ").slice(0, 1000),
    take: raw?.take === true,
    date: /^\d{4}-\d{2}-\d{2}$/.test(s(raw?.date)) ? s(raw?.date) : "",
  };
}

/** День следующего звонка по умолчанию: «наш» — послезавтра, «позже» — через две недели. */
export function defaultDate(verdict: string, today: string): string {
  return verdict === "later" ? addDays(today, 14) : verdict === "fit" ? addDays(today, 2) : "";
}

/** Почему ответ нельзя записать; пусто — можно. `canTake` — человек ничей (или уже мой). */
export function answerRefusal(a: QualifyAnswer, ctx: { today: string; canTake: boolean }): string {
  if (!a.verdict) return "Выберите, чем закончился звонок";
  if (a.verdict === "fit" || a.verdict === "later") {
    if (!a.clientType) return "Отметьте, кто это: магазин, оптовик, салон…";
    const date = a.date || defaultDate(a.verdict, ctx.today);
    if (date < ctx.today) return "День следующего звонка не может быть в прошлом";
    if (date > addDays(ctx.today, 365)) return "Проверьте год следующего звонка";
  }
  if (a.verdict === "not_ours") {
    if (!a.reason) return "Отметьте, почему это не наш клиент";
    if (a.reason === "other" && a.note.length < 3) return "Напишите в двух словах, почему не наш";
  }
  if (a.take && a.verdict !== "fit") return "Записать на себя можно только того, кто подходит";
  if (a.take && !ctx.canTake) return "Этот клиент записан на другого менеджера — передать его может РОП";
  return "";
}

/** Текст касания: что узнали — одной строкой, чтобы в карточке человека это читалось без вкладки квалификации. */
export function qualifyComment(a: QualifyAnswer, opts: { attempt?: number; closed?: boolean } = {}): string {
  if (a.verdict === "no_answer") return `Квалификация: не дозвонился (попытка ${opts.attempt ?? 1} из ${QUALIFY_NO_ANSWER_MAX})${opts.closed ? " — закрываю" : ""}${a.note ? `: ${a.note}` : ""}`;
  const parts: string[] = [];
  if (a.verdict === "not_ours") parts.push(`не наш — ${notOursLabel(a.reason).toLowerCase()}`);
  else parts.push(a.verdict === "fit" ? "наш клиент" : "наш, но позже");
  if (a.verdict !== "not_ours") {
    if (a.clientType) parts.push(a.clientType.toLowerCase());
    if (a.flowers.length) parts.push(`берёт: ${a.flowers.join(", ").toLowerCase()}`);
    if (a.volume) parts.push(a.volume);
    if (a.take) parts.push("записан на меня");
  }
  return `Квалификация: ${parts.join(" · ")}${a.note ? `. ${a.note}` : ""}`;
}

export interface QualifyPlan {
  touch: TouchInput;
  outcome: string;
  /** Человек закрыт (не наш или три раза не дозвонились). */
  closed: boolean;
  /** Строка квалификации без служебных полей. */
  record: Pick<Qualification, "verdict" | "clientType" | "flowers" | "volume" | "reason" | "note" | "took" | "nextTouchAt">;
  /** Записать менеджера в карточку клиента и лид. */
  take: boolean;
}

/**
 * Что записать по ответу. `noAnswersBefore` — сколько раз уже не дозвонились; `own` — человек уже мой (галочка «на
 * меня» тогда ничего не меняет). Проверку `answerRefusal` вызывающий делает сам.
 */
export function planQualify(a: QualifyAnswer, lead: Pick<Lead, "stage" | "clientId">, ctx: { today: string; noAnswersBefore: number; own: boolean }): QualifyPlan {
  const stage = cleanStage(lead.stage);
  // «Пробный» и «Постоянный» без карточки клиента правило касаний не примет — такая запись остаётся «Отправили прайс».
  const open = stage === "lost" ? "contact" : CLIENT_STAGES.includes(stage) && !lead.clientId ? "offer" : stage;
  const record = { verdict: a.verdict, clientType: "", flowers: "", volume: "", reason: "", note: a.note, took: false, nextTouchAt: "" };
  if (a.verdict === "no_answer") {
    const attempt = ctx.noAnswersBefore + 1;
    const closed = attempt >= QUALIFY_NO_ANSWER_MAX;
    const next = closed ? "" : addDays(ctx.today, 1);
    return {
      touch: { channel: "Звонок", comment: qualifyComment(a, { attempt, closed }), stage: closed ? "lost" : open, nextTouchAt: next, lostReason: closed ? "Не выходит на связь" : "" },
      outcome: "no_answer",
      closed,
      record: { ...record, nextTouchAt: next },
      take: false,
    };
  }
  if (a.verdict === "not_ours") {
    const why = QUALIFY_NOT_OURS.find((r) => r.key === a.reason) ?? QUALIFY_NOT_OURS[QUALIFY_NOT_OURS.length - 1];
    return {
      touch: { channel: "Звонок", comment: qualifyComment(a), stage: "lost", nextTouchAt: "", lostReason: why.lostReason },
      outcome: why.outcome,
      closed: true,
      record: { ...record, reason: why.key },
      take: false,
    };
  }
  const take = a.verdict === "fit" && a.take && !ctx.own;
  const date = a.date || defaultDate(a.verdict, ctx.today);
  return {
    touch: { channel: "Звонок", comment: qualifyComment({ ...a, take }), stage: open === "new" ? "contact" : open, nextTouchAt: date, lostReason: "" },
    outcome: a.verdict === "fit" ? "callback" : "seasonal",
    closed: false,
    record: { ...record, clientType: a.clientType, flowers: a.flowers.join(", "), volume: a.volume, took: take, nextTouchAt: date },
    take,
  };
}

// --- Сводка для владельца и РОПа -----------------------------------------------------------------------------

export interface QualifySummaryRow {
  email: string;
  today: number;
  week: number;
  fit: number;
  later: number;
  notOurs: number;
  noAnswer: number;
  took: number;
}

/** Что сделал каждый менеджер: сегодня и за `days` дней — по ПОСЛЕДНЕЙ записи на человека в день. */
export function qualifySummary(rows: Qualification[], managers: string[], today: string, days = 7): QualifySummaryRow[] {
  const from = addDays(today, -(days - 1));
  const last = new Map<string, Qualification>();
  for (const q of rows) {
    const d = dayOf(q.createdAt);
    if (d < from || d > today) continue;
    const k = `${low(q.managerEmail)}|${q.personKey}|${d}`;
    const prev = last.get(k);
    if (!prev || prev.createdAt < q.createdAt) last.set(k, q);
  }
  const by = new Map<string, QualifySummaryRow>(managers.map((m) => [low(m), { email: low(m), today: 0, week: 0, fit: 0, later: 0, notOurs: 0, noAnswer: 0, took: 0 }]));
  for (const q of Array.from(last.values())) {
    const m = low(q.managerEmail);
    const row = by.get(m) ?? { email: m, today: 0, week: 0, fit: 0, later: 0, notOurs: 0, noAnswer: 0, took: 0 };
    by.set(m, row);
    row.week++;
    if (dayOf(q.createdAt) === today) row.today++;
    if (q.verdict === "fit") row.fit++;
    else if (q.verdict === "later") row.later++;
    else if (q.verdict === "not_ours") row.notOurs++;
    else if (q.verdict === "no_answer") row.noAnswer++;
    if (q.took) row.took++;
  }
  return Array.from(by.values());
}

// --- Учёт по дням (14.12.2026, владелец: «ты обязан вести учёт по каждому записанному сегодня менеджером») ---------

/** Записи дня: у каждого сотрудника по ПОСЛЕДНЕЙ записи на человека (исправление заменяет первую), свежие сверху. */
export function qualifyDayRecords(rows: Qualification[], day: string): Qualification[] {
  const last = new Map<string, Qualification>();
  for (const q of rows) {
    if (dayOf(q.createdAt) !== day) continue;
    const k = `${low(q.managerEmail)}|${q.personKey}`;
    const prev = last.get(k);
    if (!prev || prev.createdAt < q.createdAt) last.set(k, q);
  }
  return Array.from(last.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export interface QualifyDayRow {
  day: string;
  total: number;
  /** Почта сотрудника → сколько человек он записал в этот день. */
  by: Record<string, number>;
}

/** Учёт по дням: за каждый из `days` дней до `today` включительно — сколько человек записал каждый сотрудник. */
export function qualifyByDay(rows: Qualification[], today: string, days = 14): QualifyDayRow[] {
  const out: QualifyDayRow[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(today, -i);
    const by: Record<string, number> = {};
    const list = qualifyDayRecords(rows, day);
    for (const q of list) by[low(q.managerEmail)] = (by[low(q.managerEmail)] ?? 0) + 1;
    out.push({ day, total: list.length, by });
  }
  return out;
}

/** Короткая метка сотрудника для адреса страницы (`?m=`): почту в адрес не кладём. */
export function managerTag(email: string): string {
  return hash(low(email)).toString(36);
}
