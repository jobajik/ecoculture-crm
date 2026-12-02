import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Вся клиентская база одной выгрузкой для разбора (02.12.2026, владелец: «определить и классифицировать их всех — по
 * менеджерам, по городам обращения и прочее, очень детальный анализ; тех, кто точно ничего не возьмёт, — в отдельный
 * список»). НИЧЕГО НЕ МЕНЯЕТ. Одна запись на человека (номер) — та же, что на экране «База» (`loadBase`), плюс всё, по
 * чему можно судить о человеке: заказы (сколько, когда, на сколько, какой цветок, долг), переписка (сколько писал он и
 * мы, когда, последняя его фраза), касания и итоги звонков, рассылки и дошли ли они, решение ИИ по переписке, откуда
 * пришёл. Файл — личные данные клиентов: пишется только в `_private`, в репозиторий и в журнал задания не идёт.
 *
 *   npx tsx scripts/base-dump.ts <файл.json>
 */
import { writeFileSync } from "node:fs";
import { loadBase } from "../src/lib/baseRunner";
import { listLeadTouches } from "../src/lib/repo/leads";
import { listOrdersWithItems } from "../src/lib/repo/orders";
import { listLeadAnalyses, listWaMessages } from "../src/lib/repo/talks";
import { listRecipients, listWaStatuses } from "../src/lib/repo/broadcasts";
import { deliveryByMessage, waPhone } from "../src/lib/broadcast";
import { latestByLead } from "../src/lib/talkAnalysis";
import { phoneKey } from "../src/lib/leads";
import { isNotASale } from "../src/lib/orderKind";
import { looksLikeRefusal } from "../src/lib/clientRefusal";
import { messageText } from "../src/lib/whatsapp";
import { ORDER_STATUSES, getFarmFor } from "../src/lib/constants";
import { localDayKey } from "../src/lib/timezone";

