/**
 * Ежедневная копия в Google (24.12.2026, владелец: «давай каждый день делать бэкапы»). Чистые правила; запускает
 * `scripts/backup-daily.ts` из расписания сервера, следит утренняя сводка.
 *
 * Файлы ходят по кругу: хранятся BACKUP_KEEP последних, следующая копия пишется поверх самой старой. Иначе каждый день
 * прибавлял бы десятки мегабайт, и через год место в Google кончилось бы — вместе с почтой. В круг попадают только
 * файлы, которые эта же программа и завела.
 */
export const BACKUP_SETTING = "BackupDaily";
export const BACKUP_KEEP = 30;
/** Старше — утренняя сводка предупреждает: копия в 1:00, сводка в 9:00, запас на сутки. */
export const BACKUP_STALE_HOURS = 26;

export interface BackupFile {
  id: string;
  at: string;
  rows: number;
}
export interface BackupState {
  main: BackupFile[];
  payroll: BackupFile[];
}

export function parseBackupState(raw: string | null | undefined): BackupState {
  try {
    const v = JSON.parse(raw || "{}") as Partial<BackupState>;
    const list = (x: unknown): BackupFile[] =>
      (Array.isArray(x) ? x : []).filter((f) => f && typeof f.id === "string" && f.id && typeof f.at === "string").map((f) => ({ id: f.id, at: f.at, rows: Number(f.rows) || 0 }));
    return { main: list(v.main), payroll: list(v.payroll) };
  } catch {
    return { main: [], payroll: [] };
  }
}

/** Поверх какого файла писать; круг ещё не полон — заводится новый. */
export function fileToReuse(files: BackupFile[], keep = BACKUP_KEEP): string | undefined {
  if (files.length < keep) return undefined;
  return [...files].sort((a, b) => a.at.localeCompare(b.at))[0].id;
}

export function withFile(files: BackupFile[], done: BackupFile): BackupFile[] {
  return [...files.filter((f) => f.id !== done.id), done].sort((a, b) => a.at.localeCompare(b.at));
}

/** Строка в утреннюю сводку — только когда копии НЕТ: удачная копия внимания не требует. */
export function backupWarning(state: BackupState, now: Date): string {
  const late = (files: BackupFile[]) => {
    const last = files.reduce((m, f) => Math.max(m, Date.parse(f.at) || 0), 0);
    return now.getTime() - last > BACKUP_STALE_HOURS * 3_600_000;
  };
  const bad = [late(state.main) ? "данные CRM" : "", late(state.payroll) ? "зарплата и теплица" : ""].filter(Boolean);
  return bad.length ? `*Ночная копия в Google не сделана* (${bad.join("; ")}). Копии на самом сервере делаются отдельно, каждый час.` : "";
}
