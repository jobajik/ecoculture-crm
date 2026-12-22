"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { addNeedAction, removeNeedAction } from "@/app/region/plan-actions";
import { unwrap } from "@/lib/actionResult";
import { FLOWER_TYPES, flowerPickLabel, formatGrade, getGradesFor, type FlowerType } from "@/lib/constants";
import { FormError } from "@/components/FormError";

const FLOWERS = Object.values(FLOWER_TYPES) as FlowerType[];
const nf = (n: number) => n.toLocaleString("ru-RU");

/**
 * Спрос клиентов города к фуре (22.12.2026, `truckPlan.ts`): менеджер вписывает, кому и сколько нужно. Главный менеджер
 * видит это, когда составляет предзаказ. После отправки складу список только читают.
 */
export default function TruckNeeds({
  store,
  truckDay,
  varieties,
  canAdd,
  locked,
  needs,
}: {
  store: string;
  truckDay: string;
  varieties: Record<string, string[]>;
  canAdd: boolean;
  locked: boolean;
  needs: { planId: string; name: string; quantity: number; client: string; by: string; canRemove: boolean }[];
}) {
  const router = useRouter();
  const [flower, setFlower] = useState<FlowerType>(FLOWERS[0]);
  const [variety, setVariety] = useState(varieties[FLOWERS[0]]?.[0] ?? "");
  const [grade, setGrade] = useState(getGradesFor(FLOWERS[0])[0] ?? "");
  const [qty, setQty] = useState("");
  const [client, setClient] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, act: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await act();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
    } finally {
      setBusy("");
    }
  }

  function add(e: FormEvent) {
    e.preventDefault();
    void run("add", async () => {
      unwrap(await addNeedAction({ store, truckDay, flowerType: flower, variety, grade, quantity: Number(qty) || 0, client }));
      setQty("");
      setClient("");
    });
  }

  const total = needs.reduce((s, n) => s + n.quantity, 0);
  return (
    <section className="card !p-0 overflow-hidden" aria-label="Спрос клиентов">
      <div className="px-4 sm:px-5 py-3 border-b border-line-hairline flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-semibold text-[15px] mr-auto">Спрос клиентов</h2>
        {total > 0 && <span className="text-sm text-ink-secondary tabular-nums">{nf(total)} шт.</span>}
      </div>
      {needs.length === 0 && <p className="px-4 sm:px-5 py-4 text-sm text-ink-secondary">{locked ? "К этой фуре спрос не вписывали." : "Пока пусто. Впишите, какому клиенту что нужно к этой фуре: количество войдёт в предзаказ."}</p>}
      {needs.map((n) => (
        <div key={n.planId} className="px-4 sm:px-5 py-2.5 border-b border-line-hairline text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="min-w-0 mr-auto">
            <b className="font-medium">{n.client}</b> <span className="text-ink-secondary">{n.name}</span>
            <span className="block text-xs text-ink-muted">вписал(а) {n.by}</span>
          </span>
          <span className="tabular-nums font-medium">{nf(n.quantity)} шт.</span>
          {n.canRemove && (
            <button type="button" className="btn-ghost" disabled={busy !== ""} aria-label={`Убрать: ${n.client}, ${n.name}`} onClick={() => void run(n.planId, async () => unwrap(await removeNeedAction(store, n.planId)))}>
              Убрать
            </button>
          )}
        </div>
      ))}
      {canAdd && (
        <form onSubmit={add} className="px-4 sm:px-5 py-4 grid grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1.3fr)_minmax(0,1fr)_7rem_auto] gap-3 items-end">
          <label className="text-sm col-span-2 lg:col-span-1">
            <span className="label">Клиент</span>
            <input className="input" value={client} maxLength={120} required onChange={(e) => setClient(e.target.value)} placeholder="Имя или магазин" />
          </label>
          <label className="text-sm">
            <span className="label">Цветок</span>
            <select
              className="input"
              value={flower}
              onChange={(e) => {
                const f = e.target.value as FlowerType;
                setFlower(f);
                setVariety(varieties[f]?.[0] ?? "");
                setGrade(getGradesFor(f)[0] ?? "");
              }}
            >
              {FLOWERS.map((t) => (
                <option key={t} value={t}>
                  {flowerPickLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="label">Сорт</span>
            <select className="input" value={variety} onChange={(e) => setVariety(e.target.value)}>
              {(varieties[flower] ?? []).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="label">Длина / категория</span>
            <select className="input" value={grade} onChange={(e) => setGrade(e.target.value)}>
              {getGradesFor(flower).map((g) => (
                <option key={g} value={g}>
                  {formatGrade(g)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="label">Сколько, шт.</span>
            <input className="input text-right tabular-nums" inputMode="numeric" required value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d]/g, "").slice(0, 6))} placeholder="0" />
          </label>
          <button type="submit" className="btn-secondary" disabled={busy !== ""}>
            {busy === "add" ? "Сохраняю…" : "Добавить"}
          </button>
        </form>
      )}
      {error && (
        <div className="px-4 sm:px-5 pb-4">
          <FormError>{error}</FormError>
        </div>
      )}
    </section>
  );
}
