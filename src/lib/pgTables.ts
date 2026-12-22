import { Pool, type PoolClient } from "pg";
import { SHEET_HEADERS } from "./constants";
import type { SheetTable, WriteOp } from "./sheets";

/**
 * Данные CRM в базе на своём сервере (22.12.2026, владелец: «срочно переезжаем на свой сервер»). Заменяет Google-таблицу
 * ЗА тем же модулем `sheets.ts`: вкладка остаётся вкладкой, строка — строкой, ячейка — текстом. Включается
 * `DATA_STORE=pg` (адрес базы — `CRM_DATABASE_URL`); без этого сайт работает на таблице, как раньше.
 *
 * Чем отличается от таблицы — и почему:
 * - **память сервера вместо скачивания.** Вкладка лежит в памяти процесса; перед КАЖДЫМ чтением у базы спрашивается
 *   номер последней правки вкладки (`crm_tabs.version`, доли миллисекунды). Не изменился — отдаём из памяти; изменился —
 *   дочитываем только изменённые строки (`crm_rows.ver`). Поэтому старых данных не бывает ни у кого, и у скриптов,
 *   которые пишут из другого процесса, тоже: трёх секунд «памяти чтений» здесь нет;
 * - **номер строки не сдвигается.** В таблице удаление поднимало всё, что ниже, и правка по прочитанному раньше номеру
 *   попадала в чужую строку. Здесь номер выдаётся один раз навсегда, удалённый не переиспользуется;
 * - **правка исчезнувшей строки — отказ**, а не тихая запись в пустоту;
 * - **каждая правка и удаление оставляют прежнюю строку** в `crm_history` (триггер в самой базе): это замена истории
 *   версий Google и способ отменить ошибку;
 * - запись — одна транзакция: все операции `commitAtomic` применяются целиком или никак.
 *
 * Проверка — `scripts/check-pg-tables.ts` (нужна пустая база в `CHECK_DATABASE_URL`).
 */

export const pgMode = (): boolean => (process.env.DATA_STORE || "").trim().toLowerCase() === "pg";

const SCHEMA = `
create table if not exists crm_tabs (
  tab text primary key,
  headers text[] not null default '{}',
  version bigint not null default 0,
  deleted_version bigint not null default 0,
  next_row integer not null default 2
);
create table if not exists crm_rows (
  tab text not null,
  row_number integer not null,
  cells text[] not null,
  ver bigint not null,
  primary key (tab, row_number)
);
create index if not exists crm_rows_ver on crm_rows (tab, ver);
create table if not exists crm_history (
  id bigserial primary key,
  at timestamptz not null default now(),
  tab text not null,
  row_number integer not null,
  op text not null,
  old_cells text[] not null
);
create index if not exists crm_history_row on crm_history (tab, row_number, at);
create index if not exists crm_history_at on crm_history (at);
create or replace function crm_keep_history() returns trigger language plpgsql as $f$
begin
  if tg_op = 'UPDATE' and old.cells is not distinct from new.cells then return new; end if;
  insert into crm_history (tab, row_number, op, old_cells) values (old.tab, old.row_number, lower(tg_op), old.cells);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $f$;
drop trigger if exists crm_rows_history on crm_rows;
create trigger crm_rows_history before update or delete on crm_rows for each row execute function crm_keep_history();
`;

interface CachedTab {
  version: number;
  table: SheetTable;
}
interface Store {
  pool: Pool;
  ready: Promise<void> | null;
  tabs: Map<string, CachedTab>;
  loading: Map<string, Promise<SheetTable>>;
}

// Одно хранилище на процесс: страницы и серверные действия Next.js собирает разными слоями, у каждого своя копия
// этого модуля (грабли 1.15-ter) — память и соединения должны быть общими.
const holder = globalThis as unknown as { __crmPg?: Store };

function store(): Store {
  if (!holder.__crmPg) {
    const connectionString = (process.env.CRM_DATABASE_URL || "").trim();
    if (!connectionString) throw new Error("Не задан адрес базы данных (CRM_DATABASE_URL)");
    const pool = new Pool({ connectionString, max: 10, idleTimeoutMillis: 60_000, connectionTimeoutMillis: 10_000 });
    // Без обработчика обрыв простаивающего соединения (перезапуск базы) уронил бы весь сайт.
    pool.on("error", (err) => console.error("pg pool:", err.message));
    holder.__crmPg = { pool, ready: null, tabs: new Map(), loading: new Map() };
  }
  return holder.__crmPg;
}

