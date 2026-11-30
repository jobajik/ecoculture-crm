import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Поправить название сорта в справочнике (вкладка Varieties), пока по нему ничего не заведено (30.11.2026: склад
 * попросил «Alissa Rosse/ Махровые», я сначала завёл без «/Махровые», а у склада махровые сорта эустомы записаны
 * именно так — «Alissa 1 Pure White/Махровые»). Если под старым названием уже есть партии, позиции заявок или цены,
 * скрипт отказывает: тогда это не правка справочника, а переименование по всей базе. Без --yes — показ.
 *
 *   npx tsx scripts/rename-variety.ts <json> [--yes]
 *   json: { "flowerType": "eustoma", "from": "Alissa Rosse", "to": "Alissa Rosse/Махровые" }
 */
import { readFileSync } from "node:fs";
import { readTable, rowToRecord, SHEET_TABS, updateWhere } from "../src/lib/sheets";

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!file) throw new Error("Укажите файл JSON");
  const spec = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as { flowerType: string; from: string; to: string };
  const to = spec.to.trim().replace(/\s+/g, " ");
  const same = (r: Record<string, string>) => (r.FlowerType || "").trim().toLowerCase() === spec.flowerType && (r.Variety || "").trim().toLowerCase() === spec.from.trim().toLowerCase();
  const rows = async (tab: string) => (await readTable(tab, { fresh: true })).rows.map((r) => rowToRecord(tab, r));
  const [vars, batches, items, prices] = await Promise.all([rows(SHEET_TABS.VARIETIES), rows(SHEET_TABS.BATCHES), rows(SHEET_TABS.ORDER_ITEMS), rows(SHEET_TABS.PRICE_HISTORY)]);
  const have = vars.filter(same).length;
  const used = { партий: batches.filter(same).length, "позиций заявок": items.filter(same).length, "строк прайса": prices.filter(same).length };
  console.log(`«${spec.from}» в справочнике: ${have}; под этим названием: ${Object.entries(used).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  if (!have) throw new Error("Такого сорта в справочнике нет");
  if (vars.some((r) => (r.FlowerType || "").trim().toLowerCase() === spec.flowerType && (r.Variety || "").trim().toLowerCase() === to.toLowerCase())) throw new Error(`«${to}» в справочнике уже есть`);
  if (Object.values(used).some((n) => n > 0)) throw new Error("Под старым названием уже есть записи — это переименование по всей базе, не этим скриптом");
  if (!process.argv.includes("--yes")) return console.log(`Только показ: «${spec.from}» → «${to}». Записать: --yes`);
  await updateWhere(SHEET_TABS.VARIETIES, same, () => ({ Variety: to }));
  console.log(`Записано: «${to}».`);
}

main().catch((e) => {
  console.error("Не получилось:", e instanceof Error ? e.message : e);
  process.exit(1);
});
