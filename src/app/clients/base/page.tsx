import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { loadBase, visibleEntries } from "@/lib/baseRunner";
import { BASE_CLASS_LABELS, type BaseClass, type BaseEntry } from "@/lib/baseClass";
import { BASE_PRIORITIES, BASE_PRIORITY_HINTS, BASE_PRIORITY_LABELS } from "@/lib/basePriority";
import { formatDay } from "@/lib/formatDate";
import PageHeader from "@/components/PageHeader";
import Hint from "@/components/Hint";
import Section from "@/components/Section";
import BaseMoves, { type BaseMoveRow } from "@/components/BaseMoves";
import { clientsTabsFor } from "../tabs";
import { cityScopeOf } from "@/lib/cityScope";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

const money = (v: number) => `${Math.round(v).toLocaleString("ru-RU")} ₸`;

/**
 * «Клиенты → Люди → Раздача» (адрес прежний — `/clients/base`). До 02.12.2026 это была страница «База»: плитки,
 * списки на день, все люди по группам и раздача. Списки на день ушли в «Сегодня», люди и группы — в «Люди», а здесь
 * осталось то, что делают только владелец и РОП: чьи люди (менеджер × приоритет), переносы на подтверждение и
 * «раздать» (`baseClass.ts`: `moveTo`, `ownerState`). Остальных отсюда уводит в «Люди» с теми же отборами.
 */
