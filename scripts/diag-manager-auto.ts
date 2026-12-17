/*
 * Что автоматика писала от имени менеджера и его клиентам (17.12.2026, владелец: «почему Нуркадыр говорит, что ты всё
 * ещё спамишь от бота?»). Режим помощника на номере — только про ответы ИИ; рассылки автопилота, дожим и напоминания
 * идут своими путями, и по одному режиму не видно, что реально уходит. Только чтение.
 *
 *   npx tsx scripts/diag-manager-auto.ts <json> [дней=5]      json: {"name":"Нуркадыр"}
 *
 * Печатает: номера менеджера и их режим; что ушло С ЕГО НОМЕРА не с телефона (помощник, дожим, рассылки — по видам и
 * дням, с названиями рассылок); что ушло ЕГО КЛИЕНТАМ И ЛИДАМ с других номеров рассылками и ботом; профиль и настройки
 * автопилота. Почты не печатаются, номера — хвостом.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { prefetchTables, SHEET_TABS } from "../src/lib/sheets";
import { listWaMessages } from "../src/lib/repo/talks";
import { listLeads } from "../src/lib/repo/leads";
import { listClients } from "../src/lib/repo/clients";
import { listUsers } from "../src/lib/repo/users";
import { listAssistantLog, listWaLines } from "../src/lib/repo/waLines";
import { listBroadcasts, listRecipients, settingsMap } from "../src/lib/repo/broadcasts";
import { phoneKey } from "../src/lib/leads";
import { messageText } from "../src/lib/whatsapp";
import { AUTO_RULES, AUTO_RULE_LABELS, AUTO_SETTING, parseAutoConfig } from "../src/lib/autoBroadcast";
import { MANAGER_PROFILES_SETTING } from "../src/lib/managerProfile";
import { localDayKey } from "../src/lib/timezone";

const norm = (s: string | null | undefined) => (s || "").toLowerCase().replace(/ё/g, "е").trim();
const tail = (p: string) => `…${String(p || "").replace(/\D/g, "").slice(-4)}`;
const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

async function main() {
  const file = process.argv[2];
  const days = Math.min(30, Math.max(1, Number(process.argv[3]) || 5));
  if (!file) throw new Error("Укажите файл JSON с именем менеджера");
  const word = norm((JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as { name?: string }).name);
  await prefetchTables([SHEET_TABS.USERS, SHEET_TABS.CLIENTS, SHEET_TABS.LEADS, SHEET_TABS.WA_MESSAGES, SHEET_TABS.SETTINGS, SHEET_TABS.BROADCASTS, SHEET_TABS.BROADCAST_RECIPIENTS]);
  const [users, clients, leads, messages, lines, log, broadcasts, recipients, map] = await Promise.all([listUsers(), listClients(), listLeads(), listWaMessages({ lines: "all" }), listWaLines(), listAssistantLog(), listBroadcasts(), listRecipients(), settingsMap()]);
  const hit = users.filter((u) => word.length >= 3 && norm(u.name).includes(word));
  if (hit.length !== 1) throw new Error(`По имени нашлось ${hit.length}: ${hit.map((u) => u.name).join(", ") || "никого"}`);
  const me = norm(hit[0].email);
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const day = (iso: string) => localDayKey(new Date(iso)).slice(5);
  const mine = lines.filter((l) => norm(l.managerEmail) === me);
  const myCodes = new Set(mine.map((l) => l.code));
  const lineName = (code: string) => (code === "" ? "основной" : code === "leads" ? "номер Земфиры" : myCodes.has(code) ? `номер ${hit[0].name}` : `номер ${users.find((u) => norm(u.email) === norm(lines.find((l) => l.code === code)?.managerEmail))?.name ?? "другого менеджера"}`);
  console.log(`Менеджер: ${hit[0].name}${hit[0].active ? "" : " (выключен)"} · за ${days} дн.`);
  console.log(`Номера: ${mine.map((l) => `${tail(l.phone)} · режим помощника «${l.assistant}» · ${l.active ? "включён" : "выключен"} · состояние ${l.state || "?"}`).join("; ") || "своего номера нет"}`);
  const profiles = JSON.parse(map[MANAGER_PROFILES_SETTING] || "{}") as Record<string, Record<string, unknown>>;
  const profile = Object.entries(profiles).find(([k]) => norm(k) === me)?.[1] ?? {};
  console.log(`Профиль: ${Object.entries(profile).map(([k, v]) => `${k}=${typeof v === "object" ? "…" : String(v)}`).join(", ") || "пусто"}`);
  const auto = parseAutoConfig(map[AUTO_SETTING]);
  console.log(`Автопилот рассылок: ${AUTO_RULES.map((r) => `${AUTO_RULE_LABELS[r]} — ${auto.rules[r] ? "вкл" : "выкл"}`).join("; ")}`);

  const bcById = new Map(broadcasts.map((b) => [b.broadcastId, b]));
  const recByMsg = new Map(recipients.filter((r) => r.messageId).map((r) => [r.messageId, r]));
  const logByMsg = new Map(log.filter((r) => r.messageId).map((r) => [r.messageId, r]));
  const kindOf = (m: { messageId: string; source?: string }) => {
    const rec = recByMsg.get(m.messageId);
    if (rec) {
      const b = bcById.get(rec.broadcastId);
      return `рассылка «${(b?.title || rec.broadcastId).slice(0, 50)}» (${b?.createdByEmail && norm(b.createdByEmail) === me ? "завёл сам" : b?.createdByEmail?.includes("@") ? "завёл сотрудник" : b?.createdByEmail || "автор не указан"})`;
    }
    const l = logByMsg.get(m.messageId);
    if (l) return l.kind === "auto" ? "ИИ-помощник (ответ)" : l.kind === "nudge" ? "дожим молчащего" : l.kind === "crm" ? "отправлено из CRM человеком" : `журнал: ${l.kind}`;
    return m.source === "assistant" ? "ИИ-помощник" : m.source === "crm" ? "из CRM" : "";
  };

  // --- С его номера
  const out = messages.filter((m) => myCodes.has(m.line || "") && m.direction === "out" && m.at >= since);
  const byKind = new Map<string, number>();
  const byDay = new Map<string, number>();
  const samples = new Map<string, string>();
  let fromPhone = 0;
  for (const m of out) {
    const k = kindOf(m);
    if (!k) { fromPhone++; continue; }
    inc(byKind, k);
    inc(byDay, `${day(m.at)} · ${k}`);
    if (!samples.has(k)) samples.set(k, `${m.at.slice(0, 16)} → ${tail(m.phone)}: ${messageText(m).replace(/\s+/g, " ").slice(0, 220)}`);
  }
  console.log(`\nС ЕГО НОМЕРА ушло: ${out.length}, из них с телефона (сам) — ${fromPhone}, не с телефона — ${out.length - fromPhone}`);
  for (const [k, n] of Array.from(byKind.entries()).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)} · ${k}\n         пример: ${samples.get(k)}`);
  console.log("  по дням:");
  for (const [k, n] of Array.from(byDay.entries()).sort()) console.log(`    ${k}: ${n}`);

  // --- Его клиентам и лидам с других номеров
  const myKeys = new Set<string>();
  for (const c of clients) if (norm(c.managerEmail) === me) for (const p of [c.phone, c.messenger]) if (phoneKey(p)) myKeys.add(phoneKey(p));
  for (const l of leads) if (norm(l.managerEmail) === me && phoneKey(l.phone)) myKeys.add(phoneKey(l.phone));
  const toMine = messages.filter((m) => !myCodes.has(m.line || "") && m.direction === "out" && m.at >= since && myKeys.has(phoneKey(m.phone)));
  const other = new Map<string, number>();
  const otherSample = new Map<string, string>();
  let plain = 0;
  for (const m of toMine) {
    const k = kindOf(m);
    if (!k && (m.line || "") !== "") { plain++; continue; }
    const label = `${lineName(m.line || "")} · ${k || "бот основного номера или сотрудник с телефона"}`;
    inc(other, label);
    if (!otherSample.has(label)) otherSample.set(label, `${m.at.slice(0, 16)} → ${tail(m.phone)}: ${messageText(m).replace(/\s+/g, " ").slice(0, 220)}`);
  }
  console.log(`\nЕГО КЛИЕНТАМ И ЛИДАМ (${myKeys.size} номеров) с других номеров ушло: ${toMine.length}${plain ? `, из них переписка других менеджеров с телефона — ${plain}` : ""}`);
  for (const [k, n] of Array.from(other.entries()).sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)} · ${k}\n         пример: ${otherSample.get(k)}`);

  // --- Что стоит в очереди на отправку прямо сейчас
  const queued = recipients.filter((r) => r.status === "queued" && (myKeys.has(phoneKey(r.phone)) || myCodes.has(bcById.get(r.broadcastId)?.line || "~")));
  const q = new Map<string, number>();
  for (const r of queued) inc(q, `«${(bcById.get(r.broadcastId)?.title || r.broadcastId).slice(0, 50)}» · ${lineName(bcById.get(r.broadcastId)?.line || "")} · статус рассылки ${bcById.get(r.broadcastId)?.status}`);
  console.log(`\nВ очереди на отправку сейчас (с его номера или его людям): ${queued.length}`);
  for (const [k, n] of Array.from(q.entries())) console.log(`  ${String(n).padStart(4)} · ${k}`);
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
