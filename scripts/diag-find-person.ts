/*
 * Найти человека по слову в имени — среди сотрудников, карточек клиентов и лидов (17.12.2026: владелец назвал клиента
 * по имени, а в заявке и в чате он мог быть записан иначе). Только чтение. Почты не печатаются, номера — хвостом.
 *
 *   npx tsx scripts/diag-find-person.ts <json>      json: {"words":["мейржан","меиржан","meirzhan"]}
 *
 * Слова — из файла: русские буквы из .bat портятся кодировкой. Ищется вхождение любого слова без учёта регистра и «ё».
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { prefetchTables, SHEET_TABS } from "../src/lib/sheets";
import { listClients } from "../src/lib/repo/clients";
import { listLeads } from "../src/lib/repo/leads";
import { listOrdersWithItems } from "../src/lib/repo/orders";
import { listUsers } from "../src/lib/repo/users";
import { ORDER_STATUSES, ROLE_LABELS } from "../src/lib/constants";

const norm = (s: string | null | undefined) => (s || "").toLowerCase().replace(/ё/g, "е").trim();
const tail = (phone: string | null | undefined) => `…${String(phone || "").replace(/\D/g, "").slice(-4)}`;

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Укажите файл JSON со словами");
  const words = ((JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as { words?: string[] }).words ?? []).map(norm).filter((w) => w.length >= 3);
  if (!words.length) throw new Error("Нужно хотя бы одно слово от трёх букв");
  const hit = (...texts: (string | null | undefined)[]) => texts.some((t) => words.some((w) => norm(t).includes(w)));
  await prefetchTables([SHEET_TABS.USERS, SHEET_TABS.CLIENTS, SHEET_TABS.LEADS, SHEET_TABS.ORDERS, SHEET_TABS.ORDER_ITEMS]);
  const [users, clients, leads, orders] = await Promise.all([listUsers(), listClients(), listLeads(), listOrdersWithItems()]);
  const nameOf = (email: string | null | undefined) => users.find((u) => norm(u.email) === norm(email))?.name || (email ? "нет в сотрудниках" : "без менеджера");

  console.log(`Слова: ${words.join(", ")}`);
  const staff = users.filter((u) => hit(u.name));
  console.log(`\nСотрудники: ${staff.length}`);
  for (const u of staff) console.log(`  ${u.name} · ${ROLE_LABELS[u.role] ?? u.role}${u.active ? "" : " · выключен"}`);

  const cards = clients.filter((c) => hit(c.name, c.contactPerson));
  console.log(`\nКарточки клиентов: ${cards.length}`);
  for (const c of cards) {
    const own = orders.filter((o) => o.clientId === c.clientId && o.status !== ORDER_STATUSES.CANCELLED).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    console.log(`  ${c.name} · контакт: ${c.contactPerson || "—"} · ${c.city || "город не указан"} · ${tail(c.phone)} · тип: ${c.clientType || "—"} · оплата: ${c.paymentTerms || "—"} / ${c.paymentMethod || "—"} · менеджер: ${nameOf(c.managerEmail)}${c.active === false ? " · выключена" : ""}`);
    console.log(`      заявок: ${own.length}${own[0] ? ` · последняя ${own[0].createdAt.slice(0, 10)} №${own[0].orderId.split("-").pop()} на ${Math.round(own[0].totalAmount).toLocaleString("ru-RU")} ₸, оформил ${nameOf(own[0].managerEmail)}` : ""}`);
  }

  const found = leads.filter((l) => hit(l.name, l.contactPerson));
  console.log(`\nЛиды: ${found.length}`);
  for (const l of found.slice(0, 20)) console.log(`  ${l.name} · контакт: ${l.contactPerson || "—"} · ${l.city || "—"} · ${tail(l.phone)} · стадия ${l.stage} · менеджер: ${nameOf(l.managerEmail)}${l.clientId ? " · есть карточка клиента" : ""}`);

  // Заявки, где это слово стоит в имени клиента (снимок на момент оформления) или в заметке, а карточки с таким именем нет.
  const byName = orders.filter((o) => hit(o.clientName, o.notes) && !cards.some((c) => c.clientId === o.clientId));
  console.log(`\nЗаявки с этим словом в имени клиента или заметке (карточка названа иначе): ${byName.length}`);
  for (const o of byName.slice(-10)) console.log(`  ${o.createdAt.slice(0, 10)} №${o.orderId.split("-").pop()} · ${o.clientName} · ${o.status} · оформил ${nameOf(o.managerEmail)} · заметка: ${(o.notes || "").slice(0, 80)}`);
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
