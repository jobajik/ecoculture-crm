import Link from "next/link";
import type { DayUser } from "@/lib/myDay/greeting";
import { buildRetailDay } from "@/lib/myDay/retail";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { listClients } from "@/lib/repo/clients";
import { prefetchTables, SHEET_TABS } from "@/lib/sheets";
import { localDayKey } from "@/lib/timezone";
import { formatDay } from "@/lib/formatDate";
import { moneyExact } from "@/lib/formatNumber";
import type { StageTone } from "@/lib/orderStage";
import KpiTile from "../KpiTile";
import Pill, { type PillTone } from "../Pill";
import DayCard, { DayEmpty, DayRow } from "./DayCard";

/**
 * «Мой день» менеджера розницы (02.12.2026): сверху четыре плитки, слева магазины на завтра (без заявки первыми,
 * у каждого «Оформить» с уже подставленным магазином и днём), справа что едет сегодня, давно забытые точки и свои
 * клиентские заявки. Цифры считает чистая `buildRetailDay` под `scripts/check-myday-retail.ts`.
 */
const num = (n: number) => n.toLocaleString("ru-RU");
const PILL: Record<StageTone, PillTone> = { muted: "muted", wait: "wait", ready: "good", done: "good" };
const TOMORROW_SHOWN = 12;

