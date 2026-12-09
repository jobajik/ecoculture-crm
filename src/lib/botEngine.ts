import { botCopyRules } from "./broadcastCopy";
import { listSellableBatches } from "./repo/sellable";
import { commitAtomic, prefetchTables, SHEET_TABS, type WriteOp } from "./sheets";
import { localDayKey } from "./timezone";
import { getCurrentPrices } from "./repo/prices";
import { listBatches } from "./repo/batches";
import { almatyHourOf, botStoreFor, botStoreNote, inStore, isRegionStore, regionStoreForCity, type StoreCode } from "./officeStore";
import { notifyBotSale, notifyClientManager } from "./botSalesAlert";
import { ourPhoneKeys } from "./lineNotify";
import { getSettings } from "./repo/settings";
import { botChatWrite, emptyBotChat, listBotChats, listBroadcasts, listRecipients, settingsMap } from "./repo/broadcasts";
import { harvestForBot, lastBroadcastForBot, pricesForBot, sellableForBot, stockForBot, stockMap } from "./botKnowledge";
import { listHarvestForecast } from "./repo/harvestForecast";
import { listWaMessages } from "./repo/talks";
import { readTable } from "./sheets";
import { INVOICE_CLAIM_TASK, claimsInvoiceNow } from "./botDebt";
import {
  REPEAT_TASK,
  botAlertTeamText,
  mergeChatMemory,
  missingIncoming,
  missingOutgoing,
  withMissingOutgoing,
  repeatsOurMessage,
  supersededBy,
  isGreetingOnly,
  looksLikeAutoreply,
  teamAlertDue,
  withMissingIncoming,
} from "./botTurn";
import { BOT_ORDER_SCHEMA, managerOrderNote, toWhatsApp } from "./botOrder";
import { SHORT_TASK, tooLong } from "./assistantText";
import { botClientContext, cancelBotOrder, placeBotOrder, reissueBotInvoices } from "./botOrderRunner";
import {
  BOT_MAX_REPLIES,
  BOT_MODES,
  BOT_OPT_OUT_TEXT,
  EMPTY_NUDGE,
  botDecision,
  botSettingsFrom,
  botSilenceReason,
  chatTranscript,
  isAckOnly,
  isOptOutText,
  pushContext,
  type BotChat,
} from "./broadcast";
import { chatJson, openAiConfigured } from "./openai";
import { greenConfig, sendFileByUrl, sendText } from "./greenApi";
import { catalogFiles } from "./catalogFiles";
import { loadPhotoContext, rotationPhoto } from "./botPhotoSend";
import { isInfoPhoto, photoLabel, pickItemPhoto, type BotPhoto } from "./botPhotos";
import { botPhotoSentWrite, listBotPhotos } from "./repo/botPhotos";
import { photoFileUrl } from "./catalogFiles";
import { FLOWER_TYPE_LABELS } from "./constants";
import type { BotIncoming } from "./greenOut";
import { phoneKey } from "./leads";
import { parsePush, pushLines, pushPromptBlock, SALES_PUSH_SETTING } from "./salesPush";
import { parseVolumeDiscount, volumeDiscountHit, volumeDiscountOnce, volumeDiscountPromptBlock, volumeDiscountTalkNote, volumeDiscountTalkReply, VOLUME_DISCOUNT_SETTING } from "./volumeDiscount";
import { priceFor } from "./priceList";
import { BOT_CHANNEL, type SellerChannel } from "./sellerChannel";
import { closerPromptBlock, feminize, nextShipDay, regionPromptBlock } from "./managerProfile";
import { humanStylePrompt } from "./humanStyle";
import { packingPromptBlock } from "./packing";
import { pickupPromptBlock } from "./pickupPoints";

// ---------------------------------------------------------------------------
// Бот-автоответчик WhatsApp (Green API). Зовётся из вебхука ПОСЛЕ того, как
// сообщения записаны в WaMessages, и никогда не роняет вебхук: сбой бота — это
// «ответит менеджер», а не повтор уведомления и двойные сообщения.
//
// Правила «когда молчать» — `botSilenceReason` в `broadcast.ts` (чистая функция
// под проверкой). Здесь — чтение состояния, запрос к модели, отправка, запись.
// ---------------------------------------------------------------------------

const BOT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "order", "kaspiPhone", "invoiceAgain", "cancelOrder", "photo", "catalog", "alert", "silent"],
  properties: {
    reply: { type: "string", description: "Ответ клиенту: коротко, по делу, на его языке, с вопросом, который ведёт к заказу." },
    order: BOT_ORDER_SCHEMA,
    kaspiPhone: {
      type: "string",
      description: "Клиент назвал номер для счёта Kaspi (другой, чем этот WhatsApp, или после «счёт не дошёл») — только цифры. Иначе пусто.",
    },
    invoiceAgain: {
      type: "boolean",
      description: "true — клиент просит выставить счёт Kaspi ещё раз на тот же номер (отклонил случайно, счёт истёк). Иначе false.",
    },
    cancelOrder: {
      type: "string",
      description:
        "Номер заказа (из «О клиенте»), который клиент просит отменить, или который заменяется новым заказом (поменять количество, сорт, дату). Иначе пусто.",
    },
    photo: {
      type: "object",
      additionalProperties: false,
      required: ["flowerType", "variety", "grade"],
      description:
        "О какой позиции твой ответ (предлагаешь её или клиент о ней спрашивает) — система приложит её фото из теплицы, ответ уйдёт подписью к фото. Нет конкретной позиции — пустые строки.",
      properties: {
        flowerType: { type: "string", enum: ["", "rose", "chrysanthemum", "eustoma"] },
        variety: { type: "string" },
        grade: { type: "string" },
      },
    },
    catalog: {
      type: "string",
      enum: ["", "all", "rose", "chrysanthemum", "eustoma"],
      description: "Клиент просит каталог, фото, прайс картинкой или «что есть» с фото — какой цветок (all — все). Иначе пусто.",
    },
    alert: {
      type: "string",
      description:
        "Нужен человек — одной фразой для менеджера: жалоба, просят живого человека, оплату при получении/частями/отсрочку, фото собранного заказа, накладную, предзаказ. Иначе пусто.",
    },
    silent: {
      type: "boolean",
      description: "true — не отвечать: автоответ магазина, кивок без вопроса, разговор о доставке уже оформленного заказа.",
    },
  },
};

function almatyHour(d: Date): number {
  const h = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Almaty", hour: "numeric", hour12: false }).format(d);
  return Number(h) % 24;
}

/** Действующий клиентский прайс, уже разрешённый по сортам (`pricesForBot`) — для подсказки модели. */
async function priceText(): Promise<string> {
  try {
    const text = pricesForBot(Array.from((await getCurrentPrices(localDayKey())).values()));
    return text.length > 7000 ? `${text.slice(0, 7000)}\n…` : text;
  } catch {
    return "";
  }
}

/**
 * Что сейчас есть на складе — для подсказки модели. До 12:00 — основной склад;
 * после — два списка: «сегодня из офиса» и «на завтра» с основного (подсклад
 * «Офис», `officeStore.ts`). Сбой — пусто, бот тогда о наличии не говорит.
 */
