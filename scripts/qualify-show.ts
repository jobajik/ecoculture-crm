/*
 * «Квалификация» на живой базе: кому сколько людей достанется и что уже сделано (`src/lib/qualify.ts`). Только чтение.
 *
 *   npx tsx scripts/qualify-show.ts            — по менеджерам: свои и ничьи в очереди, первые пять человек на сегодня
 *
 * Почты не печатаются — только имена.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { qualifyQueue, qualifySkip, qualifyStates, qualifySummary } from "../src/lib/qualify";
import { loadQualifyData } from "../src/lib/qualifyRunner";

async function main() {
  const data = await loadQualifyData({ fresh: true });
  const { base } = data;
  const leadById = new Map(base.leads.map((l) => [l.leadId, l]));
  const states = qualifyStates(data.rows);
  const why = new Map<string, number>();
  let waiting = 0;
  for (const e of base.entries) {
    if (states.get(e.key)?.final) {
      why.set("уже квалифицирован", (why.get("уже квалифицирован") ?? 0) + 1);
      continue;
    }
    const skip = qualifySkip(e, data.regulars, leadById);
    if (!skip) waiting++;
    else {
      const k = skip.startsWith("отказ") ? "отказ" : skip;
      why.set(k, (why.get(k) ?? 0) + 1);
    }
  }
  console.log(`Людей в базе: ${base.entries.length}. В день каждому: ${data.daily}. Строк квалификации: ${data.rows.length}.`);
  console.log(`К квалификации: ${waiting}`);
  console.log("Не выдаём:");
  for (const [k, c] of Array.from(why.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${k.padEnd(44)} ${c}`);
  const summary = new Map(qualifySummary(data.rows, data.pickers.map((p) => p.email), base.today, 7).map((r) => [r.email, r]));
  let given = 0;
  console.log("\nМенеджер              город        свои  ничьи  дней   сегодня  за 7 дн.");
  for (const p of data.pickers) {
    const q = qualifyQueue({ entries: base.entries, leads: base.leads, touches: [], clientTypeOf: () => "", me: p.email, today: base.today, regulars: data.regulars, rows: data.rows, pickers: data.pickers, pools: data.poolOwner, count: 0, nameOf: base.nameOf, lineName: base.lineName });
    given += q.leftOwn + q.leftFree;
    const s = summary.get(p.email);
    console.log(`${base.nameOf(p.email).padEnd(21)} ${(p.scope || "—").padEnd(12)} ${String(q.leftOwn).padStart(4)} ${String(q.leftFree).padStart(6)} ${String(Math.ceil((q.leftOwn + q.leftFree) / data.daily)).padStart(5)} ${String(s?.today ?? 0).padStart(9)} ${String(s?.week ?? 0).padStart(9)}`);
  }
  // Закреплённые пулы: у хозяина пула свой список и своё число в день; этих людей менеджерам не выдаём.
  for (const pool of data.pools) {
    const q = qualifyQueue({ entries: base.entries, leads: base.leads, touches: [], clientTypeOf: () => "", me: pool.email, today: base.today, regulars: data.regulars, rows: data.rows, pickers: data.pickers, pools: data.poolOwner, count: 0, nameOf: base.nameOf, lineName: base.lineName });
    given += q.leftOwn + q.leftFree;
    const s = qualifySummary(data.rows, [pool.email], base.today, 7).find((r) => r.email === pool.email);
    console.log(`${base.nameOf(pool.email).padEnd(21)} ${"пул".padEnd(12)} ${String(q.leftOwn).padStart(4)} ${String(q.leftFree).padStart(6)} ${String(Math.ceil((q.leftOwn + q.leftFree) / pool.daily)).padStart(5)} ${String(s?.today ?? 0).padStart(9)} ${String(s?.week ?? 0).padStart(9)}   (в пуле ${pool.keys.length}, в день ${pool.daily})`);
  }
  if (data.off.length) console.log(`Квалификация выключена (список не получают): ${data.off.map((m) => base.nameOf(m)).join(", ")}`);
  console.log(`\nРоздано по менеджерам: ${given} из ${waiting}${given < waiting ? ` — ${waiting - given} записаны на того, кто список не получает:` : ""}`);
  // Чьи это люди: хозяин работает с клиентами (поэтому человек не «ничей»), но он не менеджер — список ему не выдаётся.
  const pickerSet = new Set(data.pickers.map((p) => p.email));
  const stuck = new Map<string, number>();
  for (const e of base.entries) {
    if (states.get(e.key)?.final || qualifySkip(e, data.regulars, leadById)) continue;
    const owner = (e.owner || "").trim().toLowerCase();
    if (!owner || e.ownerState !== "ok" || pickerSet.has(owner)) continue;
    stuck.set(owner, (stuck.get(owner) ?? 0) + 1);
  }
  for (const [owner, c] of Array.from(stuck.entries()).sort((x, y) => y[1] - x[1])) {
    const u = base.users.find((x) => x.email.trim().toLowerCase() === owner);
    console.log(`  ${base.nameOf(owner).padEnd(20)} ${(u ? `${u.role}${u.active ? "" : ", выключен"}${base.idle.has(owner) ? ", простаивает" : ""}` : "нет в сотрудниках").padEnd(28)} ${c}`);
  }
  const first = data.pickers[0];
  if (first) {
    const q = qualifyQueue({ entries: base.entries, leads: base.leads, touches: [], clientTypeOf: () => "", me: first.email, today: base.today, regulars: data.regulars, rows: data.rows, pickers: data.pickers, pools: data.poolOwner, count: 5, nameOf: base.nameOf, lineName: base.lineName });
    console.log(`\nПервые пять у менеджера «${base.nameOf(first.email)}» (имя, город, группа, чей):`);
    for (const i of q.items) console.log(`  ${i.name.slice(0, 30).padEnd(30)} ${(i.city || "—").slice(0, 14).padEnd(14)} ${i.group.padEnd(16)} ${i.ownerLabel}`);
  }
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
