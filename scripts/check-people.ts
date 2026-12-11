// Проверка «Клиенты → Люди»: поиск человека и сводка «кто это и что делать». Запуск: npx tsx scripts/check-people.ts
import { matchesPerson } from "../src/lib/peopleSearch";
import { briefFromEntry } from "../src/lib/personBrief";
import { clientsTabsFor } from "../src/app/clients/tabs";
import { canOpen } from "../src/lib/access";
import type { BaseEntry } from "../src/lib/baseClass";

let failed = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed += 1;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `\n    получили: ${JSON.stringify(got)}\n    ждали:    ${JSON.stringify(want)}`}`);
}

console.log("\n— Поиск —");
const p = { name: "ТОО «Цветы 24»", city: "Каскелен", phone: "+77015552030", ownerName: "Ильяс" };
check("пустой запрос подходит всем", matchesPerson(p, "  "), true);
check("по части имени, без регистра", matchesPerson(p, "цветы"), true);
check("кавычки и ТОО не мешают", matchesPerson(p, "тоо цветы 24"), true);
check("по городу", matchesPerson(p, "каскел"), true);
check("по менеджеру", matchesPerson(p, "ильяс"), true);
check("все слова обязаны найтись", matchesPerson(p, "цветы астана"), false);
check("телефон с плюсом и пробелами", matchesPerson(p, "+7 701 555 20 30"), true);
check("телефон с восьмёрки", matchesPerson(p, "87015552030"), true);
check("хвост номера", matchesPerson(p, "2030"), true);
check("две цифры номер не ищут, но имя «24» находят", matchesPerson(p, "24"), true);
check("две цифры, которых нет в имени, не находят", matchesPerson(p, "55"), false);
check("чужой номер не находится", matchesPerson(p, "7770001122"), false);
check("ё и е — одно", matchesPerson({ ...p, name: "Алёна Цветы" }, "алена"), true);
check("имя и хвост номера вместе", matchesPerson(p, "цветы 2030"), true);

console.log("\n— Сводка —");
const e = { key: "k", priority: "back", priorityWhy: "покупал, не заказывает 43 дн.", cls: "cooling", waiting: true, lastInText: "Есть Алтай?", clientIds: ["C1"], leadIds: ["L1"] } as unknown as BaseEntry;
const b = briefFromEntry(e, { owner: "Ильяс", habit: "Берёт раз в 7 дн." });
check("группа, причина и что делать", [b.priorityLabel, b.why, b.todo], ["Вернуть", "покупал, не заказывает 43 дн.", "позвонить лично"]);
check("состояние и хозяин", [b.stateLabel, b.owner], ["Остывает", "Ильяс"]);
check("ждёт ответа — что написал", b.waitingText, "Есть Алтай?");
check("обе карточки человека известны", [b.clientId, b.leadId], ["C1", "L1"]);
check("не ждёт — строки нет", briefFromEntry({ ...e, waiting: false } as BaseEntry, { owner: "" }).waitingText, "");

console.log("\n— Вкладки и доступ —");
const labels = (role: string, city = false) => clientsTabsFor(undefined, role, city).map((t) => t.label);
const views = (role: string, city = false) => (clientsTabsFor(undefined, role, city).find((t) => t.label === "Люди")?.views ?? []).map((v) => v.label);
check("владелец: шесть вкладок (с «Квалификацией»), «Базы», «Клиентов» и «Постоянников» в меню нет", labels("admin"), ["Сегодня", "Квалификация", "Люди", "Переписки", "Рассылки и цифры", "Архив"]);
check("владелец: виды «Людей» (с «Обзвоном базы» — кто звонит и что сделано)", views("admin"), ["Люди", "Раздача", "Обзвон базы", "Карточки"]);
check("менеджер с обзвоном базы: «Обзвон базы» первой вкладкой, остальное как было", [clientsTabsFor(undefined, "manager", false, true).map((t) => t.label), clientsTabsFor(undefined, "manager", false, true)[0].href], [["Обзвон базы", "Сегодня", "Квалификация", "Люди", "Переписки", "Цифры", "Архив"], "/clients/outreach"]);
check("менеджер: без «Раздачи»", views("manager"), ["Люди", "Карточки"]);
const nums = (role: string, city = false) => (clientsTabsFor(undefined, role, city).find((t) => t.label === "Рассылки и цифры" || t.label === "Цифры")?.views ?? []).map((v) => v.label);
check("владелец: «Рассылки и цифры»", nums("admin"), ["Рассылки", "Постоянники", "Аналитика", "С рекламы", "Разбор разговоров"]);
check("менеджер: «Цифры» без рассылок", [labels("manager"), nums("manager")], [["Сегодня", "Квалификация", "Люди", "Переписки", "Цифры", "Архив"], ["Постоянники", "Аналитика", "Разбор разговоров"]]);
check("архив: доска, решения ИИ, обзвон", (clientsTabsFor(undefined, "manager").find((t) => t.label === "Архив")?.views ?? []).map((v) => v.label), ["Доска лидов", "Решения ИИ", "Обзвон"]);
check("бухгалтер: как было", labels("accountant"), ["Клиенты", "Разговоры", "Лиды"]);
check("менеджер города: без аналитики всей базы", nums("manager", true), ["Постоянники", "Разбор разговоров"]);
check("Земфира: «Люди» одной вкладкой, без видов", [labels("leadgen"), views("leadgen")], [["Лиды", "Сегодня", "Люди", "Переписки"], []]);
check("розница: вкладка по-прежнему «Клиенты»", labels("retail_almaty").includes("Клиенты") && !labels("retail_almaty").includes("Люди"), true);
check("«Люди» открыты тем же, кому «Сегодня»", ["admin", "sales_head", "manager", "leadgen", "warehouse", "accountant", "marketer"].map((r) => canOpen(r, "/clients/people")), [true, true, true, true, false, false, false]);

console.log(failed ? `\nНе прошло проверок: ${failed}` : "\nВсе проверки прошли");
process.exit(failed ? 1 : 0);
