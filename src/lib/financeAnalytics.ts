import {
  DEBT_OVERDUE_DAYS,
  FARM_ORDER,
  MONEY_EPSILON,
  ORDER_STATUSES,
  farmLabel,
  getFarmFor,
  periodShift,
  weeksOfMonth,
} from "./constants";
import { hasNoClientInvoice, isConsignment, isNotASale, isRegionOrder } from "./orderKind";
import { invoiceByFarm, paidByFarm } from "./orderMoney";
import { splitPaymentByFlower } from "./cashByFlower";
import { toIsoDate } from "./sheetDate";
import type { OrderWithItems, Payment } from "./types";

// ---------------------------------------------------------------------------
// «Оплаты → Аналитика»: деньги за месяц в сравнении с прошлым.
//
// Две оси времени, и путать их нельзя (как в «Кассе по цветкам»):
//
// - **выставлено** — счета заявок, ОФОРМЛЕННЫХ в месяце (как продажи менеджеров
//   и остальные цифры «Оплат»); «собрано» — сколько по ним уже пришло;
// - **поступило** — деньги, ПРИШЕДШИЕ в месяце, за какие угодно заявки. Берётся
//   из журнала платежей по дню поступления. Деньги, внесённые до журнала одной
//   суммой (итог заявки больше суммы её платежей), ставятся на день первой
//   оплаты `PaidAt` — другого дня у них нет.
//
// Долг — СЕЙЧАС, по всей базе (как в «Долгах и звонках»): остаток по заявке,
// реализация (пожарка) долгом не считается, просрочка — от дня доставки (нет —
// от дня оформления) дольше `DEBT_OVERDUE_DAYS`.
//
// Считаются только заявки со счётом: отменённые, наши магазины и опт на город
// не выставляются. Поступления по опту на город в «поступило» входят (деньги-то
// пришли) и показываются отдельной строкой.
// ---------------------------------------------------------------------------

export interface FinanceMonth {
  /** Счета заявок, оформленных в месяце. */
  billed: number;
  orders: number;
  /** Из них уже пришло (не больше счёта). */
  collected: number;
  /** Пришло за месяц по дню поступления. */
  cashIn: number;
  /** Из него — поступления по опту на город. */
  cashInRegions: number;
  /** Строк журнала (поступлений) за месяц. */
  paymentLines: number;
  /** Медиана дней от доставки до полной оплаты по заявкам, закрытым в месяце. */
  daysToPay: number | null;
  /** Закрыто оплатой в месяце. */
  closedOrders: number;
  /** Из них оплачено до дня доставки. */
  prepaidOrders: number;
}

export interface FinanceBreakdownRow {
  key: string;
  label: string;
  orders: number;
  billed: number;
  prevBilled: number;
  /** Доля в выставленном, 0–100. */
  share: number;
  collected: number;
  /** Собрано от выставленного за месяц, 0–100; null — счетов нет. */
  collectedPercent: number | null;
  /** Поступило за месяц по дню поступления. */
  cashIn: number;
  prevCashIn: number;
  /** Долг сейчас (по всей базе). */
  debt: number;
  overdue: number;
  daysToPay: number | null;
}

export interface AgingBucket {
  key: string;
  label: string;
  amount: number;
  orders: number;
}

export interface DebtorRow {
  clientKey: string;
  clientId: string;
  name: string;
  managerName: string;
  orders: number;
  debt: number;
  overdue: number;
  /** Сколько дней самой старой неоплаченной заявке (от доставки). */
  oldestDays: number;
  /** Обещал заплатить: самая поздняя дата из обещаний по его долгам. */
  promisedAt: string;
  brokenPromise: boolean;
  terms: string;
}

export interface FinanceWeek {
  label: string;
  billed: number;
  cashIn: number;
  future: boolean;
}

