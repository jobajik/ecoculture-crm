"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { answerTruckPlanAction } from "@/app/region/plan-actions";
import { unwrapValue } from "@/lib/actionResult";
import { ANSWER_NOTES, shareShortage } from "@/lib/truckPlan";
import { FormError } from "@/components/FormError";

export interface AnswerPosition {
  key: string;
  name: string;
  /** Лежит на складе и сколько из этого не обещано по заявкам. */
  stock: number;
  free: number;
  pack: number;
  cities: { planId: string; city: string; day: string; asked: number; weekly: number; answer: number | null; note: string }[];
}

const nf = (n: number) => n.toLocaleString("ru-RU");

/**
 * Ответ зав. складом на предзаказы городов (22.12.2026, `truckPlan.ts`). Везде заранее стоит «всё будет»: трогают только то,
 * чего не хватит. Просят больше, чем свободно, — позиция сверху и подсвечена; «Поделить свободное» раздаёт по продажам городов.
 */
export default function PlanAnswerBoard({ positions, due, late, comments }: { positions: AnswerPosition[]; due: string; late: boolean; comments: string[] }) {
  const router = useRouter();
  const [edit, setEdit] = useState<Record<string, { q?: string; note?: string }>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState<string | null>(null);

  type City = AnswerPosition["cities"][number];
  const q = (c: City) => edit[c.planId]?.q ?? String(c.answer ?? c.asked);
  const note = (c: City) => edit[c.planId]?.note ?? (c.note || ANSWER_NOTES[0]);
  const set = (id: string, patch: { q?: string; note?: string }) => {
    setDone("");
    setEdit((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
  };
  const askedOf = (p: AnswerPosition) => p.cities.reduce((s, c) => s + c.asked, 0);
  const tight = positions.filter((p) => askedOf(p) > p.free);
  const fine = positions.filter((p) => askedOf(p) <= p.free);
  const all = positions.flatMap((p) => p.cities);
  const waiting = all.filter((c) => c.answer === null).length;
  const less = all.filter((c) => (Number(q(c)) || 0) < c.asked).length;

  // «Всё будет» стоит заранее и там, где на складе пусто: одно нажатие не должно пообещать лишнего незаметно.
  const risky = tight.filter((p) => p.cities.reduce((s, c) => s + (Number(q(c)) || 0), 0) > p.free).length;

  async function send() {
    setBusy(true);
    setError(null);
    try {
      // Отправляем неотвеченное и изменённое: повторный ответ теми же цифрами слал бы городам лишние сообщения.
      const lines = all.filter((c) => c.answer === null || edit[c.planId]).map((c) => ({ planId: c.planId, quantity: Number(q(c)) || 0, note: (Number(q(c)) || 0) < c.asked ? note(c) : "" }));
      const r = unwrapValue(await answerTruckPlanAction({ lines }));
      setEdit({});
      setDone(`Ответ отправлен, позиций: ${r.positions}. Города подтвердят заказ, и он появится в «Фурах в регионы».`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отправить ответ");
    } finally {
      setBusy(false);
    }
  }

  const block = (p: AnswerPosition, hot: boolean) => (
    <div key={p.key} className={clsx("border-b border-line-hairline last:border-0 px-4 sm:px-5 py-3", hot && "bg-status-warning/10")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
        <span className="font-medium mr-auto min-w-0">{p.name}</span>
        <span className="text-ink-secondary tabular-nums">
          просят {nf(askedOf(p))} · свободно {nf(p.free)}
          {p.stock > p.free && <span className="text-ink-muted"> (лежит {nf(p.stock)}, остальное обещано)</span>}
        </span>
        {hot && p.free > 0 && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              const part = shareShortage(p.free, p.cities.map((c) => ({ id: c.planId, asked: c.asked, weight: c.weekly })), p.pack);
              for (const c of p.cities) set(c.planId, { q: String(part[c.planId]) });
            }}
          >
            Поделить свободное
          </button>
        )}
      </div>
      <div className="mt-2 grid gap-2">
        {p.cities.map((c) => {
          const short = (Number(q(c)) || 0) < c.asked;
          const options = Array.from(new Set([...(c.note ? [c.note] : []), ...ANSWER_NOTES]));
          return (
            <div key={c.planId} className="grid grid-cols-[minmax(0,1fr)_6rem] sm:grid-cols-[minmax(0,13rem)_7rem_6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 items-center text-sm">
              <span className="min-w-0">
                {c.city} <span className="text-xs text-ink-muted">фура {c.day}</span>
                <span className="sm:hidden text-xs text-ink-secondary block">просит {nf(c.asked)}</span>
              </span>
              <span className="hidden sm:block text-ink-secondary tabular-nums">просит {nf(c.asked)}</span>
              <input
                className="input text-right tabular-nums"
                inputMode="numeric"
                aria-label={`Будет: ${p.name}, ${c.city}`}
                aria-invalid={(Number(q(c)) || 0) > c.asked || undefined}
                value={q(c)}
                onChange={(e) => set(c.planId, { q: e.target.value.replace(/[^\d]/g, "").slice(0, 6) })}
              />
              <span className="col-span-2 sm:col-span-1 min-w-0">
                {short ? (
                  <select className="input" aria-label={`Причина: ${p.name}, ${c.city}`} value={note(c)} onChange={(e) => set(c.planId, { note: e.target.value })}>
                    {options.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs text-status-good-ink">всё будет{c.answer === null ? "" : " · отвечено"}</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="pb-24 sm:pb-0">
      <p className={clsx("mb-5 text-sm rounded-lg px-3 py-2", late && waiting > 0 ? "text-status-critical bg-status-critical/10" : "bg-accent-soft/50 text-ink-secondary")}>
        {waiting === 0 ? "На всё отвечено. Пока город не подтвердил, ответ можно поправить." : late ? `Срок ответа был ${due}. Города уже могут подтверждать заказ без вашего ответа.` : `Ответьте до ${due}. Везде уже стоит «всё будет»: поправьте только то, чего не хватит, с учётом срезки до фуры.`}
      </p>
      {comments.length > 0 && (
        <ul className="card mb-5 text-sm space-y-1">
          {comments.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      {tight.length > 0 && (
        <section className="card !p-0 overflow-hidden mb-5">
          <h2 className="px-4 sm:px-5 py-3 font-semibold text-[15px] border-b border-line-hairline">Просят больше, чем сейчас свободно: {tight.length}</h2>
          {tight.map((p) => block(p, true))}
        </section>
      )}
      {fine.length > 0 && (
        <section className="card !p-0 overflow-hidden mb-5">
          <h2 className="px-4 sm:px-5 py-3 font-semibold text-[15px] border-b border-line-hairline">Хватает: {fine.length}</h2>
          {fine.map((p) => block(p, false))}
        </section>
      )}
      {risky > 0 && waiting > 0 && <p className="mb-3 text-sm text-status-warning-ink">Обещаете больше, чем сейчас свободно, позиций: {risky}. Отвечайте так, только если срежете до фуры.</p>}
      {error && <FormError>{error}</FormError>}
      {done && <p className="mb-3 text-sm text-status-good-ink bg-status-good/10 rounded-lg px-3 py-2">{done}</p>}
      <div className="fixed sm:static inset-x-0 bottom-0 z-20 bg-surface sm:bg-transparent border-t sm:border-0 border-line-hairline px-4 py-3 sm:p-0 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={busy || (waiting === 0 && Object.keys(edit).length === 0)} onClick={() => void send()}>
          {busy ? "Отправляю…" : less === 0 ? "Всё будет, ответить" : "Отправить ответ"}
        </button>
        {less > 0 && <span className="text-sm text-ink-secondary">будет меньше, чем просят, строк: {less}</span>}
      </div>
    </div>
  );
}
