"use server";

import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { guard } from "@/lib/actionResult";
import { ROLES, formatGrade } from "@/lib/constants";
import { normalizeStore, regionStoreInfo, type StoreCode } from "@/lib/officeStore";
import { exclusive } from "@/lib/dataLock";
import { orderCode } from "@/lib/paymentStage";
import { canLoadTrucks, retailCardsOf, truckOrderRefusal, type TruckLineInput } from "@/lib/regionTruck";
import { listClients } from "@/lib/repo/clients";
import { freshTruckPlans, planAppend, planUpdate } from "@/lib/repo/truckPlan";
import { buildTruckOrder, truckOrderOps } from "@/lib/repo/truckOrder";
import { commitAtomic } from "@/lib/sheets";
import { localDayKey } from "@/lib/timezone";
import { notifyCityOfPlanAnswer, notifyWarehouseOfTruckOrder } from "@/lib/truckNotify";
import {
  answerDay,
  askedOf,
  buildCityPlan,
  finalDay,
  finalLines,
  finalRefusal,
  needRefusal,
  needRemoveRefusal,
  planAnswer,
  planConfirmed,
  recallRefusal,
  type AnswerLine,
} from "@/lib/truckPlan";
import { siteOrigin } from "@/lib/waybillKick";
import { actorFor } from "./actor";

/**
 * Действия предзаказа на фуру (22.12.2026, правила — `src/lib/truckPlan.ts`). Перед каждой записью предзаказ читается
 * СВЕЖИМ (грабли 1.15): город правит и склад отвечает в одно и то же время с разных телефонов. Чтение, проверка и запись —
 * под общим замком (`dataLock.ts`): два нажатия «Подтвердить» разом не сделают два заказа. Сообщения в WhatsApp — после.
 */
function touch(store?: string) {
  revalidatePath("/region", "layout");
  if (store) revalidatePath(`/region/${store}/plan`);
  revalidatePath("/warehouse/plans");
  revalidatePath("/warehouse/trucks");
}

/** Спрос под клиента: сколько к этой фуре нужно и для кого. */
async function addNeedActionInner(input: { store: string; truckDay: string; flowerType: string; variety: string; grade: string; quantity: number; client: string }) {
  const me = await actorFor(input.store);
  await exclusive(async () => {
    const table = await freshTruckPlans();
    const truckDay = String(input.truckDay || "");
    const line = { flowerType: String(input.flowerType || ""), variety: String(input.variety || "").trim(), grade: String(input.grade || ""), quantity: Number(input.quantity), client: String(input.client || "").trim().slice(0, 120) };
    if (planConfirmed(table.rows, me.store, truckDay)) throw new Error("На эту фуру заказ уже подтверждён. Обновите страницу: спрос собираем на следующую");
    const refusal = needRefusal({ access: me.access, truckDay, today: localDayKey(), plan: buildCityPlan(table.rows, me.store, truckDay), ...line });
    if (refusal) throw new Error(refusal);
    await commitAtomic([planAppend("need", me.email, new Date().toISOString(), [{ store: me.store, truckDay, flowerType: line.flowerType, variety: line.variety, grade: line.grade, wholesale: line.quantity, retail: 0, note: line.client }])]);
  });
  touch(me.store);
}

async function removeNeedActionInner(storeRaw: string, planId: string) {
  const me = await actorFor(storeRaw);
  await exclusive(async () => {
    const table = await freshTruckPlans();
    const row = table.rows.find((r) => r.planId === String(planId || "") && r.store === me.store) ?? null;
    const refusal = needRemoveRefusal({ access: me.access, email: me.email, row, plan: buildCityPlan(table.rows, me.store, row?.truckDay ?? "") });
    if (refusal) throw new Error(refusal);
    await commitAtomic([planUpdate(row!.rowNumber, { Status: "cancelled", DoneAt: new Date().toISOString() })]);
  });
  touch(me.store);
}

