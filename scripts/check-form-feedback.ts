/**
 * Обратная связь форм: какие поля подсвечиваются при ошибке и как ведёт себя строка «Сохранено».
 * Запуск: npx tsx scripts/check-form-feedback.ts
 *
 * Стережёт обе стороны: подсветим мало — человек снова ищет пустое поле глазами; подсветим лишнее —
 * красная рамка встанет на заполненном поле, и ей перестанут верить.
 */
import { isMissingRequired, labelMarksRequired, type FieldFacts } from "../src/lib/invalidFields";
import { toastDuration, toastText } from "../src/lib/toast";

let failed = 0;
function check(name: string, ok: boolean) {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failed += 1;
    console.log(`  ✗ ${name}`);
  }
}

const field = (over: Partial<FieldFacts>): FieldFacts => ({ required: false, label: "", value: "", locked: false, kind: "text", ...over });

console.log("\nПодпись со звёздочкой");
check("«Сорт *» — обязательное", labelMarksRequired("Сорт *"));
check("«Клиент *» с пробелами в конце", labelMarksRequired("Клиент *  "));
check("«Количество, шт *»", labelMarksRequired("Количество, шт *"));
check("«Телефон» — нет", !labelMarksRequired("Телефон"));
check("звёздочка в середине — нет", !labelMarksRequired("Цена * количество"));
check("пустая подпись — нет", !labelMarksRequired(""));

console.log("\nЧто подсвечиваем");
check("пустое поле с required", isMissingRequired(field({ required: true })));
check("пустое поле со звёздочкой в подписи", isMissingRequired(field({ label: "Сорт *" })));
check("поле из одних пробелов — пустое", isMissingRequired(field({ label: "Причина *", value: "   " })));
check("пустой select", isMissingRequired(field({ label: "Роль *", kind: "select" })));

console.log("\nЧто не трогаем");
check("заполненное обязательное", !isMissingRequired(field({ required: true, value: "Altaj" })));
check("пустое необязательное", !isMissingRequired(field({ label: "Комментарий" })));
check("выключенное поле", !isMissingRequired(field({ required: true, locked: true })));
check("галочка", !isMissingRequired(field({ required: true, kind: "checkbox" })));
check("файл", !isMissingRequired(field({ required: true, kind: "file" })));
check("скрытое поле", !isMissingRequired(field({ required: true, kind: "hidden" })));
check("ноль — это значение", !isMissingRequired(field({ label: "Количество, шт *", value: "0" })));

console.log("\nСтрока внизу экрана");
check("короткая держится 3,5 с", toastDuration("Сохранено") === 3500);
check("длинная держится дольше", toastDuration("Списано 300 шт. с трёх партий: срезка 24.11, 25.11 и 26.11") > 3500);
check("но не дольше 8 с", toastDuration("я".repeat(500)) === 8000);
check("короткий текст не режется", toastText("Сохранено") === "Сохранено");
check("переносы строк склеены", toastText("Отгружено\n  310 шт.") === "Отгружено 310 шт.");
const cut = toastText("я".repeat(300));
check("длинный обрезан до 140 знаков с многоточием", cut.length === 140 && cut.endsWith("…"));

console.log(failed === 0 ? "\nВсе проверки прошли" : `\nНе прошло: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
