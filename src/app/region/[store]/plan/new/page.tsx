import { redirect } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import RegionNav from "@/components/RegionNav";
import RegionDenied from "@/components/RegionDenied";
import TruckOrderForm from "@/components/TruckOrderForm";
import { shipDayLabel } from "@/lib/managerProfile";
import { listTruckPlans } from "@/lib/repo/truckPlan";
import { buildCityPlan, currentPlanDay } from "@/lib/truckPlan";
import { loadRegion } from "../../../load";
import { loadTruckCatalog } from "../../../catalog";

export const dynamic = "force-dynamic";

/** Составить предзаказ на фуру (22.12.2026, `truckPlan.ts`): количество стоит по подсказке, спрос менеджеров учтён. */
export default async function RegionPlanNewPage({ params }: { params: { store: string } }) {
  const r = await loadRegion(params.store);
  if (!r.access.view) return <RegionDenied city={r.info.label} />;
  const base = `/region/${r.store}`;
  const rows = await listTruckPlans();
  const day = currentPlanDay(rows, r.store, r.truckDay, r.today, r.hour);
  const plan = buildCityPlan(rows, r.store, day);
  // Составляет тот, кто заказывает; уже у склада — правят через «Отозвать», а не второй формой.
  if (!r.access.order || plan.stage !== "collect") redirect(`${base}/plan`);
  const { varieties, retailCard, catalog } = await loadTruckCatalog(r.store, r.today, plan.demand, plan.needs);
  return (
    <div>
      <PageHeader area="stock" title={`Предзаказ на фуру: ${r.info.label}`} subtitle="Что просим у склада. Он ответит, что будет" icon="truck" tabs={r.headerTabs} />
      {r.home.all && <RegionNav store={r.store} tabs={r.tabs} current={`${base}/plan/new`} />}
      <TruckOrderForm plan store={r.store} city={r.info.label} initialDate={day} minDate={r.today} truckDayLabel={shipDayLabel(day)} varieties={varieties} retailCard={retailCard} catalog={catalog} />
    </div>
  );
}
