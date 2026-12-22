// Названия вкладок (листов) в Google-таблице и их заголовки.
// Порядок колонок здесь ДОЛЖЕН совпадать с порядком в самой таблице —
// используйте scripts/setup-sheet.ts, чтобы создать таблицу с нужной структурой.

export const SHEET_TABS = {
  USERS: "Users",
  ORDERS: "Orders",
  ORDER_ITEMS: "OrderItems",
  BATCHES: "Batches",
  SHIPMENTS: "Shipments",
  WRITEOFFS: "Writeoffs",
  PRICE_HISTORY: "PriceHistory",
  VARIETIES: "Varieties",
  PLANS: "Plans",
  SHIPMENT_PLANS: "ShipmentPlans",
  HARVEST_FORECAST: "HarvestForecast",
  HARVEST_MIX: "HarvestMix",
  CLAIMS: "Claims",
  MONEY_LOG: "MoneyLog",
  CLIENTS: "Clients",
  SETTINGS: "Settings",
  STAFF_TAKEOUTS: "StaffTakeouts",
  PAYMENTS: "Payments",
  // Лиды — те, кто ещё НЕ покупал: база потенциальных клиентов и работа с ней
  // по стадиям. Касания — отдельной вкладкой, по строке на каждое: история
  // разговоров копится, и держать её в одной ячейке лида нельзя.
  LEADS: "Leads",
  LEAD_TOUCHES: "LeadTouches",
  // Счета Kaspi Pay, выставленные через ApiPay на телефон клиента: строка на
  // счёт, статус обновляет вебхук. Платёж по оплаченному счёту ложится в
  // Payments как обычный, а здесь остаётся ссылка на него (PaymentID).
  KASPI_INVOICES: "KaspiInvoices",
  // Переписка рабочего WhatsApp (через Green API): строка на сообщение, пишет
  // вебхук. К лиду привязывается при ЧТЕНИИ, по телефону (`phoneKey`), — так
  // вебхук не читает таблицу вовсе и не тратит общий лимит Google (грабли 1.17).
  WA_MESSAGES: "WaMessages",
  // Разборы переписки ИИ: строка на разбор — кратко, потребность, следующий
  // шаг, оценка менеджера по чек-листу, возражения, подсказка стадии.
  LEAD_ANALYSES: "LeadAnalyses",
  // Рассылки WhatsApp через Green API: строка на рассылку и строка на получателя.
  // Статусы доставки («доставлено», «прочитано», ошибка) вебхук ДОПИСЫВАЕТ в
  // WaStatuses, не читая таблицу (грабли 1.17), — к получателю они
  // привязываются при чтении, по номеру сообщения.
  BROADCASTS: "Broadcasts",
  BROADCAST_RECIPIENTS: "BroadcastRecipients",
  WA_STATUSES: "WaStatuses",
  // Файлы к рассылке (картинка, прайс PDF): другого хранилища у программы нет,
  // поэтому файл лежит здесь base64 кусками по ячейке — и отдаётся Green API по
  // ссылке с подписью (`/api/wa-files`).
  WA_FILES: "WaFiles",
  // Состояние чата для бота-автоответчика: когда писал человек, передан ли
  // менеджеру, отписался ли клиент, короткая память разговора.
  BOT_CHATS: "BotChats",
  // Разбор ответов на рассылку (ИИ): строка на разбор, итог — JSON в одной
  // ячейке. Только дописывается; на странице берётся последний по рассылке.
  BROADCAST_ANALYSES: "BroadcastAnalyses",
  // Наша точка на базаре («Пожарка»): товар туда ПЕРЕМЕЩАЕТСЯ заявками, а
  // выручку бухгалтер вносит отчётом за день — строка на день (Kaspi и
  // наличные). Списания на самой точке — отдельная вкладка.
  POINT_SALES: "PointSales",
  POINT_WRITEOFFS: "PointWriteoffs",
  WA_ORDER_DRAFTS: "WaOrderDrafts",
  DEBT_REMINDERS: "DebtReminders",
  BOT_PHOTOS: "BotPhotos",
  // Перемещения между основным складом и подскладом «Офис» (`officeStore.ts`):
  // строка на партию, только дописывается.
  STOCK_MOVES: "StockMoves",
  // Номера WhatsApp менеджеров (16.10.2026): ключи Green API (токен зашифрован) и режим ИИ-помощника.
  WA_LINES: "WaLines",
  // Что сделал ИИ-помощник и что ушло из CRM на номерах менеджеров; записки «нужен менеджер».
  ASSISTANT_LOG: "AssistantLog",
  // Привычки постоянных клиентов менеджеров и когда им писали (09.11.2026, `clientHabits.ts`).
  CLIENT_HABITS: "ClientHabits",
  // Накладные клиентам (19.11.2026, `waybill.ts`): что отгружено и что ушло клиенту в WhatsApp после отгрузки.
  WAYBILLS: "Waybills",
  // Приёмка фур в регионах (17.11.2026, `regionTruck.ts`): строка на позицию — сколько отгрузили и сколько принял город.
  REGION_RECEIPTS: "RegionReceipts",
  // Предзаказ на фуру (22.12.2026, `truckPlan.ts`): спрос клиентов от менеджеров города и запрос города складу с ответом.
  TRUCK_PLANS: "TruckPlans",
  // Квалификация клиентской базы (11.12.2026, `qualify.ts`): строка на звонок менеджера — кто это, что берёт, нужен ли
  // он нам, забрал ли менеджер его себе. Только дописывается; состояние человека — последняя строка по его номеру.
  QUALIFICATIONS: "Qualifications",
  // Модуль «Зарплата» (28.10.2026, владелец: «программа, которая ведёт табель учёта зп и считает её»; вместо
  // гугл-книги расчётной ведомости Rose Farm). Справочники постоянные, помесячное — отдельными вкладками;
  // все вкладки с приставкой Payroll, чтобы в таблице их было видно одним блоком. Ставки хранятся с датой начала:
  // пересчёт прошлого месяца обязан дать прежние цифры.
  PAYROLL_DEPARTMENTS: "PayrollDepartments",
  PAYROLL_EMPLOYEES: "PayrollEmployees",
  PAYROLL_RATES: "PayrollRates",
  PAYROLL_BALANCE: "PayrollBalance",
  PAYROLL_HOLIDAYS: "PayrollHolidays",
  // Табель по дням и его состояние по подразделению (этап 2, 28.10.2026).
  PAYROLL_TIMESHEET: "PayrollTimesheet",
  PAYROLL_TIMESHEET_STATUS: "PayrollTimesheetStatus",
  // Ведомость: что бухгалтер вписывает руками на сотрудника за месяц (этап 3).
  PAYROLL_ADJUST: "PayrollAdjust",
  // Выработка (этап 7, 29.10.2026): строка на человека, день, участок и вид работ — срезка, сортировка и упаковка,
  // посадка и черенкование, подготовка к посадке. Бюджеты на месяц по видам работ — отдельной вкладкой; имена из
  // старого Excel без карточки сотрудника привязываются через PayrollWorkNames.
  PAYROLL_WORK: "PayrollWork",
  PAYROLL_WORK_BUDGETS: "PayrollWorkBudgets",
  PAYROLL_WORK_NAMES: "PayrollWorkNames",
  // Теплица (29.10.2026): производственный учёт хризантемы по циклам и блокам — из книги агронома Есентая. Вкладки
  // с приставкой Gh лежат в той же второй таблице, что и зарплата (`spreadsheetIdFor`), и заводятся сами при первой
  // записи. GhCycles — цикл × блок с датами; GhHarvest — учёт цветка (срезка по сортам и категориям, вес);
  // GhCuttings — черенкование (приход, факт, брак, выбраковка, маточник); GhWaste — брак на блоке (повилика, клещ…).
  GH_CYCLES: "GhCycles",
  GH_HARVEST: "GhHarvest",
  GH_CUTTINGS: "GhCuttings",
  GH_WASTE: "GhWaste",
  // Приёмка Rose Farm (02.11.2026): цветок из теплицы принимается по характеристикам — роза, эустома и хризантема
  // самой Rose Farm. Строка: сорт × длина/категория (принято), брак с причиной, замер сорта (вес стебля, бутон).
  GH_INTAKE: "GhIntake",
} as const;

