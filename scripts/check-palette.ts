/**
 * Общий поиск (Ctrl K): разделы меню и «Недавнее».
 *
 * Правила мелкие, но ошибка в них видна каждому: раздел, который не находится по своему названию, или «Недавнее»,
 * которое растёт без конца и показывает чужое.
 */
import { matchPages, pagesOf, parseRecent, withRecent, RECENT_LIMIT, type PaletteItem } from "../src/lib/paletteItems";
import { navLinksFor } from "../src/components/navLinks";
import { canOpen } from "../src/lib/access";

let fails = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails += 1;
  console.log(`${ok ? "OK  " : "ПЛОХО"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

const menu = [
  { href: "/orders", label: "Заявки", subs: [] },
  {
    href: "/plans",
    label: "Планы и цифры",
    subs: [
      { href: "/plans", label: "Обзор" },
      { href: "/prices", label: "Прайс" },
      { href: "/plans/sales", label: "Продажи" },
    ],
  },
  { href: "/payroll", label: "Зарплата", subs: [{ href: "/payroll/timesheet", label: "Табель" }] },
];
const pages = pagesOf(menu);

// --- Список разделов --------------------------------------------------------
check("вкладка идёт со своим разделом", pages.find((p) => p.href === "/prices"), { kind: "page", href: "/prices", title: "Прайс", subtitle: "Планы и цифры" });
check("адрес не повторяется (раздел и его первая вкладка с тем же адресом)", pages.filter((p) => p.href === "/plans").length, 1);
check("раздел без вкладок тоже есть", pages.some((p) => p.href === "/orders" && p.title === "Заявки"), true);

// --- Поиск по разделам ------------------------------------------------------
const titles = (q: string) => matchPages(pages, q).map((p) => p.title);
check("по названию вкладки", titles("прайс"), ["Прайс"]);
check("регистр не важен", titles("ТАБЕЛЬ"), ["Табель"]);
check("по названию раздела находятся его вкладки", titles("зарплата").includes("Табель"), true);
check("название начинается с запроса — первым", titles("про")[0], "Продажи");
check("все слова запроса обязательны", titles("прайс зарплата"), []);
check("пустой запрос ничего не даёт", titles("   "), []);
check("не больше четырёх разделов", matchPages(pagesOf([{ href: "/a", label: "Склад", subs: [1, 2, 3, 4, 5, 6].map((n) => ({ href: `/a/${n}`, label: `Склад ${n}` })) }]), "склад").length, 4);

// --- Недавнее ---------------------------------------------------------------
const item = (n: number): PaletteItem => ({ kind: "order", href: `/orders/${n}`, title: `№ ${n}`, subtitle: "", pill: "Ждёт оплаты", tone: "wait" });
let list: PaletteItem[] = [];
for (let n = 1; n <= 8; n += 1) list = withRecent(list, item(n));
check("хранится не больше предела", list.length, RECENT_LIMIT);
check("новое — первым", list[0].href, "/orders/8");
list = withRecent(list, item(5));
check("повтор поднимается наверх и не задваивается", [list[0].href, list.filter((x) => x.href === "/orders/5").length], ["/orders/5", 1]);
check("метка состояния не хранится (она устареет)", "pill" in list[0], false);

check("испорченное хранилище не роняет поиск", parseRecent("{не json"), []);
check("не список — пусто", parseRecent('{"href":"/orders/1"}'), []);
check(
  "чужой адрес и неизвестный вид отбрасываются",
  parseRecent(JSON.stringify([{ kind: "order", href: "https://evil.example/x", title: "a" }, { kind: "order", href: "//evil.example", title: "b" }, { kind: "virus", href: "/x", title: "c" }, { kind: "client", href: "/clients/1", title: "Мята" }])),
  [{ kind: "client", href: "/clients/1", title: "Мята", subtitle: "" }]
);

// --- Права: в поиске только то, что человеку и так открыто -------------------
for (const role of ["admin", "manager", "sales_head", "warehouse", "accountant", "agronomist", "marketer", "leadgen"]) {
  const farm = role === "warehouse" || role === "agronomist" ? "rose_farm" : undefined;
  const own = pagesOf(navLinksFor(role, undefined, undefined, farm));
  const closed = own.filter((p) => !canOpen(role, p.href.split("?")[0])).map((p) => p.href);
  check(`${role}: все разделы из поиска открыты роли`, closed, []);
}

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nНе прошло: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
