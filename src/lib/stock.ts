import { listBatches } from "./repo/batches";
import { normalizeStore, type StoreCode } from "./officeStore";
import { getSettings } from "./repo/settings";
import { computeBatchStorageInfo, type StorageStatus } from "./shelfLife";
import { FARM_ORDER, compareGrades, getFarmFor, isLiquidGrade } from "./constants";
import type { Batch, Settings, Shipment } from "./types";
import { priceFor, type PriceRow } from "./priceList";
import { getCurrentPrices } from "./repo/prices";
import { listShipments } from "./repo/shipments";
import { localDayKey } from "./timezone";

// ---------------------------------------------------------------------------
// Сводка остатков «как сейчас»: сколько чего лежит на складе и сколько дней
// прошло с даты срезки. Используется на главной странице — её видят все роли.
// ---------------------------------------------------------------------------

export interface StockGradeRow {
  grade: string;
  quantity: number;
  batches: number;
  /** Возраст самой старой партии этой градации, в днях от срезки. */
  oldestDays: number;
  /** Возраст самой свежей партии — чтобы видеть разброс. */
  newestDays: number;
  maxDays: number;
  status: StorageStatus;
}

export interface StockVarietyCard {
  key: string;
  farm: string;
  flowerType: string;
  variety: string;
  totalQuantity: number;
  oldestDays: number;
  status: StorageStatus;
  grades: StockGradeRow[];
}

export interface UrgentBatchRow {
  batchId: string;
  flowerType: string;
  variety: string;
  grade: string;
  quantity: number;
  daysInStorage: number;
  maxDays: number;
  status: StorageStatus;
  location: string;
}

/**
 * Диапазоны по времени хранения. Границы одинаковые для всех цветков — это
 * вопрос «сколько дней лежит», а не «сколько ему осталось»: владелец смотрит на
 * склад целиком. А вот цвет внутри диапазона у каждого свой, потому что роза на
 * восьмой день уже просрочена, а хризантема ещё свежая (сроки хранения — на
 * вкладке Settings). Поэтому в одном диапазоне могут стоять и зелёный, и
 * красный сорт, и это не ошибка.
 */
export const AGE_BUCKETS = [
  { key: "1-3", label: "1–3 дня", minDays: 0, maxDays: 3 },
  { key: "4-7", label: "4–7 дней", minDays: 4, maxDays: 7 },
  { key: "8-13", label: "8–13 дней", minDays: 8, maxDays: 13 },
  { key: "14+", label: "14 дней и больше", minDays: 14, maxDays: Infinity },
] as const;

export function ageBucketKeyOf(daysInStorage: number): string {
  const bucket = AGE_BUCKETS.find((b) => daysInStorage >= b.minDays && daysInStorage <= b.maxDays);
  return (bucket ?? AGE_BUCKETS[AGE_BUCKETS.length - 1]).key;
}

/**
 * Строка внутри диапазона — ГРАДАЦИЯ (длина у розы, категория у хризантемы и
 * эустомы), а не сорт. Так просил владелец: залежавшийся цветок продают
 * ростовкой — «отдай всю шестидесятку», — и вопрос «что залежалось» на складе
 * означает «какой длины», а не «какого куста».
 *
 * Название цветка остаётся в строке, потому что градации у разных цветков
 * совпадают: «Мини-микс» и «50» есть и у розы, и у эустомы, и без цветка строка
 * читалась бы неоднозначно.
 */
export interface AgeBucketGrade {
  flowerType: string;
  grade: string;
  quantity: number;
  batches: number;
  /** Самая старая партия этой градации внутри диапазона. */
  oldestDays: number;
  maxDays: number;
  status: StorageStatus;
  /**
   * Сколько стеблей строки дольше срока и сколько «скоро срок». Строка красится по худшей партии (`status`), а в
   * итоги идут эти числа: иначе одна старая партия записывала в «дольше срока» всю ростовку диапазона, и карточка
   * расходилась с плиткой склада (02.12.2026: 3 730 против 1 685).
   */
  criticalQty: number;
  warningQty: number;
}