export const SHEET_HEADERS: Record<string, string[]> = {
  // Farm стоит последней колонкой намеренно: так в уже работающей таблице
  // существующие строки не «съезжают» при добавлении производств.
  // Phone — последней (20.10.2026): номер WhatsApp сотрудника, чтобы бот, помощник и авто-лиды узнавали своих (грабли 1.1).
  // PayrollRole и PayrollDepartments — последними (28.10.2026): роль в модуле «Зарплата» (бухгалтер по ЗП, кадровик,
  // агроном, начальник подразделения) и коды подразделений начальника через запятую. Это ВТОРАЯ роль человека рядом
  // с ролью CRM: бригадир теплицы в CRM не нужен, а табель своих людей ведёт он.
  [SHEET_TABS.USERS]: ["Email", "Name", "Role", "Active", "Farm", "Phone", "PayrollRole", "PayrollDepartments"],
  // Колонки оплаты стоят в конце — как и Farm, чтобы уже заполненные строки
  // не «съезжали» при добавлении (см. CLAUDE.md, раздел «Грабли»).
  [SHEET_TABS.ORDERS]: [
    "OrderID",
    "CreatedAt",
    "ManagerEmail",
    "ClientName",
    "ClientPhone",
    "DeliveryDate",
    "Status",
    "Notes",
    "ManagerConfirmed",
    "ManagerConfirmedAt",
    "Paid",
    "PaidAt",
    "PaymentMethod",
    "AccountantEmail",
    // Частичная оплата и работа с долгом — тоже в конец строки (грабли 1.1).
    // PaidAmount пустой у старых заявок: там смотрим на флаг Paid.
    "PaidAmount",
    "PromisedAt",
    "CollectionNote",
    // Клиент из базы. В конец строки, как и всё остальное (грабли 1.1).
    // ClientName остаётся рядом намеренно: это СНИМОК имени на момент заявки.
    // Клиент может переименоваться или сменить владельца, а в старой заявке
    // должно остаться то, что было написано тогда.
    "ClientID",
    // Оплата ПО КОМПАНИЯМ. Счёт выставляют два разных ТОО: роза и эустома от
    // Rose Farm, хризантема от Есентая, и клиент платит двумя переводами.
    // Бухгалтеру нужно отметить каждый отдельно, иначе «оплачено наполовину»
    // не отличить от «одно ТОО получило деньги, второе нет».
    // Сумма этих двух и есть PaidAmount — он остаётся итогом.
    // Строго ПОСЛЕ ClientID: новая колонка идёт только в конец (грабли 1.1),
    // иначе у уже заполненных заявок ClientID уехал бы на две клетки.
    "PaidRoseFarm",
    "PaidEsentai",
    // Заявка в наш магазин: пусто — обычная продажа, иначе направление розницы.
    // Это СНИМОК на момент заявки, как и ClientName: если точку потом закроют
    // или переведут в другое направление, старая заявка обязана остаться такой,
    // какой была. И, что важнее, деньги считаются по этой колонке — без похода
    // в карточку клиента из каждого расчёта.
    "Retail",
    // Куда уехал оптовый цветок: одно из направлений плана отгрузок
    // (`SHIPMENT_DIRECTIONS`) или пусто — значит Алматы и ближайшая округа.
    //
    // Колонка последняя, как и всё остальное (грабли 1.1). Пустая ячейка у
    // старых заявок читается как «направление не проставлено» — это честно:
    // до сентября его никто и не записывал.
    //
    // Ради неё всё и затевалось: план отгрузок РОПа вёлся по направлениям, а
    // сравнить его было НЕ С ЧЕМ — у заявки направления просто не было. Это
    // много месяцев числилось в «что ещё не сделано».
    "Direction",
    // Вид заявки. Пусто — обычная продажа клиенту; «region» — недельный объём
    // на город: РОП двигает в регион столько-то стеблей, клиента у такой
    // заявки нет вовсе, цены в позициях нет, а сумму поступлений подтверждает
    // потом бухгалтер прямо на заявке.
    //
    // Колонка последняя (грабли 1.1). Пустая ячейка у старых заявок читается
    // как «обычная продажа» — это и есть правда.
    "Kind",
    // Когда счёт был отправлен клиенту. Пустая ячейка — «ещё не отправляли»,
    // и у старых заявок это честный ответ: до сентября такой отметки не было.
    //
    // Нужна потому, что «не оплачено» отвечало сразу на два разных вопроса:
    // счёт ещё не выставили или клиент тянет с деньгами. Разговор с клиентом
    // в этих случаях противоположный, а бухгалтер видела одну и ту же строку.
    //
    // Колонка последняя, как и всё остальное (грабли 1.1).
    "InvoiceSentAt",
    // Почему счёт ещё не ушёл — короткая заметка бухгалтера: «неверный
    // телефон», «ждём реквизиты». Владелец попросил её сразу после того, как
    // два счёта застряли из-за неправильных номеров: отметки об отправке не
    // было у многих строк, и какие именно застряли — приходилось вспоминать.
    //
    // Заметка живёт только до отправки: отметил счёт отправленным — она
    // стирается сама. Иначе через месяц рядом с отправленным счётом висело бы
    // «ждём реквизиты», и верить такой подписи было бы нельзя.
    //
    // Колонка последняя (грабли 1.1).
    "InvoiceNote",
    // Номер документа реализации в 1С. Бухгалтер ведёт учёт в 1С и в CRM
    // параллельно, и без номера связать одну заявку с одним документом можно
    // было только по сумме и клиенту — то есть на глаз. Вписывает бухгалтер,
    // по нему работает поиск в «Оплатах».
    //
    // Колонка последняя (грабли 1.1).
    "Realization1C",
    // С какого склада отгружается: пусто — основной, «office» — подсклад «Офис».
    "Store",
    // Номер Kaspi, на который выставлять счёт по ЭТОЙ заявке (19.11.2026, `orderKaspiPhone.ts`): клиент попросил
    // «отправьте на другой номер», менеджер вписал. Пусто — номера из карточки клиента. Колонка последняя (грабли 1.1).
    "KaspiPhone",
  ],
  // Клиентская база. Заводит менеджер, правит свой менеджер, РОП и админ.
  [SHEET_TABS.CLIENTS]: [
    "ClientID",
    "CreatedAt",
    "Name",
    "City",
    "ShopName",
    "ClientType",
    "ContactPerson",
    "Phone",
    "Messenger",
    "Address",
    "PaymentTerms",
    "Source",
    "Note",
    "ManagerEmail",
    "Active",
    // Чем платит и куда. В конец строки, как и всё остальное (грабли 1.1).
    // Каспи клиента: их бывает несколько, поэтому два поля со свободным вводом.
    "PaymentMethod",
    "KaspiPay1",
    "KaspiPay2",
    // Наш ли это магазин и чей. Пустая ячейка — обычный клиент; «almaty» или
    // «regions» — собственная точка соответствующего направления. Одна колонка
    // вместо двух намеренно: «наш магазин без направления» — состояние, которое
    // ничего не значит и только плодит вопросы, кто им занимается.
    "Retail",
  ],
  [SHEET_TABS.ORDER_ITEMS]: [
    "OrderID",
    "ItemID",
    "FlowerType",
    "Variety",
    "Grade",
    "Quantity",
    "UnitPrice",
    "ShippedQuantity",
    // Цена стебля в РУБЛЯХ — только у отгрузок в РФ, которые заводит склад (`rubShipment.ts`, 13.11.2026). Колонка
    // последняя (грабли 1.1); у всех остальных позиций пусто. Цена в тенге (`UnitPrice`) у таких позиций — ноль.
    "PriceRub",
    // Заказ на фуру (22.11.2026, `truckLoad.ts`): склад грузит не всё, что просил город. `AskedQuantity` — сколько
    // просили (когда склад закрыл позицию меньшим количеством, `Quantity` становится фактом отгрузки), `StockNote` —
    // ответ склада словами («нет на складе», «замена», «добавлено складом»). В конце (грабли 1.1), у остальных пусто.
    "AskedQuantity",
    "StockNote",
  ],
  [SHEET_TABS.BATCHES]: [
    "BatchID",
    "ReceivedAt",
    "HarvestDate",
    "FlowerType",
    "Variety",
    "Grade",
    "QuantityIn",
    "QuantityRemaining",
    "Location",
    "ReceivedByEmail",
    // Подсклад «Офис» (02.10.2026): пусто — основной склад, «office» — офис.
    // Офисная партия — отрезок основной (SourceBatchID), её приход ноль: стебли
    // уже приняты один раз. Обе колонки последние (грабли 1.1).
    "Store",
    "SourceBatchID",
  ],
  [SHEET_TABS.SHIPMENTS]: [
    "ShipmentID",
    "CreatedAt",
    "OrderID",
    "ItemID",
    "BatchID",
    "Quantity",
    "WarehouseEmail",
    "Notes",
  ],
  [SHEET_TABS.WRITEOFFS]: [
    "WriteoffID",
    "CreatedAt",
    "BatchID",
    "Quantity",
    "Reason",
    "WarehouseEmail",
  ],
  // Kind в конце (грабли 1.1): пустая ячейка — обычный прайс для клиентов,
  // «retail» — внутренняя цена для наших магазинов. Так старые строки прайса
  // остаются клиентскими без единой правки.
  [SHEET_TABS.PRICE_HISTORY]: ["Date", "FlowerType", "Variety", "Grade", "Price", "Kind"],
  [SHEET_TABS.VARIETIES]: ["FlowerType", "Variety", "Active"],
  // FlowerType дописан ПОСЛЕДНИМ (грабли 1.1). Пустой он означает строку
  // старой схемы — план на менеджера без разбивки по цветку.
  [SHEET_TABS.PLANS]: ["Period", "ManagerEmail", "TargetAmount", "TargetStems", "FlowerType"],
  // План отгрузок РОПа: одна строка — одно направление и один цветок в месяце.
  // Ключ строки — Period + Direction + FlowerType: при повторном сохранении
  // строка не дублируется, а переписывается.
  [SHEET_TABS.SHIPMENT_PLANS]: [
    "Period",
    "Direction",
    "FlowerType",
    "TargetStems",
    "TargetAmount",
    "UpdatedAt",
    "UpdatedByEmail",
  ],
  // Прогноз срезки по сортам: одна строка — сорт в неделю.
  // Ключ — Period + FlowerType + Variety.
  //
  // Колонка Grade осталась от прежней версии, где прогноз вёлся сразу с
  // разбивкой по длинам. Сейчас она НЕ используется и пишется пустой: длины
  // переехали на отдельную вкладку HarvestMix, потому что ростовку планируют
  // на весь цветок целиком, а не на каждый сорт. Колонку не удаляем — данные
  // читаются по позиции, и её удаление сдвинуло бы всё правее (грабли 1.1).
  [SHEET_TABS.HARVEST_FORECAST]: [
    "Period",
    "FlowerType",
    "Variety",
    "Grade",
    "TargetStems",
    "UpdatedAt",
    "UpdatedByEmail",
  ],
  // Ростовка: одна строка — градация в неделю, на весь цветок.
  // Ключ — Period + FlowerType + Grade.
  [SHEET_TABS.HARVEST_MIX]: [
    "Period",
    "FlowerType",
    "Grade",
    "TargetStems",
    "UpdatedAt",
    "UpdatedByEmail",
  ],
  // Рекламация: менеджер сообщает, что с заявкой не так, бухгалтер решает.
  [SHEET_TABS.CLAIMS]: [
    "ClaimID",
    "CreatedAt",
    "OrderID",
    "ManagerEmail",
    "Reason",
    "Comment",
    "Status",
    "DecidedAt",
    "AccountantEmail",
    "Decision",
  ],
  // Журнал действий по деньгам: кто, когда, с какой заявкой и что сделал.
  [SHEET_TABS.MONEY_LOG]: [
    "LogID",
    "CreatedAt",
    "ActorEmail",
    "OrderID",
    "Action",
    "Details",
    "AmountBefore",
    "AmountAfter",
  ],
  [SHEET_TABS.SETTINGS]: ["Key", "Value"],
  /**
   * Подразделение для расчёта зарплаты: у каждого свой начальник (он в Users, колонка PayrollDepartments), своя
   * норма (5- или 6-дневка — Сборка ГП считается по 6-дневке) и своё правило сверхурочных (в таблице они считались
   * только Сборке ГП и Защите растений, Сборке — с коэффициентом 0,5). DeptID — короткий код латиницей, он ложится в
   * сотрудников и в Users и не меняется; название — для людей. Farm — компания (ТОО): rose_farm или esentai
   * (коды те же, что у производств CRM); зарплата считается по двум компаниям раздельно (владелец, 28.10.2026),
   * колонка последняя (грабли 1.1).
   */
  [SHEET_TABS.PAYROLL_DEPARTMENTS]: ["DeptID", "Name", "Order", "WorkWeek", "Overtime", "OvertimeRate", "Note", "Active", "Farm"],
  /**
   * Сотрудник в штате — строка на человека, а не на месяц: приём и увольнение — датами, и по ним месяц знает,
   * кто в нём работал. Суммы здесь НЕ лежат — они в PayrollRates с датой начала действия. PayType: month — оклад за
   * норму часов, hourly — почасовой тариф день/ночь (операторы PRIVA). Employment: td — трудовой договор, gph — ГПХ.
   * TravelAddress и TravelRate — дорожные (ставка в день по адресу), считаются от дней табеля. Iin — ИИН (12 цифр),
   * по нему будущая привязка к 1С (решение владельца 28.10.2026); колонка последняя — грабли 1.1.
   */
  [SHEET_TABS.PAYROLL_EMPLOYEES]: [
    "EmployeeID",
    "FullName",
    "DeptID",
    "Position",
    "Employment",
    "PayType",
    "HiredAt",
    "FiredAt",
    "TravelAddress",
    "TravelRate",
    "Note",
    "CreatedAt",
    "CreatedBy",
    "UpdatedAt",
    "UpdatedBy",
    "Iin",
  ],
  /**
   * Ставка сотрудника с даты From: Salary1C — официальный оклад (идёт в 1С), Total — оговорённая сумма за полный
   * месяц, KPI = Total − Salary1C (неофициальная часть, так её называют в компании). Новая ставка — новая строка,
   * старые не правятся: расчёт за прошлый месяц берёт ставку, действовавшую в тот месяц. DayRate/NightRate — тариф
   * в час для почасовых (PRIVA), у остальных пусто.
   */
  [SHEET_TABS.PAYROLL_RATES]: ["RateID", "EmployeeID", "From", "Salary1C", "Kpi", "Total", "DayRate", "NightRate", "Note", "SetBy", "SetAt"],
  /**
   * Баланс рабочего времени: норма дней и часов месяца по 5- и 6-дневке. С 28.10.2026 норму считает программа по
   * календарю РК (`payroll/calendarKz.ts`); строка здесь — ПЕРЕБИВКА бухгалтера на конкретный месяц (и то, что
   * было в старой таблице до перехода).
   */
  [SHEET_TABS.PAYROLL_BALANCE]: ["Month", "Days5", "Hours5", "Days6", "Hours6", "UpdatedBy", "UpdatedAt"],
  /**
   * Дополнения к календарю РК (праздники по закону и переносы программа знает сама): Kind пусто — праздник (с
   * переносом, например Курбан-айт за год, которого ещё нет в коде), off — объявленный правительством выходной,
   * work — день объявлен рабочим. Колонка Kind — последняя (грабли 1.1).
   */
  [SHEET_TABS.PAYROLL_HOLIDAYS]: ["Date", "Name", "Kind"],
  /**
   * Табель: строка на сотрудника, месяц и смену (Shift пусто — обычная или дневная, night — ночная у почасовых
   * операторов PRIVA). Days — дни месяца одной ячейкой через «|» («8|8||Б|…»): 31 колонка не влезла бы в стандартную
   * сетку листа, а запись строки целиком остаётся одной ячейкой. Коды — `payroll/timesheet.ts`. DeptID — снимок
   * подразделения, в котором табель заполнен.
   */
  [SHEET_TABS.PAYROLL_TIMESHEET]: ["Month", "EmployeeID", "Shift", "DeptID", "Days", "UpdatedBy", "UpdatedAt"],
  /**
   * Состояние табеля подразделения за месяц: пусто — черновик, submitted — отправлен на проверку, approved —
   * принят бухгалтером, returned — возвращён начальнику с комментарием.
   */
  [SHEET_TABS.PAYROLL_TIMESHEET_STATUS]: ["Month", "DeptID", "Status", "SubmittedBy", "SubmittedAt", "ReviewedBy", "ReviewedAt", "Comment"],
  /**
   * Ручные поля ведомости на сотрудника и месяц (`payroll/payslip.ts`): SalaryOverride — «Оклада» вручную (пусто —
   * считается), Sick и Vacation — больничный и отпускные суммой, KpiDeduction — удержание с KPI, Advance, Loan, Flowers
   * (пусто — из выдач склада). Всё остальное считается и не хранится.
   */
  [SHEET_TABS.PAYROLL_ADJUST]: ["Month", "EmployeeID", "SalaryOverride", "Sick", "Vacation", "KpiDeduction", "Advance", "Loan", "Flowers", "Note", "UpdatedBy", "UpdatedAt"],
  /**
   * Выработка — строка на сотрудника, день, участок и вид работ (`payroll/work.ts`). Area — участок кодом (cut —
   * срезка, pack — сортировка и упаковка, plant — посадка и черенкование, prep — подготовка к посадке), WorkType —
   * код вида работ из закрытого списка участка, Block — блок теплицы (число, «Маточник», «Rose Farm»), Part —
   * секция блока (1–4, только у подготовки), Qty — штуки (у подготовки — 1 на блок-секцию), Hours — часы.
   * EmployeeID — карточка сотрудника; Name — ФИО снимком (у строк из старого Excel карточки может не быть, тогда
   * человека узнают по имени и по PayrollWorkNames). WorkID у загруженных из файла строк — хэш содержимого:
   * повторная загрузка того же файла ничего не дублирует.
   */
  [SHEET_TABS.PAYROLL_WORK]: ["WorkID", "Farm", "Date", "Area", "EmployeeID", "Name", "Block", "Part", "WorkType", "Qty", "Hours", "Note", "CreatedBy", "CreatedAt", "UpdatedBy", "UpdatedAt"],
  /**
   * Бюджет месяца на вид работ (как в листе «Расчёт заработной платы» книги Есентая): каждый получает долю бюджета,
   * равную его доле в выработке по этому виду (штуки или часы — `basis` у вида работ).
   */
  [SHEET_TABS.PAYROLL_WORK_BUDGETS]: ["Month", "Farm", "Area", "WorkType", "Amount", "Note", "UpdatedBy", "UpdatedAt"],
  /** Имя из старого учёта → карточка сотрудника: привязывается один раз, дальше все строки с этим именем — его. */
  [SHEET_TABS.PAYROLL_WORK_NAMES]: ["Farm", "Name", "EmployeeID", "SetBy", "SetAt"],
  /**
   * Теплица — циклы (`greenhouse/production.ts`). Цикл × блок: когда черенковали, посадили и когда планировали начать
   * срезку (как в листе «Данные по датам» книги агронома). Факт первой и последней срезки не хранится — считается по
   * учёту цветка.
   */
  [SHEET_TABS.GH_CYCLES]: ["Farm", "Cycle", "Block", "CuttingsAt", "PlantedAt", "PlannedHarvestAt", "Note", "UpdatedBy", "UpdatedAt"],
  /** Учёт цветка: строка на день, блок, сорт и категорию — штуки и вес в кг (из него средний вес стебля). */
  [SHEET_TABS.GH_HARVEST]: ["HarvestID", "Farm", "Date", "Cycle", "Block", "Variety", "Grade", "Qty", "WeightKg", "Note", "CreatedBy", "CreatedAt", "UpdatedBy", "UpdatedAt"],
  /**
   * Черенкование: Kind — код вида записи (invoice — приход по инвойсу, actual — по факту, dept_cull — брак с отделения,
   * nursery_cull — брак с рассадника, cull — выбраковка, from_stock — с маточника, to_stock — на маточник). Посажено не
   * хранится: факт − брак с отделения − брак с рассадника − тех брак (из GhWaste) − выбраковка, как в книге.
   */
  [SHEET_TABS.GH_CUTTINGS]: ["CuttingID", "Farm", "Cycle", "Date", "Block", "Part", "Line", "Variety", "Kind", "Qty", "Note", "CreatedBy", "CreatedAt", "UpdatedBy", "UpdatedAt"],
  /** Брак на блоке: Kind — код причины (dodder — повилика, tech — тех брак, mite, aphid, thrips, rust, botrytis, other). */
  [SHEET_TABS.GH_WASTE]: ["WasteID", "Farm", "Date", "Cycle", "Block", "Variety", "Qty", "Kind", "Note", "CreatedBy", "CreatedAt", "UpdatedBy", "UpdatedAt"],
  [SHEET_TABS.GH_INTAKE]: ["IntakeID", "Farm", "Date", "Flower", "Block", "Variety", "Kind", "Grade", "Reason", "Qty", "StemG", "HeadCm", "Buds", "Note", "CreatedBy", "CreatedAt", "UpdatedBy", "UpdatedAt"],
  /**
   * Цветы, которые сотрудник взял в счёт зарплаты.
   *
   * Это ОТДЕЛЬНАЯ вкладка, а не причина в списаниях, и вот почему. Списание —
   * это потеря: цветок завял, сломался, не продался. Доля списаний от приёмки
   * стоит в аналитике с ориентиром, и если подмешать туда выдачи сотрудникам,
   * показатель начнёт расти от того, что люди берут домой букеты, — то есть
   * перестанет отвечать на вопрос, ради которого заведён. Отдельная вкладка
   * стоит одной строки в схеме и навсегда разводит потери и выдачи.
   *
   * Цветок, сорт и градация записываются СНИМКОМ, хотя их можно было бы
   * подсмотреть в партии по BatchID. Это денежный документ — по нему считают
   * удержание из зарплаты, — а партии живут месяц и стираются при очистке
   * склада: через полгода строка обязана читаться сама по себе.
   *
   * Суммы в строке нет: она считается как Quantity × UnitPrice. Два поля,
   * отвечающие за одно и то же, рано или поздно разъезжаются (так уже решено
   * с оплатой по компаниям).
   */
  [SHEET_TABS.STAFF_TAKEOUTS]: [
    "TakeoutID",
    "CreatedAt",
    "Date",
    "StaffName",
    "BatchID",
    "FlowerType",
    "Variety",
    "Grade",
    "Quantity",
    "UnitPrice",
    "WarehouseEmail",
    "Note",
    // Вид выдачи, ПОСЛЕДНЕЙ колонкой (грабли 1.1): пусто — сотруднику в счёт
    // зарплаты, «company» — на нужды компании (админ. расход).
    "Kind",
  ],
  // Платежи по заявке — по строке на каждое поступление. До них у заявки была
  // одна сумма «получено всего», и второй платёж бухгалтер складывала с первым
  // в уме, а какими частями платил клиент, не видел никто. Итог по-прежнему
  // лежит в Orders.PaidAmount: он нужен всем расчётам, и собирать его из
  // журнала на каждой странице значило бы лишнее чтение (грабли 1.15).
  // Farm — какому ТОО пришли деньги (у смешанной заявки счетов два), пусто —
  // заявка одного производства.
  [SHEET_TABS.PAYMENTS]: [
    "PaymentID",
    "CreatedAt",
    "OrderID",
    "Date",
    "Amount",
    "Farm",
    "Method",
    "AccountantEmail",
    "Note",
    // За какой цветок (код): у Rose Farm в одной заявке роза и эустома, и
    // бухгалтер вносит оплату по каждому отдельно. Пусто — не разделено
    // (старые платежи); такие делятся по счёту пропорционально.
    "Flower",
  ],
  // Потенциальный клиент. Stage — код стадии (`LEAD_STAGES`), NextTouchAt —
  // когда следующий разговор (ставится вместе с касанием), ClientID — карточка
  // клиента, заведённая из лида. Сколько было касаний и когда последнее, НЕ
  // хранится: это считается из LeadTouches, и два числа об одном разъехались бы.
  [SHEET_TABS.LEADS]: [
    "LeadID",
    "CreatedAt",
    "CreatedByEmail",
    "Name",
    "City",
    "ContactPerson",
    "Phone",
    "ClientType",
    "Source",
    "Address",
    "Note",
    "ManagerEmail",
    "Stage",
    "StageChangedAt",
    "NextTouchAt",
    "LostReason",
    "ClientID",
    // Обзвон (сентябрь 2026): добавлены В КОНЕЦ (грабли 1.1). Campaign — название
    // обзвона, по нему раздают и считают итоги; Segment — группа из загруженного
    // файла («Спящий», «Только заявка»…); History — что известно из прошлой CRM
    // одной строкой; FirstSeenAt — когда человек впервые написал; PastOrders —
    // сколько раз покупал (бывших покупателей обзванивают первыми).
    "Campaign",
    "Segment",
    "History",
    "FirstSeenAt",
    "PastOrders",
    // Лиды с рекламы (13.10.2026, Земфира): Origin «ads» — завела роль «лиды с рекламы»;
    // HandedOverAt / HandedOverBy — когда и кто передал менеджеру. В конец — грабли 1.1.
    "Origin",
    "HandedOverAt",
    "HandedOverBy",
  ],
  // Касание — один разговор с лидом: канал, комментарий менеджера и, если
  // стадия сдвинулась, откуда и куда. Только дописывается.
  [SHEET_TABS.LEAD_TOUCHES]: [
    "TouchID",
    "LeadID",
    "CreatedAt",
    "ManagerEmail",
    "Channel",
    "Comment",
    "StageFrom",
    "StageTo",
    "NextTouchAt",
    // Итог звонка с экрана «Обзвон» (`CALL_OUTCOMES` в src/lib/calls.ts). У
    // касаний, записанных обычной формой, пусто.
    "Outcome",
  ],
  [SHEET_TABS.KASPI_INVOICES]: [
    "InvoiceID",
    "CreatedAt",
    "OrderID",
    "Farm",
    "Amount",
    "Phone",
    "Status",
    "KaspiInvoiceID",
    "ErrorCode",
    "ErrorMessage",
    "PaidAt",
    "PaymentID",
    "CreatedByEmail",
    "Sandbox",
    "UpdatedAt",
  ],
  // Direction — in (клиент написал) / out (ответили мы). Phone — номер
  // собеседника из chatId; MessageID — номер WhatsApp, по нему склеиваются
  // повторы (вебхук повторяется, история подтягивается второй раз). MediaURL —
  // ссылка Green API на файл; у голосового Text — расшифровка.
  [SHEET_TABS.WA_MESSAGES]: [
    "MessageID",
    "At",
    "ChatID",
    "Phone",
    "Direction",
    "Type",
    "Text",
    "MediaURL",
    "SenderName",
    "Source",
    "CreatedAt",
    // Чей номер: пусто — рабочий (бот, рассылки), «leads» — номер Земфиры (лиды с рекламы, 13.10.2026).
    "Line",
  ],
  [SHEET_TABS.BROADCASTS]: [
    "BroadcastID",
    "CreatedAt",
    "CreatedByEmail",
    "Title",
    "Text",
    "FileID",
    "FileName",
    "Status",
    "Audience",
    "StartedAt",
    "FinishedAt",
    "LastSendAt",
    "UpdatedAt",
    "Note",
    // Чей номер шлёт: пусто — рабочий, «leads» — номер Земфиры (15.10.2026). Последней — грабли 1.1.
    "Line",
    // Автопилот рассылок (17.10.2026): правило (leads / sleeping / push / fresh) и день плана. В конце — грабли 1.1.
    "Auto",
    "PlannedFor",
  ],
  [SHEET_TABS.BROADCAST_RECIPIENTS]: [
    "BroadcastID",
    "Phone",
    "Name",
    "Kind",
    "RefID",
    "ManagerEmail",
    "Status",
    "MessageID",
    "SentAt",
    "Error",
    "UpdatedAt",
    // Личный текст получателя (автопилот: «в прошлый раз брали…»); пусто — текст рассылки. Последней — грабли 1.1.
    "Text",
    // Копирайтер (24.11.2026): «СЦЕНАРИЙ|СЕГМЕНТ|ОТПРАВИТЕЛЬ» — текст получателя перед отправкой переписывает ИИ
    // (`broadcastCopy.ts`); пусто — уходит как есть. Последней — грабли 1.1.
    "Copy",
  ],
  [SHEET_TABS.WA_STATUSES]: ["MessageID", "At", "Status", "Error", "CreatedAt"],
  [SHEET_TABS.WA_FILES]: ["FileID", "CreatedAt", "CreatedByEmail", "Name", "Mime", "Size", "Part", "Data"],
  [SHEET_TABS.BROADCAST_ANALYSES]: ["BroadcastID", "CreatedAt", "CreatedBy", "Model", "Replies", "Data"],
  // Farm — последняя (грабли 1.1): строка на день И компанию; пусто — день внесён одной суммой.
  // SoldStems — проданные штуки по цветку, JSON {"rose":120}; пусто — не вносили (12.10.2026). Последней — грабли 1.1.
  [SHEET_TABS.POINT_SALES]: ["Date", "Kaspi", "Cash", "Note", "AccountantEmail", "UpdatedAt", "Farm", "SoldStems"],
  [SHEET_TABS.POINT_WRITEOFFS]: ["WriteoffID", "Date", "FlowerType", "Quantity", "Amount", "Reason", "CreatedByEmail", "CreatedAt"],
  [SHEET_TABS.WA_ORDER_DRAFTS]: [
    "DraftID",
    "CreatedAt",
    "Phone",
    "SenderName",
    "MessageID",
    "Text",
    "ItemsJSON",
    "DeliveryDate",
    "Note",
    "Status",
    "OrderID",
    "HandledByEmail",
    "HandledAt",
  ],
  // Фото для рассылок и бота (`botPhotos.ts`): сам файл — во вкладке WaFiles.
  [SHEET_TABS.BOT_PHOTOS]: [
    "PhotoID",
    "CreatedAt",
    "CreatedByEmail",
    "FlowerType",
    "Variety",
    "Grade",
    "Caption",
    "FileID",
    "FileName",
    "Active",
    "SentCount",
    "LastSentAt",
    // «info» — инфографика: клиенту один раз, для знакомства; пусто — живое фото (12.10.2026). Последней — грабли 1.1.
    "Kind",
  ],
  // Перемещение основной склад ⇄ офис: строка на партию. Direction — «to_office»
  // или «to_main»; FromBatchID → ToBatchID — откуда и куда ушли стебли.
  [SHEET_TABS.WA_LINES]: [
    "Code",
    "ManagerEmail",
    "Label",
    "Url",
    "Instance",
    "TokenEnc",
    "Active",
    "Assistant",
    "CreatedAt",
    "UpdatedAt",
    "Phone",
    "State",
    "StateAt",
  ],
  [SHEET_TABS.ASSISTANT_LOG]: [
    "LogID",
    "At",
    "Line",
    "Phone",
    "Kind",
    "MessageID",
    "Text",
    "Note",
    "ByEmail",
    "DoneAt",
  ],
  // Постоянники менеджера: пересчитывается `clientHabitsRunner` по заявкам за 90 дней; LastSentAt — когда писали
  // от имени менеджера; Active = FALSE — владелец выключил клиента из таких рассылок (пересчёт это не трогает).
  [SHEET_TABS.CLIENT_HABITS]: [
    "ClientID",
    "ManagerEmail",
    "Name",
    "Phone",
    "Orders",
    "MedianDays",
    "Weekday",
    "UsualItems",
    "AvgAmount",
    "LastOrderAt",
    "NextExpectedAt",
    "LastSentAt",
    "UpdatedAt",
    "Active",
  ],
  // Накладная клиенту: какие строки журнала отгрузок она закрывает, снимок позиций (чтобы документ не менялся от
  // поздних правок заявки), кому и с какого номера ушла, чем кончилась отправка. Только дописывается; Status и поля
  // отправки правятся.
  [SHEET_TABS.WAYBILLS]: [
    "WaybillID",
    "CreatedAt",
    "OrderID",
    "Number",
    "ShipmentIDs",
    "Doc",
    "Stems",
    "Amount",
    "Phone",
    "Line",
    "Status",
    "Note",
    "MessageID",
    "ByEmail",
    "SentAt",
  ],
  // Предзаказ на фуру. `Kind`: need — спрос под клиента (вписал менеджер города), pre — позиция запроса складу.
  // `Status`: open — в работе, done — вошло в заказ, cancelled — снято. `Answer` пуст — склад ещё не ответил.
  [SHEET_TABS.TRUCK_PLANS]: [
    "PlanID",
    "CreatedAt",
    "Kind",
    "Store",
    "TruckDay",
    "FlowerType",
    "Variety",
    "Grade",
    "Wholesale",
    "Retail",
    "Note",
    "ByEmail",
    "Status",
    "Answer",
    "AnswerNote",
    "AnsweredAt",
    "AnsweredBy",
    "DoneAt",
    "OrderIDs",
  ],
  // Приёмка фуры директором региона: что склад отгрузил по позиции заявки (с прошлой приёмки) и сколько город принял.
  // Разница — недостача, причина — в Note. Только дописывается.
  [SHEET_TABS.REGION_RECEIPTS]: [
    "ReceiptID",
    "CreatedAt",
    "OrderID",
    "Store",
    "ItemID",
    "FlowerType",
    "Variety",
    "Grade",
    "Shipped",
    "Accepted",
    "ByEmail",
    "Note",
  ],
  // Квалификация: `PersonKey` — последние 10 цифр телефона (тот же ключ человека, что в «Людях»). `Verdict`: fit /
  // later / not_ours / no_answer. `Took` — «TRUE», если менеджер записал человека на себя; `PrevOwner` — чей он был.
  [SHEET_TABS.QUALIFICATIONS]: [
    "QualID",
    "CreatedAt",
    "PersonKey",
    "ClientID",
    "LeadID",
    "Name",
    "City",
    "ManagerEmail",
    "Verdict",
    "ClientType",
    "Flowers",
    "Volume",
    "Reason",
    "Note",
    "Took",
    "PrevOwner",
    "NextTouchAt",
  ],
  [SHEET_TABS.STOCK_MOVES]: [
    "MoveID",
    "CreatedAt",
    "Direction",
    "FlowerType",
    "Variety",
    "Grade",
    "Quantity",
    "FromBatchID",
    "ToBatchID",
    "ByEmail",
    "Note",
  ],
  [SHEET_TABS.DEBT_REMINDERS]: [
    "ReminderID",
    "SentAt",
    "Phone",
    "ClientName",
    "OrderIDs",
    "Amount",
    "MessageID",
    "KaspiInvoices",
    "SentByEmail",
    "Error",
  ],
  [SHEET_TABS.BOT_CHATS]: [
    "Phone",
    "UpdatedAt",
    "Mode",
    "HumanAt",
    "HandoffAt",
    "HandoffReason",
    "LastInMessageID",
    "OurIDs",
    "Context",
    "Name",
    "BotReplies",
    // Дожим молчащего клиента (botNudge.ts): {"count","at","done"} JSON. Последней — грабли 1.1.
    "Nudge",
    // Какая инфографика (PhotoID через запятую) уже ушла этому человеку — второй раз не шлём.
    "InfoPhotos",
  ],
  [SHEET_TABS.LEAD_ANALYSES]: [
    "AnalysisID",
    "LeadID",
    "CreatedAt",
    "CreatedByEmail",
    "ManagerEmail",
    "MessagesFrom",
    "MessagesTo",
    "MessageCount",
    "Model",
    "Summary",
    "Needs",
    "Agreed",
    "NextStep",
    "NextTouchDays",
    "SuggestedStage",
    "Temperature",
    "TemperatureWhy",
    "Score",
    "Checklist",
    "Objections",
    "LostReason",
    "Advice",
    "ReplyMinutes",
    // Решение ИИ по лиду (15.10.2026, «Решения ИИ»): sell / follow_up / lost, почему и черновик сообщения.
    "Decision",
    "DecisionWhy",
    "Draft",
  ],
};

