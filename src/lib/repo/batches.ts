import { sheetNumber } from "../sheetCell";
import { normalizeStore } from "../officeStore";
import { appendRow, appendRows, readTable, rowAs, rowToRecord, SHEET_TABS, updateWhere, type WriteOp } from "../sheets";
import { generateId } from "../id";
import type { FlowerType } from "../constants";
import type { Batch } from "../types";
import { toIsoDate } from "../sheetDate";

export function toBatch(record: Record<string, string>): Batch {
  return {
    batchId: record.BatchID,
    receivedAt: record.ReceivedAt,
    // Дату приводим к «ГГГГ-ММ-ДД» на входе, а не в местах использования: от неё
    // считаются и срок хранения, и порядок списания FIFO (сортировка строк).
    // Таблица может вернуть её как «03.09.2026» — см. src/lib/sheetDate.ts.
    harvestDate: toIsoDate(record.HarvestDate) || record.HarvestDate,
    flowerType: (record.FlowerType || "rose") as FlowerType,
    variety: record.Variety || "",
    grade: record.Grade || "",
    quantityIn: sheetNumber(record.QuantityIn),
    quantityRemaining: sheetNumber(record.QuantityRemaining),
    location: record.Location || "",
    receivedByEmail: (record.ReceivedByEmail || "").toLowerCase(),
    store: normalizeStore(record.Store),
    sourceBatchId: (record.SourceBatchID || "").trim(),
  };
}

export async function listBatches(): Promise<Batch[]> {
  const table = await readTable(SHEET_TABS.BATCHES);
  return table.rows
    .map((row) => rowAs(SHEET_TABS.BATCHES, row, toBatch))
    .sort((a, b) => (a.harvestDate < b.harvestDate ? -1 : 1));
}

export async function getBatchById(batchId: string): Promise<Batch | null> {
  const batches = await listBatches();
  return batches.find((b) => b.batchId === batchId) ?? null;
}

export interface NewBatchInput {
  harvestDate: string;
  flowerType: FlowerType;
  variety: string;
  grade: string;
  quantityIn: number;
  location?: string;
  receivedByEmail: string;
}

export async function createBatch(input: NewBatchInput): Promise<string> {
  const batchId = generateId("BATCH");
  await appendRow(SHEET_TABS.BATCHES, {
    BatchID: batchId,
    ReceivedAt: new Date().toISOString(),
    HarvestDate: input.harvestDate,
    FlowerType: input.flowerType,
    Variety: input.variety,
    Grade: input.grade,
    QuantityIn: input.quantityIn,
    QuantityRemaining: input.quantityIn,
    Location: input.location ?? "",
    ReceivedByEmail: input.receivedByEmail,
  });
  return batchId;
}

/**
 * Создаёт сразу несколько партий одним запросом к таблице — используется при
 * загрузке приёмки из Excel, чтобы не делать по обращению на каждую строку.
 */
export async function createBatches(inputs: NewBatchInput[]): Promise<string[]> {
  if (inputs.length === 0) return [];
  const receivedAt = new Date().toISOString();
  const batchIds: string[] = [];

  const records = inputs.map((input) => {
    const batchId = generateId("BATCH");
    batchIds.push(batchId);
    return {
      BatchID: batchId,
      ReceivedAt: receivedAt,
      HarvestDate: input.harvestDate,
      FlowerType: input.flowerType,
      Variety: input.variety,
      Grade: input.grade,
      QuantityIn: input.quantityIn,
      QuantityRemaining: input.quantityIn,
      Location: input.location ?? "",
      ReceivedByEmail: input.receivedByEmail,
    };
  });

  await appendRows(SHEET_TABS.BATCHES, records);
  return batchIds;
}

/** Списывает (уменьшает остаток) количество у партии — используется и при отгрузке, и при списании порчи. Бросает ошибку, если остатка не хватает. */
/**
 * Свежая партия и готовая запись «снять N стеблей» — для атомарной записи
 * вместе со строкой журнала (`commitAtomic`). Отказ, если стеблей не хватает.
 */
export async function batchDeduction(
  batchId: string,
  quantity: number
): Promise<{ batch: Batch; op: WriteOp }> {
  const table = await readTable(SHEET_TABS.BATCHES, { fresh: true });
  for (let i = 0; i < table.rows.length; i++) {
    const record = rowToRecord(SHEET_TABS.BATCHES, table.rows[i]);
    if (record.BatchID !== batchId) continue;
    const batch = toBatch(record);
    if (batch.quantityRemaining < quantity) {
      throw new Error(`В партии ${batchId} осталось ${batch.quantityRemaining} шт., запрошено ${quantity}`);
    }
    return {
      batch,
      op: {
        kind: "update",
        tab: SHEET_TABS.BATCHES,
        rowNumber: table.rowNumbers[i],
        changes: { QuantityRemaining: batch.quantityRemaining - quantity },
      },
    };
  }
  throw new Error("Партия не найдена");
}

export async function deductBatchQuantity(batchId: string, quantity: number): Promise<void> {
  const ok = await updateWhere(
    SHEET_TABS.BATCHES,
    (record) => record.BatchID === batchId,
    (record) => {
      const remaining = sheetNumber(record.QuantityRemaining);
      if (remaining < quantity) {
        throw new Error(
          `Недостаточно остатка в партии ${batchId}: доступно ${remaining}, требуется ${quantity}`
        );
      }
      return { QuantityRemaining: remaining - quantity };
    }
  );
  if (!ok) throw new Error(`Партия ${batchId} не найдена`);
}

/**
 * Возвращает количество обратно в партию.
 *
 * Нужно ровно в одном месте — при очистке базы перед боевым стартом. Отгрузка
 * уменьшает остаток партии, и если стереть отгрузки, а партии оставить, стебли
 * так и останутся вычтенными: склад покажет меньше, чем лежит в холодильнике,
 * и никакой записи, объясняющей разницу, уже не будет.
 *
 * Из интерфейса это не вызывается: отменять отгрузку задним числом в системе
 * нельзя, склад правит остаток приёмкой и списанием.
 */
export async function returnBatchQuantity(batchId: string, quantity: number): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.BATCHES,
    (record) => record.BatchID === batchId,
    (record) => {
      const remaining = sheetNumber(record.QuantityRemaining);
      const total = sheetNumber(record.QuantityIn);
      // Больше, чем приняли, в партии оказаться не может: если данные уже
      // разъехались, упираемся в приход, а не раздуваем склад.
      return { QuantityRemaining: total > 0 ? Math.min(total, remaining + quantity) : remaining + quantity };
    }
  );
}

/** Партии с положительным остатком для конкретного сорта/типа, отсортированные по дате сбора (сначала самые старые — FIFO, чтобы в первую очередь отгружать то, что дольше лежит). */
export async function listAvailableBatchesFor(
  flowerType: FlowerType,
  variety: string,
  grade?: string
): Promise<Batch[]> {
  return availableBatchesFor(await listBatches(), flowerType, variety, grade);
}

/** То же, но по уже прочитанному складу — когда позиций несколько, а читать склад надо один раз. */
export function availableBatchesFor(
  batches: Batch[],
  flowerType: string,
  variety: string,
  grade?: string
): Batch[] {
  return batches
    .filter(
      (b) =>
        b.quantityRemaining > 0 &&
        b.flowerType === flowerType &&
        b.variety.trim().toLowerCase() === variety.trim().toLowerCase() &&
        (!grade || b.grade.trim().toLowerCase() === grade.trim().toLowerCase())
    )
    .sort((a, b) => (a.harvestDate < b.harvestDate ? -1 : 1));
}
