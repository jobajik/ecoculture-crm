import { CHRYSANTHEMUM_TYPES, FLOWER_TYPES, ORDER_STATUSES, ROLES, formatGrade, getFarmFor, getGradesFor } from "./constants";
import { addDaysToKey } from "./dayKey";
import { isNotASale } from "./orderKind";
import { normalizeStore } from "./officeStore";
import { packFor, roundUpToPack } from "./packing";
import { stockKey } from "./truckLoad";
import type { RegionAccess, TruckLineInput } from "./regionTruck";

/**
 * Предзаказ на фуру (22.12.2026).
 *
 * Владелец: «Директор, делая заказ, отправляет же его предварительно Разие, верно?» и «менеджер оптовый регионов тоже
 * может формировать и участвовать там?». До этого заказ города сразу становился подтверждённым, а «нет на складе» город
 * узнавал на погрузке, когда цветок уже обещан клиенту. Теперь перед заказом есть запрос:
 *
 * 1. менеджеры города вписывают СПРОС под своих клиентов (`need`);
 * 2. главный менеджер города (директор) сводит его, правит и отправляет ПРЕДЗАКАЗ складу (`pre`);
 * 3. зав. складом отвечает по своему цветку: Разия по розе и эустоме, Диана по хризантеме. Всё будет — одной кнопкой;
 * 4. директор подтверждает: из ответа получается обычный заказ на фуру (`createTruckOrderAction` пишет те же заявки).
 *
 * Правила, без которых процесс встанет:
 * - молчание склада фуру не держит: после дня ответа директор подтверждает и без него (`finalRefusal`). Приёмку в Астане
 *   не нажимали почти месяц — рассчитывать на то, что кнопку нажмут всегда, нельзя;
 * - в городе один заказ: если назначен главный менеджер, остальные менеджеры города подают спрос, а не заказ
 *   (`cityPlanAccess`). Один человек в городе — всё делает он сам;
 * - срочный заказ сразу складу (`/truck/new`) остаётся: предзаказ его не заменяет, а предваряет.
 *
 * Модуль чистый — проверка `scripts/check-truck-plan.ts`; запись — `repo/truckPlan.ts`.
 */

/** За сколько дней до фуры склад отвечает и за сколько город подтверждает. Фура в понедельник: пятница и суббота. */
export const ANSWER_DAYS_BEFORE = 3;
export const FINAL_DAYS_BEFORE = 2;
/** До этого часа (Алматы) в день подтверждения. */
export const FINAL_HOUR = 18;

export type PlanKind = "need" | "pre";
export type PlanStatus = "open" | "done" | "cancelled";

export interface PlanRow {
  planId: string;
  createdAt: string;
  kind: PlanKind;
  store: string;
  truckDay: string;
  flowerType: string;
  variety: string;
  grade: string;
  wholesale: number;
  retail: number;
  note: string;
  byEmail: string;
  status: PlanStatus;
  /** Сколько будет по ответу склада; null — ещё не ответил. */
  answer: number | null;
  answerNote: string;
  answeredAt: string;
  answeredBy: string;
}

// --- Кто что может ---------------------------------------------------------------------

export interface PlanAccess extends RegionAccess {
  /** Вписывает спрос под клиентов. */
  need: boolean;
}

/**
 * Права с учётом того, кто ещё сидит в городе. `regionAccess` судит по пропуску одного человека и про соседей не знает, а
 * заказ на фуру должен быть один: есть главный менеджер — заказывает он, остальные менеджеры города подают спрос.
 */
export function cityPlanAccess(access: RegionAccess, actor: { role: string | null | undefined; director?: boolean }, directors: number): PlanAccess {
  if (actor.role !== ROLES.MANAGER) return { ...access, need: access.order };
  const own = access.view && access.keeper;
  return { ...access, need: own, order: access.order && (actor.director === true || directors === 0) };
}

// --- Сроки -----------------------------------------------------------------------------

export const answerDay = (truckDay: string) => addDaysToKey(truckDay, -ANSWER_DAYS_BEFORE);
export const finalDay = (truckDay: string) => addDaysToKey(truckDay, -FINAL_DAYS_BEFORE);

/** Срок подтверждения прошёл. Это подпись, а не запрет: опоздавшую фуру всё равно надо собрать. */
export function finalLate(truckDay: string, today: string, almatyHour: number): boolean {
  const day = finalDay(truckDay);
  return today > day || (today === day && almatyHour >= FINAL_HOUR);
}

