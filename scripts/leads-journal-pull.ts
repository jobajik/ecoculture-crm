import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Номер Земфиры был отключён — дописать в CRM переписку из журнала Green API за N дней (её ключи только на сайте,
 * поэтому зовёт `/api/whatsapp/leads-setup?days=N` с CRON_SECRET). Уже записанное не дублирует, лидов не заводит.
 * После — показать вечерний отчёт сайтом, никому не отправляя.
 *   npx tsx scripts/leads-journal-pull.ts [дней=3]
 */
const SITE = "https://www.crm-ecoculture.kz";

async function main() {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("Нет CRON_SECRET в .env.local");
  const days = Number(process.argv[2]) || 3;
  for (const path of [`/api/whatsapp/leads-setup?days=${days}`, "/api/leads/evening?preview=1&now=1"]) {
    const res = await fetch(SITE + path, { headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(75000) });
    console.log(`--- ${path} (${res.status}) ---\n${await res.text()}\n`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
