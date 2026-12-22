/**
 * Ключи на своём сервере — на месте и работают (переезд, 22.12.2026; шаг `cutover.sh check`). Только чтение: никому не
 * пишет, счетов не выставляет, самих ключей не печатает. Номера менеджеров — из Google-таблицы (база ещё пустая) или, если
 * в базе они уже есть, из неё.
 */
import { getInstanceState, greenConfig, greenLeadsConfig, type GreenConfig } from "../src/lib/greenApi";
import { apiPayConfig, apiPayGet, configuredFarms } from "../src/lib/apipay";
import { FARMS } from "../src/lib/constants";
import { openAiKey } from "../src/lib/openai";
import { listWaLines, managerLineConfig } from "../src/lib/repo/waLines";
import { closePg } from "../src/lib/pgTables";

let bad = 0;
const say = (ok: boolean, what: string, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "OK  " : "НЕТ "} ${what}${detail ? `: ${detail}` : ""}`);
};

async function main() {
  for (const name of ["NEXTAUTH_SECRET", "CRON_SECRET", "WHATSAPP_WEBHOOK_TOKEN", "APIPAY_ESENTAI_WEBHOOK_SECRET", "APIPAY_ROSE_FARM_WEBHOOK_SECRET", "GOOGLE_OAUTH_REFRESH_TOKEN", "PAYROLL_SPREADSHEET_ID"]) say(!!(process.env[name] || "").trim(), name);
  const green = async (what: string, cfg: GreenConfig | null) => {
    if (!cfg) return say(false, what, "ключей нет");
    try {
      const s = await getInstanceState(cfg);
      say(s === "authorized", what, s);
    } catch (e) {
      say(false, what, e instanceof Error ? e.message.slice(0, 120) : "ошибка");
    }
  };
  await green("WhatsApp основной", greenConfig());
  await green("WhatsApp Земфиры", greenLeadsConfig());
  let lines = await listWaLines({ fresh: true }).catch(() => []);
  if (!lines.length) {
    process.env.DATA_STORE = "";
    lines = await listWaLines({ fresh: true });
  }
  say(lines.length > 0, "номера менеджеров", `${lines.length}`);
  for (const [i, l] of lines.filter((x) => x.active).entries()) await green(`WhatsApp менеджера ${i + 1}`, managerLineConfig(l));
  say(configuredFarms().length === 2, "Kaspi: компаний с ключом", String(configuredFarms().length));
  for (const farm of [FARMS.ESENTAI, FARMS.ROSE_FARM]) {
    const cfg = apiPayConfig(farm);
    if (!cfg) continue;
    await apiPayGet(cfg, "/invoices?per_page=1").then(
      () => say(true, `Kaspi ${farm}`),
      (e) => say(false, `Kaspi ${farm}`, e instanceof Error ? e.message.slice(0, 120) : "ошибка")
    );
  }
  const r = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${openAiKey()}` } });
  say(r.ok, "ИИ", String(r.status));
  await closePg();
  console.log(bad ? `КЛЮЧИ: не в порядке ${bad}` : "КЛЮЧИ В ПОРЯДКЕ");
  process.exit(bad ? 1 : 0);
}
main().catch((e) => {
  console.error("Ошибка:", e instanceof Error ? e.message : e);
  process.exit(1);
});
