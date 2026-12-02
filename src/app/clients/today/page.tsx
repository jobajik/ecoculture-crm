import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import clsx from "clsx";
import { authOptions } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { loadBase, visibleEntries } from "@/lib/baseRunner";
import { BASE_KIND_LABELS, type BaseEntry } from "@/lib/baseClass";
import { buildHabits, usualLabel } from "@/lib/clientHabits";
import { habitOrdersFrom } from "@/lib/clientHabitsRunner";
import { buildTodayQueue, parseTodayDone, todayDoneSetting, TODAY_GROUPS, TODAY_GROUP_HINTS, TODAY_GROUP_LABELS, type TodayGroup, type TodayHabit } from "@/lib/todayQueue";
import { waPhone } from "@/lib/broadcast";
import { phoneKey } from "@/lib/leads";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { listWaMessages } from "@/lib/repo/talks";
import { listAssistantLog } from "@/lib/repo/waLines";
import { canSendOnLeadsLine, visibleLines } from "@/lib/chatAccess";
import { isManagerLine } from "@/lib/waLines";
import { mergeMessages } from "@/lib/whatsapp";
import { openAiConfigured } from "@/lib/openai";
import { cityScopeOf } from "@/lib/cityScope";
import PageHeader from "@/components/PageHeader";
import Hint from "@/components/Hint";
import TodayPanel, { type TodayMessage, type TodayPerson } from "@/components/TodayPanel";
import { clientsTabsFor } from "../tabs";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

const money = (v: number) => `${Math.round(v).toLocaleString("ru-RU")} ₸`;

/**
 * «Клиенты → Сегодня» (02.12.2026). Владелец: «Я бы вкладку клиенты всю переосмыслил», макет принят: «Делаем».
 * Первый экран раздела — не список людей, а очередь дел: кому ответить, какому постояннику пора, кого вернуть и
 * кого дожать. Слева очередь, справа человек: почему он здесь, переписка, ответ (черновик ИИ по нажатию), «+ Заявка»,
 * «Сделано». Правила очереди — `todayQueue.ts`; группы берутся из тех же списков, что в «Базе», поэтому числа сходятся.
 * Владелец и РОП видят очередь всей базы или одного менеджера, менеджер и Земфира — свою.
 */
