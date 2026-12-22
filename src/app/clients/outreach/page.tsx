import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import clsx from "clsx";
import { authOptions } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { listLeadTouches } from "@/lib/repo/leads";
import { managerProfiles } from "@/lib/repo/regionStore";
import { profileOf } from "@/lib/managerProfile";
import { OUTREACH_GROUPS, OUTREACH_HINTS, OUTREACH_LABELS, buildOutreachQueue, outreachResults, type OutreachGroup } from "@/lib/baseCaller";
import { loadCallerData } from "@/lib/baseCallerRunner";
import { CALL_OUTCOMES, outcomeLabel } from "@/lib/calls";
import { matchesPerson } from "@/lib/peopleSearch";
import { cityScopeOf } from "@/lib/cityScope";
import { formatDay } from "@/lib/formatDate";
import PageHeader from "@/components/PageHeader";
import Hint from "@/components/Hint";
import CallDesk from "@/components/CallDesk";
import { clientsTabsFor } from "../tabs";
import { recordOutreachAction } from "./actions";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

/** Сколько человек отдаём экрану за раз: дальше очередь дочитается сама (как у «Обзвона»). */
const QUEUE_BATCH = 60;
const low = (s: string) => (s || "").trim().toLowerCase();
const n = (v: number) => v.toLocaleString("ru-RU");

/**
 * «Клиенты → Обзвон базы» (11.12.2026, владелец про нового менеджера Наталью: «ей надо дать интерфейс для
 * обзвона/написания всех клиентов кроме постоянников Ильяса, Эмиля и Ильгара и Бауыржана»). Менеджер с флагом
 * `callBase` в профиле идёт по всей базе одной очередью: человек, звонок, WhatsApp, что о нём известно, итог одним
 * нажатием. Владелец и РОП видят, кто звонит, сколько людей в очереди и что сделано за неделю. Правила —
 * `src/lib/baseCaller.ts`, запись итога — `./actions.ts`.
 */
