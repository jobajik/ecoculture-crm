import { ROLES } from "./constants";
import { cleanStage, isClosedStage, phoneKey } from "./leads";
import type { Lead } from "./types";

// ---------------------------------------------------------------------------
// Одна карточка на человека (02.12.2026, владелец: «2, 3 и 4 пункт давай делать»; второй пункт — «одна карточка человека
// вместо двух»). До этого у человека с карточкой клиента было две страницы: клиент (заявки, деньги, переписка) и лид
// (касания, стадия, разбор ИИ), и между ними ходили по ссылке. Теперь правило простое:
//
//   есть карточка клиента — она и есть карточка человека: касания и разбор ИИ стоят на ней же;
//   карточки клиента нет — карточка человека это лид.
//
// Записи в таблицах остались прежними (клиент и лид), слита СТРАНИЦА. Старая ссылка на лид человека с карточкой
// клиента переадресует на клиента. Земфира (лиды с рекламы) карточек клиентов не открывает — у неё лид остаётся лидом.
// ---------------------------------------------------------------------------

/** Кто открывает карточку клиента вместо лида: те, кому карточки клиентов открыты целиком. */
export function opensClientCard(role: string | null | undefined): boolean {
  return role === ROLES.MANAGER || role === ROLES.SALES_HEAD || role === ROLES.ADMIN;
}

/**
 * Уводить ли со страницы лида на карточку клиента. `stay` — человек сам попросил анкету лида (ссылка «Анкета лида»):
 * там правят поля лида и передают его менеджеру. `clientOpen` — карточка клиента существует и откроется этому
 * сотруднику (свой город, не наш магазин): уводить туда, где будет «не найдено», нельзя.
 */
export function leadGoesToClient(input: { role: string | null | undefined; clientId: string; clientOpen: boolean; stay: boolean }): boolean {
  return !input.stay && !!input.clientId && input.clientOpen && opensClientCard(input.role);
}

/**
 * Лид этого клиента: тот, что привязан к карточке (`clientId`), иначе — с тем же номером. Если их несколько (базу
 * загружали дважды), первым идёт открытый, потом тот, с кем работали позже.
 */
export function leadsOfClient(leads: Lead[], client: { clientId: string; phone: string; kaspiPay1?: string; kaspiPay2?: string; messenger?: string }): Lead[] {
  const keys = new Set([client.phone, client.kaspiPay1, client.kaspiPay2, client.messenger].map((v) => phoneKey(v ?? "")).filter(Boolean));
  const linked = leads.filter((l) => l.clientId && l.clientId === client.clientId);
  const byPhone = leads.filter((l) => !l.clientId && !!phoneKey(l.phone) && keys.has(phoneKey(l.phone)));
  const rank = (l: Lead) => (isClosedStage(cleanStage(l.stage)) ? 1 : 0);
  return [...linked, ...byPhone].sort((a, b) => rank(a) - rank(b) || (b.nextTouchAt || b.createdAt || "").localeCompare(a.nextTouchAt || a.createdAt || ""));
}
