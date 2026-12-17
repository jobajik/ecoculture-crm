/*
 * «Бот по этому менеджеру сам не пишет» (17.12.2026, `src/lib/autoMute.ts`). Стережём обе стороны: не выключим —
 * автопилот продолжит писать от имени менеджера, который просил этого не делать; выключим лишнее — замолчат чужие люди.
 *
 * Запуск: npx tsx scripts/check-auto-mute.ts
 */
import { AUTO_MUTED_WHY, mutedLineCodes, mutedManagers, mutedPeople } from "../src/lib/autoMute";
import { commonExclusion } from "../src/lib/autoBroadcast";
import { parseManagerProfiles } from "../src/lib/managerProfile";

let fails = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

const profiles = parseManagerProfiles(JSON.stringify({ "nur@d.kz": { city: "Астана", auto: false }, "ilyas@d.kz": { closer: false }, "x@d.kz": { auto: "нет" } }));
check("профиль: выключено только явным false", [profiles["nur@d.kz"].auto, profiles["ilyas@d.kz"].auto, profiles["x@d.kz"].auto], [false, true, true]);
const muted = mutedManagers(profiles);
check("выключенные менеджеры", Array.from(muted), ["nur@d.kz"]);
check("номера выключенного менеджера", Array.from(mutedLineCodes(muted, [{ code: "m-nur", managerEmail: "NUR@d.kz" }, { code: "m-ilyas", managerEmail: "ilyas@d.kz" }])), ["m-nur"]);
const people = mutedPeople(
  muted,
  [
    { managerEmail: "nur@d.kz", phone: "+7 701 111 22 33", messenger: "8 702 444 55 66" },
    { managerEmail: "ilyas@d.kz", phone: "+7 705 000 00 01" },
  ],
  [{ managerEmail: " Nur@D.kz ", phone: "87077778899" }, { managerEmail: "", phone: "+77010000002" }]
);
check("его люди: телефон и мессенджер карточки, лиды; чужие и ничьи — нет", Array.from(people).sort(), ["7011112233", "7024445566", "7077778899"]);
check("никто не выключен — никого не трогаем", mutedPeople(new Set(), [{ managerEmail: "nur@d.kz", phone: "+77011112233" }], []).size, 0);
const ctx = { now: new Date(), staff: new Set<string>(), optedOut: new Set<string>(), facts: new Map(), sent: new Map(), noAuto: people };
check("автопилот: его человеку не пишет, чужому — пишет", [commonExclusion("7011112233", ctx), commonExclusion("7050000001", ctx)], [AUTO_MUTED_WHY, ""]);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nПровалено: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
