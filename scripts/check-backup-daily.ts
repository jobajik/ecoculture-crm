/** Ежедневная копия: порции записи, круг файлов, предупреждение в сводке. npx tsx scripts/check-backup-daily.ts */
import { backupChunks } from "../src/lib/backup";
import { backupWarning, fileToReuse, parseBackupState, withFile } from "../src/lib/backupDaily";

let fails = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`}`);
}
const rows = Array.from({ length: 12 }, (_, i) => [String(i), "x"]);
check("порции по строкам", backupChunks(rows, 5).map((c) => c.length), [5, 5, 2]);
check("ничего не потеряно и порядок прежний", backupChunks(rows, 5).flat(), rows);
check("тяжёлая строка — одна в порции", backupChunks([["a"], ["b".repeat(100)], ["c"]], 5000, 50).map((c) => c.length), [1, 1, 1]);
check("пустая вкладка", backupChunks([]), []);

const f = (id: string, at: string) => ({ id, at, rows: 1 });
check("круг не полон — новый файл", fileToReuse([f("a", "2026-12-25")], 2), undefined);
check("круг полон — самый старый", fileToReuse([f("b", "2026-12-26"), f("a", "2026-12-25")], 2), "a");
check("перезаписанный файл встаёт последним и не двоится", withFile([f("a", "2026-12-25"), f("b", "2026-12-26")], f("a", "2026-12-27")).map((x) => x.id), ["b", "a"]);
check("мусор в настройке — пусто", parseBackupState("{oops"), { main: [], payroll: [] });

const now = new Date("2026-12-26T04:00:00Z"); // 9:00 Алматы
const fresh = "2026-12-25T20:05:00Z"; // 1:05 той же ночи
const old = "2026-12-24T20:05:00Z";
check("копия этой ночью — молчим", backupWarning({ main: [f("a", fresh)], payroll: [f("p", fresh)] }, now), "");
check("нет ни одной — предупреждаем", backupWarning({ main: [], payroll: [] }, now).includes("не сделана"), true);
const half = backupWarning({ main: [f("a", fresh)], payroll: [f("p", old)] }, now);
check("нет только зарплаты — о ней и сказано", [half.includes("зарплата"), half.includes("данные CRM")], [true, false]);
console.log(fails ? `\nПровалено проверок: ${fails}` : "\nВсе проверки прошли");
process.exit(fails ? 1 : 0);