export default async function TodayPage({ searchParams }: { searchParams?: { m?: string; g?: string; k?: string } }) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role ?? "";
  const email = (session?.user?.email ?? "").toLowerCase();
  const manage = role === ROLES.ADMIN || role === ROLES.SALES_HEAD;
  if (!manage && role !== ROLES.MANAGER && role !== ROLES.LEADGEN) redirect("/clients");
  const city = cityScopeOf(session?.user) !== "";

  const base = await loadBase();
  // Те же вкладки уже прочитаны `loadBase` — эти чтения берутся из памяти; новое чтение одно: журнал помощника.
  const [orders, messages, log, lines] = await Promise.all([listOrdersWithItems(), listWaMessages({ lines: "all" }), listAssistantLog().catch(() => []), visibleLines(role, email)]);

  const mine = visibleEntries(base.entries, { email, role });
  const picked = manage ? (searchParams?.m || "").toLowerCase() : "";
  const scope = picked ? mine.filter((e) => e.owner === picked) : mine;

  const managers = new Set(base.users.filter((u) => u.active && u.role === ROLES.MANAGER).map((u) => u.email));
  const habits = new Map<string, TodayHabit>(
    buildHabits(habitOrdersFrom(orders, managers), base.today)
      .filter((h) => h.regular && h.clientId)
      .map((h) => [
        h.clientId,
        {
          clientId: h.clientId,
          regular: h.regular,
          medianGapDays: Math.round(h.medianGapDays),
          lastAt: h.lastAt,
          nextExpectedAt: h.nextExpectedAt,
          usual: h.usual
            .slice(0, 2)
            .map((u) => `${usualLabel(u)}, ${u.qty} шт.`)
            .join("; "),
        },
      ])
  );
  const done = new Set(parseTodayDone(base.map[todayDoneSetting(email)], base.today));
  const queue = buildTodayQueue({ entries: scope, today: base.today, nowIso: new Date().toISOString(), habits, done });
  const byKey = new Map(scope.map((e) => [e.key, e]));

  const group = TODAY_GROUPS.includes(searchParams?.g as TodayGroup) ? (searchParams?.g as TodayGroup) : "";
  const items = group ? queue.items.filter((i) => i.group === group) : queue.items;
  const explicit = !!searchParams?.k && items.some((i) => i.key === searchParams?.k);
  const current = explicit ? items.find((i) => i.key === searchParams?.k)! : items[0] ?? null;

  const link = (next: { m?: string; g?: string; k?: string }) => {
    const q = new URLSearchParams();
    const m = next.m !== undefined ? next.m : picked;
    const g = next.g !== undefined ? next.g : group;
    if (m) q.set("m", m);
    if (g) q.set("g", g);
    if (next.k) q.set("k", next.k);
    const s = q.toString();
    return s ? `/clients/today?${s}` : "/clients/today";
  };
  const title = (e: BaseEntry) => e.name || (e.phone ? `Номер …${e.phone.replace(/\D/g, "").slice(-4)}` : "Без имени");
  const total = TODAY_GROUPS.reduce((n, g) => n + queue.totals[g], 0);

  // Выбранный человек: переписка с того номера из открытых мне, где было последнее сообщение.
  let person: TodayPerson | null = null;
  let thread: TodayMessage[] = [];
  let canSend = false;
  let cantSendWhy = "";
  let nextHref = link({});
  let aiReady = false;
  if (current) {
    const e = byKey.get(current.key)!;
    const key = phoneKey(e.phone);
    // Своего человека видно целиком: переписка с любого номера, где она шла (что он написал последним, очередь и так
    // показывает). Чужого — только с номеров, открытых мне в «Переписках».
    const open = new Set(lines.map((l) => l.code));
    const own = e.owner === email;
    const chatAll = key ? messages.filter((m) => phoneKey(m.phone) === key && (own || open.has(m.line || ""))) : [];
    const last = chatAll.reduce<(typeof chatAll)[number] | null>((a, m) => (!a || m.at > a.at ? m : a), null);
    const lineCode = last ? last.line || "" : "";
    const line = lines.find((l) => l.code === lineCode);
    const chat = last ? mergeMessages(chatAll.filter((m) => (m.line || "") === lineCode)) : [];
    const autoIds = new Set(log.filter((r) => r.kind === "auto" || r.kind === "nudge").map((r) => r.messageId));
    const crmIds = new Set(log.filter((r) => r.kind === "crm").map((r) => r.messageId));
    thread = chat.slice(-120).map((m) => ({ id: m.messageId, at: m.at, direction: m.direction, type: m.type, text: m.text, by: autoIds.has(m.messageId) ? "ai" : crmIds.has(m.messageId) ? "crm" : "" }));
    if (chat.length > 0) {
      if (lineCode === "leads") {
        canSend = canSendOnLeadsLine(role);
        if (!canSend) cantSendWhy = "С номера Земфиры пишут она, РОП и администратор.";
      } else if (isManagerLine(lineCode)) {
        canSend = !!line?.line && (role === ROLES.ADMIN || line.line.managerEmail === email);
        if (!canSend) cantSendWhy = "С номера менеджера пишет он сам или администратор. Черновик можно открыть в WhatsApp.";
      } else {
        cantSendWhy = "Переписка шла на основном номере, там отвечает бот. Написать можно из своего WhatsApp.";
      }
    }
    // Черновик ИИ просит то же действие, что в «Переписках», а оно пускает только на открытые мне номера.
    const canDraft = chat.length > 0 && open.has(lineCode);
    aiReady = canDraft && openAiConfigured();
    const at = items.findIndex((i) => i.key === current.key);
    const after = items[at + 1] ?? items[at - 1] ?? null;
    nextHref = after ? link({ k: after.key }) : link({});
    person = {
      key: e.key,
      name: title(e),
      phone: waPhone(e.phone) || "",
      groupLabel: TODAY_GROUP_LABELS[current.group],
      wait: current.wait,
      late: current.late,
      why: current.why,
      facts: [BASE_KIND_LABELS[e.kind], e.city, e.orders ? `заявок ${e.orders} на ${money(e.revenue)}` : ""].filter(Boolean).join(" · "),
      owner: manage ? (e.pool ? "общий пул" : e.owner ? `ведёт ${base.nameOf(e.owner)}` : "ничей") : "",
      cardHref: e.clientIds[0] ? `/clients/${e.clientIds[0]}` : e.leadIds[0] ? `/clients/leads/${e.leadIds[0]}` : "",
      orderHref: e.clientIds[0] && role !== ROLES.LEADGEN ? `/orders/new?client=${e.clientIds[0]}` : "",
      line: lineCode,
      lineLabel: line?.label === "Мой номер" ? "мой" : base.lineName(lineCode),
      hasThread: chat.length > 0,
    };
  }

  // Чьи очереди есть сегодня — отбор по менеджеру у владельца и РОПа.
  const mineByKey = new Map(mine.map((e) => [e.key, e]));
  const owners = manage
    ? Array.from(new Set((picked ? buildTodayQueue({ entries: mine, today: base.today, nowIso: new Date().toISOString(), habits, done }) : queue).items.map((i) => mineByKey.get(i.key)?.owner || "").filter(Boolean)))
        .map((o) => ({ email: o, name: base.nameOf(o) }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"))
    : [];
  const chip = (on: boolean) =>
    clsx(
      "min-h-[36px] px-3 rounded-lg border text-[13px] whitespace-nowrap flex items-center gap-1.5",
      on ? "bg-accent-soft text-accent border-accent/25 font-medium" : "bg-surface border-line-hairline text-ink-secondary hover:text-ink-primary hover:border-line-strong"
    );

  return (
    <div>
      <PageHeader
        area="clients"
        title={
          <span className="inline-flex items-center gap-2">
            Сегодня
            <Hint>
              Очередь дел на день по вашим людям: сначала кто написал и ждёт ответа, потом постоянники, которым по их привычке пора
              заказать, потом кто покупал и перестал, и разговоры, где последнее слово за нами. Ответили или нажали «Сделано» —
              человек уходит из очереди до завтра. Все люди и группы — во вкладке «Люди».
            </Hint>
          </span>
        }
        tabs={clientsTabsFor(undefined, role, city)}
      />

      <div className="flex gap-2 overflow-x-auto pb-1 mb-3 -mx-1 px-1" role="group" aria-label="Что показать">
        <Link href={link({ g: "" })} className={chip(!group)} aria-current={!group ? "true" : undefined}>
          Все дела <span className="tabular-nums">{total}</span>
        </Link>
        {TODAY_GROUPS.map((g) => (
          <Link key={g} href={link({ g })} className={chip(group === g)} aria-current={group === g ? "true" : undefined} title={TODAY_GROUP_HINTS[g]}>
            {TODAY_GROUP_LABELS[g]} <span className="tabular-nums">{queue.totals[g]}</span>
          </Link>
        ))}
      </div>
      {manage && owners.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1 mb-3 -mx-1 px-1" role="group" aria-label="Чья очередь">
          <Link href={link({ m: "" })} className={chip(!picked)}>
            Все менеджеры
          </Link>
          {owners.map((o) => (
            <Link key={o.email} href={link({ m: o.email })} className={chip(picked === o.email)}>
              {o.name}
            </Link>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <div className="card text-sm text-ink-secondary">
          {total === 0 ? "На сегодня дел в очереди нет: никто не ждёт ответа, постоянникам ещё не пора, возвращать и дожимать некого." : "В этой группе на сегодня пусто."}{" "}
          <Link href="/clients/people" className="text-accent hover:underline">
            Открыть всех людей
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start">
          <div className={clsx("card !p-0 overflow-hidden", explicit && "hidden lg:block")}>
            <ul className="divide-y divide-line-hairline lg:max-h-[78vh] lg:overflow-y-auto">
              {items.map((i, n) => {
                const e = byKey.get(i.key)!;
                const head = n === 0 || items[n - 1].group !== i.group;
                const on = current?.key === i.key;
                return (
                  <li key={i.key}>
                    {head && !group && (
                      <div className="px-4 pt-3 pb-1 text-xs font-medium text-ink-muted bg-surface-plane border-b border-line-hairline">
                        {TODAY_GROUP_LABELS[i.group]} · {queue.totals[i.group]}
                        {queue.shown[i.group] < queue.totals[i.group] ? `, показаны первые ${queue.shown[i.group]}` : ""}
                      </div>
                    )}
                    <Link href={link({ k: i.key })} scroll={false} aria-current={on ? "true" : undefined} className={clsx("block px-4 py-2.5 min-h-[44px]", on ? "lg:bg-accent-soft" : "hover:bg-surface-plane")}>
                      <div className="flex items-baseline gap-2">
                        <span className="font-medium text-sm truncate min-w-0 flex-1">{title(e)}</span>
                        {i.wait && <span className={clsx("text-xs whitespace-nowrap", i.late ? "text-status-critical-ink font-medium" : "text-ink-muted")}>{i.wait}</span>}
                      </div>
                      <div className="text-xs text-ink-muted truncate">{i.why}</div>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {queue.stale > 0 && (!group || group === "reply") && (
              <div className="px-4 py-2.5 text-xs text-ink-muted border-t border-line-hairline">
                Ещё {queue.stale} написали давно и остались без ответа.{" "}
                <Link href={picked ? `/clients/people?m=${picked}&p=hot` : "/clients/people?p=hot"} className="text-accent hover:underline">
                  Посмотреть в «Людях»
                </Link>
              </div>
            )}
          </div>
          {person && (
            <div className={clsx(!explicit && "hidden lg:block")}>
              <TodayPanel person={person} thread={thread} canSend={canSend} cantSendWhy={cantSendWhy} aiReady={aiReady} nextHref={nextHref} backHref={link({})} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

