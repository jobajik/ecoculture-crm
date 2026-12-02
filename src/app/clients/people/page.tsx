import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import clsx from "clsx";
import { authOptions } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { loadBase, visibleEntries } from "@/lib/baseRunner";
import { BASE_CLASSES, BASE_CLASS_HINTS, BASE_CLASS_LABELS, BASE_KIND_LABELS, type BaseClass, type BaseEntry } from "@/lib/baseClass";
import { BASE_PRIORITIES, BASE_PRIORITY_HINTS, BASE_PRIORITY_LABELS, BASE_PRIORITY_TODO, type BasePriority } from "@/lib/basePriority";
import { matchesPerson } from "@/lib/peopleSearch";
import { waPhone } from "@/lib/broadcast";
import { formatDay } from "@/lib/formatDate";
import { cityScopeOf } from "@/lib/cityScope";
import PageHeader from "@/components/PageHeader";
import Hint from "@/components/Hint";
import Pill from "@/components/Pill";
import PagedList from "@/components/PagedList";
import { clientsTabsFor } from "../tabs";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

const money = (v: number) => `${Math.round(v).toLocaleString("ru-RU")} ₸`;
const TONE: Record<BaseClass, "good" | "wait" | "bad" | "muted"> = {
  active: "good",
  cooling: "wait",
  sleeping: "wait",
  lost_client: "bad",
  talking: "good",
  warm: "muted",
  silent: "muted",
  untouched: "muted",
  refused: "bad",
  not_ours: "muted",
};
/** Сколько человек рисуем за раз: вся база — пять тысяч, страницу она бы утопила. Поиск и группа сужают список. */
const LIST_LIMIT = 600;
const NOBODY = "none";
const POOL = "pool";

/**
 * «Клиенты → Люди» (02.12.2026, вторая часть нового раздела; макет принят владельцем). Один список вместо трёх:
 * покупатели, лиды и те, кто только писал нам, — одна строка на человека (`baseClass.ts`). Сверху поиск и семь групп
 * в порядке работы (`basePriority.ts`), у каждого человека причина, почему он в своей группе. Строка открывает
 * карточку человека: клиента — если он покупал или заведён клиентом, иначе лида.
 * Владелец и РОП видят всю базу с отбором по менеджеру, менеджер и Земфира — своих. Переносы и раздача людей
 * остались у владельца и РОПа отдельным видом «Раздача».
 */
