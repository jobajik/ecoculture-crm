/*
 * Хранилище CRM в базе на своём сервере (`src/lib/pgTables.ts`, 22.12.2026) — те же обещания, что у Google-таблицы, и
 * те, ради которых переезжаем. Нужна ПУСТАЯ база: CHECK_DATABASE_URL=postgresql:///crm_check npx tsx scripts/check-pg-tables.ts
 * Без адреса проверка пропускается (на компьютере владельца базы нет). Рабочую базу не примет: в ней есть вкладки.
 */
import { spawnSync } from "child_process";
const url = process.env.CHECK_DATABASE_URL || "";
if (!url) {
  console.log("Пропущено: не задан CHECK_DATABASE_URL (нужна пустая база).");
  process.exit(0);
}
process.env.DATA_STORE = "pg";
process.env.CRM_DATABASE_URL = url;
import { Client } from "pg";
import { appendRow, appendRows, clearDataRows, commitAtomic, deleteWhere, prefetchTables, readTable, rowToRecord, SHEET_TABS, updateRow, updateRows, updateWhere } from "../src/lib/sheets";
import { closePg, ensurePgSchema, pgCell, pgImportTab, pgRead, ROW_GONE } from "../src/lib/pgTables";
import { SHEET_HEADERS } from "../src/lib/constants";
import { sheetNumber } from "../src/lib/sheetCell";

let fails = 0;
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(got)} вместо ${JSON.stringify(want)}`}`);
};
const refuses = async (work: () => Promise<unknown>) => work().then(() => "прошло", (e: Error) => e.message);
const S = SHEET_TABS.SETTINGS;
const B = SHEET_TABS.BATCHES;
const all = async (tab: string) => { const t = await readTable(tab); return t.rows.map((r, i) => ({ n: t.rowNumbers[i], ...rowToRecord(tab, r) }) as Record<string, string | number>); };
const keys = async () => (await all(S)).map((r) => `${r.Key}=${r.Value}`);

