import type { BaseClass } from "./baseClass";

// ---------------------------------------------------------------------------
// База по приоритетам (02.12.2026). Владелец: «Определить и классифицировать их всех… тех, кто точно ничего не возьмёт,
// определить как мёртвых и в отдельный список… разделить базу внутри CRM так, чтобы было понятно по приоритетам».
//
// Состояние человека (`baseClass.ts`: покупает, тёплый, молчит…) отвечает на вопрос «что с ним сейчас». Приоритет — на
// вопрос «на кого тратить время и в каком порядке». Семь групп, каждый человек ровно в одной:
//   1 «Покупают»   — заказ за 30 дней: держать;
//   2 «Вернуть»    — покупал и перестал (у нас или в прошлой CRM): личный звонок;
//   3 «Горячие»    — переписка идёт, ждёт ответа или ИИ считает готовым купить: ответить сегодня;
//   4 «Дожать»     — отвечал и затих: одно предложение с ценой;
//   5 «Разбудить»  — свежее или сезонное обращение, с ним ещё не говорили, либо писали и ответа пока нет;
//   6 «Холодный архив» — старые обращения и купленные списки: только сезонная рассылка;
//   7 «Мёртвые»    — точно не купят: отказ, не оптовик, нет номера, не отвечает после нескольких сообщений.
// Группа выводится из фактов и меняется сама: написал или купил — человек возвращается в работу. Покупатель мёртвым не
// бывает никогда, и тот, с кем мы ещё не говорили, — тоже: он не проверен, а не мёртв.
//
// Модуль чистый; проверка — `scripts/check-base-priority.ts`. Разбор базы на 02.12.2026 (5 121 человек): покупают 232,
// вернуть 187, горячие 177, дожать 314, разбудить 1 374, архив 2 425, мёртвые 412.
// ---------------------------------------------------------------------------

export type BasePriority = "buy" | "back" | "hot" | "press" | "wake" | "archive" | "dead";
export const BASE_PRIORITIES: BasePriority[] = ["buy", "back", "hot", "press", "wake", "archive", "dead"];
export const BASE_PRIORITY_LABELS: Record<BasePriority, string> = {
  buy: "Покупают",
  back: "Вернуть",
  hot: "Горячие",
  press: "Дожать",
  wake: "Разбудить",
  archive: "Холодный архив",
  dead: "Мёртвые",
};
export const BASE_PRIORITY_HINTS: Record<BasePriority, string> = {
  buy: "заказывали за последние 30 дней",
  back: "покупали и перестали — у нас или в прошлой CRM",
  hot: "переписка идёт, ждут ответа или готовы купить",
  press: "отвечали нам и затихли",
  wake: "свежие и сезонные обращения, с кем ещё не говорили",
  archive: "старые обращения и купленные списки",
  dead: "точно не купят: отказ, не оптовик, нет номера, не отвечают",
};
export const BASE_PRIORITY_TODO: Record<BasePriority, string> = {
  buy: "держать ритм заказов",
  back: "позвонить лично",
  hot: "ответить сегодня",
  press: "предложение с ценой",
  wake: "первое касание",
  archive: "рассылка к сезону",
  dead: "не тратить время",
};

/** Покупатель «покупает», пока с заказа прошло не больше стольких дней (та же граница, что `ACTIVE_DAYS`). */
export const BUY_DAYS = 30;
/** Не отвечает: столько наших сообщений без единого ответа… */
export const DEAD_MIN_OUT = 4;
/** …и от первого до последнего из них прошло не меньше стольких дней (четыре фото подряд за минуту — не четыре попытки). */
export const DEAD_SPAN_DAYS = 14;
/** Написал один раз и пропал: молчит столько дней после `DEAD_MIN_OUT` наших сообщений. */
export const GHOST_DAYS = 30;
/** Идёт разговор — писал не раньше стольких дней назад. */
export const HOT_DAYS = 14;
/** Ждёт нашего ответа — горячий, пока ждёт не дольше стольких дней. */
export const HOT_WAIT_DAYS = 45;
/** Свежее обращение — не старше стольких дней (полгода). */
export const FRESH_DAYS = 184;

export interface PriorityFacts {
  cls: BaseClass;
  orders: number;
  /** «ГГГГ-ММ-ДД». */
  lastOrderDay: string;
  /** На номер можно написать в WhatsApp (мобильный). */
  phoneOk: boolean;
  optOut: boolean;
  /** Написал последним и ждёт ответа. */
  waiting: boolean;
  msgIn: number;
  msgOut: number;
  /** В сколько разных дней он нам писал. */
  inDays: number;
  /** Сколько наших сообщений ушло после его последнего. */
  outAfterIn: number;
  firstMsgAt: string;
  lastInAt: string;
  lastOutAt: string;
  lastInText: string;
  /** Заказов в прошлой CRM (из загруженной базы). */
  pastOrders: number;
  /** День первого обращения: из прошлой CRM, иначе день заведения лида или карточки. */
  firstSeen: string;
  /** Загружен списком без даты обращения (купленная база): сам к нам не обращался. */
  listOnly: boolean;
  /** Все лиды закрыты «Не выходит на связь». */
  silentLost: boolean;
  /** Причина отказа в лиде и решение ИИ по переписке. */
  lostReason: string;
  aiDecision: string;
  aiTemp: string;
  aiLost: string;
  today: string;
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);

