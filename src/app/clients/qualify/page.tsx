import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import clsx from "clsx";
import { authOptions } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { listLeadTouches } from "@/lib/repo/leads";
import { QUALIFY_MAX, QUALIFY_VERDICTS, QUALIFY_VERDICT_LABELS, doneLabel, qualifyQueue, qualifySkip, qualifyStates, qualifySummary, type QualifyVerdict } from "@/lib/qualify";
import { dailyFor, loadQualifyData, qualifyIsOff } from "@/lib/qualifyRunner";
import { cityScopeOf } from "@/lib/cityScope";
import { formatMoment } from "@/lib/formatDate";
import PageHeader from "@/components/PageHeader";
import Hint from "@/components/Hint";
import QualifyBoard from "@/components/QualifyBoard";
import { clientsTabsFor } from "../tabs";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

const low = (s: string) => (s || "").trim().toLowerCase();
const n = (v: number) => v.toLocaleString("ru-RU");

/**
 * «Клиенты → Квалификация» (11.12.2026, владелец: «выдавать в интерфейсе менеджеров по 20 клиентов, чтобы они звонили
 * и делали квалификацию: что за клиент, чем занимается и нужен ли он нам… если клиент готов работать с менеджером —
 * чтобы могли перевести к себе»). Менеджер видит список на сегодня и анкету; владелец и РОП — кто сколько сделал, что
 * получилось и сколько базы ещё не разобрано. Правила — `src/lib/qualify.ts`, запись — `./actions.ts`.
 */
