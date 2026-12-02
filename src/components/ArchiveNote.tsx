import Link from "next/link";

/**
 * Строка над страницами «Архива» раздела «Клиенты» (доска лидов, решения ИИ, обзвон): страница работает как раньше,
 * но ежедневная работа ушла в «Сегодня» и «Люди» (02.12.2026). Показывается тем, у кого эти страницы в архиве, —
 * менеджеру, РОПу и владельцу; Земфире доска остаётся рабочей.
 */
export function ArchiveNote({ role }: { role?: string | null }) {
  if (role !== "manager" && role !== "sales_head" && role !== "admin") return null;
  return (
    <p className="mb-4 rounded-lg border border-line-hairline bg-surface-plane px-3 py-2 text-sm text-ink-muted">
      Это архив: страница работает, но очередь на день теперь в{" "}
      <Link href="/clients/today" className="text-accent underline-offset-2 hover:underline">
        «Сегодня»
      </Link>
      , а все люди по группам в{" "}
      <Link href="/clients/people" className="text-accent underline-offset-2 hover:underline">
        «Людях»
      </Link>
      .
    </p>
  );
}
