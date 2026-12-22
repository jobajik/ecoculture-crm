import { pgMode, pgStamp } from "./pgTables";

/**
 * Тяжёлый расчёт — один раз на состояние данных (22.12.2026, свой сервер). «База» людей собирается из девяти вкладок и 70
 * тысяч сообщений; её спрашивают «Сегодня», «Люди», «Квалификация» и каждая карточка клиента. Пока ни одна из названных
 * вкладок не изменилась, все получают готовое; кто спросил во время расчёта — ждёт его же, а не считает второй раз.
 *
 * Правила: перечислить ВСЕ вкладки, из которых берётся ответ (забытая — человек не увидит правку); всё, что зависит не от
 * таблиц (день, параметры), — в `key`; результат общий — на месте не менять. На Google-таблице номеров правок нет, и расчёт
 * идёт каждый раз, как раньше.
 */
interface Slot {
  stamp: string;
  value: Promise<unknown>;
}
const holder = globalThis as unknown as { __tableMemo?: Map<string, Slot> };

export async function memoByTables<T>(name: string, tabs: string[], key: string, compute: () => Promise<T>): Promise<T> {
  if (!pgMode()) return compute();
  // Номера берутся ДО расчёта: правка во время него даст другой номер, и следующий посчитает заново.
  const stamp = `${key}|${await pgStamp(tabs)}`;
  const slots = (holder.__tableMemo ??= new Map());
  const had = slots.get(name);
  if (had && had.stamp === stamp) return had.value as Promise<T>;
  const value = compute();
  const slot: Slot = { stamp, value };
  slots.set(name, slot);
  value.catch(() => slots.get(name) === slot && slots.delete(name)); // неудачу не запоминаем
  return value;
}
