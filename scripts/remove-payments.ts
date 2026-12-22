/*
 * Удалить платежи клиента за названные дни — по решению владельца (14.12.2026, из чата бухгалтерии: «12.11 и 19.11
 * удалить оплаты Алымкулова»). Кнопка сайта такого не даёт: у отгруженной заявки платёж, внесённый не сегодня, удалить
 * нельзя (`removePaymentRefusal`) — это защита от случайной правки, а не запрет владельцу.
 *
 *   npx tsx scripts/remove-payments.ts <json> [--yes]
 *   json: { "client": ["Алымкулов"], "dates": ["2026-11-12", "2026-11-19"], "reason": "…", "from": "2026-11-01",
 *           "expectCount": 2, "expectTotal": 6115800 }   (expect… — предохранитель: другое число или сумма — отказ)
 *
 * Клиент ищется по слову в имени заявки или карточки. Без --yes — показ: заявки клиента с `from`, все их платежи, и
 * какие из них попадают под дни (по ДНЮ ПЛАТЕЖА; отдельно помечены платежи, у которых на этот день приходится только
 * день внесения или день заявки, — их скрипт не трогает). С --yes: копия таблицы, затем по каждому платежу — то же, что
 * делает кнопка «Удалить платёж»: строка журнала платежей, итог заявки (`writeTotalsAfter`), запись в журнале денег.
 * Платёж, пришедший по счёту Kaspi, не удаляется (деньги реально пришли на Kaspi, а сверка вернула бы его) — он
 * печатается отдельно. Почты не печатаются.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { getOrderById, listOrdersWithItems } from "../src/lib/repo/orders";
import { listClients } from "../src/lib/repo/clients";
import { deletePayment, listPayments } from "../src/lib/repo/payments";
import { listKaspiInvoices } from "../src/lib/repo/kaspiInvoices";
import { logMoney } from "../src/lib/repo/moneyLog";
import { writeTotalsAfter } from "../src/lib/paymentWrite";
import { createBackup } from "../src/lib/backup";
import { orderCode } from "../src/lib/paymentStage";
import { FARM_LABELS, MONEY_LOG_ACTIONS } from "../src/lib/constants";
import { localDayKey } from "../src/lib/timezone";
import { forgetReads } from "../src/lib/sheets";

const OWNER = "y.sadakbayev@gmail.com";
const money = (v: number) => `${Math.round(v).toLocaleString("ru-RU")} ₸`;
const dmy = (d: string) => (d || "").slice(0, 10).split("-").reverse().join(".");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const yes = process.argv.includes("--yes");
  if (!file) throw new Error("Укажите файл JSON");
  const spec = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")) as { client: string[] | string; dates: string[]; reason?: string; from?: string; expectCount?: number; expectTotal?: number };
  const words = (Array.isArray(spec.client) ? spec.client : [spec.client]).map((w) => w.trim().toLowerCase()).filter(Boolean);
  const dates = new Set((spec.dates || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  if (!words.length || !dates.size) throw new Error("Нужны client (слово в имени) и dates (ГГГГ-ММ-ДД)");
  const from = spec.from || "2026-01-01";
  const reason = (spec.reason || "по решению владельца").trim();

  const [orders, clients, payments, invoices] = await Promise.all([listOrdersWithItems(), listClients(), listPayments({ fresh: true }), listKaspiInvoices({ fresh: true })]);
  const hit = (s: string | null | undefined) => words.some((w) => (s || "").toLowerCase().includes(w));
  const cards = clients.filter((c) => hit(c.name) || hit(c.shopName) || hit(c.contactPerson));
  const cardIds = new Set(cards.map((c) => c.clientId));
  console.log(`Карточки клиента: ${cards.length ? cards.map((c) => `${c.name} (${c.city || "—"})`).join("; ") : "не найдены"}`);
  const mine = orders.filter((o) => (hit(o.clientName) || (o.clientId && cardIds.has(o.clientId))) && (o.createdAt || "").slice(0, 10) >= from).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!mine.length) return console.log(`Заявок этого клиента с ${dmy(from)} нет.`);
  const byInvoice = new Set(invoices.map((i) => i.paymentId).filter(Boolean));
  const targets: typeof payments = [];
  const kaspi: typeof payments = [];
  console.log(`\nЗаявки с ${dmy(from)} (${mine.length}) и их платежи:`);
  for (const o of mine) {
    const own = payments.filter((p) => p.orderId === o.orderId).sort((a, b) => a.date.localeCompare(b.date));
    console.log(`  №${orderCode(o.orderId)} · ${o.clientName} · создана ${dmy(localDayKey(new Date(o.createdAt)))} · доставка ${dmy(o.deliveryDate)} · ${o.status} · сумма ${money(o.totalAmount)} · получено ${money(o.paidAmount)}`);
    for (const p of own) {
      const byDay = dates.has(p.date);
      const near = !byDay && (dates.has((p.createdAt || "").slice(0, 10)) || dates.has(localDayKey(new Date(o.createdAt))) || dates.has(o.deliveryDate));
      const viaKaspi = byInvoice.has(p.paymentId) || /kaspi-сч[её]т/i.test(p.note || "");
      if (byDay) (viaKaspi ? kaspi : targets).push(p);
      console.log(`      ${byDay ? (viaKaspi ? "KASPI →" : "УДАЛИТЬ→") : near ? "рядом   " : "        "} платёж за ${dmy(p.date)} · ${money(p.amount)} · ${p.method || "—"}${p.farm ? ` · ${FARM_LABELS[p.farm] ?? p.farm}` : ""} · внесён ${dmy((p.createdAt || "").slice(0, 10))}${p.note ? ` · «${p.note.slice(0, 60)}»` : ""}`);
    }
    if (!own.length) console.log("      платежей в журнале нет");
  }
  console.log(`\nПод дни ${Array.from(dates).map(dmy).join(", ")} попадают: ${targets.length} платеж(ей) на ${money(targets.reduce((s, p) => s + p.amount, 0))}${kaspi.length ? `; ещё ${kaspi.length} по счёту Kaspi на ${money(kaspi.reduce((s, p) => s + p.amount, 0))} — их не трогаю` : ""}`);
  if (!yes) return console.log("Только показ. Удалить: --yes");
  if (!targets.length) return console.log("Удалять нечего.");
  // Предохранитель: удаляем ровно то, что владелец видел и подтвердил. Нашлось другое число или другая сумма — стоп.
  const sum = Math.round(targets.reduce((x, p) => x + p.amount, 0));
  if ((spec.expectCount !== undefined && spec.expectCount !== targets.length) || (spec.expectTotal !== undefined && Math.round(spec.expectTotal) !== sum)) {
    throw new Error(`Ждали ${spec.expectCount ?? "?"} платеж(ей) на ${spec.expectTotal ?? "?"} ₸, а нашлось ${targets.length} на ${sum} ₸ — ничего не удалено`);
  }

  await sleep(8000);
  const backup = await createBackup();
  console.log(`Копия таблицы: ${backup.title}`);
  for (const p of targets) {
    forgetReads();
    const order = await getOrderById(p.orderId);
    if (!order) {
      console.log(`  №${orderCode(p.orderId)}: заявки нет — платёж не трогаю`);
      continue;
    }
    await deletePayment(p.paymentId);
    const after = await writeTotalsAfter(order, p.farm, -p.amount, OWNER, "");
    await logMoney({
      actorEmail: OWNER,
      orderId: order.orderId,
      action: MONEY_LOG_ACTIONS.PAYMENT_REMOVED,
      details: `Удалён платёж ${money(p.amount)} за ${dmy(p.date)} · ${p.method} · ${reason}`,
      amountBefore: order.paidAmount,
      amountAfter: after,
    });
    console.log(`  №${orderCode(order.orderId)}: удалён платёж ${money(p.amount)} за ${dmy(p.date)} · получено ${money(order.paidAmount)} → ${money(after)}`);
    await sleep(1500);
  }
  forgetReads();
  const left = (await listPayments({ fresh: true })).filter((p) => targets.some((t) => t.paymentId === p.paymentId));
  console.log(left.length ? `ВНИМАНИЕ: в журнале осталось ${left.length} из удаляемых платежей` : "Проверка чтением: удалённых платежей в журнале нет.");
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
