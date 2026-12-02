import { runWaybills } from "@/lib/waybillRunner";
import { kickWaybillsLater, siteOrigin } from "@/lib/waybillKick";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Отправка накладных клиентам после отгрузки (`waybillRunner.ts`). Зовут двое: действие склада сразу после отгрузки
 * (`kickWaybills`, с номером заявки) и расписание раз в час (`/api/bot/followup`). Если проходу есть чего ждать
 * (частичная отгрузка — пяти минут тишины, неудачная отправка — своей паузы), он будит себя сам через `again` секунд,
 * шагами не длиннее 50 секунд и не больше `MAX_HOPS` подряд (`kickWaybillsLater`). Только с секретом CRON_SECRET.
 */
const MAX_HOPS = 14;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Недостаточно прав", { status: 403 });
  }
  const url = new URL(request.url);
  const orderId = url.searchParams.get("order") || "";
  const hop = Number(url.searchParams.get("hop") || 0) || 0;
  const started = Date.now();
  try {
    const result = await runWaybills({ orderId });
    let chained = false;
    if (result.again !== undefined && hop < MAX_HOPS) {
      // Спим не дольше, чем живёт функция: минута минус уже потраченное, с запасом.
      const room = 55000 - (Date.now() - started);
      const delay = Math.max(1000, Math.min(result.again * 1000 + 2000, 50000, room));
      chained = kickWaybillsLater(siteOrigin(), delay, hop + 1);
    }
    return Response.json({ ok: true, hop, chained, ...result });
  } catch (err) {
    return Response.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
