import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import clsx from "clsx";
import { authOptions } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { listLeadTouches } from "@/lib/repo/leads";
import { QUALIFY_MAX, QUALIFY_VERDICTS, QUALIFY_VERDICT_LABELS, addDays, doneLabel, managerTag, qualifyByDay, qualifyDayRecords, qualifyQueue, qualifySkip, qualifyStates, qualifySummary, type QualifyVerdict } from "@/lib/qualify";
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
export default async function QualifyPage({ searchParams }: { searchParams?: { n?: string; v?: string; d?: string; m?: string } }) {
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
                позже, не наш или не дозвонился. Отработали всех — внизу появится кнопка «Добавить ещё 20 клиентов».{" "}
                {qualifier
                  ? "Это клиенты, закреплённые за вами для звонков. Кто подходит, того руководитель передаст менеджеру."
                  : "Сначала идут ваши клиенты, потом ничьи. Если ничей клиент готов работать с вами, оставьте галочку «записать на меня»."}
              </Hint>
            </span>
          }
          subtitle={`На сегодня ${n(queue.items.length)} человек`}
          tabs={tabs}
        />
        {/* `key`: после «Добавить ещё 20» список приходит новый — экран начинает с первого неотработанного. */}
        <QualifyBoard key={count} items={queue.items} today={base.today} count={count} daily={daily} leftOwn={queue.leftOwn} leftFree={queue.leftFree} pool={qualifier} />
      </div>
    );
  }

  // ---- Владелец и РОП: учёт по дням — кто сколько сделал, что записал и что получилось ----
  // Строки сводки: менеджеры со списком, потом хозяева закреплённых пулов (Айдана — 80 в день из своих 2 000).
  const poolOf = new Map(data.pools.map((p) => [p.email, p]));
  const managers = [...data.pickers.map((p) => p.email), ...data.pools.map((p) => p.email).filter((m) => !data.pickers.some((p) => p.email === m))];
  // День учёта: сегодня или один из прошлых (`?d=`); будущий и мусор — сегодня.
  const asked = searchParams?.d ?? "";
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= base.today && asked >= addDays(base.today, -365) ? asked : base.today;
  const isToday = day === base.today;
  const byDay = qualifyByDay(data.rows, base.today, 14);
  // Записи дня — все, без обрезки: по последней записи на человека у каждого сотрудника.
  const dayRecords = qualifyDayRecords(data.rows, day);
  // Строки и колонки учёта — все, кто получает список, и все, кто записывал за эти дни (в том числе снятые с квалификации).
  const people = Array.from(new Set([...managers, ...byDay.flatMap((d) => Object.keys(d.by)), ...dayRecords.map((q) => low(q.managerEmail))]));
  const dayRow = new Map(qualifySummary(data.rows, people, day, 1).map((r) => [r.email, r]));
  const week = qualifySummary(data.rows, people, base.today, 7).filter((r) => people.includes(r.email));
  const tagOf = new Map(people.map((m) => [managerTag(m), m]));
  const who = tagOf.get(searchParams?.m ?? "") ?? "";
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
  // Список КАЖДОГО на сегодня (15.12.2026, владелец: «ты не добавил клиентов для сегодняшнего обзвона?» — списки были
  // выданы, но страница владельца показывала только сделанное, и утром в ней стояли одни нули). Считается тем же
  // правилом, что экран сотрудника: с кем он сегодня уже закончил и первые из оставшихся, всего его число в день.
  const issued = new Map(managers.map((m) => [m, queueOf(m, dailyFor(data, m))]));
  // Сколько всего ещё предстоит сотруднику: ждущие в сегодняшнем списке и очередь за ним.
  const left = new Map(
    Array.from(issued.entries()).map(([m, q]) => {
      const waitingNow = q.items.filter((i) => !i.done);
      return [m, { leftOwn: q.leftOwn + waitingNow.filter((i) => i.own).length, leftFree: q.leftFree + waitingNow.filter((i) => !i.own).length }] as const;
    })
  );
  const issuedTotal = Array.from(issued.values()).reduce((sum, q) => sum + q.items.length, 0);
  const filter = (QUALIFY_VERDICTS as string[]).includes(searchParams?.v ?? "") ? (searchParams?.v as QualifyVerdict) : "";
  const records = dayRecords.filter((q) => (!who || low(q.managerEmail) === who) && (!filter || q.verdict === filter));
  const href = (over: { d?: string; m?: string; v?: string }) => {
    const p = { d: day === base.today ? "" : day, m: who ? managerTag(who) : "", v: filter as string, ...over };
    const q = (["d", "m", "v"] as const).filter((k) => p[k]).map((k) => `${k}=${encodeURIComponent(p[k] as string)}`).join("&");
    return `/clients/qualify${q ? `?${q}` : ""}`;
  };
  const dayLabel = (d: string) => (d === base.today ? "Сегодня" : d === addDays(base.today, -1) ? "Вчера" : `${d.slice(8, 10)}.${d.slice(5, 7)}`);
  const dayFull = `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;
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
  const dayTotal = dayRecords.length;

  return (
    <div>
      <PageHeader
        area="clients"
        title={
          <span className="inline-flex items-center gap-2">
            Квалификация
            <Hint>
              Каждый менеджер каждый день получает {data.daily} человек из базы: сначала своих, потом свою долю ничьих. У сотрудника с закреплённым пулом —
              свой список и своё число в день; людей из пула менеджерам не выдаём. Список обновляется сам каждый день: кого разобрали, уходит, кому не
              дозвонились, возвращается завтра. Каждая запись сохраняется — ниже учёт по дням и по каждому сотруднику.
            </Hint>
          </span>
        }
        subtitle={`Разобрано ${n(qualified)} · осталось ${n(waiting)} · ${isToday ? `на сегодня выдано ${n(issuedTotal)}, записано ${n(dayTotal)}` : `${dayFull} записано ${n(dayTotal)}`}`}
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

      <div className="flex gap-2 overflow-x-auto pb-1 mb-3" role="group" aria-label="День">
        {byDay.slice(0, 7).map((d) => (
          <Link key={d.day} href={href({ d: d.day === base.today ? "" : d.day })} className={chip(d.day === day)}>
            {dayLabel(d.day)}
            <span className="tabular-nums text-ink-muted">{n(d.total)}</span>
          </Link>
        ))}
        {!byDay.slice(0, 7).some((d) => d.day === day) && <span className={chip(true)}>{dayFull}</span>}
      </div>

      <div className="card !p-0 overflow-hidden mb-4">
        <div className="px-4 py-3 border-b border-line-hairline text-sm font-medium">
          По сотрудникам · {isToday ? "сегодня" : dayFull}
          <span className="font-normal text-ink-muted"> · нажмите на имя, чтобы увидеть {isToday ? "его список на сегодня и записи" : "его записи за день"}</span>
        </div>
        <div className="table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-muted">
                <th className="px-4 py-2 font-medium">Сотрудник</th>
                {isToday && <th className="px-2 py-2 font-medium text-right">Выдано на сегодня</th>}
                <th className="px-2 py-2 font-medium text-right">{isToday ? "Сделано" : "За день"}</th>
                <th className="px-2 py-2 font-medium text-right">Наш</th>
                <th className="px-2 py-2 font-medium text-right">Позже</th>
                <th className="px-2 py-2 font-medium text-right">Не наш</th>
                <th className="px-2 py-2 font-medium text-right">Не дозвонился</th>
                <th className="px-2 py-2 font-medium text-right">Записал на себя</th>
                <th className="px-2 py-2 font-medium text-right">За 7 дней</th>
                <th className="px-2 py-2 pr-4 font-medium text-right">Осталось: свои / ничьи</th>
              </tr>
            </thead>
            <tbody>
              {week.map((w) => {
                const r = dayRow.get(w.email) ?? { today: 0, fit: 0, later: 0, notOurs: 0, noAnswer: 0, took: 0 };
                const q = left.get(w.email);
                const norm = dailyFor(data, w.email);
                const off = data.off.includes(w.email) || !managers.includes(w.email);
                return (
                  <tr key={w.email} className={clsx("border-t border-line-hairline", who === w.email && "bg-accent-soft/40")}>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <Link href={href({ m: who === w.email ? "" : managerTag(w.email), v: "" })} className="text-accent hover:underline">
                        {base.nameOf(w.email)}
                      </Link>
                      {poolOf.has(w.email) && <span className="block text-xs text-ink-muted">свой пул: {n(poolOf.get(w.email)!.keys.length)} чел.</span>}
                      {off && <span className="block text-xs text-ink-muted">список не выдаётся</span>}
                    </td>
                    {isToday && <td className="px-2 py-2 text-right tabular-nums">{off ? "" : n(issued.get(w.email)?.items.length ?? 0)}</td>}
                    <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                      <b className={clsx(!off && r.today >= norm ? "text-status-good-ink" : r.today === 0 ? "text-ink-muted font-normal" : "")}>{r.today}</b>
                      {!off && <span className="text-ink-muted"> из {norm}</span>}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.fit || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.later || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.notOurs || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.noAnswer || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.took || ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{w.week || ""}</td>
                    <td className="px-2 py-2 pr-4 text-right tabular-nums text-ink-secondary whitespace-nowrap">{!q ? "" : poolOf.has(w.email) ? `в пуле ${n(q.leftFree)}` : `${n(q.leftOwn)} / ${n(q.leftFree)}`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {isToday && who && issued.has(who) && (
        <div className="card !p-0 overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-line-hairline text-sm font-medium">
            Список на сегодня · {base.nameOf(who)}: {n(issued.get(who)!.items.length)}
            <span className="font-normal text-ink-muted">
              {" "}
              · позвонил {n(issued.get(who)!.items.filter((i) => i.done).length)}, ждут звонка {n(issued.get(who)!.items.filter((i) => !i.done).length)}
            </span>
          </div>
          {issued.get(who)!.items.length === 0 ? (
            <p className="px-4 py-6 text-sm text-ink-secondary">Выдавать некого: у сотрудника не осталось людей на квалификацию.</p>
          ) : (
            <div className="table-scroll">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-ink-muted">
                    <th className="px-4 py-2 font-medium w-10">№</th>
                    <th className="px-2 py-2 font-medium">Человек</th>
                    <th className="px-2 py-2 font-medium">Телефон</th>
                    <th className="px-2 py-2 font-medium">Группа</th>
                    <th className="px-2 py-2 font-medium">Чей</th>
                    <th className="px-2 py-2 pr-4 font-medium">Что сегодня</th>
                  </tr>
                </thead>
                <tbody>
                  {issued.get(who)!.items.map((i, k) => (
                    <tr key={i.key} className="border-t border-line-hairline align-top">
                      <td className="px-4 py-2 tabular-nums text-ink-muted">{k + 1}</td>
                      <td className="px-2 py-2 min-w-[150px]">
                        {i.cardHref ? (
                          <Link href={i.cardHref} className="text-accent hover:underline">
                            {i.name}
                          </Link>
                        ) : (
                          i.name
                        )}
                        {i.city && <span className="block text-xs text-ink-muted">{i.city}</span>}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap tabular-nums text-ink-secondary">{i.phone}</td>
                      <td className="px-2 py-2 min-w-[120px] text-ink-secondary">{i.group}</td>
                      <td className="px-2 py-2 whitespace-nowrap text-ink-secondary">{poolOf.has(who) ? "из пула" : i.own ? "свой" : i.ownerLabel}</td>
                      <td className="px-2 py-2 pr-4 min-w-[150px]">
                        {i.done ? (
                          <span className={i.done.verdict === "no_answer" ? "text-status-warning-ink" : ""}>{i.done.label.replace("записан на вас", "записал на себя")}</span>
                        ) : (
                          <span className="text-ink-muted">ждёт звонка{i.noAnswers ? ` · не дозвонились ${i.noAnswers} раз` : ""}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h2 className="text-sm font-medium mr-1">
          Записано за {isToday ? "сегодня" : dayFull}
          {who ? ` · ${base.nameOf(who)}` : ""}: {n(records.length)}
        </h2>
        {who && (
          <Link href={href({ m: "" })} className="text-xs text-accent hover:underline">
            показать всех
          </Link>
        )}
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 mb-3" role="group" aria-label="Итог">
        <Link href={href({ v: "" })} className={chip(!filter)}>
          Все итоги
        </Link>
        {QUALIFY_VERDICTS.map((v) => (
          <Link key={v} href={href({ v })} className={chip(filter === v)}>
            {QUALIFY_VERDICT_LABELS[v]}
            <span className="tabular-nums text-ink-muted">{n(dayRecords.filter((q) => q.verdict === v && (!who || low(q.managerEmail) === who)).length)}</span>
          </Link>
        ))}
      </div>
      <div className="card !p-0 overflow-hidden mb-4">
        {records.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-secondary">
            {dayTotal === 0 ? (isToday ? `Сегодня ещё никто ничего не записал. Списки на сегодня выданы: ${n(issuedTotal)} человек — они стоят в таблице выше, нажмите на имя сотрудника, чтобы увидеть его список.` : "За этот день записей нет.") : "С таким отбором записей нет."}
          </p>
        ) : (
          <div className="table-scroll">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-muted">
                  <th className="px-4 py-2 font-medium">Когда</th>
                  <th className="px-2 py-2 font-medium">Сотрудник</th>
                  <th className="px-2 py-2 font-medium">Человек</th>
                  <th className="px-2 py-2 font-medium">Итог</th>
                  <th className="px-2 py-2 font-medium">Кто это и что берёт</th>
                  <th className="px-2 py-2 pr-4 font-medium">Что узнали</th>
                </tr>
              </thead>
              <tbody>
                {records.map((q) => {
                  const card = q.clientId ? `/clients/${q.clientId}` : q.leadId ? `/clients/leads/${q.leadId}` : "";
                  return (
                    <tr key={q.qualId} className="border-t border-line-hairline align-top">
                      <td className="px-4 py-2 whitespace-nowrap text-ink-secondary tabular-nums">{formatMoment(q.createdAt)}</td>
                      <td className="px-2 py-2 whitespace-nowrap">{base.nameOf(q.managerEmail)}</td>
                      <td className="px-2 py-2 min-w-[140px]">
                        {card ? (
                          <Link href={card} className="text-accent hover:underline">
                            {q.name || "Без имени"}
                          </Link>
                        ) : (
                          q.name || "Без имени"
                        )}
                        <span className="block text-xs text-ink-muted">{[q.city, /^\d{10}$/.test(q.personKey) ? `+7 ${q.personKey.slice(0, 3)} ${q.personKey.slice(3, 6)} ${q.personKey.slice(6, 8)} ${q.personKey.slice(8)}` : ""].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td className="px-2 py-2 min-w-[130px]">
                        {doneLabel(q).replace("записан на вас", "записал на себя")}
                        {q.nextTouchAt && <span className="block text-xs text-ink-muted">звонить снова {q.nextTouchAt.slice(8, 10)}.{q.nextTouchAt.slice(5, 7)}</span>}
                      </td>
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

      <div className="card !p-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-line-hairline text-sm font-medium">
          Учёт по дням
          <span className="font-normal text-ink-muted"> · сколько человек записал каждый за день; нажмите на число, чтобы открыть записи</span>
        </div>
        <div className="table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-muted">
                <th className="px-4 py-2 font-medium">День</th>
                {people.map((m) => (
                  <th key={m} className="px-2 py-2 font-medium text-right whitespace-nowrap">
                    {base.nameOf(m).split(" ")[0]}
                  </th>
                ))}
                <th className="px-2 py-2 pr-4 font-medium text-right">Всего</th>
              </tr>
            </thead>
            <tbody>
              {byDay.map((d) => (
                <tr key={d.day} className={clsx("border-t border-line-hairline", d.day === day && "bg-accent-soft/40")}>
                  <td className="px-4 py-2 whitespace-nowrap">
                    <Link href={href({ d: d.day === base.today ? "" : d.day, m: "", v: "" })} className="text-accent hover:underline">
                      {d.day.slice(8, 10)}.{d.day.slice(5, 7)}
                    </Link>
                    {d.day === base.today && <span className="text-xs text-ink-muted"> сегодня</span>}
                  </td>
                  {people.map((m) => {
                    const c = d.by[m] ?? 0;
                    return (
                      <td key={m} className="px-2 py-2 text-right tabular-nums">
                        {c ? (
                          <Link href={href({ d: d.day === base.today ? "" : d.day, m: managerTag(m), v: "" })} className={clsx("hover:underline", c >= dailyFor(data, m) ? "text-status-good-ink font-medium" : "")}>
                            {c}
                          </Link>
                        ) : (
                          <span className="text-ink-muted">·</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-2 py-2 pr-4 text-right tabular-nums font-medium">{d.total || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
