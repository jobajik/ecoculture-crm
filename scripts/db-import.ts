import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Перенос данных CRM из Google-таблиц в базу на своём сервере (22.12.2026). Запускается НА СЕРВЕРЕ. Таблицу только читает.
 * Каждая вкладка заливается одной транзакцией, читается обратно и сверяется ячейка в ячейку; расхождение или
 * непрочитанная вкладка — ошибка в конце (переключать сайт нельзя). Прежнее содержимое вкладок в базе заменяется.
 *
 *   npx tsx scripts/db-import.ts                  — все вкладки, обе таблицы (CRM и зарплата с теплицей)
 *   npx tsx scripts/db-import.ts --file x.json    — из файла {вкладка: [[заголовки], [строка], …]} (выдуманные данные копии)
 *   … --replace                                   — разрешить замену, если в базе уже работают (после переезда НЕ нужно!)
 */
import { readFileSync } from "fs";
import { SHEET_HEADERS } from "../src/lib/constants";
import { isMissingTabError } from "../src/lib/backup";
import { isPayrollTab, prefetchTables, readTable, type SheetTable } from "../src/lib/sheets";
import { closePg, pgImportTab, pgReadMany } from "../src/lib/pgTables";

const LIVE_MARK = "PgLiveSince"; // настройка: с этого момента база — рабочая, заливать поверх нельзя

function fromValues(values: string[][]): SheetTable {
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  values.slice(1).forEach((r, i) => {
    if (r.every((c) => c === "" || c === null || c === undefined)) return;
    rows.push(r.map((c) => (c === null || c === undefined ? "" : String(c))));
    rowNumbers.push(i + 2);
  });
  return { headers: values[0] ?? [], rows, rowNumbers };
}

async function main() {
  const at = process.argv.indexOf("--file");
  const file = at > 0 ? (JSON.parse(readFileSync(process.argv[at + 1], "utf8")) as Record<string, string[][]>) : null;
  const settings = (await pgReadMany(["Settings"])).get("Settings")!;
  if (settings.rows.some((r) => r[0] === LIVE_MARK) && !process.argv.includes("--replace")) throw new Error("База уже рабочая: перенос стёр бы всё, что внесли после переезда. Не переношу.");
  process.env.DATA_STORE = ""; // дальше readTable обязан читать Google, а не базу
  const problems: string[] = [];
  let rows = 0;
  let cells = 0;
  const t0 = Date.now();
  // Вкладки читаются пачками: пакет — ОДНО обращение к Google, лимит общий с работающими людьми. Пачки — в пределах одной
  // таблицы; вкладки нет — пакет не читается целиком, и `readTable` ниже берёт каждую сам.
  const all = Object.keys(SHEET_HEADERS);
  const chunks: string[][] = [];
  for (const part of [all.filter((t) => !isPayrollTab(t)), all.filter(isPayrollTab)]) for (let i = 0; i < part.length; i += 6) chunks.push(part.slice(i, i + 6));
  const got = new Map<string, Promise<SheetTable>>();
  for (const [ci, chunk] of chunks.entries()) {
   if (!file) {
     if (ci) await new Promise((r) => setTimeout(r, 3500)); // память чтений живёт 3 с — следующая пачка читается заново
     await prefetchTables(chunk);
     for (const t of chunk) { const p = readTable(t); p.catch(() => {}); got.set(t, p); }
     await Promise.allSettled(chunk.map((t) => got.get(t)!));
   }
   for (const tab of chunk) {
    let table: SheetTable;
    try {
      table = file ? fromValues(file[tab] ?? []) : await got.get(tab)!;
    } catch (err) {
      if (isMissingTabError(err)) {
        console.log(`  ${tab}: такой вкладки в таблице нет — пропускаю`);
        continue;
      }
      problems.push(`${tab}: не прочиталась — ${err instanceof Error ? err.message : err}`);
      console.log(`! ${problems[problems.length - 1]}`);
      continue;
    }
    // Порядок колонок в таблице обязан совпадать с кодом: данные читаются по позиции (грабли 1.1).
    const known = SHEET_HEADERS[tab];
    const wrong = table.headers.findIndex((h, i) => i < known.length && h && h !== known[i]);
    if (wrong >= 0) problems.push(`${tab}: колонка ${wrong + 1} в таблице «${table.headers[wrong]}», а в программе «${known[wrong]}»`);
    const r = await pgImportTab(tab, table);
    rows += r.rows;
    cells += r.cells;
    if (r.mismatches) problems.push(`${tab}: расхождений ${r.mismatches}, первое — ${r.firstMismatch}`);
    console.log(`${r.mismatches ? "!" : " "} ${tab}: строк ${r.rows}, ячеек ${r.cells}${r.cleaned ? `, очищено знаков в ${r.cleaned} яч.` : ""}${r.mismatches ? `, РАСХОЖДЕНИЙ ${r.mismatches}` : " — сошлось"}`);
   }
  }
  console.log(`\nВсего строк ${rows}, ячеек ${cells}, ${Math.round((Date.now() - t0) / 1000)} с.`);
  await closePg();
  if (problems.length) {
    console.log(`\nПРОБЛЕМЫ (${problems.length}):\n${problems.join("\n")}\nПЕРЕКЛЮЧАТЬ НЕЛЬЗЯ`);
    process.exit(1);
  }
  console.log("ПЕРЕНОС СОШЁЛСЯ");
}
main().catch((e) => {
  console.error("Ошибка:", e instanceof Error ? e.message : e);
  process.exit(1);
});
