import { tabOfViews, type SectionTab } from "./sectionViews";
import type { RegionAccess } from "./regionTruck";

/**
 * Вкладки раздела города (`/region/<код>`, 17.11.2026). Чистый модуль без «use client» (грабли 1.8): его читают меню
 * (у директора вкладки — подпунктами его раздела) и сами страницы.
 */
export function regionTabsFor(store: string, access: Pick<RegionAccess, "keeper" | "money">): SectionTab[] {
  const base = `/region/${store}`;
  return [
    { href: base, label: "Остатки" },
    // Предзаказ — вид «Фуры», а не ещё одна вкладка (правило «парные страницы — виды», 12.11.2026).
    ...tabOfViews("Фура", [
      { href: `${base}/truck`, label: "Заказы и приёмка", match: [`${base}/truck`, `${base}/truck/new`] },
      { href: `${base}/plan`, label: "Предзаказ", match: [`${base}/plan`, `${base}/plan/new`] },
    ]),
    { href: `${base}/ship`, label: "Отгрузка клиентам" },
    ...(access.keeper ? [{ href: `${base}/writeoff`, label: "Списание" }] : []),
    // Деньги города — тоже два вида одной вкладки: кто должен и что город заработал (`cityResult.ts`).
    ...(access.money
      ? tabOfViews("Оплаты и долги", [
          { href: `${base}/money`, label: "Оплаты и долги" },
          { href: `${base}/result`, label: "Итог месяца" },
        ])
      : []),
  ];
}
