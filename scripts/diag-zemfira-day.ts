import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

/**
 * Вечерний отчёт по чату Земфиры — показать текст, никому не отправляя (номера в нём и так только хвостами).
 *   npx tsx scripts/diag-zemfira-day.ts [--closed]   --closed — последние закончившиеся в 20:00 сутки
 */
import { buildZemfiraReport } from "../src/lib/zemfiraDayRunner";

buildZemfiraReport(process.argv.includes("--closed"))
  .then((parts) => console.log(parts.map((p) => `${p}\n[${p.length} знаков]`).join("\n\n=====\n\n")))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
