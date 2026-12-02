import { ORDER_STATUSES, formatGrade, MONEY_EPSILON } from "../constants";
import { addDaysToKey } from "../dayKey";
import { formatDay } from "../formatDate";
import { orderStage, type StageTone } from "../orderStage";
import { orderCode } from "../paymentStage";
import { buildShopDay, isOwnClientOrder, isRetailOrder, shopDeliveries, territoriesFor, type ShopDayRow, type ShopDayTotals } from "../retail";
import type { Client, OrderWithItems } from "../types";

/**
 * «Мой день» менеджера розницы (02.12.2026, владелец: «делай» на «Мой день для розницы и агронома» — до этого у
 * розницы на главной стояла общая сводка склада).
 *
 * Его вопросы с утра: каким магазинам на завтра ещё нет заявки, что едет в магазины сегодня и уехало ли, в какие
 * точки давно не возили и что с его клиентскими заявками (менеджер розницы продаёт и мелким клиентам). Новых правил
 * здесь нет: день по магазинам — `buildShopDay`, давность — `shopDeliveries`, своя клиентская заявка —
 * `isOwnClientOrder`, этап — `orderStage`. Только раскладка по карточкам. Проверка — `check-myday-retail`.
 */
export const STALE_SHOP_DAYS = 7;

export interface RetailTodayRow {
  clientId: string;
  name: string;
  orderId: string;
  code: string;
  stems: number;
  shipped: number;
  stage: string;
  tone: StageTone;
}

export interface RetailClientRow {
  orderId: string;
  code: string;
  client: string;
  amount: number;
  debt: number;
  stage: string;
  tone: StageTone;
  delivery: string;
  lateDays: number;
}

export interface RetailDay {
  territories: string[];
  tomorrowDate: string;
  /** Магазины на завтра: без заявки первыми. */
  tomorrow: { rows: ShopDayRow[]; totals: ShopDayTotals; missing: number };
  today: { rows: RetailTodayRow[]; stems: number; shipped: number; shops: number };
  /** Действующие точки, куда не возили неделю и дольше (или ни разу), и на завтра заявки нет. */
  stale: { clientId: string; name: string; city: string; days: number }[];
  /** Свои клиентские заявки, которые ещё не закрыты (не отгружены или не оплачены). */
  clients: { rows: RetailClientRow[]; debt: number; open: number };
  /** Сколько ушло в магазины за 7 дней по дню доставки, включая сегодня. */
  week: { stems: number; amount: number; shops: number };
}

const stemsOf = (o: OrderWithItems) => o.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
const shippedOf = (o: OrderWithItems) => o.items.reduce((s, i) => s + (Number(i.shippedQuantity) || 0), 0);
const amountOf = (o: OrderWithItems) => o.items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0);

export function buildRetailDay(input: { role: string; email: string; clients: Client[]; orders: OrderWithItems[]; today: string; now: Date }): RetailDay {
  const { today } = input;
  const territories = territoriesFor(input.role);
  const tomorrowDate = addDaysToKey(today, 1);
  const cancelled = ORDER_STATUSES.CANCELLED;
  const shops = input.clients.map((c) => ({ clientId: c.clientId, name: c.name, city: c.city, retail: c.retail, active: c.active }));
  const mine = input.orders.filter((o) => o.status !== cancelled && isRetailOrder(o) && territories.includes((o.retail ?? "").trim()));

  const sheet = buildShopDay({
    shops,
    orders: input.orders,
    date: tomorrowDate,
    territories,
    positionLabel: (variety, grade) => `${variety} ${formatGrade(grade)}`,
    cancelledStatus: cancelled,
  });
  const tomorrowRows = [...sheet.rows.filter((r) => r.empty), ...sheet.rows.filter((r) => !r.empty)];

  const shopName = new Map(input.clients.map((c) => [c.clientId, c.name]));
  const todayRows: RetailTodayRow[] = mine
    .filter((o) => (o.deliveryDate || "") === today)
    .map((o) => {
      const st = orderStage(o, today);
      return {
        clientId: o.clientId ?? "",
        name: shopName.get(o.clientId ?? "") || o.clientName || "Магазин",
        orderId: o.orderId,
        code: orderCode(o.orderId),
        stems: stemsOf(o),
        shipped: shippedOf(o),
        stage: st.label,
        tone: st.tone,
      };
    })
    // Не уехавшие первыми: за ними и надо следить.
    .sort((a, b) => Number(a.shipped >= a.stems) - Number(b.shipped >= b.stems) || a.name.localeCompare(b.name, "ru"));

  const deliveries = shopDeliveries(mine, cancelled, input.now);
  const coveredTomorrow = new Set(sheet.rows.filter((r) => !r.empty).map((r) => r.clientId));
  const stale = input.clients
    .filter((c) => c.active && territories.includes((c.retail ?? "").trim()) && !coveredTomorrow.has(c.clientId))
    .map((c) => ({ clientId: c.clientId, name: c.name, city: c.city, days: deliveries.get(c.clientId)?.daysSinceLast ?? -1 }))
    .filter((r) => r.days < 0 || r.days >= STALE_SHOP_DAYS)
    // Ни разу не возили стоит в конце: это чаще новая карточка, чем забытая точка.
    .sort((a, b) => (a.days < 0 ? 1 : 0) - (b.days < 0 ? 1 : 0) || b.days - a.days || a.name.localeCompare(b.name, "ru"));

  const clientRows: RetailClientRow[] = input.orders
    .filter((o) => o.status !== cancelled && isOwnClientOrder(o, input.email))
    .map((o) => {
      const st = orderStage(o, today);
      const debt = Math.max(0, (o.totalAmount || 0) - (o.paidAmount || 0));
      return { o, st, debt: debt > MONEY_EPSILON ? debt : 0 };
    })
    .filter((x) => x.st.key !== "shipped" || x.debt > 0)
    .sort((a, b) => b.st.lateDays - a.st.lateDays || (a.o.deliveryDate || "9").localeCompare(b.o.deliveryDate || "9"))
    .map(({ o, st, debt }) => ({
      orderId: o.orderId,
      code: orderCode(o.orderId),
      client: o.clientName || "Клиент",
      amount: o.totalAmount || 0,
      debt,
      stage: st.label,
      tone: st.tone,
      delivery: o.deliveryDate ? formatDay(o.deliveryDate) : "без даты",
      lateDays: st.lateDays,
    }));

  const weekFrom = addDaysToKey(today, -6);
  const weekOrders = mine.filter((o) => (o.deliveryDate || "") >= weekFrom && (o.deliveryDate || "") <= today);

  return {
    territories,
    tomorrowDate,
    tomorrow: { rows: tomorrowRows, totals: sheet.totals, missing: sheet.rows.filter((r) => r.empty).length },
    today: {
      rows: todayRows,
      stems: todayRows.reduce((s, r) => s + r.stems, 0),
      shipped: todayRows.reduce((s, r) => s + r.shipped, 0),
      shops: new Set(todayRows.map((r) => r.clientId)).size,
    },
    stale,
    clients: { rows: clientRows, debt: clientRows.reduce((s, r) => s + r.debt, 0), open: clientRows.length },
    week: {
      stems: weekOrders.reduce((s, o) => s + stemsOf(o), 0),
      amount: weekOrders.reduce((s, o) => s + amountOf(o), 0),
      shops: new Set(weekOrders.map((o) => o.clientId)).size,
    },
  };
}
