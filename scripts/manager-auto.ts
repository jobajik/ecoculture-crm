/*
 * «Бот по этому менеджеру сам не пишет» — выключить или вернуть (`src/lib/autoMute.ts`, флаг `auto: false` в настройке
 * `ManagerProfiles`). 17.12.2026, владелец: «отключи рассылки ботом по Нуркадыру вообще».
 *
 *   npx tsx scripts/manager-auto.ts                 — у кого автоматика выключена сейчас
 *   npx tsx scripts/manager-auto.ts <json> [--yes]    json: {"name":"Нуркадыр"}   ("on": true — вернуть)
 *
 * Выключение делает три вещи: ставит флаг в профиль (автопилот и напоминания постоянникам перестают писать его людям и с
 * его номера), переводит ИИ-помощника его номера в «только подсказки» и снимает с отправки всё, что уже стоит в очереди
 * автопилота его людям и с его номера. Возврат — только флаг: режим помощника включают отдельно в «Настройках».
 * Менеджер ищется по слову в имени; почты не печатаются. Без --yes — только показ.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { AUTO_MUTED_WHY, mutedLineCodes, mutedManagers, mutedPeople } from "../src/lib/autoMute";
import { BROADCAST_STATUSES } from "../src/lib/broadcast";
import { phoneKey } from "../src/lib/leads";
import { listBroadcasts, listRecipients, recipientUpdate } from "../src/lib/repo/broadcasts";
import { listClients } from "../src/lib/repo/clients";
import { listLeads } from "../src/lib/repo/leads";
import { managerProfiles, updateManagerProfiles } from "../src/lib/repo/regionStore";
import { listUsers } from "../src/lib/repo/users";
import { listWaLines, updateWaLine } from "../src/lib/repo/waLines";
import { commitAtomic, type WriteOp } from "../src/lib/sheets";

const norm = (s: string | null | undefined) => (s || "").toLowerCase().replace(/ё/g, "е").trim();

async function main() {
  const yes = process.argv.includes("--yes");
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const users = await listUsers();
  const nameOf = (email: string) => users.find((u) => norm(u.email) === norm(email))?.name || "нет в сотрудниках";
  const show = async () => {
    const off = Array.from(mutedManagers(await managerProfiles(true)));
    console.log(`Бот сам не пишет по менеджерам: ${off.map(nameOf).join(", ") || "таких нет"}`);
    return off;
  };
  await show();
  if (!file) return;

  const ask = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as { name?: string; on?: boolean };
  const word = norm(ask.name);
  const hit = users.filter((u) => word.length >= 3 && norm(u.name).includes(word));
  if (hit.length !== 1) throw new Error(`По имени нашлось ${hit.length}: ${hit.map((u) => u.name).join(", ") || "никого"}`);
  const me = norm(hit[0].email);
  const [lines, clients, leads, broadcasts, recipients] = await Promise.all([listWaLines({ fresh: true }), listClients(), listLeads(), listBroadcasts(true), listRecipients(true)]);
  const mine = new Set([me]);
  const myLines = lines.filter((l) => norm(l.managerEmail) === me);
  const codes = mutedLineCodes(mine, lines);
  const people = mutedPeople(mine, clients, leads);
  console.log(`\nМенеджер: ${hit[0].name} · номеров WhatsApp: ${myLines.length} (${myLines.map((l) => `режим помощника «${l.assistant}»`).join(", ") || "нет"}) · его клиентов и лидов с номером: ${people.size}`);

  // Что уже стоит в очереди: рассылки автопилота (автор — не человек), которые ещё могут уйти.
  const live = new Map(broadcasts.filter((b) => b.auto && !(b.createdByEmail || "").includes("@") && (b.status === BROADCAST_STATUSES.DRAFT || b.status === BROADCAST_STATUSES.SENDING || b.status === BROADCAST_STATUSES.PAUSED)).map((b) => [b.broadcastId, b]));
  const queued = recipients.filter((r) => r.status === "queued" && live.has(r.broadcastId) && (codes.has(live.get(r.broadcastId)!.line || "") || people.has(phoneKey(r.phone)) || norm(r.managerEmail) === me));
  const byTitle = new Map<string, number>();
  for (const r of queued) byTitle.set(live.get(r.broadcastId)!.title, (byTitle.get(live.get(r.broadcastId)!.title) ?? 0) + 1);
  console.log(`В очереди автопилота его людям и с его номера: ${queued.length}`);
  for (const [t, n] of Array.from(byTitle.entries())) console.log(`  ${String(n).padStart(3)} · ${t}`);

  if (ask.on) console.log("\nБудет: автоматика возвращена (флаг снят). Режим помощника на номере не меняю.");
  else console.log("\nБудет: флаг «бот сам не пишет», помощник номера — «только подсказки», очередь автопилота снята с отправки.");
  if (!yes) return console.log("Только показ. Записать: --yes");

  await updateManagerProfiles((raw) => {
    const profile: Record<string, unknown> = { ...(raw[me] && typeof raw[me] === "object" ? raw[me] : {}) };
    if (ask.on) delete profile.auto;
    else profile.auto = false;
    return { ...raw, [me]: profile };
  });
  if (!ask.on) {
    for (const l of myLines) if (l.assistant !== "off") await updateWaLine(l.code, { Assistant: "off", UpdatedAt: new Date().toISOString() });
    const writes: WriteOp[] = queued.map((r) => recipientUpdate(r.rowNumber, { Status: "skipped", Error: AUTO_MUTED_WHY }));
    for (let i = 0; i < writes.length; i += 200) await commitAtomic(writes.slice(i, i + 200));
    console.log(`Снято с отправки: ${writes.length}.`);
  }
  console.log("\nЗаписано. Проверка чтением:");
  const off = await show();
  const after = (await listWaLines({ fresh: true })).filter((l) => norm(l.managerEmail) === me);
  console.log(`Номер: ${after.map((l) => `режим помощника «${l.assistant}»`).join(", ") || "нет"}`);
  const ok = off.includes(me) === !ask.on && (ask.on || after.every((l) => l.assistant === "off"));
  if (!ok) {
    console.log("ВНИМАНИЕ: после записи не совпало");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
