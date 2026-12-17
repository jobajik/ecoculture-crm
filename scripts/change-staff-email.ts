import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Сменить почту сотрудника по ВСЕЙ базе (01.12.2026, владелец: «надо сменить почту Алексея (сейчас Нуркадыра)»).
 * Почта — это ключ: по ней вход через Google, клиенты и лиды менеджера, его заявки и планы, его номер WhatsApp в CRM,
 * посадка в город (`ManagerProfiles`). Поменять её только в «Сотрудниках» — значит завести нового человека без
 * клиентов, а прежнего оставить с клиентами и без входа. Поэтому меняется каждая ячейка, где стоит старая почта
 * (точное совпадение, без учёта регистра), а в «Настройках» — и внутри значений (там почта бывает ключом в JSON).
 * Код номера WhatsApp (`m-…`) не меняется: он записан в `WaLines` отдельно и на почту после заведения не смотрит.
 * Таблица зарплаты (второй файл) не трогается — там почта стоит только как «кто правил».
 *
 * Сотрудник ищется по слову в имени; нашлось не ровно одно — отказ со списком имён. Новая почта уже есть у другого
 * сотрудника — отказ. Почты не печатаются. Без --yes — показ; с --yes сначала копия таблицы.
 *
 *   npx tsx scripts/change-staff-email.ts <json> [--yes]
 *   json: { "name": ["Нуркадыр", "Алексей"], "newEmail": "…" }   (файл лежит в _private — почта в репозиторий не идёт)
 */
import { readFileSync } from "node:fs";
import { commitAtomic, forgetReads, isPayrollTab, prefetchTables, readTable, SHEET_TABS, type WriteOp } from "../src/lib/sheets";
import { SHEET_HEADERS, ROLE_LABELS } from "../src/lib/constants";
import { createBackup } from "../src/lib/backup";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const yes = process.argv.includes("--yes");
  if (!file) throw new Error("Укажите файл JSON");
  const spec = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")) as { name: string[] | string; newEmail: string };
  const words = (Array.isArray(spec.name) ? spec.name : [spec.name]).map((w) => w.trim().toLowerCase()).filter(Boolean);
  const next = (spec.newEmail || "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next)) throw new Error("Новая почта не похожа на почту");

  forgetReads();
  const usersTab = await readTable(SHEET_TABS.USERS, { fresh: true });
  const uh = SHEET_HEADERS[SHEET_TABS.USERS];
  const col = (n: string) => uh.indexOf(n);
  const found = usersTab.rows.filter((r) => words.some((w) => (r[col("Name")] || "").toLowerCase().includes(w)));
  const labels = ROLE_LABELS as Record<string, string>;
  const describe = (r: string[]) => `${r[col("Name")] || "(без имени)"} — ${labels[r[col("Role")]] ?? r[col("Role")]}, ${/^(false|нет|no|0|-)$/i.test((r[col("Active")] || "").trim()) ? "ОТКЛЮЧЁН" : "включён"}, WhatsApp в карточке: ${r[col("Phone")] ? "есть" : "нет"}`;
  if (found.length !== 1) throw new Error(`По имени нашлось ${found.length}: ${found.map(describe).join("; ") || "никого"}`);
  const prev = (found[0][col("Email")] || "").trim().toLowerCase();
  console.log(`Сотрудник: ${describe(found[0])}`);
  if (!prev) throw new Error("У сотрудника пустая почта");
  if (prev === next) return console.log("Почта уже такая — менять нечего.");
  const clash = usersTab.rows.find((r) => (r[col("Email")] || "").trim().toLowerCase() === next);
  if (clash) throw new Error(`Новая почта уже записана у другого сотрудника: ${describe(clash)}. Две строки в одну не сливаю — нужно решить, какая остаётся`);

  const tabs = Object.values(SHEET_TABS).filter((t) => !isPayrollTab(t));
  const ops: WriteOp[] = [];
  const report: string[] = [];
  let inside = 0;
  const esc = prev.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (let i = 0; i < tabs.length; i += 12) {
    const part = tabs.slice(i, i + 12);
    await prefetchTables(part).catch(() => undefined);
    for (const tab of part) {
      let table;
      try {
        table = await readTable(tab);
      } catch {
        // Вторая попытка свежим чтением: «вкладки нет» Google отвечает и на перегрузке (см. «Резервная копия» в CLAUDE.md).
        await sleep(6000);
        try {
          table = await readTable(tab, { fresh: true });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/unable to parse range/i.test(msg)) { report.push(`  ${tab}: вкладки нет — пропущена`); continue; }
          report.push(`  ${tab}: НЕ ПРОЧИТАНА (${msg.slice(0, 60)})`);
          continue;
        }
      }
      const headers = SHEET_HEADERS[tab] ?? [];
      const counts = new Map<string, number>();
      table.rows.forEach((row, r) => {
        const changes: Record<string, unknown> = {};
        row.forEach((cell, c) => {
          const name = headers[c];
          if (!name || !cell) return;
          const low = cell.trim().toLowerCase();
          // Только колонки-ссылки на сотрудника («…Email», «…By», «PrevOwner» квалификации): в свободном тексте (сообщение WhatsApp, заметка) почту не трогаем,
          // даже если ячейка состоит из неё одной, — это чужие слова, а не ключ.
          if (low === prev) { if (/(Email|By|Owner)$/.test(name) || tab === SHEET_TABS.SETTINGS) changes[name] = next; else inside++; }
          else if (low.includes(prev)) {
            if (tab === SHEET_TABS.SETTINGS) changes[name] = cell.replace(new RegExp(esc, "gi"), next);
            else inside++;
          }
        });
        const keys = Object.keys(changes);
        if (!keys.length) return;
        keys.forEach((k) => counts.set(k, (counts.get(k) ?? 0) + 1));
        ops.push({ kind: "update", tab, rowNumber: table.rowNumbers[r], changes });
      });
      if (counts.size) report.push(`  ${tab}: ${Array.from(counts.entries()).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    }
    if (i + 12 < tabs.length) await sleep(1500);
  }
  console.log(`Где стоит старая почта (вкладка: колонка — ячеек):\n${report.join("\n") || "  нигде"}`);
  console.log(`Всего строк к правке: ${ops.length}. Внутри текста (заметки, журналы — не трогаю): ${inside}`);
  if (report.some((l) => l.includes("НЕ ПРОЧИТАНА"))) throw new Error("Часть вкладок не прочиталась — половину базы не правлю, запустите ещё раз");
  if (!yes) return console.log("\nТолько показ. Записать — с --yes.");

  await sleep(20000);
  const backup = await createBackup();
  console.log(`Копия таблицы: ${backup.title}`);
  // Сначала «Сотрудники» и номер WhatsApp — чтобы человек вошёл и номер остался его, даже если остальное упрётся в лимит.
  const first = ops.filter((o) => o.kind === "update" && (o.tab === SHEET_TABS.USERS || o.tab === SHEET_TABS.WA_LINES || o.tab === SHEET_TABS.SETTINGS));
  const rest = ops.filter((o) => !first.includes(o));
  await commitAtomic(first);
  for (let i = 0; i < rest.length; i += 1500) { await commitAtomic(rest.slice(i, i + 1500)); process.stdout.write("."); }
  console.log(`\nЗаписано: ${ops.length} строк.`);
}

main().catch((e) => {
  console.error("Не получилось:", e instanceof Error ? e.message : e);
  process.exit(1);
});
