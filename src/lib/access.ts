/**
 * Кто куда может заходить — ОДНА таблица на middleware и на API.
 *
 * Раньше таблица жила только в middleware, а API-маршруты держали свои списки
 * ролей — и они разошлись: в раздел «Продажи» РОПа и бухгалтера пускали, а
 * данные для смены периода (`/api/sales`) им отдавали отказом 403. Страница
 * открывалась, а переключатель «неделя / месяц» молча не работал.
 *
 * Порядок строк важен: выигрывает первая, чей префикс подходит, поэтому более
 * узкие адреса стоят выше общих (`/finance/claims` выше `/finance`).
 * Модуль без зависимостей — он работает и в middleware (edge), и на сервере.
 */
export const ROLE_ACCESS: { prefix: string; roles: string[] }[] = [
  // Собственная розница. Менеджеры розницы живут в своём разделе и в заявках;
  // клиентская база, деньги, планы и склад им не нужны и закрыты.
  // Зав. складом производства сюда пускаем ради вкладки «Регионы»: пока
  // заявки по Астане, Семею и Усть-Каменогорску заводит она. Что именно ей
  // видно внутри раздела, решают вкладки (`retailTabsFor`) и сами страницы.
  {
    prefix: "/retail",
    roles: ["retail_almaty", "retail_regions", "sales_head", "admin", "warehouse", "office_retail"],
  },
  // РОП заводит оптовые заявки в регионы — так решил владелец. Заявки по
  // Алматы остаются у менеджеров, и это проверяется не здесь, а в самом
  // действии: у региональной заявки обязано быть направление.
  {
    prefix: "/orders/new",
    roles: ["manager", "retail_almaty", "retail_regions", "admin", "warehouse", "sales_head", "office_retail"],
  },
  // Подсклад «Офис»: склад офиса отгружает свои заявки той же страницей
  // отгрузки, что и основной склад; чья заявка — проверяет `shipStoreRefusal`.
  // Правила стоят ВЫШЕ общего «/warehouse».
  // Склад региона (Астана, 02.11.2026) ведёт менеджер региона — роль manager; пускает сама страница
  // (`regionStoreOfEmail`), остальным менеджерам она отвечает «не ваш склад», а отгрузку не даст `shipStoreRefusal`.
  { prefix: "/warehouse/ship", roles: ["warehouse", "admin", "office", "office_retail", "manager"] },
  // «Сорта и ростовки на складе» (12.11.2026) — смотрят и те, кто продаёт: что есть и какой срезки.
  { prefix: "/warehouse/stock", roles: ["warehouse", "admin", "sales_head", "manager"] },
  { prefix: "/warehouse", roles: ["warehouse", "admin"] },
  { prefix: "/office", roles: ["office", "office_retail", "sales_head", "admin"] },
  { prefix: "/astana", roles: ["manager", "sales_head", "admin", "warehouse"] },
  // Регионы (17.11.2026): директор и менеджер города — свой город, РОП, админ и зав. складом — все; кого именно пускать
  // и к чему, решает сама страница (`regionAccess`): роль manager здесь у всех менеджеров, а раздел — только у посаженных.
  { prefix: "/region", roles: ["manager", "sales_head", "admin", "warehouse"] },
  // Рекламацию заводит менеджер, а решение по ней видит у бухгалтера. Раньше
  // весь /finance был закрыт от менеджера, и он не мог узнать, чем кончилась
  // его же жалоба, хотя страница /finance/claims его пускала.
  { prefix: "/finance/claims", roles: ["accountant", "manager", "sales_head", "admin", "marketer"] },
  // Удержания с сотрудников и журнал действий бухгалтера — не про продажи:
  // первое кадровое, второе служебное. РОПу они не нужны, и правила стоят ВЫШЕ
  // общего «/finance», потому что совпадение ищется по первому подходящему.
  { prefix: "/finance/takeouts", roles: ["accountant", "admin"] },
  { prefix: "/finance/log", roles: ["accountant", "admin"] },
  // РОП видит оплаты, долги и отчёт — но ничего в них не меняет: право смотреть
  // и право трогать разведены (`src/lib/financeAccess.ts`). Так попросил
  // владелец: «просто чтобы видела долги и прочее».
  // Маркетолог (12.11.2026) — так же: видит оплаты и долги, ничего не меняет.
  { prefix: "/finance", roles: ["accountant", "admin", "sales_head", "marketer"] },
  // РОП по замыслу видит продажи — их же он и планирует. В списке его не было,
  // и middleware разворачивал его с собственного раздела.
  { prefix: "/sales", roles: ["manager", "sales_head", "admin", "accountant", "marketer"] },
  { prefix: "/prices", roles: ["manager", "sales_head", "admin", "marketer"] },
  // «План с ИИ» ставит планы всему отделу — только администраторы. Правило стоит ВЫШЕ общего «/plans».
  { prefix: "/plans/ai", roles: ["admin"] },
  { prefix: "/plans", roles: ["sales_head", "admin"] },
  { prefix: "/forecast", roles: ["agronomist", "admin"] },
  // Агроном отвечает за срезку, а не за деньги: заявки и аналитика хозяйства
  // ему не нужны, а видел он их целиком по обоим производствам.
  {
    prefix: "/orders",
    roles: [
      "manager",
      "warehouse",
      "accountant",
      "sales_head",
      "admin",
      "retail_almaty",
      "office_retail",
      "retail_regions",
      // Маркетолог заявки только смотрит: «/orders/new» выше его не пускает, а править и отменять не дают правила заявок.
      "marketer",
    ],
  },
  { prefix: "/analytics/month", roles: ["sales_head", "admin"] },
  // «Срез · продажи · списания» (10.11.2026) — владельцу и РОПу, как «Итоги месяца».
  { prefix: "/analytics/flow", roles: ["sales_head", "admin"] },
  // «Архив отчётов» (12.11.2026) — список убранных из меню отчётов, там же, где сами цифры.
  { prefix: "/analytics/archive", roles: ["sales_head", "admin"] },
  { prefix: "/analytics", roles: ["manager", "warehouse", "accountant", "sales_head", "admin"] },
  // «Лиды с рекламы» (Земфира) — только лиды и отчёт «С рекламы»; обзвон, разговоры,
  // карточки клиентов и всё остальное ей закрыты. Узкие адреса — выше общего «/clients/leads».
  { prefix: "/clients/leads/calls", roles: ["manager", "sales_head", "accountant", "admin", "retail_almaty", "office_retail", "retail_regions"] },
  { prefix: "/clients/leads/talks", roles: ["manager", "sales_head", "accountant", "admin", "retail_almaty", "office_retail", "retail_regions"] },
  // Отчёт «С рекламы» смотрит и маркетолог (12.11.2026) — остальным, как и раньше, решает сама страница
  // (Земфира — свои лиды, РОП и админ — все, прочих она уводит к лидам). Правило стоит ВЫШЕ общего «/clients/leads».
  {
    prefix: "/clients/leads/ads",
    roles: ["manager", "sales_head", "accountant", "admin", "retail_almaty", "office_retail", "retail_regions", "leadgen", "marketer"],
  },
  // «База» (26.11.2026) — кто есть кто и что с ним делать: владелец и РОП видят всех, менеджер и Земфира — своих
  // (решает страница). Выше общего «/clients»: Земфире карточки клиентов закрыты, а её люди в базе — нет.
  { prefix: "/clients/base", roles: ["manager", "sales_head", "admin", "leadgen"] },
  // «Люди» (02.12.2026): общий список людей по группам. Те же, кому открыта «База».
  { prefix: "/clients/people", roles: ["manager", "sales_head", "admin", "leadgen"] },
  // «Обзвон базы» (11.12.2026, `baseCaller.ts`): менеджер с флагом в профиле звонит по всей базе, владелец и РОП
  // видят итоги; менеджера без флага страница уводит в «Сегодня».
  { prefix: "/clients/outreach", roles: ["manager", "sales_head", "admin"] },
  // «Квалификация» (11.12.2026): список на день у менеджера, сводка у владельца и РОПа.
  // С 14.12.2026 — ещё роль «Квалификация клиентов» (Айдана): это единственная страница, которая ей открыта.
  { prefix: "/clients/qualify", roles: ["manager", "sales_head", "admin", "qualifier"] },
  // «Сегодня» (02.12.2026): очередь дел на день с перепиской рядом. Те же, кому открыта «База».
  { prefix: "/clients/today", roles: ["manager", "sales_head", "admin", "leadgen"] },
  // Переписки WhatsApp по номерам (16.10.2026): какой номер кому виден — `chatAccess.ts`.
  { prefix: "/clients/chats", roles: ["manager", "sales_head", "admin", "leadgen", "marketer"] },
  {
    prefix: "/clients/leads",
    roles: ["manager", "sales_head", "accountant", "admin", "retail_almaty", "office_retail", "retail_regions", "leadgen"],
  },
  // Карточка магазина — та же карточка клиента, и держать её вторую копию в
  // разделе розницы значило бы чинить потом обе. Список клиентов менеджеру
  // розницы всё равно не показывается: страница разворачивает его в «Розницу».
  {
    prefix: "/clients",
    roles: [
      "manager",
      "sales_head",
      "accountant",
      "admin",
      "retail_almaty",
      "office_retail",
      "retail_regions",
    ],
  },
  // Зарплата (28.10.2026): охранник пускает любую роль CRM, а что человеку можно внутри, решает его вторая роль —
  // PayrollRole в Users (`src/lib/payroll/access.ts`): без неё страницы раздела отказывают сами. Так один список
  // ролей не приходится держать в двух местах, а бригадир без роли в CRM заводится с ролью `payroll`.
  {
    prefix: "/payroll",
    roles: [
      "payroll",
      "manager",
      "warehouse",
      "accountant",
      "sales_head",
      "agronomist",
      "retail_almaty",
      "retail_regions",
      "office",
      "office_retail",
      "leadgen",
    ],
  },
  // Теплица (29.10.2026): как «Зарплата» — охранник пускает любую рабочую роль, а решает `greenhouseScope`
  // (`src/lib/greenhouse/access.ts`): агроном и зав. складом — своим производством, бригадиры — по роли модуля зарплаты.
  {
    prefix: "/greenhouse",
    roles: [
      "payroll",
      "manager",
      "warehouse",
      "accountant",
      "sales_head",
      "agronomist",
      "retail_almaty",
      "retail_regions",
      "office",
      "office_retail",
      "leadgen",
    ],
  },
  { prefix: "/admin", roles: ["admin"] },
];

