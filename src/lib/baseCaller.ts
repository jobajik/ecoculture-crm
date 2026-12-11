import type { BaseEntry } from "./baseClass";
import { BASE_PRIORITY_LABELS } from "./basePriority";
import { noAnswerCount, type QueueItem } from "./calls";
import { cleanStage, isClosedStage } from "./leads";
import type { Lead, LeadTouch } from "./types";

// ---------------------------------------------------------------------------
// Обзвон всей базы (11.12.2026). Владелец про нового менеджера: «Добавил менеджера Наталью в CRM. Ей надо дать
// интерфейс для обзвона/написания всех клиентов кроме постоянников Ильяса, Эмиля и Ильгара и Бауыржана».
//
// Обычный менеджер видит только своих людей, а у нового их нет. Поэтому менеджеру с флагом `callBase` в профиле
// (`managerProfile.ts`) открыт экран «Клиенты → Обзвон базы»: вся база одной очередью, по человеку за раз — звонок,
// WhatsApp, что о нём известно, и итог одним нажатием (тот же экран, что у «Обзвона», `CallDesk`).
//
// Кого в очереди НЕТ:
//   • постоянников названных менеджеров (`protectedBy`): заказывает регулярно (привычка из `clientHabits.ts`: три
//     заявки за 90 дней, промежуток до трёх недель) или заказывал за последние 30 дней (группа «Покупают») — у этого
//     менеджера: он хозяин карточки или он оформлял последние заявки;
//   • тех, кому звонить нельзя или некуда (`blockedWhy`): нет телефона, просил не писать, отказался, не наш клиент,
//     закрыт «не выходит на связь». «Не отвечает на сообщения» и «нет номера WhatsApp» — НЕ запрет: это запреты
//     рассылок, а позвонить можно;
//   • тех, кому этот менеджер уже звонил сегодня или назначил звонок на другой день («отложено»).
// Порядок: сначала свои перезвоны на сегодня, потом группы базы — вернуть, дожать, разбудить, архив, не отвечают на
// сообщения, и в самом конце чужие живые разговоры и чужие покупатели (с предупреждением, чей это человек).
//
// Модуль чистый; проверка — `scripts/check-base-caller.ts`.
// ---------------------------------------------------------------------------

export type OutreachGroup = "due" | "back" | "press" | "wake" | "archive" | "mute" | "hot" | "buy";
export const OUTREACH_GROUPS: OutreachGroup[] = ["due", "back", "press", "wake", "archive", "mute", "hot", "buy"];
export const OUTREACH_LABELS: Record<OutreachGroup, string> = {
  due: "Перезвонить",
  back: "Вернуть",
  press: "Дожать",
  wake: "Разбудить",
  archive: "Холодный архив",
  mute: "Молчат в WhatsApp",
  hot: "Идёт разговор",
  buy: "Покупают",
};
export const OUTREACH_HINTS: Record<OutreachGroup, string> = {
  due: "вы обещали перезвонить сегодня или раньше",
  back: "покупали и перестали — у нас или в прошлой CRM",
  press: "отвечали нам и затихли",
  wake: "обращались, но с ними ещё не говорили",
  archive: "старые обращения и загруженные списки",
  mute: "на сообщения не отвечают или нет WhatsApp — пробуем звонком",
  hot: "сейчас переписываются с нами — смотрите, с кем",
  buy: "заказывали за 30 дней у других менеджеров",
};

const low = (s: string) => (s || "").trim().toLowerCase();

/** Причины группы «Мёртвые», с которыми позвонить всё-таки можно: запрет касался рассылок. */
const CALLABLE_DEAD = ["нет номера WhatsApp", "не ответил ни разу", "написал один раз"];

/**
 * Чей это постоянник из названных менеджеров (почта) — или пусто. `regulars` — привычки постоянников: карточка клиента →
 * кто оформлял его заявки.
 */
export function protectedBy(entry: BaseEntry, except: Set<string>, regulars: Map<string, string>): string {
  if (except.size === 0) return "";
  for (const id of entry.clientIds) {
    const m = low(regulars.get(id) || "");
    if (m && except.has(m)) return m;
  }
  if (entry.priority === "buy") {
    if (except.has(low(entry.soldBy))) return low(entry.soldBy);
    if (except.has(low(entry.owner))) return low(entry.owner);
  }
  return "";
}

/** Почему человеку не звоним вовсе; пусто — можно. */
export function blockedWhy(entry: BaseEntry): string {
  if ((entry.phone || "").replace(/\D/g, "").length < 10) return "нет телефона";
  if (entry.optOut) return "просил не писать";
  if (entry.priority === "dead" && !CALLABLE_DEAD.some((w) => entry.priorityWhy.startsWith(w))) return entry.priorityWhy || "не наш клиент";
  return "";
}

export interface OutreachItem extends QueueItem {
  key: string;
  group: OutreachGroup;
}

export interface OutreachQueue {
  items: OutreachItem[];
  counts: Record<OutreachGroup, number>;
  /** Звонок назначен на другой день. */
  later: number;
  /** Уже звонил сегодня. */
  doneToday: number;
  /** Постоянники названных менеджеров — не в очереди; по менеджерам. */
  protectedCount: number;
  protectedByManager: Map<string, number>;
  /** Звонить нельзя или некуда. */
  blocked: number;
}

