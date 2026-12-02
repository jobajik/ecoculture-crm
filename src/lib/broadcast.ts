import { guessCity, phoneKey } from "./leads";
import type { WaMessage } from "./types";
import { EMPTY_BOT_ORDER, parseBotOrder, type BotOrderDraft } from "./botOrder";

// ---------------------------------------------------------------------------
// Рассылки WhatsApp через Green API и бот-автоответчик — чистые правила.
//
// Владелец: «включить бота по рассылке для наших клиентов через WhatsApp,
// чтобы у меня был такой интерфейс». Его решения: канал — Green API (обычный
// WhatsApp по QR, тот же рабочий номер, что и переписка; Wazzup он сначала
// выбрал, потом передумал); кому — клиенты, лиды и выбор вручную;
// что — текст с именем, картинка или прайс, ответы — менеджеру, автоответ ботом;
// запускают только админ и РОП.
//
// Главный риск обычного WhatsApp — блокировка номера за массовую отправку.
// Отсюда правила ниже: пауза между сообщениями случайная (как у человека),
// дневной предел, имя в тексте (одинаковые сообщения — признак спама),
// «ответьте СТОП» и отписка, которая уважается во всех следующих рассылках.
//
// Здесь только чистые функции — их зовут страницы, действия, вебхук и
// проверка `scripts/check-broadcasts.ts`. Модуль без googleapis (грабли 1.8).
// ---------------------------------------------------------------------------

// Осторожная отправка (04.10.2026: номер заблокировали после рассылок по 50 за раз; владелец: «давай
// теперь аккуратнее»). Его выбор — разогрев номера, сначала «тёплые», дожим — два касания.

/** Пауза между сообщениями рассылки, секунды: случайно в этих пределах (было 25–50). */
export const SEND_GAP_MIN_SECONDS = 60;
export const SEND_GAP_MAX_SECONDS = 150;
/** После каждых стольких сообщений за день — перерыв подольше, секунды. */
export const BREAK_EVERY = 10;
export const BREAK_MIN_SECONDS = 600;
export const BREAK_MAX_SECONDS = 1200;
/** Не больше стольких сообщений рассылок за любой час. */
export const HOURLY_LIMIT = 15;
/** Рассылки уходят только днём по Алматы: [с, до). */
export const SEND_FROM_HOUR = 10;
export const SEND_TO_HOUR = 19;
/** Темп рассылки: паузы, перерыв после каждых N, предел в час. */
export interface SendPace {
  gapMin: number;
  gapMax: number;
  breakEvery: number;
  breakMin: number;
  breakMax: number;
  hourly: number;
}
/** Рабочий номер — после двух блокировок, осторожно. */
export const MAIN_PACE: SendPace = { gapMin: 60, gapMax: 150, breakEvery: 10, breakMin: 600, breakMax: 1200, hourly: 15 };
/**
 * Номер Земфиры (15.10.2026, владелец: «клиенты сами писали на этот номер — можем ли увеличить частоту?»):
 * получатели — её же собеседники, с этого номера массово не слали, поэтому чаще, но не залпом:
 * 40–90 с, после каждых 20 — перерыв 5–10 мин, не больше 30 в час.
 */
export const LEADS_PACE: SendPace = { gapMin: 40, gapMax: 90, breakEvery: 20, breakMin: 300, breakMax: 600, hourly: 30 };
/** Предел в сутки для номера Земфиры (настройка `BroadcastLeadsDailyLimit`, не больше `MAX_DAILY_LIMIT`). */
export const LEADS_DEFAULT_DAILY_LIMIT = 100;
export const LEADS_LINE = "leads";
/**
 * Номер менеджера (16.10.2026): новый номер, рассылки с него ещё не было — осторожно: 60–120 с, перерыв
 * 10–15 мин после каждых 10, не больше 20 в час. Предел в сутки — `BroadcastManagerDailyLimit` (по умолчанию 50).
 */
export const MANAGER_PACE: SendPace = { gapMin: 60, gapMax: 120, breakEvery: 10, breakMin: 600, breakMax: 900, hourly: 20 };
export const MANAGER_DEFAULT_DAILY_LIMIT = 50;
export const paceFor = (line: string | undefined): SendPace =>
  line === LEADS_LINE ? LEADS_PACE : (line || "").startsWith("m-") ? MANAGER_PACE : MAIN_PACE;

