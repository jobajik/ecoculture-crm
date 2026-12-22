"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { confirmTruckPlanAction, recallTruckPlanAction } from "@/app/region/plan-actions";
import { unwrap, unwrapValue } from "@/lib/actionResult";
import { FormError } from "@/components/FormError";

export interface ConfirmLine {
  planId: string;
  name: string;
  asked: number;
  wholesale: number;
  retail: number;
  /** null — склад ещё не ответил. */
  answer: number | null;
  answerNote: string;
  start: { wholesale: number; retail: number };
}

const nf = (n: number) => n.toLocaleString("ru-RU");
const digits = (v: string) => v.replace(/[^\d]/g, "").slice(0, 6);

/**
 * Ответ склада и подтверждение предзаказа (22.12.2026, `truckPlan.ts`). Количество заранее стоит по ответу; больше, чем
 * обещал склад, вписать нельзя. «Подтвердить» превращает предзаказ в обычный заказ на фуру.
 */
export default function TruckPlanConfirm({ store, truckDay, sentLine, canOrder, wait, hasRetail, lines }: { store: string; truckDay: string; sentLine: string; canOrder: boolean; wait: string; hasRetail: boolean; lines: ConfirmLine[] }) {
  const router = useRouter();
  // Только правки человека: ответ склада, пришедший при открытой странице, подставится сам.
  const [edit, setEdit] = useState<Record<string, { w?: string; r?: string }>>({});
  const [busy, setBusy] = useState("");
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const w = (l: ConfirmLine) => edit[l.planId]?.w ?? String(l.start.wholesale);
  const r = (l: ConfirmLine) => edit[l.planId]?.r ?? String(l.start.retail);
  const total = lines.reduce((s, l) => s + (Number(w(l)) || 0) + (Number(r(l)) || 0), 0);
  const cols = hasRetail ? "sm:grid-cols-[minmax(0,1fr)_5rem_9rem_6.5rem_6.5rem]" : "sm:grid-cols-[minmax(0,1fr)_5rem_9rem_6.5rem]";
  const open = canOrder && !wait;

  async function run(key: string, act: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await act();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
      setBusy("");
    }
  }
  const confirm = () =>
    run("confirm", async () => {
      unwrapValue(await confirmTruckPlanAction({ store, truckDay, lines: lines.map((l) => ({ planId: l.planId, wholesale: Number(w(l)) || 0, retail: Number(r(l)) || 0 })) }));
      router.push(`/region/${store}/truck?sent=1`);
      router.refresh();
    });
  const recall = () =>
    run("recall", async () => {
      unwrap(await recallTruckPlanAction(store, truckDay));
      setAsk(false);
      setBusy("");
      router.refresh();
    });

  return (
    <section className="card !p-0 overflow-hidden mb-5" aria-label="Предзаказ у склада">
      <div className="px-4 sm:px-5 py-3 border-b border-line-hairline">
        <h2 className="font-semibold text-[15px]">Что ответил склад</h2>
        <p className="text-xs text-ink-muted mt-0.5">{sentLine}</p>
      </div>
      <div className={clsx("hidden sm:grid gap-x-3 px-5 py-2 text-xs text-ink-muted border-b border-line-hairline", cols)}>
        <span>Позиция</span>
        <span className="text-right">Просили</span>
        <span>Ответ</span>
        <span className="text-right">На опт, шт</span>
        {hasRetail && <span className="text-right">В магазины, шт</span>}
      </div>
      {lines.map((l) => {
        const max = l.answer ?? l.asked;
        const over = (Number(w(l)) || 0) + (Number(r(l)) || 0) > max;
        return (
          <div key={l.planId} className={clsx("grid grid-cols-2 gap-x-3 gap-y-2 items-center px-4 sm:px-5 py-2.5 border-b border-line-hairline text-sm", cols)}>
            <div className="col-span-2 sm:col-span-1 font-medium min-w-0">{l.name}</div>
            <div className="sm:text-right tabular-nums">
              <span className="sm:hidden text-xs text-ink-muted">Просили: </span>
              {nf(l.asked)}
            </div>
            <div className="min-w-0">
              {l.answer === null ? (
                <span className="text-ink-muted">ещё не ответил</span>
              ) : l.answer >= l.asked ? (
                <span className="text-status-good-ink">всё будет</span>
              ) : (
                <span className="text-status-warning-ink">
                  {l.answer > 0 ? `будет ${nf(l.answer)}` : "не будет"}
                  <span className="block text-xs">{l.answerNote}</span>
                </span>
              )}
            </div>
            <label className="sm:text-right">
              <span className="sm:hidden text-xs text-ink-muted">На опт: </span>
              {open ? (
                <input className="input !w-24 text-right tabular-nums" inputMode="numeric" aria-invalid={over || undefined} aria-label={`На опт: ${l.name}`} value={w(l)} onChange={(e) => setEdit((p) => ({ ...p, [l.planId]: { ...p[l.planId], w: digits(e.target.value) } }))} />
              ) : (
                <span className="tabular-nums">{nf(l.start.wholesale)}</span>
              )}
            </label>
            {hasRetail && (
              <label className="sm:text-right">
                <span className="sm:hidden text-xs text-ink-muted">В магазины: </span>
                {open ? (
                  <input className="input !w-24 text-right tabular-nums" inputMode="numeric" aria-invalid={over || undefined} aria-label={`В магазины: ${l.name}`} value={r(l)} onChange={(e) => setEdit((p) => ({ ...p, [l.planId]: { ...p[l.planId], r: digits(e.target.value) } }))} />
                ) : (
                  <span className="tabular-nums">{nf(l.start.retail)}</span>
                )}
              </label>
            )}
            {over && <div className="col-span-2 sm:col-span-full text-xs text-status-critical">Склад подтвердил {nf(max)}, больше заказать нельзя</div>}
          </div>
        );
      })}
      {canOrder && (
        <div className="px-4 sm:px-5 py-4 space-y-3">
          {wait && <p className="text-sm text-ink-secondary">{wait}.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary" disabled={!open || busy !== "" || total === 0} onClick={() => void confirm()}>
              {busy === "confirm" ? "Подтверждаю…" : `Подтвердить заказ${open ? `: ${nf(total)} шт.` : ""}`}
            </button>
            {ask ? (
              <span className="flex flex-wrap items-center gap-2 text-sm">
                Ответы склада пропадут, спрос останется.
                <button type="button" className="btn-danger" disabled={busy !== ""} onClick={() => void recall()}>
                  Да, отозвать
                </button>
                <button type="button" className="btn-ghost" onClick={() => setAsk(false)}>
                  Нет
                </button>
              </span>
            ) : (
              <button type="button" className="btn-secondary" disabled={busy !== ""} onClick={() => setAsk(true)}>
                Отозвать и исправить
              </button>
            )}
          </div>
          {error && <FormError>{error}</FormError>}
        </div>
      )}
    </section>
  );
}
