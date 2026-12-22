/*
 * Рекламации у зав. складом (`src/lib/warehouseClaims.ts`): только свой цветок, без единой суммы.
 * Запуск: npx tsx scripts/check-warehouse-claims.ts
 */
import { warehouseClaims } from "../src/lib/warehouseClaims";
import { canOpen } from "../src/lib/access";

let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "OK  " : "FAIL"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
  if (!ok) failed++;
}
const item = (itemId: string, flowerType: string, variety: string) => ({ itemId, flowerType, variety, grade: "1", quantity: 100, shippedQuantity: 90, unitPrice: 777 });
const order = (orderId: string, items: unknown[]) => ({ orderId, clientName: "Клиент", managerEmail: "m@x", status: "shipped", retail: "", kind: "", direction: "", store: "", paidAmount: 777, totalAmount: 777, items });
const orders = [order("ROSE", [item("1", "rose", "Avalanche")]), order("CHR", [item("2", "chrysanthemum", "Altaj")]), order("MIX", [item("3", "rose", "Avalanche"), item("4", "chrysanthemum", "Altaj")])];
const claims = ["ROSE", "CHR", "MIX", "НЕТ"].map((orderId) => ({ claimId: `C-${orderId}`, orderId, createdAt: "", managerEmail: "m@x", reason: "Брак", comment: "помяты", status: "new", decidedAt: "", accountantEmail: "b@x", decision: "" }));
const view = (user: { role: string; farm?: string }) => warehouseClaims({ claims: claims as never, orders: orders as never, user: { email: "w@x", ...user }, nameOf: () => "Менеджер" });

const rose = view({ role: "warehouse", farm: "rose_farm" });
check("Rose Farm — свои две, чужой и осиротевшей нет", rose.map((v) => v.orderId), ["ROSE", "MIX"]);
check("в смешанной — только свои позиции", rose[1].items.map((i) => i.itemId), ["3"]);
check("Есентай — свои две", view({ role: "warehouse", farm: "esentai" }).map((v) => v.orderId), ["CHR", "MIX"]);
check("сумм нет нигде", /777/.test(JSON.stringify(rose)), false);
check("админ видит все", view({ role: "admin" }).length, 3);
check("раздел «Оплаты» складу по-прежнему закрыт", [canOpen("warehouse", "/warehouse/claims"), canOpen("warehouse", "/finance"), canOpen("warehouse", "/finance/claims")], [true, false, false]);
check("вкладка склада — не для менеджера", canOpen("manager", "/warehouse/claims"), false);

console.log(failed ? `\nПРОВАЛЕНО: ${failed}` : "\nВсе проверки прошли");
process.exit(failed ? 1 : 0);
