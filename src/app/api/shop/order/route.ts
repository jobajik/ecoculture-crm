import { parseShopOrder, rateOk } from "@/lib/shop";
import { placeShopOrder } from "@/lib/shopRunner";
import { shopCors } from "../cors";

export const dynamic = "force-dynamic";
// Заявка, счёт Kaspi и сообщение команде — несколько обращений к таблице и к ApiPay.
export const maxDuration = 60;

type Hits = Map<string, number[]>;
const g = globalThis as unknown as { __shopOrderHits?: Hits; __shopPreviewHits?: Hits };
const orderHits: Hits = (g.__shopOrderHits ??= new Map());
const previewHits: Hits = (g.__shopPreviewHits ??= new Map());

export function OPTIONS() {
  return new Response(null, { status: 204, headers: shopCors() });
}

/**
 * Заказ с сайта-магазина. `preview: true` — только расчёт сервера (цены, наличие, пачки, день), ничего не пишется.
 * Без `preview` — заявка в CRM и счёт Kaspi; работает, только когда владелец открыл приём (`SHOP_ORDERS=on`).
 */
export async function POST(req: Request) {
  const headers = shopCors({ "Cache-Control": "no-store" });
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, message: "Заказ не прочитался — обновите страницу и попробуйте ещё раз." }, { status: 400, headers });
  }
  // Поле-ловушка: человек его не видит и не заполняет, скрипт — заполняет.
  if (typeof body.website === "string" && body.website.trim()) return Response.json({ ok: true, message: "", code: "" }, { headers });
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const preview = body.preview === true;
  const allowed = preview ? rateOk(previewHits, ip, Date.now(), 40, 600_000) : rateOk(orderHits, ip, Date.now());
  if (!allowed) return Response.json({ ok: false, message: "Слишком много заказов подряд. Подождите немного или напишите нам в WhatsApp." }, { status: 429, headers });
  const result = await placeShopOrder(parseShopOrder(body), { preview });
  return Response.json(result, { headers });
}
