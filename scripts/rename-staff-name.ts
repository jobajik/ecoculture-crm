import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Сменить ИМЯ сотрудника там, где оно записано словами (02.12.2026, владелец со снимком «Переписок», где вкладка номера
 * всё ещё «Алексей»: «Смени Алексея на Нуркадыра. Везде»). Имя в `Users` владелец поменял сам, почту — `change-staff-email`,
 * а подпись номера WhatsApp (`WaLines.Label`), настройки со списками имён и пометка авто-лида «Сам написал в WhatsApp …»
 * хранят имя текстом и за карточкой сотрудника не следуют.
 *
 * Меняется только там, где имя — это имя НАШЕГО сотрудника: `WaLines.Label`, `Users.Name`, значения `Settings`, и в
 * заметках лидов — только во фразе «WhatsApp <имя в родительном>», в названиях рассылок и в текстах рассылок, которые
 * ЕЩЁ НЕ УШЛИ (черновик, идёт, пауза; получатели в очереди). Клиентов и лидов с таким же именем, переписку, журналы и
 * уже отправленные тексты скрипт не трогает (история и чужие имена) — он их считает и показывает, где они лежат.
 * Падежи задаются в файле. Без --yes — показ; с --yes сначала копия таблицы.
 *
 *   npx tsx scripts/rename-staff-name.ts <json> [--yes]
 *   json: { "forms": { "Алексей": "Нуркадыр", "Алексея": "Нуркадыра", "Алексею": "Нуркадыру" } }
 *
 * Прежнее имя не склоняется, а новое склоняется (10.12.2026, «Нургуль» → «Салима»: «номер Нургуль» должен стать «номер
 * Салимы», а не «номер Салима») — родительный падеж задаётся явно: "genitive": ["Нургуль", "Салимы"]. Он ставится там,
 * где имя стоит после слов «номер», «WhatsApp», «помощник», «клиенты», «от», «у», «для»; в остальных местах — по forms.
 *
 * Имя записали не в том роде (14.12.2026: сотрудника зовут Салим, а 10.12 его записали «Салима» — владелец писал
 * «поменяй имя на Салима», это родительный падеж): { "forms": { "Салима": "Салим", "Салимы": "Салима", "Салиме":
 * "Салиму", "Салиму": "Салима", "Салимой": "Салимом" }, "genitive": ["Салимы", "Салима"] } — формы меняются одним
 * проходом, новая форма повторно не переписывается. Род для ИИ — `manager-profile.ts` ({"email", "female": false}).
 */
