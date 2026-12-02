import Link from "next/link";
import type { ReactNode } from "react";
import { FARMS, FARM_LABELS } from "@/lib/constants";
import { loadGreenhouse, loadIntake } from "@/lib/repo/greenhouse";
import { loadGreenhousePlan } from "@/lib/greenhouse/dashboardData";
import { buildReport } from "@/lib/greenhouse/dashboard";
import { byVariety, filterIntake, flowersIn, intakeInsights, intakeStats, INTAKE_FLOWER_LABELS } from "@/lib/greenhouse/intake";
import KpiTile from "@/components/KpiTile";
import { Card, FactsLine, Insights, SmallTable, deltaHint, nf, pct, type Insight } from "./parts";

/**
 * «Цифры за период → Теплицы» (02.12.2026): обе теплицы на одном экране за тот же период, что и остальные цифры.
 * Есентай — срезка по журналу теплицы (`buildReport`: товарность, высшая, потери, блоки и сорта), Rose Farm — приёмка
 * по характеристикам (`intakeStats`: принято, брак, длинные, второй сорт). Расчёты те же, что в разделах теплиц, здесь
 * только сводка; подробности — по ссылке. Журналы лежат во второй таблице: не прочитались — так и говорим (грабли 1.14).
 */
const p1 = (v: number | null) => (v === null ? "—" : `${Math.round(v)}%`);

function Head({ farm, href, children }: { farm: string; href: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3 mt-1">
      <h2 className="text-[15px] font-semibold">Теплица {FARM_LABELS[farm] ?? farm}</h2>
      {children && <span className="text-xs text-ink-muted">{children}</span>}
      <Link href={href} className="ml-auto text-[13px] font-medium text-accent hover:text-accent-hover whitespace-nowrap">
        Вся аналитика теплицы →
      </Link>
    </div>
  );
}