export interface OutreachInput {
  entries: BaseEntry[];
  leads: Lead[];
  touches: LeadTouch[];
  /** Кто звонит (почта, нижний регистр). */
  me: string;
  /** Чьих постоянников не трогаем. */
  except: string[];
  /** Привычки постоянников: карточка клиента → почта менеджера, оформлявшего заявки. */
  regulars: Map<string, string>;
  today: string;
  nameOf: (email: string) => string;
  lineName: (line: string) => string;
  /** Действующие менеджеры (почты): чужой человек — это человек одного из них. */
  working: Set<string>;
}

const day = (iso: string) => (iso || "").slice(0, 10);
const dmy = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : d);
const money = (v: number) => `${Math.round(v).toLocaleString("ru-RU").replace(/\s/g, " ")} ₸`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** Ссылка на того, кому записывать итог: открытый лид человека, иначе его карточка клиента (лид заведёт действие). */
export function outreachRef(entry: BaseEntry, leadById: Map<string, Lead>): { ref: string; lead: Lead | null } {
  const open = entry.leadIds
    .map((id) => leadById.get(id))
    .filter((l): l is Lead => !!l && !isClosedStage(cleanStage(l.stage)))
    .sort((a, b) => (b.nextTouchAt || b.createdAt || "").localeCompare(a.nextTouchAt || a.createdAt || ""));
  if (open[0]) return { ref: `l:${open[0].leadId}`, lead: open[0] };
  if (entry.clientIds[0]) return { ref: `c:${entry.clientIds[0]}`, lead: null };
  return { ref: "", lead: null };
}

/** Что о человеке известно — строками для экрана звонка («Обзвон базы», «Квалификация»). */
export function entryFacts(e: BaseEntry, opts: { nameOf: (email: string) => string; lineName: (line: string) => string; touched: boolean }): string[] {
  const facts: string[] = [];
  const owner = low(e.owner);
  if (e.orders) facts.push(`Покупал у нас: заявок ${e.orders} на ${money(e.revenue)}, последний заказ ${dmy(e.lastOrderDay)}${e.soldBy && low(e.soldBy) !== owner ? ` (оформлял ${opts.nameOf(e.soldBy)})` : ""}.`);
  if (e.pastOrders) facts.push(`В прошлой CRM заказов: ${e.pastOrders}.`);
  if (e.lastInAt) facts.push(`Писал нам ${dmy(day(e.lastInAt))} на номер «${opts.lineName(e.lastInLine)}»${e.lastInText ? `: «${e.lastInText.replace(/\s+/g, " ").slice(0, 140)}»` : ""}.`);
  else if (e.lastAt) facts.push(`Мы писали ему ${dmy(day(e.lastAt))}, ответа нет.`);
  else if (e.firstSeen) facts.push(`Обращался ${dmy(e.firstSeen)}${opts.touched ? "." : ", с ним ещё не говорили."}`);
  return facts;
}

/** Группа человека по состоянию базы: «мёртвые», которым можно звонить, — «Молчат в WhatsApp». */
const natural = (e: BaseEntry): OutreachGroup => (e.priority === "dead" ? "mute" : (e.priority as OutreachGroup));