async function main() {
  const other = new Client({ connectionString: url });
  await other.connect();
  // Скрипт, запущенный во время проверки другим процессом, — отдельная ветка ниже (--append).
  if (process.argv[2] === "--append") { await appendRow(S, { Key: "другой процесс", Value: "1" }); await other.end(); await closePg(); return; }
  const used = await other.query("select to_regclass('crm_tabs') as t");
  if (used.rows[0].t) {
    const n = await other.query("select count(*)::int as n from crm_tabs");
    if (n.rows[0].n > 0) throw new Error("База не пустая — для проверки нужна пустая");
  }
  await Promise.all([ensurePgSchema(), ensurePgSchema()]);

  console.log("— Чтение и запись —");
  check("пустая вкладка: заголовки есть, строк нет", [(await readTable(S)).rows.length, (await readTable(S)).headers], [0, SHEET_HEADERS[S]]);
  await appendRow(S, { Key: "a", Value: 1 });
  await appendRows(S, [{ Key: "b", Value: "+7 701 555 20 30" }, { Key: "c", Value: "=СУММ(A1)" }, { Key: "d", Value: "0012" }, { Key: "e", Value: 154.5 }, { Key: "f", Value: true }, { Key: "g", Value: null }]);
  check("телефон, «=», ведущие нули, дробное, логическое, пустое — как записали", await keys(), ["a=1", "b=+7 701 555 20 30", "c==СУММ(A1)", "d=0012", "e=154.5", "f=TRUE", "g="]);
  check("дробное читается тем же sheetNumber", sheetNumber("154.5"), 154.5);
  check("номера строк с двойки", (await readTable(S)).rowNumbers, [2, 3, 4, 5, 6, 7, 8]);
  check("нулевой знак и половина смайлика не роняют запись", [pgCell("a\u0000b"), pgCell("x\uD83D")], ["ab", "x\uFFFD"]);
  const long = "я".repeat(60_000);
  await updateWhere(S, (r) => r.Key === "g", () => ({ Value: long }));
  check("длиннее 50 000 знаков — тоже (у таблицы был предел)", (await all(S)).find((r) => r.Key === "g")!.Value === long, true);
  await updateWhere(S, (r) => r.Key === "g", () => ({ Value: "\"кавычки\", {скобки}, \\черта\\\nстрока" }));
  check("кавычки, скобки, черта, перенос строки", (await all(S)).find((r) => r.Key === "g")!.Value, "\"кавычки\", {скобки}, \\черта\\\nстрока");
  await updateRow(S, 2, { Key: "a", Value: "два" });
  await updateRows(S, [{ rowNumber: 3, record: { Key: "b", Value: "3" } }, { rowNumber: 4, record: { Key: "c", Value: "4" } }]);
  check("правка строк целиком", (await keys()).slice(0, 3), ["a=два", "b=3", "c=4"]);
  check("нет подходящей записи — false", await updateWhere(S, (r) => r.Key === "нет", () => ({ Value: "x" })), false);

  console.log("\n— Номера строк не сдвигаются —");
  const before = await readTable(S);
  check("удалено", await deleteWhere(S, (r) => r.Key === "b" || r.Key === "d"), 2);
  check("остальные остались на своих номерах", (await readTable(S)).rowNumbers, [2, 4, 6, 7, 8]);
  check("прежде прочитанное не изменилось под руками", before.rowNumbers, [2, 3, 4, 5, 6, 7, 8]);
  await appendRow(S, { Key: "h", Value: "8" });
  await deleteWhere(S, (r) => r.Key === "h");
  await appendRow(S, { Key: "i", Value: "9" });
  check("номер удалённой строки не выдаётся снова", (await readTable(S)).rowNumbers.slice(-1), [10]);
  check("правка удалённой строки — отказ словами", await refuses(() => commitAtomic([{ kind: "update", tab: S, rowNumber: 3, changes: { Value: "x" } }])), ROW_GONE);
  check("и целой строкой тоже", await refuses(() => updateRow(S, 3, { Key: "b", Value: "x" })), ROW_GONE);

  console.log("\n— Всё или ничего —");
  await appendRow(B, { BatchID: "B1", QuantityRemaining: 100 });
  const s0 = await keys();
  check("одна операция неверна — не записано ничего", await refuses(() => commitAtomic([{ kind: "update", tab: B, rowNumber: 2, changes: { QuantityRemaining: 10 } }, { kind: "append", tab: S, records: [{ Key: "z", Value: "z" }] }, { kind: "update", tab: B, rowNumber: 99, changes: { QuantityRemaining: 1 } }])), ROW_GONE);
  check("остаток и настройки прежние", [(await all(B))[0].QuantityRemaining, await keys()], ["100", s0]);
  check("неизвестная колонка — отказ", (await refuses(() => commitAtomic([{ kind: "update", tab: B, rowNumber: 2, changes: { Нет: 1 } }]))).includes("Колонки «Нет»"), true);
  await commitAtomic([{ kind: "delete", tab: S, rowNumbers: [4, 4, 1] }, { kind: "update", tab: S, rowNumber: 4, changes: { Value: "перед удалением" } }, { kind: "update", tab: B, rowNumber: 2, changes: { QuantityRemaining: 90 } }]);
  check("удаление последним, повтор номера и строка заголовков не мешают", [(await keys()).some((k) => k.startsWith("c=")), (await all(B))[0].QuantityRemaining], [false, "90"]);
  await commitAtomic([]);

  console.log("\n— Несколько процессов и одновременные записи —");
  await readTable(S);
  const child = spawnSync("npx", ["tsx", __filename, "--append"], { env: process.env, encoding: "utf8" });
  check("другой процесс записал", child.status, 0);
  check("и здесь это видно сразу, без ожидания", (await keys()).includes("другой процесс=1"), true);
  await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? appendRow(S, { Key: `p${i}`, Value: i }) : commitAtomic([{ kind: "append", tab: B, records: [{ BatchID: `P${i}` }] }, { kind: "append", tab: S, records: [{ Key: `p${i}`, Value: i }] }]))));
  const nums = (await readTable(S)).rowNumbers;
  check("40 записей разом: все на месте, номера не повторяются", [(await keys()).filter((k) => /^p\d/.test(k)).length, new Set(nums).size === nums.length, nums.every((n, i) => i === 0 || n > nums[i - 1])], [40, true, true]);
  const direct = await other.query("select row_number from crm_rows where tab = $1 order by row_number", [S]);
  check("память совпадает с базой", nums, direct.rows.map((r) => r.row_number));
  await Promise.all(Array.from({ length: 30 }, async (_, i) => { await updateWhere(B, (r) => r.BatchID === "B1", (r) => (i % 2 ? { Location: `L${i}` } : { Variety: `V${i}` })); return pgRead(B); }));
  const b1 = (await all(B)).find((r) => r.BatchID === "B1")!;
  check("две правки разных полей одной строки не затирают друг друга", [String(b1.Location).startsWith("L"), String(b1.Variety).startsWith("V"), b1.QuantityRemaining], [true, true, "90"]);

  console.log("\n— История —");
  const h = await other.query("select op, old_cells[array_position($1::text[], 'QuantityRemaining')] as q from crm_history where tab = $2 and row_number = 2 order by id limit 1", [SHEET_HEADERS[B], B]);
  check("прежнее значение правки сохранено", h.rows[0], { op: "update", q: "100" });
  const gone = await other.query("select old_cells[1] as k from crm_history where tab = $1 and op = 'delete' order by id limit 2", [S]);
  check("удалённая строка сохранена целиком", gone.rows.map((r) => r.k), ["b", "d"]);

  console.log("\n— Перенос из таблицы —");
  const src = { headers: SHEET_HEADERS[S], rows: [["k1", "  пробелы  "], ["k2"], ["k3", "3", "лишняя колонка"]], rowNumbers: [2, 5, 9] };
  const r = await pgImportTab(S, src);
  check("сошлось ячейка в ячейку", [r.rows, r.mismatches, r.firstMismatch], [3, 0, ""]);
  check("номера строк — из таблицы, короткие и длинные строки целы", [(await readTable(S)).rowNumbers, (await readTable(S)).rows], [[2, 5, 9], src.rows]);
  await commitAtomic([{ kind: "update", tab: S, rowNumber: 9, changes: { Value: "33" } }]);
  check("правка не теряет лишнюю колонку", (await readTable(S)).rows[2][2], "лишняя колонка");
  await appendRow(S, { Key: "k4", Value: "4" });
  check("новая строка — после последней", (await readTable(S)).rowNumbers.slice(-1), [10]);
  check("повторный перенос заменяет, а не дописывает", [(await pgImportTab(S, src)).mismatches, (await readTable(S)).rows.length], [0, 3]);
  check("очистка вкладки", [await clearDataRows(S), (await readTable(S)).rows.length], [3, 0]);
  await prefetchTables([S, B, SHEET_TABS.ORDERS]);

  await other.end();
  await closePg();
  console.log(fails ? `\nНе прошло: ${fails}` : "\nВсе проверки прошли");
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
