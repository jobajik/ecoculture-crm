import clsx from "clsx";

/**
 * Сообщение об ошибке формы — один вид на весь сайт (02.12.2026, разбор интерфейса скиллом UI UX Pro Max).
 *
 * До этого один и тот же красный блок был набран руками в двух десятках форм. Здесь он один, и с двумя вещами,
 * которых в ручных копиях не было:
 * - `role="alert"`: программа чтения с экрана произносит ошибку сразу, как она появилась;
 * - текст тёмно-красным (`status.critical-ink`): на розовой подложке яркий красный не дотягивал до нормы контраста.
 *
 * Пустое сообщение ничего не рисует, поэтому писать можно просто `<FormError>{error}</FormError>`.
 */
export function FormError({ children, className }: { children: React.ReactNode; className?: string }) {
  if (children === null || children === undefined || children === false || children === "") return null;
  return (
    <div role="alert" className={clsx("text-sm text-status-critical-ink bg-status-critical/10 rounded-lg px-3 py-2", className)}>
      {children}
    </div>
  );
}
