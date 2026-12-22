import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Склад тремя счетами (22.12.2026): все партии (так считала утренняя сводка), наш склад — основной и офис (так на главной
 * и теперь в сводке), города отдельно. Одно чтение двух вкладок, ничего не пишет.
 *
 *   npx tsx scripts/diag-stock-totals.ts
 */
import { prefetchTables, SHEET_TABS } from "../src/lib/sheets";
import { listBatches } from "../src/lib/repo/batches";
import { getSettings } from "../src/lib/repo/settings";
import { computeBatchStorageInfo } from "../src/lib/shelfLife";
import { oursOnly, regionStockLines, inStore } from "../src/lib/officeStore";
import type { Batch } from "../src/lib/types";

const nf = (n: number) => Math.round(n).toLocaleString("ru-RU");

async function main() {
  await prefetchTables([SHEET_TABS.BATCHES, SHEET_TABS.SETTINGS]);
  const [batches, settings] = await Promise.all([listBatches(), getSettings()]);
  const now = new Date();
  const show = (label: string, list: Batch[]) => {
    const live = list.filter((b) => b.quantityRemaining > 0);
    const by = new Map<string, [number, number]>();
    for (const b of live) {
      const r = by.get(b.flowerType) ?? [0, 0];
      r[0] += b.quantityRemaining;
      if (computeBatchStorageInfo(b, settings, now).status === "critical") r[1] += b.quantityRemaining;
      by.set(b.flowerType, r);
    }
    console.log(`\n${label}: ${nf(live.reduce((s, b) => s + b.quantityRemaining, 0))} шт.`);
    for (const [f, [q, e]] of by) console.log(`   ${f}: ${nf(q)}, дольше срока ${nf(e)}`);
  };
  show("ВСЕ ПАРТИИ (старая сводка)", batches);
  show("НАШ СКЛАД — основной и офис", oursOnly(batches));
  show("ТЕПЛИЦА — только основной (так в сводке)", inStore(batches, ""));
  show("ОФИС", inStore(batches, "office"));
  for (const r of regionStockLines(batches)) show(r.label, inStore(batches, r.code));
}

main().catch((e) => {
  console.error("Ошибка:", e instanceof Error ? e.message : e);
  process.exit(1);
});
