/**
 * Меню из пяти разделов и общий поиск (19.10.2026, макет принят владельцем).
 *
 * Меню: у каждой роли не больше семи разделов, каждый адрес раздела и вкладки открыт этой роли (иначе пункт выкинет
 * человека на главную), на любом адресе активен ровно один раздел — и тот, что ожидается.
 * Поиск: телефон находится в любом написании, короткий номер находит заявку, чужой лид менеджеру не показывается,
 * зав. складом клиентов не видит, короткий запрос — пусто.
 */
import { tabOfViews, viewsFor, type SectionTab } from "../src/lib/sectionViews";
import { clientsTabsFor } from "../src/app/clients/tabs";
import { navLinksFor, isActive, activeSub } from "../src/components/navLinks";
import { canOpen } from "../src/lib/access";
import { searchEverything } from "../src/lib/globalSearch";
import type { Client, Lead, OrderWithItems } from "../src/lib/types";

let fails = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails += 1;
  console.log(`${ok ? "OK  " : "ПЛОХО"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

// --- Меню --------------------------------------------------------------------
const ROLES_ALL = ["admin", "manager", "sales_head", "accountant", "warehouse", "office", "office_retail", "retail_almaty", "retail_regions", "agronomist", "leadgen", "marketer"];
for (const role of ROLES_ALL) {
  const links = navLinksFor(role);
  // Считаются рабочие разделы: группа «Прочее» (Настройки, у владельца — и Зарплата) стоит отдельно внизу.
  // Восемь — у владельца и РОПа с 02.11.2026: две теплицы отдельными разделами (просьба владельца).
  check(`${role}: разделов не больше восьми`, links.filter((l) => !l.other).length <= 8, true);
  const closed = links
    .flatMap((l) => [l.href, ...l.subs.map((s) => s.href)])
    .map((h) => h.split("?")[0])
    .filter((h) => !canOpen(role, h));
  check(`${role}: все адреса меню открыты роли`, closed, []);
  const dup = links.map((l) => l.label).filter((v, i, a) => a.indexOf(v) !== i);
  check(`${role}: названия разделов не повторяются`, dup, []);
}

// Две теплицы (02.11.2026): адреса одни, горит раздел открытой компании; закреплённому — один раздел.
{
  const links = navLinksFor("admin");
  const gh = (farm: string) => links.filter((l) => isActive(l, "/greenhouse/day", links, farm)).map((l) => l.label);
  check("теплица: Rose Farm горит своим разделом", gh("rose_farm"), ["Теплица Rose Farm"]);
  check("теплица: Есентай горит своим разделом", gh("esentai"), ["Теплица Есентай"]);
  check("теплица: вкладки Rose Farm — приёмка", links.find((l) => l.label === "Теплица Rose Farm")?.subs.map((s) => s.label), ["Обзор", "Приёмка", "Записи", "Аналитика"]);
  const agro = navLinksFor("agronomist", "", [], "rose_farm");
  check("теплица: агроном Rose Farm — один раздел", agro.filter((l) => l.href.startsWith("/greenhouse")).map((l) => l.label), ["Теплица Rose Farm"]);
  check("теплица: агроном горит при любой cookie", agro.filter((l) => isActive(l, "/greenhouse/day", agro, "esentai")).map((l) => l.label), ["Теплица Rose Farm"]);
}

function activeLabel(role: string, pathname: string): string {
  const links = navLinksFor(role);
  const on = links.filter((l) => isActive(l, pathname, links));
  return on.length === 1 ? on[0].label : `ровно один? ${on.map((l) => l.label).join(",")}`;
}
check("менеджер на лидах — «Клиенты»", activeLabel("manager", "/clients/leads"), "Клиенты");
check("менеджер на прайсе — «Продажи»", activeLabel("manager", "/prices"), "Продажи");
check("менеджер на карточке клиента — «Клиенты»", activeLabel("manager", "/clients/abc"), "Клиенты");
check("менеджер на главной — «Мой день»", activeLabel("manager", "/"), "Мой день");
check("склад офиса на отгрузке — «Офис»", activeLabel("office", "/warehouse/ship/ORD-1"), "Офис");
check("админ на календаре — «Планы и цифры»", activeLabel("admin", "/analytics/calendar"), "Планы и цифры");
check("админ на офисе — «Склад»", activeLabel("admin", "/office/moves"), "Склад");
check("админ на наших магазинах — «Клиенты»", activeLabel("admin", "/retail/shops"), "Клиенты");
check("зав. складом на регионах — «Розница»", activeLabel("warehouse", "/retail/regions"), "Розница");
check("Земфира на лидах — «Лиды»", activeLabel("leadgen", "/clients/leads/ads"), "Лиды");
check("бухгалтер на долгах — «Оплаты»", activeLabel("accountant", "/finance/debts"), "Оплаты");
check("РОП на рейтинге — «Планы и цифры»", activeLabel("sales_head", "/sales"), "Планы и цифры");

const adminPlans = navLinksFor("admin").find((l) => l.label === "Планы и цифры")!;
check("вкладка: календарь, а не отчёт", activeSub(adminPlans.subs, "/analytics/calendar")?.label, "Календарь");
// 12.11.2026: «Отчёт», «Итоги месяца», «План и факт», «По цветам» и «Продажи за день» — в архиве отчётов.
check("вкладка: отчёт за 30 дней — в архиве", activeSub(adminPlans.subs, "/analytics")?.label, "Архив отчётов");
check("вкладка: итоги месяца и план-факт — в архиве", [activeSub(adminPlans.subs, "/analytics/month")?.label, activeSub(adminPlans.subs, "/sales/plan")?.label, activeSub(adminPlans.subs, "/sales/day")?.label], ["Архив отчётов", "Архив отчётов", "Архив отчётов"]);
check("вкладка: цифры за период и рейтинг", [activeSub(adminPlans.subs, "/analytics/flow")?.label, activeSub(adminPlans.subs, "/sales")?.label], ["Цифры за период", "Рейтинг и бонусы"]);
check("вкладка: прогноз агронома горит на «Срезке»", activeSub(adminPlans.subs, "/forecast")?.label, "Срезка");
check("в «Планах и цифрах» у владельца 10 вкладок вместо 14 (с «Планом с ИИ»), у РОПа — 8", [adminPlans.subs.length, navLinksFor("sales_head").find((l) => l.href === "/plans")?.subs.length], [10, 8]);
check("группы: Планы и Цифры", Array.from(new Set(adminPlans.subs.map((x) => x.group))), ["Планы", "Цифры"]);
const managerClients = navLinksFor("manager").find((l) => l.label === "Клиенты")!;
check("вкладка на карточке лида — «Люди», а не «Архив»", activeSub(managerClients.subs, "/clients/leads/L1")?.label, "Люди");
check("вкладка на карточке клиента — «Люди»", activeSub(managerClients.subs, "/clients/C1")?.label, "Люди");
// --- Виды внутри вкладок (12.11.2026): меню короче, страницы и права прежние ---
const hrefsOf = (role: string, section: string) => (navLinksFor(role).find((l) => l.label === section)?.subs ?? []).flatMap((x) => ((x as SectionTab).views ? (x as SectionTab).views!.map((v) => v.href.split("?")[0]) : [x.href.split("?")[0]]));
const labelsOf = (role: string, section: string) => (navLinksFor(role).find((l) => l.label === section)?.subs ?? []).map((x) => x.label);
check("владелец · Клиенты: «Сегодня», «Люди», переписки, рассылки и цифры, архив", labelsOf("admin", "Клиенты"), ["Сегодня", "Квалификация", "Люди", "Переписки", "Рассылки и цифры", "Архив", "Наши магазины"]);
check("владелец · Клиенты: все страницы на месте, «Люди» и «Обзвон базы» добавлены", hrefsOf("admin", "Клиенты").sort(), ["/clients", "/clients/analytics", "/clients/base", "/clients/broadcasts", "/clients/chats", "/clients/habits", "/clients/leads", "/clients/leads/ads", "/clients/leads/calls", "/clients/leads/decide", "/clients/leads/talks", "/clients/outreach", "/clients/people", "/clients/qualify", "/clients/today", "/retail"]);
check("менеджер · Клиенты: «Сегодня» первой, «Цифры» без рассылок и «С рекламы»", [labelsOf("manager", "Клиенты"), hrefsOf("manager", "Клиенты").includes("/clients/leads/ads"), hrefsOf("manager", "Клиенты").includes("/clients/broadcasts")], [["Сегодня", "Квалификация", "Люди", "Переписки", "Цифры", "Архив"], false, false]);
check("бухгалтер · Клиенты: без чатов вкладка называется «Разговоры»", labelsOf("accountant", "Клиенты"), ["Клиенты", "Разговоры", "Лиды"]);
check("Земфира: Лиды (три вида) и Переписки", [navLinksFor("leadgen")[0].subs.map((x) => x.label), (navLinksFor("leadgen")[0].subs[0] as SectionTab).views?.map((v) => v.label)], [["Лиды", "Сегодня", "Люди", "Переписки"], ["Лиды", "Решения ИИ", "С рекламы"]]);
check("вкладка горит на своих видах", [activeSub(managerClients.subs, "/clients/leads/decide")?.label, activeSub(managerClients.subs, "/clients/leads/calls")?.label, activeSub(managerClients.subs, "/clients/leads/talks")?.label, activeSub(managerClients.subs, "/clients/analytics")?.label, activeSub(managerClients.subs, "/clients/habits")?.label], ["Архив", "Архив", "Цифры", "Цифры", "Цифры"]);
check("рассылки и их страницы — «Рассылки и цифры»", [activeSub(navLinksFor("admin").find((l) => l.label === "Клиенты")!.subs, "/clients/broadcasts/auto")?.label, activeSub(navLinksFor("admin").find((l) => l.label === "Клиенты")!.subs, "/clients/leads/ads")?.label], ["Рассылки и цифры", "Рассылки и цифры"]);
check("владелец · Деньги: 6 вкладок, страниц девять — аналитика оплат ушла видом «Деньги» в «Цифры за период» (02.12.2026)", [labelsOf("admin", "Деньги"), hrefsOf("admin", "Деньги").length, hrefsOf("admin", "Деньги").includes("/finance/analytics")], [["Оплаты", "Долги", "Точка на базаре", "Рекламации", "Цветы в счёт зп", "Отчёты"], 9, false]);
check("бухгалтер: аналитика оплат на месте", hrefsOf("accountant", "Деньги").concat(hrefsOf("accountant", "Оплаты")).includes("/finance/analytics"), true);
check("владелец · Склад: 10 вкладок вместо 11 (с «Фурами в регионы», 22.11.2026), аналитика — в архиве", [labelsOf("admin", "Склад"), hrefsOf("admin", "Склад").includes("/warehouse/analytics")], [["Очередь на отгрузку", "Фуры в регионы", "Лист сборки", "Приёмка", "Сорта и ростовки", "Партии", "Списание", "Выдачи", "Офис", "Регионы"], false]);
check("зав. складом: «Выдачи» одной вкладкой, аналитика на месте", [labelsOf("warehouse", "Склад"), hrefsOf("warehouse", "Склад").includes("/warehouse/analytics")], [["Очередь на отгрузку", "Фуры в регионы", "Лист сборки", "Приёмка", "Сорта и ростовки", "Партии", "Списание", "Выдачи", "Рекламации", "Аналитика", "Регионы"], true]);
check("виды: переключатель только на своём адресе; один вид — обычная вкладка", [viewsFor(clientsTabsFor(undefined, "admin"), "/clients/leads").map((v) => v.label), viewsFor(clientsTabsFor(undefined, "admin"), "/clients/leads/L1").length, tabOfViews("Отчёты", [{ href: "/a", label: "Один" }, false]).map((t) => [t.label, !!t.views])], [["Доска лидов", "Решения ИИ", "Обзвон"], 0, [["Один", false]]]);
const total = (role: string) => navLinksFor(role).reduce((n, l) => n + Math.max(1, l.subs.length), 0);
check("всего пунктов меню: владелец 65 → 48, РОП 44 → 32 (с «Сортами и ростовками», «Планом с ИИ», «Фурами в регионы», «Сегодня» и «Людьми» вместо трёх вкладок; 11.12.2026 — плюс «Квалификация»: 49 и 33)", [total("admin"), total("sales_head")], [49, 33]);

// --- Поиск --------------------------------------------------------------------
const client = (p: Partial<Client> & { clientId: string; name: string }): Client =>
  ({ city: "Алматы", shopName: "", contactPerson: "", phone: "", messenger: "", clientType: "", active: true, retail: "", managerEmail: "ilyas@x.kz", ...p }) as Client;
const lead = (p: Partial<Lead> & { leadId: string; name: string }): Lead =>
  ({ city: "", contactPerson: "", phone: "", stage: "new", nextTouchAt: "", managerEmail: "", origin: "", createdByEmail: "", handedOverBy: "", ...p }) as Lead;
const order = (p: Partial<OrderWithItems> & { orderId: string }): OrderWithItems =>
  ({
    clientName: "Цветы 24", clientPhone: "", deliveryDate: "2026-10-20", status: "new", managerEmail: "ilyas@x.kz",
    managerConfirmed: true, paid: false, paidAmount: 0, totalAmount: 184000, retail: "", kind: "",
    items: [{ variety: "Jumilia", quantity: 800, shippedQuantity: 0 }],
    ...p,
  }) as unknown as OrderWithItems;

const data = {
  clients: [
    client({ clientId: "C1", name: "Цветы 24", phone: "+77010001122" }),
    client({ clientId: "C2", name: "Магнолия", city: "Караганда", phone: "+77020003344" }),
    client({ clientId: "C3", name: "Цветочник, Достык 27", retail: "almaty" }),
  ],
  orders: [order({ orderId: "ORD-260914-71YDW" }), order({ orderId: "ORD-260914-8K2PQ", clientName: "Букет Сити", clientPhone: "+77030005566" })],
  leads: [lead({ leadId: "L1", name: "Lily Flowers", phone: "+77040007788", managerEmail: "ilyas@x.kz" }), lead({ leadId: "L2", name: "Lily Shymkent", managerEmail: "emil@x.kz" })],
};
const me = { role: "manager", email: "ilyas@x.kz" };
const TODAY = "2026-10-19";
const titles = (q: string, u = me) => searchEverything(q, data, u, TODAY).map((h) => `${h.kind}:${h.title}`);

check("телефон с плюсом", titles("+7 701 000 11 22"), ["client:Цветы 24"]);
check("телефон с восьмёрки", titles("8 701 000"), ["client:Цветы 24"]);
check("телефон без кода", titles("7020003"), ["client:Магнолия"]);
check("короткий номер заявки", titles("71ydw")[0], "order:№ 71YDW · Цветы 24");
check("номер с «№» и пробелом", titles("№ 8K2PQ")[0], "order:№ 8K2PQ · Букет Сити");
check("по названию — клиент первым, потом заявка", titles("цветы 24"), ["client:Цветы 24", "order:№ 71YDW · Цветы 24"]);
check("наш магазин в поиске клиентов не показывается", titles("Цветочник"), []);
check("лид по телефону", titles("7040007788"), ["lead:Lily Flowers"]);
check("чужой лид менеджеру не виден", titles("Lily"), ["lead:Lily Flowers"]);
check("РОП видит оба лида", titles("Lily", { role: "sales_head", email: "rop@x.kz" }).length, 2);
check("зав. складом клиентов не ищет", titles("Цветы", { role: "warehouse", email: "r@x.kz" }), ["order:№ 71YDW · Цветы 24"]);
check("одна буква — пусто", titles("ц"), []);
check("этап заявки в метке", searchEverything("71ydw", data, me, TODAY)[0].pill, "Ждёт оплаты");

if (fails > 0) {
  console.log(`\nПровалено проверок: ${fails}`);
  process.exit(1);
}
console.log("\nВсе проверки прошли");
