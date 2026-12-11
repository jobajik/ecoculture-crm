/*
 * «Обзвон базы» — открыть менеджеру всю базу одной очередью (`src/lib/baseCaller.ts`, флаг `callBase` в настройке
 * `ManagerProfiles`). 11.12.2026, владелец: «Добавил менеджера Наталью в CRM. Ей надо дать интерфейс для
 * обзвона/написания всех клиентов кроме постоянников Ильяса, Эмиля и Ильгара и Бауыржана».
 *
 *   npx tsx scripts/base-caller.ts <json> [--yes]
 *   npx tsx scripts/base-caller.ts            — кому обзвон базы открыт сейчас
 *
 * json: {"name":"Наталья","except":["Ильяс","Эмиль","Ильгар","Бауыржан|Бауржан"]}   ("off": true — закрыть)
 * Сотрудники ищутся по слову в имени среди действующих менеджеров («А|Б» — любое из написаний); почты не печатаются.
 * Без --yes — показ: кто найден и сколько людей окажется в очереди. Город, фура и остальное в профиле не трогаются.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { ROLES } from "../src/lib/constants";
import { OUTREACH_GROUPS, OUTREACH_LABELS, buildOutreachQueue } from "../src/lib/baseCaller";
import { loadCallerData } from "../src/lib/baseCallerRunner";
import { profileOf } from "../src/lib/managerProfile";
import { listLeadTouches } from "../src/lib/repo/leads";
import { managerProfiles, updateManagerProfiles } from "../src/lib/repo/regionStore";
import type { AppUser } from "../src/lib/types";

const low = (s: string) => (s || "").trim().toLowerCase();

function findOne(users: AppUser[], word: string): AppUser {
  const words = word.split("|").map(low).filter(Boolean);
  const hit = users.filter((u) => words.some((w) => low(u.name).includes(w)));
  if (hit.length === 1) return hit[0];
  if (hit.length === 0) throw new Error(`Среди действующих менеджеров нет «${word}». Есть: ${users.map((u) => u.name).join(", ")}`);
  throw new Error(`«${word}» подходит нескольким: ${hit.map((u) => u.name).join(", ")} — уточните имя`);
}

async function main() {
  const yes = process.argv.includes("--yes");
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const { base, regulars, working } = await loadCallerData({ fresh: true });
  const managers = base.users.filter((u) => u.active && u.role === ROLES.MANAGER);
  const profiles = await managerProfiles(true);
  const open = managers.filter((u) => profileOf(profiles, u.email)?.callBase != null);
  console.log(`Обзвон базы сейчас открыт: ${open.length ? open.map((u) => `${u.name} (кроме постоянников: ${(profileOf(profiles, u.email)?.callBase ?? []).map((e) => base.nameOf(e)).join(", ") || "никого"})`).join("; ") : "никому"}`);
  if (!file) return;

  const ask = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")) as { name?: string; except?: string[]; off?: boolean };
  if (!ask.name) throw new Error("В файле нужно поле name — слово из имени менеджера");
  const who = findOne(managers, ask.name);
  const keep = ask.off ? [] : (ask.except ?? []).map((w) => findOne(managers, w));
  if (keep.some((u) => low(u.email) === low(who.email))) throw new Error("Менеджер не может быть в списке исключений у самого себя");
  console.log(`\nМенеджер: ${who.name} (роль менеджера, включён)`);
  if (ask.off) console.log("Станет: обзвон базы закрыт");
  else {
    console.log(`Не трогаем постоянников: ${keep.map((u) => u.name).join(", ") || "исключений нет"}`);
    const touches = await listLeadTouches();
    const q = buildOutreachQueue({ entries: base.entries, leads: base.leads, touches, me: low(who.email), except: keep.map((u) => low(u.email)), regulars, today: base.today, nameOf: base.nameOf, lineName: base.lineName, working });
    console.log(`\nВсего людей в базе: ${base.entries.length}`);
    console.log(`В очереди: ${q.items.length}`);
    for (const g of OUTREACH_GROUPS) console.log(`  ${OUTREACH_LABELS[g].padEnd(20)} ${q.counts[g]}`);
    console.log(`Постоянники, которых не показываем: ${q.protectedCount}`);
    for (const [m, c] of Array.from(q.protectedByManager.entries()).sort((a, b) => b[1] - a[1])) console.log(`  ${base.nameOf(m).padEnd(20)} ${c}`);
    console.log(`Звонить нельзя или некуда (отказ, «СТОП», нет телефона): ${q.blocked}`);
    console.log(`Уже обзвонено сегодня: ${q.doneToday}, отложено на другие дни: ${q.later}`);
    const foreign = q.items.filter((i) => i.warn).length;
    console.log(`С предупреждением «сначала договоритесь с менеджером»: ${foreign}`);
    console.log("\nПервые десять в очереди (имя, город, группа):");
    for (const i of q.items.slice(0, 10)) console.log(`  ${i.name.slice(0, 32).padEnd(32)} ${(i.city || "—").slice(0, 16).padEnd(16)} ${OUTREACH_LABELS[i.group]}`);
  }
  if (!yes) return console.log("\nТолько показ. Записать: --yes");

  const email = low(who.email);
  const except = keep.map((u) => low(u.email));
  await updateManagerProfiles((raw) => {
    const prev = raw[email] && typeof raw[email] === "object" ? raw[email] : {};
    const next: Record<string, unknown> = { ...prev };
    if (ask.off) delete next.callBase;
    else next.callBase = { except };
    return { ...raw, [email]: next };
  });
  const after = profileOf(await managerProfiles(true), email);
  const ok = ask.off ? after?.callBase == null : JSON.stringify(after?.callBase ?? null) === JSON.stringify(except);
  console.log(ok ? `\nЗаписано, проверка чтением: совпало. ${ask.off ? "Обзвон базы закрыт." : `Обзвон базы открыт: ${who.name}, исключений ${except.length}.`}` : "\nВНИМАНИЕ: после записи профиль не совпал");
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
