import { commitAtomic, readTable, rowAs, rowToRecord, SHEET_TABS, type WriteOp } from "../sheets";
import { generateId } from "../id";
import { toIsoDate, toIsoDateTime } from "../sheetDate";
import type { Qualification } from "../qualify";

/**
 * Квалификация клиентской базы (вкладка `Qualifications`, правила — `src/lib/qualify.ts`).
 *
 * Чтение НЕ прячет сбой за пустым списком (грабли 1.14): по этим строкам решается, кого выдавать менеджеру, и «не
 * прочиталось» означало бы «никто ещё не квалифицирован» — людей раздали бы второй раз.
 */

const flag = (v: string) => /^(true|да|1|yes)$/i.test((v || "").trim());

function toQualification(r: Record<string, string>): Qualification {
  return {
    qualId: r.QualID || "",
    createdAt: toIsoDateTime(r.CreatedAt),
    personKey: (r.PersonKey || "").replace(/\D/g, "").slice(-10),
    clientId: (r.ClientID || "").trim(),
    leadId: (r.LeadID || "").trim(),
    name: r.Name || "",
    city: r.City || "",
    managerEmail: (r.ManagerEmail || "").trim().toLowerCase(),
    verdict: (r.Verdict || "").trim(),
    clientType: r.ClientType || "",
    flowers: r.Flowers || "",
    volume: r.Volume || "",
    reason: (r.Reason || "").trim(),
    note: r.Note || "",
    took: flag(r.Took),
    prevOwner: (r.PrevOwner || "").trim().toLowerCase(),
    nextTouchAt: toIsoDate(r.NextTouchAt).slice(0, 10),
  };
}

export async function listQualifications(options: { fresh?: boolean } = {}): Promise<Qualification[]> {
  const table = await readTable(SHEET_TABS.QUALIFICATIONS, options);
  return table.rows.map((row) => rowAs(SHEET_TABS.QUALIFICATIONS, row, toQualification)).filter((q) => q.qualId && q.personKey);
}

export interface QualificationWrite {
  leadId: string;
  leadRowNumber: number;
  touch: { managerEmail: string; channel: string; comment: string; stageFrom: string; stageTo: string; nextTouchAt: string; outcome: string };
  leadChanges: Record<string, string>;
  record: Omit<Qualification, "qualId" | "createdAt">;
  /** Правки карточек клиента этого человека: тип точки, менеджер. Номера строк ищем свежим чтением здесь же. */
  clientChanges: { clientId: string; changes: Record<string, string> }[];
}

/**
 * Записать итог квалификации ОДНОЙ атомарной записью (грабли 1.16): касание, строка лида, строка квалификации и
 * карточки клиента. Иначе при сбое на середине лид был бы закрыт, а человека выдали бы завтра снова.
 */
export async function commitQualification(w: QualificationWrite, nowIso: string): Promise<void> {
  const ops: WriteOp[] = [
    {
      kind: "append",
      tab: SHEET_TABS.LEAD_TOUCHES,
      records: [
        {
          TouchID: generateId("TCH"),
          LeadID: w.leadId,
          CreatedAt: nowIso,
          ManagerEmail: w.touch.managerEmail,
          Channel: w.touch.channel,
          Comment: w.touch.comment,
          StageFrom: w.touch.stageFrom,
          StageTo: w.touch.stageTo,
          NextTouchAt: w.touch.nextTouchAt,
          Outcome: w.touch.outcome,
        },
      ],
    },
    {
      kind: "append",
      tab: SHEET_TABS.QUALIFICATIONS,
      records: [
        {
          QualID: generateId("QLF"),
          CreatedAt: nowIso,
          PersonKey: w.record.personKey,
          ClientID: w.record.clientId,
          LeadID: w.record.leadId,
          Name: w.record.name,
          City: w.record.city,
          ManagerEmail: w.record.managerEmail,
          Verdict: w.record.verdict,
          ClientType: w.record.clientType,
          Flowers: w.record.flowers,
          Volume: w.record.volume,
          Reason: w.record.reason,
          Note: w.record.note,
          Took: w.record.took ? "TRUE" : "",
          PrevOwner: w.record.prevOwner,
          NextTouchAt: w.record.nextTouchAt,
        },
      ],
    },
  ];
  if (Object.keys(w.leadChanges).length > 0) ops.push({ kind: "update", tab: SHEET_TABS.LEADS, rowNumber: w.leadRowNumber, changes: w.leadChanges });
  const wanted = w.clientChanges.filter((c) => Object.keys(c.changes).length > 0);
  if (wanted.length > 0) {
    const table = await readTable(SHEET_TABS.CLIENTS, { fresh: true });
    for (const c of wanted) {
      const i = table.rows.findIndex((row) => (rowToRecord(SHEET_TABS.CLIENTS, row).ClientID || "").trim() === c.clientId);
      if (i >= 0) ops.push({ kind: "update", tab: SHEET_TABS.CLIENTS, rowNumber: table.rowNumbers[i], changes: c.changes });
    }
  }
  await commitAtomic(ops);
}
