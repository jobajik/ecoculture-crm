import { ORDER_STATUSES, ROLES, SHEET_TABS } from "./constants";
import { prefetchTables } from "./sheets";
import { waPhone } from "./broadcast";
import { checkGreenChannel } from "./greenChannel";
import { getInstanceState, greenLeadsConfig, sendText } from "./greenApi";
import { phoneKey } from "./leads";
import { ourPhoneKeys } from "./lineNotify";
import { DIGEST_SETTING, digestPhones } from "./morningDigest";
import { chatJson, openAiConfigured } from "./openai";
import { isNotASale } from "./orderKind";
import { nameIndex } from "./personName";
import { settingsMap } from "./repo/broadcasts";
import { listClients } from "./repo/clients";
import { listLeads } from "./repo/leads";
import { listOrdersWithItems } from "./repo/orders";
import { saveSettings } from "./repo/settings";
import { listWaMessages } from "./repo/talks";
import { listUsers } from "./repo/users";
import { listAssistantLog } from "./repo/waLines";
import {
  buildZemfiraDay,
  NOTES_SCHEMA,
  notesPrompt,
  parseNotes,
  zemfiraParts,
  zemfiraWindow,
  ZEMFIRA_LAST_RUN,
  ZEMFIRA_PHONES_SETTING,
  type ChatNote,
  type DayChat,
} from "./zemfiraDay";

const SITE = () => (process.env.NEXTAUTH_URL || "https://www.crm-ecoculture.kz").replace(/\/+$/, "");
/** Чатов в одном запросе к ИИ: пачки идут разом и укладываются в минуту функции. */
const NOTES_CHUNK = 10;

/** Прочитать чаты ИИ. Пачка не удалась — эти люди останутся в отчёте своими словами, отчёт уходит всё равно. */
async function readChats(chats: DayChat[]): Promise<ChatNote[]> {
  if (!chats.length || !openAiConfigured()) return [];
  const chunks: DayChat[][] = [];
  for (let i = 0; i < chats.length; i += NOTES_CHUNK) chunks.push(chats.slice(i, i + NOTES_CHUNK));
  const got = await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const { system, user } = notesPrompt(chunk);
        const { data } = await chatJson(system, user, "zemfira_day", NOTES_SCHEMA, { fast: true, timeoutMs: 30000 });
        return parseNotes(data, chunk);
      } catch (err) {
        console.error("zemfira day notes:", err instanceof Error ? err.message : err);
        return [];
      }
    })
  );
  return got.flat();
}

/** Отчёт сообщениями. `closed` — закончившиеся сутки (расписание), иначе — с прошлых 20:00 до сейчас (кнопка). */
export async function buildZemfiraReport(closed: boolean, now: Date = new Date()): Promise<string[]> {
  await prefetchTables([
    SHEET_TABS.WA_MESSAGES,
    SHEET_TABS.LEADS,
    SHEET_TABS.CLIENTS,
    SHEET_TABS.ORDERS,
    SHEET_TABS.ORDER_ITEMS,
    SHEET_TABS.ASSISTANT_LOG,
    SHEET_TABS.SETTINGS,
    SHEET_TABS.USERS,
  ]);
  const [messages, leads, clients, orders, log, users, map] = await Promise.all([
    listWaMessages({ lines: "all" }),
    listLeads(),
    listClients(),
    listOrdersWithItems(),
    listAssistantLog(),
    listUsers(),
    settingsMap(),
  ]);
  const cfg = greenLeadsConfig();
  // Не ответил Green API — о состоянии номера молчим, а не пугаем «отключён».
  const [staff, state] = await Promise.all([ourPhoneKeys(map), cfg ? getInstanceState(cfg).catch(() => "") : Promise.resolve("")]);
  // Второй телефон самой Земфиры (лид «Земфира (7707…)»): шлёт себе фото и заметки — не клиент.
  const own = new Set(users.filter((u) => u.role === ROLES.LEADGEN && u.name.trim()).map((u) => u.name.trim().toLowerCase()));
  for (const l of leads) if (/\(\+?\d{10,}\)\s*$/.test(l.name) && own.has(l.name.replace(/\(.*$/, "").trim().toLowerCase())) staff.add(phoneKey(l.phone));
  const day = buildZemfiraDay({
    messages,
    leads,
    clients: clients.map((c) => ({ phoneKeys: [phoneKey(c.phone), phoneKey(c.messenger)].filter(Boolean), name: c.name })),
    orders: orders.filter((o) => o.status !== ORDER_STATUSES.CANCELLED && !isNotASale(o)),
    autoIds: new Set(log.filter((r) => r.messageId && (r.kind === "auto" || r.kind === "nudge")).map((r) => r.messageId)),
    staff,
    names: nameIndex(users),
    window: zemfiraWindow(now, closed),
  });
  return zemfiraParts(day, await readChats(day.chats), { site: SITE(), lineOff: state === "notAuthorized" });
}

/** Кому: своя настройка, а пока её нет — те же, кому утренняя сводка (владелец и Данияр). */
export function zemfiraPhones(map: Record<string, string>): string[] {
  const own = map[ZEMFIRA_PHONES_SETTING];
  return digestPhones(own === undefined ? map[DIGEST_SETTING] : own).map(waPhone).filter(Boolean);
}

export async function sendZemfiraReport(closed: boolean): Promise<{ sent: string[]; failed: string[]; note: string }> {
  const phones = zemfiraPhones(await settingsMap(true));
  if (!phones.length) return { sent: [], failed: [], note: "номера не указаны" };
  let channel = await checkGreenChannel();
  if (channel.action === "retry") {
    await new Promise((r) => setTimeout(r, 8000));
    channel = await checkGreenChannel();
  }
  if (channel.action !== "ok" || !channel.cfg) return { sent: [], failed: phones, note: channel.text };
  const parts = await buildZemfiraReport(closed);
  const sent: string[] = [];
  const failed: string[] = [];
  for (const p of phones) {
    try {
      for (const part of parts) await sendText(channel.cfg, p, part, { linkPreview: false });
      sent.push(p);
    } catch (err) {
      console.error("zemfira report send:", err instanceof Error ? err.message : err);
      failed.push(p);
    }
  }
  return { sent, failed, note: failed.length ? "не на все номера ушло" : "" };
}

export async function recordZemfiraRun(source: "расписание" | "вручную" | "кнопка", result: string): Promise<void> {
  try {
    const when = new Date().toLocaleString("ru-RU", { timeZone: "Asia/Almaty" });
    await saveSettings({ [ZEMFIRA_LAST_RUN]: `${when} · ${source} · ${result}`.slice(0, 300) });
  } catch (err) {
    console.error("zemfira last run:", err instanceof Error ? err.message : err);
  }
}