/**
 * Вид заявки.
 *
 * `REGION` — оптовый объём на город. Владелец объяснил это так: «она не продаёт
 * клиенту, а только городу двигает объём, только количество». Отсюда всё
 * остальное: контрагента нет, цены в позициях нет, счёта нет и долга нет.
 * Деньги появляются позже и с другой стороны — бухгалтер вписывает, сколько
 * по этому городу поступило.
 */
/**
 * Направления, куда цветок уходит НА РЕАЛИЗАЦИЮ, а не продаётся.
 *
 * Пожарка забирает цветок, продаёт сколько получится и платит за проданное;
 * остаток на руках у неё есть всегда. Считать такую заявку обычной продажей
 * значило бы держать её в долгах, просрочке и списке звонков вечно — бухгалтер
 * так и сказала: «там всегда будет висеть задолженность». Список закрытый, как
 * и сами направления.
 */
export const CONSIGNMENT_DIRECTIONS: string[] = ["Пожарка"];

export const ORDER_KINDS = {
  CLIENT: "",
  REGION: "region",
} as const;

export const ROLES = {
  ADMIN: "admin",
  MANAGER: "manager",
  WAREHOUSE: "warehouse",
  ACCOUNTANT: "accountant",
  SALES_HEAD: "sales_head",
  AGRONOMIST: "agronomist",
  // Розница — НАШИ СОБСТВЕННЫЕ магазины. Это не продажа наружу, а перемещение
  // цветка внутри компании, поэтому роль отдельная: у неё нет ни счёта, ни
  // долга, ни бонуса, и оплату ждать не от кого. Две роли, а не одна, потому
  // что владелец хочет жёсткую границу: алматинец не должен видеть заявки по
  // регионам и наоборот.
  RETAIL_ALMATY: "retail_almaty",
  RETAIL_REGIONS: "retail_regions",
  // Зав. подскладом «Офис»: все цветы, но только офисные партии и офисные
  // заявки (`officeStore.ts`). Производства у роли нет.
  OFFICE: "office",
  // То же плюс заявки на наши магазины Алматы (Руслан, 02.10.2026: он и менеджер
  // розницы Алматы, и склад офиса). У сотрудника одна роль — поэтому составная.
  OFFICE_RETAIL: "office_retail",
  // Лиды с рекламы (Земфира, 13.10.2026): заводит лиды из Instagram и рекламы, доводит до
  // «готов говорить о заказе» и передаёт менеджеру. Видит только свои лиды и итог по ним.
  LEADGEN: "leadgen",
  // Только зарплата (28.10.2026): начальник подразделения, кадровик или бухгалтер по ЗП, которым остальная CRM не
  // нужна. Что именно он может в модуле, решает вторая роль — PayrollRole в Users (`src/lib/payroll/access.ts`).
  PAYROLL: "payroll",
  // Маркетолог (12.11.2026, Назгуль; владелец: «будет видеть переписки, продажи и оплаты»): только смотрит —
  // переписки WhatsApp всех номеров, продажи и заявки, оплаты и долги. Ничего не пишет, не отправляет и не меняет.
  MARKETER: "marketer",
  // Квалификация клиентов (14.12.2026, Айдана; владелец: «дай ей возможность в CRM, но только по Квалификации
  // клиентов… чтобы она занималась только обзвоном и квалификацией»): открыта одна страница — её список на день
  // из закреплённого за ней пула людей (`qualify.ts`). Клиентов не ведёт, заявок, денег и склада не видит.
  QUALIFIER: "qualifier",
} as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LABELS: Record<string, string> = {
  admin: "Администратор",
  manager: "Менеджер",
  warehouse: "Зав. склад",
  accountant: "Бухгалтер",
  sales_head: "Руководитель отдела продаж",
  agronomist: "Агроном",
  retail_almaty: "Менеджер розницы (Алматы)",
  retail_regions: "Менеджер розницы (регионы)",
  office: "Склад офиса",
  office_retail: "Склад офиса + розница Алматы",
  leadgen: "Лиды с рекламы",
  payroll: "Только зарплата",
  marketer: "Маркетолог",
  qualifier: "Квалификация клиентов",
};

