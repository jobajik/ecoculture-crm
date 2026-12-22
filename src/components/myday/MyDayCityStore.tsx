import Link from "next/link";
import { inStore, isRegionStore, normalizeStore, regionStoreInfo } from "@/lib/officeStore";
import { regionAccess } from "@/lib/regionTruck";
import { buildQueue } from "@/lib/shipQueueRows";
import { confirmRefusal } from "@/lib/orderRules";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { listBatches } from "@/lib/repo/batches";
import { prefetchRegion } from "@/lib/repo/regionTruck";
import { formatDay } from "@/lib/formatDate";
import { localDayKey } from "@/lib/timezone";
import { loadTruckOrders } from "@/app/region/load";

const nf = (v: number) => Math.round(v).toLocaleString("ru-RU");

/**
 * «Мой день» менеджера города: склад города — что ждёт его как того, кто ведёт склад (11.12.2026, владелец: «сделай
 * так, чтобы менеджер в Астане Нуркадыр пока сам выполнил функцию зав. склада»). Права на склад у менеджера, посаженного
 * в город, были и раньше (`regionAccess`: приёмка фуры, отгрузка клиентам, списание, пересчёт), но на главной о складе
 * не было ни слова — и в Астане с 16.11 не приняли ни одной фуры: 12 заказов, 54 010 шт. «в пути», остаток города в CRM
 * не сходился с полками. Здесь — три дела склада со ссылками; блок молчит, только если делать нечего и склад пуст.
 * Сбой чтения блок не рисует: главная обязана открыться.
 */
export default async function MyDayCityStore({ user }: { user: { role: string; email: string; store?: string | null; director?: boolean } }) {
  const store = normalizeStore(user.store);
  const info = regionStoreInfo(store);
  if (!isRegionStore(store) || !info) return null;
  const access = regionAccess({ role: user.role, store, director: user.director }, store);
  if (!access.keeper) return null;
  try {
    const today = localDayKey();
    await prefetchRegion();
    const [truck, orders, batches] = await Promise.all([loadTruckOrders(store, today), listOrdersWithItems(), listBatches()]);
    const transit = truck.orders.filter((o) => o.stage === "transit");
    const transitStems = transit.reduce((s, o) => s + o.pending, 0);
    // Опт уже на остатке, но никто не сказал, всё ли доехало (`uncheckedLanding`).
    const toCheck = truck.orders.filter((o) => o.check > 0 && o.deliveryDate <= today);
    const checkStems = toCheck.reduce((s, o) => s + o.check, 0);
    const days = Array.from(new Set(transit.map((o) => o.deliveryDate))).sort();
    const { ready, waiting } = buildQueue(inStore(orders, store).filter((o) => o.items.length > 0), today, (o) => confirmRefusal(o, user.role, user.email, true) === "");
    const late = ready.filter((x) => x.stage.lateDays > 0).length;
    const stock = inStore(batches, store).reduce((s, b) => s + Math.max(0, b.quantityRemaining), 0);
    if (transit.length === 0 && toCheck.length === 0 && ready.length === 0 && waiting.length === 0 && stock <= 0) return null;
    const base = `/region/${store}`;
    const row = "flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3";
    return (
      <section className={`card !p-0 overflow-hidden mb-5 ${transit.length > 0 ? "border-status-warning/50" : ""}`} aria-label={`Склад ${info.genitive}`}>
        <div className="px-4 py-2.5 border-b border-line-hairline flex flex-wrap items-baseline gap-x-2">
          <h2 className="font-medium">Склад {info.genitive} ведёте вы</h2>
          <span className="text-xs text-ink-muted">приёмка фуры, отгрузка клиентам, списание и пересчёт</span>
        </div>
        <div className="divide-y divide-line-hairline text-sm">
          <div className={`${row} ${transit.length > 0 ? "bg-status-warning/10" : ""}`}>
            <span className="mr-auto min-w-0">
              {transit.length > 0 ? (
                <>
                  <b className="font-semibold">Фура ждёт приёмки: {nf(transitStems)} шт.</b>{" "}
                  <span className="text-ink-secondary">
                    Заказов: {transit.length}, отгружены {days.map((d) => formatDay(d)).join(", ")}. Пока не подтвердите, сколько приехало, цветка нет на остатке города и продать его нельзя.
                  </span>
                </>
              ) : toCheck.length > 0 ? (
                <>
                  <b className="font-semibold">Фура приехала? Сверьте {nf(checkStems)} шт.</b> <span className="text-ink-secondary">Цветок уже на остатке. Если что-то не доехало, отметьте: иначе потери в дороге лягут на ваш склад.</span>
                </>
              ) : (
                <span className="text-ink-secondary">Фуры в пути нет: всё отгруженное принято.</span>
              )}
            </span>
            <span className="flex flex-wrap gap-2">
              <Link href={`${base}/plan`} className="btn-secondary">
                Предзаказ
              </Link>
              <Link href={`${base}/truck`} className={transit.length + toCheck.length > 0 ? "btn-primary" : "btn-secondary"}>
                {transit.length > 0 ? "Принять фуру" : toCheck.length > 0 ? "Сверить приезд" : "Фура"}
              </Link>
            </span>
          </div>
          <div className={row}>
            <span className="mr-auto min-w-0">
              <b className="font-semibold">Заявки клиентам к отгрузке: {nf(ready.length)}</b>{" "}
              <span className="text-ink-secondary">
                {late > 0 ? `опаздывают ${nf(late)} · ` : ""}
                ждут оплаты или подтверждения {nf(waiting.length)}
              </span>
            </span>
            <Link href={`${base}/ship`} className={ready.length > 0 ? "btn-primary" : "btn-secondary"}>
              Отгрузка клиентам
            </Link>
          </div>
          <div className={row}>
            <span className="mr-auto min-w-0">
              <b className="font-semibold">На складе города: {nf(stock)} шт.</b> <span className="text-ink-secondary">Не сходится с полками — пересчитайте; испорченное — спишите.</span>
            </span>
            <span className="flex flex-wrap gap-2">
              <Link href={base} className="btn-secondary">
                Остатки
              </Link>
              <Link href={`${base}/writeoff?mode=recount`} className="btn-secondary">
                Пересчёт
              </Link>
              <Link href={`${base}/writeoff`} className="btn-secondary">
                Списание
              </Link>
            </span>
          </div>
        </div>
      </section>
    );
  } catch {
    return null;
  }
}
