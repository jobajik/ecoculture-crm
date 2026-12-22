/*
 * Сайт-магазин (09.12.2026, `src/lib/shop.ts`). Стережём: города магазина — пять складов самовывоза, Алматы первым,
 * регион продаёт со склада города; витрина показывает только то, что можно купить (цена есть, целый шаг есть),
 * остаток округлён вниз до пачки; присланный заказ чистится и проверяется (город, телефон, адрес доставки, день).
 *
 * Запуск: npx tsx scripts/check-shop.ts
 */
import { SHOP_CITIES, boxFor, buildShopItems, shopPack, isShopOrder, parseShopOrder, rateOk, shopCity, shopOrderNote, shopOrderRefusal } from "../src/lib/shop";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

console.log("— Города —");
check("пять городов, Алматы первым", SHOP_CITIES.map((c) => c.code), ["almaty", "astana", "karaganda", "semey", "ust_kamenogorsk"]);
check("Алматы — основной склад, с завтра", [shopCity("almaty")?.store, shopCity("almaty")?.minDays], ["", 1]);
check("Астана — склад города, с сегодня", [shopCity("astana")?.store, shopCity("astana")?.minDays], ["astana", 0]);
check("адрес самовывоза Семея", shopCity("semey")?.pickup, "ул. Ибраева 147");
check("чужой город", shopCity("moscow"), null);

console.log("\n— Витрина —");
const prices: Record<string, number> = { "rose|Jumilia|60": 300, "chrysanthemum|Altaj|Третья": 180, "eustoma|Rosita White|70": 400 };
const items = buildShopItems({
  stock: [
    { flower: "chrysanthemum", variety: "Altaj", grade: "Третья", qty: 1234 },
    { flower: "rose", variety: "Jumilia", grade: "60", qty: 100 },
    { flower: "rose", variety: "Jumilia", grade: "70", qty: 500 },
    { flower: "rose", variety: "Anna Karina", grade: "60", qty: 14 },
    { flower: "eustoma", variety: "Rosita White", grade: "70", qty: 9 },
  ],
  priceOf: (f, v, g) => prices[`${f}|${v}|${g}`] ?? (f === "rose" && g === "60" ? 300 : 0),
});
check("роза первой, потом хризантема", items.map((i) => `${i.flowerType}|${i.variety}|${i.grade}`), ["rose|Jumilia|60", "chrysanthemum|Altaj|Третья"]);
check("роза: пачка 15, остаток вниз до пачки", [items[0].pack, items[0].step, items[0].available], [15, 15, 90]);
check("хризантема третья: пачка 5", [items[1].pack, items[1].step, items[1].available], [5, 5, 1230]);
check("коробки: роза 60, хризантема третья", items.map((i) => i.box), [240, 200]);
check("коробка кратна пачке", [["rose", "Jumilia", "40"], ["rose", "Jumilia", "50"], ["rose", "Catalina", "60"], ["rose", "Jumilia", "70"], ["rose", "Мини-микс кустовые", "Мини-микс"], ["rose", "Мини-микс одноголовые", "Мини-микс"], ["rose", "Мини-микс пионовидные", "Мини-микс"], ["eustoma", "Rosita White", "Стандарт"], ["eustoma", "Rosita White", "50"], ["eustoma", "Мини-микс", "Мини-микс"], ["chrysanthemum", "Altaj", "Первая"]].filter(([f, v, g]) => boxFor(f, v, g) === 0 || boxFor(f, v, g) % (shopPack(f, v, g) || 10) !== 0), []);
check("длина без названной коробки", boxFor("rose", "Jumilia", "90"), 0);
check("брак на витрину не попадает", buildShopItems({ stock: [{ flower: "chrysanthemum", variety: "Altaj", grade: "Брак", qty: 500 }], priceOf: () => 50 }).length, 0);
check("счёт розы — Rose Farm, хризантемы — Есентай", items.map((i) => i.farm), ["rose_farm", "esentai"]);
check("без цены не показываем (роза 70)", items.some((i) => i.grade === "70"), false);
check("меньше пачки не показываем", items.some((i) => i.variety === "Anna Karina"), false);
check("подпись длины", items[0].gradeLabel, "60 см");

console.log("\n— Заказ —");
const good = parseShopOrder({
  city: "Almaty",
  items: [{ flowerType: "ROSE", variety: " Jumilia ", grade: "60", quantity: "30", price: 1 }],
  name: "Асель",
  shopName: "Флора",
  phone: "+7 701 555 20 30",
  receive: "pickup",
  date: "2026-12-10",
  note: "  позвоните   заранее ",
  managerEmail: "x@y.z",
});
check("чистка полей", [good.city, good.items[0], good.note], ["almaty", { flowerType: "rose", variety: "Jumilia", grade: "60", quantity: 30 }, "позвоните заранее"]);
check("хороший заказ проходит", shopOrderRefusal(good, "2026-12-09"), "");
check("Алматы на сегодня — нельзя", shopOrderRefusal({ ...good, date: "2026-12-09" }, "2026-12-09").includes("с завтрашнего"), true);
check("Астана на сегодня — можно", shopOrderRefusal({ ...good, city: "astana", date: "2026-12-09" }, "2026-12-09"), "");
check("дальше двух недель — нельзя", shopOrderRefusal({ ...good, date: "2026-12-24" }, "2026-12-09") !== "", true);
check("городской номер — нельзя", shopOrderRefusal({ ...good, phone: "8 727 250 00 00" }, "2026-12-09").includes("мобильный"), true);
check("доставка без адреса — нельзя", shopOrderRefusal({ ...good, receive: "delivery", address: "" }, "2026-12-09"), "Для доставки нужен адрес.");
check("пустая корзина", shopOrderRefusal({ ...good, items: [] }, "2026-12-09"), "В заказе нет ни одной позиции.");
check("количество ноль", shopOrderRefusal({ ...good, items: [{ ...good.items[0], quantity: 0 }] }, "2026-12-09") !== "", true);
check("неизвестный способ получения — самовывоз", parseShopOrder({ receive: "teleport" }).receive, "pickup");
check("мусор вместо заказа", parseShopOrder(null).items, []);

console.log("\n— Заметка заявки —");
const note = shopOrderNote(good);
check("метка сайта", isShopOrder({ notes: note }), true);
check("самовывоз с адресом", note.includes("Самовывоз: Алматы, мкр Аксай-3а"), true);
check("доставка с адресом", shopOrderNote({ ...good, receive: "delivery", address: "ул. Абая 10" }).includes("Доставка по городу (Алматы): ул. Абая 10."), true);
check("заявка менеджера — не с сайта", isShopOrder({ notes: "Заказ принял бот WhatsApp." }), false);

console.log("\n— Частота —");
const hits = new Map<string, number[]>();
check("шесть можно, седьмой нет", [1, 2, 3, 4, 5, 6, 7].map((n) => rateOk(hits, "ip", n * 1000)), [true, true, true, true, true, true, false]);
check("через час снова можно", rateOk(hits, "ip", 3_700_000), true);
check("другой адрес не мешает", rateOk(hits, "ip2", 5000), true);

console.log(fails === 0 ? "\nВсё сошлось." : `\nОшибок: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
