// Поиск по людям раздела «Клиенты → Люди»: одно поле, искать можно именем, городом, телефоном в любом написании
// или именем менеджера. Чистая функция — её зовёт страница и проверка.

const norm = (s: string) => (s || "").toLowerCase().replace(/ё/g, "е").replace(/[«»"'.,()]/g, " ").replace(/\s+/g, " ").trim();

export interface PersonHaystack {
  name: string;
  city: string;
  phone: string;
  ownerName: string;
}

/**
 * Подходит ли человек под запрос. Каждое слово запроса должно найтись в имени, городе или имени менеджера; слово из
 * цифр ищется в номере (от трёх цифр: по двум нашлась бы половина базы). «+7 701 555» и «8701555» — один запрос:
 * ведущие 7 и 8 у номера не сравниваются. Пустой запрос подходит всем.
 */
export function matchesPerson(p: PersonHaystack, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  const onlyPhone = digits.length >= 3 && /^[\d\s+\-()]+$/.test(query.trim());
  const phone = (p.phone || "").replace(/\D/g, "");
  if (onlyPhone) {
    const tail = digits.length >= 11 && (digits[0] === "7" || digits[0] === "8") ? digits.slice(1) : digits;
    return phone.includes(tail);
  }
  const hay = norm(`${p.name} ${p.city} ${p.ownerName}`);
  return q.split(" ").every((w) => (/^\d{3,}$/.test(w) ? phone.includes(w) || hay.includes(w) : hay.includes(w)));
}
