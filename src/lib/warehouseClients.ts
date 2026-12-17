import { FLOWER_TYPE_LABELS, flowerTypesForFarm } from "./constants";

// ---------------------------------------------------------------------------
// Клиенты, которым заявку оформляет зав. складом (17.12.2026). Владелец: «дай возможность зав. складам создавать заявку
// по клиенту Салтанат (директору продаж) Мейржану. Отгрузку делают, оплата по счёту».
//
// Обычно зав. складом клиентам не продаёт: её заявки — наши магазины, объём на город и отгрузки в РФ. Но есть клиенты,
// которым цветок уходит прямо со склада по договорённости менеджера: склад знает, что и сколько уехало, а менеджер
// (у Салтанат — другой город) узнаёт об этом после. Таким клиентам заявку заводит зав. складом — обычную клиентскую,
// со счётом и долгом. Кому можно — закрытый список карточек в настройке `WarehouseOrderClients`; его ставит владелец
// (`scripts/warehouse-client.ts`).
//
// Правила:
//   • клиент обязан быть в списке и карточка включена — остальной базы у склада нет ни в форме, ни на сервере;
//   • в заявке только СВОЙ цветок зав. складом (её производство): чужой заводит свой зав. складом (грабли 1.1-ter);
//   • продажа пишется на МЕНЕДЖЕРА КАРТОЧКИ, а не на зав. складом: ему рейтинг и бонус, он её дальше ведёт. Нет у
//     клиента действующего менеджера — отказ: записать не на кого;
//   • направление заявки ставит сервер по городу клиента — у склада этого поля нет.
// Модуль чистый; проверка — `scripts/check-warehouse-clients.ts`.
// ---------------------------------------------------------------------------

export const WAREHOUSE_CLIENTS_SETTING = "WarehouseOrderClients";
/**
 * На кого склад вешает такую заявку (17.12.2026, владелец: «Разия, оформляя заявку, должна выбрать Салтанат директора, а
 * не менеджера, и повесить заявку на неё»): в форме склада обязательное поле «Чья заявка», в нём — тот, кто ведёт
 * клиента (менеджер карточки), с должностью из этой настройки: JSON `{"почта":"директор продаж"}`.
 */
export const WAREHOUSE_OWNERS_SETTING = "WarehouseOrderOwners";

/** Должности из настройки: почта → «директор продаж». Мусор — пусто. */
export function parseOwnerTitles(raw: string | null | undefined): Record<string, string> {
  try {
    const o = JSON.parse(raw || "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(o).filter(([k, v]) => k.includes("@") && typeof v === "string" && v.trim()).map(([k, v]) => [k.trim().toLowerCase(), String(v).trim()]));
  } catch {
    return {};
  }
}

/** Подпись в поле «Чья заявка»: «Салтанат Абенова — директор продаж». */
export function ownerLabel(name: string, title: string | undefined): string {
  return title ? `${name} — ${title}` : name;
}

/** Почему выбор «Чья заявка» не годится; пусто — годится. Заявка вешается только на того, кто ведёт клиента. */
export function warehouseOwnerRefusal(chosen: string | null | undefined, cardManager: string | null | undefined): string {
  const pick = (chosen || "").trim().toLowerCase();
  if (!pick) return "Выберите, на кого заявка, — поле «Чья заявка»";
  if (pick !== (cardManager || "").trim().toLowerCase()) return "Заявку этому клиенту вешают на того, кто его ведёт, — выберите его в поле «Чья заявка»";
  return "";
}

/** Номера карточек из настройки: через запятую, пробел или с новой строки. */
export function parseWarehouseClients(raw: string | null | undefined): string[] {
  return Array.from(new Set(String(raw ?? "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)));
}

export function warehouseClientsValue(ids: string[]): string {
  return Array.from(new Set(ids.map((x) => x.trim()).filter(Boolean))).join(",");
}

/** Карточки, которым зав. складом может оформить заявку: из списка, включённые, не наши магазины. */
export function warehouseClients<T extends { clientId: string; active?: boolean; retail?: string | null }>(clients: T[], allowed: string[]): T[] {
  const set = new Set(allowed);
  return clients.filter((c) => set.has(c.clientId) && c.active !== false && !(c.retail || "").trim());
}

/** Почему зав. складом не может оформить эту заявку клиенту; пусто — может. */
export function warehouseClientRefusal(input: {
  farm: string | null | undefined;
  client: { clientId: string; active?: boolean };
  allowed: string[];
  /** Цветы позиций заявки. */
  flowerTypes: string[];
  /** У клиента в карточке стоит действующий менеджер. */
  managerActive: boolean;
}): string {
  if (!input.allowed.includes(input.client.clientId)) {
    return "Зав. складом оформляет заявки только нашим магазинам и клиентам, которых разрешил руководитель. Этому клиенту заявку оформляет его менеджер";
  }
  if (input.client.active === false) return "Карточка клиента выключена";
  const farm = String(input.farm ?? "").trim();
  if (!farm) return "В вашей карточке сотрудника не указано производство — попросите администратора указать его в «Настройках»";
  const own = flowerTypesForFarm(farm);
  const foreign = Array.from(new Set(input.flowerTypes.filter((f) => !own.includes(f))));
  if (foreign.length) {
    return `В заявке есть ${foreign.map((f) => (FLOWER_TYPE_LABELS[f] ?? f).toLowerCase()).join(", ")} — это цветок другого склада: его заводит свой зав. складом отдельной заявкой`;
  }
  if (!input.managerActive) return "У клиента в карточке нет действующего менеджера — записать продажу не на кого. Попросите руководителя назначить менеджера";
  return "";
}
