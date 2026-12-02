/**
 * «Мой день» менеджера розницы (02.12.2026): магазины на завтра, что едет сегодня, забытые точки, свои клиенты.
 *
 * Стережём границы: чужое направление не видно, отменённое не в счёт, пустой магазин стоит первым, заявка клиенту
 * чужого менеджера не попадает, внутреннее перемещение не считается долгом.
 */
import { buildRetailDay } from "../src/lib/myDay/retail";
import type { Client, OrderWithItems } from "../src/lib/types";

let fails = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails += 1;
  console.log(`${ok ? "OK  " : "ПЛОХО"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

const TODAY = "2026-12-02";
const NOW = new Date(2026, 11, 2, 9, 0, 0);
const day = (shift: number) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + shift);
  return d.toISOString().slice(0, 10);
};
const shop = (id: string, name: string, retail = "almaty", active = true): Client => ({ clientId: id, name, city: "Алматы", retail, active } as unknown as Client);
type Item = { quantity: number; shippedQuantity?: number; unitPrice?: number };
function order(p: Partial<Omit<OrderWithItems, "items">> & { orderId: string; items: Item[] }): OrderWithItems {
  const items = p.items.map((i, n) => ({ itemId: `${p.orderId}-${n}`, orderId: p.orderId, flowerType: "rose", variety: "Jumilia", grade: "60", quantity: i.quantity, shippedQuantity: i.shippedQuantity ?? 0, unitPrice: i.unitPrice ?? 100 }));
  return {
    createdAt: `${day(-1)}T10:00:00`,
    managerEmail: "asem@x.kz",
    clientName: "Клиент",
    clientId: "",
    deliveryDate: TODAY,
    status: "new",
    managerConfirmed: true,
    paid: false,
    paidAmount: 0,
    retail: "",
    kind: "",
    direction: "",
    store: "",
    ...p,
    items,
    totalAmount: items.reduce((s, i) => s + i.quantity * i.unitPrice, 0),
  } as unknown as OrderWithItems;
}

const clients = [shop("S1", "Цветочник, Достык 27"), shop("S2", "Цветочник, Абая 10"), shop("S3", "Цветочник, Сейфуллина"), shop("S4", "Закрытый", "almaty", false), shop("R1", "Розница, Астана", "regions")];
const orders = [
  order({ orderId: "ORD-AAAA1", clientId: "S1", retail: "almaty", deliveryDate: day(1), items: [{ quantity: 300 }] }),
  order({ orderId: "ORD-AAAA2", clientId: "S2", retail: "almaty", deliveryDate: TODAY, items: [{ quantity: 200, shippedQuantity: 200 }] }),
  order({ orderId: "ORD-AAAA3", clientId: "S1", retail: "almaty", deliveryDate: TODAY, items: [{ quantity: 150 }] }),
  order({ orderId: "ORD-AAAA4", clientId: "S3", retail: "almaty", deliveryDate: day(-10), items: [{ quantity: 100, shippedQuantity: 100 }] }),
  order({ orderId: "ORD-AAAA5", clientId: "S2", retail: "almaty", deliveryDate: day(1), status: "cancelled", items: [{ quantity: 999 }] }),
  order({ orderId: "ORD-AAAA6", clientId: "R1", retail: "regions", deliveryDate: day(1), items: [{ quantity: 5000 }] }),
  // Свои клиентские заявки: одна ждёт оплаты, одна отгружена с долгом, одна закрыта; чужая не в счёт.
  order({ orderId: "ORD-BBBB1", clientName: "Салон Роза", deliveryDate: day(1), items: [{ quantity: 50, unitPrice: 300 }] }),
  order({ orderId: "ORD-BBBB2", clientName: "Кафе", deliveryDate: day(-2), status: "shipped", paidAmount: 5000, items: [{ quantity: 100, shippedQuantity: 100, unitPrice: 200 }] }),
  order({ orderId: "ORD-BBBB3", clientName: "Закрыта", deliveryDate: day(-3), status: "shipped", paid: true, paidAmount: 10000, items: [{ quantity: 100, shippedQuantity: 100, unitPrice: 100 }] }),
  order({ orderId: "ORD-BBBB4", clientName: "Чужой", managerEmail: "ilyas@x.kz", items: [{ quantity: 100 }] }),
];

const d = buildRetailDay({ role: "retail_almaty", email: "Asem@x.kz", clients, orders, today: TODAY, now: NOW });

console.log("\n— Магазины на завтра —");
check("день — завтра", d.tomorrowDate, day(1));
check("магазинов: только своё направление и действующие", d.tomorrow.totals.shops, 3);
check("с заявкой — один (отменённая не в счёт)", d.tomorrow.totals.covered, 1);
check("без заявки — два, и они первыми", [d.tomorrow.missing, d.tomorrow.rows.map((r) => r.empty)], [2, [true, true, false]]);
check("стебли завтра — без региона и без отменённой", d.tomorrow.totals.stems, 300);

console.log("\n— Сегодня в магазины —");
check("две заявки, не уехавшая первой", d.today.rows.map((r) => r.orderId), ["ORD-AAAA3", "ORD-AAAA2"]);
check("стебли и отгружено", [d.today.stems, d.today.shipped, d.today.shops], [350, 200, 2]);

console.log("\n— Давно не возили —");
check("точка с доставкой 10 дней назад; у кого завтра заявка или возили сегодня — нет", d.stale.map((s) => [s.clientId, s.days]), [["S3", 10]]);

console.log("\n— Свои клиенты —");
check("открытые: ждущая и отгруженная с долгом; закрытая и чужая — нет", d.clients.rows.map((r) => r.orderId).sort(), ["ORD-BBBB1", "ORD-BBBB2"]);
check("долг — остаток, магазины в долг не идут", d.clients.debt, 15000 + 15000);

console.log("\n— За 7 дней —");
check("по дню доставки, включая сегодня; завтра и 10 дней назад — нет", [d.week.stems, d.week.shops], [350, 2]);

console.log("\n— Границы —");
const reg = buildRetailDay({ role: "retail_regions", email: "x@x.kz", clients, orders, today: TODAY, now: NOW });
check("регионы видят только свои точки", [reg.tomorrow.totals.shops, reg.tomorrow.totals.stems], [1, 5000]);
const none = buildRetailDay({ role: "manager", email: "x@x.kz", clients, orders, today: TODAY, now: NOW });
check("роль без розницы — магазинов нет", [none.tomorrow.totals.shops, none.today.rows.length, none.stale.length], [0, 0, 0]);
const empty = buildRetailDay({ role: "retail_almaty", email: "a@x.kz", clients: [], orders: [], today: TODAY, now: NOW });
check("пустая база не роняет расчёт", [empty.tomorrow.totals.shops, empty.week.stems, empty.clients.debt], [0, 0, 0]);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nНЕ ПРОШЛО: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
