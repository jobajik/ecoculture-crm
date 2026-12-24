import { FLOWER_TYPES, ROLES, SHEET_TABS } from "./constants";

const FLOWER_ORDER: string[] = [FLOWER_TYPES.ROSE, FLOWER_TYPES.EUSTOMA, FLOWER_TYPES.CHRYSANTHEMUM, FLOWER_TYPES.CHRYSANTHEMUM_RF];
import { prefetchTables } from "./sheets";
import { localDayKey } from "./timezone";
import { listOrdersWithItems } from "./repo/orders";
import { listPayments } from "./repo/payments";
import { listPointDays } from "./repo/point";
import { listBatches } from "./repo/batches";
import { getSettings } from "./repo/settings";
import { listBroadcasts, listRecipients, listWaStatuses, settingsMap } from "./repo/broadcasts";
import { listWaMessages } from "./repo/talks";
import { habitsAnalytics, habitsDigestLine } from "./habitsAnalytics";
import { saveSettings } from "./repo/settings";
import { listUsers } from "./repo/users";
import { computeBatchStorageInfo } from "./shelfLife";
import { homeFocus } from "./homeFocus";
import { nameIndex } from "./personName";
import { deliveryByMessage, waPhone } from "./broadcast";
import { sendText } from "./greenApi";
import { checkGreenChannel } from "./greenChannel";
import { DIGEST_SETTING, digestParts, digestPhones } from "./morningDigest";
import { parsePush, pushLineText, pushLines, pushSold, SALES_PUSH_SETTING } from "./salesPush";
import { getCurrentPrices } from "./repo/prices";
import { priceFor } from "./priceList";
import { stockMap as liveStockMap } from "./botKnowledge";
import { inStore } from "./officeStore";
import { isNotASale } from "./orderKind";
import { pgMode } from "./pgTables";
import { BACKUP_SETTING, backupWarning, parseBackupState } from "./backupDaily";

const SITE = () => (process.env.NEXTAUTH_URL || "https://www.crm-ecoculture.kz").replace(/\/+$/, "");

/** Сводка на сегодня из живой базы (два сообщения) — одним чтением (грабли 1.17). */
export async function buildMorningDigestParts(now: Date = new Date()): Promise<string[]> {
  await prefetchTables([
    SHEET_TABS.ORDERS,
    SHEET_TABS.ORDER_ITEMS,
    SHEET_TABS.CLIENTS,
    SHEET_TABS.PAYMENTS,
    SHEET_TABS.POINT_SALES,
    SHEET_TABS.BATCHES,
    SHEET_TABS.SETTINGS,
    SHEET_TABS.USERS,
    SHEET_TABS.PRICE_HISTORY,
  ]);
  const [orders, payments, pointDays, batches, settings, users] = await Promise.all([
    listOrdersWithItems(),
    listPayments(),
    listPointDays(),
    listBatches(),
    getSettings(),
    listUsers(),
  ]);
  const today = localDayKey(now);
  // Только склад теплицы — основной, без офиса и городов (22.12.2026, владелец: «скидывай стоки по теплице только»).
  const inStock = inStore(batches, "").filter((b) => b.quantityRemaining > 0);
  const infos = inStock.map((b) => computeBatchStorageInfo(b, settings, now));
  const expiredStems = infos.filter((i) => i.status === "critical").reduce((s, i) => s + i.batch.quantityRemaining, 0);
  // Склад по цветкам: всего и сколько из этого дольше срока хранения.
  const stockMap = new Map<string, { flowerType: string; stems: number; expired: number }>();
  for (const i of infos) {
    const row = stockMap.get(i.batch.flowerType) ?? { flowerType: i.batch.flowerType, stems: 0, expired: 0 };
    row.stems += i.batch.quantityRemaining;
    if (i.status === "critical") row.expired += i.batch.quantityRemaining;
    stockMap.set(i.batch.flowerType, row);
  }
  const stock = FLOWER_ORDER.map((t) => stockMap.get(t)).filter((x): x is NonNullable<typeof x> => !!x);
  const focus = homeFocus({
    role: ROLES.ADMIN,
    email: "",
    orders,
    todayKey: today,
    extras: { expiredStems, stockStems: inStock.reduce((s, b) => s + b.quantityRemaining, 0) },
  });
  // «Распродаём в первую очередь» — сколько живого лежит и сколько продали вчера (`salesPush.ts`).
  const push = parsePush((await settingsMap())[SALES_PUSH_SETTING]);
  let pushText: string[] = [];
  if (push.length) {
    const prices = await getCurrentPrices(today);
    const live = Array.from(liveStockMap(inStore(batches, ""), settings, now).values());
    const y = localDayKey(new Date(now.getTime() - 86_400_000));
    pushText = pushLines(push, live, (f, v, g) => priceFor(prices, f, v, g)).map(
      (l) => `${pushLineText(l)} · вчера продали ${pushSold(l, orders, y, y, (iso) => localDayKey(new Date(iso)), (o) => !isNotASale(o)).toLocaleString("ru-RU")} шт.`
    );
  }
  const parts = digestParts({
    push: pushText,
    today,
    orders,
    payments,
    pointDays,
    attention: focus?.attention ?? [],
    names: nameIndex(users),
    stock,
    dayOf: (iso) => localDayKey(new Date(iso)),
    site: SITE(),
  });
  // Рассылки постоянникам от имени менеджеров за неделю (09.11.2026, владелец: «вести аналитику по таким рассылкам»).
  try {
    await prefetchTables([SHEET_TABS.BROADCASTS, SHEET_TABS.BROADCAST_RECIPIENTS, SHEET_TABS.WA_STATUSES, SHEET_TABS.WA_MESSAGES]);
    const [broadcasts, recipients, statuses, messages] = await Promise.all([listBroadcasts(), listRecipients(), listWaStatuses(), listWaMessages({ lines: "all" })]);
    const names = nameIndex(users);
    const stats = habitsAnalytics({ broadcasts, recipients, statuses: deliveryByMessage(statuses), messages, orders, nameOf: (e: string) => (names[e] || e || "").split(/\s+/)[0] || e, today, days: 7 });
    const line = habitsDigestLine(stats);
    if (line) parts.push(`${line.replace(/^Постоянникам:/, "Постоянникам за 7 дней:")}\n${SITE()}/clients/habits`);
  } catch {
    /* сводка важнее строки аналитики */
  }
  // Накладные клиентам за вчера (02.12.2026, владелец: «каждая закрытая сделка — отправленная накладная»).
  try {
    const { listWaybills } = await import("./repo/waybills");
    const { waybillDigest } = await import("./waybill");
    const y = localDayKey(new Date(now.getTime() - 86_400_000));
    const line = waybillDigest(await listWaybills(), y, (iso) => localDayKey(new Date(iso)));
    if (line) parts.push(line);
  } catch {
    /* сводка важнее строки о накладных */
  }
  // Ночная копия данных в Google (24.12.2026): пишем, только если её НЕТ. Данные ещё в таблице — копия по-старому.
  if (pgMode()) {
    try {
      const warn = backupWarning(parseBackupState((await settingsMap())[BACKUP_SETTING]), now);
      if (warn) parts.push(warn);
    } catch {
      /* сводка важнее строки о копии */
    }
  }
  return parts;
}

