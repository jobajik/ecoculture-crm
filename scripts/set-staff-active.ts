import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Включить или отключить сотрудника по имени — то же, что галочка в «Настройки → Сотрудники» (02.12.2026, владелец:
 * «Включить» про Нуркадыра). Меняется ОДНА ячейка `Active`; имя, роль, почта, номер и доступ к зарплате не трогаются.
 * По слову в имени должен найтись ровно один сотрудник, иначе отказ со списком. Почты не печатаются. Без --yes — показ.
 *
 *   npx tsx scripts/set-staff-active.ts <json> [--yes]
 *   json: { "name": ["Нуркадыр"], "active": true }
 */
import { readFileSync } from "node:fs";
import { readTable, SHEET_TABS, updateWhere } from "../src/lib/sheets";
import { SHEET_HEADERS, ROLE_LABELS } from "../src/lib/constants";

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Укажите файл JSON");
  const spec = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as { name: string[] | string; active: boolean };
  const words = (Array.isArray(spec.name) ? spec.name : [spec.name]).map((w) => w.trim().toLowerCase()).filter(Boolean);
  const h = SHEET_HEADERS[SHEET_TABS.USERS];
  const off = (v: string) => /^(false|нет|no|0|-)$/i.test((v || "").trim());
  const labels = ROLE_LABELS as Record<string, string>;
  const read = async () => (await readTable(SHEET_TABS.USERS, { fresh: true })).rows.filter((r) => words.some((w) => (r[h.indexOf("Name")] || "").toLowerCase().includes(w)));
  const show = (r: string[]) => `${r[h.indexOf("Name")] || "(без имени)"} — ${labels[r[h.indexOf("Role")]] ?? r[h.indexOf("Role")]}, ${off(r[h.indexOf("Active")]) ? "ОТКЛЮЧЁН" : "включён"}`;
  const found = await read();
  if (found.length !== 1) throw new Error(`По имени нашлось ${found.length}: ${found.map(show).join("; ") || "никого"}`);
  console.log(`Сейчас: ${show(found[0])}`);
  if (off(found[0][h.indexOf("Active")]) === !spec.active) return console.log("Уже так — менять нечего.");
  if (!process.argv.includes("--yes")) return console.log(`Только показ: станет «${spec.active ? "включён" : "ОТКЛЮЧЁН"}». Записать: --yes`);
  const email = (found[0][h.indexOf("Email")] || "").trim().toLowerCase();
  await updateWhere(SHEET_TABS.USERS, (r) => (r.Email || "").trim().toLowerCase() === email, () => ({ Active: spec.active ? "TRUE" : "FALSE" }));
  console.log(`Записано. Сейчас: ${show((await read())[0])}`);
}

main().catch((e) => {
  console.error("Не получилось:", e instanceof Error ? e.message : e);
  process.exit(1);
});
