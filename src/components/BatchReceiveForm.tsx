"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createBatchAction } from "@/app/warehouse/actions";
import { FLOWER_TYPE_LABELS, formatGrade, getGradesFor, gradeColumnLabel, flowerPickLabel } from "@/lib/constants";
import type { FlowerType } from "@/lib/constants";
import { unwrapValue } from "@/lib/actionResult";
import { FormError } from "@/components/FormError";

type FlowerTypeKey = FlowerType;

export default function BatchReceiveForm({
  varieties,
  allowedTypes,
  today,
}: {
  varieties: Record<string, string[]>;
  /** Типы цветка своего производства — остальные зав. складом принимать не может. */
  allowedTypes: string[];
  /** Сегодня по Алматы, «ГГГГ-ММ-ДД», — с сервера (`localDayKey`), а не по часам браузера. */
  today: string;
}) {
  const router = useRouter();
  const initialType = (allowedTypes[0] ?? "rose") as FlowerTypeKey;
  const [flowerType, setFlowerType] = useState<FlowerTypeKey>(initialType);
  const [variety, setVariety] = useState<string>(varieties[initialType]?.[0] ?? "");
  const [grade, setGrade] = useState<string>(getGradesFor(initialType)[0] ?? "");
  const [quantityIn, setQuantityIn] = useState("");
  const [harvestDate, setHarvestDate] = useState(today);
  const [location, setLocation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const batchId = unwrapValue(await createBatchAction({
        flowerType,
        variety: variety.trim(),
        grade,
        quantityIn: Number(quantityIn),
        harvestDate,
        location: location.trim(),
      }));
      // Код показываем, но отдельной мелкой строкой: подтверждение приёмки
      // важнее кода, а код нужен лишь чтобы подписать ведро.
      setSuccess(batchId);
      setQuantityIn("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить партию");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-2 gap-4">
        <div>
          <label className="block">
          <span className="label">Тип цветка</span>
          <select
            className="input"
            value={flowerType}
            onChange={(e) => {
              const next = e.target.value as FlowerTypeKey;
              setFlowerType(next);
              setGrade(getGradesFor(next)[0] ?? "");
              setVariety(varieties[next]?.[0] ?? "");
            }}
          >
            {allowedTypes.map((value) => (
              <option key={value} value={value}>
                {flowerPickLabel(value)}
              </option>
            ))}
          </select>
          </label>
        </div>
        <div>
          <label className="block">
          <span className="label">Сорт *</span>
          <select className="input" value={variety} onChange={(e) => setVariety(e.target.value)} required>
            {(varieties[flowerType] ?? []).map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          </label>
        </div>
        <div>
          <label className="block">
          <span className="label">{gradeColumnLabel(flowerType)} *</span>
          <select className="input" value={grade} onChange={(e) => setGrade(e.target.value)} required>
            {getGradesFor(flowerType).map((g) => (
              <option key={g} value={g}>
                {formatGrade(g)}
              </option>
            ))}
          </select>
          </label>
        </div>
        <div>
          <label className="block">
          <span className="label">Количество, шт *</span>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            className="input"
            value={quantityIn}
            onChange={(e) => setQuantityIn(e.target.value)}
            required
          />
          </label>
        </div>
        <div>
          <label className="block">
          <span className="label">Срезка *</span>
          <input
            type="date"
            className="input"
            value={harvestDate}
            onChange={(e) => setHarvestDate(e.target.value)}
            required
          />
          </label>
        </div>
        <div>
          <label className="block">
          <span className="label">Место хранения</span>
          <input className="input" placeholder="Холодильник 1" value={location} onChange={(e) => setLocation(e.target.value)} />
          </label>
        </div>
      </div>

      {error && <FormError>{error}</FormError>}
      {success && (
        <div role="status" className="text-sm text-status-good-ink bg-status-good/10 rounded-lg px-3 py-2">
          Партия принята на склад
          <span className="block text-xs text-ink-muted font-mono mt-0.5">{success}</span>
        </div>
      )}

      <button type="submit" disabled={submitting} className="btn-primary w-full sm:w-auto sm:min-w-[200px]">
        {submitting ? "Сохранение…" : "Принять партию"}
      </button>
    </form>
  );
}