// ---------------------------------------------------------------------------
// Собственная розница.
//
// «Наш магазин» — не клиент. Цветок в него не продаётся, а перемещается: денег
// между нами нет, счёта нет, оплаты ждать не от кого. Выручка появится тогда,
// когда магазин продаст букет покупателю, — а это уже не про эту программу.
//
// Отсюда всё остальное: заявка в свой магазин не идёт ни в выручку, ни в
// долги, ни в бонусы менеджеров, отгрузку открывает один менеджер розницы без
// бухгалтера, и цена берётся из отдельного внутреннего прайса.
// ---------------------------------------------------------------------------

export const RETAIL_TERRITORIES = {
  ALMATY: "almaty",
  REGIONS: "regions",
} as const;
export type RetailTerritory = (typeof RETAIL_TERRITORIES)[keyof typeof RETAIL_TERRITORIES];

export const RETAIL_LABELS: Record<string, string> = {
  almaty: "Розница Алматы",
  regions: "Розница регионы",
};

/** Короткая подпись — для строки в таблице, где длинная не помещается. */
export const RETAIL_SHORT_LABELS: Record<string, string> = {
  almaty: "Алматы",
  regions: "Регионы",
};

/**
 * Какой розницей заведует роль. У остальных ролей — null, и это значит «не
 * розничный менеджер», а не «вся розница»: право видеть чужие магазины должно
 * появляться явно, а не по умолчанию (грабли 1.10 — ошибка закрывает доступ).
 */
