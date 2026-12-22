import type { Metadata, Viewport } from "next";
import "@fontsource-variable/unbounded/index.css";
import "@fontsource-variable/golos-text/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ecoculture: цветы оптом с теплицы",
  description: "Розы, хризантемы и эустома оптом от производителя. Наличие на складе обновляется из учёта теплицы, оплата по счёту Kaspi, самовывоз и доставка по городу.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ee8d6d" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
