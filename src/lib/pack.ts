/**
 * Большой список — в браузер одной компактной строкой (22.12.2026). «Заявки», «Оплаты», «Партии» и «Лиды» отдавали страницу
 * по 3–4 МБ: у каждой из тысяч записей повторялись имена всех полей, а React ещё и обходил каждую по полю — на сервере
 * при сборке страницы и в браузере при оживлении. Здесь имена полей пишутся один раз на вид записи, а сама страница несёт
 * одну строку. Данные те же до последнего поля: `unpack(pack(x))` равно `x` (поле со значением undefined опускается).
 *
 * Модуль общий для сервера и браузера (грабли 1.8) и чистый. Проверка — `scripts/check-pack.ts`.
 *   страница:  <OrdersTable packed={pack({ orders })} />        компонент:  useUnpacked(packed)
 */
export type Packed<T> = string & { readonly __packed?: T };

const ARRAY = -1;
const DATE = -2;

export function pack<T>(value: T): Packed<T> {
  const shapes: string[][] = [];
  const ids = new Map<string, number>();
  const walk = (v: unknown): unknown => {
    if (v === undefined || v === null) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v !== "object") {
      if (typeof v === "function" || typeof v === "symbol" || typeof v === "bigint") throw new Error("pack: такое значение в браузер не передать");
      return v;
    }
    if (Array.isArray(v)) return [ARRAY, ...v.map(walk)];
    if (v instanceof Date) return [DATE, v.toISOString()];
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) throw new Error("pack: только обычные объекты, списки и даты");
    const keys: string[] = [];
    const out: unknown[] = [0];
    for (const [k, x] of Object.entries(v)) {
      if (x === undefined) continue;
      keys.push(k);
      out.push(walk(x));
    }
    const sign = keys.join("\u0001");
    let id = ids.get(sign);
    if (id === undefined) {
      id = shapes.push(keys) - 1;
      ids.set(sign, id);
    }
    out[0] = id;
    return out;
  };
  const body = walk(value);
  return JSON.stringify([shapes, body]) as Packed<T>;
}

export function unpack<T>(packed: Packed<T>): T {
  const [shapes, body] = JSON.parse(packed) as [string[][], unknown];
  const walk = (v: unknown): unknown => {
    if (!Array.isArray(v)) return v;
    const head = v[0] as number;
    if (head === ARRAY) return v.slice(1).map(walk);
    if (head === DATE) return new Date(v[1] as string);
    const out: Record<string, unknown> = {};
    shapes[head].forEach((k, i) => (out[k] = walk(v[i + 1])));
    return out;
  };
  return walk(body) as T;
}
