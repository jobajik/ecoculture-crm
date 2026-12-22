import { formatGrade } from "./constants";
import { visibleOrdersFor } from "./orderVisibility";
import type { Claim, OrderWithItems } from "./types";
import type { ClaimView } from "@/components/ClaimsBoard";

/**
 * Рекламации для зав. складом (22.12.2026, владелец: «дать»): отвечает за качество и сохранность цветка, а чем кончилась
 * её отгрузка, не видела. Только просмотр и только свой цветок (`visibleOrdersFor` — то же правило, что в «Заявках»):
 * рекламация по заявке без него не показывается, в смешанной видны лишь её позиции. Деньги не отдаются вовсе — суммы
 * здесь нули, а не спрятанные числа; решает по-прежнему бухгалтер.
 */
export function warehouseClaims(input: {
  claims: Claim[];
  orders: OrderWithItems[];
  user: { role?: string | null; email?: string | null; farm?: string | null; store?: string | null };
  nameOf: (email: string) => string;
}): ClaimView[] {
  const orderById = new Map(visibleOrdersFor(input.orders, input.user).map((o) => [o.orderId, o]));
  return input.claims.flatMap((c) => {
    const order = orderById.get(c.orderId);
    if (!order) return [];
    return [
      {
        claimId: c.claimId,
        createdAt: c.createdAt,
        orderId: c.orderId,
        managerName: input.nameOf(c.managerEmail),
        reason: c.reason,
        comment: c.comment,
        status: c.status,
        decidedAt: c.decidedAt,
        accountantEmail: "",
        decision: c.decision,
        clientName: order.clientName || "(без названия)",
        orderTotal: 0,
        paidAmount: 0,
        items: order.items.map((i) => ({ itemId: i.itemId, label: `${i.variety} · ${formatGrade(i.grade)}`, quantity: i.quantity, shippedQuantity: i.shippedQuantity, unitPrice: 0 })),
      },
    ];
  });
}
