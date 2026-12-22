import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      role?: string;
      /** Производство зав. складом: rose_farm | esentai. У остальных null. */
      farm?: string | null;
      /** Роль в модуле «Зарплата»: accountant | hr | agronomist | head; пусто — модуль закрыт (админу открыт). */
      payrollRole?: string;
      /** Коды подразделений начальника. */
      payrollDepartments?: string[];
      /** Региональный склад, который ведёт менеджер («astana», «karaganda»…); у остальных пусто. */
      store?: string;
      /** Директор региона — подаёт заказ на фуру, видит деньги города (`regionTruck.ts`). */
      director?: boolean;
      /** Менеджеру открыт «Обзвон базы» (`baseCaller.ts`, флаг `callBase` в профиле). */
      caller?: boolean;
      /** Менеджеру квалификация базы не выдаётся (`qualify.ts`, флаг `qualify: false` в профиле). */
      qualifyOff?: boolean;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role?: string;
    farm?: string | null;
    payrollRole?: string;
    payrollDepartments?: string[];
    store?: string;
    director?: boolean;
    caller?: boolean;
    qualifyOff?: boolean;
  }
}
