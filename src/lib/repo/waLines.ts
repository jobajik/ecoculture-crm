import { pgMode, commitAtomic, readTable, rowAs, rowToRecord, SHEET_TABS, type WriteOp } from "../sheets";
import { generateId } from "../id";
import { toIsoDateTime } from "../sheetDate";
import { greenConfig, greenLeadsConfig, type GreenConfig } from "../greenApi";
import { openSecret } from "../secretBox";
import { isManagerLine, LEADS_ASSISTANT_SETTING, LEADS_LINE, leadsAssistantLine, parseAssistantMode, type WaLine } from "../waLines";
import { leadsLineOwner } from "../waAutoLead";
import { settingsMap } from "./broadcasts";
import { listUsers } from "./users";

/**
 * Номера WhatsApp менеджеров (вкладка WaLines) и журнал ИИ-помощника (AssistantLog).
 * Номера читаются не чаще раза в минуту (вебхук спрашивает их на КАЖДОЕ сообщение,
 * а лимит Google общий — грабли 1.17); запись сбрасывает память. Пока вкладок нет
 * (`npm run setup-sheet`), чтения отдают пустое.
 */

const CACHE_MS = 60000;
type Cache = { at: number; lines: WaLine[] };
const g = globalThis as unknown as { __waLines?: Cache };

function toLine(r: Record<string, string>): WaLine {
  const active = (r.Active || "").trim().toUpperCase();
  return {
    code: (r.Code || "").trim(),
    managerEmail: (r.ManagerEmail || "").trim().toLowerCase(),
    label: (r.Label || "").trim(),
    url: (r.Url || "").trim().replace(/\/+$/, ""),
    instance: String(r.Instance || "").trim(),
    tokenEnc: (r.TokenEnc || "").trim(),
    active: !["FALSE", "НЕТ", "NO", "0", "-"].includes(active),
    assistant: parseAssistantMode(r.Assistant),
    createdAt: toIsoDateTime(r.CreatedAt),
    updatedAt: toIsoDateTime(r.UpdatedAt),
    phone: String(r.Phone || "").replace(/\D/g, ""),
    state: (r.State || "").trim(),
    stateAt: toIsoDateTime(r.StateAt),
  };
}

async function readLines(fresh: boolean): Promise<{ line: WaLine; rowNumber: number }[]> {
  try {
    const table = await readTable(SHEET_TABS.WA_LINES, fresh ? { fresh: true } : undefined);
    return table.rows
      .map((row, i) => ({ line: rowAs(SHEET_TABS.WA_LINES, row, toLine), rowNumber: table.rowNumbers[i] }))
      .filter((x) => isManagerLine(x.line.code));
  } catch {
    return [];
  }
}

export async function listWaLines(options: { fresh?: boolean } = {}): Promise<WaLine[]> {
  if (!pgMode() && !options.fresh && g.__waLines && Date.now() - g.__waLines.at < CACHE_MS) return g.__waLines.lines;
  const lines = (await readLines(!!options.fresh)).map((x) => x.line);
  g.__waLines = { at: Date.now(), lines };
  return lines;
}

export function forgetWaLines(): void {
  g.__waLines = undefined;
}

function lineRecord(l: WaLine): Record<string, unknown> {
  return {
    Code: l.code,
    ManagerEmail: l.managerEmail,
    Label: l.label,
    Url: l.url,
    Instance: l.instance,
    TokenEnc: l.tokenEnc,
    Active: l.active ? "TRUE" : "FALSE",
    Assistant: l.assistant,
    CreatedAt: l.createdAt,
    UpdatedAt: l.updatedAt,
    Phone: l.phone,
    State: l.state,
    StateAt: l.stateAt,
  };
}

/** Записать номер целиком (новый — строкой в конец, существующий — правкой его строки). */
export async function saveWaLine(line: WaLine): Promise<void> {
  const rows = await readLines(true);
  const found = rows.find((x) => x.line.code === line.code);
  await commitAtomic([
    found
      ? { kind: "update", tab: SHEET_TABS.WA_LINES, rowNumber: found.rowNumber, changes: lineRecord(line) }
      : { kind: "append", tab: SHEET_TABS.WA_LINES, records: [lineRecord(line)] },
  ]);
  forgetWaLines();
}

/** Поменять несколько полей номера (режим помощника, состояние, номер телефона). */
export async function updateWaLine(code: string, changes: Partial<Record<"Assistant" | "Active" | "State" | "StateAt" | "Phone" | "UpdatedAt" | "Label", string>>): Promise<boolean> {
  const rows = await readLines(true);
  const found = rows.find((x) => x.line.code === code);
  if (!found) return false;
  await commitAtomic([{ kind: "update", tab: SHEET_TABS.WA_LINES, rowNumber: found.rowNumber, changes }]);
  forgetWaLines();
  return true;
}

