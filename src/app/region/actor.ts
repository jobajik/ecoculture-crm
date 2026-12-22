import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isRegionStore, normalizeStore, regionStoreInfo, type StoreCode } from "@/lib/officeStore";
import { regionAccess, regionSeat } from "@/lib/regionTruck";
import { cityPlanAccess } from "@/lib/truckPlan";
import { managerProfiles } from "@/lib/repo/regionStore";

/**
 * Кто действует в разделе города и что ему можно — для серверных действий (`actions.ts`, `plan-actions.ts`). Отдельно от
 * них: всё, что вывезено из файла «use server», становится адресом, который можно вызвать снаружи.
 */
export async function actorFor(storeRaw: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) throw new Error("Не авторизован");
  const store = normalizeStore(storeRaw);
  const info = regionStoreInfo(store);
  if (!isRegionStore(store) || !info) throw new Error("Город не из списка регионов");
  const base = regionAccess({ role: session.user.role, store: session.user.store, director: session.user.director }, store);
  if (!base.view) throw new Error("Это не ваш регион");
  // Кто ещё сидит в городе: при главном менеджере остальные подают спрос, а не заказ. Сбой настройки прав не добавляет.
  const seat = regionSeat(await managerProfiles(), store as StoreCode);
  const access = cityPlanAccess(base, { role: session.user.role, director: session.user.director }, seat.directors.length);
  return { email: session.user.email.toLowerCase(), role: session.user.role ?? "", store: store as StoreCode, info, access };
}
