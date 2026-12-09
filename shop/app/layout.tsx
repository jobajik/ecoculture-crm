import type { Metadata, Viewport } from "next";
import "@fontsource-variable/geologica/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ecoculture · срезка оптом с теплицы",
  description: "Розы, хризантемы и эустома оптом от производителя. Наличие на складе обновляется из учёта теплицы, оплата по счёту Kaspi, самовывоз и доставка по городу.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#173F2E" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