export function accessRuleFor(path: string): { prefix: string; roles: string[] } | undefined {
  return ROLE_ACCESS.find((r) => path.startsWith(r.prefix));
}

/**
 * Общие страницы хозяйства, закрытые менеджеру, посаженному в город (22.11.2026, владелец: «каждый регион должен видеть
 * остатки только свои, соответственно продажи, заявки и всё остальное»; правило — `cityScope.ts`). Свои цифры у него —
 * в разделе города. «Сорта и ростовки» (`/warehouse/stock`) с 17.12.2026 ему открыты, но только склад его города (владелец:
 * «показывать такой же сток, как у нас с Данияром, менеджерам — чтобы всегда видели по дням»). Коды городов продублированы здесь: модуль работает в middleware и ни от чего не зависит
 * (`check-city-scope` сверяет список с `REGION_STORES`).
 */
export const CITY_CLOSED: string[] = ["/analytics", "/clients/analytics", "/clients/broadcasts", "/sales/plan", "/sales/flowers", "/sales/day"];
export const CITY_STORE_CODES: string[] = ["astana", "karaganda", "semey", "ust_kamenogorsk"];

const pathUnder = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`);

export function cityClosedPath(path: string): boolean {
  return CITY_CLOSED.some((p) => pathUnder(path, p));
}

/** Посажен ли менеджер в город (по роли и складу из пропуска). */
export function isCitySeat(role: string | null | undefined, store: string | null | undefined): boolean {
  return role === "manager" && CITY_STORE_CODES.includes(String(store ?? "").trim().toLowerCase());
}

/**
 * Пустит ли middleware эту роль на этот адрес. Админ — везде; без роли — никуда. `store` — склад города из пропуска:
 * менеджеру, посаженному в город, общие страницы хозяйства закрыты (`CITY_CLOSED`).
 */
export function canOpen(role: string | null | undefined, path: string, store?: string | null): boolean {
  if (!role) return false;
  if (role === "admin") return true;
  if (isCitySeat(role, store) && cityClosedPath(path)) return false;
  const rule = accessRuleFor(path);
  return !rule || rule.roles.includes(role);
}

/**
 * Зав. складом или агроном без производства в карточке.
 *
 * Действия склада таким отказывают давно (грабли 1.10), а ЧТЕНИЕ — нет: пустое
 * производство означало «все производства», и человек со строкой, где забыли
 * дописать `Farm`, видел остатки и лист сборки обоих хозяйств. Ошибка в таблице
 * должна закрывать доступ, а не открывать. Роли перечислены здесь же, а не
 * взяты из constants.ts: модуль работает и в middleware.
 */
export function missingFarm(role: string | null | undefined, farm: string | null | undefined): boolean {
  return (role === "warehouse" || role === "agronomist") && !String(farm ?? "").trim();
}

export const MISSING_FARM_MESSAGE =
  "В вашей карточке сотрудника не указано производство — склад и прогноз закрыты. " +
  "Попросите администратора указать его в «Настройках».";
