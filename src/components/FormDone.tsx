"use client";

import { useEffect, useRef } from "react";
import clsx from "clsx";
import { toast } from "@/lib/toast";

/**
 * Сообщение «получилось» у формы — один вид на весь сайт, пара к `<FormError>`.
 *
 * Текст остаётся в форме (в нём бывают подробности: сколько списано, с каких партий), но если в момент
 * появления он НЕ виден на экране — за краем, под клавиатурой телефона, — то же самое показывается строкой
 * внизу экрана (`toast`). Виден — строка не нужна: два одинаковых сообщения сразу были бы шумом.
 *
 * Пустое сообщение ничего не рисует: `<FormDone>{saved}</FormDone>`.
 * `inline` — для короткой отметки рядом с кнопкой (без подложки).
 */
export function FormDone({
  children,
  className,
  inline = false,
}: {
  children: React.ReactNode;
  className?: string;
  inline?: boolean;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const empty = children === null || children === undefined || children === false || children === "";
  // Строка внизу — только для простого текста и только при появлении или смене текста.
  const text = typeof children === "string" || typeof children === "number" ? String(children) : "";

  useEffect(() => {
    if (empty) return;
    const el = ref.current;
    if (!el) return;
    const said = text || el.textContent || "";
    if (!said.trim()) return;
    const box = el.getBoundingClientRect();
    const height = window.innerHeight || document.documentElement.clientHeight;
    // Сверху ~70 px занято прилипшей шапкой страницы: текст под ней тоже «не виден».
    const visible = box.height > 0 && box.top >= 70 && box.bottom <= height;
    if (!visible) toast(said);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty, text]);

  if (empty) return null;
  if (inline) {
    return (
      <span ref={ref as React.RefObject<HTMLSpanElement>} role="status" className={clsx("text-sm text-status-good-ink", className)}>
        {children}
      </span>
    );
  }
  return (
    <div
      ref={ref as React.RefObject<HTMLDivElement>}
      role="status"
      className={clsx("text-sm text-status-good-ink bg-status-good/10 rounded-lg px-3 py-2", className)}
    >
      {children}
    </div>
  );
}