export interface FinanceAnalytics {
  period: string;
  prevPeriod: string;
  current: FinanceMonth;
  previous: FinanceMonth;
  debt: {
    total: number;
    overdue: number;
    orders: number;
    clients: number;
    /** Остаток по реализации (пожарка) — не долг, но деньги ещё не пришли. */
    onConsignment: number;
    /** Обещали и не заплатили. */
    brokenPromises: number;
    brokenAmount: number;
    /** Отгружено целиком, а денег нет. */
    shippedUnpaid: number;
    aging: AgingBucket[];
  };
  byManager: FinanceBreakdownRow[];
  byCompany: FinanceBreakdownRow[];
  byMethod: FinanceBreakdownRow[];
  byTerms: FinanceBreakdownRow[];
  weeks: FinanceWeek[];
  debtors: DebtorRow[];
  /** Переплата по всей базе. */
  overpaid: number;
  /** Счёт отправлен (отметка есть) у заявок месяца. */
  invoiceMarked: number;
}

export const AGING_BUCKETS: { key: string; label: string; min: number; max: number }[] = [
  { key: "ahead", label: "доставка впереди", min: -Infinity, max: -1 },
  { key: "0-3", label: "0–3 дня", min: 0, max: DEBT_OVERDUE_DAYS },
  { key: "4-7", label: "4–7 дней", min: DEBT_OVERDUE_DAYS + 1, max: 7 },
  { key: "8-14", label: "8–14 дней", min: 8, max: 14 },
  { key: "15-30", label: "15–30 дней", min: 15, max: 30 },
  { key: "30+", label: "больше 30", min: 31, max: Infinity },
];

const NO_METHOD = "не указан";
const NO_TERMS = "условия не указаны";

const day = (s: string | null | undefined) => toIsoDate(s || "").slice(0, 10);
const monthOf = (d: string) => d.slice(0, 7);
const amountOf = (o: OrderWithItems) => o.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);

function daysBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`).getTime();
  const b = new Date(`${to}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Поступление — деньги с днём, заявкой, способом и компанией. */
interface Inflow {
  orderId: string;
  day: string;
  amount: number;
  method: string;
  /** Пусто — делить по долям счёта. */
  farm: string;
}

/**
 * Отрезки произвольного периода для таблицы «выставлено и поступило»: до 5 недель — по семь дней от начала, дольше —
 * по календарным месяцам. Подпись — «01.12–07.12» или «декабрь».
 */
export function rangeChunks(from: string, to: string): { label: string; from: string; to: string }[] {
  const out: { label: string; from: string; to: string }[] = [];
  const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
  const add = (d: string, n: number) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  };
  if (!from || !to || from > to) return out;
  if (daysBetween(from, to) < 35) {
    for (let a = from; a <= to; a = add(a, 7)) {
      const b = add(a, 6) > to ? to : add(a, 6);
      out.push({ label: a === b ? dm(a) : `${dm(a)}–${dm(b)}`, from: a, to: b });
    }
    return out;
  }
  const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = periodShift(m, 1)) {
    const first = `${m}-01`;
    const last = add(`${periodShift(m, 1)}-01`, -1);
    out.push({ label: MONTHS[Number(m.slice(5, 7)) - 1], from: first < from ? from : first, to: last > to ? to : last });
  }
  return out;
}

