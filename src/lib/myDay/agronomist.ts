import { FLOWER_TYPE_LABELS_PLURAL, flowerTypesForFarm, getFarmFor, isTopGrade, weeksOfMonth } from "../constants";
import { addDaysToKey } from "../dayKey";
import { expectedToDate } from "../planOverview";
import { receivedDay } from "../receivedToday";
import { toIsoDateTime } from "../sheetDate";
import { localDayKey } from "../timezone";
import type { Batch, Writeoff } from "../types";

/**
 * «Мой день» агронома (02.12.2026, владелец: «делай» на «Мой день для розницы и агронома» — до этого у агронома на
 * главной стояла общая сводка склада).
 *
 * Его вопросы: сколько срезали сегодня и на неделе против своего же прогноза, идёт ли месяц по плану, какой выходит
 * цветок (доля высшей) и сколько теряем. Правила те же, что в остальном сайте: срезано — приёмка ОСНОВНОГО склада
 * по дню срезки (у отрезков для офиса и городов приход ноль, срезка не задваивается); прогноз — недели агронома
 * (`forecastByWeek`: сорта, иначе ростовка); «к сегодня по плану» — прошедшие недели целиком, текущая по дням
 * (`expectedToDate`); высшая — `isTopGrade`; списание — по дню списания, цветок берётся из партии. Только свой
 * цветок (грабли 1.1-ter). Проверка — `check-myday-agronomist`.
 */
export interface AgroWeekRow {
  code: string;
  label: string;
  plan: number;
  fact: number;
  state: "past" | "current" | "future";
}

export interface AgroFlowerRow {
  flowerType: string;
  label: string;
  plan: number;
  fact: number;
  /** Доля высшей в срезке месяца, %; null — срезки нет. */
  topPercent: number | null;
}

export interface AgronomistDay {
  flowers: string[];
  today: { stems: number; batches: number; yesterday: number };
  week: { label: string; plan: number; fact: number; expected: number } | null;
  month: {
    plan: number;
    fact: number;
    expected: number;
    /** Факт к плану «на сегодня», %; null — плана нет. */
    percent: number | null;
    weeks: AgroWeekRow[];
    byFlower: AgroFlowerRow[];
    /** Недели с сегодняшней и дальше, на которые прогноза нет. */
    noForecast: string[];
  };
  writeoffs: { stems: number; percent: number | null; reasons: { reason: string; stems: number }[] };
}

/** День срезки партии: дата срезки, нет — день приёмки. */
function cutDay(b: Batch): string {
  const h = (b.harvestDate || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(h) ? h : receivedDay(b.receivedAt);
}

function dayOfStamp(raw: string): string {
  const v = toIsoDateTime(raw);
  if (!v) return "";
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? "" : localDayKey(d);
  }
  return v.slice(0, 10);
}

export function buildAgronomistDay(input: {
  farm: string;
  batches: Batch[];
  writeoffs: Writeoff[];
  /** [цветок][код недели] — стебли прогноза за текущий месяц. */
  forecast: Record<string, Record<string, number>>;
  today: string;
}): AgronomistDay {
  const { today, farm } = input;
  const flowers = flowerTypesForFarm(farm);
  const month = today.slice(0, 7);
  const weeks = weeksOfMonth(month);
  // Срезка — только настоящая приёмка основного склада.
  const cut = input.batches.filter((b) => !b.store && b.quantityIn > 0 && getFarmFor(b.flowerType) === farm);
  const sumIn = (list: Batch[]) => list.reduce((s, b) => s + b.quantityIn, 0);
  const between = (from: string, to: string) => cut.filter((b) => {
    const d = cutDay(b);
    return d >= from && d <= to;
  });

  const todayCut = between(today, today);
  const yesterday = addDaysToKey(today, -1);

  const planOfWeek = (code: string) => flowers.reduce((s, f) => s + (input.forecast[f]?.[code] ?? 0), 0);
  const planByWeek: Record<string, number> = {};
  for (const w of weeks) planByWeek[w.code] = planOfWeek(w.code);

  const weekRows: AgroWeekRow[] = weeks.map((w) => ({
    code: w.code,
    label: w.label,
    plan: planByWeek[w.code],
    fact: sumIn(between(w.from, w.to > today ? today : w.to)),
    state: w.to < today ? "past" : w.from <= today ? "current" : "future",
  }));
  const current = weeks.find((w) => w.from <= today && w.to >= today) ?? null;
  const monthCut = between(`${month}-01`, today);
  const plan = weekRows.reduce((s, w) => s + w.plan, 0);
  const fact = sumIn(monthCut);
  const expected = expectedToDate(weeks, planByWeek, today);

  const byFlower: AgroFlowerRow[] = flowers
    .map((f) => {
      const list = monthCut.filter((b) => b.flowerType === f);
      const total = sumIn(list);
      const top = sumIn(list.filter((b) => isTopGrade(f, b.grade)));
      return {
        flowerType: f,
        label: FLOWER_TYPE_LABELS_PLURAL[f] ?? f,
        plan: weeks.reduce((s, w) => s + (input.forecast[f]?.[w.code] ?? 0), 0),
        fact: total,
        topPercent: total > 0 ? (top / total) * 100 : null,
      };
    })
    .filter((r) => r.plan > 0 || r.fact > 0);

  // Списания за 7 дней по своему цветку; доля — от срезанного за те же 7 дней.
  const weekAgo = addDaysToKey(today, -6);
  const flowerOfBatch = new Map(input.batches.map((b) => [b.batchId, b.flowerType]));
  const lost = input.writeoffs.filter((w) => {
    const f = flowerOfBatch.get(w.batchId);
    if (!f || getFarmFor(f) !== farm) return false;
    const d = dayOfStamp(w.createdAt);
    return d >= weekAgo && d <= today;
  });
  const lostStems = lost.reduce((s, w) => s + (w.quantity || 0), 0);
  const cut7 = sumIn(between(weekAgo, today));
  const byReason = new Map<string, number>();
  for (const w of lost) {
    // «Пересчёт · с 24.08» и «Пересчёт» — одна причина: примечание после разделителя не в счёт.
    const reason = (w.reason || "Без причины").split(/\s[·—-]\s/)[0].trim() || "Без причины";
    byReason.set(reason, (byReason.get(reason) ?? 0) + (w.quantity || 0));
  }

  return {
    flowers,
    today: { stems: sumIn(todayCut), batches: todayCut.length, yesterday: sumIn(between(yesterday, yesterday)) },
    week: current
      ? {
          label: current.label,
          plan: planByWeek[current.code],
          fact: sumIn(between(current.from, today)),
          expected: expectedToDate([current], planByWeek, today),
        }
      : null,
    month: {
      plan,
      fact,
      expected,
      percent: expected > 0 ? (fact / expected) * 100 : null,
      weeks: weekRows,
      byFlower,
      noForecast: weekRows.filter((w) => w.state !== "past" && w.plan <= 0).map((w) => w.label),
    },
    writeoffs: {
      stems: lostStems,
      percent: cut7 > 0 ? (lostStems / cut7) * 100 : null,
      reasons: Array.from(byReason, ([reason, stems]) => ({ reason, stems })).sort((a, b) => b.stems - a.stems).slice(0, 5),
    },
  };
}