export default async function OutreachPage({ searchParams }: { searchParams?: { g?: string; q?: string; k?: string; as?: string } }) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role ?? "";
  const email = low(session?.user?.email ?? "");
  const manage = role === ROLES.ADMIN || role === ROLES.SALES_HEAD;
  if (!manage && role !== ROLES.MANAGER) redirect("/clients");
  const city = cityScopeOf(session?.user) !== "";

  const profiles = await managerProfiles();
  const mine = role === ROLES.MANAGER ? profileOf(profiles, email) : null;
  if (!manage && (!mine || mine.callBase === null)) redirect("/clients/today");

  const [{ base, regulars, working }, touches] = await Promise.all([loadCallerData(), listLeadTouches()]);
  const callers = base.users.filter((u) => u.active && u.role === ROLES.MANAGER && profileOf(profiles, u.email)?.callBase != null).map((u) => low(u.email));
  const tabs = clientsTabsFor(undefined, role, city, !manage);

  if (manage && callers.length === 0) {
    return (
      <div>
        <PageHeader area="clients" title="Обзвон базы" tabs={tabs} />
        <p className="card text-sm text-ink-secondary">
          Обзвон базы пока никому не назначен. Его открывает администратор: менеджер получает всю базу одной очередью, кроме постоянных клиентов названных
          менеджеров.
        </p>
      </div>
    );
  }

  const who = manage ? (callers.includes(low(searchParams?.as ?? "")) ? low(searchParams?.as ?? "") : callers[0]) : email;
  const except = profileOf(profiles, who)?.callBase ?? [];
  const queue = buildOutreachQueue({ entries: base.entries, leads: base.leads, touches, me: who, except, regulars, today: base.today, nameOf: base.nameOf, lineName: base.lineName, working });
  const total = queue.items.length;
  const exceptNames = except.map((e) => base.nameOf(e)).filter(Boolean);
  const keptLine = Array.from(queue.protectedByManager.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([m, c]) => `${base.nameOf(m)} ${n(c)}`)
    .join(", ");

  const chip = (on: boolean) =>
    clsx(
      "min-h-[36px] px-3 rounded-lg border text-[13px] whitespace-nowrap flex items-center gap-1.5",
      on ? "bg-accent-soft text-accent border-accent/25 font-medium" : "bg-surface border-line-hairline text-ink-secondary hover:text-ink-primary hover:border-line-strong"
    );

  // ---- Владелец и РОП: кто звонит и что сделано ----
  if (manage) {
    const results = outreachResults(touches, who, base.today, 7);
    const weekTotal = results.reduce((s, r) => s + r.total, 0);
    return (
      <div>
        <PageHeader
          area="clients"
          title={
            <span className="inline-flex items-center gap-2">
              Обзвон базы
              <Hint>
                Менеджер, которому открыт обзвон базы, звонит и пишет всем людям из базы одной очередью — кроме постоянных клиентов названных менеджеров.
                Постоянный — заказывает регулярно (три заявки за 90 дней) или заказывал за последние 30 дней. Здесь видно, сколько людей в его очереди и
                что он сделал за неделю.
              </Hint>
            </span>
          }
          tabs={tabs}
        />
        {callers.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1 mb-4" role="group" aria-label="Кто звонит">
            {callers.map((c) => (
              <Link key={c} href={`/clients/outreach?as=${encodeURIComponent(c)}`} className={chip(c === who)}>
                {base.nameOf(c)}
              </Link>
            ))}
          </div>
        )}
        <div className="card mb-4 text-sm space-y-1.5">
          <div>
            <b>{base.nameOf(who)}</b>: в очереди {n(total)} человек{queue.later > 0 ? `, отложено на другие дни ${n(queue.later)}` : ""}
            {queue.doneToday > 0 ? `, сегодня уже обзвонено ${n(queue.doneToday)}` : ""}.
          </div>
          <div className="text-ink-secondary">
            Не показываем: постоянных клиентов {exceptNames.length ? `(${exceptNames.join(", ")})` : "— исключений нет"} — {n(queue.protectedCount)}
            {keptLine ? `: ${keptLine}` : ""}; кому звонить нельзя или некуда (отказ, просил не писать, нет телефона) — {n(queue.blocked)}.
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 mb-4">
          {OUTREACH_GROUPS.map((g) => (
            <div key={g} className="rounded-xl border border-line-hairline bg-surface px-3 py-2.5 min-w-0" title={OUTREACH_HINTS[g]}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-medium truncate">{OUTREACH_LABELS[g]}</span>
                <b className="text-base font-bold tabular-nums">{n(queue.counts[g])}</b>
              </div>
              <div className="text-xs text-ink-muted truncate">{OUTREACH_HINTS[g]}</div>
            </div>
          ))}
        </div>
        <div className="card !p-0 overflow-hidden">
          <div className="px-4 py-3 border-b border-line-hairline text-sm">
            Итоги за 7 дней: <b>{n(weekTotal)}</b> {weekTotal === 0 ? "— звонков с итогом пока нет" : ""}
          </div>
          <div className="table-scroll">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-muted">
                  <th className="px-4 py-2 font-medium">День</th>
                  <th className="px-2 py-2 font-medium text-right">Всего</th>
                  {CALL_OUTCOMES.map((o) => (
                    <th key={o.key} className="px-2 py-2 font-medium text-right">
                      {o.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.day} className="border-t border-line-hairline">
                    <td className="px-4 py-2 whitespace-nowrap">{formatDay(r.day)}</td>
                    <td className="px-2 py-2 text-right tabular-nums font-medium">{r.total || ""}</td>
                    {CALL_OUTCOMES.map((o) => (
                      <td key={o.key} className="px-2 py-2 text-right tabular-nums text-ink-secondary">
                        {r.byOutcome.get(o.key) || ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="text-xs text-ink-muted mt-3">
          Звонок проверить нельзя — АТС нет: видна только отметка менеджера. Что он записал по человеку, стоит в касаниях на карточке ({outcomeLabel("callback")},{" "}
          {outcomeLabel("price_sent")} и другие итоги).
        </p>
      </div>
    );
  }

  // ---- Менеджер: очередь ----
  const group = OUTREACH_GROUPS.includes(searchParams?.g as OutreachGroup) ? (searchParams?.g as OutreachGroup) : "";
  const q = (searchParams?.q || "").trim().slice(0, 80);
  const first = (searchParams?.k || "").trim();
  let items = queue.items.filter((i) => (!group || i.group === group) && matchesPerson({ name: i.name, city: i.city, phone: i.phone, ownerName: "" }, q));
  if (first) items = [...items.filter((i) => i.key === first), ...items.filter((i) => i.key !== first)];
  const due = items.filter((i) => i.why === "due").length;
  const callsToday = touches.filter((t) => low(t.managerEmail) === email && !!t.outcome && t.createdAt.slice(0, 10) === base.today).length;
  const link = (next: { g?: string; q?: string }) => {
    const s = new URLSearchParams();
    const g = next.g !== undefined ? next.g : group;
    const text = next.q !== undefined ? next.q : q;
    if (g) s.set("g", g);
    if (text) s.set("q", text);
    const out = s.toString();
    return out ? `/clients/outreach?${out}` : "/clients/outreach";
  };

  return (
    <div>
      <PageHeader
        area="clients"
        title={
          <span className="inline-flex items-center gap-2">
            Обзвон базы
            <Hint>
              Вся база одной очередью: звоните или пишите в WhatsApp и отмечайте итог одной кнопкой — откроется следующий человек. Сначала ваши перезвоны на
              сегодня, потом те, кого стоит вернуть, дожать и разбудить. Постоянных клиентов других менеджеров в очереди нет.
            </Hint>
          </span>
        }
        subtitle={`${n(total)} в очереди${exceptNames.length ? ` · без постоянных клиентов: ${exceptNames.join(", ")}` : ""}`}
        tabs={tabs}
      />

      <form action="/clients/outreach" method="get" role="search" className="flex gap-2 mb-3">
        {group && <input type="hidden" name="g" value={group} />}
        <label className="block flex-1 min-w-0">
          <span className="sr-only">Найти человека в очереди</span>
          <input type="search" name="q" defaultValue={q} className="input w-full" placeholder="Имя, город или телефон" />
        </label>
        <button type="submit" className="btn-secondary">
          Найти
        </button>
        {q && (
          <Link href={link({ q: "" })} className="btn-ghost">
            Сбросить
          </Link>
        )}
      </form>

      <div className="flex gap-2 overflow-x-auto pb-1 mb-4 -mx-1 px-1" role="group" aria-label="Группа">
        <Link href={link({ g: "" })} className={chip(!group)}>
          Все по порядку
          <b className="font-medium tabular-nums text-ink-muted">{n(total)}</b>
        </Link>
        {OUTREACH_GROUPS.filter((g) => queue.counts[g] > 0).map((g) => (
          <Link key={g} href={link({ g })} title={OUTREACH_HINTS[g]} className={chip(group === g)}>
            {OUTREACH_LABELS[g]}
            <b className="font-medium tabular-nums text-ink-muted">{n(queue.counts[g])}</b>
          </Link>
        ))}
      </div>
      {group && <p className="text-xs text-ink-muted mb-3">{OUTREACH_LABELS[group]}: {OUTREACH_HINTS[group]}.</p>}
      {q && items.length === 0 && <p className="card text-sm text-ink-secondary mb-3">По запросу «{q}» в очереди никого нет. Постоянных клиентов других менеджеров и тех, кто отказался, здесь не бывает.</p>}

      <CallDesk items={items.slice(0, QUEUE_BATCH)} counts={{ due, fresh: items.length - due, later: queue.later }} today={base.today} callsToday={callsToday} record={recordOutreachAction} />
    </div>
  );
}
