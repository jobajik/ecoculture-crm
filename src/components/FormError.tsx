"use client";

import { useEffect, useRef } from "react";
import clsx from "clsx";
import { isMissingRequired } from "@/lib/invalidFields";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function labelOf(field: Field): string {
  const wrap = field.closest("label");
  const own = wrap?.querySelector(".label")?.textContent;
  if (own) return own;
  if (field.id) {
    const linked = document.querySelector(`label[for="${CSS.escape(field.id)}"]`)?.textContent;
    if (linked) return linked;
  }
  return field.getAttribute("aria-label") ?? "";
}

/**
 * Сообщение об ошибке формы — один вид на весь сайт (02.12.2026, разбор интерфейса скиллом UI UX Pro Max).
 *
 * - `role="alert"`: программа чтения с экрана произносит ошибку сразу, как она появилась;
 * - текст тёмно-красным (`status.critical-ink`): на розовой подложке яркий красный не дотягивал до нормы контраста;
 * - появилась ошибка — пустые ОБЯЗАТЕЛЬНЫЕ поля этой формы получают красную рамку (`aria-invalid`), и первое
 *   из них показывается на экране. Правило — `src/lib/invalidFields.ts`. Рамка снимается, как только в поле
 *   начали писать, и вся — когда ошибка ушла. Заполненные поля не красятся: отказ сервера про них ничего не говорит;
 * - ошибка за краем экрана сама прокручивается в видимую область: иначе человек жмёт кнопку и не видит ответа.
 *
 * Пустое сообщение ничего не рисует, поэтому писать можно просто `<FormError>{error}</FormError>`.
 */
export function FormError({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const empty = children === null || children === undefined || children === false || children === "";
  const text = typeof children === "string" ? children : "";

  useEffect(() => {
    if (empty) return;
    const el = ref.current;
    if (!el) return;
    const scope = el.closest("form, [data-form]") ?? el.closest(".card") ?? el.parentElement;
    if (!scope) return;

    const marked: Field[] = [];
    const fields = scope.querySelectorAll<Field>("input, select, textarea");
    fields.forEach((field) => {
      // Чужую отметку (например, неполный номер в PhoneInput) не трогаем.
      if (field.getAttribute("aria-invalid") === "true") return;
      const missing = isMissingRequired({
        required: field.required || field.getAttribute("aria-required") === "true",
        label: labelOf(field),
        value: field.value ?? "",
        locked: field.disabled || (field as HTMLInputElement).readOnly === true,
        kind: field instanceof HTMLInputElement ? field.type : field.tagName.toLowerCase(),
      });
      if (!missing) return;
      field.setAttribute("aria-invalid", "true");
      marked.push(field);
    });

    const clear = (event: Event) => {
      const target = event.target as Field;
      if (marked.includes(target)) target.removeAttribute("aria-invalid");
    };
    scope.addEventListener("input", clear);
    scope.addEventListener("change", clear);

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const show = (node: Element) => {
      // Видно целиком и не под шапкой страницы (она прилипает сверху, ~70 px) — не двигаем ничего.
      const box = node.getBoundingClientRect();
      const height = window.innerHeight || document.documentElement.clientHeight;
      if (box.top >= 80 && box.bottom <= height - 16) return;
      node.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    };
    // Есть пустое поле — показываем его, иначе само сообщение.
    show(marked[0] ?? el);

    return () => {
      scope.removeEventListener("input", clear);
      scope.removeEventListener("change", clear);
      marked.forEach((field) => field.removeAttribute("aria-invalid"));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empty, text]);

  if (empty) return null;
  return (
    <div ref={ref} role="alert" className={clsx("text-sm text-status-critical-ink bg-status-critical/10 rounded-lg px-3 py-2", className)}>
      {children}
    </div>
  );
}
