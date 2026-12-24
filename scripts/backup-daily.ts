/**
 * Ежедневная копия всех данных в Google — расписание сервера, 1:00 (`deploy/server/daily-copy.sh`). Отдельным процессом:
 * внутри сайта копия занимала его память и не укладывалась в срок запроса. Два файла: данные CRM и отдельно зарплата с
 * теплицей. Правила — `src/lib/backupDaily.ts`. Восстановление — `deploy/server/restore-check.sh`.
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
dotenv.config();

import { createBackup } from "../src/lib/backup";
import { BACKUP_SETTING, fileToReuse, parseBackupState, withFile, type BackupState } from "../src/lib/backupDaily";
import { settingsMap } from "../src/lib/repo/broadcasts";
import { saveSettings } from "../src/lib/repo/settings";
import { closePg } from "../src/lib/pgTables";

async function main() {
  let failed = 0;
  for (const kind of ["main", "payroll"] as (keyof BackupState)[]) {
    const t0 = Date.now();
    try {
      const state = parseBackupState((await settingsMap(true))[BACKUP_SETTING]);
      const r = await createBackup(new Date(), () => {}, { payroll: kind === "payroll", intoId: fileToReuse(state[kind], Number(process.env.BACKUP_KEEP) || undefined) });
      const next = { ...state, [kind]: withFile(state[kind], { id: r.spreadsheetId, at: new Date().toISOString(), rows: r.rows }) };
      await saveSettings({ [BACKUP_SETTING]: JSON.stringify(next) });
      console.log(`${kind}: сделана, вкладок ${r.tabs}, строк ${r.rows}, ${Math.round((Date.now() - t0) / 1000)} с, файлов в круге ${next[kind].length}`);
    } catch (err) {
      failed++;
      console.log(`${kind}: НЕ СДЕЛАНА — ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`);
    }
  }
  await closePg();
  process.exit(failed ? 1 : 0);
}
main();
