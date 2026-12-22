import { sheetNumber } from "../sheetCell";
import { toIsoDateTime } from "../sheetDate";
import { generateId } from "../id";
import { readTable, rowAs, SHEET_TABS, type SheetTable, type WriteOp } from "../sheets";
import { isMissingTabError } from "../backup";
import type { PlanKind, PlanRow, PlanStatus } from "../truckPlan";

/**
 * Предзаказы на фуру — чтение и заготовки записи (правила — `src/lib/truckPlan.ts`). Вкладка новая: в базе на своём
 * сервере она появится с первой записью, в Google-таблице — после `npm run setup-sheet`. Поэтому в общие пакетные чтения
 * она не входит: одна неизвестная вкладка роняет весь пакет.
 */
const KINDS: PlanKind[] = ["need", "pre"];
const STATUSES: PlanStatus[] = ["open", "done", "cancelled"];

function toPlan(r: Record<string, string>): PlanRow {
  return {
    planId: r.PlanID || "",
    createdAt: toIsoDateTime(r.CreatedAt) || r.CreatedAt || "",
    kind: KINDS.find((k) => k === r.Kind) ?? "need",
    store: r.Store || "",
    truckDay: r.TruckDay || "",
    flowerType: r.FlowerType || "",
    variety: r.Variety || "",
    grade: r.Grade || "",
    wholesale: sheetNumber(r.Wholesale),
    retail: sheetNumber(r.Retail),
    note: r.Note || "",
    byEmail: (r.ByEmail || "").toLowerCase(),
    // Незнакомое состояние — не «в работе»: иначе испорченная строка попала бы в заказ.
    status: STATUSES.find((k) => k === r.Status) ?? "cancelled",
    answer: (r.Answer || "").trim() === "" ? null : sheetNumber(r.Answer),
    answerNote: r.AnswerNote || "",
    answeredAt: toIsoDateTime(r.AnsweredAt) || r.AnsweredAt || "",
    answeredBy: (r.AnsweredBy || "").toLowerCase(),
  };
}

export interface PlanTable {
  rows: (PlanRow & { rowNumber: number })[];
}

const rowsOf = (t: SheetTable): PlanTable => ({ rows: t.rows.map((row, i) => ({ ...rowAs(SHEET_TABS.TRUCK_PLANS, row, toPlan), rowNumber: t.rowNumbers[i] })) });

/** Для страниц: вкладки ещё нет — предзаказов нет. Другой сбой не прячем: пустая страница соврала бы, что их не было. */
export async function listTruckPlans(): Promise<PlanRow[]> {
  try {
    return rowsOf(await readTable(SHEET_TABS.TRUCK_PLANS)).rows;
  } catch (err) {
    if (isMissingTabError(err)) return [];
    throw err;
  }
}

/** Для записи: свежие строки с номерами (грабли 1.15). */
export async function freshTruckPlans(): Promise<PlanTable> {
  try {
    return rowsOf(await readTable(SHEET_TABS.TRUCK_PLANS, { fresh: true }));
  } catch (err) {
    if (isMissingTabError(err)) throw new Error("Вкладка предзаказов ещё не создана. Напишите администратору");
    throw err;
  }
}

export function planAppend(kind: PlanKind, byEmail: string, now: string, rows: Pick<PlanRow, "store" | "truckDay" | "flowerType" | "variety" | "grade" | "wholesale" | "retail" | "note">[]): WriteOp {
  return {
    kind: "append",
    tab: SHEET_TABS.TRUCK_PLANS,
    records: rows.map((r) => ({
      PlanID: generateId("PLAN"),
      CreatedAt: now,
      Kind: kind,
      Store: r.store,
      TruckDay: r.truckDay,
      FlowerType: r.flowerType,
      Variety: r.variety,
      Grade: r.grade,
      Wholesale: r.wholesale,
      Retail: r.retail,
      Note: r.note,
      ByEmail: byEmail,
      Status: "open",
      Answer: "",
      AnswerNote: "",
      AnsweredAt: "",
      AnsweredBy: "",
      DoneAt: "",
      OrderIDs: "",
    })),
  };
}

export const planUpdate = (rowNumber: number, changes: Record<string, unknown>): WriteOp => ({ kind: "update", tab: SHEET_TABS.TRUCK_PLANS, rowNumber, changes });