/** Отправить предзаказ складу. Заказа ещё нет: склад сначала отвечает, что будет. */
async function sendTruckPlanActionInner(input: { store: string; deliveryDate: string; lines: TruckLineInput[]; note?: string }) {
  const me = await actorFor(input.store);
  const lines: TruckLineInput[] = (input.lines ?? []).map((l) => ({
    flowerType: String(l.flowerType || ""),
    variety: String(l.variety || "").trim(),
    grade: String(l.grade || ""),
    wholesale: Number(l.wholesale) || 0,
    retail: Number(l.retail) || 0,
  }));
  const cards = retailCardsOf(await listClients(), me.store).filter((c) => c.active);
  const refusal = truckOrderRefusal({ access: me.access, deliveryDate: input.deliveryDate, today: localDayKey(), lines, hasRetailCard: cards.length > 0 });
  if (refusal) throw new Error(refusal);
  const rows = await exclusive(async () => {
    const table = await freshTruckPlans();
    if (buildCityPlan(table.rows, me.store, input.deliveryDate).lines.length > 0) throw new Error("Предзаказ на эту фуру уже у склада. Чтобы изменить, отзовите его");
    if (planConfirmed(table.rows, me.store, input.deliveryDate)) throw new Error("На эту фуру заказ уже подтверждён. Дозаказать можно на странице «Фура»");
    const note = String(input.note ?? "").trim().slice(0, 300);
    // Одна позиция — одна строка: «просят 100» и «просят 200» одного сорта склад прочёл бы как две разные просьбы.
    const merged = new Map<string, TruckLineInput>();
    for (const l of lines) {
      if (l.wholesale + l.retail <= 0) continue;
      const key = `${l.flowerType}|${l.variety.toLowerCase()}|${l.grade}`;
      const prev = merged.get(key);
      if (prev) {
        prev.wholesale += l.wholesale;
        prev.retail += l.retail;
      } else merged.set(key, { ...l });
    }
    const rows = Array.from(merged.values());
    await commitAtomic([planAppend("pre", me.email, new Date().toISOString(), rows.map((l) => ({ ...l, store: me.store, truckDay: input.deliveryDate, note })))]);
    return rows;
  });
  touch(me.store);
  await notifyWarehouseOfTruckOrder({
    plan: { answerBy: answerDay(input.deliveryDate) },
    city: me.info.label,
    day: input.deliveryDate,
    byName: "",
    items: rows.map((l) => ({ flowerType: l.flowerType, quantity: l.wholesale + l.retail })),
    origin: siteOrigin(),
  });
}

/** Отозвать предзаказ, чтобы исправить. Спрос менеджеров остаётся, ответы склада пропадают: они были на другие цифры. */
async function recallTruckPlanActionInner(storeRaw: string, truckDay: string) {
  const me = await actorFor(storeRaw);
  await exclusive(async () => {
    const table = await freshTruckPlans();
    const plan = buildCityPlan(table.rows, me.store, String(truckDay || ""));
    const refusal = recallRefusal(me.access, plan);
    if (refusal) throw new Error(refusal);
    const ids = new Set(plan.lines.map((l) => l.planId));
    const now = new Date().toISOString();
    await commitAtomic(table.rows.filter((r) => ids.has(r.planId)).map((r) => planUpdate(r.rowNumber, { Status: "cancelled", DoneAt: now })));
  });
  touch(me.store);
}

/** Подтвердить: из ответа склада — обычный заказ на фуру. Заявки и закрытие предзаказа — одной записью (грабли 1.16). */
async function confirmTruckPlanActionInner(input: { store: string; truckDay: string; lines: { planId: string; wholesale: number; retail: number }[] }) {
  const me = await actorFor(input.store);
  const today = localDayKey();
  const truckDay = String(input.truckDay || "");
  const { built, split } = await exclusive(async () => {
    const table = await freshTruckPlans();
    const plan = buildCityPlan(table.rows, me.store, truckDay);
    const refusal = finalRefusal({ access: me.access, plan, truckDay, today });
    if (refusal) throw new Error(refusal);
    const lines = finalLines(plan, (input.lines ?? []).map((l) => ({ planId: String(l.planId || ""), wholesale: Number(l.wholesale), retail: Number(l.retail) })));
    if (typeof lines === "string") throw new Error(lines);
    const card = retailCardsOf(await listClients(), me.store).find((c) => c.active) ?? null;
    const orderRefusal = truckOrderRefusal({ access: me.access, deliveryDate: truckDay, today, lines, hasRetailCard: !!card });
    if (orderRefusal) throw new Error(orderRefusal);
    const { built, split } = await buildTruckOrder({ label: me.info.label, email: me.email, deliveryDate: truckDay, lines, note: plan.lines[0]?.note, card });
    const now = new Date().toISOString();
    const ids = new Set([...plan.lines, ...plan.needs].map((l) => l.planId));
    const orderIds = built.map((b) => b.orderId).join(",");
    await commitAtomic([...truckOrderOps(built), ...table.rows.filter((r) => ids.has(r.planId)).map((r) => planUpdate(r.rowNumber, { Status: "done", DoneAt: now, OrderIDs: orderIds }))]);
    return { built, split };
  });
  touch(me.store);
  revalidatePath("/orders");
  revalidatePath("/warehouse");
  revalidatePath("/retail");
  revalidatePath("/plans/regions");
  await notifyWarehouseOfTruckOrder({ city: me.info.label, day: truckDay, byName: "", items: [...split.wholesale, ...split.retail], origin: siteOrigin() });
  return { orders: built.map((b) => orderCode(b.orderId)) };
}

