import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import PageHeader from "@/components/PageHeader";
import PlanAnswerBoard, { type AnswerPosition } from "@/components/PlanAnswerBoard";
import { WAREHOUSE_TABS } from "../tabs";
import { FLOWER_TYPE_LABELS, compareGrades, farmLabel, formatGrade, getFarmFor } from "@/lib/constants";
import { REGION_STORES, inStore } from "@/lib/officeStore";
import { canLoadTrucks } from "@/lib/regionTruck";
import { listBatches } from "@/lib/repo/batches";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { listTruckPlans } from "@/lib/repo/truckPlan";
import { reservedStems } from "@/lib/sellableStock";
import { localDayKey } from "@/lib/timezone";
import { mainStockMap, stockKey } from "@/lib/truckLoad";
import { answerDay, askedOf, planPack, weeklyCitySales } from "@/lib/truckPlan";

export const dynamic = "force-dynamic";

/**
 * «Предзаказы городов» — зав. складом отвечает, что будет к фуре (22.12.2026, `truckPlan.ts`). По ПОЗИЦИЯМ, а не по
 * городам: склад думает «сколько у меня Red Naomi 60», и нехватку между городами видно только так.
 */
export default async function WarehousePlansPage() {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role ?? "";
  const farm = role === "warehouse" ? session?.user?.farm ?? null : null;
  const header = <PageHeader area="stock" title="Предзаказы городов" subtitle={farm ? `Производство: ${farmLabel(farm)}` : "Что города просят к фуре и что будет"} icon="truck" tabs={WAREHOUSE_TABS} />;
  if (!canLoadTrucks(role) || (role === "warehouse" && !farm)) {
    return (
      <div>
        {header}
        <p className="card text-sm text-ink-secondary">На предзаказы отвечает зав. складом. {role === "warehouse" ? "У вас не указано производство. Попросите администратора заполнить его в «Настройках»." : ""}</p>
      </div>
    );
  }
  const [plans, batches, orders] = await Promise.all([listTruckPlans(), listBatches(), listOrdersWithItems()]);
  const today = localDayKey();
  const rows = plans.filter((p) => p.kind === "pre" && p.status === "open" && p.truckDay >= today && (!farm || getFarmFor(p.flowerType) === farm));
  const stock = mainStockMap(inStore(batches, ""), farm);
  // Уже обещанное по живым заявкам: на полке лежит, а отдать городу нельзя.
  const reserved = reservedStems(orders, new Date());
  const sales = Object.fromEntries(REGION_STORES.map((c) => [c.code, weeklyCitySales(orders, c.code, today)]));
  const map = new Map<string, AnswerPosition & { flowerType: string; variety: string; grade: string }>();
  for (const p of rows) {
    const key = stockKey(p.flowerType, p.variety, p.grade);
    let pos = map.get(key);
    if (!pos) {
      const have = stock[key] ?? 0;
      pos = {
        key,
        flowerType: p.flowerType,
        variety: p.variety,
        grade: p.grade,
        name: `${FLOWER_TYPE_LABELS[p.flowerType] ?? p.flowerType} ${p.variety} · ${formatGrade(p.grade)}`,
        stock: have,
        free: Math.max(0, have - (reserved.get(`|${key}`) ?? 0)),
        pack: planPack(p.flowerType, p.variety, p.grade),
        cities: [],
      };
      map.set(key, pos);
    }
    const info = REGION_STORES.find((c) => c.code === p.store);
    pos.cities.push({
      planId: p.planId,
      city: info?.label ?? p.store,
      day: `${p.truckDay.slice(8, 10)}.${p.truckDay.slice(5, 7)}`,
      asked: askedOf(p),
      weekly: sales[p.store]?.[key] ?? 0,
      answer: p.answer,
      note: p.answerNote,
    });
  }
  const ORDER = ["rose", "chrysanthemum", "chrysanthemum_rf", "eustoma"];
  const positions = Array.from(map.values()).sort((a, b) => ORDER.indexOf(a.flowerType) - ORDER.indexOf(b.flowerType) || a.variety.localeCompare(b.variety, "ru") || compareGrades(a.flowerType, a.grade, b.grade));
  for (const p of positions) p.cities.sort((a, b) => (a.day === b.day ? a.city.localeCompare(b.city, "ru") : a.day < b.day ? -1 : 1));
  const comments = Array.from(new Set(rows.filter((r) => r.note).map((r) => `${REGION_STORES.find((c) => c.code === r.store)?.label ?? r.store}: ${r.note}`)));
  const first = rows.map((r) => r.truckDay).sort()[0] ?? "";
  const due = first ? answerDay(first) : "";
  return (
    <div>
      {header}
      {positions.length === 0 ? (
        <p className="card text-sm text-ink-secondary">Сейчас города ничего не просят. Когда город отправит предзаказ, он появится здесь, и придёт сообщение в WhatsApp.</p>
      ) : (
        <PlanAnswerBoard positions={positions} due={due ? `${due.slice(8, 10)}.${due.slice(5, 7)}` : ""} late={!!due && today > due} comments={comments} />
      )}
    </div>
  );
}