/** Тем, кто ни разу нам не писал, — не больше стольких в день: «холодные» чаще жалуются. */
export const COLD_DAILY_LIMIT = 10;
/**
 * В дни разогрева (10.10.2026, после второй блокировки за неделю; владелец: «да, давай так») «тёплые» — только те,
 * кто сам писал нам в WhatsApp: из 51 сообщения покупателям прочитали 2 — номер у них не сохранён, и для WhatsApp
 * это признак спама. Остальным — не больше этого в день. После разогрева — снова как раньше (`warmthRules`).
 * 13.10.2026 владелец поднял с 5 до 10: «тёплые» в рассылке кончились, а 34 холодным по 5 в день — неделя.
 */
export const WARMUP_COLD_DAILY_LIMIT = 10;
/** Разогрев после блокировки: до какого дня (включительно) какой предел в сутки. Дальше — настройка. */
export const WARMUP_STEPS: { untilDay: number; limit: number }[] = [
  { untilDay: 2, limit: 20 },
  { untilDay: 4, limit: 35 },
  { untilDay: 7, limit: 50 },
];
/** Сколько сообщений рассылок в сутки по умолчанию (меняется в настройках) и потолок настройки. */
export const DEFAULT_DAILY_LIMIT = 80;
export const MAX_DAILY_LIMIT = 150;
/** Сколько получателей в одной рассылке — больше разбивайте на несколько. */
export const MAX_RECIPIENTS = 3000;
/** Предел текста сообщения WhatsApp держим с большим запасом. */
export const MAX_TEXT = 4000;

export const OPT_OUT_LINE = "Чтобы не получать такие сообщения, ответьте СТОП.";

export const BROADCAST_STATUSES = {
  DRAFT: "draft",
  SENDING: "sending",
  PAUSED: "paused",
  DONE: "done",
  CANCELLED: "cancelled",
} as const;

export const BROADCAST_STATUS_LABELS: Record<string, string> = {
  draft: "Черновик",
  sending: "Идёт отправка",
  paused: "На паузе",
  done: "Отправлена",
  cancelled: "Остановлена",
};

/** Состояние получателя в нашей таблице. Доставлено / прочитано — из WaStatuses. */
export const RECIPIENT_STATUSES = {
  QUEUED: "queued",
  SENT: "sent",
  ERROR: "error",
  SKIPPED: "skipped",
} as const;

// --- Номер ------------------------------------------------------------------

/**
 * Номер для WhatsApp цифрами с кодом страны: «8 701 555 20 30» → «77015552030».
 * Казахстанские городские (71x, 72x) — пусто: WhatsApp на них не бывает, а
 * отправка «в никуда» портит репутацию номера.
 */
export function waPhone(raw: string | null | undefined): string {
  const d = String(raw || "").replace(/\D/g, "");
  let ten = "";
  if (d.length === 11 && (d[0] === "7" || d[0] === "8")) ten = d.slice(1);
  else if (d.length === 10) ten = d;
  else if (d.length >= 11 && d.length <= 13 && d[0] !== "7" && d[0] !== "8") return d; // чужая страна: как есть
  if (!ten) return "";
  if (ten[0] === "7" && !/^7[03-9]/.test(ten)) return "";
  if (ten[0] === "7") return `7${ten}`;
  // Российские и прочие мобильные на +7: 9xx.
  if (ten[0] === "9") return `7${ten}`;
  return "";
}

// --- Текст ------------------------------------------------------------------

/** Имя для обращения: контактное лицо, иначе название. «Без имени» — пусто. */
export function greetingName(contactPerson: string, name: string): string {
  // «ИП Жанибекова» → «Жанибекова»: форма собственности в обращении звучит как в налоговой.
  const pick = ((contactPerson || "").trim() || (name || "").trim())
    .replace(/^(ИП|ТОО|ООО|АО|ЧП)\s+/i, "")
    .replace(/["«»“”]/g, "")
    .trim();
  if (!pick || /^без имени$/i.test(pick)) return "";
  // «19», «8», «44» — Земфира нумерует лиды с рекламы; «Здравствуйте, 19!» ушло в рассылке 20.10.2026.
  if (!/[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/.test(pick)) return "";
  const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1) : w);
  // «Бахыт ГРЭС», «Михаил Экибастуз» (13.10.2026, рассылка так и поздоровалась): в карточке к имени
  // дописан город или район. Из контактного лица — только первое слово; из названия — без города и
  // слов капсом.
  const words = pick.split(/\s+/);
  const isWord = (w: string) => /^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі-]{2,}$/.test(w);
  if ((contactPerson || "").trim()) return isWord(words[0]) ? cap(words[0]) : "";
  const kept = words.filter((w, i) => i === 0 || !(guessCity(w) || (/^[A-ZА-ЯЁӘҒҚҢӨҰҮҺІ]{2,}$/.test(w) && w.length <= 6)));
  if (kept.length < words.length) return kept.length === 1 && isWord(kept[0]) ? cap(kept[0]) : "";
  if (words.length === 1 && isWord(words[0])) return cap(words[0]);
  // Длинное название точки («ТОО Цветы 24 на Абая») в обращение не годится.
  return pick.length > 32 ? "" : pick;
}