/** Очередь обзвона базы для одного менеджера. */
export function buildOutreachQueue(input: OutreachInput): OutreachQueue {
  const { me, today } = input;
  const except = new Set(input.except.map(low));
  const leadById = new Map(input.leads.map((l) => [l.leadId, l]));
  const byLead = new Map<string, LeadTouch[]>();
  for (const t of input.touches) {
    const list = byLead.get(t.leadId) ?? [];
    list.push(t);
    byLead.set(t.leadId, list);
  }
  for (const list of Array.from(byLead.values())) list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const counts = Object.fromEntries(OUTREACH_GROUPS.map((g) => [g, 0])) as Record<OutreachGroup, number>;
  const protectedByManager = new Map<string, number>();
  const items: (OutreachItem & { sort: [number, number, string, string] })[] = [];
  let later = 0;
  let doneToday = 0;
  let protectedCount = 0;
  let blocked = 0;

  for (const e of input.entries) {
    const keeper = protectedBy(e, except, input.regulars);
    if (keeper) {
      protectedCount++;
      protectedByManager.set(keeper, (protectedByManager.get(keeper) ?? 0) + 1);
      continue;
    }
    if (blockedWhy(e)) {
      blocked++;
      continue;
    }
    const { ref, lead } = outreachRef(e, leadById);
    if (!ref) {
      blocked++;
      continue;
    }
    const all = e.leadIds.flatMap((id) => byLead.get(id) ?? []).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const mine = all.filter((t) => low(t.managerEmail) === me && !!t.outcome);
    const lastMine = mine[0];
    let group: OutreachGroup;
    if (lastMine) {
      if (day(lastMine.createdAt) === today) {
        doneToday++;
        continue;
      }
      const next = lead?.nextTouchAt || lastMine.nextTouchAt || "";
      if (next && next > today) {
        later++;
        continue;
      }
      // Отказал этому менеджеру (лид закрыт его же звонком), а человек остался в базе карточкой клиента — второй раз
      // в очередь не ставим; иначе «неинтересно» возвращалось бы назавтра.
      if (!next && cleanStage(lastMine.stageTo) === "lost") {
        blocked++;
        continue;
      }
      group = next ? "due" : natural(e);
    } else {
      group = natural(e);
    }
    counts[group]++;

    const owner = low(e.owner);
    const ownerName = e.pool ? "общий пул" : owner ? input.nameOf(owner) : "ничей";
    const foreign = !!owner && owner !== me && input.working.has(owner);
    const tags = [group === "due" ? "" : `${OUTREACH_LABELS[group]}: ${group === "mute" ? e.priorityWhy : (e.priorityWhy || BASE_PRIORITY_LABELS[e.priority])}`, foreign ? `менеджер: ${ownerName}` : owner === me ? "ваш" : ownerName].filter(Boolean);
    const facts = entryFacts(e, { nameOf: input.nameOf, lineName: input.lineName, touched: all.length > 0 });
    let warn = "";
    if (foreign && group === "hot") warn = `Сейчас переписывается с менеджером ${ownerName}${e.lastInAt ? ` (писал ${dmy(day(e.lastInAt))})` : ""}. Сначала договоритесь с ним, чтобы не звонить одному клиенту вдвоём.`;
    else if (foreign && group === "buy") warn = `Покупает у менеджера ${ownerName}: последний заказ ${dmy(e.lastOrderDay)}. Сначала договоритесь с ним.`;
    else if (foreign && e.lastInAt && daysBetween(day(e.lastInAt), today) <= 14) warn = `Недавно писал менеджеру ${ownerName} (${dmy(day(e.lastInAt))}).`;

    const leadTouches = lead ? (byLead.get(lead.leadId) ?? []) : all;
    // Порядок внутри группы: перезвоны — самые давние первыми; остальные — по деньгам, заказам в прошлой CRM и свежести.
    const value = e.revenue + e.pastOrders * 1000;
    items.push({
      key: e.key,
      group,
      leadId: ref,
      ref,
      name: e.name || (e.phone ? `Номер …${e.phone.replace(/\D/g, "").slice(-4)}` : "Без имени"),
      phone: e.phone,
      city: e.city,
      contactPerson: lead?.contactPerson ?? "",
      segment: "",
      campaign: lead?.campaign ?? "",
      history: lead?.history ?? "",
      note: lead?.note ?? "",
      stage: lead ? cleanStage(lead.stage) : "new",
      nextTouchAt: group === "due" ? lead?.nextTouchAt || lastMine?.nextTouchAt || "" : "",
      pastOrders: e.pastOrders,
      clientId: e.clientIds[0] ?? lead?.clientId ?? "",
      attempts: noAnswerCount(leadTouches),
      recent: all.slice(0, 3).map((t) => ({ at: t.createdAt, comment: t.comment, outcome: t.outcome })),
      why: group === "due" ? "due" : "fresh",
      firstSeenAt: e.firstSeen,
      tags,
      facts,
      warn,
      // Карточку клиента видят все, кто продаёт; лида — только своего или ничьего.
      cardHref: e.clientIds[0] ? `/clients/${e.clientIds[0]}` : lead && (!lead.managerEmail || low(lead.managerEmail) === me) ? `/clients/leads/${lead.leadId}` : "",
      sort: [OUTREACH_GROUPS.indexOf(group), group === "due" ? 0 : -value, group === "due" ? lead?.nextTouchAt || "" : e.lastInAt || e.firstSeen || "", e.name],
    });
  }
  items.sort(
    (a, b) =>
      a.sort[0] - b.sort[0] ||
      a.sort[1] - b.sort[1] ||
      (a.group === "due" ? a.sort[2].localeCompare(b.sort[2]) : b.sort[2].localeCompare(a.sort[2])) ||
      a.sort[3].localeCompare(b.sort[3], "ru")
  );
  return { items: items.map(({ sort: _sort, ...rest }) => rest), counts, later, doneToday, protectedCount, protectedByManager, blocked };
}

/** Что менеджер сделал по базе: итоги звонков по дням (для владельца и РОПа). */
export function outreachResults(touches: LeadTouch[], me: string, today: string, days = 7): { day: string; total: number; byOutcome: Map<string, number> }[] {
  const out: { day: string; total: number; byOutcome: Map<string, number> }[] = [];
  for (let i = 0; i < days; i++) {
    const t = new Date(`${today}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() - i);
    out.push({ day: t.toISOString().slice(0, 10), total: 0, byOutcome: new Map() });
  }
  const byDay = new Map(out.map((r) => [r.day, r]));
  for (const t of touches) {
    if (low(t.managerEmail) !== me || !t.outcome) continue;
    const row = byDay.get(day(t.createdAt));
    if (!row) continue;
    row.total++;
    row.byOutcome.set(t.outcome, (row.byOutcome.get(t.outcome) ?? 0) + 1);
  }
  return out;
}