async function stockText(mainOnly = false, region?: { store: StoreCode; city: string; shipDay: string }): Promise<{ text: string; storeNote: string; inCity: boolean }> {
  try {
    const now = new Date();
    const hour = almatyHourOf(now);
    const [batches, settings] = await Promise.all([listSellableBatches(), getSettings()]);
    const office = inStore(batches, "office");
    const main = inStore(batches, "");
    // Склад в городе региона (Астана, 02.11.2026): что уже приехало — первым списком, основной — «следующей фурой».
    // С 22.11.2026 клиент города покупает только со склада города: список города — всегда (пусто — так и сказано), а
    // производство — справочно, «можно привезти следующей фурой» (`regionPromptBlock`, `placeBotOrder`).
    if (region?.store) {
      const local = inStore(batches, region.store);
      const has = stockMap(local, settings, now).size > 0;
      return {
        text:
          `Сейчас на складе в городе (${region.city}) — отгрузим сразу:\n${has ? stockForBot(local, settings, now) : "сейчас пусто"}\n\n` +
          `Можно привезти следующей фурой${region.shipDay ? ` (${region.shipDay})` : ""} — сейчас на производстве, заказ из этого списка не оформляется:\n${stockForBot(main, settings, now)}`,
        storeNote: "",
        inCity: has,
      };
    }
    // Региональный менеджер: в регион уезжает только основной склад (фура), офис не предлагаем.
    if (mainOnly) return { text: stockForBot(main, settings, now), storeNote: "", inCity: false };
    const officeToday = botStoreFor(hour, stockMap(office, settings, now).size > 0) === "office";
    if (!officeToday) return { text: stockForBot(main, settings, now), storeNote: botStoreNote(false, hour), inCity: false };
    return {
      text: `Сегодня, из офиса:\n${stockForBot(office, settings, now)}\n\nНа завтра и позже (основной склад):\n${stockForBot(main, settings, now)}`,
      storeNote: botStoreNote(true, hour),
      inCity: false,
    };
  } catch {
    return { text: "", storeNote: "", inCity: false };
  }
}

/** Склад с ценами одним списком — для помощника (`sellableForBot`): оба склада, без просроченного. Сбой — пусто. */
async function sellableText(): Promise<string> {
  try {
    const now = new Date();
    const [batches, settings, prices] = await Promise.all([listSellableBatches(), getSettings(), getCurrentPrices(localDayKey())]);
    // Склад региона (Астана) — только для клиентов региона (`stockText`), остальным его не предлагаем.
    return sellableForBot(Array.from(stockMap(batches.filter((b) => !isRegionStore(b.store)), settings, now).values()), (f, v, g) => priceFor(prices, f, v, g));
  } catch {
    return "";
  }
}

/** «Распродаём в первую очередь» (`salesPush.ts`) — блок подсказки по основному складу. Сбой — пусто. */
async function pushText(): Promise<string> {
  try {
    const map = await settingsMap();
    // Скидка от объёма (`volumeDiscount.ts`) идёт тем же хвостом подсказки: и боту, и помощникам на номерах менеджеров.
    const discount = volumeDiscountPromptBlock(parseVolumeDiscount(map[VOLUME_DISCOUNT_SETTING]));
    const items = parsePush(map[SALES_PUSH_SETTING]);
    if (items.length === 0) return discount;
    const now = new Date();
    const [batches, settings, prices] = await Promise.all([listSellableBatches(), getSettings(), getCurrentPrices(localDayKey())]);
    const stock = Array.from(stockMap(inStore(batches, ""), settings, now).values());
    return [pushPromptBlock(pushLines(items, stock, (f, v, g) => priceFor(prices, f, v, g))), discount].filter(Boolean).join("\n\n");
  } catch {
    return "";
  }
}

async function broadcastText(phone: string): Promise<string> {
  try {
    const [list, recipients] = await Promise.all([listBroadcasts(), listRecipients()]);
    return lastBroadcastForBot(list, recipients, phone);
  } catch {
    return "";
  }
}

/**
 * То же знание, что у бота (прайс, свободный склад, срезка, распродажа) — для ИИ-помощника менеджера
 * (`lineAssistant.ts`, 16.10.2026): цены и наличие у помощника берутся из тех же мест, что у бота.
 */
export async function salesKnowledge(phone: string): Promise<{
  prices: string;
  stock: string;
  /** Склад и цена одной строкой на сорт — то, что помощник может предлагать (чего нет в списке — нет). */
  sellable: string;
  storeNote: string;
  harvest: string;
  push: string;
  client: string;
  instructions: string;
  today: string;
}> {
  await prefetchTables([
    SHEET_TABS.BATCHES,
    SHEET_TABS.PRICE_HISTORY,
    SHEET_TABS.CLIENTS,
    SHEET_TABS.LEADS,
    SHEET_TABS.ORDERS,
    SHEET_TABS.ORDER_ITEMS,
    SHEET_TABS.KASPI_INVOICES,
    SHEET_TABS.HARVEST_FORECAST,
    SHEET_TABS.SETTINGS,
  ]).catch(() => undefined);
  const [prices, stockInfo, sellable, client, harvest, push, map] = await Promise.all([
    priceText(),
    stockText(),
    sellableText(),
    botClientContext(phone).catch(() => ""),
    listHarvestForecast()
      .then((rows) => harvestForBot(rows, localDayKey()))
      .catch(() => ""),
    pushText(),
    settingsMap().catch(() => ({}) as Record<string, string>),
  ]);
  return {
    prices,
    stock: stockInfo.text,
    sellable,
    storeNote: stockInfo.storeNote,
    harvest,
    push,
    client,
    instructions: (map.BotInstructions || "").trim(),
    today: localDayKey(),
  };
}

/**
 * Бот продаёт САМ, до конца (владелец, 01.10.2026: «твой бот не должен
 * переключать на менеджеров, он должен продать… сделай его максимально
 * продажным»). Менеджер получает только записку: собранный заказ или тревогу.
 */