export const RETAIL_TERRITORY_BY_ROLE: Record<string, RetailTerritory> = {
  [ROLES.RETAIL_ALMATY]: RETAIL_TERRITORIES.ALMATY,
  [ROLES.RETAIL_REGIONS]: RETAIL_TERRITORIES.REGIONS,
  [ROLES.OFFICE_RETAIL]: RETAIL_TERRITORIES.ALMATY,
};

export const RETAIL_ROLES: string[] = [ROLES.RETAIL_ALMATY, ROLES.RETAIL_REGIONS, ROLES.OFFICE_RETAIL];

export const RETAIL_ORDER: string[] = [RETAIL_TERRITORIES.ALMATY, RETAIL_TERRITORIES.REGIONS];

/**
 * Города, где у нас есть своя розница в регионах.
 *
 * Список ЗАКРЫТЫЙ и лежит в коде, а не в таблице, — по той же причине, что и
 * направления отгрузки: свободный ввод за месяц даёт «Усть-Каменогорск»,
 * «Усть-каменогорск» и «УКА», и разрез перестаёт считаться. Новый город
 * дописывается в конец списка одной строкой, и по нему сразу появляется
 * вкладка.
 *
 * Контрагент здесь — ГОРОД ЦЕЛИКОМ, а не отдельные точки: зав. складом заказывает
 * на весь город одной заявкой, а дальше развозит сама. Так решил владелец.
 */
export const RETAIL_REGION_CITIES = ["Астана", "Семей", "Усть-Каменогорск"] as const;
export type RetailRegionCity = (typeof RETAIL_REGION_CITIES)[number];

export function retailLabel(territory: string | null | undefined): string {
  if (!territory) return "";
  return RETAIL_LABELS[territory] ?? territory;
}

/**
 * Роли, у которых колонка Farm в таблице Users имеет смысл: они работают по
 * одному производству. У остальных ролей она не влияет ни на что.
 */
export const FARM_BOUND_ROLES: string[] = [ROLES.WAREHOUSE, ROLES.AGRONOMIST];

export function isFarmBoundRole(role: string | null | undefined): boolean {
  return !!role && FARM_BOUND_ROLES.includes(role);
}

// ---------------------------------------------------------------------------
// Готовность заявки к сборке — те самые «две зелёные галочки»:
// менеджер окончательно согласовал заявку с клиентом, бухгалтер увидел деньги.
// Склад собирает такие заявки в первую очередь; неоплаченные видны, но помечены.
// ---------------------------------------------------------------------------

