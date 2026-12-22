import { digestResultText } from "@/lib/morningDigestRunner";
import { buildZemfiraReport, recordZemfiraRun, sendZemfiraReport } from "@/lib/zemfiraDayRunner";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Вечерний отчёт по чату Земфиры — 20:00 по Алматы (`vercel.json`, на своём сервере `cron.crm`). Только с CRON_SECRET.
 * `?preview=1` — вернуть текст, никому не отправляя; `&now=1` — не закончившиеся сутки, а то, что накопилось сейчас.
 * Правила — `src/lib/zemfiraDay.ts`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Недостаточно прав", { status: 403 });
  }
  const q = new URL(request.url).searchParams;
  const closed = q.get("now") !== "1";
  if (q.get("preview") === "1") {
    return new Response((await buildZemfiraReport(closed)).join("\n\n=====\n\n"), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const source = /vercel-cron/i.test(request.headers.get("user-agent") || "") ? "расписание" : "вручную";
  try {
    const result = await sendZemfiraReport(closed);
    await recordZemfiraRun(source, digestResultText(result));
    return Response.json({ ok: true, sent: result.sent.length, failed: result.failed.length, note: result.note });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await recordZemfiraRun(source, `ошибка: ${message}`);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
