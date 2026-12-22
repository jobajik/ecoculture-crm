/*
 * «Квалификация»: выключить (или вернуть) менеджерам список на квалификацию — флаг `qualify: false` в настройке
 * `ManagerProfiles` (`src/lib/managerProfile.ts`). 14.12.2026, владелец: «убери из квалификации: Саята, Нуркадыра,
 * Салима и Салтанат».
 *
 *   npx tsx scripts/qualify-off.ts <json> [--yes]
 *   npx tsx scripts/qualify-off.ts               — кому квалификация выключена сейчас
 *
 * json: {"names":["Саят","Нуркадыр","Салим","Салтанат"]}     ("on": true — вернуть этим людям квалификацию)
 * Менеджеры ищутся по слову в имени среди действующих («А|Б» — любое из написаний); почты не печатаются. Остальное в
 * профиле (город, фура, главный менеджер города, обзвон базы) не трогается. Без --yes — только показ.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { ROLES } from "../src/lib/constants";
import { profileOf } from "../src/lib/managerProfile";
import { managerProfiles, updateManagerProfiles } from "../src/lib/repo/regionStore";
import { listUsers } from "../src/lib/repo/users";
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
  const managers = (await listUsers()).filter((u) => u.active && u.role === ROLES.MANAGER);
  const show = async () => {
    const profiles = await managerProfiles(true);
    const off = managers.filter((u) => profileOf(profiles, u.email)?.qualify === false);
    console.log(`Квалификация выключена: ${off.map((u) => u.name).join(", ") || "никому"}`);
    console.log(`Список получают: ${managers.filter((u) => !off.includes(u)).map((u) => u.name).join(", ") || "никто"}`);
    return off;
  };
  await show();
  if (!file) return;

  const ask = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, "")) as { names?: string[]; on?: boolean };
  const who = (ask.names ?? []).map((w) => findOne(managers, w));
  if (!who.length) throw new Error("В файле нужно поле names — слова из имён менеджеров");
  console.log(`\n${ask.on ? "Вернуть квалификацию" : "Выключить квалификацию"}: ${who.map((u) => u.name).join(", ")}`);
  if (!yes) return console.log("Только показ. Записать: --yes");

  const emails = who.map((u) => low(u.email));
  await updateManagerProfiles((raw) => {
    const next = { ...raw };
    for (const email of emails) {
      const profile: Record<string, unknown> = { ...(raw[email] && typeof raw[email] === "object" ? raw[email] : {}) };
      if (ask.on) delete profile.qualify;
      else profile.qualify = false;
      next[email] = profile;
    }
    return next;
  });
  console.log("\nЗаписано. Проверка чтением:");
  const off = new Set((await show()).map((u) => low(u.email)));
  const ok = emails.every((e) => off.has(e) === !ask.on);
  if (!ok) {
    console.log("ВНИМАНИЕ: после записи профили не совпали");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