const day = (iso: string) => (iso ? localDayKey(new Date(iso)) : "");

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("Укажите файл для выгрузки");
  const base = await loadBase({ fresh: true });
  const [touches, orders, messages, analyses, recipients, statuses] = await Promise.all([
    listLeadTouches(),
    listOrdersWithItems(),
    listWaMessages({ lines: "all" }),
    listLeadAnalyses(),
    listRecipients().catch(() => []),
    listWaStatuses().catch(() => []),
  ]);
  const leadById = new Map(base.leads.map((l) => [l.leadId, l]));
  const cardById = new Map(base.clients.map((c) => [c.clientId, c]));
  const touchesByLead = new Map<string, typeof touches>();
  for (const t of touches) touchesByLead.set(t.leadId, [...(touchesByLead.get(t.leadId) ?? []), t]);
  const latest = latestByLead(analyses);
  const delivery = deliveryByMessage(statuses);

  // Переписка по номеру.
  type Chat = { in: number; out: number; first: string; lastIn: string; lastOut: string; inDays: Set<string>; in30: number; in90: number; outAfterIn: number; voice: number; refusals: number; lastInText: string };
  const chats = new Map<string, Chat>();
  const now = Date.now();
  for (const m of messages.slice().sort((a, b) => (a.at < b.at ? -1 : 1))) {
    const k = phoneKey(m.phone);
    if (!k) continue;
    const c = chats.get(k) ?? { in: 0, out: 0, first: m.at, lastIn: "", lastOut: "", inDays: new Set<string>(), in30: 0, in90: 0, outAfterIn: 0, voice: 0, refusals: 0, lastInText: "" };
    chats.set(k, c);
    if (m.direction === "in") {
      c.in++;
      c.lastIn = m.at;
      c.inDays.add(day(m.at));
      c.outAfterIn = 0;
      const age = (now - Date.parse(m.at)) / 86400000;
      if (age <= 30) c.in30++;
      if (age <= 90) c.in90++;
      if (m.type === "voice") c.voice++;
      const text = messageText({ type: m.type || "text", text: m.text });
      if (looksLikeRefusal(text)) c.refusals++;
      if (text.trim()) c.lastInText = text.replace(/\s+/g, " ").slice(0, 160);
    } else {
      c.out++;
      c.lastOut = m.at;
      c.outAfterIn++;
    }
  }
  // Рассылки по номеру: сколько ушло и дошло ли.
  type Bc = { sent: number; delivered: number; read: number; error: number; last: string };
  const bcs = new Map<string, Bc>();
  for (const r of recipients) {
    if (r.status !== "sent" && r.status !== "error") continue;
    const k = phoneKey(r.phone);
    if (!k) continue;
    const b = bcs.get(k) ?? { sent: 0, delivered: 0, read: 0, error: 0, last: "" };
    bcs.set(k, b);
    if (r.status === "error") b.error++;
    else {
      b.sent++;
      if (r.sentAt > b.last) b.last = r.sentAt;
      const d = r.messageId ? delivery.get(r.messageId) : undefined;
      if (d?.status === "read") { b.read++; b.delivered++; } else if (d?.status === "delivered") b.delivered++;
      else if (d?.status === "error") b.error++;
    }
  }
  // Заказы по карточке и по номеру.
  const sales = orders.filter((o) => o.status !== ORDER_STATUSES.CANCELLED && !isNotASale(o) && !(o.retail || "").trim() && o.createdAt);
  const today = base.today;
  const ago = (d: string) => (d ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86400000) : null);

  const rows = base.entries.map((e, i) => {
    const mine = sales.filter((o) => (o.clientId && e.clientIds.includes(o.clientId)) || (phoneKey(o.clientPhone) && phoneKey(o.clientPhone) === e.key));
    const days = mine.map((o) => day(o.createdAt)).sort();
    const byFlower: Record<string, number> = {};
    let debt = 0;
    for (const o of mine) {
      debt += Math.max(0, (o.totalAmount || 0) - (o.paidAmount || 0));
      for (const it of o.items) { const f = it.flowerType === "chrysanthemum_rf" ? "chrysanthemum" : it.flowerType; byFlower[f] = (byFlower[f] ?? 0) + it.quantity * it.unitPrice; }
    }
    const farms = Array.from(new Set(mine.flatMap((o) => o.items.map((it) => getFarmFor(it.flowerType) ?? ""))).values()).filter(Boolean);
    const sum = (from: number) => mine.filter((o) => (ago(day(o.createdAt)) ?? 9999) <= from).reduce((s, o) => s + (o.totalAmount || 0), 0);
    const cnt = (from: number) => mine.filter((o) => (ago(day(o.createdAt)) ?? 9999) <= from).length;
    const gaps = days.slice(1).map((d, k) => (Date.parse(d) - Date.parse(days[k])) / 86400000).filter((g) => g > 0).sort((a, b) => a - b);
    const leads = e.leadIds.map((id) => leadById.get(id)).filter((l): l is NonNullable<typeof l> => !!l);
    const cards = e.clientIds.map((id) => cardById.get(id)).filter((c): c is NonNullable<typeof c> => !!c);
    const lead = leads[0];
    const card = cards[0];
    const tt = leads.flatMap((l) => touchesByLead.get(l.leadId) ?? []);
    const outcomes: Record<string, number> = {};
    for (const t of tt) if (t.outcome) outcomes[t.outcome] = (outcomes[t.outcome] ?? 0) + 1;
    const an = leads.map((l) => latest.get(l.leadId)).find(Boolean);
    const chat = chats.get(e.key);
    const bc = bcs.get(e.key);
    const digits = (e.phone || "").replace(/\D/g, "");
    return {
      n: i + 1,
      kind: e.kind,
      cls: e.cls,
      priority: e.priority,
      priorityWhy: e.priorityWhy,
      name: e.name,
      city: e.city,
      tail: digits.slice(-4),
      phoneKind: !digits ? "none" : !waPhone(e.phone) ? "landline_or_bad" : digits.startsWith("77") || digits.startsWith("87") ? "kz_mobile" : digits.startsWith("79") || digits.startsWith("89") ? "ru_mobile" : digits.startsWith("996") ? "kg" : digits.startsWith("998") ? "uz" : "other",
      owner: e.owner ? base.nameOf(e.owner) : "",
      ownerState: e.ownerState,
      ownerFrom: e.ownerFrom,
      pool: e.pool,
      moveTo: e.moveTo ? base.nameOf(e.moveTo) : "",
      soldBy: e.soldBy ? base.nameOf(e.soldBy) : "",
      chatWith: e.chatWith ? base.nameOf(e.chatWith) : "",
      lines: e.lines.map((l) => base.lineName(l)),
      waiting: e.waiting,
      optOut: e.optOut,
      off: e.off,
      duplicates: e.duplicates,
      callBase: e.callBase,
      fromAds: e.fromAds,
      // карточка и лид
      clientType: card?.clientType || lead?.clientType || "",
      source: card?.source || lead?.source || "",
      cardCreated: card ? day(card.createdAt) : "",
      payMethod: card?.paymentMethod || "",
      payTerms: card?.paymentTerms || "",
      leadCreated: lead ? day(lead.createdAt) : "",
      stage: lead?.stage || "",
      lostReason: lead?.lostReason || "",
      campaign: lead?.campaign || "",
      segment: lead?.segment || "",
      firstSeenAt: lead?.firstSeenAt || "",
      pastOrders: lead?.pastOrders || 0,
      history: (lead?.history || "").slice(0, 200),
      nextTouchAt: lead?.nextTouchAt || "",
      handedOver: !!lead?.handedOverAt,
      // заказы
      orders: mine.length,
      revenue: Math.round(mine.reduce((s, o) => s + (o.totalAmount || 0), 0)),
      firstOrder: days[0] || "",
      lastOrder: days[days.length - 1] || "",
      daysSinceOrder: ago(days[days.length - 1] || ""),
      orders30: cnt(30),
      orders90: cnt(90),
      revenue30: Math.round(sum(30)),
      revenue90: Math.round(sum(90)),
      medianGap: gaps.length ? gaps[Math.floor(gaps.length / 2)] : null,
      debt: Math.round(debt),
      byFlower,
      farms,
      // переписка
      msgIn: chat?.in ?? 0,
      msgOut: chat?.out ?? 0,
      inDays: chat?.inDays.size ?? 0,
      in30: chat?.in30 ?? 0,
      in90: chat?.in90 ?? 0,
      firstMsg: chat ? day(chat.first) : "",
      lastIn: chat?.lastIn ? day(chat.lastIn) : "",
      lastOut: chat?.lastOut ? day(chat.lastOut) : "",
      daysSinceIn: chat?.lastIn ? ago(day(chat.lastIn)) : null,
      outAfterIn: chat?.outAfterIn ?? 0,
      voiceIn: chat?.voice ?? 0,
      refusals: chat?.refusals ?? 0,
      lastInText: chat?.lastInText ?? "",
      lastInRefusal: looksLikeRefusal(chat?.lastInText ?? ""),
      // касания и звонки
      touches: tt.length,
      lastTouch: tt.length ? day(tt.map((t) => t.createdAt).sort().pop() || "") : "",
      outcomes,
      // рассылки
      bcSent: bc?.sent ?? 0,
      bcDelivered: bc?.delivered ?? 0,
      bcRead: bc?.read ?? 0,
      bcError: bc?.error ?? 0,
      bcLast: bc?.last ? day(bc.last) : "",
      // ИИ
      aiDecision: an?.decision || "",
      aiTemp: an?.temperature || "",
      aiLost: an?.lostReason || "",
    };
  });
  writeFileSync(out, JSON.stringify({ today, people: rows.length, outside: base.outside, rows }), "utf-8");
  console.log(`Выгружено людей: ${rows.length} · карточек ${base.clients.length} · лидов ${base.leads.length} · сообщений ${messages.length} · заявок-продаж ${sales.length}`);
}

main().catch((e) => {
  console.error("Не получилось:", e instanceof Error ? e.message : e);
  process.exit(1);
});