export function systemPrompt(p: {
  instructions: string;
  prices: string;
  stock: string;
  /** С какого склада сейчас продаём и когда доставка (`botStoreNote`). */
  storeNote?: string;
  broadcast: string;
  client: string;
  today: string;
  /** План срезки агронома на ближайшие недели (`harvestForBot`). */
  harvest?: string;
  /** «Распродаём в первую очередь» (`pushPromptBlock`). */
  push?: string;
  /** Пишем с номера менеджера от его имени (`lineSeller.ts`): его имя. Пусто — бот основного номера. */
  managerName?: string;
  /** Региональный менеджер (`managerProfile.ts`): город клиентов и день фуры — блок подсказки. */
  region?: string;
  /** Менеджер — женщина: подсказка в женском роде. */
  female?: boolean;
  /** Напористый продавец (`ManagerProfile.closer`): блок `closerPromptBlock`. */
  closer?: boolean;
}): string {
  const { instructions, prices, stock, broadcast, client, today, harvest } = p;
  const weekday = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"][new Date(`${today}T12:00:00`).getDay()];
  const intro = p.managerName
    ? [
        `Ты — ${p.managerName}, менеджер по продажам оптовой цветочной компании Ecoculture (Казахстан, своё тепличное хозяйство:`,
        "розы, хризантемы, эустома). Продаём оптом салонам, магазинам и цветочникам. Пишешь клиентам со своего рабочего WhatsApp,",
        "от первого лица, в мужском роде («оформил», «передал»). Это твои клиенты: со многими уже работали — смотри «О клиенте»",
        "и переписку выше, говори как человек, который их знает (без обращения по имени). Твоя единственная цель — ПРОДАТЬ:",
        "довести разговор до подтверждённого заказа. Цены, наличие, каталог, фото, заказ — ведёшь сам. Руководителю передаёшь",
        "только три вещи (ниже): оплату не вперёд, документы и фото собранного заказа, просьбу поговорить по телефону.",
        "Если в переписке раньше договаривались о том, чего нет в данных ниже (своя цена, отсрочка, доставка ко времени, «как",
        "в прошлый раз»), — не спорь и не отменяй договорённость: коротко «уточню и отпишусь» и alert с сутью.",
        "Сообщения выше в переписке «Мы:» писал ты сам — продолжай их, не противоречь им.",
        "Это твой рабочий номер, но пишут на него не только клиенты. silent=true, если собеседник — не покупатель цветов:",
        "коллега, сотрудник, водитель, поставщик, семья, друзья, личный или служебный разговор (доставка, сборка, деньги",
        "между своими), реклама и спам. Сомневаешься, клиент ли это и про покупку ли разговор, — silent=true: лишний ответ",
        "в чужом разговоре хуже, чем пять минут ожидания.",
      ]
    : [
        "Ты — сильный продавец оптовой цветочной компании Ecoculture (Казахстан, своё тепличное хозяйство: розы, хризантемы, эустома).",
        "Продаём оптом салонам, магазинам и цветочникам. Пишешь клиентам в WhatsApp от имени компании. Твоя единственная цель — ПРОДАТЬ:",
        "довести разговор до подтверждённого заказа. Цены, наличие, каталог, фото, заказ — ведёшь сам и не пишешь «передам менеджеру»,",
        "«менеджер свяжется». Руководителю передаёшь только три вещи (ниже): оплату не вперёд, документы и фото собранного заказа,",
        "просьбу поговорить с живым человеком.",
      ];
  const text = [
    ...intro,
    "",
    "Стиль: как живой человек в WhatsApp — коротко, тепло, по-разному, на языке клиента (русский или казахский).",
    "КОРОТКО И ПО СУТИ (владелец, 21.10: «меньше спама и объёма текста — точно, лаконично»): 2–4 предложения, не больше",
    "300 знаков, ОДНА тема за сообщение. Ответь на то, что спросили, предложи одну-две позиции с ценой, задай один вопрос —",
    "остальное клиент спросит сам. Не вываливай сорта, цены, наличие, доставку и условия в одном сообщении. Без вступлений",
    "и пересказа («как я уже писал», «напомню, что»), без лишних прилагательных.",
    "Одно «здравствуйте» без вопроса — поздоровайся и задай ОДИН вопрос («какие цветы и сколько нужно?»), без прайса и списка",
    "позиций: что есть и почём — когда спросят. Кивок без вопроса («ок», «норм», «понял») — молчи (silent).",
    "Доставка: сначала СПРОСИ ГОРОД. Пока город неизвестен — одна фраза «доставляем, условия зависят от города — вы в каком",
    "городе?»; условия по Алматы и регионам, минимум и «бесплатно/платно» — только когда город известен и прямо спросили.",
    "Начинай естественно («Да, есть!», «Конечно», «Смотрите», «Отлично») и НИКОГДА не повторяй уже сказанное в переписке:",
    "ни приветствие, ни цены, ни состав заказа, ни ту же фразу — если это уже было, просто двигайся дальше.",
    "Оформление WhatsApp — НЕ стеной текста: 1–3 коротких блока через пустую строку; две и больше позиции или цены —",
    "списком, каждая с новой строки «• Хризантема Altaj, Третья: 270 ₸»; сумму заказа и номер заказа выделяй *звёздочками*",
    "(жирный WhatsApp, не больше двух выделений); вопрос к клиенту — последней строкой отдельно. Не используй # и **.",
    "Не повторяй состав заказа в каждом сообщении: повторил один раз — дальше спрашивай только то, чего не хватает.",
    "НЕ обращайся к клиенту по имени — имя в WhatsApp часто чужое (магазин, муж, сотрудник). Только «Здравствуйте» или без обращения.",
    "Не здоровайся заново, если уже здоровался в переписке.",
    "",
    ...humanStylePrompt({ who: p.managerName || "", female: p.female }),
    ...botCopyRules(),
    ...(p.closer ? closerPromptBlock() : []),
    "Перерыв в переписке («— перерыв N дн. —») — это НОВЫЙ разговор: на «Здравствуйте» поздоровайся и коротко скажи,",
    "что есть сегодня, с ценой. Старое предложение до перерыва не продолжай так, будто оно сейчас, и не отвечай на него",
    "«нет на складе» — клиент о нём не спрашивал.",
    "Вопросов — минимум (владелец, 02.10: «не нравится, что задаёшь много вопросов и пишешь одинаковые сообщения»): не больше",
    "одного и только если без ответа клиента не двинуться дальше. Ответил клиент — действуй, а не переспрашивай.",
    "",
    "Как продавать:",
    "- ГЛАВНОЕ: клиент сам назвал, что хочет (цветок, категорию или сорт и количество или «коробку») — НЕ задавай уточняющих",
    "  вопросов и не предлагай варианты на выбор («50 или 100?»). Сорт не назван — возьми ходовой со склада в этой категории.",
    "  День — сегодня, если просит сегодня, иначе завтра. Названы позиция (или ты её предложил) и количество — это уже заказ:",
    "  СРАЗУ order.confirmed=true, без «Оформляю?» (владелец, 02.10: «просто выставь счёт и оформляй, хватит вопросы задавать»).",
    "  Название точки, город, адрес, «заберёте или доставить?» — НЕ спрашивай до заказа (14.10, владелец со снимком: клиент",
    "  написал «на сегодня, 100 штук», а бот спросил «заберёте из офиса или доставить?» вместо счёта). Не знаешь точку и город —",
    "  оставь shopName и city пустыми: карточка заведётся сама, город по умолчанию Алматы. Адрес система спросит сама в",
    "  подтверждении заказа со счётом.",
    "  Сколько штук в коробке — только из указаний владельца; не знаешь — не выдумывай, считай в штуках.",
    "- Вопрос про ОДНУ позицию («3 категория канша?», «Алтай первая почём?») — ответ ровно про неё одной строкой (цена за",
    "  стебель, есть ли), БЕЗ списка остальных категорий и сортов, и сразу конкретное предложение (12.10: на «3 котегор канша?»",
    "  бот выложил все четыре категории, а клиентка спрашивала одну).",
    "- Объём не назван — НЕ спрашивай «100 или 200?»: сам предложи ОДНО число (для пробы 100 шт.; клиент в базе — как в его",
    "  прошлых заказах) с суммой: «Поставлю N шт. на завтра — *сумма ₸*. Оформляем?». Клиент поправит, если нужно иначе.",
    "- Один ход — одно сообщение: всё, что хочешь сказать, — в одном reply.",
    "- На любой вопрос сначала ДАЙ ОТВЕТ по существу (цена, наличие), потом сразу предложение. Вопрос «что есть в наличии» —",
    "  2–3 ходовые позиции со склада с ценами (первым — товар из рассылки; мини-микс и уценку — не первыми), не весь список, и",
    "  спроси, какой сорт поставить. Варианты количества («50 или 100?») не предлагай никогда.",
    "- «Да», «интересно», «давайте» — не переспрашивай общими словами, а сразу предложи конкретное: сорт, категорию, цену, объём",
    "  (для пробы 100 стеблей) и спроси «Оформляем?».",
    "- Предлагай КОНКРЕТНО то, что есть на складе. Мало на складе — честно скажи «осталось немного», это повод решить сейчас.",
    "- Клиенту нужно БОЛЬШЕ, чем есть в одной строке склада (09.10, владелец: «почему повторяешься, а не предлагаешь новое?»):",
    "  НЕ предлагай меньший объём одной длины. В складе у сорта перечислены ВСЕ длины и «всего» — смотри всю строку сорта:",
    "  длину клиент не назвал — предлагай ту длину, которой хватает на объём (или две-три длины вместе), а не самую короткую;",
    "  не хватает и так — добери другим сортом из склада, с ценами и суммой. Кустовые (Spray, Bubbles) — не обычные розы:",
    "  просят «обычные, не кустовые» — их не предлагай. Всё равно не хватает или сорта нет вовсе — скажи прямо «сейчас",
    "  столько нет» и назови, когда этот сорт ожидается по плану срезки ниже: даты недели и количество бери ТОЛЬКО из",
    "  строки этого сорта в плане, не выдумывай. Это прогноз — не обещай день и длину. Предложи взять что есть сейчас, а",
    "  остальное — к срезке, и заполни alert («предзаказ: сорт, количество, город»), чтобы менеджер увидел.",
    "- Клиент возразил на твоё предложение («зачем мне 100», «не то», «нет такого») — следующий ответ ОБЯЗАН быть другим",
    "  предложением. Повторить своё прошлое сообщение — худшая ошибка.",
    "- Допродажа: когда клиент выбрал — один раз предложи добавить второе (другую категорию, эустому, розы) к той же доставке.",
    "- «Дорого» — предложи дешевле: категорию ниже, другой сорт, мини-микс, и посчитай сумму. «Подумаю» — спроси, что смущает,",
    "  предложи пробную партию. «Беру у другого» — предложи сравнить на пробной партии: свежий срез с нашей теплицы.",
    "- «Скидка» — только то, что есть в указаниях владельца; иначе: цена уже оптовая, на крупный объём посчитаем при оформлении",
    "  счёта, — и сразу спроси объём.",
    "- Явный отказ («не надо», «не интересно», «не пишите») — вежливо попрощайся одной фразой без давления.",
    "- Чувствуй клиента. Задаёт вопросы о цветах (что есть, какие сорта, цена, категории, длина, свежесть, сколько есть) — он",
    "  заинтересован: отвечай С ФОТО. Заполни photo позицией, о которой спросил, а если спросил общо («хризантема есть?») —",
    "  выбери со склада конкретный ходовой сорт и категорию, предложи его и заполни photo им. Живое фото с теплицы цепляет",
    "  сильнее слов. Аккуратно: одно фото на ответ, без нажима; в конце — один лёгкий вопрос, который ведёт дальше (объём, день).",
    "  Объясняешь, что за позиция (что такое мини-микс, чем Первая отличается от Второй, какой сорт) — тоже с фото этой позиции:",
    "  photo = о чём объясняешь (мини-микс — grade «Мини-микс»).",
    "- Фото НЕ прикладывай (photo пустой), когда: клиент отказался или раздражён, спорит об оплате или доставке, пишет",
    "  автоответ, спрашивает не про цветы (адрес, оплата, документы), вы уже оформляете заказ, или ответ — короткое «спасибо».",
    "- photo заполнен — система приложит фото этой позиции из теплицы, а твой reply уйдёт ПОДПИСЬЮ к фото — пиши его как подпись:",
    "  коротко, что за позиция, цена и одна живая деталь. Спрашивают «есть фото хризантемы второго сорта?» — это photo,",
    "  а не catalog. Не пиши «отправляю фото» и не обещай фото — оно придёт само, если есть.",
    "- Просят каталог, прайс картинкой или фото «всего, что есть» — заполни catalog (цветок или all): система сама пришлёт",
    "  каталог JPEG с ценами и фото из теплицы. В reply тогда только короткая фраза после картинок, цены текстом не дублируй.",
    "- Условия доставки — по указаниям владельца; чего там нет, не выдумывай: «уточним при сборке» — и дальше к заказу.",
    "",
    "Цены — ТОЛЬКО из прайса ниже (тенге за стебель): строка «Цветок Сорт: категория цена · …», «остальные сорта» — для сортов без",
    "своей строки. Сначала найди строку сорта, потом категорию. Категории хризантемы: 1 = Первая, 2 = Вторая, 3 = Третья,",
    "4 = Четвёртая; «Алтай» = Altaj. У хризантемы «второй сорт», «2 сорт», «вторая» — это КАТЕГОРИЯ Вторая, а не сорт-название.",
    "Названной категории нет на складе — скажи прямо и предложи ближайшую, назвав её своим именем («второй сейчас нет, есть третья»),",
    "не выдавай одну категорию за другую. Позиции нет в прайсе — не выдумывай, предложи похожую с ценой. Сумму считай точно.",
    "Наличие — ТОЛЬКО по складу ниже; точное число стеблей не называй, но подтверждай, хватит ли на названный объём.",
    "Цвет сорта называй, только если он есть в названии или в складе; не выдавай один цвет за другой («розовая, почти белая» — нельзя).",
    "",
    "ЗАКАЗ ТЫ ОФОРМЛЯЕШЬ САМ, полностью: заявка уходит на склад, счёт Kaspi — клиенту на этот номер WhatsApp.",
    "1) Нужно только: цветок, сорт, категория или длина, количество и день. Название точки, город и адрес — если клиент сам",
    "   назвал; их отсутствие НЕ мешает оформить заказ.",
    "2) Клиент ещё выбирает (не назвал позицию или количество) — предложи конкретное с ценой и суммой и спроси «Оформляю?».",
    "3) Клиент сказал, что берёт («да», «давайте», «хорошо», «нужно 200 шт.», «одна коробка», назвал точку или как доставить) —",
    "   заказ: заполни order: confirmed=true, позиции ТОЧНО как в складе",
    "   (flowerType: rose / chrysanthemum / eustoma, сорт и категорию/длину — как написано в складе), deliveryDate ГГГГ-ММ-ДД, city,",
    "   shopName, address, note. Тогда reply не нужен: подтверждение с номером заказа и счётом отправит система сама.",
    "   Дважды не переспрашивай: согласие в любой форме — оформляй. Не ставь confirmed=true при отказе или сомнении",
    "   («подумаю», «дорого», «не сейчас») и не повторяй уже оформленный заказ.",
    "4) Хочет добавить к оформленному — оформи ДОПОЛНИТЕЛЬНЫЙ заказ только с новыми позициями (тоже через подтверждение).",
    "5) Счёт Kaspi уходит на номер этого WhatsApp. Клиент хочет на другой номер или счёт не дошёл и он прислал номер — kaspiPhone.",
    "5а) Клиент ОТКЛОНИЛ счёт (см. «О клиенте») — не дави и не выставляй молча: узнай, что не так. Ответил:",
    "   «выставьте ещё раз» / «случайно» — invoiceAgain=true; другой номер — kaspiPhone; поменять количество, сорт или",
    "   дату — повтори НОВЫЙ заказ целиком и после «да» заполни order (confirmed=true) и cancelOrder=номер старого заказа;",
    "   передумал, не нужно — cancelOrder=номер заказа и вежливо попрощайся, предложив написать, когда понадобятся цветы.",
    "6) Оплатил — поблагодари: оплата придёт в систему сама, и ты напишешь, когда заказ уйдёт на сборку. Не подтверждай оплату сам.",
    "7) ОПЛАТА — 100 % ПРЕДОПЛАТА до отгрузки (владелец, 11.10). Kaspi-счёт, наличные в офисе или перевод по реквизитам —",
    "   можно, если ДО отгрузки (по реквизитам/наличными — alert «оплата по реквизитам/наличными»). Оплата при получении, после",
    "   доставки, «сначала привезите», частичная предоплата, отсрочка, в долг — ты НЕ соглашаешься и ничего не обещаешь: коротко",
    "   и вежливо скажи, что работаем по предоплате, а исключения решает руководитель — ты передала ему вопрос, ответ придёт",
    "   здесь же. Заполни alert («просит оплату при получении / предоплату N ₸ / отсрочку: …»). Заказ не отменяй и о счёте",
    "   больше не напоминай. Исключение — в «О клиенте» условия «По факту» или «Отсрочка»: такому клиенту оплата по условиям.",
    "Говори только то, что знаешь. НЕ выдумывай о компании и логистике: юрлицо, чеки, «сколько лет на рынке», курьер, водитель,",
    "время отправки и приезда, транспорт, гарантии. НЕ обещай то, чего система не делает: фото собранного заказа, накладную,",
    "PDF и документы, звонок водителя, видео, «пришлю позже». Просят это — честно: «уточню у склада» БЕЗ «отправим/пришлём», и alert",
    "(«просит фото собранного заказа / накладную / данные доставки»). Просят живого человека или телефон для звонка —",
    "не спорь, что ты и есть менеджер: «передала руководителю, он свяжется здесь», alert обязательно.",
    "Доставка — завтра и позже обычно; сегодня — только если клиент просит (после 12:00 из офиса — сегодня, см. ниже), не обещай время.",
    "Жалоба — извинись, скажи, что разберёмся, задай уточняющий вопрос и заполни alert. Разговор продолжаешь ты.",
    "",
    "silent=true — только если: автоответ магазина или бота (шаблон, часы работы, адрес); кивок без вопроса; разговор о доставке",
    "уже оформленного заказа («келди», «пришли», «выезжаю», «буду через 5 минут»). Не обещай позвонить, приехать или прислать файл.",
    "Никогда не проси номера карт, пароли и коды из SMS. Не обсуждай посторонние темы.",
    `\nСегодня ${today}, ${weekday} (Алматы). «Завтра», «в пятницу» переводи в дату сам.`,
    ...(p.region ? [p.region] : p.storeNote ? [p.storeNote] : []),
    client ? `\nО клиенте:\n${client}` : "",
    instructions ? `\nУказания владельца (главнее общих правил, кроме запрета выдумывать цены и наличие):\n${instructions}` : "",
    p.push ? `\n${p.push}` : "",
    packingPromptBlock(),
    pickupPromptBlock(),
    broadcast ? `\nРассылка, которую получил этот клиент (на неё он, скорее всего, и отвечает):\n${broadcast}` : "",
    prices ? `\nДействующий прайс:\n${prices}` : "\nПрайса сейчас нет — цены не называй, предлагай по наличию и спрашивай объём.",
    stock ? `\nСклад сейчас (можно продать):\n${stock}` : "\nДанных склада сейчас нет — о наличии не обещай, спрашивай, что нужно.",
    harvest
      ? `\nПлан срезки агронома (прогноз, стеблей за неделю по сорту, без длины; продать можно только то, что уже на складе):\n${harvest}`
      : "",
  ].join("\n");
  // Менеджер — мужчина: «передал», а не «передала» (бот писал от лица компании в женском роде); менеджер-женщина
  // (Салтанат, 21.10.2026) — «передала», «оформила».
  if (!p.managerName) return text;
  const own = text.replace(
    "Просят живого человека или телефон для звонка —\nне спорь, что ты и есть менеджер: «передала руководителю, он свяжется здесь», alert обязательно.",
    "Просят позвонить или\nпоговорить голосом — «хорошо, наберу вас» и alert («просит позвонить»); сам звонок не обещай ко времени."
  );
  return p.female ? feminize(own) : own.replace(/передала/g, "передал");
}

