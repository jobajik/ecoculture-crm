import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import PageHeader from "@/components/PageHeader";
import PeriodPicker from "@/components/PeriodPicker";
import RegionCostsForm from "@/components/RegionCostsForm";
import { monthFrom } from "@/app/plans/data";
import { ROLES } from "@/lib/constants";
import { loadCityResults } from "../resultData";

export const dynamic = "force-dynamic";

const tenge = (v: number) => `${(Math.round(v) || 0).toLocaleString("ru-RU")} ₸`;
const nf = (v: number) => Math.round(v).toLocaleString("ru-RU");

/** «Итоги городов» — сравнение регионов для владельца и РОПа (22.12.2026, `cityResult.ts`). Цены вписывает администратор. */
export default async function RegionResultsPage({ searchParams }: { searchParams?: { period?: string } }) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role ?? "";
  const month = monthFrom(searchParams?.period);
  const allowed = role === ROLES.ADMIN || role === ROLES.SALES_HEAD;
  const header = <PageHeader area="stock" title="Итоги городов" subtitle="Кто сколько заработал после цветка, фуры и потерь" icon="wallet" actions={allowed ? <PeriodPicker period={month} /> : undefined} />;
  if (!allowed) {
    return (
      <div>
        {header}
        <p className="card text-sm text-ink-secondary">Итоги городов видят администратор и РОП.</p>
      </div>
    );
  }
  const { rows, costs } = await loadCityResults(month);
  return (
    <div>
      {header}
      <p className="mb-4 text-sm">
        <Link href="/region" className="text-accent hover:underline">
          Все города
        </Link>
      </p>
      <div className="card !p-0 overflow-hidden mb-5">
        <div className="table-scroll table-cards">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-muted border-b border-line-hairline">
                <th className="px-4 sm:px-5 py-2.5 font-medium">Город</th>
                <th className="px-3 py-2.5 font-medium text-right">Продано</th>
                <th className="px-3 py-2.5 font-medium text-right">План</th>
                <th className="px-3 py-2.5 font-medium text-right">Потери, шт.</th>
                <th className="px-3 py-2.5 font-medium text-right">Просрочено</th>
                <th className="px-4 sm:px-5 py-2.5 font-medium text-right">Прибыль</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.store} className="border-b border-line-hairline last:border-0">
                  <td data-label="Город" className="px-4 sm:px-5 py-2.5">
                    <Link href={`/region/${c.store}/result?period=${month}`} className="font-medium text-accent hover:underline">
                      {c.label}
                    </Link>
                  </td>
                  <td data-label="Продано" className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{tenge(c.result.sales)}</td>
                  <td data-label="План" className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{c.plan > 0 ? `${Math.round((c.result.sales / c.plan) * 100)} %` : "не поставлен"}</td>
                  <td data-label="Потери, шт." className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{nf(c.result.transitStems + c.result.lossStems)}</td>
                  <td data-label="Просрочено" className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{c.late > 0 ? tenge(c.late) : "нет"}</td>
                  <td data-label="Прибыль" className="px-4 sm:px-5 py-2.5 text-right tabular-nums whitespace-nowrap font-medium">
                    {c.result.profit === null ? <span className="text-ink-muted font-normal">{c.result.unpriced > 0 ? "нет цен" : c.result.truckUnknown ? "нет цены рейса" : "не было"}</span> : <span className={c.result.profit < 0 ? "text-status-critical" : ""}>{tenge(c.result.profit)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {role === ROLES.ADMIN && <RegionCostsForm pricePct={costs.pricePct} cities={rows.map((r) => ({ store: r.store, label: r.label, truck: costs.truck[r.store] ?? null }))} />}
      <p className="text-xs text-ink-muted mt-3">Зарплата и аренда городов сюда не входят. Продажи наших магазинов тоже: CRM их пока не знает.</p>
    </div>
  );
}