/**
 * Текст для одного получателя: {имя} подставляется, а если имени нет — фраза
 * «Здравствуйте, {имя}!» не превращается в «Здравствуйте, !».
 */
export function personalize(template: string, name: string, withOptOut: boolean): string {
  let text = String(template || "").replace(/\r/g, "");
  if (name) {
    text = text.replace(/\{\s*имя\s*\}/gi, name);
  } else {
    text = text
      .replace(/,\s*\{\s*имя\s*\}\s*([!.,])/gi, "$1")
      .replace(/\s*\{\s*имя\s*\}/gi, "");
  }
  text = text.trim();
  if (withOptOut && !/стоп/i.test(text)) text = `${text}\n\n${OPT_OUT_LINE}`;
  return text;
}

/** Отказ по тексту рассылки. Пустая строка — можно. */
export function broadcastTextRefusal(text: string, hasFile: boolean): string {
  const t = String(text || "").trim();
  if (!t && !hasFile) return "Напишите текст сообщения или прикрепите файл";
  if (t.length > MAX_TEXT) return `Текст длиннее ${MAX_TEXT} знаков — сократите`;
  return "";
}

/** Клиент написал «стоп» — больше рассылок ему не шлём. */
export function isOptOutText(text: string | null | undefined): boolean {
  const t = String(text || "").trim().toLowerCase().replace(/[.!\s]+$/g, "");
  return /^(стоп|stop|отписаться|отпишите|не пишите|тоқта|токта)$/.test(t);
}

// --- Получатели -------------------------------------------------------------

export interface AudienceCandidate {
  kind: "client" | "lead";
  refId: string;
  name: string;
  contactPerson: string;
  phone: string;
  city: string;
  managerEmail: string;
  /** Для фильтров: тип точки, стадия лида, обзвон, группа, дни без заказа. */
  clientType: string;
  stage: string;
  campaign: string;
  segment: string;
  daysSinceOrder: number | null;
  /** Какие цветы клиент брал хоть раз (коды) — для фильтра «брали хризантему». У лида пусто. */
  flowers: string[];
}

export interface AudienceRow extends AudienceCandidate {
  waPhone: string;
  /** Почему не пойдёт: нет мобильного, отписался, повтор номера. Пусто — пойдёт. */
  excluded: string;
  /**
   * Человек в группе «Мёртвые» базы — почему (`basePriority.ts`). Пусто — не мёртвый или группы не считались.
   * В форме рассылки такие по умолчанию не получают; галочку можно снять — это решение человека.
   */
  dead?: string;
}

/**
 * Кому реально уйдёт: без мобильного — нет, отписавшимся — нет, один номер —
 * одно сообщение (клиент и лид с тем же номером: остаётся клиент). Порядок
 * сохраняется.
 */
export function prepareAudience(candidates: AudienceCandidate[], optedOut: Set<string>): AudienceRow[] {
  const seen = new Set<string>();
  const sorted = [...candidates].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "client" ? -1 : 1));
  const byRef = new Map<string, AudienceRow>();
  for (const c of sorted) {
    const phone = waPhone(c.phone);
    const key = phoneKey(phone);
    let excluded = "";
    if (!phone) excluded = "нет мобильного";
    else if (optedOut.has(key)) excluded = "отписался";
    else if (seen.has(key)) excluded = "номер уже есть";
    if (!excluded) seen.add(key);
    byRef.set(`${c.kind}:${c.refId}`, { ...c, waPhone: phone, excluded });
  }
  return candidates.map((c) => byRef.get(`${c.kind}:${c.refId}`)!);
}