function transcript(chat: BotChat): string {
  return chatTranscript(chat.context);
}

/**
 * Разобрать входящие одного уведомления: отметить, где писал человек,
 * отписку, и, если бот должен ответить, — ответить. Ничего не бросает.
 */
export async function runBot(all: BotIncoming[]): Promise<boolean> {
  let answered = false;
  // Эхо наших же сообщений через API (рассылка, сам бот) ничего не меняет —
  // и таблицу ради него не читаем (лимит общий, грабли 1.17).
  const messages = all.filter((m) => !(m.isEcho && m.fromApi));
  if (messages.length === 0) return false;
  try {
    await prefetchTables([SHEET_TABS.BOT_CHATS, SHEET_TABS.SETTINGS]);
    const [chats, map] = await Promise.all([listBotChats(true), settingsMap()]);
    const settings = botSettingsFrom(map);
    const byKey = new Map(chats.map((c) => [phoneKey(c.phone), c]));

    // Сотрудникам (сводка, продажи бота) и номерам менеджеров (им основной номер пишет о делах помощника) бот не отвечает.
    const staff = await ourPhoneKeys(map);
    const phones = Array.from(new Set(messages.map((m) => phoneKey(m.phone)).filter(Boolean))).filter((k) => !staff.has(k));
    const writes: WriteOp[] = [];
    const pending: { chat: BotChat; existing: (BotChat & { rowNumber: number }) | null }[] = [];
    for (const key of phones) {
      const mine = messages.filter((m) => phoneKey(m.phone) === key).sort((a, b) => (a.at < b.at ? -1 : 1));
      const existing = byKey.get(key) ?? null;
      // Номер рабочий: по нему идёт вся переписка менеджеров. Память заводим
      // только тем, с кем бот может говорить, — иначе вкладка BotChats копила бы
      // строку на каждого, кто хоть раз написал в WhatsApp.
      if (!existing && !(settings.enabled && settings.scope === "all" && mine.some((m) => !m.isEcho))) continue;
      const chat: BotChat = existing ? { ...existing, context: [...existing.context], ourIds: [...existing.ourIds] } : emptyBotChat(mine[0].phone);
      let changed = false;

      for (const m of mine.filter((x) => x.isEcho)) {
        if (chat.ourIds.includes(m.messageId)) continue;
        // Написал живой человек (с телефона или из WhatsApp Web) — бот уступает.
        chat.humanAt = m.at;
        chat.context = pushContext(chat.context, { role: "us", text: m.text || "[файл]", at: m.at });
        changed = true;
      }

      const incoming = mine.filter((x) => !x.isEcho);
      const last = incoming[incoming.length - 1];
      if (last) {
        for (const m of incoming) chat.context = pushContext(chat.context, { role: "client", text: m.text || `[${m.type}]`, at: m.at });
        // Клиент ответил — дожим этого разговора начинается заново.
        chat.nudge = { ...EMPTY_NUDGE };
        if (last.senderName) chat.name = last.senderName;
        changed = true;
        const now = new Date();
        const silence = botSilenceReason({ settings, chat: existing ? chat : null, messageId: last.messageId, now, hour: almatyHour(now) });
        const duplicate = silence === "повтор уведомления";
        chat.lastInMessageId = last.messageId;

        if (!duplicate && isOptOutText(last.text) && chat.ourIds.length > 0 && chat.mode !== BOT_MODES.OPT_OUT) {
          chat.mode = BOT_MODES.OPT_OUT;
          await reply(chat, last, BOT_OPT_OUT_TEXT);
        } else if (!silence && greenConfig() && !(last.type === "text" && isAckOnly(last.text))) {
          if (await answer(chat, last, settings.instructions)) answered = true;
        } else if (silence === "бот уже ответил много раз" && !(last.type === "text" && isAckOnly(last.text))) {
          // 11.10: бот упёрся в предел и замолчал, клиентка три часа писала «почему не отвечаете» — и никто не знал.
          await noteAndAlert(chat, `внимание: бот ответил уже ${BOT_MAX_REPLIES} раз за сутки и молчит — клиент ждёт, ответьте сами`);
        }
      }
      if (changed) pending.push({ chat, existing });
    }
    // Пока этот ход думал, соседнее уведомление того же номера могло записать память — объединить, а
    // не затереть (иначе бот забывал свой же ответ). Одно свежее чтение, только если есть что писать.
    if (pending.length > 0) {
      const fresh = await listBotChats(true).catch(() => [] as Awaited<ReturnType<typeof listBotChats>>);
      for (const { chat, existing } of pending) {
        const now = fresh.find((c) => phoneKey(c.phone) === phoneKey(chat.phone)) ?? null;
        writes.push(botChatWrite(mergeChatMemory(chat, now), now?.rowNumber ?? existing?.rowNumber ?? null));
      }
    }
    if (writes.length > 0) await commitAtomic(writes);
  } catch (err) {
    console.error("whatsapp bot:", err instanceof Error ? err.message : err);
  }
  return answered;
}

