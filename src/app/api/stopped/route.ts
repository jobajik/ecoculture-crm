export const dynamic = "force-dynamic";

/**
 * «Переезжаем на новый сервер» (переезд, `VERCEL_STAGE = "stop"` в `next.config.js`): на это время сюда ведёт ЛЮБОЙ адрес.
 * Ответ 503, а не страница с кодом 200: Green API и ApiPay, получив 200, сочли бы сообщение или оплату принятой.
 */
const HTML = `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="60"><title>Ecoculture-CRM</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f7f8;font:16px/1.5 system-ui,sans-serif;color:#1c1f23"><div style="max-width:26rem;padding:2rem;text-align:center"><h1 style="font-size:1.35rem;margin:0 0 .5rem">CRM переезжает на новый сервер</h1><p style="margin:0;color:#4a4f57">Это займёт около 20 минут. Страница откроется сама, ничего нажимать не нужно. Данные на месте. Новые заявки внесите после открытия.</p></div></body></html>`;

const answer = () => new Response(HTML, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Retry-After": "120", "Cache-Control": "no-store" } });
export const GET = answer;
export const POST = answer;
export const PUT = answer;
export const HEAD = answer;
