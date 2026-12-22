"use client";

import clsx from "clsx";
import {
  FLOWER_TYPE_LABELS,
  GRADE_LABELS,
  formatGrade,
  getGradesFor,
  gradeForVariety,
  isMiniMixVariety,
  type FlowerType,
  flowerPickLabel,
} from "@/lib/constants";
import { priceFromMap } from "@/lib/priceList";
import Icon from "@/components/Icon";

/**
 * Позиции заявки — один компонент на обе формы: клиентскую и магазинную.
 *
 * Раньше у розницы была своя таблица всего ассортимента с полем количества в
 * каждой строке. На бумаге это выглядело удобнее, а на деле, пока склад и
 * внутренний прайс не заполнены, разворачивалось в двести строк «Мини-микс
 * кустовые» с прочерками — владелец увидел это первым. Позиции добавляются так
 * же, как у оптовых менеджеров: выбрал цветок, сорт, длину, вписал количество.
 *
 * Держать две копии этого блока нельзя: правку в одном месте забудут в другом,
 * и формы разойдутся — это ровно те же грабли, что с проверкой готовности
 * заявки, разъехавшейся по четырём местам.
 */

export interface DraftItem {
  /**
   * Позиция уже записанной заявки. У новой пусто — по этому сервер и отличает
   * «поправить существующую» от «дописать ещё одну».
   */
  itemId?: string;
  flowerType: FlowerType;
  variety: string;
  grade: string;
  quantity: string;
  unitPrice: string;
}

/** Пустая позиция с подставленной ценой из прайса. */
export function emptyItem(
  varieties: Record<string, string[]>,
  prices: Record<string, number>,
  /** Если цветок ограничен (заявка зав. складом клиенту — только её цветок), первая позиция — первый разрешённый. */
  onlyTypes?: string[]
): DraftItem {
  const type = (onlyTypes && onlyTypes.length ? (onlyTypes.includes("rose") ? "rose" : onlyTypes[0]) : "rose") as FlowerType;
  const variety = varieties[type]?.[0] ?? "";
  const grade = getGradesFor(type)[0] ?? "";
  const price = priceFromMap(prices, type, variety, grade);
  return {
    flowerType: type,
    variety,
    grade,
    quantity: "",
    unitPrice: price > 0 ? String(price) : "",
  };
}

/** Градации, доступные сорту: у мини-микса — только «Мини-микс». */
function gradesForRow(flowerType: FlowerType, variety: string): string[] {
  return getGradesFor(flowerType).filter((g) => !isMiniMixVariety(variety) || g === "Мини-микс");
}

/**
 * Следующая позиция: тот же цветок и сорт, что в предыдущей строке, длина —
 * следующая по порядку (заявку обычно набирают «60, 70, 80» одного сорта).
 */
export function nextItem(
  prev: DraftItem | undefined,
  varieties: Record<string, string[]>,
  prices: Record<string, number>,
  onlyTypes?: string[]
): DraftItem {
  if (!prev || !prev.variety) return emptyItem(varieties, prices, onlyTypes);
  const grades = gradesForRow(prev.flowerType, prev.variety);
  const at = grades.indexOf(prev.grade);
  const grade = (at >= 0 ? grades[at + 1] : undefined) ?? grades[0] ?? "";
  const price = priceFromMap(prices, prev.flowerType, prev.variety, grade);
  return {
    flowerType: prev.flowerType,
    variety: prev.variety,
    grade,
    quantity: "",
    unitPrice: price > 0 ? String(price) : "",
  };
}

/** Ключ остатка склада — тот же, что у прайса. */
export function stockKey(flowerType: string, variety: string, grade: string): string {
  return `${flowerType}|${variety}|${grade}`;
}