export function buildFinanceAnalytics(input: {
  orders: OrderWithItems[];
  payments: Payment[];
  nameByEmail: Map<string, string>;
  period: string;
  today: string;
  /**
   * Произвольный период вместо месяца («Цифры за период → Деньги», 02.12.2026): дни включительно и такой же отрезок
   * перед ним для сравнения. Без него считается календарный месяц `period` против предыдущего, как раньше.
   */
  range?: { from: string; to: string; prevFrom: string; prevTo: string };
}): FinanceAnalytics {
  const { orders, payments, nameByEmail, period, today, range } = input;
  const prevPeriod = periodShift(period, -1);
  /** В какой отрезок попадает день: текущий, прошлый или никакой. */
  const slotOf = (d: string): "cur" | "prev" | "" => {
    if (!d) return "";
    if (range) return d >= range.from && d <= range.to ? "cur" : d >= range.prevFrom && d <= range.prevTo ? "prev" : "";
    const m = monthOf(d);
    return m === period ? "cur" : m === prevPeriod ? "prev" : "";
  };
  const who = (email: string) => nameByEmail.get((email || "").toLowerCase()) ?? (email || "без менеджера");

  const live = orders.filter((o) => o.status !== ORDER_STATUSES.CANCELLED);
  const sales = live.filter((o) => !isNotASale(o) && day(o.createdAt));
  const moneyOrders = new Map(live.filter((o) => !hasNoClientInvoice(o) || isRegionOrder(o)).map((o) => [o.orderId, o]));

  // --- Поступления: журнал + то, что внесено до него одной суммой ------------
  const inflows: Inflow[] = [];
  const journalSum = new Map<string, number>();
  const lastPayDay = new Map<string, string>();
  for (const p of payments) {
    const o = moneyOrders.get(p.orderId);
    if (!o) continue;
    const d = day(p.date) || day(p.createdAt);
    if (!d) continue;
    inflows.push({ orderId: p.orderId, day: d, amount: p.amount, method: p.method || o.paymentMethod || NO_METHOD, farm: p.farm });
    journalSum.set(p.orderId, (journalSum.get(p.orderId) ?? 0) + p.amount);
    if (p.amount > 0 && (!lastPayDay.has(p.orderId) || d > lastPayDay.get(p.orderId)!)) lastPayDay.set(p.orderId, d);
  }
  for (const o of moneyOrders.values()) {
    const rest = o.paidAmount - (journalSum.get(o.orderId) ?? 0);
    const d = day(o.paidAt);
    if (rest > MONEY_EPSILON && d) {
      inflows.push({ orderId: o.orderId, day: d, amount: rest, method: o.paymentMethod || NO_METHOD, farm: "" });
      if (!lastPayDay.has(o.orderId) || d > lastPayDay.get(o.orderId)!) lastPayDay.set(o.orderId, d);
    }
  }

  /** Деньги поступления по компаниям: у платежа компания своя, иначе — по долям счёта. */
  function inflowByFarm(f: Inflow): Map<string, number> {
    if (f.farm) return new Map([[f.farm, f.amount]]);
    const o = moneyOrders.get(f.orderId)!;
    const byFlower = splitPaymentByFlower({ status: o.status, paidAt: "", paidAmount: Math.abs(f.amount), items: o.items });
    const out = new Map<string, number>();
    const sign = f.amount < 0 ? -1 : 1;
    for (const [flower, amt] of byFlower) {
      const farm = getFarmFor(flower) ?? "";
      out.set(farm, (out.get(farm) ?? 0) + sign * amt);
    }
    if (out.size === 0) out.set("", f.amount);
    return out;
  }

  // --- Когда заявку закрыли оплатой ------------------------------------------
  const closedOn = new Map<string, string>();
  for (const o of sales) {
    const amt = amountOf(o);
    if (amt <= MONEY_EPSILON || amt - o.paidAmount > MONEY_EPSILON) continue;
    const d = lastPayDay.get(o.orderId) ?? day(o.paidAt);
    if (d) closedOn.set(o.orderId, d);
  }
  const payLag = (o: OrderWithItems) => daysBetween(o.deliveryDate || day(o.createdAt), closedOn.get(o.orderId)!);

  function month(p: "cur" | "prev", filter: (o: OrderWithItems) => boolean = () => true): FinanceMonth {
    const billedOrders = sales.filter((o) => slotOf(day(o.createdAt)) === p && filter(o));
    const flows = inflows.filter((f) => slotOf(f.day) === p && filter(moneyOrders.get(f.orderId)!));
    const closed = sales.filter((o) => closedOn.has(o.orderId) && slotOf(closedOn.get(o.orderId)!) === p && filter(o));
    const lags = closed.map(payLag);
    return {
      billed: billedOrders.reduce((s, o) => s + amountOf(o), 0),
      orders: billedOrders.length,
      collected: billedOrders.reduce((s, o) => s + Math.min(Math.max(0, o.paidAmount), amountOf(o)), 0),
      cashIn: flows.reduce((s, f) => s + f.amount, 0),
      cashInRegions: flows.filter((f) => isRegionOrder(moneyOrders.get(f.orderId))).reduce((s, f) => s + f.amount, 0),
      paymentLines: flows.length,
      daysToPay: median(lags.map((d) => Math.max(0, d))),
      closedOrders: closed.length,
      prepaidOrders: lags.filter((d) => d < 0).length,
    };
  }

  // --- Долг сейчас -------------------------------------------------------------
  const debtOf = (o: OrderWithItems) => {
    const rest = amountOf(o) - o.paidAmount;
    return !isConsignment(o) && rest > MONEY_EPSILON ? rest : 0;
  };
  const ageOf = (o: OrderWithItems) => daysBetween(o.deliveryDate || day(o.createdAt), today);
  const isOverdue = (o: OrderWithItems) => ageOf(o) > DEBT_OVERDUE_DAYS;
  const debtors = sales.filter((o) => debtOf(o) > 0);
  const broken = debtors.filter((o) => o.promisedAt && o.promisedAt < today);

  const aging: AgingBucket[] = AGING_BUCKETS.map((b) => {
    const inB = debtors.filter((o) => ageOf(o) >= b.min && ageOf(o) <= b.max);
    return { key: b.key, label: b.label, amount: inB.reduce((s, o) => s + debtOf(o), 0), orders: inB.length };
  });

  // --- Разрезы -------------------------------------------------------------------
  type Acc = Omit<FinanceBreakdownRow, "share" | "collectedPercent" | "daysToPay"> & { lags: number[] };
  const blank = (key: string, label: string): Acc => ({
    key, label, orders: 0, billed: 0, prevBilled: 0, collected: 0, cashIn: 0, prevCashIn: 0, debt: 0, overdue: 0, lags: [],
  });
  function finish(map: Map<string, Acc>, order?: string[]): FinanceBreakdownRow[] {
    const total = [...map.values()].reduce((s, r) => s + r.billed, 0);
    const rows = [...map.values()]
      .filter((r) => r.billed || r.prevBilled || r.cashIn || r.prevCashIn || r.debt)
      .map(({ lags, ...r }) => ({
        ...r,
        share: total > 0 ? (r.billed / total) * 100 : 0,
        collectedPercent: r.billed > 0 ? (r.collected / r.billed) * 100 : null,
        daysToPay: median(lags.map((d) => Math.max(0, d))),
      }));
    if (order) return rows.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    return rows.sort((a, b) => b.billed - a.billed || b.cashIn - a.cashIn || b.debt - a.debt);
  }

  /** Разрез, где заявка целиком принадлежит одной строке. */
  function byOrderKey(keyOf: (o: OrderWithItems) => { key: string; label: string }): FinanceBreakdownRow[] {
    const map = new Map<string, Acc>();
    const acc = (o: OrderWithItems) => {
      const k = keyOf(o);
      if (!map.has(k.key)) map.set(k.key, blank(k.key, k.label));
      return map.get(k.key)!;
    };
    for (const o of sales) {
      const m = slotOf(day(o.createdAt));
      const r = acc(o);
      if (m === "cur") {
        r.orders += 1;
        r.billed += amountOf(o);
        r.collected += Math.min(Math.max(0, o.paidAmount), amountOf(o));
      } else if (m === "prev") r.prevBilled += amountOf(o);
      const debt = debtOf(o);
      if (debt > 0) {
        r.debt += debt;
        if (isOverdue(o)) r.overdue += debt;
      }
      const closed = closedOn.get(o.orderId);
      if (closed && slotOf(closed) === "cur") r.lags.push(payLag(o));
    }
    for (const f of inflows) {
      const o = moneyOrders.get(f.orderId)!;
      if (hasNoClientInvoice(o)) continue;
      const m = slotOf(f.day);
      if (m === "cur") acc(o).cashIn += f.amount;
      else if (m === "prev") acc(o).prevCashIn += f.amount;
    }
    return finish(map);
  }

  const byManager = byOrderKey((o) => ({ key: (o.managerEmail || "").toLowerCase(), label: who(o.managerEmail) }));
  const byTerms = byOrderKey((o) => {
    const t = (o.clientPaymentTerms || "").trim();
    return { key: t || NO_TERMS, label: t || NO_TERMS };
  });

  // По компаниям: счёт — по позициям, оплата — по разбивке заявки (paidByFarm).
  const companyMap = new Map<string, Acc>(FARM_ORDER.map((f) => [f, blank(f, farmLabel(f))]));
  for (const o of sales) {
    const invoice = invoiceByFarm(o.items);
    const paid = paidByFarm(o, invoice);
    const amt = amountOf(o);
    const m = slotOf(day(o.createdAt));
    const debt = debtOf(o);
    for (const part of invoice) {
      const r = companyMap.get(part.farm) ?? blank(part.farm, farmLabel(part.farm));
      companyMap.set(part.farm, r);
      const got = Math.min(Math.max(0, paid.find((x) => x.farm === part.farm)?.amount ?? 0), part.amount);
      if (m === "cur") {
        r.orders += 1;
        r.billed += part.amount;
        r.collected += got;
      } else if (m === "prev") r.prevBilled += part.amount;
      if (debt > 0 && amt > 0) {
        const share = Math.max(0, part.amount - got);
        r.debt += share;
        if (isOverdue(o)) r.overdue += share;
      }
    }
  }
  for (const f of inflows) {
    const m = slotOf(f.day);
    if (!m) continue;
    for (const [farm, amt] of inflowByFarm(f)) {
      if (!farm) continue;
      const r = companyMap.get(farm) ?? blank(farm, farmLabel(farm));
      companyMap.set(farm, r);
      if (m === "cur") r.cashIn += amt;
      else r.prevCashIn += amt;
    }
  }
  const byCompany = finish(companyMap, FARM_ORDER);

  // По способу — только поступления: у счёта способа нет, есть у денег.
  const methodMap = new Map<string, Acc>();
  for (const f of inflows) {
    const m = slotOf(f.day);
    if (!m) continue;
    const key = f.method || NO_METHOD;
    const r = methodMap.get(key) ?? blank(key, key);
    methodMap.set(key, r);
    if (m === "cur") {
      r.cashIn += f.amount;
      r.orders += 1;
    } else r.prevCashIn += f.amount;
  }
  const byMethod = finish(methodMap).sort((a, b) => b.cashIn - a.cashIn);

  // --- Недели ------------------------------------------------------------------
  const weeks: FinanceWeek[] = (range ? rangeChunks(range.from, range.to) : weeksOfMonth(period)).map((w) => {
    const inW = (d: string) => d >= w.from && d <= w.to;
    return {
      label: w.label,
      billed: sales.filter((o) => inW(day(o.createdAt))).reduce((s, o) => s + amountOf(o), 0),
      cashIn: inflows.filter((f) => inW(f.day)).reduce((s, f) => s + f.amount, 0),
      future: w.from > today,
    };
  });

  // --- Должники ------------------------------------------------------------------
  const debtorMap = new Map<string, DebtorRow>();
  for (const o of debtors) {
    const key = o.clientId || o.clientName.trim().toLowerCase() || o.orderId;
    const row = debtorMap.get(key) ?? {
      clientKey: key,
      clientId: o.clientId,
      name: o.clientName || "(без названия)",
      managerName: who(o.managerEmail),
      orders: 0,
      debt: 0,
      overdue: 0,
      oldestDays: 0,
      promisedAt: "",
      brokenPromise: false,
      terms: (o.clientPaymentTerms || "").trim(),
    };
    row.orders += 1;
    row.debt += debtOf(o);
    if (isOverdue(o)) row.overdue += debtOf(o);
    row.oldestDays = Math.max(row.oldestDays, ageOf(o));
    if (o.promisedAt && o.promisedAt > row.promisedAt) row.promisedAt = o.promisedAt;
    if (o.promisedAt && o.promisedAt < today) row.brokenPromise = true;
    debtorMap.set(key, row);
  }

  const inPeriod = sales.filter((o) => slotOf(day(o.createdAt)) === "cur");
  return {
    period,
    prevPeriod,
    current: month("cur"),
    previous: month("prev"),
    debt: {
      total: debtors.reduce((s, o) => s + debtOf(o), 0),
      overdue: debtors.filter(isOverdue).reduce((s, o) => s + debtOf(o), 0),
      orders: debtors.length,
      clients: debtorMap.size,
      onConsignment: sales
        .filter(isConsignment)
        .reduce((s, o) => s + Math.max(0, amountOf(o) - o.paidAmount), 0),
      brokenPromises: broken.length,
      brokenAmount: broken.reduce((s, o) => s + debtOf(o), 0),
      shippedUnpaid: debtors
        .filter((o) => o.status === ORDER_STATUSES.SHIPPED)
        .reduce((s, o) => s + debtOf(o), 0),
      aging,
    },
    byManager,
    byCompany,
    byMethod,
    byTerms,
    weeks,
    debtors: [...debtorMap.values()].sort((a, b) => b.overdue - a.overdue || b.debt - a.debt),
    overpaid: sales.reduce((s, o) => s + Math.max(0, o.paidAmount - amountOf(o)), 0),
    invoiceMarked: inPeriod.filter((o) => o.invoiceSentAt).length,
  };
}

