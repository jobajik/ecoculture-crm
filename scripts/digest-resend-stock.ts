import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Переотправить второе сообщение утренней сводки (склад, отгрузка, долги) с верными цифрами (22.12.2026: утром в склад
 * попали города, владелец: «переотправь верные данные»). Первое сообщение — продажи — было верным и не повторяется.
 * Уходит на те же номера, что и сводка, с основного номера. Без --yes — только показ. Повторно в тот же день не шлёт.
 *
 *   npx tsx scripts/digest-resend-stock.ts [--yes]
 */
import { buildMorningDigestParts } from "../src/lib/morningDigestRunner";
import { DIGEST_SETTING, digestPhones } from "../src/lib/morningDigest";
import { settingsMap } from "../src/lib/repo/broadcasts";
import { saveSettings } from "../src/lib/repo/settings";
import { checkGreenChannel } from "../src/lib/greenChannel";
import { sendText } from "../src/lib/greenApi";
import { waPhone } from "../src/lib/broadcast";
import { localDayKey } from "../src/lib/timezone";

const MARK = "DigestResent";

async function main() {
  const yes = process.argv.includes("--yes");
  const today = localDayKey(new Date());
  const settings = await settingsMap(true);
  const phones = Array.from(new Set(digestPhones(settings[DIGEST_SETTING]).map(waPhone).filter(Boolean)));
  const part = (await buildMorningDigestParts()).find((p) => p.startsWith("*Склад теплицы сейчас:*"));
  if (!part) throw new Error("В сводке нет блока склада — не отправляю");
  const text = `*Исправленная сводка.* Утром в склад попал и цветок со складов городов. Верные данные - только теплица:\n\n${part}`;
  console.log(text);
  console.log(`\nНомеров: ${phones.length} (${phones.map((p) => `…${p.replace(/\D/g, "").slice(-4)}`).join(", ")})`);
  if (!yes) return console.log("Это показ. Чтобы отправить — --yes.");
  if (settings[MARK] === today) throw new Error("Сегодня уже переотправляли");
  const channel = await checkGreenChannel();
  if (channel.action !== "ok" || !channel.cfg) throw new Error(channel.text);
  await saveSettings({ [MARK]: today }); // отметка до отправки: повторный запуск не задвоит сообщения
  for (const p of phones) {
    const tail = p.replace(/\D/g, "").slice(-4);
    try {
      await sendText(channel.cfg, p, text, { linkPreview: false });
      console.log(`…${tail}: ушло`);
    } catch (e) {
      console.log(`…${tail}: НЕ ушло — ${e instanceof Error ? e.message : e}`);
    }
  }
}

main().catch((e) => {
  console.error("Ошибка:", e instanceof Error ? e.message : e);
  process.exit(1);
});
