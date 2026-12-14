/*
 * «Квалификация»: закрепить за сотрудником пул людей (`src/lib/qualify.ts`, настройка `QualifyPool:<почта>`).
 * 14.12.2026, владелец про Айдану: «дай ей пул из 2000 клиентов по 80 клиентов в день. Забери из базы у остальных…
 * у Айданы должно быть ровно 2000 клиентов».
 *
 *   npx tsx scripts/qualify-pool.ts <json> [--yes]
 *   npx tsx scripts/qualify-pool.ts              — какие пулы есть сейчас
 *
 * json: {"name":"Айдана","size":2000,"daily":80}     ("off": true — снять пул; "replace": true — собрать заново)
 * Сотрудник ищется по слову в имени среди действующих с ролью «Квалификация клиентов»; почты не печатаются.
 * В пул идут НИЧЬИ люди, которых выдаём на квалификацию и которых она ещё не касалась, — равномерный срез очереди.
 * Клиенты действующих менеджеров не берутся. Меньше людей, чем просили, — ничего не пишет. Без --yes — только показ.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { ROLES } from "../src/lib/constants";
import { BASE_PRIORITY_LABELS } from "../src/lib/basePriority";
import { QUALIFY_MAX, QUALIFY_POOL_PREFIX, parseQualifyPool, pickEvenly, pickerOf, poolCandidates, poolsFromSettings, qualifyPoolValue, qualifyQueue } from "../src/lib/qualify";
import { loadQualifyData } from "../src/lib/qualifyRunner";
import { settingsMap } from "../src/lib/repo/broadcasts";
import { saveSettings } from "../src/lib/repo/settings";

const low = (s: string) => (s || "").trim().toLowerCase();

async function main() {
  const yes = process.argv.includes("--yes");
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const data = await loadQualifyData({ fresh: true });
  const { base } = data;
  console.log(`Пулы сейчас: ${data.pools.length ? data.pools.map((p) => `${base.nameOf(p.email)} — ${p.keys.length} чел., ${p.daily} в день`).join("; ") : "нет"}`);
  if (!file) return;

  const ask = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")) as { name?: string; size?: number; daily?: number; off?: boolean; replace?: boolean };
  const staff = base.users.filter((u) => u.active && u.role === ROLES.QUALIFIER);
  const hit = staff.filter((u) => low(u.name).includes(low(ask.name || "")));
  if (!ask.name || hit.length !== 1) throw new Error(`Нужен один действующий сотрудник с ролью «Квалификация клиентов» по слову «${ask.name ?? ""}». Есть: ${staff.map((u) => u.name).join(", ") || "никого"}`);
  const who = hit[0];
  const me = low(who.email);
  const key = `${QUALIFY_POOL_PREFIX}${me}`;
  const mine = data.pools.find((p) => p.email === me);
  console.log(`\nСотрудник: ${who.name} (роль «Квалификация клиентов», включён)`);

  if (ask.off) {
    console.log(mine ? `Пул будет снят: ${mine.keys.length} чел. вернутся в общую очередь.` : "Пула у сотрудника нет.");
    if (!yes || !mine) return console.log(yes ? "" : "Только показ. Записать: --yes");
    await saveSettings({ [key]: "" });
    const after = parseQualifyPool(me, (await settingsMap(true))[key]);
    console.log(after ? "ВНИМАНИЕ: пул остался" : "Пул снят, проверка чтением: пусто.");
    if (after) process.exit(1);
    return;
  }

  const size = Math.round(Number(ask.size));
  const daily = Math.round(Number(ask.daily));
  if (!(size >= 1 && size <= 4000)) throw new Error("size — сколько человек в пуле, от 1 до 4000");
  if (!(daily >= 1 && daily <= QUALIFY_MAX)) throw new Error(`daily — сколько в день, от 1 до ${QUALIFY_MAX}`);
  if (mine && !ask.replace) {
    const q = qualifyQueue({ entries: base.entries, leads: base.leads, touches: [], clientTypeOf: () => "", me, today: base.today, regulars: data.regulars, rows: data.rows, pickers: data.pickers, pools: data.poolOwner, count: 0, nameOf: base.nameOf, lineName: base.lineName });
    console.log(`Пул уже есть: ${mine.keys.length} чел., ${mine.daily} в день; в очереди сейчас ${q.leftFree}, сделано сегодня ${q.doneToday}. Собрать заново — "replace": true.`);
    return;
  }

  // Кандидаты считаются так, будто её прежнего пула нет: при пересборке он заменяется целиком.
  const others = new Map(Array.from(data.poolOwner.entries()).filter(([, owner]) => owner !== me));
  const candidates = poolCandidates({ entries: base.entries, leads: base.leads, regulars: data.regulars, rows: data.rows, pools: others, me });
  const picked = pickEvenly(candidates, size);
  console.log(`Ничьих людей, которых можно закрепить: ${candidates.length}. Нужно: ${size}. Берём: ${picked.length} (равномерный срез очереди).`);
  const groups = new Map<string, [number, number]>();
  const pickedSet = new Set(picked.map((e) => e.key));
  for (const e of candidates) {
    const g = groups.get(e.priority) ?? [0, 0];
    g[0]++;
    if (pickedSet.has(e.key)) g[1]++;
    groups.set(e.priority, g);
  }
  console.log("По группам (всего ничьих → в пул):");
  for (const [g, [all, took]] of Array.from(groups.entries())) console.log(`  ${(BASE_PRIORITY_LABELS[g as keyof typeof BASE_PRIORITY_LABELS] ?? g).padEnd(22)} ${String(all).padStart(5)} → ${String(took).padStart(5)}`);
  const cities = new Map<string, number>();
  for (const e of picked) cities.set(e.city || "город не указан", (cities.get(e.city || "город не указан") ?? 0) + 1);
  console.log(`Города пула: ${Array.from(cities.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, k]) => `${c} ${k}`).join(", ")}`);
  console.log("Из чьей доли ничьих уходит (было → станет):");
  const share = new Map<string, [number, number]>();
  for (const e of candidates) {
    const m = pickerOf(e, data.pickers);
    if (!m) continue;
    const s = share.get(m) ?? [0, 0];
    s[0]++;
    if (!pickedSet.has(e.key)) s[1]++;
    share.set(m, s);
  }
  for (const [m, [was, will]] of Array.from(share.entries()).sort((a, b) => b[1][0] - a[1][0])) console.log(`  ${base.nameOf(m).padEnd(22)} ${String(was).padStart(5)} → ${String(will).padStart(5)}`);
  if (picked.length !== size) {
    console.log(`\nНе хватает людей: есть ${picked.length}, нужно ровно ${size}. Ничего не записано.`);
    process.exit(1);
  }
  if (!yes) return console.log("\nТолько показ. Записать: --yes");

  const keys = picked.map((e) => e.key);
  await saveSettings({ [key]: qualifyPoolValue(daily, keys) });
  const map = await settingsMap(true);
  const after = parseQualifyPool(me, map[key]);
  const same = !!after && after.daily === daily && after.keys.length === size && after.keys.every((k) => pickedSet.has(k));
  // Очередь сотрудника с новым пулом — на тех же прочитанных данных: в ней должно быть ровно столько человек.
  const q = qualifyQueue({ entries: base.entries, leads: base.leads, touches: [], clientTypeOf: () => "", me, today: base.today, regulars: data.regulars, rows: data.rows, pickers: data.pickers, pools: poolsFromSettings(map).ownerOf, count: 0, nameOf: base.nameOf, lineName: base.lineName });
  console.log(`\nЗаписано. Проверка чтением: в пуле ${after?.keys.length ?? 0} чел., ${after?.daily ?? 0} в день — ${same ? "совпало" : "НЕ СОВПАЛО"}. В очереди сотрудника: ${q.leftFree + q.leftOwn}.`);
  if (!same || q.leftFree + q.leftOwn !== size) process.exit(1);
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
