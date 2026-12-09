/*
 * Поднять или опустить прайс разом: все строки цветка (или одной длины) на сумму в тенге. Правила — `src/lib/priceBump.ts`.
 * Без --yes только показывает, что изменится. Пишет сегодняшним днём тем же `savePrices`, что и страница «Прайс-лист»:
 * история цен остаётся, прежняя цена видна в таблице строкой с прошлой датой.
 *
 * Запуск: npx tsx scripts/price-bump.ts <файл.json> [--yes]
 *   файл: { "kind": "" | "retail", "rules": [ { "flowerType": "rose", "delta": 10 }, { "flowerType": "eustoma", "grade": "Стандарт", "delta": 100 } ] }
 *   поставить цену вместо прибавки: { "flowerType": "eustoma", "grade": "50", "set": 250 }
 *   только одному сорту: { "flowerType": "chrysanthemum", "variety": "Altaj", "grade": "Высшая", "set": 530 }
 * После записи клиентского прайса правит ту же цену в текстах рассылок, которые собраны, но ещё не ушли (`repriceText`).
 *
 * Цена С ЗАВТРАШНЕГО ДНЯ (02.12.2026, владелец: «сделай прайс с завтрашнего дня…»): `--date ГГГГ-ММ-ДД` — строки пишутся
 * этим днём. Прайс на дату берёт последнюю строку не позже этой даты (`currentPrices`), поэтому сегодня действует прежняя
 * цена, а с названного дня — новая, сама, без запуска в полночь. Считается от прайса НА ЭТУ дату (уже записанное на неё
 * не теряется); тексты сегодняшних рассылок не трогаются — сегодня цена прежняя. Дата в прошлом — отказ.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "fs";
import { getCurrentPrices, savePrices } from "../src/lib/repo/prices";
import { PRICE_KIND_LABELS, cleanPriceKind } from "../src/lib/priceList";
import { planPriceBump, repriceText, type BumpRule } from "../src/lib/priceBump";
import { commitAtomic, type WriteOp } from "../src/lib/sheets";
import { broadcastUpdate, listBroadcastRows, listRecipients, recipientUpdate } from "../src/lib/repo/broadcasts";
import { BROADCAST_STATUSES } from "../src/lib/broadcast";
import { FLOWER_TYPE_LABELS, formatGrade } from "../src/lib/constants";
import { localDayKey } from "../src/lib/timezone";

async function main() {
  const file = process.argv[2];
  const yes = process.argv.includes("--yes");
  if (!file) throw new Error("Укажите файл с правилами");
  const dateAt = process.argv.indexOf("--date");
  const dateArg = dateAt > 0 ? process.argv[dateAt + 1] || "" : "";
  if (dateAt > 0 && !/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) throw new Error("Дата — в виде ГГГГ-ММ-ДД");
  const input = JSON.parse(readFileSync(file, "utf-8").replace(/^﻿/, "")) as { kind?: string; rules: BumpRule[] };
  const kind = cleanPriceKind(input.kind);
  const now = localDayKey();
  if (dateArg && dateArg < now) throw new Error(`Дата ${dateArg} уже прошла (сегодня ${now}): задним числом прайс не меняем`);
  // «today» дальше — день, которым пишутся цены: сегодня или названный будущий.
  const today = dateArg || now;
  const later = today > now;
  const prices = await getCurrentPrices(today, kind);
  const plan = planPriceBump(prices, input.rules ?? []);
  if (typeof plan === "string") throw new Error(plan);
  console.log(`${PRICE_KIND_LABELS[kind]} · на ${today} · строк к изменению: ${plan.lines.length}`);
  for (const rule of input.rules) {
    const own = plan.lines.filter((l) => l.flowerType === rule.flowerType && (!rule.grade || l.grade === rule.grade) && (!rule.variety || l.variety === rule.variety));
    console.log(`\n--- ${FLOWER_TYPE_LABELS[rule.flowerType] ?? rule.flowerType}${rule.variety ? ` · ${rule.variety}` : ""}${rule.grade ? ` · ${formatGrade(rule.grade)}` : " · все длины"}: ${rule.set ? `поставить ${rule.set} тг` : `${(rule.delta ?? 0) > 0 ? "+" : ""}${rule.delta} тг`}, строк ${own.length}`);
    for (const l of own) console.log(`  ${(l.variety || "Все сорта").padEnd(24)} ${formatGrade(l.grade).padEnd(14)} ${String(l.before).padStart(7)} -> ${String(l.after).padStart(7)}`);
  }
  if (plan.empty.length > 0) throw new Error(`По правилу не нашлось ни одной цены: ${plan.empty.map((r) => `${r.flowerType}${r.variety ? ` · ${r.variety}` : ""}${r.grade ? ` · ${r.grade}` : ""}`).join("; ")} — ничего не записано`);
  // Тексты рассылок, которые собраны, но ещё не ушли: в них стоит прежняя цена (план автопилота собирается в 9:00).
  const names = { flower: (f: string) => FLOWER_TYPE_LABELS[f] ?? f, grade: formatGrade };
  const active = new Set<string>([BROADCAST_STATUSES.DRAFT, BROADCAST_STATUSES.SENDING, BROADCAST_STATUSES.PAUSED]);
  const stale = async () => {
    // Цена с будущего дня: сегодняшние рассылки уходят по сегодняшней цене — их тексты не трогаем.
    if (kind || later) return { writes: [] as WriteOp[], people: 0, broadcasts: 0 };
    const rows = (await listBroadcastRows(true)).filter((r) => active.has(r.broadcast.status));
    const ids = new Set(rows.map((r) => r.broadcast.broadcastId));
    const writes: WriteOp[] = [];
    let people = 0;
    for (const r of (await listRecipients(true)).filter((x) => ids.has(x.broadcastId) && x.status === "queued" && x.text)) {
      const next = repriceText(r.text || "", plan.lines, names);
      if (next !== r.text) {
        writes.push(recipientUpdate(r.rowNumber, { Text: next }));
        people++;
      }
    }
    let broadcasts = 0;
    for (const r of rows) {
      const next = repriceText(r.broadcast.text, plan.lines, names);
      if (next !== r.broadcast.text) {
        writes.push(broadcastUpdate(r.rowNumber, { Text: next }));
        broadcasts++;
      }
    }
    return { writes, people, broadcasts };
  };
  const before = await stale();
  console.log(later ? `\nЦена действует с ${today}: сегодня (${now}) прайс прежний, тексты сегодняшних рассылок не трогаю.` : `\nРассылки, которые ещё не ушли: прежняя цена стоит у ${before.people} получателей и в ${before.broadcasts} общих текстах.`);
  if (!yes) {
    console.log("\nЭто показ. Чтобы записать — добавьте --yes.");
    return;
  }
  // Сегодняшние цены ДО записи: с ними сравниваем после (а не с «было» плана — оно считано на будущий день и при второй
  // правке той же даты уже не равно сегодняшнему: 09.12.2026 проверка ложно сообщила «сегодняшняя цена изменилась»).
  const todayBefore = later ? await getCurrentPrices(now, kind) : null;
  const result = await savePrices(plan.lines.map((l) => ({ flowerType: l.flowerType, variety: l.variety, grade: l.grade, price: l.after })), today, kind);
  console.log(`\nЗаписано: новых строк ${result.created}, переписано сегодняшних ${result.updated}.`);
  const after = await getCurrentPrices(today, kind);
  const wrong = plan.lines.filter((l) => (after.get(`${l.flowerType}|${l.variety}|${l.grade}`)?.price ?? 0) !== l.after);
  // Перечитываем очередь заново: пока писали прайс, часть сообщений могла уйти.
  const fix = await stale();
  for (let i = 0; i < fix.writes.length; i += 200) await commitAtomic(fix.writes.slice(i, i + 200));
  console.log(`В неотправленных рассылках цена исправлена: получателей ${fix.people}, общих текстов ${fix.broadcasts}.`);
  if (later) {
    const still = await getCurrentPrices(now, kind);
    const moved = plan.lines.filter((l) => (still.get(`${l.flowerType}|${l.variety}|${l.grade}`)?.price ?? 0) !== (todayBefore?.get(`${l.flowerType}|${l.variety}|${l.grade}`)?.price ?? 0));
    console.log(moved.length === 0 ? `Сегодня (${now}) цены прежние — новые начнут действовать ${today}.` : `ВНИМАНИЕ: сегодняшняя цена изменилась у ${moved.length} строк`);
  }
  console.log(wrong.length === 0 ? "Проверка чтением: все цены на месте." : `ВНИМАНИЕ: не совпало строк ${wrong.length}: ${wrong.slice(0, 5).map((l) => `${l.variety || "Все сорта"} ${l.grade}`).join(", ")}`);
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
