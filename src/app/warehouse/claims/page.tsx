import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { missingFarm } from "@/lib/access";
import { withBotName } from "@/lib/botIdentity";
import { listClaims } from "@/lib/repo/claims";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { listUsers } from "@/lib/repo/users";
import { warehouseClaims } from "@/lib/warehouseClaims";
import ClaimsBoard from "@/components/ClaimsBoard";
import Hint from "@/components/Hint";
import PageHeader from "@/components/PageHeader";
import { WAREHOUSE_TABS } from "../tabs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/** «Склад → Рекламации»: жалобы на отгруженный цветок своего производства. Только просмотр (`warehouseClaims.ts`). */
export default async function WarehouseClaimsPage() {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role;
  if ((role !== ROLES.WAREHOUSE && role !== ROLES.ADMIN) || missingFarm(role, session?.user?.farm)) redirect("/");
  const [claims, orders, users] = await Promise.all([listClaims(), listOrdersWithItems(), listUsers()]);
  const names = withBotName(new Map(users.map((u) => [u.email, u.name || u.email])));
  const views = warehouseClaims({ claims, orders, user: session!.user!, nameOf: (e) => names.get(e) ?? e });
  return (
    <div className="space-y-5">
      <PageHeader
        area="stock"
        icon="alert"
        tabs={WAREHOUSE_TABS}
        title={
          <>
            Рекламации
            <span className="font-sans">
              <Hint>
                На что жалуются клиенты по вашему цветку и чем это закончилось. Рекламацию заводит менеджер, решает
                бухгалтер. Здесь только просмотр.
              </Hint>
            </span>
          </>
        }
      />
      <ClaimsBoard claims={views} canDecide={false} stock />
    </div>
  );
}
