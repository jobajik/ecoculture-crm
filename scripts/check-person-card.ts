/**
 * Одна карточка на человека (02.12.2026): когда лид уводит на карточку клиента и какой лид показывается на ней.
 */
import { leadGoesToClient, leadsOfClient, opensClientCard } from "../src/lib/personCard";
import type { Lead } from "../src/lib/types";

let fails = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails += 1;
  console.log(`${ok ? "OK  " : "ПЛОХО"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}
const lead = (p: Partial<Lead> & { leadId: string }): Lead => ({ name: "Лид", phone: "", clientId: "", stage: "contact", nextTouchAt: "", createdAt: "2026-11-01T10:00:00", managerEmail: "", ...p } as unknown as Lead);

console.log("— Кто открывает карточку клиента вместо лида —");
check("менеджер, РОП, админ", ["manager", "sales_head", "admin"].map(opensClientCard), [true, true, true]);
check("Земфира, розница, бухгалтер, пусто — нет", ["leadgen", "retail_almaty", "accountant", "", null].map((r) => opensClientCard(r)), [false, false, false, false, false]);

console.log("\n— Уводить ли с лида —");
const go = (p: Partial<Parameters<typeof leadGoesToClient>[0]>) => leadGoesToClient({ role: "manager", clientId: "C1", clientOpen: true, stay: false, ...p });
check("менеджер, карточка есть и открыта", go({}), true);
check("карточки клиента нет — лид остаётся лидом", go({ clientId: "" }), false);
check("карточка не откроется (чужой город, наш магазин) — не уводим в «не найдено»", go({ clientOpen: false }), false);
check("попросили анкету лида — остаёмся", go({ stay: true }), false);
check("Земфира остаётся на лиде", go({ role: "leadgen" }), false);

console.log("\n— Какой лид на карточке клиента —");
const client = { clientId: "C1", phone: "+7 701 555 20 30", kaspiPay1: "87025550000", kaspiPay2: "", messenger: "" };
const leads = [
  lead({ leadId: "L1", clientId: "C1", stage: "lost", nextTouchAt: "2026-11-20" }),
  lead({ leadId: "L2", clientId: "C1", stage: "trial", nextTouchAt: "2026-11-10" }),
  lead({ leadId: "L3", phone: "8 701 555 20 30" }),
  lead({ leadId: "L4", phone: "+7 702 555 00 00" }),
  lead({ leadId: "L5", clientId: "C9", phone: "+7 701 555 20 30" }),
  lead({ leadId: "L6", phone: "+7 777 000 00 00" }),
  lead({ leadId: "L7", phone: "" }),
];
check("привязанные и с тем же номером (в том числе Kaspi); открытые первыми", leadsOfClient(leads, client).map((l) => l.leadId), ["L2", "L3", "L4", "L1"]);
check("чужой клиент с тем же номером и лид без номера — нет", leadsOfClient(leads, client).some((l) => ["L5", "L6", "L7"].includes(l.leadId)), false);
check("у клиента без номера — только привязанные", leadsOfClient(leads, { clientId: "C1", phone: "" }).map((l) => l.leadId), ["L2", "L1"]);
check("лидов нет — пусто", leadsOfClient([], client), []);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nНЕ ПРОШЛО: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
