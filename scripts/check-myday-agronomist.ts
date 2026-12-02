/**
 * «Мой день» агронома (02.12.2026): срезано сегодня, неделя и месяц против прогноза, доля высшей, списания.
 *
 * Стережём: только свой цветок, срезка — приёмка основного склада по дню срезки (отрезки для офиса с нулевым
 * приходом не в счёт), «к сегодня» — прошедшие недели целиком и текущая по дням, будущие недели без прогноза названы.
 */
import { buildAgronomistDay } from "../src/lib/myDay/agronomist";
import { weeksOfMonth } from "../src/lib/constants";
import type { Batch, Writeoff } from "../src/lib/types";

let fails = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) fails += 1;
  console.log(`${ok ? "OK  " : "ПЛОХО"} ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (ждали ${JSON.stringify(expected)})`}`);
}

const TODAY = "2026-12-09"; // среда второй недели декабря (7–13)
const batch = (id: string, flowerType: string, grade: string, harvestDate: string, quantityIn: number, more: Partial<Batch> = {}): Batch =>
  ({ batchId: id, receivedAt: `${harvestDate}T05:00:00Z`, harvestDate, flowerType, variety: "V", grade, quantityIn, quantityRemaining: quantityIn, location: "", receivedByEmail: "", store: "", sourceBatchId: "", ...more } as Batch);
const wo = (id: string, batchId: string, quantity: number, createdAt: string, reason: string): Writeoff => ({ writeoffId: id, batchId, quantity, createdAt, reason, warehouseEmail: "" });

const weeks = weeksOfMonth("2026-12");
check("недели декабря 2026", weeks.map((w) => w.shortLabel), ["1–6", "7–13", "14–20", "21–27", "28–31"]);

const batches = [
  batch("B1", "rose", "80", "2026-12-09", 1000),
  batch("B2", "rose", "50", "2026-12-09", 500),
  batch("B3", "rose", "60", "2026-12-08", 700),
  batch("B4", "rose", "90", "2026-12-03", 2000),
  batch("B5", "eustoma", "Стандарт", "2026-12-07", 300),
  batch("B6", "rose", "60", "2026-11-30", 900),
  // Не в счёт: чужое производство, отрезок для офиса (приход ноль), партия офиса.
  batch("B7", "chrysanthemum", "Высшая", "2026-12-09", 5000),
  batch("B8", "rose", "60", "2026-12-09", 0, { store: "office", sourceBatchId: "B1" }),
  batch("B9", "rose", "60", "2026-12-09", 400, { store: "office" }),
];
const writeoffs = [
  wo("W1", "B4", 100, "2026-12-08T06:00:00Z", "Завял"),
  wo("W2", "B3", 50, "2026-12-09T06:00:00Z", "Завял · с 01.12"),
  wo("W3", "B1", 30, "2026-12-09T06:00:00Z", "Сломан"),
  wo("W4", "B7", 999, "2026-12-09T06:00:00Z", "Завял"),
  wo("W5", "B6", 500, "2026-12-01T06:00:00Z", "Завял"),
];
const forecast = { rose: { "2026-12-W1": 2100, "2026-12-W2": 7000, "2026-12-W3": 0, "2026-12-W4": 6000, "2026-12-W5": 0 }, eustoma: { "2026-12-W2": 700 } };

const d = buildAgronomistDay({ farm: "rose_farm", batches, writeoffs, forecast, today: TODAY });

console.log("\n— Сегодня и неделя —");
check("срезано сегодня: свой цветок, основной склад", [d.today.stems, d.today.batches, d.today.yesterday], [1500, 2, 700]);
check("неделя 7–13: прогноз розы и эустомы вместе", [d.week?.label, d.week?.plan, d.week?.fact], ["7–13 декабря", 7700, 2500]);
check("к сегодня по неделе: три дня из семи", d.week?.expected, 3300);

console.log("\n— Месяц —");
check("срезано с начала месяца (ноябрь не в счёт)", d.month.fact, 4500);
check("прогноз месяца", d.month.plan, 15800);
check("к сегодня: первая неделя целиком и три дня второй", d.month.expected, 2100 + 3300);
check("процент — к «на сегодня»", Math.round(d.month.percent ?? 0), 83);
check("недели: прошлая, текущая, будущие", d.month.weeks.map((w) => [w.state, w.fact]), [["past", 2000], ["current", 2500], ["future", 0], ["future", 0], ["future", 0]]);
check("будущие недели без прогноза названы, прошлые — нет", d.month.noForecast, ["14–20 декабря", "28–31 декабря"]);

console.log("\n— Какой цветок —");
const rose = d.month.byFlower.find((f) => f.flowerType === "rose");
check("роза: высшая — 80 см и длиннее", [rose?.fact, Math.round(rose?.topPercent ?? 0)], [4200, 71]);
check("хризантемы Есентая в списке нет", d.month.byFlower.some((f) => f.flowerType === "chrysanthemum"), false);

console.log("\n— Списания за 7 дней —");
check("свой цветок, 7 дней; чужое и старое — нет", d.writeoffs.stems, 180);
check("причины склеены без примечания", d.writeoffs.reasons, [{ reason: "Завял", stems: 150 }, { reason: "Сломан", stems: 30 }]);
check("доля — от срезанного за те же дни", Math.round((d.writeoffs.percent ?? 0) * 10) / 10, 4);

console.log("\n— Границы —");
const es = buildAgronomistDay({ farm: "esentai", batches, writeoffs, forecast, today: TODAY });
check("Есентай видит только хризантему", [es.today.stems, es.writeoffs.stems, es.month.plan], [5000, 999, 0]);
check("без прогноза: процента нет, все недели с сегодняшней названы", [es.month.percent, es.month.noForecast.length], [null, 4]);
const empty = buildAgronomistDay({ farm: "rose_farm", batches: [], writeoffs: [], forecast: {}, today: TODAY });
check("пустая база не роняет расчёт", [empty.today.stems, empty.month.fact, empty.writeoffs.percent], [0, 0, null]);

console.log(fails === 0 ? "\nВсе проверки прошли" : `\nНЕ ПРОШЛО: ${fails}`);
process.exit(fails === 0 ? 0 : 1);
