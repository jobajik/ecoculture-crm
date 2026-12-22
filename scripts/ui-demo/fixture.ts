/**
 * ВЫДУМАННЫЕ данные для локальной проверки интерфейса (`scripts/ui-demo/run.sh`). На сайт и в таблицу не попадают:
 * демо-копия читает их из файла вместо Google-таблицы. Имена, телефоны и цифры придуманы.
 * Пишет JSON { вкладка: [[заголовки], [строка], …] }: `npx tsx scripts/ui-demo/fixture.ts <файл.json> [ГГГГ-ММ-ДД]`.
 */
import { writeFileSync } from "fs";
import { SHEET_HEADERS, DEFAULT_VARIETIES } from "../../src/lib/constants";
import { buildWaybillDoc, nextWaybillNumber } from "../../src/lib/waybill";

const TODAY = process.argv[3] || new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const day = (off: number) => new Date(Date.parse(TODAY + "T00:00:00Z") + off * 86400_000).toISOString().slice(0, 10);
const at = (off: number, h = int(4, 12), m = int(0, 59)) => `${day(off)}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00.000Z`;
const id = (n = 5) => Array.from({ length: n }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789"[int(0, 33)]).join("");

const out: Record<string, string[][]> = {};
const tab = (name: string, records: Record<string, unknown>[]) => {
  const h = (SHEET_HEADERS as Record<string, string[]>)[name];
  if (!h) throw new Error("нет вкладки " + name);
  out[name] = [h, ...records.map((r) => h.map((k) => (r[k] === undefined || r[k] === null ? "" : String(r[k]))))];
};

// --- Сотрудники ---
const U = [
  ["owner@demo.kz", "Ержан Садакбаев", "admin", ""],
  ["ilyas@demo.kz", "Ильяс Ахметов", "manager", ""],
  ["emil@demo.kz", "Эмиль Каримов", "manager", ""],
  ["ilgar@demo.kz", "Ильгар Гасанов", "manager", ""],
  ["nina@demo.kz", "Нина Ким", "sales_head", ""],
  ["yulia@demo.kz", "Юлия Петрова", "accountant", ""],
  ["raziya@demo.kz", "Разия Омарова", "warehouse", "rose_farm"],
  ["diana@demo.kz", "Диана Сейткали", "warehouse", "esentai"],
  ["ruslan@demo.kz", "Руслан Байжанов", "office_retail", ""],
  ["agro@demo.kz", "Бауржан Нурланов", "agronomist", "rose_farm"],
  // Менеджер розницы Алматы (02.12.2026, «Мой день» розницы).
  ["asem@demo.kz", "Асем Тулегенова", "retail_almaty", ""],
  ["zemfira@demo.kz", "Земфира Алиева", "leadgen", ""],
  ["marketing@demo.kz", "Назгуль Ермекова", "marketer", ""],
  // Регионы (17.11.2026): директор Караганды, директор Семея и менеджер Астаны без флага директора.
  ["arman@demo.kz", "Арман Жумабеков", "manager", ""],
  ["bolat@demo.kz", "Болат Сериков", "manager", ""],
  // Второй менеджер Караганды (22.12.2026): при главном менеджере подаёт спрос, а не заказ (`truckPlan.ts`).
  ["dana@demo.kz", "Дана Касымова", "manager", ""],
  ["saltanat@demo.kz", "Салтанат Абенова", "manager", ""],
  // Обзвон базы (11.12.2026): новый менеджер без своих клиентов — ей открыта вся база, кроме постоянников троих.
  ["natalya@demo.kz", "Наталья Ким", "manager", ""],
  // Квалификация клиентов (14.12.2026): сотрудник с закреплённым пулом — из всего сайта ей открыт один экран.
  ["aidana@demo.kz", "Айдана Сарсенова", "qualifier", ""],
];
tab("Users", U.map(([Email, Name, Role, Farm]) => ({ Email, Name, Role, Active: "TRUE", Farm })));
const managers = ["ilyas@demo.kz", "emil@demo.kz", "ilgar@demo.kz"];

// --- Сорта и прайс ---
const varieties: Record<string, unknown>[] = [];
for (const [f, list] of Object.entries(DEFAULT_VARIETIES)) for (const v of list as string[]) varieties.push({ FlowerType: f, Variety: v, Active: "TRUE" });
tab("Varieties", varieties);
const PRICE: Record<string, Record<string, number>> = {
  rose: { "40": 170, "50": 200, "60": 245, "70": 265, "80": 300, "Мини-микс": 235 },
  chrysanthemum: { Высшая: 560, Первая: 480, Вторая: 380, Третья: 250, Четвёртая: 170, "Мини-микс": 150 },
  eustoma: { Стандарт: 395, "50": 155, "Мини-микс": 120 },
};
const prices: Record<string, unknown>[] = [];
for (const [f, g] of Object.entries(PRICE)) for (const [grade, p] of Object.entries(g)) {
  prices.push({ Date: day(-60), FlowerType: f, Variety: "", Grade: grade, Price: Math.round(p * 0.93), Kind: "" });
  prices.push({ Date: day(-12), FlowerType: f, Variety: "", Grade: grade, Price: p, Kind: "" });
}
// Внутренний прайс розницы — для заказа директора «в магазины».
for (const [f, g] of Object.entries(PRICE)) for (const [grade, p] of Object.entries(g)) prices.push({ Date: day(-30), FlowerType: f, Variety: "", Grade: grade, Price: Math.round(p * 0.8), Kind: "retail" });
tab("PriceHistory", prices);

// --- Клиенты ---
const SHOPS = ["Цветы 24", "Магнолия", "Флора Люкс", "Роза Ветров", "Букет Алматы", "Тюльпан", "Гүлдер әлемі", "Орхидея", "Цветочный дворик", "Лаванда", "Флористика А", "Камелия", "Гүл базар", "Пион", "Бутон", "Роза Мира", "Ирис", "Fleur Studio", "Лепесток", "Ромашка", "Центр цветов Романтик", "Мимоза", "Green House", "Азалия", "Эдельвейс", "Цветочная лавка", "Жасмин", "Bloom Bar", "Флора Маркет", "Нарцисс", "Гортензия", "Сад роз", "Оранж", "Виола", "Мята", "Sky Group", "Ландыш", "Фиалка", "Пожарка", "Белая лилия", "Гүлзар", "Флорист KZ", "Астра", "Георгин", "Цветы у Айгуль"];
const CITIES = ["Алматы", "Алматы", "Алматы", "Алматы", "Алматы", "Астана", "Караганда", "Шымкент", "Талдыкорган", "Бишкек", "Каскелен"];
const TYPES = ["Розничный магазин", "Сеть магазинов", "Оптовик", "Флористический салон", "Свадебное агентство"];
const TERMS = ["Предоплата", "Предоплата", "По факту", "Отсрочка 3 дня", "Отсрочка 7 дней", "Отсрочка 14 дней"];
const PEOPLE = ["Айгуль", "Сабина", "Наталья", "Елена", "Гульнара", "Мария", "Асель", "Динара", "Жанна", "Фарида", "Светлана", "Мадина", "Камила", "Алия", "Оксана", "Баглан", "Сергали", "Тимур", "Ерлан", "Даурен"];
const phone = () => `+7 7${int(0, 7)}${int(0, 9)} ${int(100, 999)} ${int(10, 99)} ${int(10, 99)}`;
const clients = SHOPS.map((name, i) => ({
  ClientID: "C" + id(6),
  CreatedAt: at(-int(20, 300)),
  Name: name,
  City: name === "Пожарка" ? "Алматы" : pick(CITIES),
  ShopName: "",
  ClientType: pick(TYPES),
  ContactPerson: pick(PEOPLE),
  Phone: phone(),
  Messenger: "",
  Address: rnd() < 0.6 ? `ул. ${pick(["Абая", "Сатпаева", "Толе би", "Жибек жолы", "Розыбакиева", "Тимирязева"])}, ${int(1, 180)}` : "",
  PaymentTerms: pick(TERMS),
  Source: pick(["Рекомендация", "Instagram", "Написали в WhatsApp", "Холодный звонок", ""]),
  Note: rnd() < 0.25 ? "Берёт по вторникам и пятницам, доставка до 10:00" : "",
  ManagerEmail: managers[i % 3],
  Active: "TRUE",
  PaymentMethod: pick(["Каспи", "Каспи", "Наличные", "Оплата по реквизитам"]),
  KaspiPay1: "",
  KaspiPay2: "",
  Retail: "",
}));
// Регионы: карточки наших магазинов городов и клиенты директоров.
const regionCard = (city: string) => ({ ...clients[0], ClientID: "C" + id(6), Name: `Розница, ${city}`, City: city, ClientType: "Сеть магазинов", ContactPerson: "", ManagerEmail: "", Retail: "regions", PaymentTerms: "", PaymentMethod: "", Note: "" });
const regionCards = ["Астана", "Семей", "Усть-Каменогорск"].map(regionCard);
const regionClients = [
  ["Караганда Флора", "Караганда", "arman@demo.kz"],
  ["Цветы на Бухар-Жырау", "Караганда", "arman@demo.kz"],
  ["Салон Айгерим", "Караганда", "arman@demo.kz"],
  ["Семей Гүл", "Семей", "bolat@demo.kz"],
  ["Букет Семей", "Семей", "bolat@demo.kz"],
].map(([Name, City, ManagerEmail]) => ({ ...clients[1], ClientID: "C" + id(6), Name, City, ManagerEmail, PaymentTerms: "Отсрочка 7 дней", Phone: phone() }));
// Наши магазины Алматы — для «Моего дня» розницы. Номера постоянные: случайные сдвинули бы остальные данные копии.
const almatyShops = ["Достык 27", "Абая 10", "Сейфуллина 498", "Жандосова 51", "Тимирязева 42"].map((a, i) => ({ ...clients[0], ClientID: `CSHOP${i + 1}`, Name: `Цветочник, ${a}`, City: "Алматы", ClientType: "Сеть магазинов", ContactPerson: "", ManagerEmail: "", Retail: "almaty", PaymentTerms: "", PaymentMethod: "", Note: "", Address: `Алматы, ${a}` }));
clients.push(...regionCards, ...regionClients, ...almatyShops);
// Клиент, которому заявку оформляет зав. складом (17.12.2026, `warehouseClients.ts`): клиент Салтанат, оплата по счёту.
// Номер карточки постоянный — он стоит в настройке `WarehouseOrderClients` ниже.
clients.push({ ...clients[1], ClientID: "CWHCLIENT1", Name: "Мейржан", City: "Астана", ClientType: "Оптовик", ContactPerson: "Мейржан", ManagerEmail: "saltanat@demo.kz", PaymentTerms: "По факту", PaymentMethod: "Оплата по реквизитам", Phone: "+7 701 555 20 77", Note: "", Address: "" });
tab("Clients", clients);

// --- Партии ---
const batches: Record<string, unknown>[] = [];
const roseV = (DEFAULT_VARIETIES.rose as string[]).filter((v) => !/мини/i.test(v)).slice(0, 12);
const chrV = (DEFAULT_VARIETIES.chrysanthemum as string[]).filter((v) => !/мини/i.test(v)).slice(0, 6);
const eusV = (DEFAULT_VARIETIES.eustoma as string[]).filter((v) => !/мини/i.test(v)).slice(0, 4);
const mkBatch = (off: number, f: string, v: string, g: string, qin: number, leftShare: number, store = "", src = "") => {
  const b = { BatchID: "B" + id(6), ReceivedAt: at(off, 3), HarvestDate: day(off), FlowerType: f, Variety: v, Grade: g, QuantityIn: qin, QuantityRemaining: Math.round((qin * leftShare) / 5) * 5, Location: "", ReceivedByEmail: f === "chrysanthemum" ? "diana@demo.kz" : "raziya@demo.kz", Store: store, SourceBatchID: src };
  batches.push(b);
  return b;
};
for (let off = -45; off <= 0; off++) {
  const fresh = off >= -4 ? 0.2 + rnd() * 0.7 : off >= -9 ? rnd() * 0.15 : 0;
  for (let k = 0; k < 4; k++) mkBatch(off, "rose", pick(roseV), pick(["40", "50", "50", "60", "60", "70"]), int(8, 60) * 50, fresh);
  for (let k = 0; k < 3; k++) mkBatch(off, "chrysanthemum", pick(chrV), pick(["Высшая", "Первая", "Вторая", "Третья", "Третья", "Четвёртая"]), int(6, 40) * 50, off >= -8 ? 0.15 + rnd() * 0.6 : 0);
  if (off % 2 === 0) mkBatch(off, "eustoma", pick(eusV), pick(["Стандарт", "Стандарт", "50"]), int(4, 20) * 50, off >= -6 ? 0.3 + rnd() * 0.5 : 0);
}
const live = batches.filter((b) => Number(b.QuantityRemaining) > 0);
for (const b of live.slice(0, 8)) batches.push({ ...b, BatchID: "B" + id(6), QuantityIn: 0, QuantityRemaining: int(1, 6) * 50, Store: "office", SourceBatchID: b.BatchID });
// Склад Астаны и Караганды: отрезки основных партий (приход ноль), как после приёмки фуры.
const regionMoves: Record<string, unknown>[] = [];
const landIn = (store: string, city: string, list: Record<string, unknown>[], orderId: string) => {
  for (const b of list) {
    const q = int(2, 10) * 50;
    const rb = { ...b, BatchID: "B" + id(6), QuantityIn: 0, QuantityRemaining: q, Location: city, Store: store, SourceBatchID: b.BatchID };
    batches.push(rb);
    regionMoves.push({ MoveID: "MV" + id(6), CreatedAt: at(-7, 4), Direction: "to_region", FlowerType: b.FlowerType, Variety: b.Variety, Grade: b.Grade, Quantity: q, FromBatchID: b.BatchID, ToBatchID: rb.BatchID, ByEmail: "raziya@demo.kz", Note: `Объём на город: ${city} · заявка ${orderId}` });
  }
};
landIn("astana", "Астана", live.slice(10, 18), "ASTOLD");
landIn("karaganda", "Караганда", live.slice(20, 25), "KRGOLD");
tab("StockMoves", regionMoves);
tab("Batches", batches);

// --- Заявки ---
const orders: Record<string, unknown>[] = [];
const items: Record<string, unknown>[] = [];
const shipments: Record<string, unknown>[] = [];
const payments: Record<string, unknown>[] = [];
const mkItems = (orderId: string, n: number, shipped: boolean) => {
  let sum = 0;
  let rose = 0;
  let es = 0;
  for (let k = 0; k < n; k++) {
    const f = pick(["rose", "rose", "chrysanthemum", "chrysanthemum", "eustoma"]);
    const g = pick(Object.keys(PRICE[f]).filter((x) => x !== "Мини-микс"));
    const v = f === "rose" ? pick(roseV) : f === "chrysanthemum" ? pick(chrV) : pick(eusV);
    const q = pick([50, 100, 100, 150, 200, 300, 500]);
    const p = PRICE[f][g];
    const it = { OrderID: orderId, ItemID: "I" + id(7), FlowerType: f, Variety: v, Grade: g, Quantity: q, UnitPrice: p, ShippedQuantity: shipped ? q : 0 };
    items.push(it);
    sum += q * p;
    if (f === "chrysanthemum") es += q * p;
    else rose += q * p;
    if (shipped) {
      const b = batches.find((x) => x.FlowerType === f && x.Grade === g) ?? batches[0];
      shipments.push({ ShipmentID: "S" + id(7), CreatedAt: at(0), OrderID: orderId, ItemID: it.ItemID, BatchID: b.BatchID, Quantity: q, WarehouseEmail: b.ReceivedByEmail, Notes: "" });
    }
  }
  return { sum, rose, es };
};
for (let off = -40; off <= 0; off++) {
  const n = off === 0 ? 9 : int(4, 9);
  for (let k = 0; k < n; k++) {
    const c = pick(clients);
    const orderId = id(5);
    const status = off < -1 ? (rnd() < 0.05 ? "cancelled" : "shipped") : off === -1 ? pick(["shipped", "shipped", "ready"]) : pick(["new", "new", "in_progress", "ready", "shipped"]);
    const shipped = status === "shipped";
    const { sum, rose, es } = mkItems(orderId, int(1, 4), shipped);
    const deferred = /Отсрочка|По факту/.test(c.PaymentTerms);
    let paidShare = status === "cancelled" ? 0 : off < -14 ? (rnd() < 0.9 ? 1 : 0) : off < -3 ? (rnd() < 0.7 ? 1 : rnd() < 0.5 ? 0.5 : 0) : deferred ? 0 : rnd() < 0.6 ? 1 : 0;
    const paid = Math.round(sum * paidShare);
    orders.push({
      OrderID: orderId, CreatedAt: at(off), ManagerEmail: c.ManagerEmail, ClientName: c.Name, ClientPhone: c.Phone, DeliveryDate: day(Math.min(off + int(0, 1), 1)), Status: status,
      Notes: rnd() < 0.2 ? pick(["Доставка до 9:00", "Самовывоз", "Позвонить за час", "Упаковать в коробки по 200"]) : "",
      ManagerConfirmed: "TRUE", ManagerConfirmedAt: at(off), Paid: paidShare === 1 ? "TRUE" : "", PaidAt: paidShare > 0 ? at(off + 1) : "", PaymentMethod: c.PaymentMethod, AccountantEmail: paidShare > 0 ? "yulia@demo.kz" : "",
      PaidAmount: paid || "", PromisedAt: !paid && off < -3 && rnd() < 0.5 ? day(int(-2, 5)) : "", CollectionNote: "", ClientID: c.ClientID,
      PaidRoseFarm: paid ? Math.round(rose * paidShare) : "", PaidEsentai: paid ? Math.round(es * paidShare) : "", Retail: "", Direction: c.City === "Бишкек" ? "Киргизия" : "", Kind: "", InvoiceSentAt: "", InvoiceNote: "", Realization1C: shipped && rnd() < 0.7 ? "TRUE" : "", Store: "",
    });
    if (paid) payments.push({ PaymentID: "P" + id(7), CreatedAt: at(off + 1), OrderID: orderId, Date: day(Math.min(off + 1, 0)), Amount: paid, Farm: "", Method: c.PaymentMethod, AccountantEmail: "yulia@demo.kz", Note: "", Flower: "" });
  }
}
// --- Счета Kaspi: заявка с одним ждущим счётом на часть суммы и заявка с двумя счетами на разные номера ---
// (касса в копии «подключается» только с DEMO_KASPI=1 — см. run.sh; в ApiPay копия не ходит)
const kaspi: Record<string, unknown>[] = [];
const mkKaspiOrder = (orderId: string, c: Record<string, unknown>, parts: { amount: number; phone: string }[]) => {
  const rows = [
    { v: roseV[0], g: "60", q: 300, p: 235 },
    { v: roseV[1], g: "50", q: 200, p: 215 },
  ];
  for (const r of rows) items.push({ OrderID: orderId, ItemID: "I" + id(7), FlowerType: "rose", Variety: r.v, Grade: r.g, Quantity: r.q, UnitPrice: r.p, ShippedQuantity: 0 });
  orders.push({
    OrderID: orderId, CreatedAt: at(0), ManagerEmail: c.ManagerEmail, ClientName: c.Name, ClientPhone: c.Phone, DeliveryDate: day(1), Status: "new", Notes: "",
    ManagerConfirmed: "TRUE", ManagerConfirmedAt: at(0), Paid: "", PaidAt: "", PaymentMethod: "Каспи", AccountantEmail: "", PaidAmount: "", PromisedAt: "", CollectionNote: "", ClientID: c.ClientID,
    PaidRoseFarm: "", PaidEsentai: "", Retail: "", Direction: "", Kind: "", InvoiceSentAt: at(0), InvoiceNote: "", Realization1C: "", Store: "",
  });
  parts.forEach((part) =>
    kaspi.push({ InvoiceID: String(726230 + kaspi.length), CreatedAt: at(0), OrderID: orderId, Farm: "rose_farm", Amount: part.amount, Phone: part.phone, Status: "pending", KaspiInvoiceID: "", ErrorCode: "", ErrorMessage: "", PaidAt: "", PaymentID: "", CreatedByEmail: "yulia@demo.kz", Sandbox: "", UpdatedAt: at(0) })
  );
};
// Оплаченные заявки, которые склад может отгрузить ЦЕЛИКОМ (розы на складе хватает): на них проверяется накладная
// клиенту сразу после отгрузки — одной кнопкой (WBFUL) и по позиции за нажатие (WBTWO).
const mkPaidOrder = (orderId: string, c: Record<string, unknown>, rows: { v: string; g: string; q: number; p: number }[]) => {
  const sum = rows.reduce((a, r) => a + r.q * r.p, 0);
  for (const r of rows) items.push({ OrderID: orderId, ItemID: `${orderId}-${r.g}`, FlowerType: "rose", Variety: r.v, Grade: r.g, Quantity: r.q, UnitPrice: r.p, ShippedQuantity: 0 });
  orders.push({
    OrderID: orderId, CreatedAt: at(0), ManagerEmail: c.ManagerEmail, ClientName: c.Name, ClientPhone: c.Phone, DeliveryDate: day(1), Status: "new", Notes: "",
    ManagerConfirmed: "TRUE", ManagerConfirmedAt: at(0), Paid: "TRUE", PaidAt: at(0), PaymentMethod: "Каспи", AccountantEmail: "yulia@demo.kz", PaidAmount: sum, PromisedAt: "", CollectionNote: "", ClientID: c.ClientID,
    PaidRoseFarm: sum, PaidEsentai: "", Retail: "", Direction: "", Kind: "", InvoiceSentAt: at(0), InvoiceNote: "", Realization1C: "", Store: "",
  });
};
mkPaidOrder("WBFUL", clients[2], [{ v: roseV[0], g: "60", q: 100, p: 235 }]);
mkPaidOrder("WBTWO", clients[3], [{ v: roseV[0], g: "60", q: 60, p: 235 }, { v: roseV[1], g: "50", q: 30, p: 215 }]);
mkKaspiOrder("KSPA1", clients[0], [{ amount: 50500, phone: "87015550101" }]);
mkKaspiOrder("KSPB2", clients[1], [{ amount: 50500, phone: "87015550101" }, { amount: 63000, phone: "87775550202" }]);
// --- Регионы: заказы на фуру ---
// Караганда: фура отгружена вчера и ждёт приёмки (опт); заказ на следующую фуру ждёт загрузки. Семей: опт и магазины в
// пути. Астана: фура недельной давности — «отгружено» до приёмок.
const truckOrder = (orderId: string, off: number, city: string, by: string, lines: [string, string, string, number][], shipped: boolean, extra: Record<string, unknown> = {}) => {
  let n = 0;
  for (const [f, v, g, q] of lines) {
    const it = { OrderID: orderId, ItemID: `${orderId}-I${++n}`, FlowerType: f, Variety: v, Grade: g, Quantity: q, UnitPrice: extra.Retail ? Math.round(PRICE[f][g] * 0.8) : 0, ShippedQuantity: shipped ? q : 0 };
    items.push(it);
    if (shipped) {
      const b = batches.find((x) => x.FlowerType === f && x.Grade === g && !x.Store) ?? batches[0];
      shipments.push({ ShipmentID: "S" + id(7), CreatedAt: at(off, 3, 30), OrderID: orderId, ItemID: it.ItemID, BatchID: b.BatchID, Quantity: q, WarehouseEmail: f === "chrysanthemum" ? "diana@demo.kz" : "raziya@demo.kz", Notes: "" });
    }
  }
  orders.push({
    OrderID: orderId, CreatedAt: at(off - 2), ManagerEmail: by, ClientName: city, ClientPhone: "", DeliveryDate: day(off), Status: shipped ? "shipped" : "new", Notes: `Заказ на фуру от региона ${city}.`,
    ManagerConfirmed: "TRUE", ManagerConfirmedAt: at(off - 2), Paid: "", PaidAt: "", PaymentMethod: "", AccountantEmail: "", PaidAmount: "", PromisedAt: "", CollectionNote: "", ClientID: "",
    PaidRoseFarm: "", PaidEsentai: "", Retail: "", Direction: city, Kind: "region", InvoiceSentAt: "", InvoiceNote: "", Realization1C: "", Store: "", ...extra,
  });
};
truckOrder("KRGT1", -1, "Караганда", "arman@demo.kz", [["rose", roseV[0], "60", 600], ["rose", roseV[1], "50", 400], ["chrysanthemum", chrV[0], "Третья", 800]], true);
truckOrder("KRGN2", 6, "Караганда", "arman@demo.kz", [["rose", roseV[2], "60", 500], ["eustoma", eusV[0], "Стандарт", 200]], false);
truckOrder("SEMT1", -1, "Семей", "raziya@demo.kz", [["rose", roseV[0], "50", 700], ["chrysanthemum", chrV[1], "Вторая", 500]], true);
truckOrder("SEMR1", -1, "Семей", "raziya@demo.kz", [["rose", roseV[3], "60", 900], ["eustoma", eusV[1], "Стандарт", 300]], true, { Kind: "", Direction: "", Retail: "regions", ClientID: regionCards[1].ClientID, ClientName: regionCards[1].Name });
truckOrder("ASTOLD", -7, "Астана", "nina@demo.kz", [["rose", roseV[4], "60", 1200]], true);
// Заказы городов, которые ждут погрузки (экран «Фуры в регионы»): позиция, которой хватает, позиция, которой на складе
// меньше, чем просят, и позиция, которой нет вовсе.
const mainLive = batches.filter((b) => !b.Store && Number(b.QuantityRemaining) >= 100);
const ml = (k: number, q: number): [string, string, string, number] => [String(mainLive[k].FlowerType), String(mainLive[k].Variety), String(mainLive[k].Grade), q];
truckOrder("ASTN1", 2, "Астана", "saltanat@demo.kz", [ml(0, 100), ml(2, 20000), ml(5, 150), ["rose", "Нет на складе", "90", 200], ["chrysanthemum", chrV[0], "Третья", 400]], false);
truckOrder("UKKN1", 3, "Усть-Каменогорск", "raziya@demo.kz", [ml(1, 200), ml(4, 100)], false);
// Клиентские заявки городов: одна со склада Караганды ждёт отгрузки, одна оплачена, одна с просроченным долгом.
const cityOrder = (orderId: string, off: number, c: Record<string, unknown>, store: string, status: string, paidShare: number, lines: [string, string, string, number][]) => {
  let sum = 0;
  let n = 0;
  for (const [f, v, g, q] of lines) {
    items.push({ OrderID: orderId, ItemID: `${orderId}-I${++n}`, FlowerType: f, Variety: v, Grade: g, Quantity: q, UnitPrice: PRICE[f][g], ShippedQuantity: status === "shipped" ? q : 0 });
    sum += q * PRICE[f][g];
  }
  orders.push({
    OrderID: orderId, CreatedAt: at(off), ManagerEmail: c.ManagerEmail, ClientName: c.Name, ClientPhone: c.Phone, DeliveryDate: day(off + 1), Status: status, Notes: "",
    ManagerConfirmed: "TRUE", ManagerConfirmedAt: at(off), Paid: paidShare === 1 ? "TRUE" : "", PaidAt: paidShare ? at(off + 1) : "", PaymentMethod: "Каспи", AccountantEmail: paidShare ? "yulia@demo.kz" : "", PaidAmount: Math.round(sum * paidShare) || "", PromisedAt: "", CollectionNote: "", ClientID: c.ClientID,
    PaidRoseFarm: Math.round(sum * paidShare) || "", PaidEsentai: "", Retail: "", Direction: "", Kind: "", InvoiceSentAt: "", InvoiceNote: "", Realization1C: "", Store: store,
  });
};
const krgBatch = batches.filter((b) => b.Store === "karaganda");
cityOrder("KRGC1", 0, regionClients[0], "karaganda", "new", 1, [[String(krgBatch[0].FlowerType), String(krgBatch[0].Variety), String(krgBatch[0].Grade), 50]]);
cityOrder("KRGC2", -5, regionClients[1], "", "shipped", 1, [["rose", roseV[0], "60", 200]]);
cityOrder("KRGC3", -20, regionClients[2], "", "shipped", 0.4, [["rose", roseV[1], "50", 300], ["rose", roseV[2], "60", 100]]);
cityOrder("SEMC1", -3, regionClients[3], "", "shipped", 0, [["rose", roseV[0], "60", 150]]);
// --- Накладные клиентам: одна отправлена, одна не ушла; у остальных отгруженных — «отгружено без накладной» ---
const waybills: Record<string, unknown>[] = [];
const sold = orders.filter((o) => o.Status === "shipped" && !o.Retail && o.Kind !== "region" && o.ClientID && shipments.some((x) => x.OrderID === o.OrderID));
sold.slice(0, 2).forEach((o, k) => {
  const own = shipments.filter((x) => x.OrderID === o.OrderID);
  const doc = buildWaybillDoc({
    order: {
      orderId: String(o.OrderID), status: "shipped", clientName: String(o.ClientName), deliveryDate: String(o.DeliveryDate),
      items: items.filter((i) => i.OrderID === o.OrderID).map((i) => ({ itemId: String(i.ItemID), flowerType: String(i.FlowerType), variety: String(i.Variety), grade: String(i.Grade), quantity: Number(i.Quantity), unitPrice: Number(i.UnitPrice), shippedQuantity: Number(i.ShippedQuantity) })),
    },
    shipments: own.map((x) => ({ shipmentId: String(x.ShipmentID), itemId: String(x.ItemID), quantity: Number(x.Quantity), createdAt: String(x.CreatedAt) })),
    shipmentIds: own.map((x) => String(x.ShipmentID)),
    number: nextWaybillNumber(String(o.OrderID), []),
    date: TODAY,
    city: "Алматы",
    manager: "Ильяс",
    shippedBy: "Разия",
  });
  waybills.push({
    WaybillID: `WB-DEMO-${k + 1}`, CreatedAt: at(0), OrderID: o.OrderID, Number: doc.number, ShipmentIDs: own.map((x) => x.ShipmentID).join(","), Doc: JSON.stringify(doc), Stems: doc.stems, Amount: doc.amount,
    Phone: "77015550101", Line: k === 0 ? "main" : "", Status: k === 0 ? "sent" : "failed", Note: k === 0 ? "" : "номер WhatsApp не подключён", MessageID: k === 0 ? "DEMO1" : "", ByEmail: "auto", SentAt: k === 0 ? at(0) : "",
  });
});
// Две накладные, застрявшие в «отправляется» полчаса назад: у первой в переписке есть след отправки (проход должен
// только восстановить отметку), у второй следа нет (проход должен отправить её один раз).
const waybillTrace: Record<string, unknown>[] = [];
const stuckAt = new Date(Date.now() - 30 * 60000).toISOString();
sold.slice(2, 4).forEach((o, k) => {
  const own = shipments.filter((x) => x.OrderID === o.OrderID);
  const doc = buildWaybillDoc({
    order: {
      orderId: String(o.OrderID), status: "shipped", clientName: String(o.ClientName), deliveryDate: String(o.DeliveryDate),
      items: items.filter((i) => i.OrderID === o.OrderID).map((i) => ({ itemId: String(i.ItemID), flowerType: String(i.FlowerType), variety: String(i.Variety), grade: String(i.Grade), quantity: Number(i.Quantity), unitPrice: Number(i.UnitPrice), shippedQuantity: Number(i.ShippedQuantity) })),
    },
    shipments: own.map((x) => ({ shipmentId: String(x.ShipmentID), itemId: String(x.ItemID), quantity: Number(x.Quantity), createdAt: String(x.CreatedAt) })),
    shipmentIds: own.map((x) => String(x.ShipmentID)),
    number: nextWaybillNumber(String(o.OrderID), []),
    date: TODAY,
    city: "Алматы",
    manager: "Ильяс",
    shippedBy: "Разия",
  });
  const phone = `7700555${String(1000 + k)}`;
  waybills.push({
    WaybillID: `WB-STUCK-${k + 1}`, CreatedAt: stuckAt, OrderID: o.OrderID, Number: doc.number, ShipmentIDs: own.map((x) => x.ShipmentID).join(","), Doc: JSON.stringify(doc), Stems: doc.stems, Amount: doc.amount,
    Phone: phone, Line: "", Status: "sending", Note: "", MessageID: "", ByEmail: "auto", SentAt: "",
  });
  if (k === 0) waybillTrace.push({ MessageID: "TRACE1", At: new Date(Date.parse(stuckAt) + 15000).toISOString(), ChatID: phone + "@c.us", Phone: phone, Direction: "out", Type: "image", Text: `[накладная № ${doc.number}] Здравствуйте! Заказ № ${doc.orderCode} отгружен. Накладная на картинке.`, MediaURL: "", SenderName: "", Source: "crm", CreatedAt: stuckAt, Line: "" });
});
tab("Waybills", waybills);
tab("KaspiInvoices", kaspi);
// Розница Алматы: что едет сегодня, что оформлено на завтра, точка, куда не возили девять дней, и свои клиенты Асем.
const shopOrder = (code: string, off: number, k: number, lines: [string, string, string, number][], shipped: boolean) =>
  truckOrder(code, off, "", "asem@demo.kz", lines, shipped, { Kind: "", Direction: "", Retail: "almaty", ClientID: almatyShops[k].ClientID, ClientName: almatyShops[k].Name, Notes: "" });
shopOrder("SHPT1", 0, 0, [["rose", roseV[0], "60", 300], ["chrysanthemum", chrV[0], "Первая", 150]], true);
shopOrder("SHPT2", 0, 1, [["rose", roseV[1], "50", 200]], false);
shopOrder("SHPN1", 1, 0, [["rose", roseV[2], "60", 250], ["eustoma", eusV[0], "Стандарт", 60]], false);
shopOrder("SHPN2", 1, 3, [["chrysanthemum", chrV[1], "Вторая", 200]], false);
shopOrder("SHPO1", -9, 2, [["rose", roseV[0], "50", 180]], true);
shopOrder("SHPO2", -3, 3, [["rose", roseV[3], "60", 220]], true);
const asemSale = (code: string, off: number, k: number, qty: number, paid: number, shipped: boolean) => {
  items.push({ OrderID: code, ItemID: `${code}-I1`, FlowerType: "rose", Variety: roseV[0], Grade: "60", Quantity: qty, UnitPrice: PRICE.rose["60"], ShippedQuantity: shipped ? qty : 0 });
  orders.push({
    OrderID: code, CreatedAt: at(off - 1), ManagerEmail: "asem@demo.kz", ClientName: clients[k].Name, ClientPhone: "", DeliveryDate: day(off), Status: shipped ? "shipped" : "new", Notes: "",
    ManagerConfirmed: "TRUE", ManagerConfirmedAt: at(off - 1), Paid: paid >= qty * PRICE.rose["60"] ? "TRUE" : "", PaidAt: paid ? at(off) : "", PaymentMethod: "Каспи", AccountantEmail: "", PaidAmount: paid || "", PromisedAt: "", CollectionNote: "", ClientID: clients[k].ClientID,
    PaidRoseFarm: paid || "", PaidEsentai: "", Retail: "", Direction: "", Kind: "", InvoiceSentAt: "", InvoiceNote: "", Realization1C: "", Store: "",
  });
};
asemSale("ASMS1", 1, 3, 60, 0, false);
asemSale("ASMS2", -2, 5, 100, 10000, true);
tab("Orders", orders);
tab("OrderItems", items);
tab("Shipments", shipments);
tab("Payments", payments);

// --- Списания ---
const wo: Record<string, unknown>[] = [];
for (let k = 0; k < 60; k++) {
  const b = pick(batches.filter((x) => Number(x.QuantityIn) > 0));
  wo.push({ WriteoffID: "W" + id(7), CreatedAt: at(-int(0, 30)), BatchID: b.BatchID, Quantity: int(1, 12) * 25, Reason: pick(["Порча / истёк срок хранения", "Порча / истёк срок хранения", "Брак", "Сломан при сборке"]), WarehouseEmail: b.ReceivedByEmail });
}
tab("Writeoffs", wo);

// --- Планы ---
const ym = TODAY.slice(0, 7);
tab("Plans", managers.flatMap((m, i) => [{ Period: ym, ManagerEmail: m, TargetAmount: [18_000_000, 22_000_000, 9_000_000][i], TargetStems: [80_000, 95_000, 40_000][i], FlowerType: "" }]));

// --- Лиды ---
const leads: Record<string, unknown>[] = [];
const touches: Record<string, unknown>[] = [];
const STAGES = ["new", "new", "new", "contact", "contact", "need", "offer", "offer", "trial", "lost"];
for (let k = 0; k < 70; k++) {
  const stage = pick(STAGES);
  const leadId = "L" + id(6);
  const mgr = k % 5 === 0 ? "" : k % 4 === 0 ? "zemfira@demo.kz" : pick(managers);
  leads.push({
    LeadID: leadId, CreatedAt: at(-int(1, 40)), CreatedByEmail: mgr || "nina@demo.kz", Name: `${pick(["Салон", "Цветы", "Флора", "Букет", "Студия"])} ${pick(PEOPLE)}`, City: pick(CITIES), ContactPerson: pick(PEOPLE), Phone: phone(),
    ClientType: pick(TYPES), Source: pick(["Instagram", "Написали в WhatsApp", "Холодный звонок", "Рекомендация"]), Address: "", Note: rnd() < 0.3 ? "Интересуется розой 60 см, берёт 2 раза в неделю" : "",
    ManagerEmail: mgr, Stage: stage, StageChangedAt: at(-int(0, 10)), NextTouchAt: stage === "lost" ? "" : stage === "new" ? "" : day(int(-3, 4)), LostReason: stage === "lost" ? pick(["Дорого", "Есть поставщик", "Не выходит на связь"]) : "",
    ClientID: "", Campaign: "", Segment: "", History: "", FirstSeenAt: "", PastOrders: "", Origin: mgr === "zemfira@demo.kz" ? "ads" : "", HandedOverAt: "", HandedOverBy: "",
  });
  if (stage !== "new") for (let t = 0; t < int(1, 3); t++) touches.push({ TouchID: "T" + id(7), LeadID: leadId, CreatedAt: at(-int(0, 12)), ManagerEmail: mgr || "nina@demo.kz", Channel: pick(["Звонок", "WhatsApp", "WhatsApp"]), Comment: pick(["Отправил прайс и фото, думают", "Не взяли трубку, написал в WhatsApp", "Берут у другого поставщика, но готовы попробовать 100 шт.", "Попросили перезвонить в пятницу"]), StageFrom: "contact", StageTo: stage, NextTouchAt: day(int(0, 4)), Outcome: "" });
}
// Люди, у которых есть и карточка клиента, и лид (одна карточка на человека, 02.12.2026): привязанный лид Ильяса, лид
// с тем же номером без привязки и лид с рекламы, переданный Ильгару. Номера постоянные, без случайных чисел.
{
  const base = { ...leads[0], Campaign: "", Segment: "", History: "", FirstSeenAt: "", PastOrders: "", LostReason: "", Note: "", Address: "" };
  const both = (leadId: string, k: number, extra: Record<string, unknown>) => {
    leads.push({ ...base, LeadID: leadId, CreatedAt: at(-30, 6, 0), Name: clients[k].Name, City: clients[k].City, ContactPerson: clients[k].ContactPerson, Phone: clients[k].Phone, ManagerEmail: clients[k].ManagerEmail, CreatedByEmail: clients[k].ManagerEmail, Stage: "trial", StageChangedAt: at(-6, 6, 0), NextTouchAt: day(1), ClientID: clients[k].ClientID, Origin: "", HandedOverAt: "", HandedOverBy: "", ...extra });
    touches.push({ TouchID: `T${leadId}1`, LeadID: leadId, CreatedAt: at(-20, 6, 0), ManagerEmail: clients[k].ManagerEmail, Channel: "Звонок", Comment: "Познакомились, берут розу 60 см у другого поставщика", StageFrom: "new", StageTo: "contact", NextTouchAt: day(-15), Outcome: "" });
    touches.push({ TouchID: `T${leadId}2`, LeadID: leadId, CreatedAt: at(-6, 6, 0), ManagerEmail: clients[k].ManagerEmail, Channel: "WhatsApp", Comment: "Взяли пробные 200 шт., довольны. Договорились на постоянку со следующей недели", StageFrom: "offer", StageTo: "trial", NextTouchAt: day(1), Outcome: "" });
  };
  both("LBOTH1", 0, {});
  both("LBOTH2", 1, { ClientID: "", Stage: "offer" });
  both("LBOTH3", 2, { Origin: "ads", CreatedByEmail: "zemfira@demo.kz", HandedOverAt: at(-10, 6, 0), HandedOverBy: "zemfira@demo.kz" });
}
// Ничьи лиды для закреплённого пула квалификации (14.12.2026): без случайных чисел, номера постоянные. Тридцать из
// сорока закреплены за Айданой (настройка `QualifyPool:` ниже), десять остаются в общих долях менеджеров.
const poolKeys: string[] = [];
for (let k = 0; k < 40; k++) {
  const digits = `7059001${String(100 + k)}`;
  if (k % 4 !== 3) poolKeys.push(digits);
  leads.push({
    ...leads[0], LeadID: `LPOOL${k + 1}`, CreatedAt: at(-20 - (k % 15), 6, 0), CreatedByEmail: "nina@demo.kz", Name: `${["Цветочный дом", "Лавка", "Оранжерея", "Флористика"][k % 4]} ${PEOPLE[k % PEOPLE.length]}`,
    City: ["Алматы", "Шымкент", "Астана", "Тараз", "Алматы"][k % 5], ContactPerson: PEOPLE[(k + 3) % PEOPLE.length], Phone: `+7 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`,
    ClientType: "", Source: "Холодный звонок", Address: "", Note: k % 6 === 0 ? "Старая база: брали розу в прошлом сезоне" : "", ManagerEmail: "", Stage: k % 3 === 0 ? "contact" : "new", StageChangedAt: at(-20, 6, 0), NextTouchAt: "", LostReason: "",
    ClientID: "", Campaign: "", Segment: "", History: "", FirstSeenAt: "", PastOrders: "", Origin: "", HandedOverAt: "", HandedOverBy: "",
  });
}
tab("Leads", leads);
tab("LeadTouches", touches);

// --- Переписка (немного) ---
const wa: Record<string, unknown>[] = [];
for (const c of clients.slice(0, 14)) {
  const p = c.Phone.replace(/\D/g, "");
  const texts = [["in", "Здравствуйте, что есть на завтра?"], ["out", "Добрый день! В наличии роза 50 и 60 см, хризантема 3 категории"], ["in", "Роза 60 см почём?"], ["out", "245 тг, от 300 шт. — 235"], ["in", "Давайте 200 штук"]];
  texts.slice(0, int(2, 5)).forEach(([d, t], i) => wa.push({ MessageID: "M" + id(10), At: at(-int(0, 2), 4 + i, i * 7), ChatID: p + "@c.us", Phone: p, Direction: d, Type: "text", Text: t, MediaURL: "", SenderName: c.ContactPerson, Source: d === "out" ? "phone" : "", CreatedAt: at(0), Line: "" }));
}
wa.push(...waybillTrace);
tab("WaMessages", wa);

// --- Прогноз срезки ---
const fc: Record<string, unknown>[] = [];
for (let w = 1; w <= 5; w++) {
  for (const v of roseV.slice(0, 6)) fc.push({ Period: `${ym}-W${w}`, FlowerType: "rose", Variety: v, Grade: "", TargetStems: int(20, 60) * 250, UpdatedAt: at(-10), UpdatedByEmail: "agro@demo.kz" });
  for (const v of chrV.slice(0, 3)) fc.push({ Period: `${ym}-W${w}`, FlowerType: "chrysanthemum", Variety: v, Grade: "", TargetStems: int(20, 50) * 250, UpdatedAt: at(-10), UpdatedByEmail: "agro@demo.kz" });
}
tab("HarvestForecast", fc);

// Квалификация (11.12.2026): сегодняшних записей нет — менеджеры копии заполняют её нажатиями. За прошлые дни —
// постоянные записи для «Учёта по дням» (14.12.2026); номера выдуманные, в базе копии таких людей нет.
{
  const quals: Record<string, unknown>[] = [];
  const who: [string, number][] = [["ilyas@demo.kz", 20], ["emil@demo.kz", 14], ["ilgar@demo.kz", 7], ["aidana@demo.kz", 46]];
  const verdicts = ["fit", "no_answer", "not_ours", "later", "no_answer", "not_ours"];
  for (let off = -3; off <= -1; off++) {
    who.forEach(([email, count], w) => {
      const made = Math.max(0, count + off * (w + 1));
      for (let k = 0; k < made; k++) {
        const verdict = verdicts[(k + w) % verdicts.length];
        const good = verdict === "fit" || verdict === "later";
        quals.push({
          QualID: `QD${-off}${w}${k}`, CreatedAt: at(off, 5 + (k % 8), (k * 7) % 60), PersonKey: `77${String(10000000 + w * 100000 + -off * 1000 + k)}`, ClientID: "", LeadID: "",
          Name: `${["Салон", "Цветы", "Флора", "Букет"][k % 4]} ${PEOPLE[(k + w * 3) % PEOPLE.length]}`, City: ["Алматы", "Шымкент", "Тараз", "Алматы"][k % 4], ManagerEmail: email, Verdict: verdict,
          ClientType: good ? ["Розничный магазин", "Оптовик", "Флористический салон"][k % 3] : "", Flowers: good ? ["Роза", "Роза, Хризантема", "Эустома"][k % 3] : "", Volume: good ? ["до 100 шт. в неделю", "100–500 шт. в неделю"][k % 2] : "",
          Reason: verdict === "not_ours" ? ["retail", "wrong", "supplier"][k % 3] : "", Note: good ? "Берёт у местных, готова попробовать нас" : verdict === "not_ours" ? "" : "", Took: verdict === "fit" && email !== "aidana@demo.kz" && k % 2 === 0 ? "TRUE" : "",
          PrevOwner: "", NextTouchAt: verdict === "later" ? day(off + 14) : verdict === "fit" ? day(off + 2) : "",
        });
      }
    });
  }
  tab("Qualifications", quals);
}

tab("Settings", [
  { Key: "BotEnabled", Value: "true" },
  { Key: "WaybillAuto", Value: "on" },
  { Key: "WaybillSince", Value: at(-1) },
  {
    Key: "ManagerProfiles",
    Value: JSON.stringify({
      // Салтанат снята с квалификации (14.12.2026): вкладки у неё нет, её доля ничьих расходится по остальным.
      "saltanat@demo.kz": { city: "Астана", shipWeekday: 1, female: true, qualify: false },
      "arman@demo.kz": { city: "Караганда", shipWeekday: 2, director: true },
      "dana@demo.kz": { city: "Караганда", shipWeekday: 2, female: true },
      "bolat@demo.kz": { city: "Семей", shipWeekday: 2, director: true },
      "natalya@demo.kz": { female: true, callBase: { except: ["ilyas@demo.kz", "emil@demo.kz", "ilgar@demo.kz"] } },
    }),
  },
  // Клиенты, которым заявку оформляет зав. складом (`warehouseClients.ts`).
  { Key: "WarehouseOrderClients", Value: "CWHCLIENT1" },
  { Key: "WarehouseOrderOwners", Value: JSON.stringify({ "saltanat@demo.kz": "директор продаж" }) },
  // Закреплённый пул квалификации: тридцать ничьих лидов, 80 в день (`qualify.ts`).
  { Key: "QualifyPool:aidana@demo.kz", Value: JSON.stringify({ daily: 80, keys: poolKeys.join(",") }) },
]);
// --- Теплицы (вторая таблица): срезка Есентая и приёмка Rose Farm за 60 дней — для «Цифр за период → Теплицы». Стоит
// в самом конце: случайные числа отсюда не сдвигают остальные данные копии.
{
  const who = { CreatedBy: "agro@demo.kz", CreatedAt: at(0), UpdatedBy: "", UpdatedAt: "" };
  const blocks = ["3", "5", "7"];
  tab("GhCycles", blocks.map((b, i) => ({ Farm: "esentai", Cycle: 11, Block: b, CuttingsAt: day(-120 + i * 5), PlantedAt: day(-100 + i * 5), PlannedHarvestAt: day(-30 + i * 5), Note: "", UpdatedBy: "agro@demo.kz", UpdatedAt: at(-90) })));
  const gh: Record<string, unknown>[] = [];
  const waste: Record<string, unknown>[] = [];
  const intake: Record<string, unknown>[] = [];
  const chrGrades: [string, number][] = [["Высшая", 0.18], ["Первая", 0.3], ["Вторая", 0.27], ["Третья", 0.15], ["Четвёртая", 0.06], ["Брак", 0.04]];
  for (let off = -59; off <= 0; off++) {
    if ((off + 700) % 7 === 0) continue;
    for (const b of blocks) {
      if (rnd() < 0.35) continue;
      const v = chrV[blocks.indexOf(b) % chrV.length];
      const total = int(8, 20) * 100;
      for (const [g, share] of chrGrades) {
        const q = Math.round(total * share);
        gh.push({ HarvestID: "H" + id(7), Farm: "esentai", Date: day(off), Cycle: 11, Block: b, Variety: v, Grade: g, Qty: q, WeightKg: Math.round(q * int(55, 80)) / 1000, Note: "", ...who });
      }
      if (rnd() < 0.3) waste.push({ WasteID: "W" + id(7), Farm: "esentai", Date: day(off), Cycle: 11, Block: b, Variety: v, Qty: int(2, b === "7" ? 30 : 9) * 10, Kind: pick(["tech", "mite", "thrips"]), Note: "", ...who });
    }
    for (const v of roseV.slice(0, 4)) {
      for (const [g, share] of [["50", 0.3], ["60", 0.4], ["70", 0.18], ["80", 0.08], ["50 (2 сорт)", 0.04]] as [string, number][])
        intake.push({ IntakeID: "N" + id(7), Farm: "rose_farm", Date: day(off), Flower: "rose", Block: "", Variety: v, Kind: "accept", Grade: g, Reason: "", Qty: Math.round(int(6, 14) * 100 * share), StemG: "", HeadCm: "", Buds: "", Note: "", ...who });
      if (rnd() < 0.5) intake.push({ IntakeID: "N" + id(7), Farm: "rose_farm", Date: day(off), Flower: "rose", Block: "", Variety: v, Kind: "reject", Grade: "", Reason: pick(["bud", "crooked", "mildew", "short"]), Qty: int(2, 9) * 10, StemG: "", HeadCm: "", Buds: "", Note: "", ...who });
      if (rnd() < 0.3) intake.push({ IntakeID: "N" + id(7), Farm: "rose_farm", Date: day(off), Flower: "rose", Block: "", Variety: v, Kind: "measure", Grade: "", Reason: "", Qty: "", StemG: int(38, 52), HeadCm: int(48, 60) / 10, Buds: "", Note: "", ...who });
    }
    if (off % 2 === 0) intake.push({ IntakeID: "N" + id(7), Farm: "rose_farm", Date: day(off), Flower: "eustoma", Block: "", Variety: eusV[0], Kind: "accept", Grade: "Стандарт", Reason: "", Qty: int(2, 6) * 50, StemG: "", HeadCm: "", Buds: "", Note: "", ...who });
  }
  tab("GhHarvest", gh);
  tab("GhWaste", waste);
  tab("GhIntake", intake);
}
for (const t of Object.keys(SHEET_HEADERS)) if (!out[t]) out[t] = [(SHEET_HEADERS as Record<string, string[]>)[t]];

writeFileSync(process.argv[2], JSON.stringify(out));
console.log("вкладок", Object.keys(out).length, "заявок", orders.length, "позиций", items.length, "партий", batches.length, "клиентов", clients.length, "лидов", leads.length);
