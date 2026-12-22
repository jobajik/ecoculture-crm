import Link from "next/link";
import clsx from "clsx";
import PageHeader from "@/components/PageHeader";
import RegionNav from "@/components/RegionNav";
import RegionDenied from "@/components/RegionDenied";
import TruckNeeds from "@/components/TruckNeeds";
import TruckPlanConfirm from "@/components/TruckPlanConfirm";
import { FLOWER_TYPE_LABELS, farmLabel, formatGrade, getFarmFor } from "@/lib/constants";
import { formatMoment } from "@/lib/formatDate";
import { shipDayLabel } from "@/lib/managerProfile";
import { listTruckPlans } from "@/lib/repo/truckPlan";
import { listVarietiesByType } from "@/lib/repo/varieties";
import { FINAL_HOUR, answerDay, askedOf, buildCityPlan, currentPlanDay, finalDay, finalDefault, finalLate, finalRefusal, planConfirmed } from "@/lib/truckPlan";
import { loadRegion } from "../../load";

export const dynamic = "force-dynamic";

/**
 * «Предзаказ» города (22.12.2026, правила — `truckPlan.ts`): спрос клиентов → запрос складу → ответ склада → подтверждение.
 * Открытый предзаказ прошлого срока не теряется: пока он у склада, страница показывает его, а не следующую фуру.
 */
export default async function RegionPlanPage({ params }: { params: { store: string } }) {
  const r = await loadRegion(params.store);
  if (!r.access.view) return <RegionDenied city={r.info.label} />;
  const [rows, varieties] = await Promise.all([listTruckPlans(), listVarietiesByType()]);
  const base = `/region/${r.store}`;
  const nf = (n: number) => n.toLocaleString("ru-RU");
  const day = currentPlanDay(rows, r.store, r.truckDay, r.today, r.hour);
  const ordered = r.truckDay !== day && planConfirmed(rows, r.store, r.truckDay);
  const plan = buildCityPlan(rows, r.store, day);
  const late = finalLate(day, r.today, r.hour);
  const wait = finalRefusal({ access: r.access, plan, truckDay: day, today: r.today });
  const silent = Array.from(new Set(plan.lines.filter((l) => l.answer === null).map((l) => farmLabel(getFarmFor(l.flowerType)))));
  const short = (d: string) => shipDayLabel(d);

  const steps = [
    { title: "Спрос и предзаказ", hint: "менеджеры города", done: plan.stage !== "collect", now: plan.stage === "collect" },
    { title: "Ответ склада", hint: `до конца дня: ${short(answerDay(day))}`, done: plan.stage === "answered", now: plan.stage === "asked" },
    { title: "Подтверждение", hint: `до ${FINAL_HOUR}:00: ${short(finalDay(day))}`, done: false, now: plan.stage === "answered" },
    { title: "Фура", hint: short(day), done: false, now: false },
  ];

  return (
    <div>
      <PageHeader
        area="stock"
        title={`Предзаказ на фуру: ${r.info.label}`}
        subtitle={`Фура: ${short(day)}`}
        icon="truck"
        tabs={r.headerTabs}
        actions={
          r.access.order && plan.stage === "collect" ? (
            <Link href={`${base}/plan/new`} className="btn-primary">
              Составить предзаказ
            </Link>
          ) : undefined
        }
      />
      {r.home.all && <RegionNav store={r.store} tabs={r.tabs} current={`${base}/plan`} />}

      {ordered && (
        <p className="mb-5 text-sm text-status-good-ink bg-status-good/10 rounded-lg px-3 py-2">
          Заказ на фуру {short(r.truckDay)} подтверждён, он на странице{" "}
          <Link href={`${base}/truck`} className="underline">
            «Фура»
          </Link>
          . Здесь собираем следующую.
        </p>
      )}

      <ol className="card !p-0 mb-5 grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        {steps.map((s) => (
          <li key={s.title} aria-current={s.now ? "step" : undefined} className={clsx("px-4 py-3 text-sm border-b-2", s.now ? "border-accent bg-accent-soft/50" : s.done ? "border-status-good/50" : "border-transparent")}>
            <div className={clsx("font-medium", !s.now && !s.done && "text-ink-secondary")}>
              {s.title}
              {s.done && <span className="text-status-good-ink font-normal"> · готово</span>}
            </div>
            <div className="text-xs text-ink-muted mt-0.5">{s.hint}</div>
          </li>
        ))}
      </ol>

      {plan.lines.length > 0 && (
        <>
          {silent.length > 0 && (
            <p className="mb-5 text-sm text-status-warning-ink bg-status-warning/10 rounded-lg px-3 py-2">
              Ждём ответа: {silent.join(", ")}. {r.today > answerDay(day) ? "День ответа прошёл, фуру это не держит: подтвердить можно по тому, что просили." : "Без ответа тоже можно будет подтвердить, но только после дня ответа."}
            </p>
          )}
          {late && r.access.order && <p className="mb-5 text-sm text-status-critical bg-status-critical/10 rounded-lg px-3 py-2">Срок подтверждения прошёл. Подтвердите сейчас и позвоните на склад: они уже могут собирать фуру.</p>}
          <TruckPlanConfirm
            store={r.store}
            truckDay={day}
            sentLine={`Отправил(а) ${r.nameOf(plan.sentBy)}, ${formatMoment(plan.sentAt)}. Просили ${nf(plan.asked)} шт.${plan.lines[0]?.note ? ` Комментарий: ${plan.lines[0].note}` : ""}`}
            canOrder={r.access.order}
            wait={wait}
            hasRetail={plan.lines.some((l) => l.retail > 0)}
            lines={plan.lines.map((l) => ({
              planId: l.planId,
              name: `${FLOWER_TYPE_LABELS[l.flowerType] ?? l.flowerType} ${l.variety} · ${formatGrade(l.grade)}`,
              asked: askedOf(l),
              wholesale: l.wholesale,
              retail: l.retail,
              answer: l.answer,
              answerNote: l.answerNote,
              start: finalDefault(l),
            }))}
          />
        </>
      )}

      <TruckNeeds
        store={r.store}
        truckDay={day}
        varieties={varieties}
        canAdd={r.access.need && plan.stage === "collect"}
        locked={plan.stage !== "collect"}
        needs={plan.needs.map((n) => ({
          planId: n.planId,
          name: `${FLOWER_TYPE_LABELS[n.flowerType] ?? n.flowerType} ${n.variety} · ${formatGrade(n.grade)}`,
          quantity: n.wholesale,
          client: n.note,
          by: r.nameOf(n.byEmail),
          canRemove: plan.stage === "collect" && r.access.need && (n.byEmail === r.email || r.access.order),
        }))}
      />
      {!r.access.order && r.access.need && <p className="text-xs text-ink-muted mt-3">Предзаказ складу отправляет главный менеджер города. Он видит ваш спрос и учитывает его в количестве.</p>}
    </div>
  );
}
