import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { farmLabel, isFarmBoundRole, ROLES } from "@/lib/constants";
import PageHeader from "@/components/PageHeader";
import KaspiAlert from "@/components/KaspiAlert";
import MyDayCityStore from "@/components/myday/MyDayCityStore";
import { Suspense } from "react";
import { MISSING_FARM_MESSAGE, missingFarm } from "@/lib/access";
import { newOrderLinksFor } from "@/lib/newOrder";
import { dayGreeting } from "@/lib/myDay/greeting";
import MyDayManager from "@/components/myday/MyDayManager";
import MyDayAccountant from "@/components/myday/MyDayAccountant";
import MyDayWarehouse from "@/components/myday/MyDayWarehouse";
import MyDayOwner from "@/components/myday/MyDayOwner";
import MyDayRetail from "@/components/myday/MyDayRetail";
import MyDayAgronomist from "@/components/myday/MyDayAgronomist";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Главная — «что у вас сегодня», а не одна и та же сводка склада для всех.
 *
 * Аудит сентября: у всех ролей главная была тремя экранами остатков. Владелец
 * видел четыре цифры, которые никуда не вели, а предупреждения лежали в
 * «Аналитика → Отчёт»; бухгалтеру склад не нужен вовсе; у зав. складом очередь
 * начиналась с 3,5-го экрана. Теперь наверху — своя работа роли (`homeFocus`),
 * у владельца и РОПа — ранжированный список «Требует внимания», где каждая
 * строка ведёт в уже отфильтрованный список. Плитки «Разделы» убраны: они
 * повторяли меню.
 */
export default async function HomePage({ searchParams }: { searchParams?: { error?: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  // Без роли — никуда (грабли 1.10): раньше здесь подставлялась роль менеджера.
  const role = session.user?.role;
  if (!role) {
    return <div className="card max-w-xl">Для вашей почты не назначена роль. Обратитесь к администратору.</div>;
  }
  // «Лиды с рекламы»: склад, заявки и деньги ей не нужны — главная у неё это лиды.
  if (role === ROLES.LEADGEN) redirect("/clients/leads");
  // Маркетолог: смотрит переписки, продажи и оплаты — главная со складом и заявками на день ему не нужна.
  if (role === ROLES.MARKETER) redirect("/clients/chats");
  // «Квалификация клиентов» (14.12.2026): её работа — один экран со списком звонков.
  if (role === ROLES.QUALIFIER) redirect("/clients/qualify");
  // «Только зарплата»: главной нет — сразу в раздел (без роли в модуле он сам объяснит, что доступа ещё нет).
  if (role === ROLES.PAYROLL) redirect("/payroll");
  if (missingFarm(role, session.user?.farm)) {
    return <div className="card max-w-xl">{MISSING_FARM_MESSAGE}</div>;
  }

  // «Мой день» (19.10.2026, макет принят владельцем): у каждой роли свой экран — то, что надо сделать сейчас.
  // Свой экран у каждой роли с главной: менеджер, бухгалтер, склад (и склад офиса), владелец и РОП, а с 02.12.2026
  // ещё розница и агроном. Общей сводки склада «для остальных» больше нет.
  const user = {
    email: (session.user?.email ?? "").toLowerCase(),
    name: session.user?.name ?? "",
    role,
    farm: isFarmBoundRole(role) ? session.user?.farm ?? null : null,
    store: role === ROLES.MANAGER ? session.user?.store ?? null : null,
  };
  const DayScreen =
    role === ROLES.MANAGER
      ? MyDayManager
      : role === ROLES.ACCOUNTANT
        ? MyDayAccountant
        : role === ROLES.WAREHOUSE || role === ROLES.OFFICE || role === ROLES.OFFICE_RETAIL
          ? MyDayWarehouse
          : role === ROLES.ADMIN || role === ROLES.SALES_HEAD
            ? MyDayOwner
            : role === ROLES.RETAIL_ALMATY || role === ROLES.RETAIL_REGIONS
              ? MyDayRetail
              : role === ROLES.AGRONOMIST
                ? MyDayAgronomist
                : null;
  if (DayScreen) {
    const dayActions = newOrderLinksFor(role).map((l) => (
      <Link key={l.href} href={l.href} className="btn-primary">
        {l.label}
      </Link>
    ));
    return (
      <div>
        <PageHeader
          area="home"
          title={dayGreeting(user.name, new Date())}
          subtitle={user.farm ? `Производство ${farmLabel(user.farm)}` : undefined}
          actions={dayActions.length ? dayActions : undefined}
        />
        {searchParams?.error === "nofarm" && <div className="card text-sm mb-5">{MISSING_FARM_MESSAGE}</div>}
        {(role === ROLES.ADMIN || role === ROLES.ACCOUNTANT) && (
          <Suspense fallback={null}>
            <KaspiAlert />
          </Suspense>
        )}
        {/* Менеджер города ведёт и склад города: приёмка фуры, отгрузка, пересчёт — первым блоком его дня. */}
        {role === ROLES.MANAGER && session.user?.store && (
          <Suspense fallback={null}>
            <MyDayCityStore user={{ role, email: user.email, store: session.user.store, director: session.user.director }} />
          </Suspense>
        )}
        <DayScreen user={user} />
      </div>
    );
  }

  return <div className="card max-w-xl">Для вашей роли главная страница не настроена. Обратитесь к администратору.</div>;
}
