/** @type {import('next').NextConfig} */

// Боевой адрес сайта. Он же прописан в NEXTAUTH_URL на Vercel и в настройках
// Google OAuth. Если домен когда-нибудь сменится — менять надо во всех трёх местах.
//
// Почему с «www», а не просто crm-ecoculture.kz: на стороне Vercel домен без www
// уже отдаёт постоянную (308) переадресацию на www, и отменить её из кода нельзя.
// Постоянную переадресацию браузеры кешируют надолго, поэтому спорить с ней
// бессмысленно — правильнее принять www за основной адрес и вести всё туда.
// Человеку разницы нет: он набирает crm-ecoculture.kz и попадает куда надо.
const SITE = "https://www.crm-ecoculture.kz";

// Старый служебный адрес Vercel уводим на домен, чтобы в адресной строке у
// сотрудников был crm-ecoculture.kz, а не ecoculture-crm.vercel.app.
// Домен без www сюда добавлять НЕЛЬЗЯ: Vercel и так шлёт его на www, и пара
// правил навстречу друг другу даёт бесконечное кольцо переадресаций.
const OLD_HOSTS = ["ecoculture-crm.vercel.app"];

// Переезд на свой сервер (22–23.12.2026). Действует ТОЛЬКО на площадке Vercel, свой сервер эту строку не замечает:
//   "work"  — Vercel работает как раньше;
//   "stop"  — на всё ответ 503 «переезжаем»: люди видят объяснение, а WhatsApp и Kaspi повторят уведомления позже;
//   "moved" — Vercel ничего не считает сам, а передаёт каждый запрос новому серверу. Поэтому тот, у кого в телефоне ещё
//             старый адрес, и уведомления, посланные на старый, попадают в новую базу — а не в брошенную таблицу.
// Меняется отдельным коммитом в вечер переезда; там же из `vercel.json` убираются расписания.
const VERCEL_STAGE = "moved";
const NEW_SERVER = "https://new.crm-ecoculture.kz";

const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    const stage = process.env.VERCEL ? process.env.TEST_VERCEL_STAGE || VERCEL_STAGE : "work";
    if (stage === "work") return [];
    const destination = stage === "stop" ? "/api/stopped" : `${process.env.TEST_NEW_SERVER || NEW_SERVER}/:path*`;
    return { beforeFiles: [{ source: "/:path*", destination }] };
  },
  async redirects() {
    // Переадресация временная (307), а не постоянная: постоянную браузеры
    // запоминают намертво, и если адрес придётся менять — люди будут месяцами
    // попадать на старый из кеша.
    //
    // Адреса /api/… НЕ переадресуются (01.10.2026). Расписание Vercel (утренняя
    // сводка, разбор переписок, резервная копия) стучится на служебный адрес
    // *.vercel.app, а переадресацию оно не выполняет: получив 307, считает работу
    // сделанной. Поэтому ни одно расписание не срабатывало ни разу.
    return OLD_HOSTS.map((host) => ({
      source: "/:path((?!api(?:/|$)).*)",
      has: [{ type: "host", value: host }],
      destination: `${SITE}/:path`,
      permanent: false,
    }));
  },
  async headers() {
    // Защитные заголовки. Главный здесь — Strict-Transport-Security: он говорит
    // браузеру «этот сайт открывать только по https, и поддомены тоже».
    // После первого захода браузер сам подставляет https, даже если человек
    // набрал адрес без него, — и подменить страницу по дороге уже нельзя.
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          // Запрещаем открывать CRM внутри чужого сайта в рамке — так подделывают
          // страницы входа.
          { key: "X-Frame-Options", value: "DENY" },
          // Браузер не должен «угадывать» тип файла вопреки заголовку.
          { key: "X-Content-Type-Options", value: "nosniff" },
          // При переходе на сторонний сайт не отдаём адрес страницы, с которой
          // ушли: в нём бывают номера заявок.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
  experimental: {
    serverActions: {
      // Пока часть запросов приходит через Vercel (см. VERCEL_STAGE), адрес страницы и адрес сервера не совпадают.
      allowedOrigins: ["www.crm-ecoculture.kz", "crm-ecoculture.kz", "new.crm-ecoculture.kz"],
      // Файлы приёмки из теплицы — небольшие, но запас не мешает.
      bodySizeLimit: "8mb",
    },
    // Каталог JPEG (`/api/catalog/<цветок>`) рисуется шрифтами @fontsource: файлы
    // читаются с диска, и без этой строки Vercel их в функцию не положил бы.
    outputFileTracingIncludes: {
      "/api/catalog/[flower]": ["./node_modules/@fontsource/manrope/files/*.woff", "./node_modules/@fontsource/arimo/files/arimo-latin-ext-*.woff"],
      // Накладная клиенту (`/api/waybill/…`): те же шрифты плюс расширенная кириллица Arimo (казахские заглавные) и логотип.
      "/api/waybill/[id]/[name]": [
        "./node_modules/@fontsource/manrope/files/*.woff",
        "./node_modules/@fontsource/arimo/files/arimo-latin-ext-*.woff",
        "./node_modules/@fontsource/arimo/files/arimo-cyrillic-ext-*.woff",
        "./public/logo.png",
      ],
    },
  },
};

module.exports = nextConfig;