/** Ответ зав. складом: что будет и чего не будет. Можно отвечать частями и переотвечать, пока город не подтвердил. */
async function answerTruckPlanActionInner(input: { lines: AnswerLine[] }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const role = session.user.role ?? "";
  if (!canLoadTrucks(role)) throw new Error("На предзаказы городов отвечает зав. складом");
  const farm = role === ROLES.ADMIN ? null : session.user.farm ?? null;
  // Пустое производство у зав. складом — это не «все цветы» (грабли 1.10).
  if (role !== ROLES.ADMIN && !farm) throw new Error("У вас не указано производство. Попросите администратора заполнить его в «Настройках»");
  const email = session.user.email.toLowerCase();
  const { table, plan } = await exclusive(async () => {
    const table = await freshTruckPlans();
    const plan = planAnswer({
      rows: table.rows,
      lines: (input.lines ?? []).map((l) => ({ planId: String(l.planId || ""), quantity: Number(l.quantity), note: String(l.note ?? "") })),
      farm,
      today: localDayKey(),
    });
    if (typeof plan === "string") throw new Error(plan);
    const now = new Date().toISOString();
    const rowOf = new Map(table.rows.map((r) => [r.planId, r]));
    await commitAtomic(plan.map((a) => planUpdate(rowOf.get(a.row.planId)!.rowNumber, { Answer: a.quantity, AnswerNote: a.note, AnsweredAt: now, AnsweredBy: email })));
    return { table, plan };
  });
  touch();
  // Каждому городу — своё сообщение; не ушло — ответ всё равно на странице.
  const answered = new Map(plan.map((a) => [a.row.planId, a]));
  const cities = new Map(plan.map((a) => [`${a.row.store}|${a.row.truckDay}`, a.row]));
  for (const { store, truckDay } of cities.values()) {
    const code = normalizeStore(store) as StoreCode;
    if (!regionStoreInfo(code)) continue;
    const city = buildCityPlan(table.rows, store, truckDay);
    await notifyCityOfPlanAnswer({
      store: code,
      day: truckDay,
      missing: plan.filter((a) => a.row.store === store && a.row.truckDay === truckDay && a.quantity < askedOf(a.row)).map((a) => ({ name: `${a.row.variety} ${formatGrade(a.row.grade)}`, asked: askedOf(a.row), will: a.quantity, note: a.note })),
      waiting: city.lines.filter((l) => l.answer === null && !answered.has(l.planId)).length,
      finalBy: finalDay(truckDay),
      origin: siteOrigin(),
    });
  }
  return { positions: plan.length };
}

export async function addNeedAction(...args: Parameters<typeof addNeedActionInner>) {
  return guard(() => addNeedActionInner(...args));
}
export async function removeNeedAction(...args: Parameters<typeof removeNeedActionInner>) {
  return guard(() => removeNeedActionInner(...args));
}
export async function sendTruckPlanAction(...args: Parameters<typeof sendTruckPlanActionInner>) {
  return guard(() => sendTruckPlanActionInner(...args));
}
export async function recallTruckPlanAction(...args: Parameters<typeof recallTruckPlanActionInner>) {
  return guard(() => recallTruckPlanActionInner(...args));
}
export async function confirmTruckPlanAction(...args: Parameters<typeof confirmTruckPlanActionInner>) {
  return guard(() => confirmTruckPlanActionInner(...args));
}
export async function answerTruckPlanAction(...args: Parameters<typeof answerTruckPlanActionInner>) {
  return guard(() => answerTruckPlanActionInner(...args));
}
