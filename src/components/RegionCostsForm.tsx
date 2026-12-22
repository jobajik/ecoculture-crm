"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { saveRegionCostsAction } from "@/app/region/actions";
import { unwrap } from "@/lib/actionResult";
import { FormDone } from "@/components/FormDone";
import { FormError } from "@/components/FormError";

const digits = (v: string) => v.replace(/[^\d]/g, "").slice(0, 8);

/** Из чего считается прибыль городов (22.12.2026, `cityResult.ts`): внутренняя цена одним процентом и цена рейса. */
export default function RegionCostsForm({ pricePct, cities }: { pricePct: number | null; cities: { store: string; label: string; truck: number | null }[] }) {
  const router = useRouter();
  const [pct, setPct] = useState(pricePct === null ? "" : String(pricePct));
  const [truck, setTruck] = useState<Record<string, string>>(() => Object.fromEntries(cities.map((c) => [c.store, c.truck === null ? "" : String(c.truck)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      unwrap(await saveRegionCostsAction({ pricePct: pct === "" ? null : Number(pct), truck: Object.fromEntries(Object.entries(truck).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])) }));
      setDone("Сохранено, прибыль пересчитана.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card">
      <h2 className="font-semibold text-[15px]">Из чего считать прибыль</h2>
      <p className="text-sm text-ink-secondary mt-1 mb-4">По внутренней цене город берёт цветок у хозяйства. Если на позицию есть внутренний прайс, берётся он, если нет, процент от клиентского прайса.</p>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <label className="text-sm">
          <span className="label">Внутренняя цена, % от прайса</span>
          <input className="input text-right tabular-nums" inputMode="numeric" value={pct} placeholder="не задана" onChange={(e) => setPct(digits(e.target.value).slice(0, 3))} />
        </label>
        {cities.map((c) => (
          <label key={c.store} className="text-sm">
            <span className="label">Рейс: {c.label}, ₸</span>
            <input className="input text-right tabular-nums" inputMode="numeric" value={truck[c.store]} placeholder="не вписана" onChange={(e) => setTruck((p) => ({ ...p, [c.store]: digits(e.target.value) }))} />
          </label>
        ))}
      </div>
      <button type="submit" className="btn-primary mt-4" disabled={busy}>
        {busy ? "Сохраняю…" : "Сохранить"}
      </button>
      {error && <FormError className="mt-3">{error}</FormError>}
      <FormDone className="mt-3">{done}</FormDone>
    </form>
  );
}
