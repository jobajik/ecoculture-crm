// Что показывает общий поиск (Ctrl K) кроме найденного на сервере: разделы меню и «Недавнее».
// Чистый модуль без React: его правила покрыты проверкой scripts/check-palette.ts.

import type { SearchHit } from "./globalSearch";

/** Строка в списке поиска: клиент, заявка, лид (с сервера) или раздел меню. */
export type PaletteItem = Omit<SearchHit, "kind"> & { kind: SearchHit["kind"] | "page" };

interface MenuLink {
  href: string;
  label: string;
  subs: { href: string; label: string; group?: string }[];
}

/** Меню человека одним списком: раздел и каждая его вкладка. Адрес встречается один раз. */
export function pagesOf(links: MenuLink[]): PaletteItem[] {
  const seen = new Set<string>();
  const out: PaletteItem[] = [];
  const add = (href: string, title: string, subtitle: string) => {
    if (seen.has(href)) return;
    seen.add(href);
    out.push({ kind: "page", href, title, subtitle });
  };
  for (const link of links) {
    for (const sub of link.subs) add(sub.href, sub.label, link.label);
    add(link.href, link.label, "");
  }
  return out;
}

const norm = (text: string) => text.toLowerCase().replace(/ё/g, "е").trim();

/**
 * Разделы под запрос: каждое слово запроса должно встретиться в названии вкладки или раздела.
 * Сначала те, где название НАЧИНАЕТСЯ с запроса; не больше `limit` — разделы не должны вытеснять клиентов и заявки.
 */
export function matchPages(pages: PaletteItem[], query: string, limit = 4): PaletteItem[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const first = words[0];
  const found = pages.filter((page) => {
    const text = `${norm(page.title)} ${norm(page.subtitle)}`;
    return words.every((word) => text.includes(word));
  });
  const rank = (page: PaletteItem) => (norm(page.title).startsWith(first) ? 0 : norm(page.title).includes(first) ? 1 : 2);
  return found
    .map((page, index) => ({ page, index }))
    .sort((a, b) => rank(a.page) - rank(b.page) || a.index - b.index)
    .slice(0, limit)
    .map((x) => x.page);
}

export const RECENT_LIMIT = 6;

/** Новое — первым, повтор того же адреса поднимается наверх, хвост обрезается. Метка состояния не хранится: она устареет. */
export function withRecent(list: PaletteItem[], item: PaletteItem, limit = RECENT_LIMIT): PaletteItem[] {
  const clean: PaletteItem = { kind: item.kind, title: item.title, subtitle: item.subtitle, href: item.href };
  return [clean, ...list.filter((x) => x.href !== item.href)].slice(0, limit);
}

const KINDS = new Set(["client", "order", "lead", "page"]);

/** Разбор того, что лежит в браузере: чужое и испорченное отбрасывается, а не роняет поиск. */
export function parseRecent(raw: string | null): PaletteItem[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: PaletteItem[] = [];
    for (const x of data) {
      if (!x || typeof x !== "object") continue;
      const r = x as Record<string, unknown>;
      if (typeof r.href !== "string" || !r.href.startsWith("/") || r.href.startsWith("//")) continue;
      if (typeof r.title !== "string" || typeof r.kind !== "string" || !KINDS.has(r.kind)) continue;
      out.push({
        kind: r.kind as PaletteItem["kind"],
        href: r.href,
        title: r.title,
        subtitle: typeof r.subtitle === "string" ? r.subtitle : "",
      });
    }
    return out.slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

// Ключ свой у каждого сотрудника: на общем компьютере недавнее одного не видно другому.
const keyFor = (who: string) => `crm:recent:${who || "?"}`;

export function readRecent(who: string): PaletteItem[] {
  try {
    return parseRecent(window.localStorage.getItem(keyFor(who)));
  } catch {
    return [];
  }
}

export function rememberRecent(who: string, item: PaletteItem): void {
  try {
    window.localStorage.setItem(keyFor(who), JSON.stringify(withRecent(readRecent(who), item)));
  } catch {
    // Хранилище закрыто или переполнено — поиск работает и без «Недавнего».
  }
}
