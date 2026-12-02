import { redirect } from "next/navigation";

/**
 * Вкладки «Клиенты → Сегодня» больше нет (02.12.2026, владелец: «абсолютно ненужная штука»). Адрес оставлен ради
 * закладок и ссылок в старых сообщениях: он открывает «Людей» с теми же параметрами отбора.
 */
export default function Page({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const m = typeof searchParams.m === "string" ? searchParams.m : "";
  redirect(m ? `/clients/people?m=${encodeURIComponent(m)}` : "/clients/people");
}
