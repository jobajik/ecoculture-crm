// Какие поля подсветить, когда форма ответила ошибкой (02.12.2026, разбор интерфейса скиллом UI UX Pro Max).
//
// Ошибка у форм — одна строка под формой: «Заполните обязательные поля». Какое именно поле пустое, человек
// искал глазами. Здесь правило, по которому `FormError` находит такие поля сам, без правки каждой формы:
// обязательное поле — у которого стоит `required` или подпись кончается звёздочкой («Сорт *»), и оно ПУСТОЕ.
//
// Правило намеренно узкое. Отказ сервера («в партии осталось 200 стеблей») про заполненные поля, и красить
// по нему нечего: подсветка не того поля хуже, чем никакой.

export interface FieldFacts {
  /** У поля стоит required или aria-required. */
  required: boolean;
  /** Текст подписи поля, если она есть. */
  label: string;
  /** Значение поля как строка. */
  value: string;
  /** Поле выключено или только для чтения — человек его заполнить не может. */
  locked: boolean;
  /** checkbox, radio, file, hidden, кнопки — «пусто» для них не значит «забыли». */
  kind: string;
}

const SKIP_KINDS = new Set(["checkbox", "radio", "file", "hidden", "button", "submit", "reset", "range", "color"]);

/** Подпись помечена как обязательная: «Сорт *», «Клиент *». Звёздочка в середине («5 * 2») не в счёт. */
export function labelMarksRequired(label: string): boolean {
  return /\*\s*$/.test(label.trim());
}

/** Поле обязательное, доступное и пустое — его и подсвечиваем. */
export function isMissingRequired(field: FieldFacts): boolean {
  if (field.locked) return false;
  if (SKIP_KINDS.has(field.kind)) return false;
  if (!field.required && !labelMarksRequired(field.label)) return false;
  return field.value.trim() === "";
}
