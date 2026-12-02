"use client";

import { moneyExact } from "@/lib/formatNumber";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { setManagerConfirmedAction } from "@/app/finance/actions";
import { formatDay } from "@/lib/formatDate";
import { unwrap } from "@/lib/actionResult";

/**
 * Две «зелёные галочки» готовности заявки к сборке.
 * Первую ставит менеджер (согласовал с клиентом), вторую — бухгалтер (увидел деньги).
 * Здесь менеджер может переключить свою; галочка оплаты только показывается.
 *
 * У заявки в НАШ магазин галочка одна. Счёт своему магазину не выставляют, и
 * вторая клетка означала бы «ждём оплату», которой не будет никогда: пустая
 * серая ячейка на каждой розничной заявке читалась бы как недоделка.
 */
export default function ReadyChecks({
  orderId,
  managerConfirmed,
  paid,
  paidAt,
  paymentMethod,
  paidAmount,
  totalAmount,
  invoiceSentAt = "",
  retail = "",
  kind = "",
  consignment = false,
  creditTerms = "",
  canConfirm,
}: {
  orderId: string;
  managerConfirmed: boolean;
  paid: boolean;
  paidAt: string;
  paymentMethod: string;
  /** Сколько денег получено и сколько всего по счёту — оплата бывает частичной. */
  paidAmount: number;
  totalAmount: number;
  /** Когда счёт отправили клиенту. Пусто — не отправляли. */
  invoiceSentAt?: string;
  /** Направление собственной розницы; пусто — обычная продажа наружу. */
  retail?: string;
  /** Вид заявки: «region» — оптовый объём на город, счёта по нему нет. */
  kind?: string;
  /**
   * Заявка на реализацию (пожарка): платят за проданное, ПОСЛЕ отгрузки, —
   * поэтому собирать её можно по одной галочке менеджера (orderReady.ts).
   */
  consignment?: boolean;
  /**
   * Условия клиента, по которым цветок уезжает раньше денег («Отсрочка 7 дней»,
   * «По факту»). Пусто — отгрузка ждёт оплату. Правило — `isCreditTerms()`.
   */
  creditTerms?: string;
  canConfirm: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Счёта клиенту нет у двух видов заявок: перемещение в наш магазин и объём
  // на город. Галочка у обеих одна, но говорить о них надо разными словами —
  // иначе РОП прочитает про «наш магазин» и решит, что открыл чужую заявку.
  const isRetail = !!retail.trim();
  const isRegion = kind.trim().toLowerCase() === "region";
  // Пожарка — перемещение на нашу точку на базаре: денег по заявке нет,
  // выручку точки бухгалтер вносит отчётом за день («Оплаты → Точка на базаре»).
  const noInvoice = isRetail || isRegion || consignment;
  const credit = !noInvoice && !paid && Boolean(creditTerms.trim());
  const ready = managerConfirmed && (noInvoice || paid || credit);
  const partial = !paid && paidAmount > 0;
  // Счёт отправлен, но денег ещё нет — промежуточная ступень между «ничего не
  // сделано» и «оплачено». Без неё серая клетка означала сразу два разных
  // положения дел, и понять по ней, пора ли напоминать клиенту, было нельзя.
  const invoiceSent = !paid && !partial && Boolean((invoiceSentAt || "").trim());
  const money = moneyExact;

  function toggle() {
    if (!canConfirm) return;
    setError(null);
    startTransition(async () => {
      try {
        unwrap(await setManagerConfirmedAction(orderId, !managerConfirmed));
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не удалось сохранить");
      }
    });
  }

  return (
    <div className={clsx("card mb-5", ready && "border-l-4 !border-l-status-good")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-medium">
            {ready
              ? noInvoice
                ? "✓ Готова к отгрузке"
                : credit
                  ? "✓ Готова к отгрузке · в долг"
                  : "✓✓ Готова к отгрузке"
              : !managerConfirmed
                ? "Ждёт подтверждения"
                : "Ждёт оплаты"}
          </h2>
          {(isRegion || isRetail || consignment) && (
            <p className="text-sm text-ink-secondary mt-0.5">
              {isRegion
                ? "Объём на город, без счёта"
                : isRetail
                  ? "Наш магазин, без оплаты"
                  : "Перемещение на нашу точку на базаре, без оплаты по заявке"}
            </p>
          )}
        </div>
      </div>

      <div className={clsx("grid gap-3 mt-4", !noInvoice && "sm:grid-cols-2 lg:grid-cols-1")}>
        <div className="flex items-start gap-3 rounded-lg border border-line-hairline p-3">
          <span
            className={clsx(
              "inline-flex items-center justify-center w-7 h-7 rounded-lg shrink-0 text-base",
              managerConfirmed
                ? "bg-status-good/15 text-status-good-ink"
                : "bg-surface-plane text-ink-muted"
            )}
          >
            {managerConfirmed ? "✓" : "—"}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-medium">
              {isRegion
                ? "РОП подтвердил объём"
                : isRetail
                  ? "Менеджер розницы подтвердил"
                  : "Менеджер подтвердил"}
            </div>
            {canConfirm && (
              <button
                onClick={toggle}
                disabled={pending}
                className="btn-secondary !py-1 !px-2.5 text-xs mt-2"
              >
                {pending ? "Сохраняю…" : managerConfirmed ? "Снять подтверждение" : "Подтвердить"}
              </button>
            )}
          </div>
        </div>

        {!noInvoice && (
        <div className="flex items-start gap-3 rounded-lg border border-line-hairline p-3">
          <span
            className={clsx(
              "inline-flex items-center justify-center w-7 h-7 rounded-lg shrink-0 text-base",
              paid
                ? "bg-status-good/15 text-status-good-ink"
                : partial
                  ? "bg-[#8a5a00]/15 text-status-warning-ink"
                  : "bg-surface-plane text-ink-muted"
            )}
          >
            {paid ? "✓" : partial ? "½" : invoiceSent ? "→" : "—"}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-medium">
              {paid
                ? "Оплачено"
                : partial
                  ? "Оплачено частично"
                  : invoiceSent
                    ? "Счёт отправлен"
                    : "Не оплачено"}
            </div>
            <div className="text-xs text-ink-muted">
              {paid
                ? `${paymentMethod || "способ не указан"}${
                    paidAt ? ` · ${formatDay(paidAt, "")}` : ""
                  }`
                : partial
                  ? `Получено ${money(paidAmount)} из ${money(totalAmount)}`
                  : invoiceSent
                    ? formatDay(invoiceSentAt, "")
                    : credit
                        ? creditTerms.trim()
                      : "Отмечает бухгалтер"}
            </div>
            {partial && (
              <div className="text-xs text-status-warning-ink mt-0.5">
                Остаток {money(totalAmount - paidAmount)}
              </div>
            )}
          </div>
        </div>
        )}
      </div>

      {error && <div role="alert" className="text-sm text-status-critical mt-3">{error}</div>}
    </div>
  );
}
