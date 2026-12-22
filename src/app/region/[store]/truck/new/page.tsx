import PageHeader from "@/components/PageHeader";
import RegionNav from "@/components/RegionNav";
import RegionDenied from "@/components/RegionDenied";
import TruckOrderForm from "@/components/TruckOrderForm";
import { shipDayLabel } from "@/lib/managerProfile";
import { loadRegion } from "../../../load";
import { loadTruckCatalog } from "../../../catalog";

export const dynamic = "force-dynamic";

/**
 * Новый заказ на фуру от города — форма менеджера города (`TruckOrderForm`, правила — `regionTruck.ts`). С 22.11.2026 —
 * списком: всё, что лежит на производстве, рядом остаток города, что уже едет и чего не хватает под заявки клиентов.
 */
export default async function RegionTruckNewPage({ params }: { params: { store: string } }) {
  const r = await loadRegion(params.store);
  if (!r.access.view) return <RegionDenied city={r.info.label} />;
  const base = `/region/${r.store}`;
  const header = <PageHeader area="stock" title={`Заказ на фуру — ${r.info.label}`} subtitle="Срочно, сразу складу: без предзаказа и ответа, что будет" icon="truck" tabs={r.headerTabs} />;
  if (!r.access.order) {
    return (
      <div>
        {header}
        {r.home.all && <RegionNav store={r.store} tabs={r.tabs} current={`${base}/truck/new`} />}
        <p className="card text-sm text-ink-secondary">
          {r.access.need ? "Заказ на фуру отправляет главный менеджер города. Что нужно вашим клиентам, впишите в «Предзаказ»." : "Заказ на фуру подаёт менеджер города. Посадить менеджера в город — «Настройки → Регионы»."}
        </p>
      </div>
    );
  }
  const { varieties, retailCard, catalog } = await loadTruckCatalog(r.store, r.today);

  return (
    <div>
      {header}
      {r.home.all && <RegionNav store={r.store} tabs={r.tabs} current={`${base}/truck/new`} />}
      <TruckOrderForm
        store={r.store}
        city={r.info.label}
        initialDate={r.truckDay}
        minDate={r.today}
        truckDayLabel={shipDayLabel(r.truckDay)}
        varieties={varieties}
        retailCard={retailCard}
        catalog={catalog}
      />
    </div>
  );
}