/** Таблицы базы создаются один раз на процесс; неудача не запоминается. */
export async function ensurePgSchema(): Promise<void> {
  const s = store();
  if (!s.ready) {
    s.ready = (async () => {
      const client = await s.pool.connect();
      try {
        // Замок — на случай двух процессов, стартующих разом. Готово — ничего не трогаем: замена триггера ждала бы
        // всех, кто в эту секунду пишет.
        await client.query("select pg_advisory_lock(727001)");
        const done = await client.query("select 1 from pg_trigger where tgname = 'crm_rows_history' and tgrelid = to_regclass('crm_rows')");
        if (done.rowCount === 0) await client.query(SCHEMA);
      } finally {
        await client.query("select pg_advisory_unlock(727001)").catch(() => {});
        client.release();
      }
    })().catch((err) => {
      s.ready = null;
      throw err;
    });
  }
  return s.ready;
}

/** Закрыть соединения (скрипты и проверки: иначе процесс не завершится). */
export async function closePg(): Promise<void> {
  const s = holder.__crmPg;
  holder.__crmPg = undefined;
  if (s) await s.pool.end();
}

/** Знаки, которых база не хранит: нулевой и оборванная половина смайлика (как в `pgStore.ts`). */
const NUL = /\u0000/g;
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const clean = (text: string) => text.replace(NUL, "").replace(LONE, "\uFFFD");

/** Значение → текст ячейки. Дробное — с точкой, логическое — TRUE / FALSE, как это показывала бы таблица. */
export function pgCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return clean(String(value));
}

const rowOf = (tab: string, record: Record<string, unknown>) => (SHEET_HEADERS[tab] ?? []).map((h) => pgCell(record[h]));
const isEmpty = (cells: string[]) => cells.every((c) => c === "" || c === null || c === undefined);

// --- Чтение --------------------------------------------------------------------------

type Row = [number, string[]];
const asTable = (tab: string, rows: Row[]): SheetTable => {
  const live = rows.filter((r) => !isEmpty(r[1]));
  return { headers: SHEET_HEADERS[tab] ?? [], rows: live.map((r) => r[1]), rowNumbers: live.map((r) => r[0]) };
};

async function loadTab(tab: string, version: number, deletedVersion: number): Promise<SheetTable> {
  const s = store();
  const had = s.tabs.get(tab);
  let table: SheetTable;
  if (had && deletedVersion <= had.version) {
    // Строки только правили и дописывали — берём изменённое и вставляем на место (сверху не ограничиваем: строка, которую
    // за это время поправили ещё раз, иначе осталась бы совсем старой). Массивы НОВЫЕ: прежние могут быть в
    // руках у страницы, которая ещё считается.
    const res = await s.pool.query({ text: "select row_number, cells from crm_rows where tab = $1 and ver > $2 order by row_number", values: [tab, had.version], rowMode: "array" });
    const changed = new Map((res.rows as Row[]).map((r) => [r[0], r[1]]));
    const merged: Row[] = [];
    had.table.rowNumbers.forEach((n, i) => {
      const next = changed.get(n);
      merged.push([n, next ?? had.table.rows[i]]);
      if (next) changed.delete(n);
    });
    const last = merged.length ? merged[merged.length - 1][0] : 0;
    let inOrder = true;
    for (const [n, cells] of changed) {
      if (n <= last) inOrder = false;
      merged.push([n, cells]);
    }
    if (!inOrder) merged.sort((a, b) => a[0] - b[0]);
    table = asTable(tab, merged);
  } else {
    const res = await s.pool.query({ text: "select row_number, cells from crm_rows where tab = $1 order by row_number", values: [tab], rowMode: "array" });
    table = asTable(tab, res.rows as Row[]);
  }
  // Полное чтение могло захватить и более новые строки: номер версии ставим прежний — лишний раз дочитаем, не наоборот.
  const now = s.tabs.get(tab);
  if (!now || now.version <= version) s.tabs.set(tab, { version, table });
  return table;
}

/** Прочитать вкладки. Всегда свежие данные: номер правки спрашивается у базы на каждое обращение. */
export async function pgReadMany(tabs: string[]): Promise<Map<string, SheetTable>> {
  const out = new Map<string, SheetTable>();
  if (tabs.length === 0) return out;
  await ensurePgSchema();
  const s = store();
  const res = await s.pool.query<{ tab: string; version: string; deleted_version: string }>("select tab, version, deleted_version from crm_tabs where tab = any($1)", [tabs]);
  const versions = new Map(res.rows.map((r) => [r.tab, r]));
  await Promise.all(
    tabs.map(async (tab) => {
      const v = versions.get(tab);
      if (!v) {
        out.set(tab, { headers: SHEET_HEADERS[tab] ?? [], rows: [], rowNumbers: [] });
        return;
      }
      const version = Number(v.version);
      const had = s.tabs.get(tab);
      if (had && had.version >= version) {
        out.set(tab, had.table);
        return;
      }
      // Десять страниц разом после одной правки дочитывают вкладку один раз.
      const key = `${tab}:${version}`;
      let p = s.loading.get(key);
      if (!p) {
        p = loadTab(tab, version, Number(v.deleted_version)).finally(() => s.loading.delete(key));
        s.loading.set(key, p);
      }
      out.set(tab, await p);
    })
  );
  return out;
}

