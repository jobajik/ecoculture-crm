import { loadBase } from "./baseRunner";
import { BASE_CLASS_LABELS, type BaseEntry } from "./baseClass";
import { BASE_PRIORITY_LABELS, BASE_PRIORITY_TODO, type BasePriority } from "./basePriority";
import { buildHabits, usualLabel } from "./clientHabits";
import { habitOrdersFrom } from "./clientHabitsRunner";
import { listOrdersWithItems } from "./repo/orders";
import { listLeadAnalyses } from "./repo/talks";
import { decisionLabel, latestByLead } from "./talkAnalysis";
import { ROLES } from "./constants";

// ---------------------------------------------------------------------------
// «Кто это и что с ним делать» — одна строка-сводка на карточке клиента и на карточке лида (02.12.2026, вторая часть
// нового раздела «Клиенты»). Те же факты, что в «Людях» и в очереди «Сегодня»: группа приоритета и причина, состояние,
// чей человек, привычка постоянника и совет ИИ по переписке. Новых правил здесь нет — только сборка уже посчитанного.
// ---------------------------------------------------------------------------

export interface PersonBriefData {
  key: string;
  priority: BasePriority;
  priorityLabel: string;
  why: string;
  todo: string;
  stateLabel: string;
  owner: string;
  /** Написал последним и ждёт ответа — что написал. */
  waitingText: string;
  /** «Берёт раз в 7 дн., ждали 01.12. Обычно: …» — только у постоянника. */
  habit: string;
  /** Совет ИИ по последнему разбору переписки: решение и почему. */
  advice: string;
  /** Вторая карточка того же человека: у клиента — его лид, у лида — карточка клиента. */
  clientId: string;
  leadId: string;
}

const dm = (day: string) => (day.length >= 10 ? `${day.slice(8, 10)}.${day.slice(5, 7)}` : "");

export function briefFromEntry(e: BaseEntry, extra: { owner: string; habit?: string; advice?: string }): PersonBriefData {
  return {
    key: e.key,
    priority: e.priority,
    priorityLabel: BASE_PRIORITY_LABELS[e.priority],
    why: e.priorityWhy,
    todo: BASE_PRIORITY_TODO[e.priority],
    stateLabel: BASE_CLASS_LABELS[e.cls],
    owner: extra.owner,
    waitingText: e.waiting ? e.lastInText || "написал последним" : "",
    habit: extra.habit ?? "",
    advice: extra.advice ?? "",
    clientId: e.clientIds[0] ?? "",
    leadId: e.leadIds[0] ?? "",
  };
}

/**
 * Сводка по карточке клиента или лида. Не нашли человека в базе (наш магазин, сотрудник) или таблица не ответила —
 * `null`: карточка обязана открыться и без сводки.
 */
export async function loadPersonBrief(who: { clientId?: string; leadId?: string }): Promise<PersonBriefData | null> {
  try {
    const base = await loadBase();
    const e = base.entries.find((x) => (who.clientId ? x.clientIds.includes(who.clientId) : !!who.leadId && x.leadIds.includes(who.leadId)));
    if (!e) return null;
    const [orders, analyses] = await Promise.all([listOrdersWithItems(), listLeadAnalyses().catch(() => [])]);
    const managers = new Set(base.users.filter((u) => u.active && u.role === ROLES.MANAGER).map((u) => u.email));
    const h = buildHabits(habitOrdersFrom(orders, managers), base.today).find((x) => x.regular && e.clientIds.includes(x.clientId));
    const habit = h
      ? `Берёт раз в ${Math.round(h.medianGapDays)} дн., следующую заявку ждём ${dm(h.nextExpectedAt)}.${h.usual.length ? ` Обычно: ${h.usual.slice(0, 2).map((u) => `${usualLabel(u)}, ${u.qty} шт.`).join("; ")}` : ""}`
      : "";
    const latest = latestByLead(analyses);
    const a = e.leadIds.map((id) => latest.get(id)).find((x) => !!x && (!!x.decision || !!x.nextStep));
    const advice = a ? [a.decision ? decisionLabel(a.decision) : "", a.decisionWhy || a.nextStep].filter(Boolean).join(": ") : "";
    const owner = e.pool ? "общий пул" : e.owner ? `${base.nameOf(e.owner)}${e.ownerState === "gone" ? " (не работает)" : ""}` : "ничей";
    return briefFromEntry(e, { owner, habit, advice });
  } catch {
    return null;
  }
}
