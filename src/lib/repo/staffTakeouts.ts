import { exclusive } from "../dataLock";
import { sheetNumber } from "../sheetCell";
import { commitAtomic, readTable, rowAs, SHEET_TABS, updateWhere } from "../sheets";
import { generateId } from "../id";
import { toIsoDate, toIsoDateTime } from "../sheetDate";
import type { FlowerType } from "../constants";
import type { StaffTakeout } from "../types";
import { batchDeduction } from "./batches";

/**
 * Выдачи цветка сотрудникам в счёт зарплаты.
 *
 * Устроено ровно как списание: остаток партии уменьшается, а в отдельной
 * вкладке остаётся строка. Разница — в том, что у строки есть фамилия и цена:
 * по ним бухгалтер считает удержание.
 */

function toTakeout(record: Record<string, string>): StaffTakeout {
  return {
    takeoutId: record.TakeoutID,
    createdAt: toIsoDateTime(record.CreatedAt) || record.CreatedAt || "",
    // Дату приводим к «ГГГГ-ММ-ДД» ЗДЕСЬ, а не там, где ей пользуются: таблица
    // возвращает то, что отображается, и та же ячейка может прийти как
    // «11.09.2026» или как «46276» (грабли 1.9-bis).
    date: toIsoDate(record.Date) || record.Date || "",
    staffName: record.StaffName || "",
    batchId: record.BatchID || "",
    flowerType: (record.FlowerType || "rose") as FlowerType,
    variety: record.Variety || "",
    grade: record.Grade || "",
    quantity: sheetNumber(record.Quantity),
    unitPrice: sheetNumber(record.UnitPrice),
    warehouseEmail: (record.WarehouseEmail || "").toLowerCase(),
    note: record.Note || "",
    kind: (record.Kind || "").trim().toLowerCase(),
  };
}

export async function listStaffTakeouts(): Promise<StaffTakeout[]> {
  // Пока вкладка не создана (`npm run setup-sheet`), чтение падает с ошибкой
  // Google. Страница от этого не должна разваливаться: пустой список честно
  // означает «выдач ещё нет».
  try {
    const table = await readTable(SHEET_TABS.STAFF_TAKEOUTS);
    return table.rows
      .map((row) => rowAs(SHEET_TABS.STAFF_TAKEOUTS, row, toTakeout))
      .filter((t) => t.takeoutId);
  } catch {
    return [];
  }
}

export interface NewStaffTakeoutInput {
  date: string;
  staffName: string;
  batchId: string;
  quantity: number;
  unitPrice: number;
  note?: string;
  /** Пусто — сотруднику в счёт зарплаты; «company» — на нужды компании. */
  kind?: string;
  warehouseEmail: string;
}

/**
 * Записывает выдачу и снимает стебли с партии — одной атомарной записью.
 *
 * Раньше это были два запроса (сначала остаток, потом строка), и при отказе
 * Google на втором стебли уходили со склада без строки выдачи. Теперь Google
 * применяет оба изменения целиком или никак (`commitAtomic`).
 */
async function createStaffTakeoutNow(input: NewStaffTakeoutInput): Promise<string> {
  const { batch, op } = await batchDeduction(input.batchId, input.quantity);
  const takeoutId = generateId("TK");
  await commitAtomic([
    op,
    {
      kind: "append",
      tab: SHEET_TABS.STAFF_TAKEOUTS,
      records: [
        {
          TakeoutID: takeoutId,
          CreatedAt: new Date().toISOString(),
          Date: input.date,
          StaffName: input.staffName,
          BatchID: input.batchId,
          // Снимок: партию сотрут при очистке склада, а строка обязана читаться
          // сама по себе и через полгода.
          FlowerType: batch.flowerType,
          Variety: batch.variety,
          Grade: batch.grade,
          Quantity: input.quantity,
          UnitPrice: input.unitPrice,
          WarehouseEmail: input.warehouseEmail,
          Note: input.note ?? "",
          Kind: input.kind ?? "",
        },
      ],
    },
  ]);
  return takeoutId;
}

/** Выдача по номеру — для проверки перед правкой цены (читается свежей). */
export async function getStaffTakeout(takeoutId: string): Promise<StaffTakeout | null> {
  const table = await readTable(SHEET_TABS.STAFF_TAKEOUTS, { fresh: true });
  for (const row of table.rows) {
    const t = rowAs(SHEET_TABS.STAFF_TAKEOUTS, row, toTakeout);
    if (t.takeoutId === takeoutId) return t;
  }
  return null;
}

/** Поставить цену уже записанной выдачи. Стебли и партия не трогаются. */
export async function setStaffTakeoutPrice(takeoutId: string, unitPrice: number): Promise<boolean> {
  return updateWhere(
    SHEET_TABS.STAFF_TAKEOUTS,
    (r) => r.TakeoutID === takeoutId,
    () => ({ UnitPrice: unitPrice })
  );
}

// Чтение, расчёт и запись — под общим замком (`dataLock.ts`): двое одновременно не затирают друг друга.
export async function createStaffTakeout(...args: Parameters<typeof createStaffTakeoutNow>): ReturnType<typeof createStaffTakeoutNow> {
  return exclusive(() => createStaffTakeoutNow(...args));
}
