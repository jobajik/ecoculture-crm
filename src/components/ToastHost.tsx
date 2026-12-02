"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { attachToastHost, toastDuration, toastText, type ToastMessage } from "@/lib/toast";
import Icon from "./Icon";

/**
 * Строка «Сохранено» внизу экрана — одна на весь сайт. Показывается через `toast()` из `src/lib/toast.ts`
 * (обычно её зовёт `<FormDone>`).
 *
 * Что здесь важно не сломать:
 * - строка одна: новое сообщение заменяет прежнее, стопка из пяти «Сохранено» никому не нужна;
 * - она ничего не перехватывает (`pointer-events-none`), кроме собственной кнопки закрытия;
 * - стоит НАД полоской «Сохранить» (`SaveBar`), а не поверх неё;
 * - `role="status"`: программа чтения с экрана произносит её, не перебивая человека;
 * - курсор над строкой — она не исчезает, пока её читают.
 */
export default function ToastHost() {
  const [message, setMessage] = useState<(ToastMessage & { key: number }) | null>(null);
  const timer = useRef<number | null>(null);
  const hover = useRef(false);

  const arm = (text: string) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(function tick() {
      if (hover.current) {
        timer.current = window.setTimeout(tick, 1000);
        return;
      }
      setMessage(null);
    }, toastDuration(text));
  };

  useEffect(
    () =>
      attachToastHost((next) => {
        setMessage({ ...next, key: Date.now() });
        arm(next.text);
      }),
    []
  );

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    []
  );

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 lg:left-[248px] bottom-20 z-[90] flex justify-center px-3 pointer-events-none no-print"
    >
      {message && (
        <div
          key={message.key}
          onMouseEnter={() => (hover.current = true)}
          onMouseLeave={() => (hover.current = false)}
          className="toast-in pointer-events-auto flex items-start gap-2 max-w-md rounded-xl bg-ink-primary text-white text-sm pl-3 pr-1.5 py-2"
        >
          <Icon
            name={message.tone === "info" ? "note" : "check"}
            className={clsx("w-4 h-4 mt-0.5 shrink-0", message.tone === "info" ? "text-white/70" : "text-[#7be0a1]")}
          />
          <span className="min-w-0 break-words">{toastText(message.text)}</span>
          <button
            type="button"
            aria-label="Закрыть сообщение"
            onClick={() => setMessage(null)}
            className="shrink-0 rounded-md p-1 text-white/70 hover:text-white"
          >
            <Icon name="close" className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
