/**
 * Сайт-магазин живёт на другом адресе, поэтому браузеру нужно разрешение читать ответы CRM. Витрина открыта всем
 * (в ней нет ничего, чего не видно на самом сайте). Защитой CORS не является: заказ проверяется на сервере целиком.
 */
export function shopCors(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    ...extra,
  };
}
