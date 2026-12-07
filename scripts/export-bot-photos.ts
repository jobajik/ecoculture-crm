import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Выгрузить фото из «Клиенты → Рассылки → Фото и каталог» файлами на диск: фото лежат в таблице
 * (вкладка WaFiles, base64 кусками), а для презентации или печати нужен сам файл. Ничего не меняет.
 *
 * Вкладка WaFiles читается ОДИН раз (грабли 1.17: лимит чтений общий на всю компанию).
 * Рядом с файлами пишется index.json: какой файл — какой цветок, сорт, категория и подпись.
 *
 *   npx tsx scripts/export-bot-photos.ts <цветок | all> <папка>
 *
 * 07.12.2026: фото хризантемы для обложки отчёта владельцу.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listBotPhotos } from "../src/lib/repo/botPhotos";
import { readTable, rowToRecord, SHEET_TABS } from "../src/lib/sheets";

function safe(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function main() {
  const flower = process.argv[2];
  const outDir = process.argv[3];
  if (!flower || !outDir) throw new Error("Нужно: <цветок | all> <папка>");

  const photos = (await listBotPhotos(true)).filter((p) => flower === "all" || p.flowerType.startsWith(flower));
  console.log(`фото: ${photos.length}`);
  if (photos.length === 0) return;

  const table = await readTable(SHEET_TABS.WA_FILES, { fresh: true });
  const parts = new Map<string, { part: number; data: string; size: number }[]>();
  for (const row of table.rows) {
    const r = rowToRecord(SHEET_TABS.WA_FILES, row);
    if (!r.FileID) continue;
    const list = parts.get(r.FileID) ?? [];
    list.push({ part: Number(r.Part) || 0, data: r.Data || "", size: Number(r.Size) || 0 });
    parts.set(r.FileID, list);
  }

  mkdirSync(outDir, { recursive: true });
  const index: Record<string, unknown>[] = [];
  for (const p of photos) {
    const list = (parts.get(p.fileId) ?? []).sort((a, b) => a.part - b.part);
    const data = Buffer.from(list.map((x) => x.data).join(""), "base64");
    const whole = list.length > 0 && (!list[0].size || list[0].size === data.length);
    const kind = (p as { kind?: string }).kind || "";
    const name = `${p.photoId}${safe(p.variety) ? "-" + safe(p.variety) : ""}${kind ? "-" + kind : ""}.jpg`;
    if (whole) writeFileSync(join(outDir, name), data);
    index.push({
      file: whole ? name : "",
      photoId: p.photoId,
      flowerType: p.flowerType,
      variety: p.variety,
      grade: p.grade,
      kind,
      active: p.active,
      bytes: data.length,
      sourceName: p.fileName,
      caption: p.caption,
    });
    console.log(`${whole ? "ok " : "НЕТ"} ${name} · ${p.flowerType} · ${p.variety || "-"} · ${data.length} байт`);
  }
  writeFileSync(join(outDir, "index.json"), JSON.stringify(index, null, 1), "utf-8");
  console.log(`записано: ${index.filter((x) => x.file).length} из ${index.length}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
