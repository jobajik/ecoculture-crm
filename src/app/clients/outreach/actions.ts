"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { guard } from "@/lib/actionResult";
import { ROLES } from "@/lib/constants";
import { localDayKey } from "@/lib/timezone";
import { CLIENT_STAGES, cleanStage, isClosedStage, leadChangesAfterTouch, touchRefusal } from "@/lib/leads";
import { noAnswerCount, planCall, type CallInput } from "@/lib/calls";
import { addTouch, createLead, findLeadRow, listLeadTouches, listLeads } from "@/lib/repo/leads";
import { ensureClientForLead } from "@/lib/leadConvert";
import { leadsOfClient } from "@/lib/personCard";
import { profileOf } from "@/lib/managerProfile";
import { managerProfiles } from "@/lib/repo/regionStore";
import { blockedWhy, protectedBy } from "@/lib/baseCaller";
import { loadCallerData } from "@/lib/baseCallerRunner";

/**
 * «Обзвон базы»: итог звонка человеку из всей базы (11.12.2026, правила — `src/lib/baseCaller.ts`). То же, что итог на
 * экране «Обзвон» (`leads/calls/actions.ts`), но право другое: менеджер с флагом `callBase` записывает итог и чужому
 * лиду, и клиенту без лида — кроме постоянников названных менеджеров. Все запреты — здесь, на сервере (грабли 1.11):
 * экран показывает только разрешённых, но вкладка могла быть открыта со вчера.
 *
 * `ref` — «l:<лид>» или «c:<карточка клиента>». У клиента без открытого лида лид заводится тут же (касание пишется в
 * лид): менеджер — хозяин карточки, а если его нет — звонящий. Ничей лид после первого итога становится его.
 */
async function recordOutreachActionInner(ref: string, input: CallInput & { city?: string }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const email = session.user.email.trim().toLowerCase();
  const role = session.user.role;
  const profile = role === ROLES.MANAGER ? profileOf(await managerProfiles(), email) : null;
  if (!profile || profile.callBase === null) throw new Error("Обзвон базы вам не назначен — его открывает администратор");

  const kind = String(ref || "").slice(0, 2);
  const id = String(ref || "").slice(2);
  if ((kind !== "l:" && kind !== "c:") || !id) throw new Error("Не понял, кому записать итог, — обновите страницу");

  const { base, regulars } = await loadCallerData();
  const entry = base.entries.find((e) => (kind === "l:" ? e.leadIds.includes(id) : e.clientIds.includes(id)));
  if (!entry) throw new Error("Этого человека уже нет в базе — обновите страницу");
  const keeper = protectedBy(entry, new Set(profile.callBase), regulars);
  if (keeper) throw new Error(`Это постоянный клиент менеджера ${base.nameOf(keeper)} — ему звонит он`);
  const blocked = blockedWhy(entry);
  if (blocked) throw new Error(`Этому человеку не звоним: ${blocked}`);

  const today = localDayKey();
  let found = kind === "l:" ? await findLeadRow(id) : null;
  if (kind === "l:" && !found) throw new Error("Лид не найден — возможно, его удалили в таблице");
  // Лид успели закрыть — у покупателя заводим новый, у остальных обзвон закрыт.
  if (found && isClosedStage(cleanStage(found.lead.stage))) {
    if (!entry.clientIds[0]) throw new Error("По этому клиенту обзвон уже закрыт");
    found = null;
  }
  if (!found) {
    const client = base.clients.find((c) => c.clientId === (kind === "c:" ? id : entry.clientIds[0]));
    if (!client) throw new Error("Карточка клиента не найдена — обновите страницу");
    // Открытый лид этого клиента мог появиться минуту назад (второе нажатие, другой сотрудник) — второго не заводим.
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
        note: "Заведён при обзвоне базы: у клиента не было лида для касаний.",
        managerEmail: (client.managerEmail || "").trim().toLowerCase() || email,
      }));
    found = await findLeadRow(leadId);
    if (!found) throw new Error("Не удалось завести запись для касания — попробуйте ещё раз");
  }
  let lead = found.lead;
  const leadId = lead.leadId;

  const touches = (await listLeadTouches({ fresh: true })).filter((t) => t.leadId === leadId);
  const clean: CallInput = {
    outcome: String(input.outcome ?? "").trim(),
    comment: String(input.comment ?? "").trim(),
    date: String(input.date ?? "").trim(),
    reason: String(input.reason ?? "").trim(),
  };

  let clientId = "";
  if (clean.outcome === "order" && !lead.clientId) {
    const res = await ensureClientForLead(lead, email, { city: String(input.city ?? "").trim().slice(0, 80) });
    lead = res.lead;
    clientId = res.clientId;
  }

  const plan = planCall(clean, lead, noAnswerCount(touches), today);
  if (typeof plan === "string") throw new Error(plan);
  // Лид стоит на «Пробном заказе» без карточки клиента (так бывает в старых записях): правило касаний такую стадию не
  // примет, и менеджер застрял бы на этом человеке. Карточки нет — значит, это ещё «Отправили прайс».
  if (CLIENT_STAGES.includes(plan.touch.stage) && !lead.clientId) plan.touch.stage = "offer";
  const refusal = touchRefusal(plan.touch, lead, today);
  if (refusal) throw new Error(refusal);

  const now = new Date().toISOString();
  const changes = leadChangesAfterTouch(lead, plan.touch, now);
  // Ничей человек после первого итога — этого менеджера: дальше он виден ему в «Сегодня» и «Людях».
  if (!(lead.managerEmail || "").trim()) changes.ManagerEmail = email;
  await addTouch(
    leadId,
    {
      managerEmail: email,
      channel: plan.touch.channel,
      comment: plan.touch.comment,
      stageFrom: cleanStage(lead.stage),
      stageTo: plan.touch.stage,
      nextTouchAt: plan.touch.nextTouchAt,
      outcome: plan.outcome,
    },
    changes,
    now,
    found.rowNumber
  );
  // Страницу не перерисовываем: очередь двигает сам экран, а каждое перечитывание — вся база из Google (грабли 1.17).
  return { ok: true, closed: plan.closed, clientId: clientId || lead.clientId || entry.clientIds[0] || "", nextTouchAt: plan.touch.nextTouchAt };
}

// Обёртка: отказ ВОЗВРАЩАЕТСЯ, а не бросается (грабли 1.13).
export async function recordOutreachAction(...args: Parameters<typeof recordOutreachActionInner>) {
  return guard(() => recordOutreachActionInner(...args));
}
