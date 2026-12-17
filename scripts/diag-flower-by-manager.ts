/*
 * Продажи одного цветка по менеджерам по неделям и средняя за неделю (17.12.2026, владелец: «скинь среднюю продажу по
 * розам по менеджерам в неделю»). Только чтение.
 *
 *   npx tsx scripts/diag-flower-by-manager.ts [цветок=rose] [недель=8]
 *   npx tsx scripts/diag-flower-by-manager.ts rose months [месяцев=3]   — по календарным месяцам («сколько роз продаёт
 *                                                                          в месяц каждый менеджер»): полные месяцы и
 *                                                                          отдельно текущий, неполный
 *
 * Недели — полные, с понедельника по воскресенье, до прошлого воскресенья включительно; текущая неполная неделя печатается
 * отдельно и в среднюю не идёт. Правила те же, что у рейтинга продаж: день — день оформления заявки (по Алматы),
 * отменённые не в счёт, перемещения в наши магазины, объём на город и реализация — не продажа (`isNotASale`). Продажа
 * записана на менеджера заявки. Почты не печатаются — только имена. В конце — строка JSON для разбора.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { prefetchTables, SHEET_TABS } from "../src/lib/sheets";
import { listOrdersWithItems } from "../src/lib/repo/orders";
import { listUsers } from "../src/lib/repo/users";
import { isNotASale } from "../src/lib/orderKind";
import { BOT_MANAGER_EMAIL } from "../src/lib/botIdentity";
import { FLOWER_TYPE_LABELS, ORDER_STATUSES, ROLE_LABELS } from "../src/lib/constants";
import { localDayKey } from "../src/lib/timezone";

const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const num = (n: number) => Math.round(n).toLocaleString("ru-RU");

async function main() {
  const flower = process.argv[2] || "rose";
  const byMonth = process.argv[3] === "months";
  const weeksCount = byMonth ? Math.min(12, Math.max(1, Math.round(Number(process.argv[4])) || 3)) : Math.min(26, Math.max(1, Math.round(Number(process.argv[3])) || 8));
  const today = localDayKey();
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 — понедельник
  // Начало текущего отрезка (неделя или месяц): всё с этого дня — «текущий, неполный» и в среднюю не идёт.
  const thisMonday = byMonth ? `${today.slice(0, 7)}-01` : addDays(today, -weekday);
  const monthStart = (back: number) => {
    const t = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    t.setUTCMonth(t.getUTCMonth() - back);
    return t.toISOString().slice(0, 10);
  };
  const weeks = Array.from({ length: weeksCount }, (_, i) => {
    if (byMonth) return { from: monthStart(weeksCount - i), to: addDays(monthStart(weeksCount - i - 1), -1) };
    const from = addDays(thisMonday, -7 * (weeksCount - i));
    return { from, to: addDays(from, 6) };
  });
  const unit = byMonth ? "мес" : "нед";
  const head = (w: { from: string }) => (byMonth ? `${w.from.slice(5, 7)}.${w.from.slice(0, 4)}` : dm(w.from));
  await prefetchTables([SHEET_TABS.ORDERS, SHEET_TABS.ORDER_ITEMS, SHEET_TABS.USERS]);
  const [orders, users] = await Promise.all([listOrdersWithItems(), listUsers()]);
  const who = new Map(users.map((u) => [u.email.trim().toLowerCase(), u]));
  const nameOf = (email: string) => (email === BOT_MANAGER_EMAIL ? "Бот" : (who.get(email)?.name || "").trim() || "без менеджера");
  const sales = orders.filter((o) => o.status !== ORDER_STATUSES.CANCELLED && !isNotASale(o) && o.createdAt);

  type Cell = { stems: number; amount: number; orders: number };
  const rows = new Map<string, { email: string; weeks: Cell[]; now: Cell }>();
  const empty = (): Cell => ({ stems: 0, amount: 0, orders: 0 });
  for (const o of sales) {
    const day = localDayKey(new Date(o.createdAt));
    const items = o.items.filter((i) => i.flowerType === flower && i.quantity > 0);
    if (!items.length) continue;
    const index = weeks.findIndex((w) => day >= w.from && day <= w.to);
    const current = day >= thisMonday && day <= today;
    if (index < 0 && !current) continue;
    const email = (o.managerEmail || "").trim().toLowerCase();
    const row = rows.get(email) ?? { email, weeks: weeks.map(empty), now: empty() };
    rows.set(email, row);
    const cell = current ? row.now : row.weeks[index];
    cell.orders++;
    for (const i of items) {
      cell.stems += i.quantity;
      cell.amount += i.quantity * i.unitPrice;
    }
  }
  const list = Array.from(rows.values())
    .map((r) => {
      const stems = r.weeks.reduce((s, c) => s + c.stems, 0);
      const amount = r.weeks.reduce((s, c) => s + c.amount, 0);
      const ordersCount = r.weeks.reduce((s, c) => s + c.orders, 0);
      const u = who.get(r.email);
      return {
        name: nameOf(r.email),
        role: r.email === BOT_MANAGER_EMAIL ? "бот" : u ? `${ROLE_LABELS[u.role] ?? u.role}${u.active ? "" : ", выключен"}` : "",
        weeks: r.weeks,
        now: r.now,
        stems,
        amount,
        orders: ordersCount,
        activeWeeks: r.weeks.filter((c) => c.stems > 0).length,
        avgStems: stems / weeksCount,
        avgAmount: amount / weeksCount,
        avgPrice: stems ? amount / stems : 0,
      };
    })
    .sort((a, b) => b.avgAmount - a.avgAmount);

  console.log(`${FLOWER_TYPE_LABELS[flower] ?? flower}: продажи по менеджерам, ${weeksCount} полных ${byMonth ? "месяцев" : "недель"} ${dm(weeks[0].from)} – ${dm(weeks[weeksCount - 1].to)} (сегодня ${today})`);
  console.log(`\n${"Менеджер".padEnd(22)} ${weeks.map((w) => head(w).padStart(9)).join("")}   ${`в сред./${unit}`.padStart(12)} ${`₸ в сред./${unit}`.padStart(14)} ${"ср. цена".padStart(9)}  отрезков с продажами`);
  for (const r of list) console.log(`${r.name.slice(0, 22).padEnd(22)} ${r.weeks.map((c) => (c.stems ? num(c.stems) : "·").padStart(9)).join("")}   ${num(r.avgStems).padStart(12)} ${num(r.avgAmount).padStart(14)} ${num(r.avgPrice).padStart(9)}  ${r.activeWeeks} из ${weeksCount}${r.role ? ` · ${r.role}` : ""}`);
  const total = weeks.map((_, i) => list.reduce((s, r) => s + r.weeks[i].stems, 0));
  const totalAmount = list.reduce((s, r) => s + r.amount, 0);
  const totalStems = total.reduce((s, v) => s + v, 0);
  console.log(`${"Все".padEnd(22)} ${total.map((v) => num(v).padStart(9)).join("")}   ${num(totalStems / weeksCount).padStart(12)} ${num(totalAmount / weeksCount).padStart(14)} ${num(totalStems ? totalAmount / totalStems : 0).padStart(9)}`);
  console.log(`\n${byMonth ? "Текущий месяц" : "Текущая неделя"} с ${dm(thisMonday)} по ${dm(today)} (${byMonth ? "неполный" : "неполная"}, в среднюю не идёт): ${list.filter((r) => r.now.stems).map((r) => `${r.name} ${num(r.now.stems)} шт. на ${num(r.now.amount)} ₸`).join("; ") || "продаж нет"}`);
  console.log(`FLOWER_BY_MANAGER_JSON:${JSON.stringify({ flower, today, weeks, thisMonday, rows: list })}`);
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
