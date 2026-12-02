import type { ReactNode } from "react";
import Hint from "@/components/Hint";

/**
 * Общие кирпичи страницы «Цифры за период»: одни и те же плитки, строка редких цифр, «Главное за период» и таблицы на
 * всех четырёх видах (цветок и склад, продажи, деньги, теплицы). Без "use client".
 */
export const TD = "px-2.5 sm:px-3 py-2";
export const TDN = "px-2 sm:px-2.5 py-2 text-right tabular-nums whitespace-nowrap";
export const TH = "px-2.5 sm:px-3 py-2 font-medium text-left";
export const THN = "px-2 sm:px-2.5 py-2 font-medium text-right";
export const TROW = "border-b border-line-hairline last:border-0";
export const TTOT = "border-t border-line-hairline bg-surface-plane/60 font-semibold";
/** Изменение к прошлому периоду — с ноутбука и шире: на телефоне важнее сами цифры. */
export const WIDE = "hidden lg:table-cell";
export const THEAD = "border-b border-line-hairline bg-surface-plane/60 text-xs text-ink-muted";

export const nf = (n: number) => Math.round(n).toLocaleString("ru-RU");
export const mln = (n: number) => (Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} млн ₸` : `${nf(n)} ₸`);
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
export const delta = (now: number, prev: number) => {
  if (!prev) return "";
  const d = Math.round(((now - prev) / prev) * 100);
  return `${d >= 0 ? "+" : ""}${d}%`;
};
export const deltaHint = (now: number, prev: number, what = "к прошлому периоду") => (prev ? `${delta(now, prev)} ${what}` : "");

/** Блок страницы. `fold` — свёрнут по умолчанию (третий уровень: подробности, в которые ходят по делу); `summary` — что видно в свёрнутом виде. */
export function Card({ title, hint, children, right, fold, summary }: { title: string; hint?: string; children: ReactNode; right?: ReactNode; fold?: boolean; summary?: ReactNode }) {
  if (fold) {
    return (
      <details className="card !p-0 overflow-hidden [&[open]>summary_.chev]:rotate-90 [&[open]>summary]:border-b">
        <summary className="flex items-center gap-2 px-4 sm:px-5 py-3 border-line-hairline cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden hover:bg-surface-plane/50">
          <span className="chev text-ink-muted text-xs transition-transform">▸</span>
          <h2 className="text-[14px] leading-5 font-semibold">{title}</h2>
          {summary && <span className="ml-auto text-xs text-ink-muted text-right truncate">{summary}</span>}
        </summary>
        {hint && <div className="px-4 sm:px-5 pt-3 text-xs text-ink-muted">{hint}</div>}
        {children}
      </details>
    );
  }
  return (
    <div className="card !p-0 overflow-hidden">
      <div className="flex items-center gap-2 px-4 sm:px-5 py-3 border-b border-line-hairline">
        <h2 className="text-[14px] leading-5 font-semibold">{title}</h2>
        {hint && <Hint>{hint}</Hint>}
        {right && <span className="ml-auto text-xs text-ink-muted">{right}</span>}
      </div>
      {children}
    </div>
  );
}

export type Insight = { level: "good" | "warn" | "bad" | "info"; text: string };

export function Insights({ items }: { items: Insight[] }) {
  if (!items.length) return null;
  const dot = (level: string) => (level === "bad" ? "bg-status-critical" : level === "warn" ? "bg-status-warning" : level === "good" ? "bg-status-good" : "bg-accent");
  const li = (x: Insight, i: number) => (
    <li key={i} className="flex gap-2">
      <span className={`mt-1.5 w-2 h-2 rounded-full flex-none ${dot(x.level)}`} />
      <span className="text-ink-secondary">{x.text}</span>
    </li>
  );
  // Сначала то, что требует решения, потом хорошее и справочное; на виду — четыре строки.
  const order = { bad: 0, warn: 1, good: 2, info: 3 } as Record<string, number>;
  const sorted = [...items].sort((a, b) => (a.level === "info" ? -1 : b.level === "info" ? 1 : order[a.level] - order[b.level]));
  const head = sorted.slice(0, 4);
  const rest = sorted.slice(4);
  return (
    <div className="card mb-5">
      <div className="text-xs font-semibold uppercase tracking-wide text-ink-muted mb-2">Главное за период</div>
      <ul className="space-y-1.5 text-sm">{head.map(li)}</ul>
      {rest.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer select-none text-accent text-[13px]">ещё {rest.length}</summary>
          <ul className="space-y-1.5 mt-2">{rest.map(li)}</ul>
        </details>
      )}
    </div>
  );
}

/** Вторая линия цифр под плитками: то, что нужно реже, — одной строкой, без четырёх лишних плиток. */
export function FactsLine({ facts }: { facts: { label: string; value: string; note?: string }[] }) {
  return (
    <div className="card !py-2.5 mb-5 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-2 text-[13px]">
      {facts.map((f) => (
        <div key={f.label} className="min-w-0">
          <span className="text-ink-muted">{f.label}</span> <span className="font-semibold tabular-nums whitespace-nowrap">{f.value}</span>
          {f.note && <span className="text-ink-muted text-xs"> · {f.note}</span>}
        </div>
      ))}
    </div>
  );
}

/** Простая таблица «название и числа» для свёрнутых блоков. */
export function SmallTable({ head, rows, empty, min, boldRows = 0 }: { head: string[]; rows: string[][]; empty?: string; min?: number; boldRows?: number }) {
  return (
    <div className="table-scroll">
      <table className="w-full text-[13px]" style={min ? { minWidth: min } : undefined}>
        <thead>
          <tr className={THEAD}>
            {head.map((h, i) => (
              <th key={h} className={i === 0 ? TH : THN}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className={`${TROW} ${ri < boldRows ? "font-semibold" : ""}`}>
              {row.map((c, i) => (
                <td key={i} className={i === 0 ? TD : TDN}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
          {!rows.length && empty && (
            <tr>
              <td className={`${TD} text-ink-muted`} colSpan={head.length}>
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