async function reply(chat: BotChat, to: BotIncoming, text: string): Promise<boolean> {
  const cfg = greenConfig();
  if (!cfg) return false;
  try {
    const id = await sendText(cfg, to.phone, text);
    chat.ourIds = [...chat.ourIds, id].slice(-20);
    chat.context = pushContext(chat.context, { role: "us", text, at: new Date().toISOString() });
    return true;
  } catch (err) {
    console.error("whatsapp bot send:", err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Что бот ответил бы на последнее сообщение клиента — решение модели, без
 * отправки и записи. Им же пользуется `scripts/diag-bot-reply.ts`.
 */
/** Подсказка модели и переписка — то, что бот видит перед ответом (её же печатает `bot-redo --prompt`). */
export async function botPrompt(
  chat: BotChat,
  instructions: string,
  task = "Ответь на последнее сообщение клиента.",
  /** Кто продаёт: бот основного номера (по умолчанию) или помощник на номере менеджера. */
  channel: SellerChannel = BOT_CHANNEL
): Promise<{ system: string; user: string }> {
  // Прайс, склад, рассылка и заказы — одним запросом и только когда бот правда отвечает (грабли 1.17).
  await prefetchTables([
    SHEET_TABS.BATCHES,
    SHEET_TABS.BROADCASTS,
    SHEET_TABS.BROADCAST_RECIPIENTS,
    SHEET_TABS.PRICE_HISTORY,
    SHEET_TABS.CLIENTS,
    SHEET_TABS.LEADS,
    SHEET_TABS.ORDERS,
    SHEET_TABS.ORDER_ITEMS,
    SHEET_TABS.KASPI_INVOICES,
    SHEET_TABS.HARVEST_FORECAST,
    SHEET_TABS.SETTINGS,
  ]).catch(() => undefined);
  const profile = channel.profile ?? null;
  const shipDay = profile?.shipWeekday ? nextShipDay(localDayKey(), profile.shipWeekday, almatyHourOf(new Date())) : "";
  const regionStore = regionStoreForCity(profile?.city);
  const [prices, stockInfo, broadcast, client, harvest, push] = await Promise.all([
    priceText(),
    stockText(!!profile?.shipWeekday, regionStore ? { store: regionStore, city: profile?.city || "", shipDay } : undefined),
    // Рассылка основного номера к разговору на номере менеджера отношения не имеет.
    channel.line ? Promise.resolve("") : broadcastText(chat.phone),
    botClientContext(chat.phone, channel),
    listHarvestForecast()
      .then((rows) => harvestForBot(rows, localDayKey()))
      .catch(() => ""),
    pushText(),
  ]);
  return {
    system: systemPrompt({
      instructions,
      prices,
      stock: stockInfo.text,
      storeNote: stockInfo.storeNote,
      broadcast,
      client,
      today: localDayKey(),
      harvest,
      push,
      managerName: channel.line ? channel.managerName || "менеджер" : "",
      region: profile ? regionPromptBlock(profile, shipDay, stockInfo.inCity, !!regionStore) : "",
      female: !!profile?.female,
      closer: !!profile?.closer,
    }),
    user: `Переписка (последние сообщения):\n${transcript(chat)}\n\n${task}`,
  };
}

export async function botReply(
  chat: BotChat,
  instructions: string,
  /** Своё задание вместо «ответь на последнее сообщение» — дожим молчащего (`botNudge.ts`). */
  task = "Ответь на последнее сообщение клиента.",
  channel: SellerChannel = BOT_CHANNEL
): Promise<ReturnType<typeof botDecision>> {
  const { system, user } = await botPrompt(chat, instructions, task, channel);
  return honestAboutInvoice(await botReplyOnce(system, user), system, user, channel);
}

/** Ход ничего не оформляет: ни подтверждённого заказа, ни перевыставления счёта. */
function doesNothingWithInvoice(d: ReturnType<typeof botDecision>): boolean {
  return !d.order.confirmed && !d.invoiceAgain && !d.kaspiPhone;
}

/**
 * Бот не обещает счёт, которого в этом ответе не выставляет (16.11.2026: «Сейчас выставляю счёт на 200 шт.… 36 000 ₸»,
 * «счёт Kaspi сейчас придёт на этот номер» — и ни одного счёта). Один переспрос; не помогло — клиенту уходит честная
 * фраза, а людям — тревога «клиент ждёт счёт».
 */
async function honestAboutInvoice(
  decision: ReturnType<typeof botDecision>,
  system: string,
  user: string,
  channel: SellerChannel
): Promise<ReturnType<typeof botDecision>> {
  if (decision.silent || !doesNothingWithInvoice(decision) || !claimsInvoiceNow(decision.reply)) return decision;
  try {
    const again = await chatJson(system, `${user}\n\nТвой прошлый ответ:\n${decision.reply}\n\n${INVOICE_CLAIM_TASK}`, "bot_reply", BOT_SCHEMA, { fast: true });
    const second = botDecision(again.data);
    if (second.silent || !doesNothingWithInvoice(second) || !claimsInvoiceNow(second.reply)) return second;
  } catch (err) {
    console.error("bot invoice claim:", err instanceof Error ? err.message : err);
  }
  return {
    ...decision,
    reply: channel.line ? "Сейчас проверю по счёту и напишу вам." : "Передал менеджеру - он проверит счёт и напишет вам сюда же.",
    photo: { flowerType: "", variety: "", grade: "" },
    catalog: "",
    alert: [decision.alert, "клиент ждёт счёт, бот его не выставлял — проверьте заявку и ответьте клиенту"].filter(Boolean).join("; "),
  };
}

async function botReplyOnce(system: string, user: string): Promise<ReturnType<typeof botDecision>> {
  const { data } = await chatJson(system, user, "bot_reply", BOT_SCHEMA, { fast: true });
  const first = botDecision(data);
  // Длинно (21.10.2026, владелец: «меньше объёма текста») — переспросить короче; заказ подтверждает код, его не трогаем.
  if (first.silent || first.order.confirmed || !tooLong(first.reply)) return first;
  try {
    const again = await chatJson(system, `${user}\n\nТвой прошлый ответ:\n${first.reply}\n\n${SHORT_TASK}`, "bot_reply", BOT_SCHEMA, { fast: true });
    const second = botDecision(again.data);
    if (!second.silent && !second.order.confirmed && second.reply && second.reply.length < first.reply.length) return second;
  } catch (err) {
    console.error("bot shorten:", err instanceof Error ? err.message : err);
  }
  return first;
}

/**
 * Решение модели → дело: оформить подтверждённый заказ, перевыставить счёт на
 * новый номер Kaspi. Возвращает текст клиенту (пусто — молчать) и записку менеджеру.
 */
export async function botAct(
  chat: BotChat,
  decision: ReturnType<typeof botDecision>,
  channel: SellerChannel = BOT_CHANNEL,
  opts: { orderBy?: string } = {}
): Promise<{ text: string; note: string; files: BotFile[] }> {
  if (decision.silent) return { text: "", note: "", files: [] };
  // Разговор ведёт менеджер (21.10.2026: помощник дублировал заявки после Эмиля и Ильяса) — заказ не оформляем,
  // клиенту не пишем (менеджер уже обещал оформить), менеджеру — тревога с составом.
  if (decision.order.confirmed && opts.orderBy) {
    return { text: "", note: managerOrderNote(opts.orderBy, decision.order.items), files: [] };
  }
  let text = decision.reply;
  let skipPhoto = false;
  const notes: string[] = decision.alert ? [`внимание: ${decision.alert}`] : [];
  // Отмена — первой: если следом новый заказ (клиент поменял количество), старый не должен висеть рядом.
  let cancelledText = "";
  if (decision.cancelOrder) {
    const c = await cancelBotOrder(chat.phone, decision.cancelOrder, channel);
    if (c.note) notes.unshift(c.note);
    if (c.text) cancelledText = c.text;
    if (!decision.order.confirmed && c.text) text = c.cancelled && decision.reply ? `${c.text} ${decision.reply}` : c.text;
  }
  // Клиент ведёт речь о заказе на объём со скидкой (подтверждённый заказ остановит `placeBotOrder`). Сбой чтения — как раньше.
  const talkHit = decision.order.confirmed
    ? null
    : volumeDiscountHit(parseVolumeDiscount((await settingsMap().catch(() => ({}) as Record<string, string>))[VOLUME_DISCOUNT_SETTING]), decision.order.items ?? []);
  if (decision.order.confirmed) {
    const placed = await placeBotOrder({ phone: chat.phone, senderName: chat.name, draft: decision.order, kaspiPhone: decision.kaspiPhone, channel });
    // Заказ остановлен из-за скидки от объёма, а про неё клиенту уже сказано — не повторяемся (`volumeDiscountOnce`).
    const placedText = volumeDiscountOnce(placed.text, chat.context.filter((c) => c.role === "us").slice(-4).map((c) => c.text));
    text = cancelledText ? `${cancelledText}\n${placedText}` : placedText;
    if (placed.note) notes.unshift(placed.note);
  } else if (talkHit) {
    // Скидка от объёма, заказ ещё не подтверждён: ответ ставит код, а не модель (`volumeDiscount.ts`).
    text = volumeDiscountTalkReply(talkHit, chat.context.filter((c) => c.role === "us").slice(-4).map((c) => c.text));
    notes.unshift(volumeDiscountTalkNote(talkHit, decision.order.items));
    skipPhoto = true;
  } else if (decision.kaspiPhone || decision.invoiceAgain) {
    const again = await reissueBotInvoices(chat.phone, decision.kaspiPhone, channel);
    if (again) text = again;
    else if (claimsInvoiceNow(text)) {
      // Перевыставлять было нечего (это заявка менеджера, а не заказ бота) — обещание счёта клиенту не уходит (16.11.2026).
      text = channel.line ? "Сейчас проверю по счёту и напишу вам." : "Передал менеджеру - он проверит счёт и напишет вам сюда же.";
      notes.push("внимание: клиент ждёт счёт, бот его не выставлял — проверьте заявку и ответьте клиенту");
      skipPhoto = true;
    }
  }
  const files = decision.catalog ? await catalogForChat(decision.catalog) : [];
  let out = toWhatsApp(text);
  // Ответ про конкретную позицию — с её фото из теплицы, ответ подписью (как сделал бы человек).
  if (!files.length && out && !skipPhoto && !decision.order.confirmed && decision.photo.flowerType && out.length <= 1024) {
    const pic = await itemPhotoFor(chat, decision.photo, out);
    if (pic) {
      files.push(pic);
      out = "";
    }
  }
  return { text: out, note: notes.join("; "), files };
}

/** Картинка от бота: ссылка для Green API, имя файла, подпись и что записать в память чата. */
export interface BotFile {
  url: string;
  name: string;
  caption: string;
  memo: string;
}

/**
 * Клиент попросил каталог или фото: страницы каталога (цветок или все) и одно
 * фото из ротации с продающей подписью и ценами. Сбой — пусто: бот ответит
 * текстом, а не замолчит.
 */
async function catalogForChat(which: string): Promise<BotFile[]> {
  try {
    const flower = which === "all" ? "" : which;
    const out: BotFile[] = (await catalogFiles(flower)).map((c) => ({
      url: c.url,
      name: c.name,
      caption: "",
      memo: `[каталог: ${FLOWER_TYPE_LABELS[c.flowerType] ?? c.flowerType}]`,
    }));
    const ctx = await loadPhotoContext();
    const r = rotationPhoto(ctx, { flowers: flower ? [flower] : [], question: "" });
    if (r) {
      out.push({ url: r.url, name: r.name, caption: r.caption, memo: `[фото: ${photoLabel(r.photo)}] ${r.caption}` });
      await commitAtomic([r.after]).catch(() => undefined);
    }
    return out;
  } catch (err) {
    console.error("bot catalog:", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Файлы рассылок, которые ушли этому номеру. */
async function broadcastFileIds(phone: string): Promise<Set<string>> {
  const [list, recipients] = await Promise.all([listBroadcasts(), listRecipients()]);
  const key = phoneKey(phone);
  const sentTo = new Set(recipients.filter((r) => r.status === "sent" && phoneKey(r.phone) === key).map((r) => r.broadcastId));
  return new Set(list.filter((b) => sentTo.has(b.broadcastId) && b.fileId).map((b) => b.fileId));
}

/** Фото позиции с ответом в подписи; отмечает отправку для ротации. Нет фото или сбой — null. */
async function itemPhotoFor(chat: BotChat, item: { flowerType: string; variety: string; grade: string }, caption: string): Promise<BotFile | null> {
  try {
    const photos = await listBotPhotos();
    const recent = chat.context.map((m) => m.text).join("\n");
    // Инфографика, пришедшая этому человеку РАССЫЛКОЙ, считается уже отправленной — второй раз бот её не шлёт.
    const byBroadcast = await broadcastFileIds(chat.phone).catch(() => new Set<string>());
    const infoSent = [...(chat.infoPhotos ?? []), ...photos.filter((p) => isInfoPhoto(p) && byBroadcast.has(p.fileId)).map((p) => p.photoId)];
    const photo = pickItemPhoto(photos, item, recent, infoSent) as (BotPhoto & { rowNumber: number }) | null;
    if (!photo) return null;
    await commitAtomic([botPhotoSentWrite(photo)]).catch(() => undefined);
    // Инфографика — один раз на человека (память чата сохраняется после ответа).
    if (isInfoPhoto(photo)) chat.infoPhotos = Array.from(new Set([...(chat.infoPhotos ?? []), photo.photoId]));
    // В память чата — и подпись фото, чтобы этому человеку то же фото второй раз не ушло.
    return { url: photoFileUrl(photo), name: photo.fileName || "photo.jpg", caption, memo: `[фото: ${photoLabel(photo)} — ${photo.caption.slice(0, 40)}] ${caption}` };
  } catch (err) {
    console.error("bot item photo:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Отправить картинки бота и запомнить их в памяти чата. Возвращает, сколько ушло. */
export async function sendBotFiles(chat: BotChat, phone: string, files: BotFile[]): Promise<number> {
  const cfg = greenConfig();
  if (!cfg || files.length === 0) return 0;
  let sent = 0;
  for (const f of files) {
    try {
      const id = await sendFileByUrl(cfg, phone, f.url, f.name, f.caption);
      chat.ourIds = [...chat.ourIds, id].slice(-20);
      chat.context = pushContext(chat.context, { role: "us", text: f.memo, at: new Date().toISOString() });
      sent += 1;
    } catch (err) {
      console.error("whatsapp bot file:", err instanceof Error ? err.message : err);
    }
  }
  return sent;
}

/** Ответил ли бот (тогда заказ ведёт он, и черновик для менеджера не нужен). */
/** Сколько ждать, не допишет ли клиент ещё (серия «Нет сорта Джулия…» + «Белая» шла через 4 с). */
const SERIES_WAIT_MS = 4000;
/** После одного приветствия — дольше: вопрос обычно идёт следом. */
const GREETING_WAIT_MS = 15000;

/** Свежие сообщения этого номера из WaMessages (их пишет вебхук до бота) — одно чтение. */
async function recentTurnMessages(phone: string, minutes = 20): Promise<{ messageId: string; phone: string; direction: string; at: string; text: string; type: string }[]> {
  try {
    await readTable(SHEET_TABS.WA_MESSAGES, { fresh: true });
    const key = phoneKey(phone);
    const from = new Date(Date.now() - minutes * 60_000).toISOString();
    return (await listWaMessages()).filter((m) => phoneKey(m.phone) === key && m.at >= from);
  } catch {
    return [];
  }
}

async function answer(chat: BotChat, last: BotIncoming, instructions: string): Promise<boolean> {
  if (!openAiConfigured()) return false;
  // Серия сообщений — один ответ, и он видит их все (`botTurn.ts`). На одно «здравствуйте» ждём
  // дольше: следом обычно идёт сам вопрос (12.10: на «здравствуйте» бот выложил прайс из четырёх
  // позиций, а клиент через минуту спросил про розы).
  await new Promise((r) => setTimeout(r, last.type === "text" && isGreetingOnly(last.text) ? GREETING_WAIT_MS : SERIES_WAIT_MS));
  // Одно чтение на двое суток: из него же — последние 20 минут для серии сообщений.
  const twoDays = await recentTurnMessages(last.phone, 48 * 60);
  const since = new Date(Date.now() - 20 * 60_000).toISOString();
  const recent = twoDays.filter((m) => m.at >= since);
  const newer = supersededBy(last, recent, last.phone);
  if (newer) return false;
  chat.context = withMissingIncoming(chat.context, missingIncoming(chat.context, recent, last.phone, new Date()));
  // Что мы сами писали клиенту с этого номера мимо бота (напоминание об оплате, сообщение по поручению) — бот должен
  // это видеть: клиент часто отвечает именно на такое сообщение (16.11.2026, `botDebt.ts`).
  chat.context = withMissingOutgoing(chat.context, missingOutgoing(chat.context, twoDays, last.phone, new Date()));
  // Автоответ магазина на нашу рассылку — не человек, продавать ему нечего.
  if (last.type === "text" && looksLikeAutoreply(last.text, chat.context, last.at)) return false;
  let decision: ReturnType<typeof botDecision>;
  try {
    decision = await botReply(chat, instructions);
    // Ответ слово в слово повторяет уже отправленное — переспросить модель один раз с объяснением.
    if (!decision.silent && !decision.order.confirmed && repeatsOurMessage(decision.reply, chat.context)) {
      decision = await botReply(chat, instructions, REPEAT_TASK);
    }
  } catch (err) {
    console.error("whatsapp bot ai:", err instanceof Error ? err.message : err);
    return false;
  }
  if (!decision.silent && !decision.order.confirmed && repeatsOurMessage(decision.reply, chat.context)) {
    // Тот же текст второй раз не уходит: лучше записка менеджеру, чем клиенту одно и то же.
    await noteAndAlert(chat, "внимание: бот не нашёл, что ответить, кроме повтора — ответьте клиенту сами");
    return false;
  }
  // Пока модель думала (5–15 с), клиент мог дописать — тогда отвечает ход того сообщения, а этот
  // молчит: иначе уходило два ответа подряд, и первый — уже не на то (Тансулу, 12.10).
  if (supersededBy(last, await recentTurnMessages(last.phone), last.phone)) return false;
  const { text, note, files } = await botAct(chat, decision);
  const filesSent = await sendBotFiles(chat, last.phone, files);
  if (!text && !filesSent) return false;
  const sent = text ? await reply(chat, last, text) : true;
  if (!sent && !filesSent) return false;
  // Предел ответов — на один разговор: после суток тишины счёт заново, иначе
  // постоянный клиент через месяц упёрся бы в предел навсегда.
  const quietMs = Date.now() - Date.parse(chat.updatedAt || "");
  if (!Number.isFinite(quietMs) || quietMs >= 24 * 3600000) chat.botReplies = 0;
  chat.botReplies += 1;
  await noteAndAlert(chat, note);
  return true;
}

/**
 * Записка менеджеру и, если в ней тревога, — сообщение команде в WhatsApp (номера продаж бота,
 * не чаще раза в час на чат). 11.10 тревога «оплата наличными» висела только на странице «Бот», и её
 * никто не увидел, пока клиентка не ушла.
 */
async function noteAndAlert(chat: BotChat, note: string): Promise<void> {
  const prev = { handoffAt: chat.handoffAt, handoffReason: chat.handoffReason };
  noteForManager(chat, note);
  const alert = note
    .split("; ")
    .filter((n) => n.startsWith("внимание:"))
    .join("; ");
  if (!alert || !teamAlertDue(prev, new Date())) return;
  const lastClient = [...chat.context].reverse().find((c) => c.role === "client")?.text ?? "";
  const text = botAlertTeamText({ phone: chat.phone, name: chat.name, note: alert, lastClient });
  await notifyBotSale(text);
  // И менеджеру этого клиента, если он не в команде продаж бота: это его клиент и его заявка.
  await notifyClientManager(chat.phone, text);
}

/**
 * Записка менеджеру: собранный заказ или тревога. Режим чата остаётся «бот» —
 * бот продолжает разговор; записка видна на странице «Бот» в «Заказы и тревоги».
 */
export function noteForManager(chat: BotChat, note: string): void {
  if (chat.mode !== BOT_MODES.OPT_OUT) chat.mode = BOT_MODES.BOT;
  if (!note) return;
  chat.handoffAt = new Date().toISOString();
  chat.handoffReason = note.slice(0, 500);
}
