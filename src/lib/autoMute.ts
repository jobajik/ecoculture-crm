import { phoneKey } from "./leads";
import type { ManagerProfile } from "./managerProfile";

// ---------------------------------------------------------------------------
// «Бот по этому менеджеру сам не пишет» (17.12.2026). Владелец: «почему Нуркадыр говорит, что ты всё ещё спамишь от
// бота? Отключи рассылки ботом по Нуркадыру вообще».
//
// 14.12 ему выключили ИИ-помощника на номере — и ответы помощника прекратились. Но рассылки автопилота идут другим
// путём: правило «Дожим просроченных лидов» пишет «с того номера, где шла переписка», то есть с номера менеджера, и на
// режим помощника не смотрит. За три дня после «отключения» с номера Нуркадыра ушло ещё 17 таких сообщений — он видел
// их в своём WhatsApp как написанные от его имени.
//
// Теперь у менеджера есть один выключатель — `"auto": false` в его профиле (`ManagerProfiles`):
//   • с ЕГО НОМЕРА автопилот не пишет никому (`mutedLineCodes`);
//   • ЕГО КЛИЕНТАМ И ЛИДАМ автопилот и напоминания постоянникам не пишут ни с какого номера (`mutedPeople`).
// Что остаётся: ответы бота основного номера тому, кто сам туда написал; рассылка, которую менеджер попросил сам
// («сделай рассылку…» в чат основного номера); накладные и напоминания об оплате — это документы по заявке, а не
// рассылка. Ставит `scripts/manager-auto.ts`. Модуль чистый; проверка — `scripts/check-auto-mute.ts`.
// ---------------------------------------------------------------------------

const low = (s: string | null | undefined) => (s || "").trim().toLowerCase();

/** Почты менеджеров, у которых автоматика выключена. */
export function mutedManagers(profiles: Record<string, Pick<ManagerProfile, "auto">>): Set<string> {
  return new Set(Object.entries(profiles).filter(([, p]) => p.auto === false).map(([email]) => low(email)));
}

/** Номера людей этих менеджеров: карточки клиентов (телефон и мессенджер) и лиды. */
export function mutedPeople(
  muted: Set<string>,
  clients: { managerEmail?: string | null; phone?: string | null; messenger?: string | null }[],
  leads: { managerEmail?: string | null; phone?: string | null }[]
): Set<string> {
  const keys = new Set<string>();
  if (!muted.size) return keys;
  for (const c of clients) if (muted.has(low(c.managerEmail))) for (const p of [c.phone, c.messenger]) if (phoneKey(p || "")) keys.add(phoneKey(p || ""));
  for (const l of leads) if (muted.has(low(l.managerEmail)) && phoneKey(l.phone || "")) keys.add(phoneKey(l.phone || ""));
  return keys;
}

/** Коды номеров WhatsApp этих менеджеров. */
export function mutedLineCodes(muted: Set<string>, lines: { code: string; managerEmail?: string | null }[]): Set<string> {
  return new Set(lines.filter((l) => muted.has(low(l.managerEmail))).map((l) => l.code));
}

/** Причина пропуска в плане автопилота. */
export const AUTO_MUTED_WHY = "менеджер отключил рассылки бота";
