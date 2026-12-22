"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { guard } from "@/lib/actionResult";
import { ROLES } from "@/lib/constants";
import { localDayKey } from "@/lib/timezone";
import { cleanStage, isClosedStage, leadChangesAfterTouch, touchRefusal } from "@/lib/leads";
import { createLead, findLeadRow, listLeads } from "@/lib/repo/leads";
import { leadsOfClient } from "@/lib/personCard";
import { QUALIFY_MAX, answerRefusal, cleanAnswer, doneLabel, planQualify, qualifyOwner, qualifyQueue, qualifyStates, type QualifyAnswer } from "@/lib/qualify";
import { dailyFor, loadQualifyData, qualifyIsOff } from "@/lib/qualifyRunner";
import { commitQualification } from "@/lib/repo/qualify";

/**
 * «Квалификация»: записать итог звонка человеку из списка на сегодня (11.12.2026, правила — `src/lib/qualify.ts`).
 * Все запреты — здесь, на сервере (грабли 1.11): человек обязан стоять в сегодняшнем списке ЭТОГО менеджера — список
 * считается заново тем же правилом, что на странице. Чужой клиент в список не попадает, поэтому «записать на меня»
 * можно только своего или ничьего.
 *
 * `count` — сколько человек в списке у менеджера на экране (он мог взять ещё): нужен, чтобы сервер видел тот же список.
 */
async function qualifyActionInner(key: string, raw: Partial<Record<keyof QualifyAnswer, unknown>>, count: number) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const email = session.user.email.trim().toLowerCase();
  // Квалификацию ведут менеджеры и сотрудник с ролью «Квалификация клиентов» (14.12.2026): у него закреплённый пул.
  const qualifier = session.user.role === ROLES.QUALIFIER;
  if (session.user.role !== ROLES.MANAGER && !qualifier) throw new Error("Квалификацию ведут менеджеры");
  const personKey = String(key || "").replace(/\D/g, "").slice(-10);
  if (!personKey) throw new Error("Не понял, чей это итог, — обновите страницу");

  const today = localDayKey();
  const data = await loadQualifyData({ fresh: true });
  const { base } = data;
  if (qualifyIsOff(data, email)) throw new Error("Квалификация вам сейчас не назначена — обновите страницу");
  const size = Math.min(QUALIFY_MAX, Math.max(dailyFor(data, email), Math.round(Number(count)) || 0));
  const queue = qualifyQueue({
    entries: base.entries,
    leads: base.leads,
    // Касания списку нужны только для показа — здесь он лишь проверяет, что человек в нём стоит.
    touches: [],
    clientTypeOf: () => "",
    me: email,
    today,
    regulars: data.regulars,
    rows: data.rows,
    pickers: data.pickers,
    pools: data.poolOwner,
    count: size,
    nameOf: base.nameOf,
    lineName: base.lineName,
  });
  const item = queue.items.find((i) => i.key === personKey);
  const entry = base.entries.find((e) => e.key === personKey);
  if (!item || !entry) throw new Error("Этого человека нет в вашем списке на сегодня — обновите страницу");

  const whose = qualifyOwner(entry, email, data.pickers, data.poolOwner);
  // «Записать на меня» — только у менеджера: сотрудник квалификации клиентов не ведёт, подходящий остаётся ничьим,
  // и раздаёт его владелец («Люди → Раздача»). Галочку у него не принимаем, что бы ни прислал браузер.
  const answer = { ...cleanAnswer(raw), ...(qualifier ? { take: false } : {}) };
  const refusal = answerRefusal(answer, { today, canTake: !qualifier && whose !== "other" });
  if (refusal) throw new Error(refusal);

  // Куда писать касание: открытый лид человека; у сегодняшней записи — её лид (его могли закрыть этой же записью, тогда
  // исправление открывает его снова); у клиента без лида лид заводится тут же.
  const mineToday = data.rows.filter((q) => q.personKey === personKey && q.managerEmail === email && q.createdAt.slice(0, 10) === today).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  let found = item.ref.startsWith("l:") ? await findLeadRow(item.ref.slice(2)) : null;
  if (!found && mineToday?.leadId) found = await findLeadRow(mineToday.leadId);
  if (!found) {
    const client = base.clients.find((c) => c.clientId === entry.clientIds[0]);
    if (!client) throw new Error("У этого человека нет ни карточки, ни лида — обновите страницу");
    // Открытый лид мог появиться минуту назад (второе нажатие, другой сотрудник) — второго не заводим.
    const open = leadsOfClient(await listLeads({ fresh: true }), client).find((l) => !isClosedStage(cleanStage(l.stage)));
    const leadId =
      open?.leadId ??
      (await createLead({
        createdByEmail: email,
        name: client.name,
        city: client.city,
        contactPerson: client.contactPerson || "",
        phone: client.phone,
        clientType: client.clientType || "",
        source: "",
        address: client.address || "",
        note: "Заведён при квалификации базы: у клиента не было лида для касаний.",
        managerEmail: (client.managerEmail || "").trim().toLowerCase(),
      }));
    found = await findLeadRow(leadId);
    if (!found) throw new Error("Не удалось завести запись для касания — попробуйте ещё раз");
  }
  const lead = found.lead;

  const state = qualifyStates(data.rows).get(personKey);
  const plan = planQualify(answer, lead, { today, noAnswersBefore: state && !state.final ? state.noAnswers : 0, own: whose === "own" });
  const touchNo = touchRefusal(plan.touch, lead, today);
  if (touchNo) throw new Error(touchNo);

  const now = new Date().toISOString();
  const leadChanges = leadChangesAfterTouch(lead, plan.touch, now);
  if (plan.take && lead.managerEmail !== email) leadChanges.ManagerEmail = email;
  if (plan.record.clientType && plan.record.clientType !== lead.clientType) leadChanges.ClientType = plan.record.clientType;
  const clientChanges = entry.clientIds.map((clientId) => {
    const card = base.clients.find((c) => c.clientId === clientId);
    const changes: Record<string, string> = {};
    if (card && plan.record.clientType && card.clientType !== plan.record.clientType) changes.ClientType = plan.record.clientType;
    if (card && plan.take && (card.managerEmail || "").trim().toLowerCase() !== email) changes.ManagerEmail = email;
    return { clientId, changes };
  });

  await commitQualification(
    {
      leadId: lead.leadId,
      leadRowNumber: found.rowNumber,
      touch: { managerEmail: email, channel: plan.touch.channel, comment: plan.touch.comment, stageFrom: cleanStage(lead.stage), stageTo: plan.touch.stage, nextTouchAt: plan.touch.nextTouchAt, outcome: plan.outcome },
      leadChanges,
      record: { ...plan.record, personKey, clientId: entry.clientIds[0] ?? lead.clientId ?? "", leadId: lead.leadId, name: item.name, city: entry.city, managerEmail: email, prevOwner: plan.take ? entry.owner : "" },
      clientChanges,
    },
    now
  );
  // Страницу не перерисовываем: список двигает сам экран, а каждое перечитывание — вся база из Google (грабли 1.17).
  return { ok: true as const, verdict: plan.record.verdict, label: doneLabel(plan.record), took: plan.take, closed: plan.closed, clientId: entry.clientIds[0] ?? "" };
}

// Обёртка: отказ ВОЗВРАЩАЕТСЯ, а не бросается (грабли 1.13).
export async function qualifyAction(...args: Parameters<typeof qualifyActionInner>) {
  return guard(() => qualifyActionInner(...args));
}