/**
 * Внутри диапазона строки сгруппированы по цветку: «Хризантемы 26 010» одной
 * строкой, а ростовки под ней раскрываются по клику. Без группировки в плитке
 * набегало пятнадцать строк вида «Хризантема Третья», «Роза 50 см» вперемешку,
 * и прочитать «сколько всего хризантемы залежалось» было нельзя.
 */
export interface AgeBucketFlower {
  flowerType: string;
  quantity: number;
  batches: number;
  status: StorageStatus;
  /** Ростовки в естественном порядке цветка: 40, 50, 60… мини-микс, 2 сорт. */
  grades: AgeBucketGrade[];
}

export interface AgeBucketRow {
  key: string;
  label: string;
  minDays: number;
  /** Infinity у последнего диапазона. */
  maxDays: number;
  quantity: number;
  batches: number;
  /** Доля от всего склада, 0…1. */
  share: number;
  /** Худший статус внутри диапазона — им и подсвечивается плитка. */
  status: StorageStatus;
  /** Цветки диапазона, крупные сверху; внутри каждого — ростовки. */
  flowers: AgeBucketFlower[];
}

/**
 * Остаток по компании (производству) — «что лежит у Rose Farm и у Есентая».
 * Деньги и темп считаются, только если странице передали прайс и отгрузки
 * (`loadStockExtras`); форма заявки их не просит и лишних чтений не делает.
 */
export interface StockCompanyRow {
  farm: string;
  stems: number;
  batches: number;
  varieties: number;
  avgAgeDays: number;
  warningStems: number;
  criticalStems: number;
  /** Стоимость остатка по клиентскому прайсу; null — прайс не передан. */
  value: number | null;
  /** Из неё — просроченное. */
  criticalValue: number | null;
  /** Стеблей без цены в прайсе (в стоимость не вошли). */
  unpricedStems: number;
  /** Доля ликвидных длин и категорий, 0–100 (`isLiquidGrade`). */
  liquidPercent: number | null;
  /** Отгружено за последние 7 дней; null — отгрузки не переданы. */
  shipped7: number | null;
  received7: number;
  /** На сколько дней хватит НЕпросроченного при темпе последней недели; null — отгрузок не было. */
  coverDays: number | null;
}

export interface StockSnapshot {
  generatedAt: string;
  totalStems: number;
  totalBatches: number;
  varietyCount: number;
  avgAgeDays: number;
  warningStems: number;
  criticalStems: number;
  byFlowerType: { flowerType: string; quantity: number }[];
  byFarm: { farm: string; quantity: number; batches: number }[];
  varieties: StockVarietyCard[];
  urgent: UrgentBatchRow[];
  /** Разбивка по времени хранения: 1–3, 4–7, 8–13, 14+ дней. */
  ageBuckets: AgeBucketRow[];
  /** По компаниям — в порядке FARM_ORDER. */
  companies: StockCompanyRow[];
  /** Итог по всему, что видит человек, — те же поля, что у компании. */
  overall: StockCompanyRow;
}

/** Прайс и отгрузки для денег и темпа. Читать вместе со складом одним `prefetchTables`. */
export async function loadStockExtras(): Promise<{ prices: Map<string, PriceRow>; shipments: Shipment[] }> {
  const [prices, shipments] = await Promise.all([getCurrentPrices(), listShipments()]);
  return { prices, shipments };
}

/** Самый «тревожный» из двух статусов — им и красим карточку целиком. */
function worseStatus(a: StorageStatus, b: StorageStatus): StorageStatus {
  const rank: Record<StorageStatus, number> = { depleted: 0, ok: 1, warning: 2, critical: 3 };
  return rank[a] >= rank[b] ? a : b;
}

