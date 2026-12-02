// Своё окно подтверждения вместо системного `window.confirm` (02.12.2026, разбор интерфейса скиллом UI UX Pro Max).
//
// Системное окно браузера выглядит чужим, на телефоне его кнопки «ОК / Отмена» нажимают не глядя, и по ним не
// видно, ЧТО именно случится. Здесь кнопка называет действие («Удалить платёж», «Остановить рассылку»), опасное
// действие — красным, а курсор по умолчанию стоит на безопасной кнопке.
//
// Пользоваться так же, как раньше, только через await:
//   if (!(await confirmDialog({ title: "Удалить это списание?", confirmLabel: "Удалить", danger: true }))) return;
//
// Окно рисует `ConfirmHost` (один на весь сайт, стоит в `app/layout.tsx`). Этот модуль — только очередь между
// вызовом и окном; он без React и без "use client", чтобы его можно было звать из любого клиентского кода.

export interface ConfirmOptions {
  /** Вопрос одной строкой: что произойдёт. */
  title: string;
  /** Необязательное пояснение: последствия, которых не видно из вопроса. */
  text?: string;
  /** Подпись кнопки согласия — глагол действия, а не «ОК». */
  confirmLabel: string;
  /** Подпись кнопки отказа. По умолчанию «Отмена». */
  cancelLabel?: string;
  /** Действие нельзя отменить (удаление, остановка) — кнопка согласия красная. */
  danger?: boolean;
}

export interface ConfirmRequest extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

type Listener = (request: ConfirmRequest) => void;

// Одна точка на вкладку: компоненты и окно могут оказаться в разных кусках сборки со своими копиями модуля
// (та же история, что с памятью чтений — грабли 1.15-ter), поэтому слушатель лежит в globalThis.
const store = globalThis as unknown as { __confirmListener?: Listener | null };

/** Окно подключается при появлении на странице и отключается при уходе. */
export function attachConfirmHost(listener: Listener): () => void {
  store.__confirmListener = listener;
  return () => {
    if (store.__confirmListener === listener) store.__confirmListener = null;
  };
}

/**
 * Спросить человека. true — согласился, false — отказался, закрыл окно или нажал Escape.
 * Если окна на странице почему-то нет, спрашиваем системным — молча выполнить опасное действие нельзя.
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const listener = store.__confirmListener;
    if (!listener) {
      const text = options.text ? `${options.title}\n\n${options.text}` : options.title;
      resolve(typeof window !== "undefined" ? window.confirm(text) : false);
      return;
    }
    listener({ ...options, resolve });
  });
}
