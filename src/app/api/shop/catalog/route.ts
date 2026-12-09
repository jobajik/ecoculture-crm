import { getShopCatalog } from "@/lib/shopRunner";
import { shopCors } from "../cors";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new Response(null, { status: 204, headers: shopCors() });
}

/**
 * Витрина сайта-магазина: что лежит на складе города и почём (`shopRunner.ts`). Открыта без входа. Ответ держит
 * сеть Vercel две минуты (`s-maxage`), поэтому посетители сайта таблицу не читают — лимит Google общий.
 */
export async function GET(req: Request) {
  const city = new URL(req.url).searchParams.get("city") || "almaty";
  try {
    const catalog = await getShopCatalog(city);
    if (!catalog) return Response.json({ error: "Такого города нет" }, { status: 404, headers: shopCors() });
    return Response.json(catalog, { headers: shopCors({ "Cache-Control": "public, s-maxage=120, stale-while-revalidate=600" }) });
  } catch (err) {
    console.error("shop catalog:", err instanceof Error ? err.message : err);
    return Response.json({ error: "Наличие сейчас не загрузилось — обновите страницу через минуту" }, { status: 503, headers: shopCors({ "Cache-Control": "no-store" }) });
  }
}