export default function OrderItemsEditor({
  varieties,
  prices,
  items,
  onChange,
  stock,
  showPrice = true,
  onlyTypes,
}: {
  /** Какие цветы можно выбрать; не задано — все. Сервер проверяет то же (грабли 1.11). */
  onlyTypes?: string[];
  varieties: Record<string, string[]>;
  /** Действующий прайс: «цветок|сорт|градация» → цена. */
  prices: Record<string, number>;
  items: DraftItem[];
  onChange: (items: DraftItem[]) => void;
  /**
   * Остаток склада той же формы ключа. Показывается подписью под позицией —
   * это подсказка, а не запрет: склад ещё принимает срезку, и заявку на завтра
   * нормально ставить с запасом.
   */
  stock?: Record<string, number>;
  /**
   * Показывать ли цену. У городской заявки её нет по замыслу: РОП двигает в
   * регион объём, а сумму поступлений подтверждает потом бухгалтер. Поле цены
   * там означало бы «забыли заполнить», хотя заполнять нечего.
   */
  showPrice?: boolean;
}) {
  function updateItem(idx: number, patch: Partial<DraftItem>) {
    onChange(items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  /**
   * Меняется позиция — подставляем цену из прайса. Но только если человек ещё
   * не поставил свою: затирать введённую руками цену нельзя, иначе он поправит
   * её, переключит длину и молча потеряет правку.
   */
  function updatePosition(idx: number, patch: Partial<DraftItem>) {
    onChange(
      items.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        // «Мини-микс одноголовые» — без длины: градация всегда «Мини-микс».
        // Сменили сорт обратно на обычный — возвращаем первую длину.
        if (patch.variety !== undefined) {
          if (isMiniMixVariety(next.variety)) next.grade = gradeForVariety(next.flowerType, next.variety, next.grade);
          else if (isMiniMixVariety(it.variety) && next.grade === "Мини-микс") next.grade = getGradesFor(next.flowerType)[0] ?? "";
        }
        const wasSuggested =
          !it.unitPrice ||
          Number(it.unitPrice) === priceFromMap(prices, it.flowerType, it.variety, it.grade);
        if (wasSuggested) {
          const price = priceFromMap(prices, next.flowerType, next.variety, next.grade);
          next.unitPrice = price > 0 ? String(price) : "";
        }
        return next;
      })
    );
  }

  /**
   * При смене типа цветка сорт и градация остаются, если они есть и у нового цветка (хризантема Есентай ⇄ Rose Farm —
   * те же сорта и категории), иначе — первые доступные. 04.11.2026 №QY5XT: менеджер переключил цветок, и «Altaj Вторая»
   * молча стала «Altaj Высшая» по 630 ₸ вместо 400 — клиент оплатил вторую.
   */
  function changeFlowerType(idx: number, flowerType: FlowerType) {
    const cur = items[idx];
    const grades = getGradesFor(flowerType);
    const list = varieties[flowerType] ?? [];
    updatePosition(idx, {
      flowerType,
      grade: cur && grades.includes(cur.grade) ? cur.grade : grades[0] ?? "",
      variety: cur && list.includes(cur.variety) ? cur.variety : list[0] ?? "",
    });
  }

  const total = items.reduce(
    (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0),
    0
  );
  const stems = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);

  // Остаток по сорту целиком (все длины) — подсказка в списке сортов.
  const varietyStock = new Map<string, number>();
  if (stock) {
    for (const [key, qty] of Object.entries(stock)) {
      const [ft, v] = key.split("|");
      const k = `${ft}|${v}`;
      varietyStock.set(k, (varietyStock.get(k) ?? 0) + (Number(qty) || 0));
    }
  }
  const stockLabel = (n: number) => (n > 0 ? n.toLocaleString("ru-RU") : "нет");

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-medium">Позиции заявки</h2>
        <button
          type="button"
          onClick={() => onChange([...items, nextItem(items[items.length - 1], varieties, prices, onlyTypes)])}
          className="btn-secondary !py-1"
        >
          + Добавить позицию
        </button>
      </div>

      <div className="space-y-3">
        {items.map((it, idx) => {
          const onHand = stock?.[stockKey(it.flowerType, it.variety, it.grade)] ?? 0;
          const wanted = Number(it.quantity) || 0;
          return (
            <div
              key={idx}
              className={clsx(
                "grid grid-cols-2 gap-2 items-end border-b border-line-hairline pb-3 last:border-0",
                showPrice ? "sm:grid-cols-9" : "sm:grid-cols-8"
              )}
            >
              <div className="col-span-2 sm:col-span-2">
                <label className="block">
                <span className="label">Тип</span>
                <select
                  className="input"
                  value={it.flowerType}
                  onChange={(e) => changeFlowerType(idx, e.target.value as FlowerType)}
                >
                  {Object.keys(FLOWER_TYPE_LABELS).filter((value) => !onlyTypes || onlyTypes.includes(value)).map((value) => (
                    <option key={value} value={value}>
                      {flowerPickLabel(value)}
                    </option>
                  ))}
                </select>
                </label>
              </div>
              <div className="col-span-2 sm:col-span-2">
                <label className="block">
                <span className="label">Сорт *</span>
                <select
                  className="input"
                  value={it.variety}
                  onChange={(e) => updatePosition(idx, { variety: e.target.value })}
                >
                  {/* Пусто бывает у позиции из заказа WhatsApp: клиент сорт не назвал. */}
                  {!it.variety && <option value="">— выберите —</option>}
                  {(varieties[it.flowerType] ?? []).map((v) => (
                    <option key={v} value={v}>
                      {stock ? `${v} · ${stockLabel(varietyStock.get(`${it.flowerType}|${v}`) ?? 0)}` : v}
                    </option>
                  ))}
                </select>
                </label>
              </div>
              <div className="col-span-2 sm:col-span-2">
                <label className="block">
                <span className="label">{GRADE_LABELS[it.flowerType]} *</span>
                <select
                  className="input"
                  value={it.grade}
                  onChange={(e) => updatePosition(idx, { grade: e.target.value })}
                >
                  {!it.grade && <option value="">— выберите —</option>}
                  {gradesForRow(it.flowerType, it.variety).map((grade) => (
                    <option key={grade} value={grade}>
                      {stock
                        ? `${formatGrade(grade)} · ${stockLabel(stock[stockKey(it.flowerType, it.variety, grade)] ?? 0)}`
                        : formatGrade(grade)}
                    </option>
                  ))}
                </select>
                </label>
              </div>
              <div>
                {/* Остаток склада — подсказка В ПОДПИСИ, а не строкой под
                    полем: строка под полем ломает выравнивание ряда, и «Кол-во»
                    уезжает выше соседних подписей. Нужен он ровно в тот момент,
                    когда вводят число, — поэтому стоит здесь, а не отдельной
                    таблицей ассортимента (её владелец забраковал: пока склад и
                    внутренний прайс пусты, она разворачивалась в двести строк
                    с прочерками). */}
                <label className="label">
                  Кол-во, шт *
                  {stock && (
                    <span
                      className={clsx(
                        "font-normal",
                        wanted > onHand && onHand > 0 ? "text-status-warning-ink" : "text-ink-muted"
                      )}
                    >
                      {" "}
                      ·{" "}
                      {onHand > 0
                        ? `на складе ${onHand.toLocaleString("ru-RU")}`
                        : "на складе нет"}
                    </span>
                  )}
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  className="input"
                  value={it.quantity}
                  onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                />
              </div>
              <div
                className={clsx(
                  "flex gap-2 col-span-2",
                  showPrice ? "sm:col-span-2" : "sm:col-span-1 sm:justify-end"
                )}
              >
                {showPrice && (
                <div className="flex-1">
                  <label className="block">
                  <span className="label">
                    Цена, ₸ *
                    {priceFromMap(prices, it.flowerType, it.variety, it.grade) > 0 && (
                      <span className="font-normal text-ink-muted">
                        {" "}
                        · прайс{" "}
                        {priceFromMap(prices, it.flowerType, it.variety, it.grade).toLocaleString(
                          "ru-RU"
                        )}
                      </span>
                    )}
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="input"
                    value={it.unitPrice}
                    onChange={(e) => updateItem(idx, { unitPrice: e.target.value })}
                  />
                  </label>
                </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    // Копия без номера позиции: на сервере это новая строка.
                    const { itemId: _skip, ...copy } = it;
                    void _skip;
                    onChange([...items.slice(0, idx + 1), { ...copy }, ...items.slice(idx + 1)]);
                  }}
                  className="self-end min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[40px] rounded-lg text-ink-secondary hover:bg-surface-plane flex items-center justify-center"
                  title="Копировать строку"
                  aria-label="Копировать строку"
                >
                  ⧉
                </button>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onChange(items.filter((_, i) => i !== idx))}
                    className="self-end min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[40px] rounded-lg text-status-critical hover:bg-status-critical/10 flex items-center justify-center"
                    title="Удалить позицию"
                    aria-label="Удалить позицию"
                  >
                    <Icon name="close" className="inline-block w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="text-right mt-4 font-medium">
        {showPrice
          ? `Итого: ${total.toLocaleString("ru-RU")} ₸`
          : `Всего: ${stems.toLocaleString("ru-RU")} шт.`}
      </div>
    </div>
  );
}
