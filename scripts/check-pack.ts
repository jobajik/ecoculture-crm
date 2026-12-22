/** Компактная передача списков в браузер (`src/lib/pack.ts`): туда и обратно — без потерь. Запуск: npx tsx scripts/check-pack.ts */
import { pack, unpack } from "../src/lib/pack";
let fails = 0;
const same = (name: string, v: unknown, want: unknown = v) => {
  const got = unpack(pack(v));
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(got)}`}`);
};
same("список записей", [{ a: 1, b: "x" }, { a: 2, b: "" }, { b: "другой порядок", a: 3 }]);
same("вложенные списки и записи", { orders: [{ id: "1", items: [{ q: 1 }, { q: 2, note: "n" }] }, { id: "2", items: [] }], pay: { "ORD-1": { left: 0, ok: false } } });
same("пустое: null, пустая строка, пустой список, пустой объект", [null, "", [], {}, 0, false]);
same("поле undefined опускается", [{ a: undefined, b: 1 }], [{ b: 1 }]);
same("числа, похожие на служебные", [[-1, -2, 0], [-1], [[-1]], { a: [-2, "2026"] }]);
same("кавычки, переносы, кириллица, смайлик", ["\"a\"", "x\ny", "ё</script>", "🌸", "\u2028"]);
same("имена полей со знаками", [{ "a\"b": 1, "c,d": 2 }, { __proto: 1 }]);
const d = unpack(pack({ at: new Date("2026-12-22T05:00:00Z") })) as { at: Date };
if (!(d.at instanceof Date) || d.at.toISOString() !== "2026-12-22T05:00:00.000Z") { fails++; console.log("FAIL дата"); } else console.log("OK   дата остаётся датой");
for (const [name, bad] of [["функция", { f: () => 1 }], ["Map", new Map()]] as const) {
  try { pack(bad); fails++; console.log(`FAIL ${name} — должна быть ошибка`); } catch { console.log(`OK   ${name} — ошибка, а не тихая потеря`); }
}
const rows = Array.from({ length: 1000 }, (_, i) => ({ orderId: `ORD-${i}`, managerEmail: "a@b.kz", clientName: "Клиент", totalAmount: i * 10, paid: i % 2 === 0 }));
const ratio = pack(rows).length / JSON.stringify(rows).length;
console.log(`${ratio < 0.6 ? "OK  " : "FAIL"} короче обычной записи: ${Math.round(ratio * 100)} %`);
if (ratio >= 0.6) fails++;
console.log(fails ? `\nНе прошло: ${fails}` : "\nВсе проверки прошли");
process.exit(fails ? 1 : 0);
