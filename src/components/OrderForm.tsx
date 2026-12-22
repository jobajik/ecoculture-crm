"use client";

import { PhoneInput } from "@/components/PhoneInput";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createOrderAction } from "@/app/orders/actions";
import ClientPicker, { type ClientOption } from "./ClientPicker";
import OrderItemsEditor, { emptyItem, type DraftItem } from "./OrderItemsEditor";
import { ORDER_PAYMENT_METHODS, SHIPMENT_DIRECTIONS } from "@/lib/constants";
import { directionForCity } from "@/lib/direction";
import { REGION_STORES, regionStoreForCity } from "@/lib/officeStore";
import { unwrapValue } from "@/lib/actionResult";
import { addDaysToKey } from "@/lib/dayKey";
import { FormError } from "@/components/FormError";

export default function OrderForm({
  varieties,
  prices = {},
  clients = [],
  initialClient = null,
  initialDeliveryDate = "",
  showDirection = false,
  initialDirection = "",
  stock,
  officeStock,
  regionStock,
  lockedStore,
  initialItems,
  initialNotes = "",
  draftId = "",
  managers,
  today = "",
  shipDay = "",
  canCreateClient = true,
  onlyTypes,
  owners,
}: {
  /**
   * Зав. складом, заявка клиенту из списка (17.12.2026): обязательное поле «Чья заявка» — на кого её повесить. Список —
   * те, кто ведёт клиентов этой формы; выбрать можно только того, кто ведёт выбранного клиента (сервер проверяет то же).
   */
  owners?: { email: string; name: string }[];
  /** Какие цветы можно добавить в заявку; не задано — все. */
  onlyTypes?: string[];
  /** Можно ли завести нового клиента прямо из формы. У зав. складом — нет: её клиенты назначены списком. */
  canCreateClient?: boolean;
  varieties: Record<string, string[]>;
  /** Действующий прайс: «цветок|сорт|градация» → цена. */
  prices?: Record<string, number>;
  /** Клиентская база: заявка заводится только на клиента из неё. */
  clients?: ClientOption[];
  /**
   * Кому и на какой день — если человек пришёл сюда из списка, где это уже
   * выбрано. Так менеджер розницы жмёт «оформить» напротив магазина и сразу
   * вводит количество, а не выбирает заново то, на что уже нажал.
   */
  initialClient?: ClientOption | null;
  initialDeliveryDate?: string;
  /**
   * Показывать ли «Направление». Видит менеджер (он и знает, куда едет цветок),
   * РОП и администратор. У розницы и склада направления не бывает вовсе — там
   * перемещение внутри компании. Разрешение всё равно проверяется на сервере
   * (грабли 1.11).
   */
  showDirection?: boolean;
  /** Направление, с которым пришли из раздела «Регионы». */
  initialDirection?: string;
  /**
   * Остаток на складе: «цветок|сорт|градация» → штук.
   *
   * Менеджер обещает клиенту то, чего может не быть в холодильнике. Раньше
   * остаток был только на главной — то есть не в ту секунду, когда он нужен:
   * человек уже выбрал сорт и длину и вводит количество. Заявка на 800 роз
   * при 240 на складе — это не отказ клиенту, а разговор с ним на день позже,
   * когда цветок уже ждут. Запретом это не делается (срез приходит каждый
   * день, и продавать вперёд нормально) — поэтому цифра, а не запрет.
   */
  stock?: Record<string, number>;
  /**
   * Остаток подсклада «Офис». Есть — в форме появляется выбор склада (менеджер,
   * РОП, админ; `officeStore.ts`), и подсказка остатка берётся с выбранного.
   */
  officeStock?: Record<string, number>;
  /**
   * Остатки складов регионов (Астана — 02.11.2026, с 17.11.2026 — все города `REGION_STORES`): код склада → остаток.
   * Где что-то лежит — город появляется в выборе склада; клиенту из этого города склад подставляется сам, пока там
   * есть товар (решение владельца: любая заявка клиенту города — оттуда, пока есть товар).
   */
  regionStock?: Record<string, Record<string, number>>;
  /**
   * Склад закреплён: менеджер города продаёт только со склада своего города (22.11.2026, `newOrderStore`). Выбора склада
   * в форме нет, остаток у позиций — склада города, а чего там нет — заказывается на фуру.
   */
  lockedStore?: { code: string; label: string };
  /** Позиции из заказа WhatsApp (`waOrder.ts`) — менеджер проверяет и сохраняет. */
  initialItems?: DraftItem[];
  initialNotes?: string;
  /** Черновик из WhatsApp: после сохранения он помечается оформленным. */
  draftId?: string;
  /**
   * РОП: на кого записать заявку (продажи и бонус — этому менеджеру). Первым —
   * сам РОП. Подставляется менеджер карточки клиента, пока не выбрали руками.
   */
  managers?: { email: string; name: string }[];
  /** Сегодня по Алматы (от сервера) — для кнопок «Сегодня / Завтра / Послезавтра». */
  today?: string;
  /** Региональный менеджер (`managerProfile.ts`): ближайший день фуры — кнопкой первой. */
  shipDay?: string;
}) {
  const router = useRouter();
  const [client, setClient] = useState<ClientOption | null>(initialClient);
  const [clientPhone, setClientPhone] = useState(initialClient?.phone ?? "");
  const [deliveryDate, setDeliveryDate] = useState(initialDeliveryDate);
  const [notes, setNotes] = useState(initialNotes);
  const [direction, setDirection] = useState(
    initialDirection || directionForCity(initialClient?.city)
  );
  // Менял ли человек направление руками. Пока не менял — оно едет за клиентом:
  // выбрал клиента из Караганды, направление встало само. После ручной правки
  // подстановка замолкает, иначе она затирала бы осознанный выбор (возят и не
  // туда, где офис клиента).
  const [directionTouched, setDirectionTouched] = useState(Boolean(initialDirection));
  // Как клиент будет платить. Знает это только менеджер, а бухгалтеру нужно
  // заранее — просьба Юлии: «только менеджер знает вид оплаты». Подставляется
  // из карточки клиента («чем платит») и едет за клиентом, пока не тронули.
  const methodOf = (c: ClientOption | null) =>
    ORDER_PAYMENT_METHODS.includes(c?.paymentMethod ?? "") ? (c?.paymentMethod as string) : "";
  const [paymentMethod, setPaymentMethod] = useState(methodOf(initialClient));
  const [methodTouched, setMethodTouched] = useState(false);
  const [items, setItems] = useState<DraftItem[]>(
    initialItems && initialItems.length ? initialItems : [emptyItem(varieties, prices, onlyTypes)]
  );
  // «Согласовано с клиентом» — подтверждение сразу при оформлении. По живой
  // базе менеджер жал отдельную галочку в ту же минуту, то есть это был лишний
  // шаг на каждую заявку. Снять — если состав ещё обсуждается.
  const [confirmed, setConfirmed] = useState(true);
  // Склад отгрузки: основной или «Офис» (заказы после 12:00 — `officeStore.ts`).
  const regionsWithStock = REGION_STORES.filter((r) => Object.values(regionStock?.[r.code] ?? {}).some((q) => q > 0));
  const storeFor = (c: ClientOption | null) => {
    if (lockedStore) return lockedStore.code;
    const own = regionStoreForCity(c?.city);
    return own && regionsWithStock.some((r) => r.code === own) ? own : "";
  };
  const [store, setStore] = useState(storeFor(initialClient));
  const [storeTouched, setStoreTouched] = useState(false);
  const managerOf = (c: ClientOption | null) =>
    managers?.find((m) => m.email === (c?.managerEmail ?? "") && m !== managers[0])?.email ?? managers?.[0]?.email ?? "";
  const [assignTo, setAssignTo] = useState(managerOf(initialClient));
  const [assignTouched, setAssignTouched] = useState(false);
  // «Чья заявка» у зав. складом — не подставляется: она выбирает сама.
  const [ownerPick, setOwnerPick] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!client) return setError("Выберите клиента из базы или заведите нового");
    if (owners && !ownerPick) return setError("Выберите, на кого заявка, — поле «Чья заявка»");
    if (items.length === 0) return setError("Добавьте хотя бы одну позицию");
    for (const it of items) {
      if (!it.variety.trim()) return setError("У каждой позиции должен быть выбран сорт");
      if (!it.grade) return setError("Выберите длину (для роз) или категорию (для хризантем)");
      if (!it.quantity || Number(it.quantity) <= 0) return setError("Укажите количество для каждой позиции");
      if (!it.unitPrice || Number(it.unitPrice) < 0) return setError("Укажите цену для каждой позиции");
    }

    setSubmitting(true);
    try {
      const orderId = unwrapValue(await createOrderAction({
        clientId: client.clientId,
        // Имя записывается снимком: точка может переименоваться, а в старой
        // заявке должно остаться то, что было написано тогда.
        clientName: client.name,
        clientPhone: (clientPhone || client.phone).trim(),
        deliveryDate,
        notes,
        direction,
        paymentMethod,
        confirmed,
        store: lockedStore ? lockedStore.code : officeStock || regionsWithStock.length > 0 ? store : "",
        draftId: draftId || undefined,
        assignTo: owners ? ownerPick : managers ? assignTo : undefined,
        items: items.map((it) => ({
          flowerType: it.flowerType,
          variety: it.variety.trim(),
          grade: it.grade,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
        })),
      }));
      router.push(`/orders/${orderId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать заявку");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-4xl">
      <div className="card grid grid-cols-[minmax(0,1fr)] sm:grid-cols-2 gap-4">
        <div className="sm:col-span-2">
          <span className="label" id="order-client-label">Клиент *</span>
          <ClientPicker
            canCreate={canCreateClient}
            clients={clients}
            value={client}
            onChange={(next) => {
              setClient(next);
              if (!directionTouched) setDirection(directionForCity(next?.city));
              if (!methodTouched) setPaymentMethod(methodOf(next));
              if (!assignTouched) setAssignTo(managerOf(next));
              // Другой клиент — другой человек, который его ведёт: выбор «Чья заявка» начинается заново.
              if (owners) setOwnerPick("");
              if (!storeTouched) setStore(storeFor(next));
              // Телефон доставки — нового клиента, а не набранный для прежнего.
              setClientPhone(next?.phone ?? "");
            }}
          />
        </div>
        {owners && (
          <div>
            <label className="block">
              <span className="label">Чья заявка *</span>
              <select className="input" value={ownerPick} aria-required="true" onChange={(e) => setOwnerPick(e.target.value)}>
                <option value="">— выберите —</option>
                {owners
                  .filter((o) => !client || o.email === (client.managerEmail || "").toLowerCase())
                  .map((o) => (
                    <option key={o.email} value={o.email}>
                      {o.name}
                    </option>
                  ))}
              </select>
            </label>
            <p className="text-xs text-ink-muted mt-1">На неё вешается заявка: продажа — ей, вести клиента дальше будет она.</p>
          </div>
        )}
        {managers && (
          <div>
            <label className="block">
            <span className="label">Менеджер заявки</span>
            <select
              className="input"
              value={assignTo}
              onChange={(e) => {
                setAssignTo(e.target.value);
                setAssignTouched(true);
              }}
            >
              {managers.map((m) => (
                <option key={m.email} value={m.email}>
                  {m.name}
                </option>
              ))}
            </select>
            </label>
            <p className="text-xs text-ink-muted mt-1">Продажа и бонус — ему; вести заявку дальше будет он.</p>
          </div>
        )}
        <label className="block">
          <span className="label">Телефон для этой доставки</span>
          <PhoneInput
            placeholder={client?.phone || "Если отличается от карточки"}
            value={clientPhone}
            onChange={setClientPhone}
          />
        </label>
        <div>
          <label className="block">
          <span className="label">Дата доставки</span>
          <input
            type="date"
            className="input"
            value={deliveryDate}
            onChange={(e) => setDeliveryDate(e.target.value)}
          />
          </label>
          {today && (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {shipDay && (
                <button
                  type="button"
                  onClick={() => setDeliveryDate(shipDay)}
                  className={
                    deliveryDate === shipDay
                      ? "rounded-lg px-3 py-1 text-xs border border-accent bg-accent-soft text-accent font-medium"
                      : "rounded-lg px-3 py-1 text-xs border border-line-hairline text-ink-secondary hover:bg-surface-plane"
                  }
                >
                  Фура · {shipDay.slice(8, 10)}.{shipDay.slice(5, 7)}
                </button>
              )}
              {(["Сегодня", "Завтра", "Послезавтра"] as const).map((label, n) => {
                const day = addDaysToKey(today, n);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setDeliveryDate(day)}
                    className={
                      deliveryDate === day
                        ? "rounded-lg px-3 py-1 text-xs border border-accent bg-accent-soft text-accent font-medium"
                        : "rounded-lg px-3 py-1 text-xs border border-line-hairline text-ink-secondary hover:bg-surface-plane"
                    }
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {showDirection && (
          <div>
            <label className="block">
            <span className="label">Направление отгрузки</span>
            <select
              className="input"
              value={direction}
              onChange={(e) => {
                setDirection(e.target.value);
                setDirectionTouched(true);
              }}
            >
              <option value="">Алматы и округа</option>
              {SHIPMENT_DIRECTIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            </label>
            {client?.city && (
              <span className="block text-xs text-ink-muted mt-1">Город клиента — {client.city}</span>
            )}
          </div>
        )}
        {lockedStore && (
          <div>
            <span className="label">Склад</span>
            <div className="input bg-surface-plane text-ink-secondary cursor-default">{lockedStore.label}</div>
            <span className="block text-xs text-ink-muted mt-1">
              Продаёте со склада города. Чего там нет —{" "}
              <a href={`/region/${lockedStore.code}/truck/new`} className="text-accent hover:underline">
                закажите на фуру
              </a>
              .
            </span>
          </div>
        )}
        {!lockedStore && (officeStock || regionsWithStock.length > 0) && (
          <div>
            <label className="block">
            <span className="label">Склад</span>
            <select
              className="input"
              value={store}
              onChange={(e) => {
                setStore(e.target.value);
                setStoreTouched(true);
              }}
            >
              <option value="">Основной склад</option>
              {officeStock && <option value="office">Офис (после 12:00)</option>}
              {regionsWithStock.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label} (уже в городе)
                </option>
              ))}
            </select>
            </label>
          </div>
        )}
        <div>
          <label className="block">
          <span className="label">Вид оплаты</span>
          <select
            className="input"
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value);
              setMethodTouched(true);
            }}
          >
            <option value="">— не знаю —</option>
            {ORDER_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          </label>
        </div>
        <div className="sm:col-span-2">
          <label className="block">
          <span className="label">Комментарий</span>
          <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
      </div>

      <OrderItemsEditor
        onlyTypes={onlyTypes}
        varieties={varieties}
        prices={prices}
        items={items}
        onChange={setItems}
        stock={officeStock && store === "office" ? officeStock : regionStock?.[store] ?? stock}
      />

      {error && (
        <FormError>{error}</FormError>
      )}

      <div className="space-y-3">
        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <input
            id="order-confirmed"
            type="checkbox"
            className="w-5 h-5 accent-accent"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          Согласовано с клиентом — можно собирать
        </label>
        <button type="submit" disabled={submitting} className="btn-primary">
          {submitting ? "Сохранение…" : "Создать заявку"}
        </button>
      </div>
    </form>
  );
}