import { readFileSync } from "node:fs";
import { commitAtomic, forgetReads, isPayrollTab, prefetchTables, readTable, SHEET_TABS, type WriteOp } from "../src/lib/sheets";
import { SHEET_HEADERS } from "../src/lib/constants";
import { createBackup } from "../src/lib/backup";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const yes = process.argv.includes("--yes");
  if (!file) throw new Error("Укажите файл JSON");
  const spec = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as { forms: Record<string, string>; genitive?: [string, string] };
  // Длинные формы первыми: «Алексея» раньше «Алексей».
  const forms = Object.entries(spec.forms).sort((a, b) => b[0].length - a[0].length);
  if (!forms.length) throw new Error("Нет форм имени");
  const stem = forms.map(([f]) => f).reduce((a, b) => { let i = 0; while (i < a.length && i < b.length && a[i].toLowerCase() === b[i].toLowerCase()) i++; return a.slice(0, i); }).toLowerCase();
  if (stem.length < 4) throw new Error("Формы имени слишком разные — общая часть короче четырёх букв");
  // Слово целиком: перед и после — не буква (в JS \\b кириллицу не знает).
  const AFTER = "(номер|номера|номеру|номере|WhatsApp|помощник|помощника|клиент|клиента|клиенты|клиентов|от|у|для)";
  const explicit = Array.isArray(spec.genitive) && spec.genitive.length === 2 && spec.genitive[0] && spec.genitive[1] ? spec.genitive : null;
  // Все формы — ОДНИМ проходом: замена по очереди портила имя, когда новая форма совпадает с прежней другой формой
  // (14.12.2026, «Салима» → «Салим»: «Салимы» → «Салима» тут же превращалось правилом «Салима» → «Салим» в «Салим»).
  const byForm = new Map(forms);
  const one = new RegExp(`(^|[^А-Яа-яЁёA-Za-z])(${forms.map(([f]) => f).join("|")})(?![А-Яа-яЁёA-Za-z])`, "g");
  const afterWord = new RegExp(`(^|[^А-Яа-яЁёA-Za-z])${AFTER} $`);
  const swap = (text: string) =>
    text.replace(one, (_m, pre: string, word: string, offset: number) => {
      const gen = explicit && word === explicit[0] && afterWord.test(text.slice(0, offset + pre.length));
      return pre + (gen ? explicit![1] : byForm.get(word) ?? word);
    });
  const genitive = explicit ?? forms.find(([f]) => /я$/.test(f));

  forgetReads();
  const tabs = Object.values(SHEET_TABS).filter((t) => !isPayrollTab(t));
  const ops: WriteOp[] = [];
  const will: string[] = [];
  const left = new Map<string, { n: number; sample: string }>();
  for (let i = 0; i < tabs.length; i += 12) {
    const part = tabs.slice(i, i + 12);
    await prefetchTables(part).catch(() => undefined);
    for (const tab of part) {
      let table;
      try { table = await readTable(tab); } catch { continue; }
      const headers = SHEET_HEADERS[tab] ?? [];
      const counts = new Map<string, number>();
      table.rows.forEach((row, r) => {
        const changes: Record<string, unknown> = {};
        row.forEach((cell, c) => {
          const name = headers[c];
          if (!name || !cell || !cell.toLowerCase().includes(stem)) return;
          const rec = (col: string) => row[headers.indexOf(col)] || "";
          const ours =
            (tab === SHEET_TABS.WA_LINES && name === "Label") ||
            (tab === SHEET_TABS.USERS && name === "Name") ||
            (tab === SHEET_TABS.SETTINGS && name === "Value") ||
            // Название рассылки («Авто · … · номер Алексея») — подпись в списке, клиенту не уходит.
            (tab === SHEET_TABS.BROADCASTS && name === "Title") ||
            // Текст, который ЕЩЁ НЕ УШЁЛ: черновик или идущая рассылка и получатели в очереди. Иначе клиент получит
            // «Это Алексей, Ecoculture» от человека, которого уже зовут иначе. Отправленное — история, не трогаем.
            (tab === SHEET_TABS.BROADCASTS && name === "Text" && ["draft", "sending", "paused"].includes(rec("Status").trim().toLowerCase())) ||
            (tab === SHEET_TABS.BROADCAST_RECIPIENTS && name === "Text" && ["queued", ""].includes(rec("Status").trim().toLowerCase()));
          let next = cell;
          if (ours) next = swap(cell);
          else if (tab === SHEET_TABS.LEADS && name === "Note" && genitive) next = cell.replace(new RegExp(`WhatsApp ${genitive[0]}(?![А-Яа-яЁё])`, "g"), `WhatsApp ${genitive[1]}`);
          if (next !== cell) changes[name] = next;
          else {
            const k = `${tab}.${name}`;
            const e = left.get(k) ?? { n: 0, sample: cell.replace(/\s+/g, " ").slice(0, 70) };
            e.n++;
            left.set(k, e);
          }
        });
        const keys = Object.keys(changes);
        if (!keys.length) return;
        keys.forEach((k) => counts.set(k, (counts.get(k) ?? 0) + 1));
        ops.push({ kind: "update", tab, rowNumber: table.rowNumbers[r], changes });
      });
      if (counts.size) will.push(`  ${tab}: ${Array.from(counts.entries()).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    }
    if (i + 12 < tabs.length) await sleep(1500);
  }
  console.log(`Меняю (вкладка: колонка — ячеек):\n${will.join("\n") || "  нечего"}`);
  console.log(`Не трогаю (чужие имена, переписка, журналы) — вкладка.колонка: сколько · пример:`);
  for (const [k, e] of Array.from(left.entries()).sort((a, b) => b[1].n - a[1].n)) console.log(`  ${k}: ${e.n} · «${e.sample}»`);
  if (!yes) return console.log("\nТолько показ. Записать — с --yes.");
  if (!ops.length) return;
  await sleep(15000);
  const backup = await createBackup();
  console.log(`Копия таблицы: ${backup.title}`);
  for (let i = 0; i < ops.length; i += 1500) await commitAtomic(ops.slice(i, i + 1500));
  console.log(`Записано: ${ops.length} строк.`);
}

main().catch((e) => {
  console.error("Не получилось:", e instanceof Error ? e.message : e);
  process.exit(1);
});
