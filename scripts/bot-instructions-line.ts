import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Дописать или убрать строки в указаниях бота (настройка BotInstructions), не трогая остального текста владельца.
 * Общий вариант `bot-instructions-update.ts` (там правки зашиты в код): здесь они в файле.
 * Без --yes — показ: печатает указания как есть и какими станут. Повторный запуск ничего не дублирует.
 *
 *   npx tsx scripts/bot-instructions-line.ts <файл.json> [--yes]
 *   файл: { "drop": ["^- Старая строка.*$"], "add": ["- Новая строка"], "after": "^- Минимальная партия.*$" }
 *     drop — регулярные выражения строк, которые убрать (флаг m); add — строки, которые дописать, если их ещё нет;
 *     after — после какой строки вставить (регулярное выражение, флаг m); не названа или не нашлась — в конец.
 */
import { readFileSync } from "fs";
import { settingsMap } from "../src/lib/repo/broadcasts";
import { saveSettings } from "../src/lib/repo/settings";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Укажите файл с правками");
  const input = JSON.parse(readFileSync(file, "utf-8").replace(/^﻿/, "")) as { drop?: string[]; add?: string[]; after?: string };
  const map = await settingsMap(true);
  const before = map.BotInstructions || "";
  console.log(`---NOW (${before.length} знаков)---\n${before}\n---END---`);
  let after = before;
  for (const src of input.drop ?? []) {
    const re = new RegExp(src, "m");
    if (!re.test(after)) console.log(`убирать нечего: ${src}`);
    after = after.replace(re, "").replace(/\n{3,}/g, "\n\n");
  }
  for (const line of input.add ?? []) {
    const text = line.trim();
    if (!text) continue;
    if (after.includes(text)) {
      console.log(`уже есть: ${text.slice(0, 60)}`);
      continue;
    }
    const anchor = input.after ? new RegExp(input.after, "m").exec(after) : null;
    if (anchor) {
      const at = anchor.index + anchor[0].length;
      after = `${after.slice(0, at)}\n${text}${after.slice(at)}`;
    } else {
      if (input.after) console.log(`строка-ориентир не нашлась, дописываю в конец: ${input.after}`);
      after = `${after.replace(/\s+$/, "")}\n${text}`;
    }
  }
  // Форма «Бот» хранит не больше 4000 знаков — длиннее обрежется при следующем сохранении.
  if (after.length > 4000) throw new Error(`длиннее 4000 знаков: ${after.length} — сократите строку или уберите лишнее`);
  if (after === before) return console.log("Менять нечего.");
  console.log(`---NEW (${after.length} знаков)---\n${after}\n---END---`);
  if (!process.argv.includes("--yes")) return console.log("Только показ. Чтобы записать — добавьте --yes.");
  await saveSettings({ BotInstructions: after });
  const check = (await settingsMap(true)).BotInstructions || "";
  console.log(check === after ? "Сохранено, проверка чтением: совпало." : "ВНИМАНИЕ: после записи текст не совпал");
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