/** Номера последних правок вкладок одной строкой: не изменилась — не изменились и данные (`tableMemo.ts`). */
export async function pgStamp(tabs: string[]): Promise<string> {
  await ensurePgSchema();
  const res = await store().pool.query<{ tab: string; version: string }>("select tab, version from crm_tabs where tab = any($1) order by tab", [tabs]);
  return res.rows.map((r) => `${r.tab}:${r.version}`).join(" ");
}

export async function pgRead(tab: string): Promise<SheetTable> {
  return (await pgReadMany([tab])).get(tab)!;
}

/**
 * Общий замок записи (`dataLock.ts`) — на отдельном соединении, снимается вместе с ним, если процесс упал. Возвращает
 * «отпустить». Не дождались — ошибка `busy`.
 */
export async function pgAdvisoryLock(waitMs: number, busy: string): Promise<() => Promise<void>> {
  await ensurePgSchema();
  const client = await store().pool.connect();
  try {
    await client.query("select set_config('lock_timeout', $1, false)", [String(waitMs)]);
    await client.query("select pg_advisory_lock(727002)");
  } catch (err) {
    client.release(true);
    throw (err as { code?: string }).code === "55P03" ? new Error(busy) : err;
  }
  return async () => {
    try {
      await client.query("select pg_advisory_unlock(727002), set_config('lock_timeout', '0', false)");
      client.release();
    } catch (err) {
      client.release(true); // соединение закрывается, и замок с ним
      console.error("pg lock release:", err instanceof Error ? err.message : err);
    }
  };
}

// --- Запись --------------------------------------------------------------------------

export type PgOp = WriteOp | { kind: "replace"; tab: string; rowNumber: number; record: Record<string, unknown> } | { kind: "clear"; tab: string };

export const ROW_GONE = "Пока вы работали, эту запись удалили. Обновите страницу и проверьте данные.";

async function transaction<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
  await ensurePgSchema();
  const client = await store().pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch((e: Error) => (broken = e));
    throw err;
  } finally {
    client.release(broken);
  }
}

/**
 * Все операции — одной транзакцией. Порядок как у таблицы: правки и дописывания по списку, удаления последними. Счётчики
 * вкладок поднимаются первыми и по алфавиту: это и замок «одну вкладку пишет один» (правки выходят в порядке номеров), и
 * защита от взаимной блокировки двух действий.
 */
export async function pgCommit(ops: PgOp[]): Promise<number> {
  const work = ops.filter((op) => (op.kind === "append" ? op.records.length > 0 : op.kind === "delete" ? op.rowNumbers.some((n) => n >= 2) : op.kind === "update" ? Object.keys(op.changes).length > 0 : true));
  if (work.length === 0) return 0;
  for (const op of work) {
    const headers = SHEET_HEADERS[op.tab];
    if (!headers) throw new Error(`Вкладка «${op.tab}» неизвестна`);
    if (op.kind === "update") for (const column of Object.keys(op.changes)) if (!headers.includes(column)) throw new Error(`Колонки «${column}» нет во вкладке «${op.tab}»`);
  }
  return transaction(async (c) => {
    const tabs = Array.from(new Set(work.map((op) => op.tab))).sort();
    const state = new Map<string, { version: number; next: number }>();
    for (const tab of tabs) {
      const r = await c.query<{ version: string; next_row: number }>(
        `insert into crm_tabs (tab, headers, version) values ($1, $2, 1)
         on conflict (tab) do update set version = crm_tabs.version + 1, headers = excluded.headers
         returning version, next_row`,
        [tab, SHEET_HEADERS[tab]]
      );
      state.set(tab, { version: Number(r.rows[0].version), next: r.rows[0].next_row });
    }
    let affected = 0;
    for (const op of work) {
      const st = state.get(op.tab)!;
      if (op.kind === "update") {
        const headers = SHEET_HEADERS[op.tab];
        const cur = await c.query<{ cells: string[] }>("select cells from crm_rows where tab = $1 and row_number = $2", [op.tab, op.rowNumber]);
        if (cur.rowCount === 0) throw new Error(ROW_GONE);
        const cells = headers.map((_, i) => cur.rows[0].cells[i] ?? "");
        // Значения правее известных колонок (ручные пометки, приехавшие из таблицы) не теряем.
        cells.push(...cur.rows[0].cells.slice(headers.length));
        for (const [column, value] of Object.entries(op.changes)) cells[headers.indexOf(column)] = pgCell(value);
        await c.query("update crm_rows set cells = $3, ver = $4 where tab = $1 and row_number = $2", [op.tab, op.rowNumber, cells, st.version]);
        affected++;
      } else if (op.kind === "replace") {
        const r = await c.query("update crm_rows set cells = $3, ver = $4 where tab = $1 and row_number = $2", [op.tab, op.rowNumber, rowOf(op.tab, op.record), st.version]);
        if (r.rowCount === 0) throw new Error(ROW_GONE);
        affected++;
      } else if (op.kind === "append") {
        const rows = op.records.map((r) => ({ n: st.next++, c: rowOf(op.tab, r) }));
        await insertRows(c, op.tab, rows, st.version);
        affected += rows.length;
      }
    }
    for (const op of work) {
      const st = state.get(op.tab)!;
      if (op.kind === "delete") {
        const r = await c.query("delete from crm_rows where tab = $1 and row_number = any($2::int[])", [op.tab, op.rowNumbers.filter((n) => n >= 2)]);
        affected += r.rowCount ?? 0;
      } else if (op.kind === "clear") {
        const r = await c.query("delete from crm_rows where tab = $1", [op.tab]);
        affected += r.rowCount ?? 0;
      } else continue;
      await c.query("update crm_tabs set deleted_version = $2 where tab = $1", [op.tab, st.version]);
    }
    for (const [tab, st] of state) await c.query("update crm_tabs set next_row = $2 where tab = $1 and next_row < $2", [tab, st.next]);
    return affected;
  });
}