/** Ключи Green API номера менеджера — расшифрованные. Нет, выключен или не расшифровался — null. */
export function managerLineConfig(line: WaLine | undefined | null): GreenConfig | null {
  if (!line || !line.active || !line.instance) return null;
  const token = openSecret(line.tokenEnc);
  if (!token) return null;
  return { url: line.url || "https://api.green-api.com", instance: line.instance, token };
}

/**
 * Номер Земфиры как линия помощника (20.10.2026): ключи — из `GREENAPI_LEADS_*`, режим — настройка `LeadsAssistant`,
 * «менеджер» линии — активная роль «Лиды с рекламы». Не подключён — null.
 */
export async function leadsLine(): Promise<WaLine | null> {
  if (!greenLeadsConfig()) return null;
  const [map, users] = await Promise.all([settingsMap(), listUsers().catch(() => [])]);
  return leadsAssistantLine({ connected: true, mode: map[LEADS_ASSISTANT_SETTING], ownerEmail: leadsLineOwner(users) });
}

/** Все номера, по которым ходит помощник: номера менеджеров из `WaLines` и номер Земфиры. */
export async function listAssistantLines(): Promise<WaLine[]> {
  const [lines, leads] = await Promise.all([listWaLines(), leadsLine()]);
  return leads ? [...lines, leads] : lines;
}

/** Ключи Green API линии помощника: номер Земфиры — из переменных, номер менеджера — из его строки. */
export function assistantLineConfig(line: WaLine | undefined | null): GreenConfig | null {
  if (!line) return null;
  if (line.code === LEADS_LINE) return greenLeadsConfig();
  return managerLineConfig(line);
}

/** Ключи любой линии: "" — основной номер, "leads" — Земфира, "m-…" — менеджер. */
export async function lineConfig(line: string): Promise<GreenConfig | null> {
  if (!line) return greenConfig();
  if (line === "leads") return greenLeadsConfig();
  if (!isManagerLine(line)) return null;
  return managerLineConfig((await listWaLines()).find((l) => l.code === line));
}

// --- Журнал помощника -----------------------------------------------------------------

export interface AssistantLogRow {
  logId: string;
  at: string;
  line: string;
  phone: string;
  /** auto — ответил помощник сам; nudge — дожим помощника; crm — отправил человек из CRM; note — нужен менеджер. */
  kind: "auto" | "nudge" | "crm" | "note";
  messageId: string;
  text: string;
  note: string;
  byEmail: string;
  doneAt: string;
  rowNumber: number;
}

function toLogRow(r: Record<string, string>): Omit<AssistantLogRow, "rowNumber"> {
  const kind = (r.Kind || "").trim();
  return {
    logId: r.LogID || "",
    at: toIsoDateTime(r.At),
    line: (r.Line || "").trim(),
    phone: String(r.Phone || "").replace(/\D/g, ""),
    kind: (kind === "crm" || kind === "note" || kind === "nudge" ? kind : "auto") as AssistantLogRow["kind"],
    messageId: (r.MessageID || "").trim(),
    text: r.Text || "",
    note: r.Note || "",
    byEmail: (r.ByEmail || "").trim().toLowerCase(),
    doneAt: toIsoDateTime(r.DoneAt),
  };
}

export async function listAssistantLog(options: { fresh?: boolean } = {}): Promise<AssistantLogRow[]> {
  try {
    const table = await readTable(SHEET_TABS.ASSISTANT_LOG, options.fresh ? { fresh: true } : undefined);
    return table.rows
      .map((row, i) => ({ ...rowAs(SHEET_TABS.ASSISTANT_LOG, row, toLogRow), rowNumber: table.rowNumbers[i] }))
      .filter((x) => x.logId);
  } catch {
    return [];
  }
}

export async function appendAssistantLog(rows: Omit<AssistantLogRow, "logId" | "rowNumber" | "doneAt">[]): Promise<void> {
  if (rows.length === 0) return;
  await commitAtomic([assistantLogAppendOp(rows)]);
}

/** Та же запись как часть общего атомарного запроса (накладная: сообщение, журнал и итог — одной записью). */
export function assistantLogAppendOp(rows: Omit<AssistantLogRow, "logId" | "rowNumber" | "doneAt">[]): WriteOp {
  return {
    kind: "append",
    tab: SHEET_TABS.ASSISTANT_LOG,
    records: rows.map((r) => ({
      LogID: generateId("AST"),
      At: r.at,
      Line: r.line,
      Phone: r.phone,
      Kind: r.kind,
      MessageID: r.messageId,
      Text: r.text.slice(0, 4000),
      Note: r.note.slice(0, 500),
      ByEmail: r.byEmail,
      DoneAt: "",
    })),
  };
}

/** Записки «нужен менеджер» по номеру — закрыть (менеджер ответил или нажал «Сделано»). */
export async function closeAssistantNotes(rowNumbers: number[], nowIso: string): Promise<void> {
  if (rowNumbers.length === 0) return;
  await commitAtomic(rowNumbers.map((rowNumber) => ({ kind: "update" as const, tab: SHEET_TABS.ASSISTANT_LOG, rowNumber, changes: { DoneAt: nowIso } })));
}
