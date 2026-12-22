import { ORDER_KINDS } from "../constants";
import { PRICE_KINDS, priceFor } from "../priceList";
import { splitTruckLines, type TruckLineInput } from "../regionTruck";
import { SHEET_TABS, type WriteOp } from "../sheets";
import { buildNewOrder, type NewOrderInput } from "./orders";
import { getCurrentPrices } from "./prices";

type Built = ReturnType<typeof buildNewOrder>;
type ItemFlower = NewOrderInput["items"][number]["flowerType"];

/**
 * Заказ на фуру → до двух привычных складу заявок: «объём на город» (опт, без цен) и заявка в карточку розницы города (по
 * внутреннему прайсу). Общее для срочного заказа (`createTruckOrderAction`) и подтверждённого предзаказа (`truckPlan.ts`):
 * два разных места, которые собирают одну заявку, разошлись бы при первой правке.
 */
export async function buildTruckOrder(input: {
  label: string;
  email: string;
  deliveryDate: string;
  lines: TruckLineInput[];
  note?: string;
  card: { clientId: string; name: string; phone?: string; retail?: string } | null;
}): Promise<{ built: Built[]; split: ReturnType<typeof splitTruckLines> }> {
  const split = splitTruckLines(input.lines);
  const note = String(input.note ?? "").trim().slice(0, 300);
  const notes = `Заказ на фуру от региона ${input.label}.${note ? ` ${note}` : ""}`;
  const built: Built[] = [];
  if (split.wholesale.length > 0) {
    built.push(
      buildNewOrder({
        kind: ORDER_KINDS.REGION,
        direction: input.label,
        clientId: "",
        clientName: input.label,
        clientPhone: "",
        deliveryDate: input.deliveryDate,
        notes,
        confirmed: true,
        items: split.wholesale.map((i) => ({ ...i, flowerType: i.flowerType as ItemFlower, unitPrice: 0 })),
        managerEmail: input.email,
      })
    );
  }
  if (split.retail.length > 0) {
    if (!input.card) throw new Error("В этом городе нет карточки наших магазинов: заказ в магазины оформить не на кого");
    // Цена — внутренний прайс розницы, как в форме «Заявка в магазин». Нет цены — ноль: заказ не блокируем, сумму увидят
    // в «Рознице» и поправят прайс.
    const prices = await getCurrentPrices(undefined, PRICE_KINDS.RETAIL);
    built.push(
      buildNewOrder({
        clientId: input.card.clientId,
        clientName: input.card.name,
        clientPhone: input.card.phone || "",
        retail: input.card.retail,
        deliveryDate: input.deliveryDate,
        notes,
        confirmed: true,
        items: split.retail.map((i) => ({ ...i, flowerType: i.flowerType as ItemFlower, unitPrice: priceFor(prices, i.flowerType, i.variety, i.grade) })),
        managerEmail: input.email,
      })
    );
  }
  return { built, split };
}

export const truckOrderOps = (built: Built[]): WriteOp[] => [
  { kind: "append", tab: SHEET_TABS.ORDERS, records: built.map((b) => b.orderRecord) },
  { kind: "append", tab: SHEET_TABS.ORDER_ITEMS, records: built.flatMap((b) => b.itemRecords) },
];