/** Вся сводка одним текстом — для предпросмотра («Как выглядит», diag-digest). */
export async function buildMorningDigest(now: Date = new Date()): Promise<string> {
  return (await buildMorningDigestParts(now)).join("\n\n— — —\n\n");
}

/**
 * Отправить сводку на номера из настройки. Разовый сбой Green API —
 * одна повторная попытка через 20 секунд (функция живёт минуту).
 */
export async function sendMorningDigest(phonesOverride?: string[]): Promise<{ sent: string[]; failed: string[]; note: string }> {
  const raw = phonesOverride ?? digestPhones((await settingsMap(true))[DIGEST_SETTING]);
  const phones = raw.map(waPhone).filter(Boolean);
  if (phones.length === 0) return { sent: [], failed: [], note: "номера для сводки не указаны" };

  let channel = await checkGreenChannel();
  if (channel.action === "retry") {
    await new Promise((r) => setTimeout(r, 20_000));
    channel = await checkGreenChannel();
  }
  if (channel.action !== "ok" || !channel.cfg) return { sent: [], failed: phones, note: channel.text };

  const parts = await buildMorningDigestParts();
  const sent: string[] = [];
  const failed: string[] = [];
  for (const p of phones) {
    try {
      // Сообщения по порядку: второе уходит только после первого.
      for (const part of parts) await sendText(channel.cfg, p, part, { linkPreview: false });
      sent.push(p);
    } catch (err) {
      console.error("digest send:", err instanceof Error ? err.message : err);
      failed.push(p);
    }
  }
  return { sent, failed, note: failed.length ? "не на все номера ушло" : "" };
}

/** Настройка с последним запуском сводки: «когда · откуда · что вышло». */
export const DIGEST_LAST_RUN = "DigestLastRun";

/**
 * Записать, что сводка запускалась, — иначе на вопрос «почему не пришла в 9:00»
 * ответить нечем: расписание Vercel следов в таблице не оставляет (01.10 так и
 * было). Запись не должна ронять отправку.
 */
export async function recordDigestRun(source: "расписание" | "вручную" | "кнопка", result: string): Promise<void> {
  try {
    const when = new Date().toLocaleString("ru-RU", { timeZone: "Asia/Almaty" });
    await saveSettings({ [DIGEST_LAST_RUN]: `${when} · ${source} · ${result}`.slice(0, 300) });
  } catch (err) {
    console.error("digest last run:", err instanceof Error ? err.message : err);
  }
}

export function digestResultText(r: { sent: string[]; failed: string[]; note: string }): string {
  if (r.sent.length && !r.failed.length) return `ушло на ${r.sent.length} ном.`;
  if (r.sent.length) return `ушло на ${r.sent.length}, не ушло на ${r.failed.length}`;
  return `не ушло: ${r.note || "ошибка"}`;
}
