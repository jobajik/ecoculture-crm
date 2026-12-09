import { FLOWER_TYPE_LABELS, formatGrade, isChrysanthemum } from "./constants";

/**
 * Индивидуальная скидка от объёма (09.12.2026, владелец вместе с новым прайсом на хризантему: «На заказы от 500 шт
 * индивидуальная скидка до 10%»). Это не цена прайса: размер скидки решает человек. Поэтому бот и помощники на номерах
 * менеджеров о ней ГОВОРЯТ, но размер не называют и такой заказ сами не оформляют — счёт Kaspi ушёл бы по полной цене.
 *
 * Первая версия была строкой в указаниях владельца и правилом в подсказке — проба (`bot-try`) показала, что модель её
 * не держит: на «600 шт., скидка будет?» ответила «скидка не предусмотрена» и оформила заказ на 162 000 ₸, на 1 000 шт.
 * оформила молча. Правило из граблей 1.11: что нельзя нарушать, проверяет код. Поэтому условие — настройка
 * `VolumeDiscount` (JSON-список), подсказка строится из неё, а заказ стережёт `volumeDiscountHit` в `placeBotOrder`.
 *
 *   [{"flowerType":"chrysanthemum","from":500,"upToPercent":10}]
 * Пустая или испорченная настройка — скидки нет (ничего не ломается). Ставит и снимает `scripts/volume-discount.ts`.
 * Модуль чистый — проверка `scripts/check-volume-discount.ts`.
 */
export const VOLUME_DISCOUNT_SETTING = "VolumeDiscount";

export interface VolumeDiscountRule {
  flowerType: string;
  /** С какого количества в одном заказе (все сорта и категории этого цветка вместе). */
  from: number;
  /** До скольких процентов. */
  upToPercent: number;
}

export function parseVolumeDiscount(raw: string | undefined): VolumeDiscountRule[] {
  if (!raw || !raw.trim()) return [];
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    return data
      .map((x) => x as Record<string, unknown>)
      .map((x) => ({ flowerType: String(x.flowerType || ""), from: Math.round(Number(x.from) || 0), upToPercent: Number(x.upToPercent) || 0 }))
      .filter((x) => !!FLOWER_TYPE_LABELS[x.flowerType] && x.from > 0 && x.upToPercent > 0 && x.upToPercent < 100);
  } catch {
    return [];
  }
}

/** Хризантема Есентая и хризантема Rose Farm для клиента — один цветок: считаем вместе. */
const sameFlower = (rule: string, item: string) => rule === item || (isChrysanthemum(rule) && isChrysanthemum(item));
const flowerName = (flowerType: string) => (isChrysanthemum(flowerType) ? "Хризантема" : FLOWER_TYPE_LABELS[flowerType] ?? flowerType);

export interface VolumeDiscountHit {
  rule: VolumeDiscountRule;
  /** Сколько стеблей этого цветка в заказе. */
  quantity: number;
}

/** Попадает ли заказ под скидку от объёма: стеблей этого цветка в заказе не меньше порога. Несколько правил — первое. */
export function volumeDiscountHit(rules: VolumeDiscountRule[], items: { flowerType: string; quantity: number }[]): VolumeDiscountHit | null {
  for (const rule of rules) {
    const quantity = items.filter((i) => sameFlower(rule.flowerType, i.flowerType)).reduce((s, i) => s + (Number(i.quantity) || 0), 0);
    if (quantity >= rule.from) return { rule, quantity };
  }
  return null;
}

const num = (n: number) => Math.round(n).toLocaleString("ru-RU").replace(/\s/g, " ");

/** Что уходит клиенту вместо подтверждения заказа. */
export function volumeDiscountReply(hit: VolumeDiscountHit): string {
  return `На заказ от ${num(hit.rule.from)} шт. у нас индивидуальная скидка до ${hit.rule.upToPercent} %. Уточню размер по вашему заказу и напишу вам здесь же.`;
}

/** Записка команде и менеджеру клиента: что хотел клиент и что от них нужно. */
export function volumeDiscountNote(hit: VolumeDiscountHit, items: { flowerType: string; variety: string; grade: string; quantity: number; unitPrice: number }[], deliveryDate: string): string {
  const list = items.map((i) => `${i.variety || flowerName(i.flowerType)} ${formatGrade(i.grade)} ${num(i.quantity)} шт. по ${num(i.unitPrice)} ₸`).join(", ");
  const total = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ? ` на ${deliveryDate.slice(8, 10)}.${deliveryDate.slice(5, 7)}` : "";
  return `внимание: скидка от объёма — клиент берёт ${list}${day}, по прайсу ${num(total)} ₸. От ${num(hit.rule.from)} шт. скидка до ${hit.rule.upToPercent} %: заказ НЕ оформлен. Назначьте цену, оформите заявку и ответьте клиенту`;
}

/**
 * Клиент только обсуждает такой объём (заказ ещё не подтверждён), а модель уже ответила по-своему — на пробе она сказала
 * «на 600 шт. цена по прайсу». Поэтому ответ тоже ставит код: первый раз — про скидку, дальше — что размер уточняется
 * (одно и то же сообщение дважды не шлём). `ours` — наши последние реплики в разговоре.
 */
export function volumeDiscountTalkReply(hit: VolumeDiscountHit, ours: string[]): string {
  return volumeDiscountOnce(volumeDiscountReply(hit), ours);
}

/** Мы уже сказали клиенту про скидку — второй раз то же сообщение не шлём: «размер ещё уточняю». Иной текст — как есть. */
export function volumeDiscountOnce(text: string, ours: string[]): string {
  const about = (t: string) => /индивидуальная скидка до \d/.test(t);
  return about(text) && ours.some(about) ? "Размер скидки по вашему заказу ещё уточняю, напишу вам здесь же." : text;
}

/** Записка команде, когда заказ ещё не подтверждён (цен в черновике нет). */
export function volumeDiscountTalkNote(hit: VolumeDiscountHit, items: { flowerType: string; variety: string; grade: string; quantity: number }[]): string {
  const list = items.map((i) => `${i.variety || flowerName(i.flowerType)} ${formatGrade(i.grade)} ${num(i.quantity)} шт.`.replace(/\s+/g, " ")).join(", ");
  return `внимание: скидка от объёма — клиент спрашивает ${list}. От ${num(hit.rule.from)} шт. скидка до ${hit.rule.upToPercent} %: бот размер не называет и заказ не оформляет. Назначьте цену и ответьте клиенту`;
}

/** Блок подсказки для бота и помощников. Пусто — правил нет. */
export function volumeDiscountPromptBlock(rules: VolumeDiscountRule[]): string {
  if (rules.length === 0) return "";
  return [
    "СКИДКА ОТ ОБЪЁМА (условие владельца, действует сейчас):",
    ...rules.map((r) => `- ${flowerName(r.flowerType)}: на заказ от ${num(r.from)} шт. (все сорта и категории вместе) — индивидуальная скидка до ${r.upToPercent} %.`),
    "Размер скидки решает руководитель, не ты. Клиент берёт такой объём или спрашивает про скидку на объём — скажи, что на",
    "такой заказ скидка возможна, размер ты уточнишь и напишешь здесь же. НЕ говори, что скидки нет. Процент и цену со",
    "скидкой сам НЕ называй. Заказ на такой объём сам НЕ оформляй (order не заполняй) — позови человека: заполни поле для",
    "менеджера (alert или needs_manager) текстом «скидка от объёма: позиция, количество». Объём меньше порога — скажи,",
    "с какого количества действует скидка, и оформляй по прайсу как обычно.",
  ].join("\n");
}
