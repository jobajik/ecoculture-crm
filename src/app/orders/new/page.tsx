import OrderForm from "@/components/OrderForm";
import RetailOrderForm from "@/components/RetailOrderForm";
import { listVarietiesByType } from "@/lib/repo/varieties";
import { getCurrentPrices } from "@/lib/repo/prices";
import { listClients } from "@/lib/repo/clients";
import { listOrdersWithItems } from "@/lib/repo/orders";
import { listUsers } from "@/lib/repo/users";
import { getStockSnapshot } from "@/lib/stock";
import { REGION_STORES, canChooseOrderStore, isRegionStore, normalizeStore, storeLabel } from "@/lib/officeStore";
import { buildClientStats } from "@/lib/clientStats";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { canSetDirection, cleanDirection } from "@/lib/direction";
import RubShipmentForm from "@/components/RubShipmentForm";
import { rubFormBatches, rubFormClients } from "@/lib/rubFormData";
import { listBatches } from "@/lib/repo/batches";
import { REGION_ORDER_DIRECTIONS, canFillRegionOrders } from "@/lib/orderKind";
import RegionOrderForm from "@/components/RegionOrderForm";
import PageHeader from "@/components/PageHeader";
import {
  FLOWER_TYPE_LABELS,
  ORDER_STATUSES,
  ROLES,
  flowerTypesForFarm,
  formatGrade,
  retailLabel,
  type FlowerType,
} from "@/lib/constants";
import { PRICE_KINDS, priceMapForClient } from "@/lib/priceList";
import { listWaOrderDrafts } from "@/lib/repo/waOrders";
import { draftFormItems, visibleDrafts } from "@/lib/waOrder";
import { type DraftItem } from "@/components/OrderItemsEditor";
import {
  canOrderForShop,
  isOwnShop,
  retailTerritoryFor,
  shopDeliveries,
  shopOrderForm,
} from "@/lib/retail";
import { withBotName } from "@/lib/botIdentity";
import { localDayKey } from "@/lib/timezone";
import { addDaysToKey } from "@/lib/dayKey";
import { MANAGER_PROFILES_SETTING, nextShipDay, parseManagerProfiles, profileOf } from "@/lib/managerProfile";
import { almatyHourOf } from "@/lib/officeStore";
import { settingsMap } from "@/lib/repo/broadcasts";
import { canRepeatFrom, repeatFormItems } from "@/lib/repeatOrder";
import { orderCode } from "@/lib/paymentStage";
import { cityScopeOf, clientInScope } from "@/lib/cityScope";
import { WAREHOUSE_CLIENTS_SETTING, WAREHOUSE_OWNERS_SETTING, ownerLabel, parseOwnerTitles, parseWarehouseClients, warehouseClients } from "@/lib/warehouseClients";

export const dynamic = "force-dynamic";

