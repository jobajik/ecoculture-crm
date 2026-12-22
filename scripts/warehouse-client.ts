/*
 * Клиенты, которым заявку оформляет зав. складом (`src/lib/warehouseClients.ts`, настройка `WarehouseOrderClients`).
 * 17.12.2026, владелец: «дай возможность зав. складам создавать заявку по клиенту Салтанат (директору продаж)
 * Мейржану. Отгрузку делают, оплата по счёту».
 *
 *   npx tsx scripts/warehouse-client.ts               — кто в списке сейчас
 *   npx tsx scripts/warehouse-client.ts <json> [--yes]
 *
 * json: {"name":"Мейржан"}                       — добавить карточку в список (ищется по слову в названии или контакте)
 *       {"name":"Мейржан","ownerTitle":"директор продаж"} — и подпись того, кто ведёт клиента, в поле «Чья заявка»
 *       {"name":"Мейржан","off":true}            — убрать из списка
 *       {"name":"Мейржан","create":{"name":"Мейржан","city":"Астана","manager":"Салтанат","contactPerson":"…",
 *         "paymentTerms":"По факту","paymentMethod":"Оплата по реквизитам","note":"…"}}
 *                                                  — карточки нет: завести и добавить. Менеджер — слово из имени.
 * Русские слова — только из файла. Почты не печатаются, номера — хвостом. Без --yes — только показ.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { readFileSync } from "node:fs";
import { CLIENT_TYPES, PAYMENT_METHODS, PAYMENT_TERMS, ROLES } from "../src/lib/constants";
import { createClient, listClients } from "../src/lib/repo/clients";
import { settingsMap } from "../src/lib/repo/broadcasts";
import { saveSettings } from "../src/lib/repo/settings";
import { listUsers } from "../src/lib/repo/users";
import { forgetReads } from "../src/lib/sheets";
import { WAREHOUSE_CLIENTS_SETTING, WAREHOUSE_OWNERS_SETTING, parseOwnerTitles, parseWarehouseClients, warehouseClientsValue } from "../src/lib/warehouseClients";

const norm = (s: string | null | undefined) => (s || "").toLowerCase().replace(/ё/g, "е").trim();
const tail = (phone: string | null | undefined) => (String(phone || "").replace(/\D/g, "") ? `…${String(phone).replace(/\D/g, "").slice(-4)}` : "без телефона");

async function main() {
  const yes = process.argv.includes("--yes");
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const [users, map] = await Promise.all([listUsers(), settingsMap(true)]);
  let clients = await listClients();
  const nameOf = (email: string | null | undefined) => users.find((u) => norm(u.email) === norm(email))?.name || (email ? "нет в сотрудниках" : "без менеджера");
  const describe = (id: string) => {
    const c = clients.find((x) => x.clientId === id);
    return c ? `${c.name} · ${c.city || "город не указан"} · ${tail(c.phone)} · менеджер: ${nameOf(c.managerEmail)}${c.active === false ? " · ВЫКЛЮЧЕНА" : ""}` : `${id} — карточки нет`;
  };
  const list = parseWarehouseClients(map[WAREHOUSE_CLIENTS_SETTING]);
  console.log(`Заявку оформляет склад (${list.length}):`);
  for (const id of list) console.log(`  ${describe(id)}`);
  if (!file) return;

  const ask = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")) as {
    name?: string;
    off?: boolean;
    ownerTitle?: string;
    create?: { name?: string; city?: string; manager?: string; contactPerson?: string; phone?: string; clientType?: string; paymentTerms?: string; paymentMethod?: string; note?: string };
  };
  const word = norm(ask.name);
  if (word.length < 3) throw new Error("В файле нужно поле name — слово из названия карточки, от трёх букв");
  const hits = clients.filter((c) => !(c.retail || "").trim() && (norm(c.name).includes(word) || norm(c.contactPerson).includes(word)));
  if (hits.length > 1) throw new Error(`По слову «${ask.name}» карточек несколько — уточните: ${hits.map((c) => `${c.name} (${c.city || "—"}, ${tail(c.phone)})`).join("; ")}`);
  let id = hits[0]?.clientId ?? "";

  if (!id) {
    if (ask.off) return console.log(`\nКарточки по слову «${ask.name}» нет — убирать нечего.`);
    const make = ask.create;
    if (!make) throw new Error(`Карточки по слову «${ask.name}» нет. Завести — поле create с названием, городом и менеджером`);
    const name = (make.name || "").trim();
    const city = (make.city || "").trim();
    if (!name || !city) throw new Error("В create нужны name и city — это два обязательных поля карточки");
    const managers = users.filter((u) => u.active && u.role === ROLES.MANAGER && norm(u.name).includes(norm(make.manager)));
    if (!make.manager || managers.length !== 1) throw new Error(`В create нужен manager — слово из имени одного действующего менеджера. Нашлось: ${managers.map((u) => u.name).join(", ") || "никого"}`);
    const terms = (PAYMENT_TERMS as readonly string[]).includes(make.paymentTerms || "") ? (make.paymentTerms as string) : "";
    const method = (PAYMENT_METHODS as readonly string[]).includes(make.paymentMethod || "") ? (make.paymentMethod as string) : "";
    const type = (CLIENT_TYPES as readonly string[]).includes(make.clientType || "") ? (make.clientType as string) : "";
    console.log(`\nКарточки нет — будет заведена: ${name} · ${city} · контакт: ${make.contactPerson || "—"} · ${tail(make.phone)} · условия: ${terms || "—"} · оплата: ${method || "—"} · менеджер: ${managers[0].name}`);
    if (!yes) return console.log("Только показ. Записать: --yes");
    id = await createClient({
      name,
      city,
      shopName: "",
      clientType: type,
      contactPerson: (make.contactPerson || "").trim(),
      phone: (make.phone || "").trim(),
      messenger: "",
      address: "",
      paymentTerms: terms,
      source: "",
      note: (make.note || "").trim(),
      managerEmail: managers[0].email.trim().toLowerCase(),
      paymentMethod: method,
      kaspiPay1: "",
      kaspiPay2: "",
      retail: "",
    });
    forgetReads();
    clients = await listClients();
    console.log(`Карточка заведена: ${describe(id)}`);
  } else {
    console.log(`\nКарточка: ${describe(id)}`);
  }

  // Подпись того, кто ведёт клиента, в поле «Чья заявка» («Салтанат — директор продаж»).
  const title = (ask.ownerTitle || "").trim();
  if (!ask.off && title) {
    const owner = (clients.find((c) => c.clientId === id)?.managerEmail || "").trim().toLowerCase();
    if (!owner) throw new Error("У карточки нет того, кто ведёт клиента, — подписывать некого");
    const titles = parseOwnerTitles(map[WAREHOUSE_OWNERS_SETTING]);
    if (titles[owner] !== title) {
      console.log(`Подпись в поле «Чья заявка»: ${nameOf(owner)} — ${title}`);
      if (yes) {
        await saveSettings({ [WAREHOUSE_OWNERS_SETTING]: JSON.stringify({ ...titles, [owner]: title }) });
        const back = parseOwnerTitles((await settingsMap(true))[WAREHOUSE_OWNERS_SETTING])[owner];
        console.log(`Подпись записана, проверка чтением: ${back === title ? "совпало" : "НЕ СОВПАЛО"}`);
        if (back !== title) process.exit(1);
      }
    }
  }
  const next = ask.off ? list.filter((x) => x !== id) : Array.from(new Set([...list, id]));
  if (next.length === list.length && next.every((x) => list.includes(x))) return console.log(ask.off ? "В списке её и не было — менять нечего." : yes ? "Она уже в списке." : "Она уже в списке. Только показ. Записать: --yes");
  console.log(ask.off ? "Будет убрана из списка." : "Будет добавлена в список: зав. складом сможет оформлять ей заявки своим цветком.");
  if (!yes) return console.log("Только показ. Записать: --yes");
  await saveSettings({ [WAREHOUSE_CLIENTS_SETTING]: warehouseClientsValue(next) });
  const after = parseWarehouseClients((await settingsMap(true))[WAREHOUSE_CLIENTS_SETTING]);
  const ok = after.length === next.length && next.every((x) => after.includes(x));
  console.log(`\nЗаписано. Проверка чтением — ${ok ? "совпало" : "НЕ СОВПАЛО"}. В списке теперь (${after.length}):`);
  for (const x of after) console.log(`  ${describe(x)}`);
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error("ОШИБКА:", e instanceof Error ? e.message : e);
  process.exit(1);
});