export default async function PeoplePage({ searchParams }: { searchParams?: { q?: string; m?: string; cls?: string; p?: string; why?: string } }) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role ?? "";
  const email = (session?.user?.email ?? "").toLowerCase();
  const manage = role === ROLES.ADMIN || role === ROLES.SALES_HEAD;
  if (!manage && role !== ROLES.MANAGER && role !== ROLES.LEADGEN) redirect("/clients");
  const city = cityScopeOf(session?.user) !== "";

  const base = await loadBase();
  const mine = visibleEntries(base.entries, { email, role });
  const picked = manage ? (searchParams?.m || "").toLowerCase() : "";
  const inPick = (e: BaseEntry) => (!picked ? true : picked === POOL ? e.pool : picked === NOBODY ? e.ownerState === "none" && !e.pool : e.owner === picked);
  const ownerOf = (e: BaseEntry) => (e.pool ? "общий пул" : e.owner ? `${base.nameOf(e.owner)}${e.ownerState === "gone" ? " (не работает)" : ""}` : "ничей");
  const title = (e: BaseEntry) => e.name || (e.phone ? `Номер …${e.phone.replace(/\D/g, "").slice(-4)}` : "Без имени");
  const q = (searchParams?.q || "").trim().slice(0, 80);
  // Поиск идёт по всем, кого человек видит: группа при поиске только сужает найденное, её число видно на плитке.
  const scope = mine.filter(inPick).filter((e) => matchesPerson({ name: title(e), city: e.city, phone: e.phone, ownerName: manage ? ownerOf(e) : "" }, q));

  const cls = BASE_CLASSES.includes(searchParams?.cls as BaseClass) ? (searchParams?.cls as BaseClass) : "";
  const prio = BASE_PRIORITIES.includes(searchParams?.p as BasePriority) ? (searchParams?.p as BasePriority) : "";
  const inPrio = prio ? scope.filter((e) => e.priority === prio) : [];
  const whys = Array.from(inPrio.reduce((m, e) => m.set(e.priorityWhy, (m.get(e.priorityWhy) ?? 0) + 1), new Map<string, number>())).sort((a, b) => b[1] - a[1]);
  const why = prio && whys.some(([w]) => w === searchParams?.why) ? (searchParams?.why as string) : "";
  const prioCount = (g: BasePriority) => scope.filter((e) => e.priority === g).length;
  const countOf = (c: BaseClass) => scope.filter((e) => e.cls === c).length;

  const link = (next: { m?: string; cls?: string; p?: string; why?: string; q?: string }) => {
    const s = new URLSearchParams();
    const m = next.m !== undefined ? next.m : picked;
    const c = next.cls !== undefined ? next.cls : cls;
    const g = next.p !== undefined ? next.p : prio;
    // Причина живёт только внутри своей группы: сменили группу — причина сбрасывается.
    const w = next.why !== undefined ? next.why : next.p !== undefined && next.p !== prio ? "" : why;
    const text = next.q !== undefined ? next.q : q;
    if (text) s.set("q", text);
    if (m) s.set("m", m);
    if (c) s.set("cls", c);
    if (g) s.set("p", g);
    if (g && w) s.set("why", w);
    const out = s.toString();
    return out ? `/clients/people?${out}` : "/clients/people";
  };
  // Карточка клиента Земфире закрыта (она клиентов не ведёт) — её людей открывает карточка лида.
  const leadFirst = role === ROLES.LEADGEN;
  const hrefOf = (e: BaseEntry) => {
    const client = e.clientIds[0] && !leadFirst ? `/clients/${e.clientIds[0]}` : "";
    return client || (e.leadIds[0] ? `/clients/leads/${e.leadIds[0]}` : "");
  };
  const chatOf = (e: BaseEntry) => (e.lastAt && waPhone(e.phone) ? `/clients/chats?line=${encodeURIComponent(e.lastLine)}&phone=${waPhone(e.phone)}` : "");
  const fact = (e: BaseEntry) =>
    e.orders
      ? `заказ ${formatDay(e.lastOrderDay)} · заявок ${e.orders} · ${money(e.revenue)}`
      : e.lastInAt
        ? `писал ${formatDay(e.lastInAt.slice(0, 10))}`
        : e.lastAt
          ? `мы писали ${formatDay(e.lastAt.slice(0, 10))}, ответа нет`
          : e.pastOrders
            ? `в прошлой CRM заказов: ${e.pastOrders}; с ним не связывались`
            : e.callBase
              ? `из базы обзвона${e.firstSeen ? `, обращался ${formatDay(e.firstSeen)}` : ""}, без переписки`
              : "без переписки";
  const flags = (e: BaseEntry) => [e.optOut ? "просил не писать" : "", e.duplicates ? "заведён несколько раз" : "", e.off ? "карточка выключена" : ""].filter(Boolean).join(" · ");

  const all = scope.filter((e) => (!cls || e.cls === cls) && (!prio || e.priority === prio) && (!why || e.priorityWhy === why));
  // В порядке работы: группы по очереди, внутри — покупателей по деньгам, остальных — кто ждёт ответа и писал недавно.
  const sorted = [...all].sort(
    (a, b) =>
      BASE_PRIORITIES.indexOf(a.priority) - BASE_PRIORITIES.indexOf(b.priority) ||
      (a.priority === "dead" || a.priority === "wake" || a.priority === "archive" ? a.priorityWhy.localeCompare(b.priorityWhy, "ru") : 0) ||
      b.revenue - a.revenue ||
      b.pastOrders - a.pastOrders ||
      Number(b.waiting) - Number(a.waiting) ||
      (b.lastInAt || "").localeCompare(a.lastInAt || "") ||
      (b.firstSeen || "").localeCompare(a.firstSeen || "") ||
      a.name.localeCompare(b.name, "ru")
  );
  const chip = (on: boolean) =>
    clsx(
      "min-h-[36px] px-3 rounded-lg border text-[13px] whitespace-nowrap flex items-center gap-1.5",
      on ? "bg-accent-soft text-accent border-accent/25 font-medium" : "bg-surface border-line-hairline text-ink-secondary hover:text-ink-primary hover:border-line-strong"
    );
  const owners = manage
    ? Array.from(
        mine.reduce((m, e) => {
          const k = e.pool ? POOL : e.ownerState === "none" ? NOBODY : e.owner;
          m.set(k, (m.get(k) ?? 0) + 1);
          return m;
        }, new Map<string, number>())
      ).sort((a, b) => b[1] - a[1])
    : [];
  const ownerLabel = (k: string) => (k === POOL ? "Общий пул" : k === NOBODY ? "Ничьи" : `${base.nameOf(k)}${base.idle.has(k) || !base.users.some((u) => u.active && u.email.toLowerCase() === k) ? " (не работает)" : ""}`);

  const row = (e: BaseEntry) => {
    const href = hrefOf(e);
    const chat = chatOf(e);
    const note = flags(e);
    return (
      <li key={e.key} className={clsx("px-4 py-2.5 grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-1 lg:items-center text-sm", manage ? "lg:grid-cols-[minmax(0,1.6fr)_124px_minmax(0,1.3fr)_112px_88px]" : "lg:grid-cols-[minmax(0,1.6fr)_124px_minmax(0,1.3fr)_88px]")}>
        <div className="min-w-0">
          {href ? (
            <Link href={href} className="font-medium hover:underline break-words">
              {title(e)}
            </Link>
          ) : (
            <span className="font-medium break-words">{title(e)}</span>
          )}
          <div className="text-xs text-ink-muted break-words">
            {e.waiting && <span className="text-status-critical-ink font-medium">ждёт ответа · </span>}
            {[`${BASE_PRIORITY_LABELS[e.priority]}: ${e.priorityWhy}`, BASE_KIND_LABELS[e.kind], e.city, note].filter(Boolean).join(" · ")}
          </div>
        </div>
        <div>
          <Pill tone={TONE[e.cls]}>{BASE_CLASS_LABELS[e.cls]}</Pill>
        </div>
        <div className="min-w-0 text-ink-secondary break-words">{fact(e)}</div>
        {manage && <div className="text-ink-secondary truncate">{ownerOf(e)}</div>}
        <div className="lg:text-right">
          {chat && (
            <Link href={chat} className="text-accent hover:underline">
              Переписка
            </Link>
          )}
        </div>
      </li>
    );
  };

  return (
    <div>
      <PageHeader
        area="clients"
        title={
          <span className="inline-flex items-center gap-2">
            Люди
            <Hint>
              Все, кого знает CRM, одним списком: покупатели, лиды и те, кто только писал нам. Одна строка на человека. Группа
              считается сама по заявкам, переписке на всех номерах, касаниям и отказам, руками её не ставят. Строка открывает
              карточку человека.
            </Hint>
          </span>
        }
        subtitle={`${scope.length.toLocaleString("ru-RU")} ${q ? "нашлось" : manage && !picked ? "в базе" : "человек"} · покупали у нас: ${scope.filter((e) => e.kind === "client").length.toLocaleString("ru-RU")}`}
        tabs={clientsTabsFor(undefined, role, city)}
      />

      <form action="/clients/people" method="get" role="search" className="flex gap-2 mb-4">
        {picked && <input type="hidden" name="m" value={picked} />}
        <label className="block flex-1 min-w-0">
          <span className="sr-only">Найти человека</span>
          <input type="search" name="q" defaultValue={q} className="input w-full" placeholder={manage ? "Имя, город, телефон или менеджер" : "Имя, город или телефон"} />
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

      <div className="grid grid-cols-2 sm:grid-cols-4 2xl:grid-cols-7 gap-2 sm:gap-3 mb-4">
        {BASE_PRIORITIES.map((g, i) => (
          <Link
            key={g}
            href={link({ p: prio === g ? "" : g, cls: "" })}
            title={BASE_PRIORITY_HINTS[g]}
            aria-current={prio === g ? "true" : undefined}
            className={clsx(
              "rounded-xl border px-3 py-2.5 min-w-0 transition-colors",
              prio === g ? "bg-accent-soft border-accent/30" : "bg-surface border-line-hairline hover:border-line-strong",
              g === "dead" && prio !== g && "opacity-70"
            )}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className={clsx("text-[13px] font-medium truncate", prio === g ? "text-accent" : "text-ink-primary")}>
                {i + 1}. {BASE_PRIORITY_LABELS[g]}
              </span>
              <b className="text-base font-bold tabular-nums">{prioCount(g).toLocaleString("ru-RU")}</b>
            </div>
            <div className="text-xs text-ink-muted truncate">{BASE_PRIORITY_TODO[g]}</div>
          </Link>
        ))}
      </div>

      {manage && owners.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1 mb-4 -mx-1 px-1" role="group" aria-label="Чьи люди">
          {["", ...owners.map(([k]) => k)].map((k) => (
            <Link key={k || "all"} href={link({ m: k })} className={chip(picked === k)}>
              {k ? ownerLabel(k) : "Вся база"}
              <b className="font-medium tabular-nums text-ink-muted">{(k ? owners.find(([o]) => o === k)?.[1] ?? 0 : mine.length).toLocaleString("ru-RU")}</b>
            </Link>
          ))}
        </div>
      )}

      <div className="card !p-0 overflow-hidden">
        {prio && (
          <div className="px-4 py-3 border-b border-line-hairline">
            <div className="text-xs text-ink-muted">
              {BASE_PRIORITY_LABELS[prio]}: {BASE_PRIORITY_HINTS[prio]}. Что делать: {BASE_PRIORITY_TODO[prio]}.
              {prio === "dead" && " Группа считается сама: человек написал или купил, и он возвращается в работу."}
            </div>
            {whys.length > 1 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {[["", inPrio.length] as [string, number], ...whys].map(([w, n]) => (
                  <Link key={w || "all"} href={link({ why: w })} className={chip(why === w)}>
                    {w || "Все причины"}
                    <b className="font-medium tabular-nums text-ink-muted">{n.toLocaleString("ru-RU")}</b>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
        <details className="border-b border-line-hairline" open={!!cls}>
          <summary className="px-4 py-2.5 text-xs text-ink-muted cursor-pointer select-none hover:text-ink-primary">По состоянию{cls ? `: ${BASE_CLASS_LABELS[cls]}. ${BASE_CLASS_HINTS[cls]}` : ""}</summary>
          <div className="flex flex-wrap gap-2 px-4 pb-3">
            {(["", ...BASE_CLASSES] as ("" | BaseClass)[]).map((c) => (
              <Link key={c || "all"} href={link({ cls: c, p: "" })} title={c ? BASE_CLASS_HINTS[c] : undefined} className={chip(cls === c && !!c)}>
                {c ? BASE_CLASS_LABELS[c] : "Любое"}
                {c && <b className="font-medium tabular-nums text-ink-muted">{countOf(c).toLocaleString("ru-RU")}</b>}
              </Link>
            ))}
          </div>
        </details>
        <PagedList
          items={sorted.slice(0, LIST_LIMIT).map((e) => row(e))}
          size={20}
          what="человек"
          resetKey={`${q}|${picked}|${cls}|${prio}|${why}`}
          empty={<div className="px-4 py-6 text-sm text-ink-muted">{q ? `По запросу «${q}» никого не нашлось. Проверьте написание или сбросьте отбор по группе.` : "В этой группе никого."}</div>}
        />
        {sorted.length > LIST_LIMIT && (
          <div className="px-4 py-3 text-xs text-ink-muted border-t border-line-hairline">
            Показаны первые {LIST_LIMIT} из {sorted.length.toLocaleString("ru-RU")}. Найдите человека поиском или выберите группу{manage ? " или менеджера" : ""}.
          </div>
        )}
      </div>
    </div>
  );
}