export default async function BasePage({ searchParams }: { searchParams?: { m?: string; cls?: string; p?: string; why?: string } }) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role ?? "";
  const email = (session?.user?.email ?? "").toLowerCase();
  const manage = role === ROLES.ADMIN || role === ROLES.SALES_HEAD;
  // Старые ссылки и закладки «Базы» с отбором по группе ведут туда, где теперь список людей.
  const kept = new URLSearchParams(Object.entries(searchParams ?? {}).filter(([k, v]) => ["m", "cls", "p", "why"].includes(k) && typeof v === "string" && v) as [string, string][]).toString();
  if (!manage || kept) redirect(kept ? `/clients/people?${kept}` : "/clients/people");
  const city = cityScopeOf(session?.user) !== "";

  const base = await loadBase();
  const mine = visibleEntries(base.entries, { email, role });
  const NOBODY = "none";
  const POOL = "pool";
  const link = (next: { m?: string; p?: string }) => {
    const q = new URLSearchParams();
    if (next.m) q.set("m", next.m);
    if (next.p) q.set("p", next.p);
    const out = q.toString();
    return out ? `/clients/people?${out}` : "/clients/people";
  };
  const title = (e: BaseEntry) => e.name || (e.phone ? `Номер …${e.phone.replace(/\D/g, "").slice(-4)}` : "Без имени");
  const fact = (e: BaseEntry) =>
    e.orders
      ? `заказ ${formatDay(e.lastOrderDay)} · заявок ${e.orders} · ${money(e.revenue)}`
      : e.lastInAt
        ? `писал ${formatDay(e.lastInAt.slice(0, 10))}`
        : e.lastAt
          ? `мы писали ${formatDay(e.lastAt.slice(0, 10))}, ответа нет`
          : e.pastOrders
            ? `в прошлой CRM заказов: ${e.pastOrders}; с ним не связывались`
            : "без переписки";

  // Владелец и РОП: чьи люди, переносы и «раздать».
  const owners = manage
    ? Array.from(
        mine.reduce((m, e) => {
          const k = e.pool ? POOL : e.ownerState === "none" ? NOBODY : e.owner;
          m.set(k, [...(m.get(k) ?? []), e]);
          return m;
        }, new Map<string, BaseEntry[]>())
      ).sort((a, b) => b[1].filter((e) => e.kind === "client").length - a[1].filter((e) => e.kind === "client").length || b[1].length - a[1].length)
    : [];
  const ownerLabel = (k: string) => (k === POOL ? "Общий пул" : k === NOBODY ? "Ничьи" : `${base.nameOf(k)}${base.idle.has(k) || !base.users.some((u) => u.active && u.email.toLowerCase() === k) ? " (не работает)" : ""}`);
  const sub = (e: BaseEntry) => [e.priority === "back" && !e.orders ? "Вернуть" : BASE_CLASS_LABELS[e.cls], e.city, e.orders ? `${money(e.revenue)} за ${e.orders} заявок` : fact(e)].filter(Boolean).join(" · ");
  const moves: BaseMoveRow[] = manage
    ? mine
        .filter((e) => e.moveTo)
        .sort((a, b) => b.revenue - a.revenue || (b.lastInAt || "").localeCompare(a.lastInAt || ""))
        .map((e) => ({ key: e.key, name: title(e), sub: sub(e), from: e.owner ? base.nameOf(e.owner) : "ничей", to: base.nameOf(e.moveTo), why: e.moveWhy }))
    : [];
  // Раздать: хозяина нет или он не работает, а человек живой — покупает, разговаривает или тёплый. Кому предложен перенос — в списке выше.
  const VALUABLE: BaseClass[] = ["active", "cooling", "sleeping", "talking", "warm"];
  const toAssign: BaseMoveRow[] = manage
    ? mine
        // Бывшие покупатели прошлой CRM без менеджера — тоже сюда и первыми, даже если лежат в общем пуле: их возвращают звонком, а не рассылкой.
        .filter((e) => e.ownerState !== "ok" && !e.moveTo && ((!e.pool && VALUABLE.includes(e.cls)) || (e.priority === "back" && !e.orders)) && (e.clientIds.length > 0 || e.leadIds.length > 0))
        .sort((a, b) => BASE_PRIORITIES.indexOf(a.priority) - BASE_PRIORITIES.indexOf(b.priority) || b.revenue - a.revenue || b.pastOrders - a.pastOrders)
        .map((e) => ({ key: e.key, name: title(e), sub: sub(e), from: e.owner ? `${base.nameOf(e.owner)} (не работает)` : "ничей" }))
    : [];
  const takers = base.takers.map((t) => ({ email: t, name: base.nameOf(t) })).sort((a, b) => a.name.localeCompare(b.name, "ru"));

  return (
    <div>
      <PageHeader
        area="clients"
        title={
          <span className="inline-flex items-center gap-2">
            Раздача
            <Hint>
              Чьи люди и кому их записать. Хозяин человека: менеджер карточки клиента, иначе лида, иначе тот, на чей номер
              человек пишет. Программа сама менеджера не меняет: она предлагает перенос, вы подтверждаете. Общий пул — лиды
              без менеджера, с которыми никто не работал: им понемногу пишет автопилот «Знакомство».
            </Hint>
          </span>
        }
        tabs={clientsTabsFor(undefined, role, city)}
      />

      <Section tone="warn" icon="alert" title={`Переносы на подтверждение · ${moves.length}`} aside={<span className="text-xs text-ink-muted">записан за одним, а работает с другим</span>} flush>
        <BaseMoves mode="moves" rows={moves} />
      </Section>

      <Section tone="leads" icon="client" title={`Раздать · ${toAssign.length}`} aside={<span className="text-xs text-ink-muted">ничьи и люди тех, кто не работает с клиентами</span>} flush>
        <BaseMoves mode="assign" rows={toAssign} takers={takers} />
      </Section>

      <Section tone="analytics" icon="chart" title="Чьи люди" aside={<span className="text-xs text-ink-muted">менеджер × приоритет</span>} flush>
        <div className="table-scroll overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-ink-secondary border-b border-line-hairline">
                <th className="px-3 py-2.5 font-medium">Чьи</th>
                {BASE_PRIORITIES.map((g) => (
                  <th key={g} className="px-2 py-2.5 font-medium text-right whitespace-nowrap" title={BASE_PRIORITY_HINTS[g]}>
                    {BASE_PRIORITY_LABELS[g]}
                  </th>
                ))}
                <th className="px-3 py-2.5 font-medium text-right">Всего</th>
                <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Куплено</th>
              </tr>
            </thead>
            <tbody>
              {owners.map(([k, list]) => (
                <tr key={k} className="border-b border-line-hairline/70 last:border-0">
                  <td className="px-3 py-2">
                    <Link href={link({ m: k })} className="font-medium hover:underline">
                      {ownerLabel(k)}
                    </Link>
                  </td>
                  {BASE_PRIORITIES.map((g) => {
                    const n = list.filter((e) => e.priority === g).length;
                    return (
                      <td key={g} className="px-2 py-2 text-right tabular-nums">
                        {n ? (
                          <Link href={link({ m: k, p: g })} className="hover:underline">
                            {n.toLocaleString("ru-RU")}
                          </Link>
                        ) : (
                          <span className="text-ink-muted">·</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 text-right tabular-nums font-medium">{list.length.toLocaleString("ru-RU")}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-ink-secondary">{money(list.reduce((s, e) => s + e.revenue, 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