/**
 * «Главное за период» по деньгам («Цифры за период → Деньги», 02.12.2026): только то, что видно из цифр и на что можно
 * повлиять. Сначала то, что требует решения. Долг — сейчас и по всей базе, остальное — за выбранный отрезок.
 */
export function moneyInsights(a: FinanceAnalytics): { level: "good" | "warn" | "bad" | "info"; text: string }[] {
  const out: { level: "good" | "warn" | "bad" | "info"; text: string }[] = [];
  const m = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₸`;
  const pc = (x: number, y: number) => (y > 0 ? Math.round((x / y) * 100) : 0);
  const c = a.current;
  const p = a.previous;
  if (a.debt.total > 0) {
    const share = pc(a.debt.overdue, a.debt.total);
    if (share >= 30) out.push({ level: share >= 50 ? "bad" : "warn", text: `Просрочено ${m(a.debt.overdue)} — это ${share} % всего долга (${m(a.debt.total)}).` });
    const top = a.debtors[0] && [...a.debtors].sort((x, y) => y.debt - x.debt)[0];
    if (top && pc(top.debt, a.debt.total) >= 30) out.push({ level: "warn", text: `${top.name} держит ${pc(top.debt, a.debt.total)} % всего долга: ${m(top.debt)}.` });
  }
  if (a.debt.brokenPromises > 0) out.push({ level: "bad", text: `Обещали заплатить и не заплатили: заявок ${a.debt.brokenPromises} на ${m(a.debt.brokenAmount)}.` });
  if (a.debt.shippedUnpaid > 0) out.push({ level: "warn", text: `Цветок уже у клиентов, а денег нет: ${m(a.debt.shippedUnpaid)}.` });
  if (p.cashIn > 0 && c.cashIn > 0) {
    const d = Math.round(((c.cashIn - p.cashIn) / p.cashIn) * 100);
    if (d <= -15) out.push({ level: "warn", text: `Поступило на ${-d} % меньше, чем за такой же срок перед этим: ${m(c.cashIn)} против ${m(p.cashIn)}.` });
    else if (d >= 15) out.push({ level: "good", text: `Поступило на ${d} % больше, чем за такой же срок перед этим: ${m(c.cashIn)} против ${m(p.cashIn)}.` });
  }
  if (c.billed > 0) {
    const got = pc(c.collected, c.billed);
    out.push({ level: got >= 85 ? "good" : "info", text: `По счетам периода собрано ${got} %: ${m(c.collected)} из ${m(c.billed)}.` });
  }
  // Менеджер, у которого по счетам периода собрано заметно хуже общего (и счетов не на копейки).
  if (c.billed > 0) {
    const all = pc(c.collected, c.billed);
    const weak = a.byManager.filter((r) => r.billed >= c.billed * 0.1 && r.collectedPercent !== null && r.collectedPercent < all - 20).sort((x, y) => (x.collectedPercent ?? 0) - (y.collectedPercent ?? 0))[0];
    if (weak) out.push({ level: "warn", text: `${weak.label}: по счетам периода собрано ${Math.round(weak.collectedPercent ?? 0)} % при ${all} % в целом.` });
  }
  if (c.daysToPay !== null && c.closedOrders >= 5) out.push({ level: "info", text: `Обычный срок оплаты: ${Math.round(c.daysToPay)} дн. после доставки${c.prepaidOrders > 0 ? `; до доставки оплачено ${pc(c.prepaidOrders, c.closedOrders)} % заявок` : ""}.` });
  if (a.overpaid > 0) out.push({ level: "info", text: `Переплата по всей базе: ${m(a.overpaid)}.` });
  return out;
}