// --- Отправка ---------------------------------------------------------------

/**
 * Пауза до следующего сообщения, секунды. `sentToday` — сколько уже ушло за день вместе с
 * только что отправленным: на каждом десятом — перерыв 10–20 минут. `rnd` — для проверки.
 */
export function nextGapSeconds(rnd: () => number = Math.random, sentToday = 1, pace: SendPace = MAIN_PACE): number {
  if (sentToday > 0 && sentToday % pace.breakEvery === 0) {
    return Math.round(pace.breakMin + (pace.breakMax - pace.breakMin) * rnd());
  }
  return Math.round(pace.gapMin + (pace.gapMax - pace.gapMin) * rnd());
}

/** Какой день разогрева сегодня (1 — первый). Даты «ГГГГ-ММ-ДД». Нет даты — 0 (разогрева нет). */
export function warmupDay(warmupFrom: string | null | undefined, today: string): number {
  const from = Date.parse(`${String(warmupFrom || "").trim()}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(now)) return 0;
  return Math.max(1, Math.round((now - from) / 86400000) + 1);
}

/** Предел на сегодня: настройка, а в дни разогрева — не больше ступени разогрева. */
export function effectiveDailyLimit(raw: string | null | undefined, warmupFrom: string | null | undefined, today: string): number {
  const base = dailyLimitOf(raw);
  const day = warmupDay(warmupFrom, today);
  const step = day ? WARMUP_STEPS.find((s) => day <= s.untilDay) : undefined;
  return step ? Math.min(base, step.limit) : base;
}

/** Кого считать «тёплым» сегодня и сколько остальным в день: в разогрев строже (`WARMUP_COLD_DAILY_LIMIT`). */
export function warmthRules(
  warmupFrom: string | null | undefined,
  today: string,
  /** Настройка `BroadcastColdDailyLimit`: владелец поднял предел холодным на основном номере (09.11.2026, SkyGroup — «с основного по 30 в день»). В разогрев не действует. */
  coldLimitSetting?: string | null
): { buyersAreWarm: boolean; coldLimit: number; inWarmup: boolean } {
  const day = warmupDay(warmupFrom, today);
  const inWarmup = day > 0 && day <= WARMUP_STEPS[WARMUP_STEPS.length - 1].untilDay;
  const own = Math.floor(Number(String(coldLimitSetting ?? "").trim()));
  const coldLimit = Number.isFinite(own) && own > 0 ? Math.min(own, MAX_DAILY_LIMIT) : COLD_DAILY_LIMIT;
  return inWarmup
    ? { buyersAreWarm: false, coldLimit: WARMUP_COLD_DAILY_LIMIT, inWarmup }
    : { buyersAreWarm: true, coldLimit, inWarmup };
}

/**
 * Можно ли отправлять сейчас — по времени. `sentTimes` — моменты (мс) сообщений рассылок,
 * ушедших сегодня по всем рассылкам; `minutes` — минуты от полуночи по Алматы.
 * Возвращает, сколько ждать и почему, или null — можно.
 */
export function pacingWait(input: { now: Date; minutes: number; sentTimes: number[]; pace?: SendPace }): { waitSeconds: number; note: string } | null {
  const { now, minutes } = input;
  const pace = input.pace ?? MAIN_PACE;
  const from = SEND_FROM_HOUR * 60, to = SEND_TO_HOUR * 60;
  const hours = `Рассылка идёт с ${SEND_FROM_HOUR}:00 до ${SEND_TO_HOUR}:00 — продолжим в ${SEND_FROM_HOUR}:00`;
  if (minutes < from) return { waitSeconds: (from - minutes) * 60, note: hours };
  if (minutes >= to) return { waitSeconds: (24 * 60 - minutes + from) * 60, note: hours };
  const t = now.getTime();
  const times = [...input.sentTimes].filter((x) => Number.isFinite(x) && x <= t).sort((a, b) => a - b);
  const last = times[times.length - 1];
  const hourAgo = times.filter((x) => x > t - 3600000);
  if (hourAgo.length >= pace.hourly) {
    const wait = Math.ceil((hourAgo[0] + 3600000 - t) / 1000) + 5;
    return { waitSeconds: wait, note: `Не больше ${pace.hourly} сообщений в час — продолжим через ${Math.ceil(wait / 60)} мин` };
  }
  if (last !== undefined) {
    const since = (t - last) / 1000;
    if (times.length % pace.breakEvery === 0 && since < pace.breakMin) {
      return { waitSeconds: Math.ceil(pace.breakMin - since), note: `Перерыв после каждых ${pace.breakEvery} сообщений` };
    }
    if (since < pace.gapMin - 5) return { waitSeconds: Math.ceil(pace.gapMin - since), note: "" };
  }
  return null;
}

/**
 * Кому следующему: сначала «тёплым» (писали нам в WhatsApp или уже покупали — решает `isWarm`),
 * потом остальным — не больше `COLD_DAILY_LIMIT` в день.
 */
export function pickNextRecipient<T extends { phone: string }>(
  queued: T[],
  isWarm: (r: T) => boolean,
  coldSentToday: number,
  coldLimit = COLD_DAILY_LIMIT,
  coldWho = "кто нам не писал и не покупал"
): { next: T | null; note: string } {
  const w = queued.find((r) => isWarm(r));
  if (w) return { next: w, note: "" };
  if (queued.length === 0) return { next: null, note: "" };
  if (coldSentToday >= coldLimit) {
    return { next: null, note: `Тем, ${coldWho}, — не больше ${coldLimit} в день. Продолжим завтра` };
  }
  return { next: queued[0], note: "" };
}

/** Можно ли отправлять сейчас: не чаще паузы (защита от двух открытых вкладок). */
export function sendTooSoon(lastSendAt: string, now: Date, pace: SendPace = MAIN_PACE): boolean {
  const t = Date.parse(lastSendAt || "");
  if (!Number.isFinite(t)) return false;
  return now.getTime() - t < (pace.gapMin - 5) * 1000;
}

/** Предел на сутки из настройки: пусто или мусор — по умолчанию. */
export function dailyLimitOf(raw: string | null | undefined): number {
  const n = Math.floor(Number(String(raw ?? "").trim()));
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_DAILY_LIMIT;
  return Math.min(n, MAX_DAILY_LIMIT);
}

// --- Отчёт ------------------------------------------------------------------

export interface RecipientRow {
  broadcastId: string;
  phone: string;
  name: string;
  kind: string;
  refId: string;
  managerEmail: string;
  status: string;
  messageId: string;
  sentAt: string;
  error: string;
  /** Личный текст (автопилот); пусто — текст рассылки. */
  text?: string;
  /** Метка копирайтера («СЦЕНАРИЙ|СЕГМЕНТ|ОТПРАВИТЕЛЬ»): текст перед отправкой переписывает ИИ; пусто — как есть. */
  copy?: string;
}

export interface WaStatusRow {
  messageId: string;
  at: string;
  status: string;
  error: string;
}

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };

/** Лучший статус по сообщению: прочитано > доставлено > отправлено; ошибка — если только она. */
export function deliveryByMessage(statuses: WaStatusRow[]): Map<string, { status: string; error: string }> {
  const out = new Map<string, { status: string; error: string }>();
  for (const s of statuses) {
    if (!s.messageId) continue;
    const cur = out.get(s.messageId);
    const rank = STATUS_RANK[s.status] ?? 0;
    if (s.status === "error") {
      if (!cur) out.set(s.messageId, { status: "error", error: s.error });
      continue;
    }
    if (!cur || cur.status === "error" || rank > (STATUS_RANK[cur.status] ?? 0)) {
      out.set(s.messageId, { status: s.status, error: "" });
    }
  }
  return out;
}

export type RecipientState = "queued" | "skipped" | "error" | "sent" | "delivered" | "read" | "replied";

export const RECIPIENT_STATE_LABELS: Record<RecipientState, string> = {
  queued: "в очереди",
  skipped: "пропущен",
  error: "ошибка",
  sent: "отправлено",
  delivered: "доставлено",
  read: "прочитано",
  replied: "ответил",
};

export interface RecipientView extends RecipientRow {
  state: RecipientState;
  replyText: string;
  replyAt: string;
}

/**
 * Итог по каждому получателю: наша отметка + статусы Green API + ответ клиента
 * (входящее сообщение с того же номера ПОСЛЕ отправки).
 */
export function recipientViews(
  rows: RecipientRow[],
  statuses: Map<string, { status: string; error: string }>,
  messages: WaMessage[]
): RecipientView[] {
  const firstReply = new Map<string, WaMessage[]>();
  for (const m of messages) {
    if (m.direction !== "in") continue;
    const key = phoneKey(m.phone);
    if (!key) continue;
    const list = firstReply.get(key) ?? [];
    list.push(m);
    firstReply.set(key, list);
  }
  return rows.map((r) => {
    let state: RecipientState = r.status === "skipped" ? "skipped" : r.status === "error" ? "error" : r.status === "sent" ? "sent" : "queued";
    let error = r.error;
    let replyText = "";
    let replyAt = "";
    if (state === "sent") {
      const d = statuses.get(r.messageId);
      if (d?.status === "error") {
        state = "error";
        error = d.error || "WhatsApp не доставил";
      } else if (d?.status === "read") state = "read";
      else if (d?.status === "delivered") state = "delivered";
      const replies = (firstReply.get(phoneKey(r.phone)) ?? [])
        .filter((m) => m.at > r.sentAt)
        .sort((a, b) => (a.at < b.at ? -1 : 1));
      if (replies.length > 0 && state !== "error") {
        state = "replied";
        replyText = replies[0].text || "";
        replyAt = replies[0].at;
      }
    }
    return { ...r, error, state, replyText, replyAt };
  });
}

export interface BroadcastTotals {
  total: number;
  queued: number;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  errors: number;
  skipped: number;
  optedOut: number;
}

/** Воронка рассылки. «Доставлено» включает прочитанные и ответившие — как в WhatsApp. */
export function broadcastTotals(views: RecipientView[], optedOutKeys: Set<string>): BroadcastTotals {
  const t: BroadcastTotals = { total: views.length, queued: 0, sent: 0, delivered: 0, read: 0, replied: 0, errors: 0, skipped: 0, optedOut: 0 };
  for (const v of views) {
    if (v.state === "queued") t.queued++;
    else if (v.state === "skipped") t.skipped++;
    else if (v.state === "error") t.errors++;
    if (["sent", "delivered", "read", "replied"].includes(v.state)) t.sent++;
    if (["delivered", "read", "replied"].includes(v.state)) t.delivered++;
    if (["read", "replied"].includes(v.state)) t.read++;
    if (v.state === "replied") t.replied++;
    if (v.state !== "queued" && v.state !== "skipped" && optedOutKeys.has(phoneKey(v.phone))) t.optedOut++;
  }
  return t;
}

/** Сколько сообщений рассылок ушло за сутки `day` («ГГГГ-ММ-ДД», по Алматы). */
export function sentOnDay(rows: RecipientRow[], day: string, dayOf: (iso: string) => string): number {
  return rows.filter((r) => r.status === "sent" && r.sentAt && dayOf(r.sentAt) === day).length;
}

// --- Бот ----------------------------------------------------------------------

export const BOT_MODES = { BOT: "bot", HANDOFF: "handoff", OPT_OUT: "optout" } as const;

/**
 * После сообщения живого человека бот молчит в этом чате столько часов — чтобы
 * не влезать в разговор менеджера. Пробовали 3 ч: на проверке живых чатов бот
 * влезал в переписку о доставке («курьер пусть звонит» → «Сколько штук в каждой
 * коробке кладём?»). Пишет менеджер — продаёт менеджер.
 */
export const BOT_HUMAN_QUIET_HOURS = 12;
/** Окно для предела ответов: столько часов после последнего сообщения бота. */
export const BOT_HANDOFF_QUIET_HOURS = 24;
/** Больше стольких ответов в сутки бот не даёт — защита от кольца с другим ботом. Продажа с заказом — 10–15 реплик. */
export const BOT_MAX_REPLIES = 40;

export interface BotSettings {
  enabled: boolean;
  /** «broadcast» — только в чатах, куда писала рассылка или бот; «all» — всем. */
  scope: "broadcast" | "all";
  /** «always» — круглосуточно; «offhours» — только вне рабочего времени. */
  hours: "always" | "offhours";
  /** Рабочее время менеджеров, часы по Алматы: [начало, конец). */
  workFrom: number;
  workTo: number;
  instructions: string;
}

export interface BotChat {
  phone: string;
  updatedAt: string;
  mode: string;
  humanAt: string;
  handoffAt: string;
  handoffReason: string;
  lastInMessageId: string;
  ourIds: string[];
  context: { role: "client" | "us"; text: string; at: string }[];
  name: string;
  botReplies: number;
  /** Дожим молчащего клиента: сколько раз, когда последний, закрыт ли (`botNudge.ts`). */
  nudge: BotNudgeState;
  /** Инфографика, уже отправленная этому человеку (PhotoID): она ознакомительная — второй раз не шлём. */
  infoPhotos?: string[];
}

export interface BotNudgeState {
  count: number;
  at: string;
  done: boolean;
}

export const EMPTY_NUDGE: BotNudgeState = { count: 0, at: "", done: false };

function hoursSince(iso: string, now: Date): number {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? (now.getTime() - t) / 3600000 : Infinity;
}

/**
 * Отвечать ли боту на входящее. Возвращает причину молчания или пусто —
 * «отвечать». Любое сомнение — молчать: лишний ответ бота в чужом разговоре
 * хуже, чем минута ожидания менеджера.
 */
export function botSilenceReason(input: {
  settings: BotSettings;
  chat: BotChat | null;
  messageId: string;
  now: Date;
  /** Час по Алматы. */
  hour: number;
}): string {
  const { settings, chat, now } = input;
  if (!settings.enabled) return "бот выключен";
  if (chat?.lastInMessageId && chat.lastInMessageId === input.messageId) return "повтор уведомления";
  if (chat?.mode === BOT_MODES.OPT_OUT) return "клиент отписался";
  if (settings.scope === "broadcast" && (!chat || chat.ourIds.length === 0)) return "не из рассылки";
  if (settings.hours === "offhours" && input.hour >= settings.workFrom && input.hour < settings.workTo) {
    return "рабочее время — отвечают менеджеры";
  }
  if (chat && hoursSince(chat.humanAt, now) < BOT_HUMAN_QUIET_HOURS) return "в чате пишет менеджер";
  if (chat && chat.botReplies >= BOT_MAX_REPLIES && hoursSince(chat.updatedAt, now) < BOT_HANDOFF_QUIET_HOURS) {
    return "бот уже ответил много раз";
  }
  return "";
}

/** Настройки бота из пар ключ-значение вкладки Settings. */
export function botSettingsFrom(map: Record<string, string>): BotSettings {
  const hour = (raw: string | undefined, def: number) => {
    const n = Math.floor(Number(raw));
    return Number.isFinite(n) && n >= 0 && n <= 24 ? n : def;
  };
  return {
    enabled: /^(1|true|yes|да)$/i.test((map.BotEnabled || "").trim()),
    scope: (map.BotScope || "").trim() === "all" ? "all" : "broadcast",
    hours: (map.BotHours || "").trim() === "offhours" ? "offhours" : "always",
    workFrom: hour(map.BotWorkFrom, 9),
    workTo: hour(map.BotWorkTo, 19),
    instructions: (map.BotInstructions || "").trim(),
  };
}

/** Память разговора для бота: последние реплики, не длиннее предела. */
export function pushContext(
  context: BotChat["context"],
  item: BotChat["context"][number],
  maxItems = 12,
  maxChars = 3000
): BotChat["context"] {
  const next = [...context, { ...item, text: item.text.slice(0, 600) }].slice(-maxItems);
  while (next.length > 1 && JSON.stringify(next).length > maxChars) next.shift();
  return next;
}

const NO_PHOTO = { flowerType: "", variety: "", grade: "" };

/**
 * Ответ модели → то, что бот сделает. Менеджеру бот НЕ передаёт (владелец,
 * 01.10.2026: «бот не должен переключать на менеджеров, он должен продать»).
 * Подтверждённый заказ (`order.confirmed`) бот оформляет сам — заявка, счёт
 * Kaspi (`botOrderRunner.ts`); новый номер Kaspi (`kaspiPhone`) — счёт заново;
 * тревога (жалоба, просят человека) — записка менеджеру. Пустой или странный
 * ответ без заказа — не отправлять ничего.
 */
export function botDecision(raw: unknown): {
  reply: string;
  order: BotOrderDraft;
  kaspiPhone: string;
  /** Выставить счёт заново на тот же номер (клиент отклонил случайно или передумал). */
  invoiceAgain: boolean;
  /** Номер заказа, который клиент просит отменить (или заменить новым). Пусто — ничего. */
  cancelOrder: string;
  /** Клиент просит каталог или фото: код цветка, «all» — все. Пусто — не слать. */
  catalog: string;
  /** О какой позиции ответ — к нему приложится её фото (`botPhotos.ts`). Пустой цветок — без фото. */
  photo: { flowerType: string; variety: string; grade: string };
  alert: string;
  silent: boolean;
} {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const reply = text(o.reply, 1500);
  const order = parseBotOrder(o.order);
  const kaspiPhone = text(o.kaspiPhone, 30).replace(/\D/g, "");
  const invoiceAgain = o.invoiceAgain === true;
  const cancelOrder = text(o.cancelOrder, 20).replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  const catalog = /^(all|rose|chrysanthemum|eustoma)$/.test(text(o.catalog, 20)) ? text(o.catalog, 20) : "";
  const act = order.confirmed || kaspiPhone.length >= 10 || invoiceAgain || !!cancelOrder || !!catalog;
  // Молчать — автоответ магазина, «👍», разговор о доставке: модель так решила или ответа нет.
  if (!act && (o.silent === true || !reply))
    return { reply: "", order: EMPTY_BOT_ORDER, kaspiPhone: "", invoiceAgain: false, cancelOrder: "", catalog: "", photo: NO_PHOTO, alert: "", silent: true };
  const ph = (o.photo && typeof o.photo === "object" ? o.photo : {}) as Record<string, unknown>;
  const photoFlower = /^(rose|chrysanthemum|eustoma)$/.test(text(ph.flowerType, 20)) ? text(ph.flowerType, 20) : "";
  const photo = photoFlower ? { flowerType: photoFlower, variety: text(ph.variety, 60), grade: text(ph.grade, 40) } : NO_PHOTO;
  return { reply, order, kaspiPhone, invoiceAgain, cancelOrder, catalog, photo, alert: text(o.alert, 200), silent: false };
}

/**
 * Сообщение-кивок: смайлики, «ок», «спасибо», «👍». Отвечать на него нечем —
 * бот молчит и модель не спрашивает (живой случай: три ответа на три «👍»).
 */
export function isAckOnly(text: string): boolean {
  const t = String(text || "")
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, "")
    .replace(/[.!,)\s(]+/g, " ")
    .trim();
  if (!t) return true;
  // «норм», «ладно», «ага», «принято», «түсіндім», «жарайды» — тоже кивки (21.10.2026: на «Норм» бот Ильяса ответил
  // абзацем с ценами). «Хорошо» и «жақсы» сюда не идут — это бывает согласие на предложение.
  if (/^(ок|окей|ok|спасибо|рахмет|благодарю|понял|поняла|ясно|спс|норм|ладно|ага|угу|принял|принято|түсіндім|тусиндим|жарайды|👍|👌)( (спасибо|рахмет|большое|вас))?$/.test(t)) return true;
  // «Всё хорошо поняла, спасибо», «хорошо, понял», «всё понятно» (21.10.2026, Сабина: на такое голосовое после
  // «сделаю заявку» Эмиля помощник оформил второй заказ). «Хорошо» здесь только перед «понял/поняла/понятно».
  return /^((все|всё) )?((хорошо|ок|окей) )?(понял|поняла|понятно|ясно|принял|приняла)( (спасибо|рахмет|большое|вам|вас))*$/.test(t);
}

export const BOT_OPT_OUT_TEXT = "Хорошо, больше не будем присылать рассылки. Если понадобимся — просто напишите.";

/**
 * Переписка для модели — с отметками больших перерывов (04.10.2026: клиентка
 * написала «Здравствуйте» через три дня после нашего «эустому коробку сегодня
 * отправить?», и бот ответил на старый вопрос — «эустомы нет на складе»).
 * Перерыв от 12 часов виден модели строкой «— перерыв N … —».
 */
export function chatTranscript(context: { role: "client" | "us"; text: string; at: string }[]): string {
  const lines: string[] = [];
  let prev = 0;
  for (const c of context) {
    const t = Date.parse(c.at) || 0;
    const gapH = prev && t ? (t - prev) / 3_600_000 : 0;
    if (gapH >= 12) {
      const days = Math.floor(gapH / 24);
      lines.push(days >= 1 ? `— перерыв ${days} дн. —` : `— перерыв ${Math.round(gapH)} ч —`);
    }
    if (t) prev = t;
    lines.push(`${c.role === "client" ? "Клиент" : "Мы"}: ${c.text}`);
  }
  return lines.join("\n");
}
