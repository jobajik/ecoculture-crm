import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getFinanceSnapshot, type FinancePeriod } from "@/lib/finance";
import FinanceBoard from "@/components/FinanceBoard";
import { pack } from "@/lib/pack";
import PageHeader from "@/components/PageHeader";
import { financeTabsFor } from "./tabs";
import { canEditFinance } from "@/lib/financeAccess";
import { localDayKey } from "@/lib/timezone";
import PeriodStepper from "@/components/PeriodStepper";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const PERIODS: { key: FinancePeriod; label: string }[] = [
  { key: "day", label: "День" },
  { key: "week", label: "Неделя" },
  { key: "month", label: "Месяц" },
];

export default async function FinancePage({
  searchParams,
}: {
  searchParams: { period?: string; date?: string };
}) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role;
  // Смотреть могут трое (бухгалтер, админ, РОП), менять — только двое.
  // Разведено намеренно: у одной записи одна дверь, иначе за неразнесённую
  // оплату спросить будет не с кого (src/lib/financeAccess.ts).
  const canEdit = canEditFinance(role);

  // Открываемся на МЕСЯЦЕ, а не на дне.
  //
  // На дне страница честно показывала четыре нуля и пустую таблицу: заявки
  // сегодня ещё не оформляли, а деньги приходят по вчерашним и позавчерашним.
  // Бухгалтер заходила утром и видела пустоту при полутора миллионах долга —
  // ровно та же беда, что была у зав. складом с листом сборки. День и неделя
  // никуда не делись, они рядом кнопками.
  const period = (["day", "week", "month"] as const).includes(searchParams.period as FinancePeriod)
    ? (searchParams.period as FinancePeriod)
    : "month";

  const anchor = searchParams.date && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date) ? searchParams.date : "";
  const snapshot = await getFinanceSnapshot(period, anchor || undefined);

  return (
    <div className="space-y-5">
      <PageHeader
        area="money"
        title="Оплаты"
        subtitle="Две галочки — заявку можно отгружать."
        tabs={financeTabsFor(role)}
        actions={
          <div className="flex gap-1">
            {PERIODS.map((p) => (
              <Link
                key={p.key}
                // Выбранный день сохраняется: со «сентября» на «неделю» — неделя сентября.
                href={`/finance?period=${p.key}${anchor ? `&date=${anchor}` : ""}`}
                className={
                  period === p.key
                    ? "px-3 py-1.5 rounded-lg text-sm border border-accent/25 bg-accent-soft text-accent font-medium"
                    : "px-3 py-1.5 rounded-lg text-sm border border-line-hairline bg-surface text-ink-secondary hover:text-ink-primary"
                }
              >
                {p.label}
              </Link>
            ))}
          </div>
        }
      />

      {/* Листать назад: первого числа текущий месяц пуст, а несобранные деньги
          прошлого месяца бухгалтеру нужны каждый день. */}
      <PeriodStepper
        basePath="/finance"
        period={period}
        from={snapshot.from}
        to={snapshot.to}
        label={snapshot.periodLabel}
        today={localDayKey()}
      />

      {/* Человеку, у которого нет кнопок, надо сказать ПОЧЕМУ. Иначе он решит,
          что сайт сломался, — ровно так и вышло у бухгалтера, когда права
          пропали из-за сбоя связи с таблицей (грабли 1.14). */}
      {!canEdit && (
        <p className="text-sm text-ink-secondary bg-section-money-soft/60 rounded-lg px-3 py-2">
          Только <b>просмотр</b>: оплаты и счета отмечает бухгалтер.
        </p>
      )}

      <FinanceBoard packed={pack(snapshot)} canEdit={canEdit} />
    </div>
  );
}