async function Esentai({ from, to }: { from: string; to: string }) {
  const farm = FARMS.ESENTAI;
  const href = `/greenhouse/analytics?farm=${farm}&period=custom&from=${from}&to=${to}`;
  let rep;
  try {
    const [data, plan] = await Promise.all([loadGreenhouse(farm), loadGreenhousePlan(farm).catch(() => [])]);
    rep = buildReport(data, plan, from, to);
  } catch {
    return (
      <>
        <Head farm={farm} href={href} />
        <div className="card text-sm text-ink-secondary mb-5">Журнал теплицы сейчас не прочитался. Попробуйте обновить страницу через минуту.</div>
      </>
    );
  }
  const t = rep.totals;
  const insights: Insight[] = [];
  if (!t.qty) insights.push({ level: "info", text: "За период записей срезки в журнале теплицы нет." });
  if (t.qty > 0 && rep.plan > 0 && rep.planPct !== null) insights.push({ level: rep.planPct >= 95 ? "good" : rep.planPct >= 80 ? "warn" : "bad", text: `План агронома на период выполнен на ${Math.round(rep.planPct)} %: срезано ${nf(t.qty)} из ${nf(rep.plan)}.` });
  if (rep.loss.lossPct !== null && rep.loss.lossPct >= 8) insights.push({ level: rep.loss.lossPct >= 15 ? "bad" : "warn", text: `Потери ${Math.round(rep.loss.lossPct)} % от всего, что дали блоки: на блоках ${nf(rep.loss.onBlocks)}, при срезке ${nf(rep.loss.atHarvest)}.` });
  const worst = rep.byBlock.filter((b) => b.qty >= t.qty * 0.05 && b.lossPct !== null).sort((a, b) => (b.lossPct ?? 0) - (a.lossPct ?? 0))[0];
  if (worst && (worst.lossPct ?? 0) >= 12) insights.push({ level: "warn", text: `Больше всего теряет ${worst.label}: ${Math.round(worst.lossPct ?? 0)} %.` });
  if (t.topPct !== null && rep.prev.topPct !== null && Math.abs(t.topPct - rep.prev.topPct) >= 5)
    insights.push({ level: t.topPct > rep.prev.topPct ? "good" : "warn", text: `Высшая и первая: ${Math.round(t.topPct)} % против ${Math.round(rep.prev.topPct)} % за такой же срок перед этим.` });
  const row = (r: (typeof rep.byBlock)[number], withPlan: boolean) => [r.label, nf(r.qty), p1(r.saleablePct), p1(r.topPct), r.avgWeight !== null ? `${Math.round(r.avgWeight)} г` : "—", r.waste ? nf(r.waste) : "—", p1(r.lossPct), ...(withPlan ? [r.plan ? nf(r.plan) : "—", r.planPct !== null && r.planPct !== undefined ? p1(r.planPct) : "—"] : [])];
  const head = ["Срезано", "Товарные", "Высшая и 1-я", "Вес стебля", "Брак на блоке", "Потери"];
  return (
    <>
      <Head farm={farm} href={href}>
        хризантема · срезка по журналу теплицы
      </Head>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-3">
        <KpiTile icon="leaf" label="Срезано" value={nf(t.qty)} hint={deltaHint(t.qty, rep.prev.qty) || `дней срезки: ${t.days}`} />
        <KpiTile icon="check" label="Товарные" value={p1(t.saleablePct)} hint={`${nf(t.saleable)} шт.`} />
        <KpiTile icon="trophy" label="Высшая и первая" value={p1(t.topPct)} hint={rep.prev.topPct !== null ? `было ${p1(rep.prev.topPct)}` : "от срезанного"} />
        <KpiTile icon="alert" label="Потери" value={p1(rep.loss.lossPct)} hint={`${nf(rep.loss.lost)} шт. · на блоках и при срезке`} tone={rep.loss.lossPct !== null && rep.loss.lossPct >= 15 ? "bad" : rep.loss.lossPct !== null && rep.loss.lossPct >= 8 ? "warn" : undefined} />
      </div>
      <FactsLine
        facts={[
          { label: "В день срезки", value: t.perDay !== null ? nf(t.perDay) : "—", note: `блоков ${t.blocks}` },
          { label: "Вес стебля", value: t.avgWeight !== null ? `${Math.round(t.avgWeight)} г` : "—" },
          { label: "План агронома", value: rep.plan > 0 ? nf(rep.plan) : "—", note: rep.plan > 0 ? `выполнен на ${p1(rep.planPct)}` : "на период нет" },
          { label: "Некондиция", value: nf(t.substandard), note: "нераскрывшийся и уценка" },
        ]}
      />
      <Insights items={insights} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 mb-8">
        <Card title="По сортам" hint="Товарные — высшая…четвёртая и мини-микс. Потери — брак на блоке и при срезке от всего, что дал сорт. План — прогноз агронома на этот период.">
          <SmallTable head={["Сорт", ...head, ...(rep.plan > 0 ? ["План", "Выполнение"] : [])]} rows={rep.byVariety.map((r) => row(r, rep.plan > 0))} empty="За период срезки нет." min={640} />
        </Card>
        <Card fold title="По блокам" summary={rep.byBlock.length ? `блоков ${rep.byBlock.length}` : "нет данных"}>
          <div className="mt-3 border-t border-line-hairline">
            <SmallTable head={["Блок", ...head]} rows={rep.byBlock.map((r) => row(r, false))} empty="За период срезки нет." min={560} />
          </div>
        </Card>
      </div>
    </>
  );
}