export default async function MyDayRetail({ user }: { user: DayUser }) {
  await prefetchTables([SHEET_TABS.ORDERS, SHEET_TABS.ORDER_ITEMS, SHEET_TABS.CLIENTS]);
  const now = new Date();
  const [orders, clients] = await Promise.all([listOrdersWithItems(), listClients()]);
  const day = buildRetailDay({ role: user.role, email: user.email, clients, orders, today: localDayKey(now), now });
  const { tomorrow, today, stale } = day;
  const newShopOrder = (clientId: string) => `/orders/new?retail=1&client=${encodeURIComponent(clientId)}&date=${day.tomorrowDate}`;
  const left = today.stems - today.shipped;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <KpiTile
          icon="store"
          label={`Магазины на завтра, ${formatDay(day.tomorrowDate)}`}
          value={`${tomorrow.totals.covered} из ${tomorrow.totals.shops}`}
          hint={tomorrow.totals.shops === 0 ? "магазинов в базе нет" : tomorrow.missing > 0 ? `${tomorrow.missing} без заявки` : "все с заявкой"}
          tone={tomorrow.missing > 0 ? "bad" : "good"}
          href="/retail"
        />
        <KpiTile
          icon="truck"
          label="Едет в магазины сегодня"
          value={`${num(today.stems)} шт.`}
          hint={today.stems === 0 ? "на сегодня заявок нет" : left > 0 ? `склад ещё не отгрузил ${num(left)} шт.` : "склад отгрузил всё"}
          tone={today.stems > 0 ? (left > 0 ? "warn" : "good") : undefined}
          href={`/retail?date=${localDayKey(now)}`}
        />
        <KpiTile
          icon="leaf"
          label="В магазины за 7 дней"
          value={`${num(day.week.stems)} шт.`}
          hint={day.week.stems > 0 ? `точек: ${day.week.shops} · ${moneyExact(day.week.amount)} по внутренней цене` : "за неделю не возили"}
          href="/retail/summary"
        />
        <KpiTile
          icon="wallet"
          label="Мои клиенты должны"
          value={moneyExact(day.clients.debt)}
          hint={day.clients.open > 0 ? `открытых заявок: ${day.clients.open}` : "открытых заявок нет"}
          tone={day.clients.debt > 0 ? "warn" : undefined}
          href="/orders"
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-5 items-start">
        <div className="xl:col-span-3 min-w-0">
          <DayCard
            tone="retail"
            icon="store"
            title={`Магазины на завтра, ${formatDay(day.tomorrowDate)}`}
            count={tomorrow.missing > 0 ? `без заявки ${tomorrow.missing}` : undefined}
            countTone="bad"
            link={{ href: "/retail", label: "Заявка на день" }}
          >
            {tomorrow.rows.length === 0 && <DayEmpty>В вашем направлении пока нет магазинов. Новую точку заводит администратор.</DayEmpty>}
            {tomorrow.rows.slice(0, TOMORROW_SHOWN).map((r) => (
              <DayRow
                key={r.clientId}
                right={
                  r.empty ? (
                    <>
                      <Pill tone="bad">нет заявки</Pill>
                      <Link href={newShopOrder(r.clientId)} className="btn-primary !py-1.5 !min-h-[36px] text-[13px]">
                        Оформить
                      </Link>
                    </>
                  ) : (
                    <>
                      <span className="font-display font-semibold text-sm tabular-nums">{num(r.stems)} шт.</span>
                      <Link href={newShopOrder(r.clientId)} className="btn-ghost !py-1.5 !min-h-[36px] text-[13px]">
                        + добор
                      </Link>
                    </>
                  )
                }
              >
                <div className="font-semibold text-sm">{r.name}</div>
                <div className="text-[13px] text-ink-secondary truncate" title={r.orders.map((o) => o.positions).join("; ")}>
                  {r.empty ? r.city || "магазин ждёт заявку" : r.orders.map((o) => o.positions).join("; ")}
                </div>
              </DayRow>
            ))}
            {tomorrow.rows.length > TOMORROW_SHOWN && (
              <div className="px-4 sm:px-5 py-2.5 text-[13px] border-t border-line-hairline">
                <Link href="/retail" className="font-semibold text-accent">
                  Ещё {tomorrow.rows.length - TOMORROW_SHOWN} →
                </Link>
              </div>
            )}
          </DayCard>
        </div>

        <div className="xl:col-span-2 min-w-0 space-y-5">
          <DayCard tone="stock" icon="truck" title="Сегодня в магазины" count={today.rows.length} link={{ href: `/retail?date=${localDayKey(now)}`, label: "День" }}>
            {today.rows.length === 0 && <DayEmpty>На сегодня заявок в магазины нет.</DayEmpty>}
            {today.rows.slice(0, 8).map((r) => (
              <DayRow key={r.orderId} right={<Pill tone={PILL[r.tone]}>{r.stage}</Pill>}>
                <div className="text-sm">
                  <Link href={`/orders/${encodeURIComponent(r.orderId)}`} className="font-semibold hover:underline">
                    {r.name}
                  </Link>
                  <span className="text-ink-muted">
                    {" "}
                    · {num(r.stems)} шт.{r.shipped > 0 && r.shipped < r.stems ? ` · отгружено ${num(r.shipped)}` : ""}
                  </span>
                </div>
              </DayRow>
            ))}
          </DayCard>

          {stale.length > 0 && (
            <DayCard tone="warn" icon="clock" title="Давно не возили" count={stale.length} countTone="wait" hint="неделя и дольше, на завтра заявки нет" link={{ href: "/retail/shops", label: "Магазины" }}>
              {stale.slice(0, 5).map((r) => (
                <DayRow
                  key={r.clientId}
                  right={
                    <Link href={newShopOrder(r.clientId)} className="btn-secondary !py-1.5 !min-h-[36px] text-[13px]">
                      Оформить
                    </Link>
                  }
                >
                  <div className="text-sm">
                    <span className="font-semibold">{r.name}</span>
                    <span className="text-ink-muted"> · {r.days < 0 ? "ещё не возили" : `${r.days} дн. назад`}</span>
                  </div>
                </DayRow>
              ))}
            </DayCard>
          )}

          <DayCard tone="money" icon="wallet" title="Мои заявки клиентам" count={day.clients.open} hint="не отгружены или не оплачены" link={{ href: "/orders", label: "Все заявки" }}>
            {day.clients.rows.length === 0 && <DayEmpty>Открытых клиентских заявок нет.</DayEmpty>}
            {day.clients.rows.slice(0, 6).map((r) => (
              <DayRow
                key={r.orderId}
                right={
                  <>
                    {r.debt > 0 && <span className="text-[13px] text-status-warning-ink font-medium whitespace-nowrap">долг {moneyExact(r.debt)}</span>}
                    <Pill tone={r.lateDays > 0 ? "bad" : PILL[r.tone]}>{r.stage}</Pill>
                  </>
                }
              >
                <div className="text-sm">
                  <Link href={`/orders/${encodeURIComponent(r.orderId)}`} className="font-semibold hover:underline">
                    {r.client}
                  </Link>
                  <span className="text-ink-muted">
                    {" "}
                    · № {r.code} · {r.delivery}
                  </span>
                </div>
              </DayRow>
            ))}
          </DayCard>
        </div>
      </div>
    </div>
  );
}
