import { loadCallerData } from "@/lib/baseCallerRunner";
import { SHEET_HEADERS } from "@/lib/constants";
import { pgMode, prefetchTables } from "@/lib/sheets";
import { listOrdersWithItems } from "@/lib/repo/orders";

export const dynamic = "force-dynamic";

/**
 * Прогрев после запуска (свой сервер): вкладки — в память, заявки и «база» — собраны. Без него первый человек после
 * обновления ждал 3–4 секунды. Зовёт `release.sh` ДО того, как считать выкладку законченной. Только с CRON_SECRET.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Недостаточно прав", { status: 403 });
  if (!pgMode()) return Response.json({ ok: true, skipped: "данные в таблице" });
  const t0 = Date.now();
  await prefetchTables(Object.keys(SHEET_HEADERS));
  const [orders, data] = await Promise.all([listOrdersWithItems(), loadCallerData()]);
  return Response.json({ ok: true, ms: Date.now() - t0, orders: orders.length, people: data.base.entries.length });
}
