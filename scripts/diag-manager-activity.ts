import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Работа менеджеров по месяцам — для отчёта владельцу (07.12.2026: «из CRM только по менеджерам: звонки, переписки и
 * другое… везде нужны данные в разрезе месяца»). НИЧЕГО НЕ МЕНЯЕТ. По каждому месяцу периода и каждому менеджеру:
 *  - заявки: сколько оформил, скольким клиентам, сколько из них впервые (без сумм — деньги в отчёте берутся из учёта);
 *  - касания лидов по каналам (звонок, WhatsApp, встреча…) и итоги звонков;
 *  - переписка на номере менеджера: чаты, входящие, исходящие (сам менеджер / ИИ-помощник / дожим / рассылка), новые
 *    собеседники, скорость первого ответа и чаты, оставшиеся без ответа;
 *  - лиды: заведено на менеджера, передано (лиды с рекламы), разборы переписок ИИ и средняя оценка по чек-листу.
 * Имена клиентов и телефоны в файл не идут — только числа.
 *
 *   npx tsx scripts/diag-manager-activity.ts <ГГГГ-ММ-ДД> <ГГГГ-ММ-ДД> <файл.json>
 */
import { writeFileSync } from "node:fs";
import { prefetchTables, SHEET_TABS } from "../src/lib/sheets";
import { listOrdersWithItems } from "../src/lib/repo/orders";
import { listLeads, listLeadTouches } from "../src/lib/repo/leads";
import { listLeadAnalyses, listWaMessages } from "../src/lib/repo/talks";
import { listAssistantLog, listWaLines } from "../src/lib/repo/waLines";
import { listBroadcasts, listRecipients, settingsMap } from "../src/lib/repo/broadcasts";
import { listUsers } from "../src/lib/repo/users";
import { ourPhoneKeys } from "../src/lib/lineNotify";
import { phoneKey } from "../src/lib/leads";
import { isNotASale } from "../src/lib/orderKind";
import { isAssistantOrder, isBotOrder } from "../src/lib/sellerChannel";
import { LEADS_LINE } from "../src/lib/broadcast";
import { ORDER_STATUSES, ROLES } from "../src/lib/constants";
import { localDayKey } from "../src/lib/timezone";

const low = (s: string) => (s || "").trim().toLowerCase();
const monthOf = (iso: string) => (iso ? localDayKey(new Date(iso)).slice(0, 7) : "");
const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);

