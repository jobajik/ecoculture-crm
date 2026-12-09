# Сайт-магазин Ecoculture

Отдельное приложение (свой проект Vercel, корневая папка `shop`). Наличие и цены берёт у CRM:
`GET <CRM>/api/shop/catalog?city=<код>`, заказ отправляет на `POST <CRM>/api/shop/order`.
Правила и запись заказа живут в CRM: `src/lib/shop.ts`, `src/lib/shopRunner.ts`.

Переменные (необязательные):
- `NEXT_PUBLIC_CRM_URL` — адрес CRM, по умолчанию `https://www.crm-ecoculture.kz`;
- `NEXT_PUBLIC_WHATSAPP` — номер WhatsApp для кнопки «Написать нам» (только цифры, например 77010000000).

Запуск у себя: `npm install`, `npm run dev` (порт 3200).