/** На какую фуру собираем предзаказ: на ближайшую, а если её срок прошёл — на следующую через неделю. */
export function planTruckDay(nextTruck: string, today: string, almatyHour: number): string {
  return finalLate(nextTruck, today, almatyHour) ? addDaysToKey(nextTruck, 7) : nextTruck;
}

/** Предзаказ на эту фуру уже стал заказом. */
export const planConfirmed = (rows: PlanRow[], store: string, truckDay: string) => rows.some((r) => r.kind === "pre" && r.status === "done" && r.store === store && r.truckDay === truckDay);

/**
 * Какую фуру показывать городу: открытый предзаказ у склада важнее всего (даже если срок прошёл); нет его — ближайшая
 * фура, на которую ещё не заказывали. Второй предзаказ на ту же фуру — это два заказа; дозаказать можно срочным.
 */
export function currentPlanDay(rows: PlanRow[], store: string, nextTruck: string, today: string, almatyHour: number): string {
  const sent = rows.filter((r) => r.kind === "pre" && r.status === "open" && r.store === store && r.truckDay >= today).map((r) => r.truckDay);
  if (sent.length > 0) return sent.sort()[0];
  let day = planTruckDay(nextTruck, today, almatyHour);
  while (planConfirmed(rows, store, day)) day = addDaysToKey(day, 7);
  return day;
}

// --- Подсказка -------------------------------------------------------------------------

/** За сколько дней смотрим продажи города. */
export const SALES_DAYS = 21;

interface SaleOrder {
  status: string;
  store?: string;
  kind?: string;
  retail?: string;
  createdAt: string;
  items: { flowerType: string; variety: string; grade: string; quantity: number }[];
}

/** Сколько город продаёт в неделю со своего склада, по `stockKey` (среднее за `SALES_DAYS` дней, без отменённых). */
export function weeklyCitySales(orders: SaleOrder[], store: string, today: string): Record<string, number> {
  const from = addDaysToKey(today, -SALES_DAYS);
  const sum: Record<string, number> = {};
  for (const o of orders) {
    if (o.status === ORDER_STATUSES.CANCELLED || isNotASale(o) || normalizeStore(o.store) !== store) continue;
    const day = (o.createdAt || "").slice(0, 10);
    if (day <= from || day > today) continue;
    for (const i of o.items) {
      const k = stockKey(i.flowerType, i.variety, i.grade);
      sum[k] = (sum[k] ?? 0) + i.quantity;
    }
  }
  return Object.fromEntries(Object.entries(sum).map(([k, q]) => [k, Math.round((q * 7) / SALES_DAYS)]));
}

/** Пачка для округления подсказки. Хризантема: Четвёртая по 10, остальные категории по 5; чего не знаем — по 10. */
export function planPack(flowerType: string, variety: string, grade: string): number {
  const known = packFor(flowerType, variety, grade);
  if (known) return known;
  if (CHRYSANTHEMUM_TYPES.includes(flowerType) && ["Высшая", "Первая", "Вторая", "Третья"].includes(grade)) return 5;
  return 10;
}

/**
 * Сколько везти на опт. Две недели продаж (до прихода этой фуры и до следующей) минус то, что лежит и едет; но не меньше,
 * чем уже ждут клиенты (`need` — продано и не хватает) плюс спрос менеджеров. Вверх до целой пачки.
 */
export function suggestTruck(input: { flowerType: string; variety: string; grade: string; weekly: number; city: number; coming: number; need: number; demand: number }): number {
  const bySales = input.weekly * 2 - input.city - input.coming;
  const byClients = input.need + input.demand;
  const want = Math.max(0, bySales, byClients);
  return want > 0 ? roundUpToPack(want, planPack(input.flowerType, input.variety, input.grade)) : 0;
}

// --- Предзаказ города ------------------------------------------------------------------

export type PlanStage = "collect" | "asked" | "answered";

export interface CityPlan {
  stage: PlanStage;
  needs: PlanRow[];
  /** Спрос менеджеров на опт по `stockKey`. */
  demand: Record<string, number>;
  lines: PlanRow[];
  sentAt: string;
  sentBy: string;
  waiting: number;
  asked: number;
  promised: number;
}

export const askedOf = (r: Pick<PlanRow, "wholesale" | "retail">) => r.wholesale + r.retail;

