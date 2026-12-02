"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { attachConfirmHost, type ConfirmRequest } from "@/lib/confirm";

/**
 * Окно подтверждения — одно на весь сайт. Вызывается через `confirmDialog()` из `src/lib/confirm.ts`.
 *
 * Что здесь важно не сломать:
 * - курсор при открытии стоит на «Отмена»: Enter по привычке не должен удалять платёж;
 * - Escape и нажатие мимо окна — отказ;
 * - Tab ходит только между двумя кнопками окна, страница под ним недоступна;
 * - после закрытия курсор возвращается туда, откуда окно открыли;
 * - пришёл второй вопрос, пока открыт первый, — первый считается отказом (молча согласиться нельзя).
 */
export default function ConfirmHost() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const current = useRef<ConfirmRequest | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  const close = useCallback((ok: boolean) => {
    const active = current.current;
    if (!active) return;
    current.current = null;
    setRequest(null);
    active.resolve(ok);
    const back = opener.current;
    opener.current = null;
    // Возвращаем курсор после того, как окно исчезнет из разметки.
    if (back && document.contains(back)) window.setTimeout(() => back.focus(), 0);
  }, []);

  useEffect(
    () =>
      attachConfirmHost((next) => {
        if (current.current) current.current.resolve(false);
        else opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        current.current = next;
        setRequest(next);
      }),
    []
  );

  // Ушли со страницы с открытым окном — это отказ, а не повисший вопрос.
  useEffect(
    () => () => {
      if (current.current) current.current.resolve(false);
      current.current = null;
    },
    []
  );

  useEffect(() => {
    if (!request) return;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close(false);
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        const onConfirm = document.activeElement === confirmRef.current;
        (onConfirm ? cancelRef.current : confirmRef.current)?.focus();
      }
    };
    // capture: окно закрывается раньше, чем Escape дойдёт до боковой карточки или поиска под ним.
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [request, close]);

  if (!request) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center no-print">
      <div className="absolute inset-0 bg-ink-primary/40" onClick={() => close(false)} aria-hidden="true" />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={request.text ? "confirm-text" : undefined}
        className="relative w-full sm:max-w-md bg-surface border border-line-hairline rounded-t-2xl sm:rounded-xl p-5 sm:p-6 m-0 sm:m-4"
      >
        <h2 id="confirm-title" className="text-base font-bold text-ink-primary">
          {request.title}
        </h2>
        {request.text && (
          <p id="confirm-text" className="mt-2 text-sm text-ink-secondary">
            {request.text}
          </p>
        )}
        <div className="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button ref={cancelRef} type="button" className="btn-secondary" onClick={() => close(false)}>
            {request.cancelLabel ?? "Отмена"}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={clsx(request.danger ? "btn-danger" : "btn-primary")}
            onClick={() => close(true)}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