/** Как принимают деньги. Список короткий намеренно — бухгалтеру меньше кликов. */
export const PAYMENT_METHODS = ["Каспи", "Наличные", "Оплата по реквизитам"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Смешанная оплата: часть картой, часть наличными, часть по реквизитам — просьба
 * бухгалтера. Это НЕ способ отдельного платежа (у каждого поступления способ
 * один), а вид оплаты ЗАЯВКИ: так её помечает менеджер, если клиент заранее
 * сказал, что заплатит по-разному, и так же она помечается сама, когда платежи
 * пришли разными способами.
 */
export const MIXED_PAYMENT_METHOD = "Смешанная";
/** Что можно выбрать как вид оплаты заявки: способы плюс «смешанная». */
export const ORDER_PAYMENT_METHODS: string[] = [...PAYMENT_METHODS, MIXED_PAYMENT_METHOD];

/**
 * Клиент платит по счёту на реквизиты (12.10.2026, владелец: «если менеджер ставит оплата по
 * реквизитам, то он не должен уходить на выставление Kaspi-счёта — он оплачивает по счёту, а
 * Юлия потом подтверждает, что оплата села»). Такой заявке Kaspi-счёт не выставляется сам
 * (напоминания о долге), а в панели оплаты главное действие — внести поступление на счёт.
 */
export const BANK_TRANSFER_METHOD: PaymentMethod = "Оплата по реквизитам";
export const paysByBankTransfer = (method: string | null | undefined) => (method || "").trim() === BANK_TRANSFER_METHOD;

/** Через сколько дней после даты доставки долг считается просроченным. */
export const DEBT_OVERDUE_DAYS = 3;

/**
 * Копеечный допуск при сравнении денег. Оплата 799 999,999 ₸ по счёту на
 * 800 000 ₸ — это оплачено целиком, а не «не хватает копейки»: иначе заявка
 * навсегда зависла бы в долгах из-за округления при пересчёте.
 */
export const MONEY_EPSILON = 1;

// ---------------------------------------------------------------------------
// Рекламации.
//
// Клиент жалуется менеджеру, а деньги правит бухгалтер — значит это разговор
// двух ролей, и его надо где-то хранить. Менеджер заводит рекламацию на своей
// заявке, бухгалтер её проводит (пересчитывает заявку) или отклоняет.
// Так решил владелец: «менеджер заводит, бухгалтер решает».
// ---------------------------------------------------------------------------

/** Причины рекламации. Список закрытый: свободный ввод не сводится в отчёт. */
export const CLAIM_REASONS = [
  "Брак",
  "Пересорт",
  "Недовоз",
  "Опоздание",
  "Ошибка в цене",
  "Другое",
] as const;
export type ClaimReason = (typeof CLAIM_REASONS)[number];

export const CLAIM_STATUSES = {
  NEW: "new",
  ACCEPTED: "accepted",
  REJECTED: "rejected",
} as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[keyof typeof CLAIM_STATUSES];

export const CLAIM_STATUS_LABELS: Record<string, string> = {
  new: "Ждёт решения",
  accepted: "Проведена",
  rejected: "Отклонена",
};

/**
 * Что записывается в журнал действий по деньгам. Строки короткие и постоянные:
 * по ним потом фильтруют, а человеческую подпись даёт MONEY_LOG_LABELS.
 */
export const MONEY_LOG_ACTIONS = {
  PAYMENT: "payment",
  PAYMENT_CLEARED: "payment_cleared",
  RECALCULATED: "recalculated",
  CLAIM_CREATED: "claim_created",
  CLAIM_ACCEPTED: "claim_accepted",
  CLAIM_REJECTED: "claim_rejected",
  PROMISE: "promise",
  ORDER_CANCELLED: "order_cancelled",
  MANAGER_CONFIRMED: "manager_confirmed",
  ORDER_EDITED: "order_edited",
  INVOICE_SENT: "invoice_sent",
  ORDER_DELETED: "order_deleted",
  // Зав. складом поправила свои позиции: заказали одно, в холодильнике другое.
  WAREHOUSE_ADJUSTED: "warehouse_adjusted",
  // Отдельный платёж по заявке и его удаление (ошибся суммой — удалил).
  PAYMENT_ADDED: "payment_added",
  PAYMENT_REMOVED: "payment_removed",
  REALIZATION_1C: "realization_1c",
  // Часть заявки вернули (клиент не взял) или переместили в наш магазин.
  ITEMS_RETURNED: "items_returned",
  // Точка на базаре: выручка за день (Kaspi и наличные).
  POINT_DAY: "point_day",
  // Склад исправил ошибочную приёмку: удалил или поправил нетронутую партию (`batchFix.ts`).
  BATCH_FIXED: "batch_fixed",
  // Склад отгрузил подтверждённую заявку без полной оплаты (`canShipUnpaid`, 14.10.2026).
  SHIPPED_UNPAID: "shipped_unpaid",
} as const;
export type MoneyLogAction = (typeof MONEY_LOG_ACTIONS)[keyof typeof MONEY_LOG_ACTIONS];

export const MONEY_LOG_LABELS: Record<string, string> = {
  point_day: "Выручка точки на базаре",
  batch_fixed: "Исправлена приёмка",
  shipped_unpaid: "Отгружено без полной оплаты",
  order_cancelled: "Заявка отменена",
  manager_confirmed: "Подтверждение менеджера",
  order_edited: "Заявка изменена",
  invoice_sent: "Счёт клиенту",
  order_deleted: "Заявка удалена",
  warehouse_adjusted: "Правка склада",
  payment_added: "Платёж",
  payment_removed: "Платёж удалён",
  realization_1c: "Номер реализации 1С",
  items_returned: "Возврат / в магазин",
  payment: "Оплата",
  payment_cleared: "Оплата снята",
  recalculated: "Пересчёт заявки",
  claim_created: "Рекламация подана",
  claim_accepted: "Рекламация проведена",
  claim_rejected: "Рекламация отклонена",
  promise: "Обещание оплаты",
};

// ---------------------------------------------------------------------------
// Бонусы менеджеров. Процент зависит от типа цветка и совпадает с делением по
// производствам: Rose Farm (роза, эустома) — 1,5 %, Есентай (хризантема) — 2 %.
//
// Бонус считается ТОЛЬКО с оплаченных заявок: пока бухгалтер не отметила деньги,
// бонуса нет. Так менеджер заинтересован довести оплату до конца.
// ---------------------------------------------------------------------------

export const BONUS_RATE_BY_FLOWER_TYPE: Record<string, number> = {
  rose: 0.015,
  eustoma: 0.015,
  chrysanthemum: 0.02,
  // Хризантема Rose Farm (03.11.2026, владелец: «2 %, как хризантема») — ставка по цветку, а не по хозяйству.
  chrysanthemum_rf: 0.02,
};

export function bonusRateFor(flowerType: string): number {
  return BONUS_RATE_BY_FLOWER_TYPE[flowerType] ?? 0;
}

export const FLOWER_TYPES = {
  ROSE: "rose",
  CHRYSANTHEMUM: "chrysanthemum",
  // Хризантема, выращенная в Rose Farm (03.11.2026, владелец: «есть хриза на розах и есть хриза на Есентае; стоки,
  // ответственные лица и всё остальное тоже должно быть прописано»). Отдельный ТОВАР, а не признак партии: свой склад и
  // остаток, свой прайс, счёт и оплата от ТОО Rose Farm, отгружает и списывает зав. складом Rose Farm, Есентай её не видит.
  // Всё «по хозяйству» (`getFarmFor`, разделение склада, счета, оплата, изоляция) работает от типа цветка само; всё «как у
  // хризантемы» (категории, слово «категория», сорта, ликвид) — через `baseFlowerType()` / `isChrysanthemum()`.
  CHRYSANTHEMUM_RF: "chrysanthemum_rf",
  EUSTOMA: "eustoma",
} as const;
export type FlowerType = (typeof FLOWER_TYPES)[keyof typeof FLOWER_TYPES];

/** Хризантема любого хозяйства. */
export const CHRYSANTHEMUM_TYPES: string[] = [FLOWER_TYPES.CHRYSANTHEMUM, FLOWER_TYPES.CHRYSANTHEMUM_RF];

export function isChrysanthemum(flowerType: string | null | undefined): boolean {
  return !!flowerType && CHRYSANTHEMUM_TYPES.includes(flowerType);
}

/** Цветок «по сути», без хозяйства: хризантема Rose Farm — это хризантема (категории, сорта, слова). */
export function baseFlowerType(flowerType: string): string {
  return flowerType === FLOWER_TYPES.CHRYSANTHEMUM_RF ? FLOWER_TYPES.CHRYSANTHEMUM : flowerType;
}

/** Общий порядок цветков на экранах и в отчётах. */
export const FLOWER_ORDER_ALL: string[] = ["rose", "chrysanthemum", "chrysanthemum_rf", "eustoma"];

// ---------------------------------------------------------------------------
// Производства (ТОО). Каждый тип цветка выращивает своё хозяйство, и у каждого
// хозяйства свой зав. складом: он видит, принимает и отгружает только свой цветок.
// ---------------------------------------------------------------------------

export const FARMS = {
  ROSE_FARM: "rose_farm",
  ESENTAI: "esentai",
} as const;
export type Farm = (typeof FARMS)[keyof typeof FARMS];

export const FARM_LABELS: Record<string, string> = {
  rose_farm: "Rose Farm",
  esentai: "Есентай Агро Хим",
};

/** Какому производству принадлежит тип цветка. */
export const FARM_BY_FLOWER_TYPE: Record<string, Farm> = {
  rose: FARMS.ROSE_FARM,
  eustoma: FARMS.ROSE_FARM,
  chrysanthemum: FARMS.ESENTAI,
  chrysanthemum_rf: FARMS.ROSE_FARM,
};

/** Какие типы цветка выращивает производство (порядок важен для интерфейса). */
export const FLOWER_TYPES_BY_FARM: Record<string, string[]> = {
  rose_farm: ["rose", "eustoma", "chrysanthemum_rf"],
  esentai: ["chrysanthemum"],
};

export const FARM_ORDER: string[] = [FARMS.ROSE_FARM, FARMS.ESENTAI];

export function getFarmFor(flowerType: string): Farm | null {
  return FARM_BY_FLOWER_TYPE[flowerType] ?? null;
}

export function farmLabel(farm: string | null | undefined): string {
  if (!farm) return "Все производства";
  return FARM_LABELS[farm] ?? farm;
}

/**
 * Типы цветка, доступные пользователю: зав. складом видит только своё
 * производство, менеджеры и администратор — всё.
 */
export function flowerTypesForFarm(farm: string | null | undefined): string[] {
  if (!farm) return Object.keys(FARM_BY_FLOWER_TYPE);
  return FLOWER_TYPES_BY_FARM[farm] ?? [];
}

export const FLOWER_TYPE_LABELS: Record<string, string> = {
  rose: "Роза",
  chrysanthemum: "Хризантема",
  chrysanthemum_rf: "Хризантема Rose Farm",
  eustoma: "Эустома",
};

/**
 * Подпись цветка там, где его ВЫБИРАЮТ (заявка, приёмка, выдача, прайс): хризантема двух хозяйств, и обе строки
 * должны называть хозяйство — «Хризантема Есентай» и «Хризантема Rose Farm». В текстах клиенту остаётся
 * `FLOWER_TYPE_LABELS` («Хризантема»).
 */
export function flowerPickLabel(flowerType: string): string {
  if (flowerType === FLOWER_TYPES.CHRYSANTHEMUM) return "Хризантема Есентай";
  return FLOWER_TYPE_LABELS[flowerType] ?? flowerType;
}

/** То же во множественном числе — вкладки прайса и склада. */
export function flowerPickLabelPlural(flowerType: string): string {
  if (flowerType === FLOWER_TYPES.CHRYSANTHEMUM) return "Хризантемы Есентай";
  return FLOWER_TYPE_LABELS_PLURAL[flowerType] ?? flowerType;
}

/** Множественная форма — для заголовков разделов («Розы», «Хризантемы»). */
export const FLOWER_TYPE_LABELS_PLURAL: Record<string, string> = {
  rose: "Розы",
  // Во множественном — заголовки внутренних экранов (склад, прайс, планы, аналитика): хозяйство названо у обеих.
  chrysanthemum: "Хризантемы Есентай",
  chrysanthemum_rf: "Хризантемы Rose Farm",
  eustoma: "Эустома",
};

// ---------------------------------------------------------------------------
// Градации товара.
//
// У роз это длина стебля в сантиметрах (плюс отдельные позиции, которые по
// длине не меряются), у хризантем — категория качества. Значения хранятся в
// таблице как есть (строкой), поэтому список можно расширить, просто дописав
// сюда новый вариант — данные, записанные раньше, от этого не сломаются.
// ---------------------------------------------------------------------------

// Порядок в списке — не формальность: он же порядок строк на складе, в прайсе и
// в выпадающих списках. Владелец мыслит именно так: сначала длины по возрастанию,
// потом мини-микс, потом второй сорт по длинам, и только в конце то, что уже не
// про длину (B-quality и уценка). Менять порядок можно, данные от этого не едут —
// градации хранятся значением, а не номером.
export const ROSE_GRADES = [
  "40",
  "50",
  "60",
  "70",
  "80",
  "90",
  "100",
  "Мини-микс",
  // Второй сорт хозяйство считает ПО ДЛИНАМ, а не одной кучей: в утреннем стоке
  // и в срезе он приходит строками «2 сорт 40 см», «2 сорт 50 см». Поэтому это
  // отдельные градации, а не общий «B-quality» — иначе длина второго сорта
  // терялась бы навсегда. В высшую категорию выхода они не входят (см.
  // TOP_GRADES_BY_FLOWER_TYPE): второй сорт высшим не бывает.
  "40 (2 сорт)",
  "50 (2 сорт)",
  "60 (2 сорт)",
  "70 (2 сорт)",
  "B-quality",
  "Уценка",
] as const;

export const CHRYSANTHEMUM_GRADES = [
  "Высшая",
  "Первая",
  "Вторая",
  "Третья",
  "Четвёртая",
  "Мини-микс",
  // Из рабочего файла срезки хозяйства. «Брак» держим отдельно от «Уценки»:
  // уценка — решение о цене, брак — состояние цветка, и слить их значило бы
  // перестать видеть, сколько теряется на качестве (в первом же срезе — 1 955
  // стеблей из 19 410, каждый десятый).
  "Нераскрывшийся",
  "Брак",
  "Уценка",
] as const;

export const EUSTOMA_GRADES = ["Стандарт", "50", "Мини-микс", "Уценка"] as const;

export const GRADES_BY_FLOWER_TYPE: Record<string, readonly string[]> = {
  rose: ROSE_GRADES,
  chrysanthemum: CHRYSANTHEMUM_GRADES,
  chrysanthemum_rf: CHRYSANTHEMUM_GRADES,
  eustoma: EUSTOMA_GRADES,
};

// ---------------------------------------------------------------------------
// Сорта, которые выращивает хозяйство. Это значения по умолчанию: они попадают
// на вкладку Varieties при первом запуске setup-sheet, а дальше список ведётся
// прямо в Google-таблице — добавить новый сорт можно строкой в таблице, без
// изменения кода.
// ---------------------------------------------------------------------------

export const DEFAULT_VARIETIES: Record<string, string[]> = {
  rose: [
    "Prestige",
    "Red Naomi",
    "Avalanche",
    "Peach Avalanche",
    "Love Lydia",
    "Revival",
    "Anna Karina",
    "Whisky",
    "Odiliy",
    "Jana",
    "Kamala",
    "Candy Avalanche",
    "Jumilia",
    "Misty Bubbles",
    "Red Eagle",
    "Con Amore",
    "Julieta Spray",
    "Blanchette",
    "Mix",
    // Мини-микс продаётся тремя разными вещами, и в стоке они идут отдельными
    // колонками — держим их отдельными сортами, иначе 21 500 стеблей слились бы
    // в одну строку, по которой ничего не решишь.
    "Мини-микс одноголовые",
    "Мини-микс кустовые",
    "Мини-микс пионовидные",
  ],
  // Сорта хризантемы из ассортиментного листа хозяйства. Часть сейчас с нулевым
  // остатком — держим в справочнике всё равно: склад выбирает сорт из списка, и
  // отсутствие сорта заставило бы вписывать его руками с ошибками.
  chrysanthemum: [
    "Altaj",
    "Altay yellow",
    "Bacardy",
    "Bigoudi Purple",
    "Bigoudi Red",
    "Топспин",
    "Chik",
    "Карма пинк",
    "Ламира ред",
    "Ассортимент",
  ],
  eustoma: ["Alissa White", "Alissa Pink", "Corelli Pink"],
};
// Хризантема Rose Farm — те же сорта, пока во вкладке Varieties нет своих строк (`listVarietiesByType` берёт тогда сорта
// хризантемы из таблицы).
DEFAULT_VARIETIES.chrysanthemum_rf = [...DEFAULT_VARIETIES.chrysanthemum];

/** Как называется поле градации в интерфейсе — у роз это длина, у хризантем категория. */
export const GRADE_LABELS: Record<string, string> = {
  rose: "Длина",
  chrysanthemum: "Категория",
  chrysanthemum_rf: "Категория",
  eustoma: "Длина",
};

export function getGradesFor(flowerType: string): readonly string[] {
  return GRADES_BY_FLOWER_TYPE[flowerType] ?? [];
}

/** Сорт «Мини-микс …» — это сам мини-микс: длины у него нет. */
export function isMiniMixVariety(variety: string | null | undefined): boolean {
  return /^мини-?микс/i.test(String(variety ?? "").trim());
}

/**
 * Градация позиции с учётом сорта: у «Мини-микс одноголовые / кустовые /
 * пионовидные» градация всегда «Мини-микс» — партии лежат именно так. 04.10.2026
 * заявка ушла с «Мини-микс одноголовые, 40 см», и склад не мог её отгрузить.
 */
export function gradeForVariety(flowerType: string, variety: string, grade: string): string {
  if (isMiniMixVariety(variety) && getGradesFor(flowerType).includes("Мини-микс")) return "Мини-микс";
  return grade;
}

/**
 * Место градации в «правильном» порядке цветка — 40, 50, 60… мини-микс, 2 сорт.
 *
 * По нему сортируются ростовки везде, где их видит человек: диапазоны хранения
 * и «Подробно по позициям» на главной, разрезы в аналитике. Сортировать их по
 * количеству нельзя: длины — это шкала, и когда 60 см стоит выше 40 см просто
 * потому, что её больше, глаз каждый раз ищет строку заново.
 *
 * Незнакомая градация (кто-то вписал руками в таблицу) уходит в конец, но не
 * теряется.
 */
export function gradeOrder(flowerType: string, grade: string): number {
  const list = GRADES_BY_FLOWER_TYPE[flowerType] ?? [];
  const idx = list.indexOf(grade.trim());
  return idx === -1 ? list.length : idx;
}

/** Сравнение градаций одного цветка для sort(). */
export function compareGrades(flowerType: string, a: string, b: string): number {
  return gradeOrder(flowerType, a) - gradeOrder(flowerType, b) || a.localeCompare(b, "ru");
}

/** Отображение значения: числовые длины показываем с «см», остальные — как есть. */
export function formatGrade(grade: string): string {
  if (!grade) return "—";
  return /^\d+$/.test(grade) ? `${grade} см` : grade;
}

// ---------------------------------------------------------------------------
// Направления отгрузки. По ним руководитель отдела продаж ставит месячный план:
// сколько стеблей и на какую сумму планируется отгрузить в каждое.
//
// Список ведётся здесь, а не в таблице, намеренно: направлений мало, они
// меняются раз в год, а фиксированный список не даёт наплодить «Астана»,
// «астана» и «Астана ' » — иначе план развалится на три несводимые строки.
// Чтобы добавить направление, допишите строку В КОНЕЦ списка: уже сохранённые
// планы хранятся по названию, поэтому переименование старого направления
// «потеряет» его цифры, а добавление нового ничего не ломает.
// ---------------------------------------------------------------------------

/**
 * Направления сгруппированы по смыслу: внутренние регионы, экспорт, пожарка и
 * остальное. Группа — это не украшение интерфейса: по ней считаются подытоги,
 * и распределять остаток срезки удобно сразу на блок, а не тыкать в каждое
 * направление отдельно.
 *
 * Плоский список направлений выводится отсюда же (SHIPMENT_DIRECTIONS), чтобы
 * список и группировка не могли разойтись: направление, забытое в группе,
 * просто перестало бы существовать.
 */
export const DIRECTION_GROUPS = [
  {
    key: "regions",
    label: "Регионы Казахстана",
    directions: ["Астана", "Караганда", "Семей", "Усть-Каменогорск"],
  },
  { key: "export", label: "Экспорт", directions: ["Киргизия", "РФ"] },
  { key: "fire", label: "Пожарка", directions: ["Пожарка"] },
  { key: "retail", label: "Ритейл и прочее", directions: ["Магазины-ритейл", "Другие"] },
] as const;

export type DirectionGroupKey = (typeof DIRECTION_GROUPS)[number]["key"];

export const SHIPMENT_DIRECTIONS: string[] = DIRECTION_GROUPS.flatMap((g) => [...g.directions]);

export function isKnownDirection(value: string): boolean {
  return SHIPMENT_DIRECTIONS.includes(value);
}

/** В какой блок входит направление. */
export function groupOfDirection(direction: string): (typeof DIRECTION_GROUPS)[number] | null {
  return (
    DIRECTION_GROUPS.find((g) => (g.directions as readonly string[]).includes(direction)) ?? null
  );
}

// ---------------------------------------------------------------------------
// Высшая категория выхода.
//
// Агроном планирует ростовку — сколько стеблей какой длины (у розы и эустомы)
// или какой категории (у хризантемы) он рассчитывает срезать. Из этой ростовки
// система сама считает выход высшей категории: доля стеблей, попавших в
// перечисленные ниже градации.
//
// У хризантемы «высшая» — это прямо названная категория. У розы категории нет,
// её роль играет длина: чем длиннее стебель, тем выше сорт и цена, поэтому
// высшей считаем 70 см и длиннее. Если в хозяйстве принята другая граница —
// поменяйте список здесь, пересчёт по всем месяцам произойдёт сам.
// ---------------------------------------------------------------------------

export const TOP_GRADES_BY_FLOWER_TYPE: Record<string, string[]> = {
  // 70 см у розы высшей категорией НЕ считается — так сказал владелец. Высшая
  // роза начинается с 80 см; всё, что короче, это обычный товарный цветок.
  rose: ["80", "90", "100"],
  chrysanthemum: ["Высшая"],
  chrysanthemum_rf: ["Высшая"],
  eustoma: ["Стандарт"],
};

/**
 * Ликвидное качество — то, что уходит с рынка без уговоров и скидок.
 *
 * У хризантемы это прямо названные владельцем «Высшая», «Первая» и «Вторая»:
 * третья и четвёртая уже продаются тяжело. У розы ликвид — весь первый сорт по
 * длинам; мини-микс, второй сорт, B-quality и уценка в него не входят. У
 * эустомы — стандарт и пятидесятка.
 *
 * Это бизнес-решение, а не техническое: если в хозяйстве считают иначе, здесь
 * меняется одна строка, и доля ликвида пересчитывается на всех страницах.
 */
export const LIQUID_GRADES_BY_FLOWER_TYPE: Record<string, string[]> = {
  rose: ["40", "50", "60", "70", "80", "90", "100"],
  chrysanthemum: ["Высшая", "Первая", "Вторая"],
  chrysanthemum_rf: ["Высшая", "Первая", "Вторая"],
  eustoma: ["Стандарт", "50"],
};

export function isLiquidGrade(flowerType: string, grade: string): boolean {
  return (LIQUID_GRADES_BY_FLOWER_TYPE[flowerType] ?? []).includes(grade.trim());
}

/** Человеческое название градации: у розы и эустомы «ростовка», у хризантемы «категория». */
const GRADE_NOUN: Record<string, [string, string, string]> = {
  rose: ["ростовка", "ростовки", "ростовок"],
  eustoma: ["ростовка", "ростовки", "ростовок"],
  chrysanthemum: ["категория", "категории", "категорий"],
  chrysanthemum_rf: ["категория", "категории", "категорий"],
};

/**
 * «7 ростовок» для розы и «7 категорий» для хризантемы.
 *
 * Владелец отдельно попросил: у хризантемы слова «ростовка» быть не должно —
 * она не меряется длиной, у неё качество. Для смешанного списка (когда на
 * экране сразу все цветки) есть нейтральное «позиция».
 */
export function gradeNoun(flowerType: string | null, count: number): string {
  const forms = flowerType ? GRADE_NOUN[flowerType] : undefined;
  const [one, few, many] = forms ?? ["позиция", "позиции", "позиций"];
  const t = Math.abs(count) % 100;
  const o = t % 10;
  if (t > 10 && t < 20) return many;
  if (o > 1 && o < 5) return few;
  if (o === 1) return one;
  return many;
}

/** Заголовок колонки: «Ростовка» или «Категория». */
export function gradeColumnLabel(flowerType: string | null): string {
  if (!flowerType) return "Позиция";
  return isChrysanthemum(flowerType) ? "Категория" : "Ростовка";
}

/**
 * То же самое для списка, где цветков может быть несколько: у Rose Farm это
 * роза и эустома — обе меряются длиной, поэтому «Ростовка»; у Есентая одна
 * хризантема — «Категория»; когда на экране все три, честнее написать оба слова.
 */
export function gradeColumnLabelFor(flowerTypes: readonly string[]): string {
  const set = new Set(flowerTypes);
  if (set.size === 0) return "Позиция";
  const hasChrysanthemum = Array.from(set).some(isChrysanthemum);
  const hasOther = Array.from(set).some((t) => !isChrysanthemum(t));
  if (hasChrysanthemum && hasOther) return "Ростовка и категория";
  return hasChrysanthemum ? "Категория" : "Ростовка";
}

/** «5 ростовок» / «5 категорий» / «5 позиций» — по составу списка. */
export function gradeNounFor(flowerTypes: readonly string[], count: number): string {
  const set = new Set(flowerTypes);
  const hasChrysanthemum = Array.from(set).some(isChrysanthemum);
  const hasOther = Array.from(set).some((t) => !isChrysanthemum(t));
  if (set.size === 0 || (hasChrysanthemum && hasOther)) return gradeNoun(null, count);
  return gradeNoun(hasChrysanthemum ? "chrysanthemum" : "rose", count);
}

export function isTopGrade(flowerType: string, grade: string): boolean {
  return (TOP_GRADES_BY_FLOWER_TYPE[flowerType] ?? []).includes(grade);
}

/** Человеческая подпись «что считается высшей категорией» — для интерфейса. */
export function topGradeHint(flowerType: string): string {
  const grades = TOP_GRADES_BY_FLOWER_TYPE[flowerType] ?? [];
  if (grades.length === 0) return "не задано";
  return grades.map(formatGrade).join(", ");
}

// ---------------------------------------------------------------------------
// Период планирования — месяц в виде «2026-09». И планы продаж, и план
// отгрузок, и прогноз срезки живут в одном формате, чтобы их можно было
// класть рядом в один отчёт.
// ---------------------------------------------------------------------------

const MONTH_NAMES = [
  "январь",
  "февраль",
  "март",
  "апрель",
  "май",
  "июнь",
  "июль",
  "август",
  "сентябрь",
  "октябрь",
  "ноябрь",
  "декабрь",
];

/** «2026-09» → «сентябрь 2026». */
export function periodLabel(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return period;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return period;
  return `${MONTH_NAMES[month - 1]} ${match[1]}`;
}

/** Месяц указанной даты в формате «2026-09» (по местному времени, не UTC). */
export function periodOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** Сдвиг месяца: periodShift("2026-01", -1) === "2025-12". */
export function periodShift(period: string, months: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return period;
  const date = new Date(Number(match[1]), Number(match[2]) - 1 + months, 1);
  return periodOf(date);
}

export function isValidPeriod(period: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

// ---------------------------------------------------------------------------
// Недели внутри месяца.
//
// План отгрузок и прогноз срезки ведутся по неделям — так точнее, чем одной
// цифрой на месяц. Но месяц при этом остаётся главной единицей: он и в отчётах,
// и в планах менеджеров, и в разговоре.
//
// Поэтому неделя здесь — не «ISO-неделя года», а отрезок ВНУТРИ месяца:
// начинается с понедельника, но обрезается границами месяца. Первая и последняя
// недели могут быть короче семи дней — и это честно, потому что оставшиеся дни
// принадлежат соседнему месяцу.
//
// Плата за такой выбор — короткие недели по краям. Выигрыш важнее: сумма недель
// ТОЧНО равна месяцу. Возьми мы обычные ISO-недели, неделя на стыке месяцев
// попадала бы в оба сразу, и «план на сентябрь» перестал бы сходиться с суммой
// своих недель — а это ровно то, ради чего всё и затевалось.
//
// Код недели: «2026-09-W1». Месяц из него всегда восстанавливается.
// ---------------------------------------------------------------------------

export interface PlanWeek {
  /** «2026-09-W1» */
  code: string;
  /** 1…5 */
  index: number;
  /** ISO-дата первого дня, «2026-09-01» */
  from: string;
  /** ISO-дата последнего дня */
  to: string;
  /** «1–6 сентября» */
  label: string;
  /** «1–6» — для узких колонок */
  shortLabel: string;
  /** Сколько дней в этой неделе (у крайних бывает меньше семи). */
  days: number;
}

const MONTH_NAMES_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

/** Разбивает месяц на недели: с понедельника, но не выходя за границы месяца. */
export function weeksOfMonth(period: string): PlanWeek[] {
  if (!isValidPeriod(period)) return [];
  const [yearStr, monthStr] = period.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);

  // День 0 следующего месяца — это последний день текущего; так же корректно
  // отрабатывает февраль високосного года, без отдельной проверки.
  const lastDay = new Date(year, month, 0).getDate();

  const weeks: PlanWeek[] = [];
  let dayFrom = 1;
  let index = 1;

  while (dayFrom <= lastDay) {
    const cursor = new Date(year, month - 1, dayFrom);
    // getDay(): 0 — воскресенье. Приводим к понедельнику как нулю.
    const weekday = (cursor.getDay() + 6) % 7;
    const dayTo = Math.min(dayFrom + (6 - weekday), lastDay);

    weeks.push({
      code: `${period}-W${index}`,
      index,
      from: isoDate(new Date(year, month - 1, dayFrom)),
      to: isoDate(new Date(year, month - 1, dayTo)),
      label:
        dayFrom === dayTo
          ? `${dayFrom} ${MONTH_NAMES_GENITIVE[month - 1]}`
          : `${dayFrom}–${dayTo} ${MONTH_NAMES_GENITIVE[month - 1]}`,
      shortLabel: dayFrom === dayTo ? `${dayFrom}` : `${dayFrom}–${dayTo}`,
      days: dayTo - dayFrom + 1,
    });

    dayFrom = dayTo + 1;
    index++;
  }

  return weeks;
}

export function isValidWeekCode(code: string): boolean {
  const match = /^(\d{4}-\d{2})-W(\d)$/.exec(code);
  if (!match) return false;
  const weeks = weeksOfMonth(match[1]);
  const index = Number(match[2]);
  return index >= 1 && index <= weeks.length;
}

/** «2026-09-W3» → «2026-09». Для месячной строки возвращает её саму. */
export function monthOfWeek(code: string): string {
  const match = /^(\d{4}-\d{2})(?:-W\d)?$/.exec(code);
  return match ? match[1] : "";
}

export function weekIndexOf(code: string): number {
  const match = /-W(\d)$/.exec(code);
  return match ? Number(match[1]) : 0;
}

/** Неделя, в которую попадает дата (для «текущей недели» по умолчанию). */
export function weekOfDate(date: Date): string {
  const period = periodOf(date);
  const day = date.getDate();
  const week = weeksOfMonth(period).find(
    (w) => day >= Number(w.from.slice(-2)) && day <= Number(w.to.slice(-2))
  );
  return week?.code ?? `${period}-W1`;
}

/** «2026-09-W1» → «1–6 сентября». */
export function weekLabel(code: string): string {
  const period = monthOfWeek(code);
  const week = weeksOfMonth(period).find((w) => w.code === code);
  return week ? week.label : code;
}

export const ORDER_STATUSES = {
  NEW: "new",
  IN_PROGRESS: "in_progress",
  READY: "ready",
  SHIPPED: "shipped",
  CANCELLED: "cancelled",
} as const;
export type OrderStatus = (typeof ORDER_STATUSES)[keyof typeof ORDER_STATUSES];

export const ORDER_STATUS_LABELS: Record<string, string> = {
  new: "Новая",
  in_progress: "В работе",
  ready: "Готова к отгрузке",
  shipped: "Отгружена",
  cancelled: "Отменена",
};

// Значения по умолчанию для срока хранения (в сутках), если в листе Settings
// ничего не указано. Розы хранятся заметно меньше хризантем.
export const DEFAULT_SHELF_LIFE_DAYS: Record<string, number> = {
  rose: 7,
  chrysanthemum: 18,
  chrysanthemum_rf: 18,
  eustoma: 10,
};

// Доля от максимального срока хранения, после которой партия считается
// "требует внимания" (жёлтый статус) до перехода в "просрочена" (красный).
export const DEFAULT_WARNING_THRESHOLD = 0.7;

// ---------------------------------------------------------------------------
// Клиентская база.
//
// До неё клиент существовал только как имя, вписанное в заявку руками. Значит
// «Цветы 24», «цветы-24» и «ТОО Цветы 24» — три разных клиента в любом отчёте,
// а на вопрос «сколько мы возим в Караганду» ответить нельзя вовсе. Теперь у
// клиента есть карточка, а заявка на неё ссылается.
// ---------------------------------------------------------------------------

/**
 * Тип точки. Список закрытый: свободный ввод за месяц даёт «магазин»,
 * «Магазин» и «магазины» — три несводимые строки, и разрез перестаёт считаться.
 */
export const CLIENT_TYPES = [
  "Розничный магазин",
  "Сеть магазинов",
  "Оптовик",
  "Флористический салон",
  "Свадебное агентство",
  // 17.12.2026, владелец: «в квалификации сделай ещё пункт „для себя берёт“» — частник, не точка: у менеджеров ему не
  // подходил ни один тип, и ставили «Другое». Список общий с карточкой клиента и лида — пункт появился и там.
  "Берёт для себя",
  "Другое",
] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

/**
 * Условия оплаты — договорённость, а не факт. Бухгалтеру это нужно, чтобы
 * отличать «должен по договорённости» от «просто не платит»: клиенту с
 * отсрочкой 14 дней звонить на третий день бессмысленно и вредно.
 */
export const PAYMENT_TERMS = [
  "Предоплата",
  "По факту",
  "Отсрочка 3 дня",
  "Отсрочка 7 дней",
  "Отсрочка 14 дней",
  "Отсрочка 30 дней",
] as const;
export type PaymentTerms = (typeof PAYMENT_TERMS)[number];

/** Откуда пришёл клиент. Нужно, чтобы понимать, что действительно приводит людей. */
export const CLIENT_SOURCES = [
  "Сарафанное радио",
  "Сами нашли",
  "Выставка",
  "Instagram",
  "Холодный звонок",
  "Старый клиент вернулся",
  // Сам написал на рабочий WhatsApp — такие лиды заводятся из «Написали в WhatsApp».
  "Написали в WhatsApp",
  "Другое",
] as const;
export type ClientSource = (typeof CLIENT_SOURCES)[number];

/**
 * Сколько дней без заказа считать «клиент отвалился».
 *
 * Это не строгая наука, а порог для глаза: роза берётся регулярно, и месяц
 * тишины у постоянного клиента — повод позвонить, а не ждать. Значение
 * бизнесовое, меняется одной строкой.
 */
export const CLIENT_SLEEPING_DAYS = 30;

/**
 * Куда в строке заявки писать оплату каждой компании.
 *
 * Счёт выставляют два разных ТОО: роза и эустома от Rose Farm, хризантема от
 * Есентая. Клиент платит двумя переводами, и бухгалтер отмечает каждый
 * отдельно — иначе «оплачено наполовину» не отличить от «одно ТОО деньги
 * получило, второе нет».
 *
 * Ключ — код производства, чтобы связь с `FARM_BY_FLOWER_TYPE` была прямой и
 * не разъехалась при появлении третьей компании.
 */
export const PAID_FIELD_BY_FARM: Record<string, "paidRoseFarm" | "paidEsentai"> = {
  [FARMS.ROSE_FARM]: "paidRoseFarm",
  [FARMS.ESENTAI]: "paidEsentai",
};

/** Способ оплаты показывается в карточке клиента; каспи-поля нужны только ему. */
export const KASPI_METHOD = "Каспи";


/**
 * Вид выдачи со склада без продажи (вкладка StaffTakeouts, колонка Kind).
 *
 * «Нужды компании» (зав. складом называет это «админ расход») — подарки,
 * офис, мероприятия, образцы клиентам. Цветок ушёл бесплатно: это не продажа,
 * не потеря (списание) и не удержание из зарплаты. Лежит в той же вкладке, что
 * выдачи сотрудникам, потому что механика одна — партия, стебли, дата, — а
 * отличается только тем, кому и зачем.
 */
export const TAKEOUT_KINDS = {
  STAFF: "",
  COMPANY: "company",
} as const;

/** Подсказки для поля «На что» — ввод свободный, это только готовые слова. */
export const COMPANY_USE_PURPOSES = [
  "Подарок",
  "Офис",
  "Мероприятие",
  "Образцы клиенту",
  "Фотосъёмка",
] as const;