/** Открытый предзаказ города на день фуры. */
export function buildCityPlan(rows: PlanRow[], store: string, truckDay: string): CityPlan {
  const open = rows.filter((r) => r.status === "open" && r.store === store && r.truckDay === truckDay);
  const needs = open.filter((r) => r.kind === "need");
  const lines = open.filter((r) => r.kind === "pre");
  const demand: Record<string, number> = {};
  for (const n of needs) {
    const k = stockKey(n.flowerType, n.variety, n.grade);
    demand[k] = (demand[k] ?? 0) + n.wholesale;
  }
  const waiting = lines.filter((l) => l.answer === null).length;
  return {
    stage: lines.length === 0 ? "collect" : waiting > 0 ? "asked" : "answered",
    needs,
    demand,
    lines,
    sentAt: lines[0]?.createdAt ?? "",
    sentBy: lines[0]?.byEmail ?? "",
    waiting,
    asked: lines.reduce((s, l) => s + askedOf(l), 0),
    promised: lines.reduce((s, l) => s + (l.answer ?? askedOf(l)), 0),
  };
}

const nameOf = (r: { variety: string; grade: string }) => `${r.variety} ${formatGrade(r.grade)}`;
const MAX_LINE = 500_000;
const FLOWERS = new Set<string>(Object.values(FLOWER_TYPES));
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

/** Почему спрос не записать. Пусто — можно. */
export function needRefusal(input: { access: PlanAccess; truckDay: string; today: string; plan: CityPlan; flowerType: string; variety: string; grade: string; quantity: number; client: string }): string {
  if (!input.access.need) return "Спрос вписывает менеджер города";
  if (!isDay(input.truckDay) || input.truckDay < input.today) return "День фуры уже прошёл";
  if (input.plan.stage !== "collect") return "Предзаказ уже у склада. Скажите главному менеджеру города: он может отозвать его и дополнить";
  if (!FLOWERS.has(input.flowerType)) return "Выберите цветок из списка";
  if (!input.variety.trim()) return "Выберите сорт";
  if (!getGradesFor(input.flowerType as never).includes(input.grade)) return "Выберите длину или категорию из списка";
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) return "Впишите количество в стеблях, целым числом";
  if (input.quantity > MAX_LINE) return "Слишком большое количество, проверьте цифру";
  if (!input.client.trim()) return "Впишите, для какого клиента";
  return "";
}

/** Убрать спрос: свой — сам, чужой — тот, кто заказывает фуру; пока предзаказ не ушёл. */
export function needRemoveRefusal(input: { access: PlanAccess; email: string; row: PlanRow | null; plan: CityPlan }): string {
  if (!input.row || input.row.kind !== "need" || input.row.status !== "open") return "Эта строка уже убрана";
  if (!input.access.need) return "Спрос убирает менеджер города";
  if (input.row.byEmail !== input.email && !input.access.order) return "Это спрос другого менеджера";
  if (input.plan.stage !== "collect") return "Предзаказ уже у склада";
  return "";
}

/** Отозвать предзаказ, чтобы исправить: пока из него не сделали заказ. */
export function recallRefusal(access: PlanAccess, plan: CityPlan): string {
  if (!access.order) return "Предзаказ отзывает главный менеджер города";
  if (plan.lines.length === 0) return "Отзывать нечего: предзаказ не отправлен";
  return "";
}

// --- Ответ склада ----------------------------------------------------------------------

export interface AnswerLine {
  planId: string;
  quantity: number;
  note: string;
}

export const ANSWER_NOTES = ["не срежем столько", "не проходит по качеству", "отдаём другому городу"] as const;

/** Проверка ответа склада: только свой цветок, не больше запрошенного, меньше — с причиной. Строка — отказ. */
export function planAnswer(input: { rows: PlanRow[]; lines: AnswerLine[]; farm: string | null; today: string }): { row: PlanRow; quantity: number; note: string }[] | string {
  const byId = new Map(input.rows.map((r) => [r.planId, r]));
  const seen = new Set<string>();
  const out: { row: PlanRow; quantity: number; note: string }[] = [];
  for (const l of input.lines) {
    const row = byId.get(l.planId);
    if (!row || row.kind !== "pre" || row.status !== "open") return "Город успел изменить или подтвердить предзаказ. Обновите страницу";
    if (seen.has(l.planId)) return "Одна позиция пришла дважды. Обновите страницу";
    seen.add(l.planId);
    if (row.truckDay < input.today) return "Эта фура уже ушла";
    if (input.farm && getFarmFor(row.flowerType) !== input.farm) return "Отвечать можно только по цветку своего производства";
    if (!Number.isInteger(l.quantity) || l.quantity < 0) return `${nameOf(row)}: количество целым числом, не меньше нуля`;
    if (l.quantity > askedOf(row)) return `${nameOf(row)}: город просит ${askedOf(row)}, больше обещать нельзя`;
    const note = l.note.trim().slice(0, 200);
    if (l.quantity < askedOf(row) && !note) return `${nameOf(row)}: будет меньше, чем просят. Укажите причину`;
    out.push({ row, quantity: l.quantity, note: l.quantity < askedOf(row) ? note : "" });
  }
  if (out.length === 0) return "Отвечать не на что";
  return out;
}

