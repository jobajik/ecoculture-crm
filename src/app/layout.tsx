import type { Metadata } from "next";
// Шрифты подключены локально (пакеты @fontsource), а не с Google Fonts: так интерфейс не зависит от внешней сети
// ни при сборке, ни у пользователя. Inter — весь интерфейс (11.11.2026); Arimo и Manrope остались для печатных
// документов (лист сборки, заявка, ведомость), свёрстанных под них в точных размерах.
import "@fontsource-variable/inter/index.css";
import "@fontsource/arimo/400.css";
import "@fontsource/arimo/500.css";
import "@fontsource/arimo/600.css";
import "@fontsource/arimo/700.css";
// Manrope — «лицо» печатных документов (номер заявки, клиент, суммы).
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import "./globals.css";
import Providers from "./providers";
import Nav from "@/components/Nav";
import MobileNav from "@/components/MobileNav";
import NavProgress from "@/components/NavProgress";
import CommandPalette from "@/components/CommandPalette";
import ConfirmHost from "@/components/ConfirmHost";
import ToastHost from "@/components/ToastHost";
import { Suspense } from "react";

export const metadata: Metadata = {
  title: "Ecoculture-CRM",
  description: "Приём заявок, отгрузка и остатки цветка: розы, хризантемы, эустома",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body className="min-h-screen font-sans antialiased">
        <Providers>
          {/* Suspense — потому что полоска читает адрес (useSearchParams), а
              такие компоненты без него ломают сборку статичных страниц. */}
          <Suspense fallback={null}>
            <NavProgress />
          </Suspense>
          {/* Новый вид (19.10.2026, образец владельца): меню колонкой слева на компьютере (Nav), на телефоне —
              полоска с ☰ и выезжающее меню (MobileNav). Серый холст, белые карточки. Каркас один и тот же со
              входом и без — иначе страница перерисовывалась бы целиком, когда подгрузится вход. */}
          {/* Общий поиск (Ctrl K) — один на весь сайт. */}
          <CommandPalette />
          {/* Окно подтверждения вместо системного confirm — одно на весь сайт (src/lib/confirm.ts). */}
          <ConfirmHost />
          <ToastHost />
          {/* Пробная копия (`crm@test`, 22.12.2026) обязана говорить, что она пробная: иначе заявку оформят не туда. */}
          {process.env.SITE_BANNER && (
            <div role="status" className="bg-status-warning/20 border-b border-status-warning/50 px-4 py-2 text-sm text-center text-ink-primary">
              {process.env.SITE_BANNER}
            </div>
          )}
          <div className="lg:flex min-h-screen">
            <Nav />
            <div className="flex-1 min-w-0">
              <MobileNav />
              <main className="w-full px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
                {children}
              </main>
            </div>
          </div>
        </Providers>
      </body>
    </html>
  );
}