export async function getStockSnapshot(
  now: Date = new Date(),
  /** Для тестов: можно подставить данные вместо чтения из Google-таблицы. */
  injected?: { batches: Batch[]; settings: Settings },
  /** Ограничение по производству — зав. складом видит только свой цветок. */
  farmFilter?: string | null,
  extras?: {
    prices?: Map<string, PriceRow>;
    shipments?: Shipment[];
    /** Только один склад: пусто — основной, «office» — офис; не задан — оба вместе. */
    store?: StoreCode;
  }
): Promise<StockSnapshot> {
  const [batches, settings] = injected
    ? [injected.batches, injected.settings]
    : await Promise.all([listBatches(), getSettings()]);

  const inStoreScope = (b: Batch) => extras?.store === undefined || normalizeStore(b.store) === extras.store;
  const active = batches
    .filter((b) => b.quantityRemaining > 0)
    .filter((b) => !farmFilter || getFarmFor(b.flowerType) === farmFilter)
    .filter(inStoreScope)
    .map((b) => computeBatchStorageInfo(b, settings, now));

  const totalStems = active.reduce((sum, i) => sum + i.batch.quantityRemaining, 0);
  const warningStems = active
    .filter((i) => i.status === "warning")
    .reduce((sum, i) => sum + i.batch.quantityRemaining, 0);
  const criticalStems = active
    .filter((i) => i.status === "critical")
    .reduce((sum, i) => sum + i.batch.quantityRemaining, 0);

  // Средний возраст считаем взвешенным по количеству — так он честнее отражает склад.
  const weightedAge = active.reduce((sum, i) => sum + i.daysInStorage * i.batch.quantityRemaining, 0);
  const avgAgeDays = totalStems > 0 ? weightedAge / totalStems : 0;

  const byTypeMap = new Map<string, number>();
  const byFarmMap = new Map<string, { quantity: number; batches: number }>();
  const varietyMap = new Map<string, StockVarietyCard>();
  const gradeMap = new Map<string, StockGradeRow>();

  for (const info of active) {
    const b = info.batch;
    const qty = b.quantityRemaining;

    byTypeMap.set(b.flowerType, (byTypeMap.get(b.flowerType) ?? 0) + qty);

    const farm = getFarmFor(b.flowerType) ?? "";
    const farmRow = byFarmMap.get(farm) ?? { quantity: 0, batches: 0 };
    farmRow.quantity += qty;
    farmRow.batches += 1;
    byFarmMap.set(farm, farmRow);

    const varietyKey = `${b.flowerType}:${b.variety.trim().toLowerCase()}`;
    const gradeKey = `${varietyKey}:${b.grade.trim().toLowerCase()}`;

    const gradeRow = gradeMap.get(gradeKey) ?? {
      grade: b.grade,
      quantity: 0,
      batches: 0,
      oldestDays: info.daysInStorage,
      newestDays: info.daysInStorage,
      maxDays: info.maxDays,
      status: info.status,
    };
    gradeRow.quantity += qty;
    gradeRow.batches += 1;
    gradeRow.oldestDays = Math.max(gradeRow.oldestDays, info.daysInStorage);
    gradeRow.newestDays = Math.min(gradeRow.newestDays, info.daysInStorage);
    gradeRow.status = worseStatus(gradeRow.status, info.status);
    gradeMap.set(gradeKey, gradeRow);

    const card = varietyMap.get(varietyKey) ?? {
      key: varietyKey,
      farm: getFarmFor(b.flowerType) ?? "",
      flowerType: b.flowerType,
      variety: b.variety,
      totalQuantity: 0,
      oldestDays: 0,
      status: "ok" as StorageStatus,
      grades: [],
    };
    card.totalQuantity += qty;
    card.oldestDays = Math.max(card.oldestDays, info.daysInStorage);
    card.status = worseStatus(card.status, info.status);
    varietyMap.set(varietyKey, card);
  }

  // Раскладываем градации по карточкам сортов.
  for (const [gradeKey, gradeRow] of gradeMap.entries()) {
    const varietyKey = gradeKey.slice(0, gradeKey.lastIndexOf(":"));
    const card = varietyMap.get(varietyKey);
    if (card) card.grades.push(gradeRow);
  }

  const varieties = Array.from(varietyMap.values())
    .map((card) => ({
      ...card,
      // Внутри карточки сначала то, что дольше лежит — его и надо продавать первым.
      grades: card.grades.sort((a, b) => b.oldestDays - a.oldestDays || b.quantity - a.quantity),
    }))
    .sort((a, b) => b.totalQuantity - a.totalQuantity);

  // --- Диапазоны по времени хранения ---------------------------------------
  // Считаем по партиям, а складываем по ГРАДАЦИЯМ: залежавшийся цветок продают
  // ростовкой, поэтому «что залежалось» — это про длину и категорию, а не про
  // сорт. Цветок остаётся в ключе: «Мини-микс» есть у всех троих.
  const bucketMap = new Map<string, Map<string, AgeBucketGrade>>();
  for (const bucket of AGE_BUCKETS) bucketMap.set(bucket.key, new Map());

  for (const info of active) {
    const b = info.batch;
    const rows = bucketMap.get(ageBucketKeyOf(info.daysInStorage))!;
    const key = `${b.flowerType}:${b.grade.trim().toLowerCase()}`;
    const row = rows.get(key) ?? {
      flowerType: b.flowerType,
      grade: b.grade,
      quantity: 0,
      batches: 0,
      oldestDays: info.daysInStorage,
      maxDays: info.maxDays,
      status: info.status,
      criticalQty: 0,
      warningQty: 0,
    };
    row.quantity += b.quantityRemaining;
    if (info.status === "critical") row.criticalQty += b.quantityRemaining;
    else if (info.status === "warning") row.warningQty += b.quantityRemaining;
    row.batches += 1;
    row.oldestDays = Math.max(row.oldestDays, info.daysInStorage);
    row.status = worseStatus(row.status, info.status);
    rows.set(key, row);
  }

  const ageBuckets: AgeBucketRow[] = AGE_BUCKETS.map((bucket) => {
    const grades = Array.from(bucketMap.get(bucket.key)!.values());

    // Складываем ростовки по цветку: крупный цветок сверху, внутри — свой
    // естественный порядок длин и категорий.
    const flowerMap = new Map<string, AgeBucketFlower>();
    for (const g of grades) {
      const row = flowerMap.get(g.flowerType) ?? {
        flowerType: g.flowerType,
        quantity: 0,
        batches: 0,
        status: "ok" as StorageStatus,
        grades: [] as AgeBucketGrade[],
      };
      row.quantity += g.quantity;
      row.batches += g.batches;
      row.status = worseStatus(row.status, g.status);
      row.grades.push(g);
      flowerMap.set(g.flowerType, row);
    }
    const flowers = Array.from(flowerMap.values())
      .map((f) => ({
        ...f,
        grades: f.grades.sort((a, b) => compareGrades(f.flowerType, a.grade, b.grade)),
      }))
      .sort((a, b) => b.quantity - a.quantity);

    const quantity = grades.reduce((s, g) => s + g.quantity, 0);
    return {
      key: bucket.key,
      label: bucket.label,
      minDays: bucket.minDays,
      maxDays: bucket.maxDays,
      quantity,
      batches: grades.reduce((s, g) => s + g.batches, 0),
      share: totalStems > 0 ? quantity / totalStems : 0,
      status: grades.reduce<StorageStatus>((worst, g) => worseStatus(worst, g.status), "ok"),
      flowers,
    };
  });

  const urgent: UrgentBatchRow[] = active
    .filter((i) => i.status === "warning" || i.status === "critical")
    .sort((a, b) => b.percentUsed - a.percentUsed)
    .slice(0, 12)
    .map((i) => ({
      batchId: i.batch.batchId,
      flowerType: i.batch.flowerType,
      variety: i.batch.variety,
      grade: i.batch.grade,
      quantity: i.batch.quantityRemaining,
      daysInStorage: i.daysInStorage,
      maxDays: i.maxDays,
      status: i.status,
      location: i.batch.location,
    }));

  // --- По компаниям -----------------------------------------------------------
  const weekAgo = localDayKey(new Date(now.getTime() - 6 * 86_400_000));
  const batchById = new Map(batches.map((b) => [b.batchId, b]));
  const inScope = (b: Batch) => (!farmFilter || getFarmFor(b.flowerType) === farmFilter) && inStoreScope(b);
  function companyRow(farm: string, match: (b: Batch) => boolean): StockCompanyRow {
    const rows = active.filter((i) => match(i.batch));
    const stems = rows.reduce((s, i) => s + i.batch.quantityRemaining, 0);
    const priced = extras?.prices;
    let value = 0;
    let criticalValue = 0;
    let unpricedStems = 0;
    let liquid = 0;
    for (const i of rows) {
      const q = i.batch.quantityRemaining;
      if (isLiquidGrade(i.batch.flowerType, i.batch.grade)) liquid += q;
      if (!priced) continue;
      const price = priceFor(priced, i.batch.flowerType, i.batch.variety, i.batch.grade);
      if (price > 0) {
        value += price * q;
        if (i.status === "critical") criticalValue += price * q;
      } else unpricedStems += q;
    }
    const shipped7 = extras?.shipments
      ? extras.shipments
          .filter((sh) => (sh.createdAt || "").slice(0, 10) >= weekAgo)
          .filter((sh) => {
            const b = batchById.get(sh.batchId);
            return !!b && inScope(b) && match(b);
          })
          .reduce((s, sh) => s + sh.quantity, 0)
      : null;
    const received7 = batches
      .filter((b) => inScope(b) && match(b) && (b.receivedAt || "").slice(0, 10) >= weekAgo)
      .reduce((s, b) => s + b.quantityIn, 0);
    const critical = rows.filter((i) => i.status === "critical").reduce((s, i) => s + i.batch.quantityRemaining, 0);
    return {
      farm,
      stems,
      batches: rows.length,
      varieties: new Set(rows.map((i) => `${i.batch.flowerType}:${i.batch.variety.trim().toLowerCase()}`)).size,
      avgAgeDays: stems > 0 ? rows.reduce((s, i) => s + i.daysInStorage * i.batch.quantityRemaining, 0) / stems : 0,
      warningStems: rows.filter((i) => i.status === "warning").reduce((s, i) => s + i.batch.quantityRemaining, 0),
      criticalStems: critical,
      value: priced ? value : null,
      criticalValue: priced ? criticalValue : null,
      unpricedStems,
      liquidPercent: stems > 0 ? (liquid / stems) * 100 : null,
      shipped7,
      received7,
      // Просроченное уже не продаётся — считаем запас без него.
      coverDays: shipped7 !== null && shipped7 > 0 ? Math.max(0, stems - critical) / (shipped7 / 7) : null,
    };
  }
  const companies = FARM_ORDER.filter((f) => !farmFilter || f === farmFilter)
    .map((f) => companyRow(f, (b) => getFarmFor(b.flowerType) === f))
    .filter((c) => c.stems > 0 || c.received7 > 0 || (c.shipped7 ?? 0) > 0);
  const overall = companyRow("", () => true);

  return {
    companies,
    overall,
    generatedAt: now.toISOString(),
    totalStems,
    totalBatches: active.length,
    varietyCount: varieties.length,
    avgAgeDays,
    warningStems,
    criticalStems,
    byFlowerType: Array.from(byTypeMap.entries())
      .map(([flowerType, quantity]) => ({ flowerType, quantity }))
      .sort((a, b) => b.quantity - a.quantity),
    byFarm: Array.from(byFarmMap.entries())
      .map(([farm, v]) => ({ farm, quantity: v.quantity, batches: v.batches }))
      .sort((a, b) => b.quantity - a.quantity),
    varieties,
    urgent,
    ageBuckets,
  };
}