export default async function QualifyPage({ searchParams }: { searchParams?: { n?: string; v?: string } }) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role ?? "";
  const email = low(session?.user?.email ?? "");
  const manage = role === ROLES.ADMIN || role === ROLES.SALES_HEAD;
  // Роль «Квалификация клиентов» (14.12.2026, Айдана): эта страница — весь её сайт, список — закреплённый пул.
  const qualifier = role === ROLES.QUALIFIER;
  if (!manage && role !== ROLES.MANAGER && !qualifier) redirect("/clients");
  const city = cityScopeOf(session?.user) !== "";
  const tabs = clientsTabsFor(undefined, role, city, session?.user?.caller === true, session?.user?.qualifyOff === true);

  const [data, touches] = await Promise.all([loadQualifyData(), listLeadTouches()]);
  const { base } = data;
  const typeOf = new Map(base.clients.map((c) => [c.clientId, c.clientType || ""]));
  const queueOf = (me: string, count: number) =>
    qualifyQueue({ entries: base.entries, leads: base.leads, touches, clientTypeOf: (id) => typeOf.get(id) ?? "", me, today: base.today, regulars: data.regulars, rows: data.rows, pickers: data.pickers, pools: data.poolOwner, count, nameOf: base.nameOf, lineName: base.lineName });

  // ---- Менеджер: список на сегодня ----
  if (!manage) {
    // Менеджер, которому квалификацию выключили (`qualify: false` в профиле): вкладки у него нет, старая ссылка — сюда.
    if (qualifyIsOff(data, email)) {
      return (
        <div>
          <PageHeader area="clients" title="Квалификация" tabs={tabs} />
          <p className="card max-w-xl text-sm">
            Квалификация вам сейчас не назначена: список на звонки не выдаётся. Ваши клиенты остаются за вами —{" "}
            <Link href="/clients/today" className="text-accent hover:underline">
              «Сегодня»
            </Link>{" "}
            и{" "}
            <Link href="/clients/people" className="text-accent hover:underline">
              «Люди»
            </Link>{" "}
            работают как раньше.
          </p>
        </div>
      );
    }
    const daily = dailyFor(data, email);
    const pool = data.pools.find((p) => p.email === email) ?? null;
    const count = Math.min(QUALIFY_MAX, Math.max(daily, Math.round(Number(searchParams?.n)) || 0));
    const found = queueOf(email, count);
    // Сотруднику квалификации карточки клиентов и лидов закрыты — ссылок на них в списке нет; чей человек («ничей»,
    // «общий пул») ей знать незачем: весь список закреплён за ней.
    const queue = qualifier ? { ...found, items: found.items.map((i) => ({ ...i, cardHref: "", ownerLabel: "" })) } : found;
    if (qualifier && !pool && queue.items.length === 0) {
      return (
        <div>
          <PageHeader area="clients" title="Квалификация" tabs={tabs} />
          <p className="card max-w-xl text-sm">Список клиентов вам ещё не назначен. Напишите руководителю — он закрепит за вами клиентов для звонков.</p>
        </div>
      );
    }
    return (
      <div>
        <PageHeader
          area="clients"
          title={
            <span className="inline-flex items-center gap-2">
              Квалификация
              <Hint>
                Каждый день здесь {daily} человек из базы. Позвоните, отметьте кнопками, кто это и сколько берёт, и поставьте итог: наш клиент, наш, но
                позже, не наш или не дозвонился.{" "}
                {qualifier
                  ? "Это клиенты, закреплённые за вами для звонков. Кто подходит, того руководитель передаст менеджеру."
                  : "Сначала идут ваши клиенты, потом ничьи. Если ничей клиент готов работать с вами, оставьте галочку «записать на меня»."}
              </Hint>
            </span>
          }
          subtitle={`На сегодня ${n(queue.items.length)} · сделано ${n(queue.doneToday)}`}
          tabs={tabs}
        />
        <QualifyBoard items={queue.items} today={base.today} count={count} daily={daily} leftOwn={queue.leftOwn} leftFree={queue.leftFree} pool={qualifier} />
      </div>
    );
  }

  // ---- Владелец и РОП: кто сколько сделал и что получилось ----
  // Строки сводки: менеджеры со списком, потом хозяева закреплённых пулов (Айдана — 80 в день из своих 2 000).
  const poolOf = new Map(data.pools.map((p) => [p.email, p]));
  const managers = [...data.pickers.map((p) => p.email), ...data.pools.map((p) => p.email).filter((m) => !data.pickers.some((p) => p.email === m))];
  const summary = qualifySummary(data.rows, managers, base.today, 7);
  const states = qualifyStates(data.rows);
  const leadById = new Map(base.leads.map((l) => [l.leadId, l]));
  const entryByKey = new Map(base.entries.map((e) => [e.key, e]));
  const totals = { fit: 0, later: 0, notOurs: 0, silent: 0, took: 0, fitFree: 0 };
  for (const [key, s] of Array.from(states.entries())) {
    const f = s.final;
    if (!f) continue;
    if (f.verdict === "fit") totals.fit++;
    else if (f.verdict === "later") totals.later++;
    else if (f.verdict === "not_ours") totals.notOurs++;
    else totals.silent++;
    if (f.took) totals.took++;
    const e = entryByKey.get(key);
    if (f.verdict === "fit" && e && (!e.owner || e.ownerState !== "ok")) totals.fitFree++;
  }
  const qualified = totals.fit + totals.later + totals.notOurs + totals.silent;
  // Сколько ещё предстоит: люди, которых выдаём (не покупают, не отказались, есть телефон) и у кого вердикта нет.
  const waiting = base.entries.filter((e) => !states.get(e.key)?.final && !qualifySkip(e, data.regulars, leadById)).length;
  const left = new Map(managers.map((m) => [m, queueOf(m, 0)]));
  const filter = (QUALIFY_VERDICTS as string[]).includes(searchParams?.v ?? "") ? (searchParams?.v as QualifyVerdict) : "";
  const recent = [...data.rows].filter((q) => !filter || q.verdict === filter).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 80);
  const chip = (on: boolean) =>
    clsx(
      "min-h-[36px] px-3 rounded-lg border text-[13px] whitespace-nowrap flex items-center gap-1.5",
      on ? "bg-accent-soft text-accent border-accent/25 font-medium" : "bg-surface border-line-hairline text-ink-secondary hover:text-ink-primary hover:border-line-strong"
    );
  const tiles: [string, number, string][] = [
    ["Ещё не разобрано", waiting, "кого выдаём менеджерам"],
    ["Наш клиент", totals.fit, totals.took ? `из них записали на себя: ${n(totals.took)}` : "подходят"],
    ["Наш, но позже", totals.later, "вернёмся в назначенный день"],
    ["Не наш", totals.notOurs + totals.silent, totals.silent ? `в том числе не выходит на связь: ${n(totals.silent)}` : "убраны из работы"],
  ];

  return (
    <div>
      <PageHeader
        area="clients"
        title={
          <span className="inline-flex items-center gap-2">
            Квалификация
            <Hint>
              Каждый менеджер каждый день получает {data.daily} человек из базы: сначала своих, потом свою долю ничьих. У сотрудника с закреплённым пулом —
              свой список и своё число в день; людей из пула менеджерам не выдаём. Он звонит и отмечает, кто это, сколько
              берёт и нужен ли нам. «Не наш» уходит из очередей и рассылок, «наш» менеджер может записать на себя. Тех, кто покупает или заказывает
              регулярно, не выдаём — с ними всё ясно.
            </Hint>
          </span>
        }
        subtitle={`Разобрано ${n(qualified)} · осталось ${n(waiting)}`}
        tabs={tabs}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 mb-4">
        {tiles.map(([label, value, hint]) => (
          <div key={label} className="rounded-xl border border-line-hairline bg-surface px-3 py-2.5 min-w-0">
            <div className="text-[13px] text-ink-secondary truncate">{label}</div>
            <div className="text-xl font-bold tabular-nums">{n(value)}</div>
            <div className="text-xs text-ink-muted truncate" title={hint}>
              {hint}
            </div>
          </div>
        ))}
      </div>
      {totals.fitFree > 0 && (
        <p className="card !py-2.5 mb-4 text-sm">
          Подходят, но остались без менеджера: <b>{n(totals.fitFree)}</b>. Раздать их можно в{" "}
          <Link href="/clients/base" className="text-accent hover:underline">
            «Люди → Раздача»
          </Link>
          .
        </p>
      )}

      <div className="card !p-0 overflow-hidden mb-4">
        <div className="px-4 py-3 border-b border-line-hairline text-sm font-medium">По менеджерам</div>
        <div className="table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-muted">
                <th className="px-4 py-2 font-medium">Менеджер</th>
                <th className="px-2 py-2 font-medium text-right">Сегодня</th>
                <th className="px-2 py-2 font-medium text-right">За 7 дней</th>
                <th className="px-2 py-2 font-medium text-right">Наш</th>
                <th className="px-2 py-2 font-medium text-right">Позже</th>
                <th className="px-2 py-2 font-medium text-right">Не наш</th>
                <th className="px-2 py-2 font-medium text-right">Не дозвонился</th>
                <th className="px-2 py-2 font-medium text-right">Записал на себя</th>
                <th className="px-2 py-2 pr-4 font-medium text-right">Осталось: свои / ничьи</th>
              </tr>
            </thead>
            <tbody>
              {summary.map((r) => {
                const q = left.get(r.email);
                return (
                  <tr key={r.email} className="border-t border-line-hairline">
                    <td className="px-4 py-2 whitespace-nowrap">
                      {base.nameOf(r.email)}
                      {poolOf.has(r.email) && <span className="block text-xs text-ink-muted">свой пул: {n(poolOf.get(r.email)!.keys.length)} чел.</span>}
                      {data.off.includes(r.email) && <span className="block text-xs text-ink-muted">список не выдаётся</span>}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      <b className={clsx(r.today >= dailyFor(data, r.email) ? "text-status-good-ink" : r.today === 0 ? "text-ink-muted font-normal" : "")}>{r.today}</b>
                      <span className="text-ink-muted"> из {dailyFor(data, r.email)}</span>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.week || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.fit || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.later || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.notOurs || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.noAnswer || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.took || ""}</td>
                    <td className="px-2 py-2 pr-4 text-right tabular-nums text-ink-secondary">{!q ? "" : poolOf.has(r.email) ? `в пуле ${n(q.leftFree)}` : `${n(q.leftOwn)} / ${n(q.leftFree)}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 mb-3" role="group" aria-label="Итог">
        <Link href="/clients/qualify" className={chip(!filter)}>
          Все записи
        </Link>
        {QUALIFY_VERDICTS.map((v) => (
          <Link key={v} href={`/clients/qualify?v=${v}`} className={chip(filter === v)}>
            {QUALIFY_VERDICT_LABELS[v]}
          </Link>
        ))}
      </div>
      <div className="card !p-0 overflow-hidden">
        {recent.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-secondary">Записей пока нет. Они появятся, как только менеджеры начнут звонить по своим спискам.</p>
        ) : (
          <div className="table-scroll">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-muted">
                  <th className="px-4 py-2 font-medium">Когда</th>
                  <th className="px-2 py-2 font-medium">Менеджер</th>
                  <th className="px-2 py-2 font-medium">Человек</th>
                  <th className="px-2 py-2 font-medium">Итог</th>
                  <th className="px-2 py-2 font-medium">Кто это и что берёт</th>
                  <th className="px-2 py-2 pr-4 font-medium">Что узнали</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((q) => {
                  const href = q.clientId ? `/clients/${q.clientId}` : q.leadId ? `/clients/leads/${q.leadId}` : "";
                  return (
                    <tr key={q.qualId} className="border-t border-line-hairline align-top">
                      <td className="px-4 py-2 whitespace-nowrap text-ink-secondary tabular-nums">{formatMoment(q.createdAt)}</td>
                      <td className="px-2 py-2 whitespace-nowrap">{base.nameOf(q.managerEmail)}</td>
                      <td className="px-2 py-2 min-w-[140px]">
                        {href ? (
                          <Link href={href} className="text-accent hover:underline">
                            {q.name || "Без имени"}
                          </Link>
                        ) : (
                          q.name || "Без имени"
                        )}
                        {q.city && <span className="block text-xs text-ink-muted">{q.city}</span>}
                      </td>
                      <td className="px-2 py-2 min-w-[130px]">{doneLabel(q).replace("записан на вас", "записал на себя")}</td>
                      <td className="px-2 py-2 min-w-[150px] text-ink-secondary">{[q.clientType, q.flowers, q.volume].filter(Boolean).join(" · ")}</td>
                      <td className="px-2 py-2 pr-4 min-w-[160px] max-w-[320px] break-words text-ink-secondary">{q.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
