/**
 * Разбудить отправку накладных (`/api/waybill/run`) своей функцией — действие склада её не ждёт.
 *
 * На Vercel запрос, брошенный без ожидания, может не успеть уйти: функцию замораживают сразу после ответа. Поэтому
 * отдаём его `waitUntil` площадки (тот же, что в `@vercel/functions`, взят напрямую — без новой зависимости); нет его
 * (свой сервер, проверочная копия) — ждём сами, но не дольше полутора секунд: дальше работа идёт в той функции.
 */
export async function kickWaybills(origin: string, orderId = ""): Promise<void> {
  const secret = process.env.CRON_SECRET;
  if (!secret || !origin) return;
  const call = fetch(`${origin.replace(/\/+$/, "")}/api/waybill/run${orderId ? `?order=${encodeURIComponent(orderId)}` : ""}`, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(1500),
  }).then(
    () => undefined,
    () => undefined // оборвали сами — отправка идёт своей функцией
  );
  const ctx = (globalThis as unknown as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined>)[Symbol.for("@vercel/request-context")]?.get?.();
  if (ctx?.waitUntil) ctx.waitUntil(call);
  else if (ownServer()) void call; // свой сервер не замирает после ответа: запрос уйдёт и так, склад не ждёт
  else await call;
}

/**
 * Вернуться к накладным через `delayMs` (02.12.2026, владелец: «без права на задержку»): частичная отгрузка ждёт пять
 * минут тишины, неудачная отправка — своей паузы, а расписание у площадки раз в час. Проход сам говорит, когда будет
 * что делать (`again`), и маршрут будит себя этой функцией — цепочкой коротких шагов, пока есть чего ждать. Работает
 * только там, где у площадки есть `waitUntil` (функция живёт до минуты); нет его — ничего не делает, подберёт расписание.
 * На один экземпляр — одна цепочка: вторая отгрузка в те же минуты свою не заводит.
 */
const chain = globalThis as unknown as { __waybillChainUntil?: number };
export function kickWaybillsLater(origin: string, delayMs: number, hop: number): boolean {
  const secret = process.env.CRON_SECRET;
  const ctx = (globalThis as unknown as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined>)[Symbol.for("@vercel/request-context")]?.get?.();
  if (!secret || !origin || !(ctx?.waitUntil || ownServer())) return false;
  const now = Date.now();
  if (hop <= 1 && (chain.__waybillChainUntil ?? 0) > now) return false;
  chain.__waybillChainUntil = now + delayMs + 5000;
  const later = (
    new Promise((r) => setTimeout(r, delayMs))
      .then(() => fetch(`${origin.replace(/\/+$/, "")}/api/waybill/run?hop=${hop}`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(1500) }))
      .then(
        () => undefined,
        () => undefined
      )
  );
  if (ctx?.waitUntil) ctx.waitUntil(later);
  else void later;
  return true;
}

/** Свой сервер (`DATA_STORE=pg`): процесс живёт постоянно, отложенное дело доедет само. */
const ownServer = () => (process.env.DATA_STORE || "").trim().toLowerCase() === "pg";

export const siteOrigin = () => (process.env.NEXTAUTH_URL || "https://www.crm-ecoculture.kz").replace(/\/+$/, "");
