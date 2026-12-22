import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import KpiTile from "@/components/KpiTile";
import PeriodPicker from "@/components/PeriodPicker";
import RegionNav from "@/components/RegionNav";
import RegionDenied from "@/components/RegionDenied";
import { monthFrom } from "@/app/plans/data";
import { loadRegion } from "../../load";
import { loadCityResults } from "../../resultData";

export const dynamic = "force-dynamic";

const tenge = (v: number) => `${(Math.round(v) || 0).toLocaleString("ru-RU")} ₸`;
const nf = (v: number) => Math.round(v).toLocaleString("ru-RU");

/** «Итог месяца» города (22.12.2026, `cityResult.ts`): план, потери, долг и прибыль — то, за что отвечает главный менеджер. */
export default async function RegionResultPage({ params, searchParams }: { params: { store: string }; searchParams?: { period?: string } }) {
  const r = await loadRegion(params.store);
  if (!r.access.view) return <RegionDenied city={r.info.label} />;
  const base = `/region/${r.store}`;
  const month = monthFrom(searchParams?.period);
  const header = <PageHeader area="stock" title={`Итог месяца: ${r.info.label}`} icon="wallet" tabs={r.headerTabs} actions={r.access.money ? <PeriodPicker period={month} /> : undefined} />;
  if (!r.access.money) {
    return (
      <div>
        {header}
        {r.home.all && <RegionNav store={r.store} tabs={r.tabs} current={`${base}/result`} />}
        <p className="card text-sm text-ink-secondary">Итог города видит главный менеджер города, РОП и администратор.</p>
      </div>
    );
  }
  const { rows } = await loadCityResults(month, r.store);
  const c = rows[0];
  const x = c.result;
  const pct = c.plan > 0 ? Math.round((x.sales / c.plan) * 100) : null;
  const lines: [string, number, string][] = [
    ["Продано клиентам города", x.sales, `${nf(x.stems)} шт., заявок: ${x.orders}`],
    ["Цветок по внутренней цене", -x.flower, "за сколько город взял то, что продал"],
    ["Фуры", -x.truckCost, x.trucks > 0 ? `рейсов: ${x.trucks}${x.truckUnknown ? ", цена рейса не вписана" : ""}` : "рейсов не было"],
    ["Потери в пути", -x.transitCost, x.transitStems > 0 ? `не доехало ${nf(x.transitStems)} шт.` : "по сверке нет"],
    ["Списания на складе города", -x.lossCost, x.lossStems > 0 ? `${nf(x.lossStems)} шт., вместе с пересчётом` : "нет"],
  ];
  const why = [x.unpriced > 0 ? `нет внутренней цены у ${nf(x.unpriced)} шт.` : "", x.truckUnknown ? "не вписана цена рейса" : ""].filter(Boolean).join(", ");
  return (
    <div>
      {header}
      {r.home.all && <RegionNav store={r.store} tabs={r.tabs} current={`${base}/result`} />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-5">
        <KpiTile icon="list" label="Продано" value={tenge(x.sales)} hint={pct === null ? "план на месяц не поставлен" : `${pct} % плана, план ${tenge(c.plan)}`} tone={pct !== null && pct >= 100 ? "good" : undefined} />
        <KpiTile icon="alert" label="Потери" value={`${nf(x.transitStems + x.lossStems)} шт.`} hint={`в пути ${nf(x.transitStems)}, на складе ${nf(x.lossStems)}`} tone={x.transitStems + x.lossStems > 0 ? "warn" : "good"} />
        <KpiTile icon="clock" label="Должны сейчас" value={tenge(c.debt)} hint={c.late > 0 ? `просрочено ${tenge(c.late)}` : "просрочки нет"} tone={c.late > 0 ? "bad" : "good"} href={`${base}/money`} />
        <KpiTile icon="wallet" label="Прибыль города" value={x.profit === null ? "не посчитать" : tenge(x.profit)} hint={x.profit === null ? why || "за месяц ничего не было" : "после цветка, фуры и потерь"} tone={x.profit === null ? undefined : x.profit < 0 ? "bad" : "good"} />
      </div>
      <section className="card !p-0 overflow-hidden" aria-label="Из чего сложился итог">
        <h2 className="px-4 sm:px-5 py-3 font-semibold text-[15px] border-b border-line-hairline">Из чего сложился итог</h2>
        {lines.map(([label, value, hint]) => (
          <div key={label} className="flex flex-wrap items-baseline gap-x-4 px-4 sm:px-5 py-2.5 border-b border-line-hairline text-sm">
            <span className="mr-auto min-w-0">
              {label}
              <span className="block text-xs text-ink-muted">{hint}</span>
            </span>
            <span className="tabular-nums whitespace-nowrap">{tenge(value)}</span>
          </div>
        ))}
        <div className="flex flex-wrap items-baseline gap-x-4 px-4 sm:px-5 py-3 font-semibold">
          <span className="mr-auto">Прибыль города</span>
          <span className={x.profit !== null && x.profit < 0 ? "text-status-critical tabular-nums" : "tabular-nums"}>{x.profit === null ? "не посчитать" : tenge(x.profit)}</span>
        </div>
        {why && (
          <p className="px-4 sm:px-5 pb-3 text-sm text-status-warning-ink">
            Прибыль не считаем: {why}.{" "}
            {r.role === "admin" ? (
              <Link href="/region/result" className="underline">
                Вписать в «Итогах городов»
              </Link>
            ) : (
              "Вписывает администратор."
            )}
          </p>
        )}
      </section>
      <p className="text-xs text-ink-muted mt-3">Зарплата и аренда города сюда не входят. Продажи наших магазинов тоже: CRM их пока не знает.</p>
    </div>
  );
}
