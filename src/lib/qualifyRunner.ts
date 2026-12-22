import { loadCallerData, type CallerData } from "./baseCallerRunner";
import { profileOf } from "./managerProfile";
import { regionStoreForCity } from "./officeStore";
import { dailyCount, poolsFromSettings, QUALIFY_DAILY_SETTING, type Picker, type Qualification, type QualifyPool } from "./qualify";
import { listQualifications } from "./repo/qualify";
import { managerProfiles } from "./repo/regionStore";

// «Квалификация» — чтение (11.12.2026, правила — `qualify.ts`): база, привычки постоянников, строки квалификации и
// кто из менеджеров получает людей. Этим пользуются страница `/clients/qualify`, её действие и `scripts/qualify-show.ts`.

export interface QualifyData extends CallerData {
  rows: Qualification[];
  /** Действующие менеджеры, которым выдаём людей, и склад города, куда посажен каждый. */
  pickers: Picker[];
  /** Сколько человек в день (настройка `QualifyDaily`, по умолчанию 20). */
  daily: number;
  /** Закреплённые пулы (настройки `QualifyPool:<почта>`) и чей каждый человек из них: номер → почта. */
  pools: QualifyPool[];
  poolOwner: Map<string, string>;
  /** Действующие менеджеры, которым квалификация выключена (`qualify: false` в профиле). */
  off: string[];
}

const low = (s: string | null | undefined) => (s || "").trim().toLowerCase();

export async function loadQualifyData(options: { fresh?: boolean } = {}): Promise<QualifyData> {
  const [data, rows, profiles] = await Promise.all([loadCallerData(), listQualifications(options), managerProfiles()]);
  const isOff = (email: string) => profileOf(profiles, email)?.qualify === false;
  const pickers = data.base.takers.filter((email) => !isOff(email)).map((email) => ({ email, scope: regionStoreForCity(profileOf(profiles, email)?.city) }));
  const { pools, ownerOf } = poolsFromSettings(data.base.map);
  return { ...data, rows, pickers, daily: dailyCount(data.base.map[QUALIFY_DAILY_SETTING]), pools, poolOwner: ownerOf, off: data.base.takers.filter(isOff) };
}

/** Сколько человек в день у этого сотрудника: у хозяина пула — число пула, у остальных — общее. */
export function dailyFor(data: Pick<QualifyData, "pools" | "daily">, email: string): number {
  return data.pools.find((p) => p.email === low(email))?.daily ?? data.daily;
}

/** Выключена ли квалификация этому менеджеру (профиль читается вместе с данными — `off`). */
export function qualifyIsOff(data: Pick<QualifyData, "off">, email: string): boolean {
  return data.off.includes(low(email));
}