/** Почему человек отказался — словами, по причине из лида, решению ИИ и его последней фразе. */
export function refusalWhy(f: Pick<PriorityFacts, "cls" | "lostReason" | "aiLost" | "lastInText">): string {
  const why = f.aiLost || f.lostReason;
  const t = (f.lastInText || "").toLowerCase();
  if (why === "Не оптовик (розница)" || /для себя|для дома|штучно/.test(t)) return "не оптовик (для себя)";
  if (why === "Не нужен наш цветок" || /корн|посад|саженц|рассад|тамыр|отырғыз|горшк/.test(t)) return "нужны саженцы, а не срезка";
  if (why === "Неверный контакт" || t.includes("не туда")) return "не тот номер";
  if (why === "Закрылись") return "закрылся";
  return f.cls === "not_ours" ? "не наш клиент" : "отказался";
}

/**
 * Сезон: первое обращение было в этом же или в следующем календарном месяце — человеку пора напомнить о себе. Зовётся
 * только для обращений старше полугода (свежие отсеяны раньше), поэтому совпадение месяца значит «год назад и раньше».
 */
export function sameSeason(firstSeen: string, today: string): boolean {
  if (!firstSeen) return false;
  const m = Number(firstSeen.slice(5, 7));
  const now = Number(today.slice(5, 7));
  const next = now === 12 ? 1 : now + 1;
  return m === now || m === next;
}

/** Группа приоритета и причина — из фактов о человеке. Порядок проверок важен: покупатель, затем мёртвые, затем живые. */
export function priorityOf(f: PriorityFacts): { group: BasePriority; why: string } {
  if (f.orders > 0) {
    const d = f.lastOrderDay ? dayDiff(f.lastOrderDay, f.today) : 0;
    if (d <= BUY_DAYS) return { group: "buy", why: "заказывал за 30 дней" };
    return { group: "back", why: d <= 60 ? "не заказывает 31–60 дней" : "не заказывает больше 60 дней" };
  }
  // Мёртвые.
  if (!f.phoneOk) return { group: "dead", why: "нет номера WhatsApp" };
  if (f.optOut) return { group: "dead", why: "просил не писать" };
  if (f.cls === "refused" || f.cls === "not_ours") return { group: "dead", why: refusalWhy(f) };
  if (f.silentLost) return { group: "dead", why: "не выходит на связь" };
  const span = f.firstMsgAt && f.lastOutAt ? dayDiff(f.firstMsgAt, f.lastOutAt) : 0;
  if (f.msgIn === 0 && f.msgOut >= DEAD_MIN_OUT && span >= DEAD_SPAN_DAYS) return { group: "dead", why: "не ответил ни разу" };
  const sinceIn = f.lastInAt ? dayDiff(f.lastInAt, f.today) : null;
  if (f.msgIn > 0 && sinceIn !== null && sinceIn >= GHOST_DAYS && f.outAfterIn >= DEAD_MIN_OUT && f.inDays <= 1 && f.pastOrders === 0) return { group: "dead", why: "написал один раз и пропал" };
  // Живые.
  if (f.pastOrders > 0) return { group: "back", why: "покупал в прошлой CRM" };
  if (f.msgIn > 0) {
    if (sinceIn !== null && sinceIn <= HOT_DAYS) return { group: "hot", why: "переписка идёт" };
    if (f.waiting && sinceIn !== null && sinceIn <= HOT_WAIT_DAYS) return { group: "hot", why: "ждёт ответа" };
    if (f.aiDecision === "sell" || f.aiTemp === "hot") return { group: "hot", why: "ИИ: готов купить" };
    return { group: "press", why: "отвечал и затих" };
  }
  if (f.msgOut > 0) return { group: "wake", why: "писали, ответа пока нет" };
  if (f.listOnly) return { group: "archive", why: "загружен списком, сам не обращался" };
  if (!f.firstSeen) return { group: "archive", why: "дата обращения неизвестна" };
  if (dayDiff(f.firstSeen, f.today) <= FRESH_DAYS) return { group: "wake", why: "свежее обращение" };
  if (sameSeason(f.firstSeen, f.today)) return { group: "wake", why: "обращался год назад" };
  return { group: "archive", why: "старое обращение" };
}
