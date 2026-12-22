import { AsyncLocalStorage } from "node:async_hooks";
import { pgAdvisoryLock, pgMode } from "./pgTables";

/**
 * «Прочитал — посчитал — записал» без чужих рук посередине (22.12.2026, вечер перед переездом на свой сервер).
 *
 * `commitAtomic` записывает целиком или никак и не даёт двоим писать одну вкладку разом — но чтение, по которому посчитано
 * новое число, было РАНЬШЕ и в этот замок не входило. Двое прочитали остаток 100, каждый записал «100 − 60», и одна
 * отгрузка пропала. `check-data-lock` показал это на базе: из 30 оплат разом в итог попали 11, десять повторов одного
 * уведомления Kaspi провели десять платежей, из десяти отгрузок одной партии остаток уменьшила одна. В Google-таблице
 * было так же; там это лечили сверкой задним числом (`repairLostPayments`).
 *
 * Правила:
 * - оборачивать операцию, которая пишет число или отметку, посчитанные из прочитанного: партии, отгруженное, оплаты;
 * - замок один на всё: разные имена в разном порядке — это взаимная блокировка. Операции короткие (десятки мс), поэтому
 *   внутри НЕЛЬЗЯ ходить в сеть (WhatsApp, Kaspi, ИИ) и ждать;
 * - читать внутри замка: проверка до него ничего не гарантирует;
 * - вложенный вызов не ждёт сам себя;
 * - замок стоит в базе: скрипт на сервере (`run.sh`) и сайт друг друга тоже ждут;
 * - на Google-таблице замка нет — всё как раньше.
 */
const held = new AsyncLocalStorage<{ active: boolean }>();
/** Дольше столько в очереди не стоят: лучше внятный отказ, чем вечное «Сохраняю…». */
const WAIT_MS = 25_000;
export const LOCK_BUSY = "Сервер занят другой записью. Ничего не сохранено, попробуйте ещё раз через минуту.";

// Очередь — одна на процесс (страницы и действия Next.js собирает разными слоями, у каждого своя копия модуля).
const holder = globalThis as unknown as { __crmLockTail?: Promise<void> };

export async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (!pgMode() || held.getStore()?.active) return work();
  const before = holder.__crmLockTail ?? Promise.resolve();
  let done!: () => void;
  const mine = new Promise<void>((r) => (done = r));
  // Следующий ждёт и меня, и всех до меня — даже если я ушёл из очереди по времени.
  holder.__crmLockTail = before.then(() => mine);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const turn = await Promise.race([before.then(() => true), new Promise<boolean>((r) => (timer = setTimeout(() => r(false), WAIT_MS)))]);
    if (!turn) throw new Error(LOCK_BUSY);
    const release = await pgAdvisoryLock(WAIT_MS, LOCK_BUSY);
    const ticket = { active: true };
    try {
      return await held.run(ticket, work);
    } finally {
      ticket.active = false; // то, что операция оставила работать после себя, замком уже не прикрыто
      await release();
    }
  } finally {
    clearTimeout(timer);
    done();
  }
}