async function main() {
  const [from, to, out] = process.argv.slice(2);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || "") || !/^\d{4}-\d{2}-\d{2}$/.test(to || "") || !out) throw new Error("Нужны: от, до (ГГГГ-ММ-ДД) и файл");
  await prefetchTables([SHEET_TABS.ORDERS, SHEET_TABS.ORDER_ITEMS, SHEET_TABS.LEADS, SHEET_TABS.LEAD_TOUCHES, SHEET_TABS.WA_MESSAGES, SHEET_TABS.LEAD_ANALYSES, SHEET_TABS.SETTINGS]);
  const [orders, leads, touches, messages, analyses, lines, log, broadcasts, recipients, users, map] = await Promise.all([
    listOrdersWithItems(),
    listLeads(),
    listLeadTouches(),
    listWaMessages({ lines: "all" }),
    listLeadAnalyses(),
    listWaLines().catch(() => []),
    listAssistantLog().catch(() => []),
    listBroadcasts().catch(() => []),
    listRecipients().catch(() => []),
    listUsers(),
    settingsMap(),
  ]);
  const staff = await ourPhoneKeys(map);
  const nameOf = (email: string) => (users.find((u) => low(u.email) === low(email))?.name || email.split("@")[0] || "—").trim().split(/\s+/)[0];
  const months: string[] = [];
  for (let d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 7) <= to.slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
  const inPeriod = (iso: string) => !!iso && localDayKey(new Date(iso)) >= from && localDayKey(new Date(iso)) <= to;

  // ---- заявки ----
  const sales = orders.filter((o) => o.status !== ORDER_STATUSES.CANCELLED && !isNotASale(o) && !(o.retail || "").trim() && o.createdAt);
  const firstOrder = new Map<string, string>();
  for (const o of sales.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const k = o.clientId || phoneKey(o.clientPhone) || o.clientName;
    if (k && !firstOrder.has(k)) firstOrder.set(k, o.orderId);
  }
  type OrderStat = { orders: number; clients: Set<string>; newClients: number; stems: number; byBot: number };
  const orderStats = new Map<string, OrderStat>();
  for (const o of sales) {
    if (!inPeriod(o.createdAt)) continue;
    const key = `${monthOf(o.createdAt)}|${nameOf(o.managerEmail)}`;
    const s = orderStats.get(key) ?? { orders: 0, clients: new Set<string>(), newClients: 0, stems: 0, byBot: 0 };
    orderStats.set(key, s);
    const k = o.clientId || phoneKey(o.clientPhone) || o.clientName;
    s.orders += 1;
    s.clients.add(k);
    if (firstOrder.get(k) === o.orderId) s.newClients += 1;
    s.stems += o.items.reduce((q, it) => q + it.quantity, 0);
    if (isBotOrder(o) || isAssistantOrder(o)) s.byBot += 1;
  }

  // ---- касания ----
  type TouchStat = { total: number; leads: Set<string>; byChannel: Record<string, number>; outcomes: Record<string, number> };
  const touchStats = new Map<string, TouchStat>();
  for (const t of touches) {
    if (!inPeriod(t.createdAt)) continue;
    const key = `${monthOf(t.createdAt)}|${nameOf(t.managerEmail)}`;
    const s = touchStats.get(key) ?? { total: 0, leads: new Set<string>(), byChannel: {}, outcomes: {} };
    touchStats.set(key, s);
    s.total += 1;
    s.leads.add(t.leadId);
    s.byChannel[t.channel || "—"] = (s.byChannel[t.channel || "—"] ?? 0) + 1;
    if (t.outcome) s.outcomes[t.outcome] = (s.outcomes[t.outcome] ?? 0) + 1;
  }

  // ---- лиды и разборы ----
  type LeadStat = { created: number; handed: number; analyses: number; scores: number[]; reply: number[] };
  const leadStats = new Map<string, LeadStat>();
  const ls = (key: string) => {
    const s = leadStats.get(key) ?? { created: 0, handed: 0, analyses: 0, scores: [], reply: [] };
    leadStats.set(key, s);
    return s;
  };
  for (const l of leads) {
    if (inPeriod(l.createdAt) && !(l.campaign || "").trim()) ls(`${monthOf(l.createdAt)}|${l.managerEmail ? nameOf(l.managerEmail) : "ничей"}`).created += 1;
    if (l.handedOverAt && inPeriod(l.handedOverAt)) ls(`${monthOf(l.handedOverAt)}|${l.managerEmail ? nameOf(l.managerEmail) : "ничей"}`).handed += 1;
  }
  for (const a of analyses) {
    if (!inPeriod(a.createdAt) || !a.managerEmail) continue;
    const s = ls(`${monthOf(a.createdAt)}|${nameOf(a.managerEmail)}`);
    s.analyses += 1;
    if (typeof a.score === "number") s.scores.push(a.score);
    if (typeof a.replyMinutes === "number") s.reply.push(a.replyMinutes);
  }

  // ---- переписка по номерам ----
  const zemfira = users.find((u) => u.active && u.role === ROLES.LEADGEN);
  const lineOwner = new Map<string, string>(lines.map((l) => [l.code, nameOf(l.managerEmail)]));
  if (zemfira) lineOwner.set(LEADS_LINE, nameOf(zemfira.email));
  lineOwner.set("", "Основной номер");
  const logKind = new Map(log.filter((r) => r.messageId).map((r) => [r.messageId, r.kind]));
  const bcLine = new Map(broadcasts.map((b) => [b.broadcastId, b.line || ""]));
  const bcIds = new Set(recipients.filter((r) => r.messageId).map((r) => r.messageId));
  void bcLine;
  type Chat = { firstAt: string; msgs: typeof messages };
  const chats = new Map<string, Chat>();
  for (const m of messages) {
    const pk = phoneKey(m.phone);
    if (!pk || !m.at || staff.has(pk)) continue;
    const key = `${m.line || ""}|${pk}`;
    const c = chats.get(key) ?? { firstAt: m.at, msgs: [] };
    chats.set(key, c);
    if (m.at < c.firstAt) c.firstAt = m.at;
    c.msgs.push(m);
  }
  type LineStat = { chats: number; chatsIn: number; newChats: number; msgIn: number; msgOut: number; outManual: number; outAuto: number; outNudge: number; outBroadcast: number; series: number; answered: number; answeredByAi: number; within1h: number; noAnswer: number; minutes: number[] };
  const lineStats = new Map<string, LineStat>();
  const li = (key: string) => {
    const s = lineStats.get(key) ?? { chats: 0, chatsIn: 0, newChats: 0, msgIn: 0, msgOut: 0, outManual: 0, outAuto: 0, outNudge: 0, outBroadcast: 0, series: 0, answered: 0, answeredByAi: 0, within1h: 0, noAnswer: 0, minutes: [] };
    lineStats.set(key, s);
    return s;
  };
  const firstMessageOfLine = new Map<string, string>();
  for (const [key, c] of chats) {
    const line = key.split("|")[0];
    const owner = lineOwner.get(line) ?? line;
    if (!firstMessageOfLine.has(owner) || c.firstAt < firstMessageOfLine.get(owner)!) firstMessageOfLine.set(owner, c.firstAt);
    const msgs = c.msgs.sort((a, b) => a.at.localeCompare(b.at));
    const seen = new Set<string>();
    const seenIn = new Set<string>();
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i];
      if (!inPeriod(m.at)) continue;
      const mk = `${monthOf(m.at)}|${owner}`;
      const s = li(mk);
      if (!seen.has(mk)) {
        seen.add(mk);
        s.chats += 1;
        if (monthOf(c.firstAt) === monthOf(m.at)) s.newChats += 1;
      }
      if (m.direction === "in") {
        s.msgIn += 1;
        if (!seenIn.has(mk)) {
          seenIn.add(mk);
          s.chatsIn += 1;
        }
        // Начало серии входящих: до него было наше сообщение или ничего.
        if (i === 0 || msgs[i - 1].direction === "out") {
          s.series += 1;
          const next = msgs.slice(i + 1).find((x) => x.direction === "out");
          const mins = next ? (Date.parse(next.at) - Date.parse(m.at)) / 60000 : null;
          if (mins !== null && mins <= 24 * 60) {
            s.answered += 1;
            s.minutes.push(Math.round(mins));
            if (mins <= 60) s.within1h += 1;
            if (logKind.get(next!.messageId) === "auto") s.answeredByAi += 1;
          } else s.noAnswer += 1;
        }
      } else {
        s.msgOut += 1;
        const kind = logKind.get(m.messageId);
        if (kind === "auto") s.outAuto += 1;
        else if (kind === "nudge") s.outNudge += 1;
        else if (bcIds.has(m.messageId)) s.outBroadcast += 1;
        else s.outManual += 1;
      }
    }
  }

  const people = Array.from(new Set([...orderStats.keys(), ...touchStats.keys(), ...leadStats.keys(), ...lineStats.keys()].map((k) => k.split("|")[1]))).sort((a, b) => a.localeCompare(b, "ru"));
  const rows = months.flatMap((month) =>
    people.map((name) => {
      const k = `${month}|${name}`;
      const o = orderStats.get(k);
      const t = touchStats.get(k);
      const l = leadStats.get(k);
      const w = lineStats.get(k);
      return {
        month,
        name,
        orders: o?.orders ?? 0,
        clients: o?.clients.size ?? 0,
        newClients: o?.newClients ?? 0,
        stems: o?.stems ?? 0,
        ordersByAi: o?.byBot ?? 0,
        touches: t?.total ?? 0,
        touchedLeads: t?.leads.size ?? 0,
        touchChannels: t?.byChannel ?? {},
        callOutcomes: t?.outcomes ?? {},
        leadsCreated: l?.created ?? 0,
        leadsHanded: l?.handed ?? 0,
        analyses: l?.analyses ?? 0,
        avgScore: l?.scores.length ? Math.round(l.scores.reduce((a, b) => a + b, 0) / l.scores.length) : null,
        analysisReplyMedian: l ? median(l.reply) : null,
        chats: w?.chats ?? 0,
        chatsIn: w?.chatsIn ?? 0,
        newChats: w?.newChats ?? 0,
        msgIn: w?.msgIn ?? 0,
        msgOut: w?.msgOut ?? 0,
        outManual: w?.outManual ?? 0,
        outAuto: w?.outAuto ?? 0,
        outNudge: w?.outNudge ?? 0,
        outBroadcast: w?.outBroadcast ?? 0,
        series: w?.series ?? 0,
        answered: w?.answered ?? 0,
        answeredByAi: w?.answeredByAi ?? 0,
        within1h: w?.within1h ?? 0,
        noAnswer: w?.noAnswer ?? 0,
        replyMedianMin: w ? median(w.minutes) : null,
      };
    })
  );
  const firstByLine = Object.fromEntries(Array.from(firstMessageOfLine.entries()).map(([n, at]) => [n, localDayKey(new Date(at))]));
  writeFileSync(out, JSON.stringify({ from, to, months, lineFirstMessage: firstByLine, rows }), "utf-8");
  console.log(`Период ${from} — ${to}; месяцев ${months.length}; людей ${people.length}`);
  for (const r of rows.filter((x) => x.orders || x.touches || x.chats)) {
    console.log(`${r.month} ${r.name.padEnd(16)} заявок ${String(r.orders).padStart(4)} клиентов ${String(r.clients).padStart(4)} новых ${String(r.newClients).padStart(3)} | касаний ${String(r.touches).padStart(4)} ${JSON.stringify(r.touchChannels)} | чатов ${String(r.chats).padStart(4)} вход ${String(r.msgIn).padStart(5)} исх ${String(r.msgOut).padStart(5)} (сам ${r.outManual}, ИИ ${r.outAuto}, дожим ${r.outNudge}, рассылка ${r.outBroadcast}) | ответ ${r.replyMedianMin ?? "—"} мин, без ответа ${r.noAnswer} из ${r.series} | оценка ${r.avgScore ?? "—"} (${r.analyses})`);
  }
  console.log("Первое сообщение по номерам:", JSON.stringify(firstByLine));
}

main().catch((e) => {
  console.error("Не получилось:", e instanceof Error ? e.message : e);
  process.exit(1);
});
