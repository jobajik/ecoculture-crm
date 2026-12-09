/*
 * Поставить или снять индивидуальную скидку от объёма (`src/lib/volumeDiscount.ts`, настройка `VolumeDiscount`): бот и
 * помощники говорят клиенту, что на такой объём скидка возможна, размер не называют и заказ сами не оформляют —
 * зовут человека.
 *
 *   npx tsx scripts/volume-discount.ts <json> [--yes]     json: [{"flowerType":"chrysanthemum","from":500,"upToPercent":10}]
 *   npx tsx scripts/volume-discount.ts --clear [--yes]   — снять
 *   npx tsx scripts/volume-discount.ts                   — что стоит сейчас
 *
 * Без --yes — показ. 09.12.2026, владелец: «На заказы от 500 шт индивидуальная скидка до 10%» (хризантема).
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { settingsMap } from "../src/lib/repo/broadcasts";
import { saveSettings } from "../src/lib/repo/settings";
import { parseVolumeDiscount, volumeDiscountPromptBlock, VOLUME_DISCOUNT_SETTING } from "../src/lib/volumeDiscount";

async function main() {
  const yes = process.argv.includes("--yes");
  const clear = process.argv.includes("--clear");
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const before = parseVolumeDiscount((await settingsMap(true))[VOLUME_DISCOUNT_SETTING]);
  console.log(`Сейчас: ${before.length ? JSON.stringify(before) : "скидки от объёма нет"}`);
  if (!clear && !file) return;
  const rules = clear ? [] : parseVolumeDiscount(readFileSync(file as string, "utf8").replace(/^﻿/, ""));
  if (!clear && rules.length === 0) throw new Error("В файле нет ни одного правила (нужны flowerType, from и upToPercent)");
  console.log(clear ? "Станет: скидки от объёма нет" : `Станет: ${JSON.stringify(rules)}\n\nЧто увидят бот и помощники:\n${volumeDiscountPromptBlock(rules)}`);
  if (!yes) return console.log("\nТолько показ. Записать: --yes");
  await saveSettings({ [VOLUME_DISCOUNT_SETTING]: rules.length ? JSON.stringify(rules) : "" });
  const after = parseVolumeDiscount((await settingsMap(true))[VOLUME_DISCOUNT_SETTING]);
  console.log(JSON.stringify(after) === JSON.stringify(rules) ? "\nЗаписано, проверка чтением: совпало." : "\nВНИМАНИЕ: после записи настройка не совпала");
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