export default async function NewOrderPage({
  searchParams,
}: {
  /**
   * Кому и на какой день — приходит из списка «Заявка на день» по магазинам.
   * `retail=1` означает «это заявка в наш магазин»: у менеджера розницы других
   * заявок не бывает вовсе, а администратору нужны обе формы, и выбирает он их
   * тем, откуда пришёл.
   */
  searchParams?: {
    client?: string;
    date?: string;
    retail?: string;
    direction?: string;
    region?: string; rub?: string;
    /** «1» — менеджер розницы оформляет заявку клиенту, а не магазину. */
    sale?: string;
    /** Черновик из WhatsApp (`waOrder.ts`): форма открывается заполненной. */
    draft?: string;
    /** «Повторить заявку»: позиции берутся из этой заявки, цены — по текущему прайсу. */
    from?: string;
    /** `client` — зав. складом оформляет заявку клиенту из разрешённого списка (`warehouseClients.ts`). */
    for?: string;
  };
}) {
  const session = await getServerSession(authOptions);
  const role = session?.user?.role ?? "";

  // Какую форму показывать. У розницы — всегда магазинную: клиентов у неё нет.
  // Администратор работает и с клиентами, и с магазинами, поэтому для него это
  // решает адрес: все ссылки из раздела «Розница» несут `retail=1`. Гадать по
  // выбранной карточке нельзя — прайс (клиентский или внутренний) нужно знать
  // ДО чтения данных, иначе в форму подставятся цены не того прайса.
  const retail = shopOrderForm(role, searchParams?.retail, searchParams?.sale);


  // Дата из адреса — общая для всех форм на этой странице.
  const preselectedDate =
    searchParams?.date && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date) ? searchParams.date : "";

  // Оптовый объём на город — своя форма: регион, дата, количество (`region=1`).
  // РОП с 02.10.2026 заводит и обычную заявку клиенту — без `region=1` он на ней.
  const regionForm = canFillRegionOrders(role) && searchParams?.region === "1";

  // Зав. складом заводит только заявки в регионы: в наши магазины (retail=1) и
  // опт на город (region=1). Без этой строки она попадала бы на клиентскую
  // форму, где ей нечего делать: чужие клиенты и чужой прайс.
  // Отгрузка в РФ с ценами в рублях (`rub=1`): заявка и отгрузка одним шагом, заводит склад (`rubShipment.ts`).
  const rubForm = canFillRegionOrders(role) && searchParams?.rub === "1";

  // Заявка клиенту из закрытого списка владельца (`for=client`, 17.12.2026, `warehouseClients.ts`): обычная клиентская
  // форма, но клиенты — только разрешённые, цветок — только свой, а продажа пишется на менеджера клиента.
  const whClientForm = role === ROLES.WAREHOUSE && !retail && searchParams?.for === "client";

  if (role === ROLES.WAREHOUSE && !retail && !regionForm && !rubForm && !whClientForm) redirect("/retail/regions");

  if (rubForm) {
    const farm = role === ROLES.WAREHOUSE ? session?.user?.farm ?? "" : "";
    if (role === ROLES.WAREHOUSE && !farm) {
      return (
        <div>
          <PageHeader area="orders" title="Отгрузка в РФ (рубли)" icon="route" />
          <div className="card max-w-3xl text-sm">У вас не указано производство. Попросите администратора заполнить его в «Настройки → Сотрудники».</div>
        </div>
      );
    }
    const [allClients, allBatches] = await Promise.all([listClients(), listBatches()]);
    const rubClients = rubFormClients(allClients);
    const rubBatches = rubFormBatches(allBatches, farm);
    return (
      <div>
        <PageHeader area="orders" title="Отгрузка в РФ (рубли)" icon="route" />
        <RubShipmentForm clients={rubClients} batches={rubBatches} today={localDayKey()} />
      </div>
    );
  }

  if (regionForm) {
    // Зав. складом — только свой цветок; сервер проверяет то же самое.
    const ownTypes =
      role === ROLES.WAREHOUSE ? (flowerTypesForFarm(session?.user?.farm ?? null) as FlowerType[]) : undefined;
    const varietiesForRegion = await listVarietiesByType();
    const preset = cleanDirection(searchParams?.direction);
    return (
      <div>
        <PageHeader area="orders" title="Объём в регион" icon="route" />
        <RegionOrderForm
          directions={REGION_ORDER_DIRECTIONS}
          varieties={varietiesForRegion}
          initialDirection={preset}
          initialDate={preselectedDate}
          allowedTypes={ownTypes}
        />
      </div>
    );
  }

  // У розницы свой прайс: цветок в наш магазин передаётся по внутренней цене,
  // и подставлять сюда клиентскую было бы прямой ошибкой в цифрах.
  const [varieties, prices, clients, orders, users] = await Promise.all([
    listVarietiesByType(),
    getCurrentPrices(undefined, retail ? PRICE_KINDS.RETAIL : PRICE_KINDS.CLIENT),
    listClients(),
    listOrdersWithItems(),
    listUsers(),
  ]);

  const nameByEmail = withBotName(new Map(users.map((u) => [u.email, u.name || u.email])));
  const myEmail = session?.user?.email?.toLowerCase() ?? "";
  const territory = retailTerritoryFor(role);

  // -------------------------------------------------------------------------
  // РОЗНИЦА — своя форма: магазин и ассортимент, больше ничего.
  //
  // Обычная форма спрашивает клиента, телефон, комментарий и цену каждой
  // позиции. Для перемещения в наш магазин это всё лишнее: контрагент — одна из
  // шести наших точек, телефон записан в её карточке, цену задаёт внутренний
  // прайс. Поэтому здесь другой компонент, а не тот же с выключенными полями:
  // форма с половиной скрытых полей рано или поздно обрастает условиями и
  // ломается то у одних, то у других.
  // -------------------------------------------------------------------------
  if (retail) {
    // Остаток склада нужен, чтобы менеджер видела, чего сколько лежит: она не
    // продаёт, а перекладывает, и заказывать 500 стеблей, когда есть 40, —
    // просто испорченная заявка. Считаем по всем производствам: у розницы нет
    // привязки к одному, она возит и розу, и хризантему.
    const stock = await getStockSnapshot(new Date(), undefined, null, { store: "" });
    const stockMap: Record<string, number> = {};
    for (const card of stock.varieties) {
      for (const grade of card.grades) {
        stockMap[`${card.flowerType}|${card.variety}|${grade.grade}`] = grade.quantity;
      }
    }

    const delivered = shopDeliveries(orders, ORDER_STATUSES.CANCELLED);
    const shops = clients
      .filter((c) => c.active && canOrderForShop(role, c))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"))
      .map((c) => ({
        clientId: c.clientId,
        name: c.name,
        address: c.address,
        city: c.city,
        orders: delivered.get(c.clientId)?.orders ?? 0,
        daysSinceLast: delivered.get(c.clientId)?.daysSinceLast ?? -1,
      }));

    // Магазин из адреса проверяется по тому же списку, что и всё остальное:
    // чужая точка молча игнорируется, и открывается обычный выбор (грабли 1.11).
    const preselectedShop = shops.some((s) => s.clientId === searchParams?.client)
      ? (searchParams?.client as string)
      : "";

    return (
      <div>
        <PageHeader
          area="orders"
          title={`Заявка в магазин${territory ? ` — ${retailLabel(territory)}` : ""}`}
          icon="store"
        />
        <RetailOrderForm
          shops={shops}
          varieties={varieties}
          prices={priceMapForClient(prices)}
          stock={stockMap}
          initialShopId={preselectedShop}
          initialDeliveryDate={preselectedDate}
        />
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Обычная заявка клиенту — как была.
  // -------------------------------------------------------------------------

  // Подборщику нужна свежесть заказов: сверху идут те, с кем работали недавно,
  // а не первые по алфавиту. Считаем тем же расчётом, что и страница клиентов,
  // чтобы «последний заказ» в двух местах не разошёлся.
  const stats = buildClientStats({
    clients,
    orders,
    nameByEmail,
    positionLabel: (flowerType, grade) =>
      `${FLOWER_TYPE_LABELS[flowerType] ?? flowerType} ${formatGrade(grade)}`,
  });
  const statByClient = new Map(stats.rows.map((r) => [r.client.clientId, r]));

  // Отключённые карточки в выбор не идут: снятая галочка означает «больше не
  // работаем», но историю заказов такого клиента она не трогает. Наши магазины
  // сюда не попадают вовсе — они не клиенты.
  // Менеджер города выбирает из своих клиентов и клиентов своего города (`cityScope.ts`).
  const scope = cityScopeOf(session?.user);
  // Зав. складом видит в выборе только клиентов из списка владельца — остальной базы у неё нет.
  const whAllowed = whClientForm ? new Set(warehouseClients(clients, parseWarehouseClients((await settingsMap())[WAREHOUSE_CLIENTS_SETTING])).map((c) => c.clientId)) : null;
  const whFarm = whClientForm ? session?.user?.farm ?? "" : "";
  if (whClientForm && (!whFarm || whAllowed!.size === 0)) {
    return (
      <div>
        <PageHeader area="orders" title="Заявка клиенту" />
        <div className="card max-w-3xl text-sm">
          {!whFarm
            ? "У вас не указано производство. Попросите администратора заполнить его в «Настройки → Сотрудники»."
            : "Клиентов, которым заявку оформляет склад, сейчас нет. Их назначает руководитель."}
        </div>
      </div>
    );
  }
  const options = clients
    .filter((c) => c.active && !isOwnShop(c) && (whAllowed ? whAllowed.has(c.clientId) : clientInScope(c, scope, myEmail)))
    .map((c) => ({
      clientId: c.clientId,
      name: c.name,
      city: c.city,
      shopName: c.shopName,
      phone: c.phone,
      managerName: nameByEmail.get(c.managerEmail) ?? c.managerEmail,
      managerEmail: (c.managerEmail || "").toLowerCase(),
      mine: c.managerEmail === myEmail,
      orders: statByClient.get(c.clientId)?.orders ?? 0,
      daysSinceLast: statByClient.get(c.clientId)?.daysSinceLast ?? -1,
      paymentMethod: c.paymentMethod,
    }));

  // Заказ из WhatsApp: только тот черновик, что виден этому человеку (грабли 1.11).
  const draftHit = searchParams?.draft
    ? visibleDrafts(await listWaOrderDrafts(), clients, role, myEmail).find(
        (x) => x.draft.draftId === searchParams.draft
      ) ?? null
    : null;
  const priceMap = priceMapForClient(prices);

  const preselected = draftHit?.client
    ? options.find((c) => c.clientId === draftHit.client?.clientId) ?? null
    : searchParams?.client
      ? options.find((c) => c.clientId === searchParams.client) ?? null
      : null;

  // «Повторить»: только заявка, которую человек и так видит, и только этого клиента
  // (грабли 1.11: адрес — не разрешение).
  const repeatFrom =
    !draftHit && preselected && searchParams?.from
      ? orders.find(
          (o) =>
            o.orderId === searchParams.from &&
            o.clientId === preselected.clientId &&
            canRepeatFrom(o, role, myEmail)
        ) ?? null
      : null;

  // Дата: из черновика или адреса, иначе — завтра по Алматы (заявки собирают накануне).
  const today = localDayKey();
  // Региональный менеджер (Салтанат, Астана): заказы уезжают фурой — по умолчанию ближайший день фуры.
  const myProfile = profileOf(parseManagerProfiles((await settingsMap())[MANAGER_PROFILES_SETTING]), myEmail);
  // Менеджер города (22.11.2026): продаёт только со склада своего города — выбора склада нет, а день доставки обычный
  // (цветок уже в городе, фуру ждать не надо). День фуры по умолчанию остаётся только у профиля без склада города.
  const seatStore = role === ROLES.MANAGER ? normalizeStore(session?.user?.store) : "";
  const lockedStore = isRegionStore(seatStore) ? { code: seatStore as string, label: storeLabel(seatStore) } : undefined;
  const shipDay = !lockedStore && myProfile?.shipWeekday ? nextShipDay(today, myProfile.shipWeekday, almatyHourOf(new Date())) : "";
  // Зав. складом заводит заявку под отгрузку, которую делает сама, — по умолчанию сегодня.
  const initialDate = draftHit?.draft.deliveryDate || preselectedDate || shipDay || (whClientForm ? today : addDaysToKey(today, 1));
  // Сорта в форме зав. складом — только её цветок: чужой сервер всё равно не примет.
  const ownTypes = whClientForm ? flowerTypesForFarm(whFarm) : null;
  // «Чья заявка» у зав. складом: тот, кто ведёт клиента, с должностью («Салтанат — директор продаж»).
  const ownerTitles = whClientForm ? parseOwnerTitles((await settingsMap())[WAREHOUSE_OWNERS_SETTING]) : {};
  const whOwners = whClientForm
    ? Array.from(new Set(options.map((c) => c.managerEmail).filter(Boolean))).map((email) => ({
        email,
        name: ownerLabel(nameByEmail.get(email) ?? users.find((u) => u.email.toLowerCase() === email)?.name ?? email, ownerTitles[email]),
      }))
    : undefined;
  const formVarieties = ownTypes ? Object.fromEntries(Object.entries(varieties).filter(([flower]) => ownTypes.includes(flower))) : varieties;

  // Направление из адреса — так РОП попадает сюда из раздела «Регионы», нажав
  // «Заявка в Астану». Значение проверяется по закрытому списку: подставленное
  // из адреса ничем не лучше введённого руками (грабли 1.11).
  const presetDirection = canSetDirection(role) ? cleanDirection(searchParams?.direction) : "";

  // Остаток на складе — рядом с количеством, а не только на главной. Менеджер
  // обещает клиенту то, что лежит в холодильнике, и узнать об этом он должен
  // до разговора, а не от зав. складом на следующее утро. Считаем по всем
  // производствам: заявка бывает смешанной.
  // Склад заявки бывает основной или «Офис» (`officeStore.ts`) — подсказка
  // остатка показывает тот, что выбран в форме.
  const [clientStock, officeStock, ...regionStocks] = await Promise.all([
    getStockSnapshot(new Date(), undefined, null, { store: "" }),
    getStockSnapshot(new Date(), undefined, null, { store: "office" }),
    ...REGION_STORES.map((r) => getStockSnapshot(new Date(), undefined, null, { store: r.code })),
  ]);
  const toMap = (snap: typeof clientStock) => {
    const map: Record<string, number> = {};
    for (const card of snap.varieties) {
      for (const grade of card.grades) map[`${card.flowerType}|${card.variety}|${grade.grade}`] = grade.quantity;
    }
    return map;
  };
  const clientStockMap = toMap(clientStock);
  const officeStockMap = toMap(officeStock);
  // Склады регионов (Астана — 02.11.2026, остальные города — 17.11.2026): клиенту города заявка по умолчанию оттуда,
  // пока там есть товар.
  const regionStockMaps = Object.fromEntries(REGION_STORES.map((r, i) => [r.code, toMap(regionStocks[i])]));

  return (
    <div>
      <PageHeader area="orders" title={whClientForm ? "Заявка клиенту" : presetDirection ? `Новая заявка — ${presetDirection}` : "Новая заявка"} />
      {whClientForm && (
        <div className="card mb-5 max-w-4xl text-sm">
          Здесь клиенты, которым заявку оформляет склад. В поле «Чья заявка» выберите того, кто ведёт клиента, — заявка и продажа будут на нём. Счёт
          клиенту выставит бухгалтер. После оформления заявка появится в «Очереди на отгрузку» — отгружайте как обычно.
        </div>
      )}
      {draftHit && (
        <div className="card mb-5 max-w-4xl text-sm border-accent/30 bg-accent-soft/40">
          <div className="font-medium">
            Заказ из WhatsApp · {draftHit.client?.name || draftHit.draft.senderName || `+${draftHit.draft.phone}`}
          </div>
          <div className="text-ink-secondary mt-1 whitespace-pre-line">«{draftHit.draft.text}»</div>
          <div className="text-ink-muted mt-2">
            {draftHit.client
              ? "Заполнено по сообщению — проверьте сорт, длину, цену и дату, потом «Создать заявку»."
              : `Клиента с номером +${draftHit.draft.phone} нет в базе — заведите его в поле «Клиент» (кнопка «новый клиент»), остальное заполнено.`}
          </div>
        </div>
      )}
      {repeatFrom && (
        <div className="card mb-5 max-w-4xl text-sm">
          Повтор заявки №{orderCode(repeatFrom.orderId)} — цены по текущему прайсу. Проверьте количество и дату.
        </div>
      )}
      <div>
        <OrderForm
          varieties={formVarieties}
          canCreateClient={!whClientForm}
          onlyTypes={ownTypes ?? undefined}
          owners={whOwners}
          prices={priceMap}
          initialClient={preselected}
          initialDeliveryDate={initialDate}
          today={today}
          shipDay={shipDay}
          initialItems={
            draftHit
              ? (draftFormItems(draftHit.draft, priceMap, varieties) as DraftItem[])
              : repeatFrom
                ? (repeatFormItems(repeatFrom.items, priceMap, varieties) as DraftItem[])
                : undefined
          }
          initialNotes={draftHit?.draft.note ?? ""}
          draftId={draftHit?.draft.draftId ?? ""}
          clients={options}
          showDirection={canSetDirection(role)}
          initialDirection={presetDirection}
          stock={clientStockMap}
          officeStock={!lockedStore && canChooseOrderStore(role) ? officeStockMap : undefined}
          // Склад города в выборе — только у администратора и РОПа; у менеджера города он закреплён (`newOrderStore`).
          regionStock={lockedStore ? { [lockedStore.code]: regionStockMaps[lockedStore.code] ?? {} } : role === ROLES.ADMIN || role === ROLES.SALES_HEAD ? regionStockMaps : undefined}
          lockedStore={lockedStore}
          managers={
            role === ROLES.SALES_HEAD
              ? [
                  { email: myEmail, name: "Я (РОП)" },
                  ...users
                    .filter((u) => u.active && u.role === ROLES.MANAGER)
                    .map((u) => ({ email: u.email.toLowerCase(), name: u.name || u.email }))
                    .sort((a, b) => a.name.localeCompare(b.name, "ru")),
                ]
              : undefined
          }
        />
      </div>
    </div>
  );
}