/**
 * Поделить нехватку между городами: пропорционально весу (продажи города, нет их — сколько просит), не больше, чем
 * просит, целыми пачками; остаток пачек — тем, кому не хватает сильнее. Это подсказка, решает зав. складом.
 */
export function shareShortage(stock: number, asks: { id: string; asked: number; weight: number }[], pack: number): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(asks.map((a) => [a.id, 0]));
  const total = asks.reduce((s, a) => s + a.asked, 0);
  if (stock >= total) return Object.fromEntries(asks.map((a) => [a.id, a.asked]));
  let left = Math.max(0, Math.floor(stock));
  // Вес — либо у всех продажи, либо у всех запрос: смешать их значило бы сложить стебли в неделю со стеблями в заказе.
  const bySales = asks.every((a) => a.weight > 0);
  const weightOf = (a: { asked: number; weight: number }) => (bySales ? a.weight : a.asked);
  let open = asks.filter((a) => a.asked > 0);
  while (left > 0 && open.length > 0) {
    const sum = open.reduce((s, a) => s + weightOf(a), 0);
    const pool = left;
    let given = 0;
    for (const a of open) {
      const part = Math.floor((pool * weightOf(a)) / sum / pack) * pack;
      const take = Math.min(part, a.asked - out[a.id]);
      out[a.id] += take;
      given += take;
    }
    left -= given;
    open = open.filter((a) => out[a.id] < a.asked);
    if (given === 0) break;
  }
  while (left > 0) {
    const next = asks.filter((a) => out[a.id] < a.asked && Math.min(pack, a.asked - out[a.id]) <= left).sort((a, b) => out[a.id] / a.asked - out[b.id] / b.asked)[0];
    if (!next) break;
    const take = Math.min(pack, next.asked - out[next.id]);
    out[next.id] += take;
    left -= take;
  }
  return out;
}

// --- Подтверждение ---------------------------------------------------------------------

/** Можно ли превратить предзаказ в заказ. Молчание склада держит только до дня ответа включительно. */
export function finalRefusal(input: { access: PlanAccess; plan: CityPlan; truckDay: string; today: string }): string {
  if (!input.access.order) return "Заказ подтверждает главный менеджер города";
  if (input.plan.lines.length === 0) return "Предзаказ не отправлен складу";
  if (input.truckDay < input.today) return "Эта фура уже ушла";
  if (input.plan.waiting > 0 && input.today <= answerDay(input.truckDay) && !input.access.all) {
    const from = addDaysToKey(answerDay(input.truckDay), 1);
    return `Склад ещё отвечает. Без его ответа подтвердить можно с ${from.slice(8, 10)}.${from.slice(5, 7)}`;
  }
  return "";
}

/** Что подставить в подтверждение: ответ склада, поделённый на опт и магазины. Меньше, чем просили, — сначала опт. */
export function finalDefault(row: PlanRow): { wholesale: number; retail: number } {
  const will = row.answer ?? askedOf(row);
  const wholesale = Math.min(row.wholesale, will);
  return { wholesale, retail: Math.min(row.retail, will - wholesale) };
}

/** Строки подтверждения → строки заказа. Больше, чем обещал склад, нельзя: тогда предзаказ теряет смысл. */
export function finalLines(plan: CityPlan, input: { planId: string; wholesale: number; retail: number }[]): TruckLineInput[] | string {
  const byId = new Map(plan.lines.map((l) => [l.planId, l]));
  const out: TruckLineInput[] = [];
  const seen = new Set<string>();
  for (const l of input) {
    const row = byId.get(l.planId);
    if (!row || seen.has(l.planId)) return "Предзаказ изменился. Обновите страницу";
    seen.add(l.planId);
    const max = row.answer ?? askedOf(row);
    if (![l.wholesale, l.retail].every((q) => Number.isInteger(q) && q >= 0)) return `${nameOf(row)}: количество целым числом, не меньше нуля`;
    if (l.wholesale + l.retail > max) return `${nameOf(row)}: склад подтвердил ${max}, больше заказать нельзя`;
    out.push({ flowerType: row.flowerType, variety: row.variety, grade: row.grade, wholesale: l.wholesale, retail: l.retail });
  }
  if (seen.size !== plan.lines.length) return "Предзаказ изменился. Обновите страницу";
  return out;
}
