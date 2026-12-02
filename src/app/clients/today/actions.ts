"use server";

import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@/lib/auth";
import { guard } from "@/lib/actionResult";
import { ROLES } from "@/lib/constants";
import { settingsMap } from "@/lib/repo/broadcasts";
import { saveSettings } from "@/lib/repo/settings";
import { localDayKey } from "@/lib/timezone";
import { addTodayDone, todayDoneSetting } from "@/lib/todayQueue";

const ALLOWED = new Set<string>([ROLES.MANAGER, ROLES.SALES_HEAD, ROLES.ADMIN, ROLES.LEADGEN]);

/**
 * «Сделано на сегодня»: человек уходит из очереди до завтра. Отметка своя у каждого сотрудника и живёт один день
 * (`todayQueue.ts`), в базе ничего не меняет: состояние человека по-прежнему считается из фактов.
 */
async function markTodayDoneActionInner(key: string): Promise<{ ok: true }> {
  const session = await getServerSession(authOptions);
  const email = (session?.user?.email ?? "").trim().toLowerCase();
  if (!email) throw new Error("Не авторизован");
  if (!ALLOWED.has(session?.user?.role ?? "")) throw new Error("Очередь дня ведут менеджеры, РОП и администратор");
  const clean = String(key || "").trim();
  if (!clean || clean.length > 80) throw new Error("Не понял, кого отметить");
  const setting = todayDoneSetting(email);
  const map = await settingsMap(true);
  await saveSettings({ [setting]: addTodayDone(map[setting], localDayKey(), clean) });
  revalidatePath("/clients/today");
  return { ok: true };
}

export async function markTodayDoneAction(...args: Parameters<typeof markTodayDoneActionInner>) {
  return guard(() => markTodayDoneActionInner(...args));
}
