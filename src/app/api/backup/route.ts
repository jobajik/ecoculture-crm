import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { createBackup } from "@/lib/backup";
import { pgMode } from "@/lib/pgTables";
import { ROLES } from "@/lib/constants";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Ночная резервная копия таблицы. Вызывается двумя способами:
 *   — по расписанию Vercel (заголовок с секретом CRON_SECRET);
 *   — вручную администратором из браузера.
 *
 * Секрет обязателен для машинного вызова: адрес запускает создание файла, и
 * оставлять его открытым нельзя — любой прохожий мог бы наплодить копий.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  const fromCron = Boolean(secret) && auth === `Bearer ${secret}`;

  if (!fromCron) {
    const session = await getServerSession(authOptions);
    if (session?.user?.role !== ROLES.ADMIN) {
      return new Response("Недостаточно прав", { status: 403 });
    }
  }

  try {
    const result = await createBackup(new Date(), () => {}, { retries: 2, retryPauseMs: 4000 });
    // Данные на своём сервере: зарплата и теплица — вторым файлом (в основную копию они не идут). Не вышло — основная
    // копия всё равно сделана, причина видна в ответе и в журнале расписаний.
    let payroll = "";
    if (pgMode()) {
      payroll = await createBackup(new Date(), () => {}, { retries: 2, retryPauseMs: 4000, payroll: true }).then(
        (r) => `${r.tabs} вкл., ${r.rows} строк`,
        (e) => `не сделана: ${e instanceof Error ? e.message : e}`
      );
    }
    return Response.json({
      ok: true,
      payroll,
      title: result.title,
      url: result.url,
      tabs: result.tabs,
      rows: result.rows,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