async function RoseFarm({ from, to, prevFrom, prevTo }: { from: string; to: string; prevFrom: string; prevTo: string }) {
  const farm = FARMS.ROSE_FARM;
  const href = `/greenhouse/analytics?farm=${farm}&period=custom&from=${from}&to=${to}`;
  let all;
  try {
    all = await loadIntake(farm);
  } catch {
    return (
      <>
        <Head farm={farm} href={href} />
        <div className="card text-sm text-ink-secondary">Журнал приёмки сейчас не прочитался. Попробуйте обновить страницу через минуту.</div>
      </>
    );
  }
  const now = filterIntake(all, { from, to });
  const prev = filterIntake(all, { from: prevFrom, to: prevTo });
  const flowers = flowersIn(now);
  const sum = (rows: typeof now, kind: "accept" | "reject") => rows.filter((r) => r.kind === kind).reduce((s, r) => s + r.qty, 0);
  const accepted = sum(now, "accept");
  const rejected = sum(now, "reject");
  const stats = flowers.map((f) => ({ f, s: intakeStats(now, f) }));
  const varieties = byVariety(now).slice(0, 15);
  const insights: Insight[] = accepted || rejected ? intakeInsights(now, prev).map((text) => ({ level: "info" as const, text })) : [{ level: "info", text: "За период записей приёмки нет." }];
  return (
    <>
      <Head farm={farm} href={href}>
        роза, эустома, хризантема Rose Farm · приёмка по характеристикам
      </Head>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-3">
        <KpiTile icon="leaf" label="Принято" value={nf(accepted)} hint={deltaHint(accepted, sum(prev, "accept")) || "стеблей из теплицы"} />
        <KpiTile icon="alert" label="Брак при приёмке" value={pct(rejected, accepted + rejected)} hint={`${nf(rejected)} шт. от пришедшего`} tone={accepted + rejected > 0 && rejected / (accepted + rejected) >= 0.1 ? "warn" : undefined} />
        {stats.slice(0, 2).map(({ f, s }) => (
          <KpiTile key={f} icon="trophy" label={`${INTAKE_FLOWER_LABELS[f]}: длинные и высшая`} value={p1(s.topPct)} hint={`принято ${nf(s.accepted)}${s.avgLength !== null ? ` · средняя длина ${Math.round(s.avgLength)} см` : ""}`} />
        ))}
      </div>
      <Insights items={insights} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <Card title="По цветку" hint="Брак — от пришедшего (принято + брак). Длинные и высшая — роза 80 см и длиннее, хризантема «Высшая», эустома «Стандарт». Второй сорт — роза второго сорта и B-quality, нераскрывшаяся хризантема.">
          <SmallTable
            head={["Цветок", "Принято", "Брак", "Длинные и высшая", "Второй сорт", "Средняя длина", "Вес стебля"]}
            rows={stats.map(({ f, s }) => [INTAKE_FLOWER_LABELS[f], nf(s.accepted), p1(s.rejectPct), p1(s.topPct), p1(s.secondPct), s.avgLength !== null ? `${Math.round(s.avgLength)} см` : "—", s.measures.stemG !== null ? `${Math.round(s.measures.stemG)} г` : "—"])}
            empty="За период приёмки нет."
            min={560}
          />
        </Card>
        <Card fold title="По сортам" summary={varieties.length ? `больше всего: ${varieties[0].variety}` : "нет данных"}>
          <div className="mt-3 border-t border-line-hairline">
            <SmallTable
              head={["Цветок · сорт", "Принято", "Доля", "Брак", "Длинные и высшая"]}
              rows={varieties.map((v) => [`${INTAKE_FLOWER_LABELS[v.flower]} · ${v.variety}`, nf(v.accepted), `${Math.round(v.share)}%`, p1(v.rejectPct), p1(v.topPct)])}
              empty="За период приёмки нет."
              min={480}
            />
          </div>
        </Card>
      </div>
    </>
  );
}

export default async function GreenhouseView({ from, to, prevFrom, prevTo, farm }: { from: string; to: string; prevFrom: string; prevTo: string; farm: string }) {
  return (
    <>
      {farm !== FARMS.ROSE_FARM && <Esentai from={from} to={to} />}
      {farm !== FARMS.ESENTAI && <RoseFarm from={from} to={to} prevFrom={prevFrom} prevTo={prevTo} />}
    </>
  );
}
