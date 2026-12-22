/*
 * Клиенты, которым заявку оформляет зав. складом (17.12.2026, `src/lib/warehouseClients.ts`). Стережём обе стороны:
 * откроем лишнее — склад начнёт продавать всей базе или писать продажи на себя; закроем нужное — цветок уедет клиенту
 * без заявки, как раньше.
 *
 * Запуск: npx tsx scripts/check-warehouse-clients.ts
 */
import { ownerLabel, parseOwnerTitles, parseWarehouseClients, warehouseClientRefusal, warehouseClients, warehouseClientsValue, warehouseOwnerRefusal } from "../src/lib/warehouseClients";
import { directionForCity } from "../src/lib/direction";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

console.log("\n— Список —");
check("настройка: запятые, пробелы, строки, повторы", parseWarehouseClients(" CLI-1, CLI-2\nCLI-1 ; CLI-3 "), ["CLI-1", "CLI-2", "CLI-3"]);
check("пустая настройка — никого", [parseWarehouseClients(""), parseWarehouseClients(undefined)], [[], []]);
check("запись списка — без повторов и пустых", warehouseClientsValue(["CLI-1", "", "CLI-2", "CLI-1"]), "CLI-1,CLI-2");
const cards = [
  { clientId: "CLI-1", active: true, retail: "" },
  { clientId: "CLI-2", active: false, retail: "" },
  { clientId: "CLI-3", active: true, retail: "almaty" },
  { clientId: "CLI-4", active: true, retail: "" },
];
check("в выборе — только из списка, включённые и не наши магазины", warehouseClients(cards, ["CLI-1", "CLI-2", "CLI-3"]).map((c) => c.clientId), ["CLI-1"]);

console.log("\n— Можно ли оформить —");
const base = { farm: "rose_farm", client: { clientId: "CLI-1", active: true }, allowed: ["CLI-1"], flowerTypes: ["rose", "eustoma"], managerActive: true };
check("клиент из списка, свой цветок, менеджер есть — можно", warehouseClientRefusal(base), "");
check("клиента нет в списке — нельзя", warehouseClientRefusal({ ...base, client: { clientId: "CLI-4", active: true } }).startsWith("Зав. складом оформляет заявки только"), true);
check("список пуст — нельзя никому", warehouseClientRefusal({ ...base, allowed: [] }) !== "", true);
check("карточка выключена — нельзя", warehouseClientRefusal({ ...base, client: { clientId: "CLI-1", active: false } }), "Карточка клиента выключена");
check("нет производства в карточке сотрудника — нельзя", warehouseClientRefusal({ ...base, farm: "" }).includes("не указано производство"), true);
check("чужой цветок — нельзя и назван", warehouseClientRefusal({ ...base, flowerTypes: ["rose", "chrysanthemum"] }), "В заявке есть хризантема — это цветок другого склада: его заводит свой зав. складом отдельной заявкой");
check("зав. складом Есентая — хризантему можно, розу нельзя", [warehouseClientRefusal({ ...base, farm: "esentai", flowerTypes: ["chrysanthemum"] }), warehouseClientRefusal({ ...base, farm: "esentai", flowerTypes: ["rose"] }) !== ""], ["", true]);
check("у клиента нет действующего менеджера — продажу записать не на кого", warehouseClientRefusal({ ...base, managerActive: false }).includes("нет действующего менеджера"), true);

console.log("\n— Чья заявка —");
check("подписи: почта в нижнем регистре, мусор — пусто", [parseOwnerTitles(JSON.stringify({ "Salt@D.kz": " директор продаж ", bad: "x", "a@d.kz": "" })), parseOwnerTitles("мусор")], [{ "salt@d.kz": "директор продаж" }, {}]);
check("подпись в поле", [ownerLabel("Салтанат Абенова", "директор продаж"), ownerLabel("Ильяс", undefined)], ["Салтанат Абенова — директор продаж", "Ильяс"]);
check("не выбрали — отказ; выбрали того, кто ведёт клиента, — можно; другого — отказ", [warehouseOwnerRefusal("", "salt@d.kz") !== "", warehouseOwnerRefusal(" SALT@d.kz ", "salt@d.kz"), warehouseOwnerRefusal("ilyas@d.kz", "salt@d.kz") !== ""], [true, "", true]);

console.log("\n— Направление ставит сервер по городу —");
check("Астана → направление «Астана», Алматы — без направления", [directionForCity("Астана"), directionForCity("Алматы")], ["Астана", ""]);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nПровалено: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
