import { BASE_TABS, loadBase, type LoadedBase } from "./baseRunner";
import { memoByTables } from "./tableMemo";
import { localDayKey } from "./timezone";
import { buildHabits } from "./clientHabits";
import { habitOrdersFrom } from "./clientHabitsRunner";
import { ROLES } from "./constants";
import { listOrdersWithItems } from "./repo/orders";

// «Обзвон базы» — чтение (11.12.2026, правила — `baseCaller.ts`): база и привычки постоянников одним заходом. Этим
// пользуются страница `/clients/outreach`, её действие и `scripts/base-caller.ts`.

const low = (s: string) => (s || "").trim().toLowerCase();

export interface CallerData {
  base: LoadedBase;
  /** Постоянники: карточка клиента → почта менеджера, оформлявшего его заявки (нижний регистр). */
  regulars: Map<string, string>;
  /** Действующие менеджеры (почты, нижний регистр). */
  working: Set<string>;
}

export async function loadCallerData(options: { fresh?: boolean } = {}): Promise<CallerData> {
  return memoByTables("caller", BASE_TABS, localDayKey(), () => computeCallerData(options));
}

async function computeCallerData(options: { fresh?: boolean }): Promise<CallerData> {
  const base = await loadBase(options);
  // Заявки уже прочитаны базой — это чтение берётся из памяти (грабли 1.15).
  const orders = await listOrdersWithItems();
  const managers = new Set(base.users.filter((u) => u.active && u.role === ROLES.MANAGER).map((u) => u.email));
  const regulars = new Map<string, string>();
  for (const h of buildHabits(habitOrdersFrom(orders, managers), base.today)) if (h.regular && h.clientId) regulars.set(h.clientId, low(h.managerEmail));
  return { base, regulars, working: new Set(Array.from(managers).map(low)) };
}
