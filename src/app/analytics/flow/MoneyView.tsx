import Link from "next/link";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { listPayments } from "@/lib/repo/payments";
import { listUsers } from "@/lib/repo/users";
import { prefetchTables, SHEET_TABS } from "@/lib/sheets";
import { nameIndex } from "@/lib/personName";
import { localDayKey } from "@/lib/timezone";
import { DEBT_OVERDUE_DAYS } from "@/lib/constants";
import { buildFinanceAnalytics, moneyInsights } from "@/lib/financeAnalytics";
import KpiTile from "@/components/KpiTile";
import FinanceBreakdown from "@/components/FinanceBreakdown";
import { Card, FactsLine, Insights, SmallTable, deltaHint, mln, nf, pct } from "./parts";

/**
 * «Цифры за период → Деньги» (02.12.2026, владелец: «делать» на «аналитики склада, денег и теплиц свести так же, как
 * „Цифры за период“»). Тот же расчёт, что у «Оплаты → Аналитика» (`buildFinanceAnalytics`), но на ЛЮБОМ периоде и с
 * тем же отбором периода, что у цветка и продаж. Две оси времени, как в кассе: «выставлено» — счета заявок, оформленных
 * в периоде, и сколько по ним собрано; «поступило» — деньги, пришедшие в периоде за любые заявки. Долг — сейчас, по
 * всей базе: от периода он не зависит, и на странице это сказано.
 */
export default async function MoneyView({ from, to, prevFrom, prevTo }: { from: string; to: string; prevFrom: string; prevTo: string }) {
  await prefetchTables([SHEET_TABS.ORDERS, SHEET_TABS.ORDER_ITEMS, SHEET_TABS.CLIENTS, SHEET_TABS.PAYMENTS, SHEET_TABS.USERS]).catch(() => undefined);
  const [orders, payments, users] = await Promise.all([listOrdersWithItems(), listPayments().catch(() => []), listUsers().catch(() => [])]);
  const nameByEmail = new Map<string, string>(Object.entries(nameIndex(users)));
  const a = buildFinanceAnalytics({ orders, payments, nameByEmail, period: to.slice(0, 7), today: localDayKey(), range: { from, to, prevFrom, prevTo } });
  const c = a.current;
  const p = a.previous;
  const aging = a.debt.aging.filter((b) => b.amount > 0);
  const debtors = a.debtors.slice(0, 12);
  const facts = [
    { label: "Срок оплаты", value: c.daysToPay !== null ? `${Math.round(c.daysToPay)} дн.` : "—", note: c.closedOrders ? `закрыто оплатой ${nf(c.closedOrders)}` : undefined },
    { label: "Счетов", value: nf(c.orders), note: c.orders ? `отметка «отправлен» у ${nf(a.invoiceMarked)}` : undefined },
    { label: "Опт на город", value: c.cashInRegions ? mln(c.cashInRegions) : "—", note: c.cashInRegions ? "внутри «поступило»" : undefined },
    { label: "На реализации", value: a.debt.onConsignment ? mln(a.debt.onConsignment) : "—", note: a.debt.onConsignment ? "Пожарка, не долг" : undefined },
  ];

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-3">
        <KpiTile icon="order" label="Выставлено" value={mln(c.billed)} hint={deltaHint(c.billed, p.billed) || "счета заявок периода"} />
        <KpiTile icon="wallet" label="Поступило" value={mln(c.cashIn)} hint={deltaHint(c.cashIn, p.cashIn) || "по дню поступления"} />
        <KpiTile
          icon="check"
          label="Собрано по счетам"
          value={c.billed > 0 ? pct(c.collected, c.billed) : "—"}
          hint={c.billed > 0 ? `${mln(c.collected)} из ${mln(c.billed)}` : "счетов за период нет"}
          tone={c.billed > 0 ? (c.collected / c.billed >= 0.85 ? "good" : c.collected / c.billed < 0.5 ? "warn" : undefined) : undefined}
        />
        <KpiTile
          icon="alert"
          label="Долг сейчас"
          value={mln(a.debt.total)}
          hint={a.debt.total > 0 ? `просрочено ${mln(a.debt.overdue)} · клиентов ${nf(a.debt.clients)}` : "долгов нет"}
          tone={a.debt.overdue > 0 ? "bad" : a.debt.total > 0 ? "warn" : "good"}
          href="/finance/debts"
        />
      </div>
      <FactsLine facts={facts} />
      <Insights items={moneyInsights(a)} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <Card
          title="Менеджеры, компании, способ оплаты"
          hint={`«Выставлено» — счета заявок, оформленных в периоде; «собрано» — сколько по ним уже пришло. «Поступило» — деньги, пришедшие в периоде по дню поступления, за любые заявки. Долг и просрочка (дольше ${DEBT_OVERDUE_DAYS} дн. после доставки) — сейчас, по всей базе. Отменённые, наши магазины и объём на город без счёта не считаются.`}
        >
          <FinanceBreakdown rows={{ manager: a.byManager, company: a.byCompany, method: a.byMethod, terms: a.byTerms }} prevLabel="прошлому периоду" bare />
        </Card>

        <Card title="Выставлено и поступило по отрезкам" hint="До пяти недель — по семь дней от начала периода, дольше — по месяцам.">
          <SmallTable
            head={["Отрезок", "Выставлено", "Поступило", "Поступило к выставленному"]}
            rows={a.weeks.map((w) => [w.label, w.future ? "—" : mln(w.billed), w.future ? "—" : mln(w.cashIn), w.future ? "ещё впереди" : pct(w.cashIn, w.billed)])}
            empty="За период движений нет."
            min={420}
          />
        </Card>

        <Card
          fold
          title="Возраст долга"
          summary={a.debt.total > 0 ? `${mln(a.debt.total)} · заявок ${nf(a.debt.orders)} · просрочено ${pct(a.debt.overdue, a.debt.total)}` : "долгов нет"}
          hint="Долг сейчас по всей базе, по дням от доставки (нет даты — от оформления)."
        >
          <div className="mt-3 border-t border-line-hairline">
            <SmallTable head={["Сколько прошло после доставки", "Долг", "Заявок", "Доля"]} rows={aging.map((b) => [b.label, mln(b.amount), nf(b.orders), pct(b.amount, a.debt.total)])} empty="Долгов нет." />
          </div>
        </Card>

        <Card
          fold
          title="Кто должен"
          summary={debtors.length ? `клиентов ${nf(a.debtors.length)} · первый: ${debtors[0].name}` : "никто"}
          hint="Сначала у кого больше просрочено. Красным — обещал заплатить и не заплатил."
        >
          <div className="mt-3 border-t border-line-hairline">
            <SmallTable
              head={["Клиент", "Менеджер", "Долг", "Просрочено", "Дней", "Заявок"]}
              rows={debtors.map((d) => [`${d.brokenPromise ? "● " : ""}${d.name}`, d.managerName, mln(d.debt), d.overdue ? mln(d.overdue) : "—", nf(d.oldestDays), nf(d.orders)])}
              empty="Никто не должен."
              min={560}
            />
            <div className="px-4 sm:px-5 py-3 text-[13px] border-t border-line-hairline">
              <Link href="/finance/debts" className="font-medium text-accent hover:text-accent-hover">
                Долги и звонки →
              </Link>
              {a.debtors.length > debtors.length && <span className="text-ink-muted"> · ещё {nf(a.debtors.length - debtors.length)}</span>}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}
