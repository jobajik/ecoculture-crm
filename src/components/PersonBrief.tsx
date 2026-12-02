import Link from "next/link";
import clsx from "clsx";
import type { PersonBriefData } from "@/lib/personBrief";

const TONE: Record<string, string> = {
  buy: "bg-status-good/10 text-status-good-ink",
  back: "bg-status-warning/15 text-status-warning-ink",
  hot: "bg-accent-soft text-accent",
  press: "bg-accent-soft text-accent",
  wake: "bg-surface-sunk text-ink-secondary",
  archive: "bg-surface-sunk text-ink-secondary",
  dead: "bg-status-critical/10 text-status-critical-ink",
};

/**
 * «Кто это и что с ним делать» — одинаковая сводка на карточке клиента и на карточке лида: группа и причина, что
 * делать, чей человек, привычка постоянника, совет ИИ. Без «use client»: рисует сервер. `other` — ссылка на вторую
 * карточку того же человека (у лида — карточка клиента, и наоборот).
 */
export default function PersonBrief({ brief, showOwner, other }: { brief: PersonBriefData; showOwner?: boolean; other?: { href: string; label: string } }) {
  const line = (label: string, text: string) => (
    <p className="text-sm break-words">
      <span className="text-ink-muted">{label} </span>
      {text}
    </p>
  );
  return (
    <section className="card mb-5" aria-label="Кто это и что делать">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className={clsx("inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[brief.priority])}>{brief.priorityLabel}</span>
        <span className="text-sm font-medium min-w-0 break-words">{brief.why}</span>
        <span className="text-sm text-ink-muted">{[brief.stateLabel, showOwner ? `ведёт: ${brief.owner}` : ""].filter(Boolean).join(" · ")}</span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 sm:ml-auto text-sm">
          {other && (
            <Link href={other.href} className="text-accent hover:underline whitespace-nowrap">
              {other.label}
            </Link>
          )}
          <Link href={`/clients/people?p=${brief.priority}`} className="text-accent hover:underline whitespace-nowrap">
            Вся группа
          </Link>
        </span>
      </div>
      <div className="mt-2 space-y-1">
        {line("Что делать:", brief.todo)}
        {brief.waitingText && line("Ждёт ответа:", brief.waitingText)}
        {brief.habit && line("Привычка:", brief.habit)}
        {brief.advice && line("Совет ИИ:", brief.advice)}
      </div>
    </section>
  );
}
