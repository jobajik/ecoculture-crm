import Link from "next/link";
import clsx from "clsx";
import type { DayUser } from "@/lib/myDay/greeting";
import { buildAgronomistDay } from "@/lib/myDay/agronomist";
import { listBatches } from "@/lib/repo/batches";
import { listWriteoffs } from "@/lib/repo/writeoffs";
import { getSettings } from "@/lib/repo/settings";
import { prefetchTables, SHEET_TABS } from "@/lib/sheets";
import { localDayKey } from "@/lib/timezone";
import { getStockSnapshot } from "@/lib/stock";
import { forecastByWeek } from "@/app/plans/data";
import { loadGreenhouse, loadIntake } from "@/lib/repo/greenhouse";
import { decimal } from "@/lib/formatNumber";
import StockAgeCard from "./StockAgeCard";
import KpiTile from "../KpiTile";
import PlanProgress from "../PlanProgress";
import DayCard, { DayEmpty, DayRow } from "./DayCard";

/**
 * «Мой день» агронома (02.12.2026): срезано сегодня, неделя и месяц против своего прогноза, какой выходит цветок,
 * сколько лежит и сколько списали. Только свой цветок. Цифры считает чистая `buildAgronomistDay` под
 * `scripts/check-myday-agronomist.ts`; запись дня в теплице читается отдельно и не обязана прочитаться
 * (вторая таблица): не ответила — строки просто нет (грабли 1.14).
 */
const num = (n: number) => Math.round(n).toLocaleString("ru-RU");
const SHELF_NAME: Record<string, string> = { rose: "роза", chrysanthemum: "хризантема", chrysanthemum_rf: "хризантема Rose Farm", eustoma: "эустома" };
const pct = (a: number, b: number): number | null => (b > 0 ? (a / b) * 100 : null);

/** Что уже внесено в журнал теплицы за сегодня: у Rose Farm — приёмка, у Есентая — срезка. null — не прочиталось. */
async function greenhouseToday(farm: string, today: string): Promise<number | null> {
  try {
    if (farm === "rose_farm") {
      const rows = await loadIntake(farm);
      return rows.filter((r) => r.date === today && r.kind === "accept").reduce((s, r) => s + r.qty, 0);
    }
    const data = await loadGreenhouse(farm);
    return data.harvest.filter((h) => h.date === today).reduce((s, h) => s + h.qty, 0);
  } catch {
    return null;
  }
}

