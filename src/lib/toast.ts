// Короткая строка «Сохранено» внизу экрана (02.12.2026, разбор интерфейса скиллом UI UX Pro Max).
//
// Формы пишут об успехе рядом с кнопкой. Но кнопка длинной формы часто за краем экрана, а на телефоне её
// закрывает клавиатура: человек нажал, ничего не увидел и жмёт второй раз. Строка внизу видна всегда.
//
// Звать напрямую почти не нужно: её показывает `<FormDone>` — и только когда его собственный текст не виден
// на экране. Напрямую — там, где сообщению негде стоять: `toast("Скопировано")`.
//
// Строку рисует `ToastHost` (один на весь сайт, стоит в `app/layout.tsx`). Модуль без React и без "use client".

export interface ToastMessage {
  text: string;
  /** good — получилось (по умолчанию), info — просто сообщение. */
  tone?: "good" | "info";
}

type Listener = (message: ToastMessage) => void;

// Слушатель в globalThis: компоненты и строка могут оказаться в разных кусках сборки (грабли 1.15-ter).
const store = globalThis as unknown as { __toastListener?: Listener | null };

export function attachToastHost(listener: Listener): () => void {
  store.__toastListener = listener;
  return () => {
    if (store.__toastListener === listener) store.__toastListener = null;
  };
}

/** Показать строку внизу экрана. Строки на странице нет — молча ничего: это подсказка, а не действие. */
export function toast(text: string, tone: ToastMessage["tone"] = "good"): void {
  const clean = text.trim();
  if (!clean) return;
  store.__toastListener?.({ text: clean, tone });
}

/** Сколько держать строку: короткую — 3,5 с, длинную — дольше, чтобы успели прочитать; не дольше 8 с. */
export function toastDuration(text: string): number {
  return Math.min(8000, Math.max(3500, 1500 + text.length * 55));
}

/** Слишком длинный текст в строке обрезается: подробности остаются в самой форме. */
export function toastText(text: string, limit = 140): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1).trimEnd()}…`;
}
