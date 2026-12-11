import { loadCallerData, type CallerData } from "./baseCallerRunner";
import { profileOf } from "./managerProfile";
import { regionStoreForCity } from "./officeStore";
import { dailyCount, QUALIFY_DAILY_SETTING, type Picker, type Qualification } from "./qualify";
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
}

export async function loadQualifyData(options: { fresh?: boolean } = {}): Promise<QualifyData> {
  const [data, rows, profiles] = await Promise.all([loadCallerData(), listQualifications(options), managerProfiles()]);
  const pickers = data.base.takers.map((email) => ({ email, scope: regionStoreForCity(profileOf(profiles, email)?.city) }));
  return { ...data, rows, pickers, daily: dailyCount(data.base.map[QUALIFY_DAILY_SETTING]) };
}