async function insertRows(c: PoolClient, tab: string, rows: { n: number; c: string[] }[], version: number): Promise<void> {
  const BATCH = 1000;
  for (let from = 0; from < rows.length; from += BATCH) {
    await c.query(
      `insert into crm_rows (tab, row_number, cells, ver)
       select $1, (e->>'n')::int, array(select x from jsonb_array_elements_text(e->'c') with ordinality as t(x, i) order by i), $3
       from jsonb_array_elements($2::jsonb) e`,
      [tab, JSON.stringify(rows.slice(from, from + BATCH)), version]
    );
  }
}

// --- Перенос из Google-таблицы --------------------------------------------------------

export interface ImportResult {
  tab: string;
  rows: number;
  cells: number;
  cleaned: number;
  mismatches: number;
  firstMismatch: string;
}

/**
 * Залить вкладку целиком такой, какой её отдал Google (номера строк сохраняются), одной транзакцией, и тут же прочитать
 * обратно и сверить ячейка в ячейку. Прежнее содержимое вкладки в базе заменяется.
 */
export async function pgImportTab(tab: string, table: SheetTable): Promise<ImportResult> {
  let cleaned = 0;
  let cellCount = 0;
  const rows = table.rows.map((r, i) => ({
    n: table.rowNumbers[i],
    c: r.map((v) => {
      const raw = v === null || v === undefined ? "" : String(v);
      const text = clean(raw);
      if (text !== raw) cleaned++;
      cellCount++;
      return text;
    }),
  }));
  await transaction(async (c) => {
    // Заливка — не правка человека: историю ею не засоряем.
    await c.query("alter table crm_rows disable trigger crm_rows_history");
    const v = await c.query<{ version: string }>(
      `insert into crm_tabs (tab, headers, version, deleted_version) values ($1, $2, 1, 1)
       on conflict (tab) do update set version = crm_tabs.version + 1, deleted_version = crm_tabs.version + 1, headers = excluded.headers
       returning version`,
      [tab, table.headers.map((h) => clean(String(h ?? "")))]
    );
    await c.query("delete from crm_rows where tab = $1", [tab]);
    await insertRows(c, tab, rows, Number(v.rows[0].version));
    await c.query("update crm_tabs set next_row = $2 where tab = $1", [tab, rows.reduce((m, r) => Math.max(m, r.n), 1) + 1]);
    await c.query("alter table crm_rows enable trigger crm_rows_history");
  });
  const back = await store().pool.query({ text: "select row_number, cells from crm_rows where tab = $1 order by row_number", values: [tab], rowMode: "array" });
  const got = new Map((back.rows as Row[]).map((r) => [r[0], r[1]]));
  let mismatches = Math.abs(got.size - rows.length);
  let firstMismatch = mismatches ? `строк ${got.size} вместо ${rows.length}` : "";
  for (const r of rows) {
    const g = got.get(r.n);
    const bad = !g || g.length !== r.c.length ? 0 : r.c.findIndex((x, i) => x !== g[i]);
    if (g && g.length === r.c.length && bad < 0) continue;
    mismatches++;
    if (!firstMismatch) firstMismatch = `строка ${r.n}, колонка ${bad + 1}`; // содержимое не печатаем: это данные клиентов
  }
  return { tab, rows: rows.length, cells: cellCount, cleaned, mismatches, firstMismatch };
}