export default async function MyDayAgronomist({ user }: { user: DayUser }) {
  const farm = user.farm ?? "";
  await prefetchTables([SHEET_TABS.BATCHES, SHEET_TABS.WRITEOFFS, SHEET_TABS.SETTINGS, SHEET_TABS.HARVEST_FORECAST, SHEET_TABS.HARVEST_MIX]);
  const now = new Date();
  const today = localDayKey(now);
  const [batches, writeoffs, settings, forecast, logged] = await Promise.all([
    listBatches(),
    listWriteoffs().catch(() => []),
    getSettings(),
    forecastByWeek(today.slice(0, 7)).catch(() => ({})),
    greenhouseToday(farm, today),
  ]);
  const stock = await getStockSnapshot(now, { batches, settings }, farm, { store: "" });
  const day = buildAgronomistDay({ farm, batches, writeoffs, forecast, today });
  const { month, week } = day;
  const rose = farm === "rose_farm";
  const weekTone = week && week.expected > 0 ? (week.fact >= week.expected * 0.95 ? "good" : week.fact >= week.expected * 0.85 ? "warn" : "bad") : undefined;
  const monthTone = month.percent === null ? undefined : month.percent >= 95 ? "good" : month.percent >= 85 ? "warn" : "bad";
  const shelfNote = day.flowers.filter((f) => settings.shelfLifeDays[f]).map((f) => `${SHELF_NAME[f] ?? f} ${settings.shelfLifeDays[f]}`).join(" · ") + " дн.";
  const maxWeek = Math.max(1, ...month.weeks.map((w) => Math.max(w.plan, w.fact)));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="text-sm text-ink-secondary">
          {logged === null
            ? "Журнал теплицы сейчас не прочитался."
            : logged > 0
              ? `В журнале теплицы за сегодня: ${num(logged)} шт.`
              : `В журнале теплицы за сегодня записей ещё нет.`}
        </div>
        <div className="flex gap-2 ml-auto">
          <Link href="/greenhouse/day" className="btn-primary">
            {rose ? "Внести приёмку" : "Внести день"}
          </Link>
          <Link href="/forecast" className="btn-secondary">
            Прогноз срезки
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <KpiTile
          icon="leaf"
          label="Срезано сегодня"
          value={`${num(day.today.stems)} шт.`}
          hint={day.today.stems > 0 ? `принято партий: ${day.today.batches} · вчера ${num(day.today.yesterday)}` : `склад ещё не принимал · вчера ${num(day.today.yesterday)}`}
        />
        <KpiTile
          icon="calendar"
          label={week ? `Неделя, ${week.label}` : "Неделя"}
          value={`${num(week?.fact ?? 0)} шт.`}
          hint={!week || week.plan <= 0 ? "прогноза на неделю нет" : `прогноз ${num(week.plan)} · к сегодня ${num(week.expected)}`}
          tone={!week || week.plan <= 0 ? "warn" : weekTone}
          href="/forecast"
        />
        <KpiTile
          icon="chart"
          label="Месяц: к прогнозу на сегодня"
          value={month.percent === null ? `${num(month.fact)} шт.` : `${Math.round(month.percent)} %`}
          hint={month.plan <= 0 ? "прогноз на месяц не загружен" : `срезано ${num(month.fact)} из ${num(month.plan)} · к сегодня ${num(month.expected)}`}
          tone={month.plan <= 0 ? "warn" : monthTone}
          href="/forecast"
        />
        <KpiTile
          icon="box"
          label="Лежит на складе"
          value={`${num(stock.totalStems)} шт.`}
          hint={stock.criticalStems > 0 ? `${num(stock.criticalStems)} дольше срока` : stock.totalStems > 0 ? "всё в сроке" : "склад пуст"}
          tone={stock.criticalStems > 0 ? "bad" : stock.warningStems > 0 ? "warn" : stock.totalStems > 0 ? "good" : undefined}
        />
      </div>

      {month.noForecast.length > 0 && (
        <div className="card text-sm flex flex-wrap items-center gap-x-3 gap-y-2">
          <span>
            Нет прогноза на {month.noForecast.length === 1 ? "неделю" : "недели"}: <b className="font-semibold">{month.noForecast.join("; ")}</b>. Без него план отгрузок и продажи считаются вслепую.
          </span>
          <Link href="/forecast" className="btn-secondary ml-auto">
            Загрузить прогноз
          </Link>
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-5 items-start">
        <div className="xl:col-span-3 min-w-0 space-y-5">
          <DayCard tone="forecast" icon="chart" title="Месяц по неделям" hint="срезано против прогноза" link={{ href: "/forecast", label: "Прогноз" }} flush={false}>
            {month.plan <= 0 && month.fact <= 0 ? (
              <div className="text-sm text-ink-secondary">Ни прогноза, ни срезки за этот месяц пока нет.</div>
            ) : (
              <>
                {month.plan > 0 && (
                  <div className="mb-4">
                    <PlanProgress percent={pct(month.fact, month.plan)} pace={pct(month.expected, month.plan) ?? 0} />
                    <div className="text-xs text-ink-muted mt-1.5">Риска на полоске: сколько должно быть срезано к сегодня по прогнозу.</div>
                  </div>
                )}
                <div className="space-y-3">
                  {month.weeks.map((w) => (
                    <div key={w.code} className={clsx("grid grid-cols-[92px_minmax(0,1fr)_auto] gap-3 items-center text-[13px]", w.state === "future" && "opacity-60")}>
                      <span className={clsx("truncate", w.state === "current" && "font-semibold")}>{w.label}</span>
                      <span className="space-y-1" aria-hidden="true">
                        <span className="block h-1.5 rounded-full bg-surface-sunk overflow-hidden">
                          <span className="block h-full bg-line-strong" style={{ width: `${(w.plan / maxWeek) * 100}%` }} />
                        </span>
                        <span className="block h-1.5 rounded-full bg-surface-sunk overflow-hidden">
                          <span className="block h-full bg-accent" style={{ width: `${(w.fact / maxWeek) * 100}%` }} />
                        </span>
                      </span>
                      <span className="tabular-nums text-right whitespace-nowrap">
                        <b className="font-semibold">{w.state === "future" ? "—" : num(w.fact)}</b>
                        <span className="text-ink-muted"> из {w.plan > 0 ? num(w.plan) : "—"}</span>
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-4 text-xs text-ink-muted mt-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-1.5 rounded-full bg-line-strong" aria-hidden="true" /> прогноз
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-1.5 rounded-full bg-accent" aria-hidden="true" /> срезано
                  </span>
                </div>
              </>
            )}
          </DayCard>

          <StockAgeCard buckets={stock.ageBuckets} total={stock.totalStems} shelfNote={shelfNote} />
        </div>

        <div className="xl:col-span-2 min-w-0 space-y-5">
          <DayCard tone="forecast" icon="leaf" title="Какой цветок выходит" hint="за месяц">
            {month.byFlower.length === 0 && <DayEmpty>За этот месяц срезки ещё нет.</DayEmpty>}
            {month.byFlower.map((f) => (
              <DayRow
                key={f.flowerType}
                right={
                  <span className="text-[13px] whitespace-nowrap">
                    {f.topPercent === null ? <span className="text-ink-muted">срезки нет</span> : <><b className="font-semibold">{decimal(f.topPercent, 0)} %</b> <span className="text-ink-muted">высшая</span></>}
                  </span>
                }
              >
                <div className="text-sm font-semibold">{f.label}</div>
                <div className="text-[13px] text-ink-secondary">
                  срезано {num(f.fact)}
                  {f.plan > 0 ? ` из ${num(f.plan)} по прогнозу` : " · прогноза нет"}
                </div>
              </DayRow>
            ))}
          </DayCard>

          <DayCard
            tone={day.writeoffs.stems > 0 ? "warn" : "good"}
            icon="alert"
            title="Списано за 7 дней"
            count={day.writeoffs.stems > 0 ? `${num(day.writeoffs.stems)} шт.` : undefined}
            countTone="wait"
            hint={day.writeoffs.percent !== null && day.writeoffs.stems > 0 ? `${decimal(day.writeoffs.percent, 1)} % от срезанного за те же дни` : undefined}
          >
            {day.writeoffs.stems === 0 && <DayEmpty>За неделю по вашему цветку ничего не списали.</DayEmpty>}
            {day.writeoffs.reasons.map((r) => (
              <DayRow key={r.reason} right={<span className="font-display font-semibold text-sm tabular-nums">{num(r.stems)}</span>}>
                <div className="text-sm">{r.reason}</div>
              </DayRow>
            ))}
          </DayCard>
        </div>
      </div>
    </div>
  );
}
