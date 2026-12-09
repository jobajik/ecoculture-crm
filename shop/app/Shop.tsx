"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WHATSAPP, dayLabel, daysBetween, fetchCatalog, itemKey, money, sendOrder, stems, type Catalog, type OrderResult, type ShopItem } from "@/lib/api";

type Cart = Record<string, number>;
type View = "catalog" | "checkout" | "review" | "done";
type Receive = "pickup" | "delivery";

const CART_KEY = "ecoculture-shop-cart";
const FORM_KEY = "ecoculture-shop-contact";

function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* хранилище недоступно: корзина живёт до закрытия страницы */
  }
}

const timeOf = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
};

export default function Shop({ initial }: { initial: Catalog | null }) {
  const [city, setCity] = useState(initial?.city ?? "almaty");
  const [catalog, setCatalog] = useState<Catalog | null>(initial);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(!initial);
  const [cart, setCart] = useState<Cart>({});
  const [view, setView] = useState<View>("catalog");
  const [form, setForm] = useState({ name: "", shopName: "", phone: "", kaspiPhone: "", otherKaspi: false, receive: "pickup" as Receive, address: "", date: "", note: "", website: "" });
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<OrderResult | null>(null);
  const [done, setDone] = useState<OrderResult | null>(null);
  const ready = useRef(false);
  const topRef = useRef<HTMLDivElement>(null);

  // Корзина и контакты переживают обновление страницы.
  useEffect(() => {
    setCart(readStore<Cart>(CART_KEY, {}));
    const saved = readStore<Partial<typeof form>>(FORM_KEY, {});
    setForm((f) => ({ ...f, name: saved.name ?? "", shopName: saved.shopName ?? "", phone: saved.phone ?? "" }));
    ready.current = true;
  }, []);
  useEffect(() => {
    if (ready.current) writeStore(CART_KEY, cart);
  }, [cart]);

  const load = useCallback(async (code: string, quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const next = await fetchCatalog(code, { cache: "no-store" });
      setCatalog(next);
      setLoadError("");
    } catch (err) {
      if (!quiet) setLoadError(err instanceof Error ? err.message : "Наличие сейчас не загрузилось");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (catalog?.city !== city) void load(city);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(city, true);
    }, 120_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, load]);

  const items = useMemo(() => (catalog?.city === city ? catalog.items : []), [catalog, city]);
  const byKey = useMemo(() => new Map(items.map((i) => [itemKey(i), i])), [items]);

  // Строки заказа: только то, что есть на витрине этого города, не больше остатка.
  const lines = useMemo(
    () =>
      Object.entries(cart)
        .map(([key, qty]) => ({ item: byKey.get(key), qty }))
        .filter((l): l is { item: ShopItem; qty: number } => !!l.item && l.qty > 0)
        .map((l) => ({ item: l.item, qty: Math.min(l.qty, l.item.available) })),
    [cart, byKey]
  );
  const total = lines.reduce((s, l) => s + l.qty * l.item.price, 0);
  const totalStems = lines.reduce((s, l) => s + l.qty, 0);
  // Чего из корзины на витрине уже нет (раскупили или другой город).
  const gone = catalog?.city === city && !loading ? Object.keys(cart).filter((k) => cart[k] > 0 && !byKey.has(k)).length : 0;

  const setQty = (item: ShopItem, raw: number) => {
    const snapped = Math.max(0, Math.min(item.available, Math.round((Number.isFinite(raw) ? raw : 0) / item.step) * item.step));
    setCart((c) => {
      const next = { ...c };
      if (snapped > 0) next[itemKey(item)] = snapped;
      else delete next[itemKey(item)];
      return next;
    });
  };

  const groups = useMemo(() => {
    const flowers = new Map<string, { flower: string; varieties: Map<string, ShopItem[]> }>();
    for (const i of items) {
      const g = flowers.get(i.flowerType) ?? { flower: i.flower, varieties: new Map<string, ShopItem[]>() };
      g.varieties.set(i.variety, [...(g.varieties.get(i.variety) ?? []), i]);
      flowers.set(i.flowerType, g);
    }
    return Array.from(flowers, ([flowerType, g]) => ({ flowerType, flower: g.flower, varieties: Array.from(g.varieties, ([variety, list]) => ({ variety, list })) }));
  }, [items]);

  const cityInfo = catalog?.cities.find((c) => c.code === city);
  const days = catalog && catalog.city === city ? daysBetween(catalog.minDate, catalog.maxDate) : [];
  const date = days.includes(form.date) ? form.date : days[0] ?? "";

  const go = (next: View) => {
    setView(next);
    setFormError("");
    topRef.current?.scrollIntoView({ block: "start" });
  };

  const body = () => ({
    city,
    items: lines.map((l) => ({ flowerType: l.item.flowerType, variety: l.item.variety, grade: l.item.grade, quantity: l.qty })),
    name: form.name,
    shopName: form.shopName,
    phone: form.phone,
    kaspiPhone: form.otherKaspi ? form.kaspiPhone : "",
    receive: form.receive,
    address: form.receive === "delivery" ? form.address : "",
    date,
    note: form.note,
    website: form.website,
  });

  const check = async () => {
    setBusy(true);
    setFormError("");
    writeStore(FORM_KEY, { name: form.name, shopName: form.shopName, phone: form.phone });
    const res = await sendOrder({ ...body(), preview: true });
    setBusy(false);
    if (!res.ok) {
      setFormError(res.message);
      void load(city, true);
      return;
    }
    setPreview(res);
    go("review");
  };

  const place = async () => {
    setBusy(true);
    setFormError("");
    const res = await sendOrder(body());
    setBusy(false);
    if (!res.ok || !res.code) {
      setFormError(res.message || "Заказ не оформился. Попробуйте ещё раз.");
      void load(city, true);
      return;
    }
    setDone(res);
    setCart({});
    void load(city, true);
    go("done");
  };

  const wa = WHATSAPP ? `https://wa.me/${WHATSAPP}` : "";
  const nameOf = (l: { flowerType: string; variety: string; grade: string }) => {
    const it = byKey.get(itemKey(l));
    return it ? `${it.flower} ${it.variety}, ${it.gradeLabel}` : `${l.variety}, ${l.grade}`;
  };

  return (
    <div className="page" ref={topRef}>
      <header className="top">
        <a className="brand" href="/" aria-label="Ecoculture, на главную">
          <span className="brand-name">Ecoculture</span>
          <span className="brand-sub">срезка оптом с теплицы</span>
        </a>
        <div className="top-right">
          {catalog && (
            <div className="cities" role="group" aria-label="Город получения">
              {catalog.cities.map((c) => (
                <button key={c.code} type="button" className={c.code === city ? "city on" : "city"} aria-pressed={c.code === city} disabled={view !== "catalog"} onClick={() => setCity(c.code)}>
                  {c.label}
                </button>
              ))}
            </div>
          )}
          {wa && (
            <a className="wa" href={wa} target="_blank" rel="noreferrer">
              Написать в WhatsApp
            </a>
          )}
        </div>
      </header>

      {view === "catalog" && (
        <main className="layout">
          <section className="board">
            <div className="lead">
              <h1>Что срезано и лежит на складе сейчас</h1>
              <p>
                Розы, хризантемы и эустома от производителя. Наличие и цены приходят из складского учёта теплицы
                {catalog && catalog.city === city && timeOf(catalog.updatedAt) ? `, обновлено в ${timeOf(catalog.updatedAt)}` : ""}. Продаём пачками, счёт выставляем в Kaspi.
              </p>
            </div>

            {loading && <p className="state">Загружаем наличие…</p>}
            {!loading && loadError && (
              <div className="state" role="alert">
                <p>{loadError}</p>
                <button type="button" className="btn ghost" onClick={() => void load(city)}>
                  Загрузить ещё раз
                </button>
              </div>
            )}
            {!loading && !loadError && items.length === 0 && (
              <p className="state">На складе города {cityInfo?.label ?? ""} сейчас нет цветка в продаже. Загляните позже или выберите другой город.</p>
            )}

            {groups.length > 1 && (
              <nav className="jump" aria-label="Цветы">
                {groups.map((g) => (
                  <a key={g.flowerType} href={`#${g.flowerType}`}>
                    {g.flower}
                    <span>{g.varieties.length}</span>
                  </a>
                ))}
              </nav>
            )}

            {groups.map((g) => (
              <section key={g.flowerType} id={g.flowerType} className="flower">
                <h2>{g.flower}</h2>
                {g.varieties.map((v) => (
                  <article key={v.variety} className="variety">
                    <div className="variety-head">
                      {v.list.find((i) => i.photo) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="photo" src={v.list.find((i) => i.photo)!.photo} alt={`${g.flower} ${v.variety}`} loading="lazy" />
                      ) : null}
                      <div>
                        <h3>{v.variety}</h3>
                        <p className="muted">{v.list[0].pack ? `пачка ${v.list[0].pack} шт.` : `шаг ${v.list[0].step} шт.`}</p>
                      </div>
                    </div>
                    <ul className="grades">
                      {v.list.map((i) => {
                        const qty = Math.min(cart[itemKey(i)] ?? 0, i.available);
                        return (
                          <li key={i.grade} className={qty > 0 ? "grade picked" : "grade"}>
                            <span className="grade-name">{i.gradeLabel}</span>
                            <span className="grade-price">{money(i.price)}</span>
                            <span className="grade-left">есть {stems(i.available)}</span>
                            <span className="stepper">
                              <button type="button" aria-label={`Убрать ${i.step} шт.: ${v.variety}, ${i.gradeLabel}`} disabled={qty === 0} onClick={() => setQty(i, qty - i.step)}>
                                −
                              </button>
                              <input
                                inputMode="numeric"
                                aria-label={`Количество: ${v.variety}, ${i.gradeLabel}`}
                                value={qty === 0 ? "" : String(qty)}
                                placeholder="0"
                                onChange={(e) => setCart((c) => ({ ...c, [itemKey(i)]: Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0) }))}
                                onBlur={(e) => setQty(i, Number(e.target.value.replace(/\D/g, "")) || 0)}
                              />
                              <button type="button" aria-label={`Добавить ${i.step} шт.: ${v.variety}, ${i.gradeLabel}`} disabled={qty >= i.available} onClick={() => setQty(i, qty + i.step)}>
                                +
                              </button>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </article>
                ))}
              </section>
            ))}
          </section>

          <aside className="order" aria-label="Ваш заказ">
            <h2>Ваш заказ</h2>
            {lines.length === 0 ? (
              <p className="muted">Добавьте позиции кнопкой «+» рядом с нужной длиной или категорией.</p>
            ) : (
              <>
                <ul className="order-lines">
                  {lines.map((l) => (
                    <li key={itemKey(l.item)}>
                      <span>
                        {l.item.variety}, {l.item.gradeLabel}
                        <small>
                          {stems(l.qty)} × {money(l.item.price)}
                        </small>
                      </span>
                      <b>{money(l.qty * l.item.price)}</b>
                      <button type="button" className="x" aria-label={`Убрать из заказа: ${l.item.variety}, ${l.item.gradeLabel}`} onClick={() => setQty(l.item, 0)}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="order-total">
                  <span>{stems(totalStems)}</span>
                  <b>{money(total)}</b>
                </p>
              </>
            )}
            {gone > 0 && <p className="note">Часть прежнего заказа в этом городе сейчас не продаётся, она не посчитана.</p>}
            <button type="button" className="btn" disabled={lines.length === 0} onClick={() => go("checkout")}>
              Перейти к оформлению
            </button>
            <p className="muted small">Получение: {cityInfo ? `самовывоз (${cityInfo.label}, ${cityInfo.pickup}) или доставка по городу.` : "самовывоз или доставка по городу."}</p>
          </aside>

          {lines.length > 0 && (
            <div className="bar">
              <span>
                {stems(totalStems)}
                <b>{money(total)}</b>
              </span>
              <button type="button" className="btn" onClick={() => go("checkout")}>
                Оформить
              </button>
            </div>
          )}
        </main>
      )}

      {view === "checkout" && (
        <main className="narrow">
          <button type="button" className="back" onClick={() => go("catalog")}>
            Назад к наличию
          </button>
          <h1>Оформление заказа</h1>
          <p className="muted">
            {stems(totalStems)} на {money(total)}, город {cityInfo?.label}. Итог пересчитает сервер по складу на эту минуту.
          </p>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void check();
            }}
          >
            <label>
              <span>Как к вам обращаться *</span>
              <input required autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              <span>Название магазина или компании</span>
              <input autoComplete="organization" value={form.shopName} onChange={(e) => setForm({ ...form, shopName: e.target.value })} />
            </label>
            <label>
              <span>Мобильный телефон (WhatsApp) *</span>
              <input required type="tel" inputMode="tel" autoComplete="tel" placeholder="+7 7__ ___ __ __" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <small>На этот номер придёт счёт Kaspi и сообщение об оплате.</small>
            </label>
            <label className="check">
              <input type="checkbox" checked={form.otherKaspi} onChange={(e) => setForm({ ...form, otherKaspi: e.target.checked })} />
              <span>Kaspi привязан к другому номеру</span>
            </label>
            {form.otherKaspi && (
              <label>
                <span>Номер Kaspi для счёта *</span>
                <input required type="tel" inputMode="tel" placeholder="+7 7__ ___ __ __" value={form.kaspiPhone} onChange={(e) => setForm({ ...form, kaspiPhone: e.target.value })} />
              </label>
            )}

            <fieldset>
              <legend>Как получите</legend>
              <label className="radio">
                <input type="radio" name="receive" checked={form.receive === "pickup"} onChange={() => setForm({ ...form, receive: "pickup" })} />
                <span>
                  Самовывоз со склада
                  <small>
                    {cityInfo?.label}, {cityInfo?.pickup}
                  </small>
                </span>
              </label>
              <label className="radio">
                <input type="radio" name="receive" checked={form.receive === "delivery"} onChange={() => setForm({ ...form, receive: "delivery" })} />
                <span>
                  Доставка по городу {cityInfo?.label}
                  <small>Время и стоимость доставки подтвердит менеджер после заказа.</small>
                </span>
              </label>
            </fieldset>
            {form.receive === "delivery" && (
              <label>
                <span>Адрес доставки *</span>
                <input required autoComplete="street-address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </label>
            )}
            <label>
              <span>День получения *</span>
              <select value={date} onChange={(e) => setForm({ ...form, date: e.target.value })}>
                {days.map((d) => (
                  <option key={d} value={d}>
                    {dayLabel(d, catalog?.today ?? d)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Пожелания к заказу</span>
              <textarea rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </label>
            {/* Поле-ловушка для скриптов: человек его не видит. */}
            <input className="trap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            {formError && (
              <p className="error" role="alert">
                {formError}
              </p>
            )}
            <button type="submit" className="btn" disabled={busy || lines.length === 0}>
              {busy ? "Проверяем склад…" : "Проверить заказ"}
            </button>
          </form>
        </main>
      )}

      {view === "review" && preview && (
        <main className="narrow">
          <button type="button" className="back" onClick={() => go("checkout")}>
            Изменить данные
          </button>
          <h1>Проверьте заказ</h1>
          <ul className="review">
            {(preview.items ?? []).map((l) => (
              <li key={itemKey(l)}>
                <span>
                  {nameOf(l)}
                  <small>
                    {stems(l.quantity)} × {money(l.unitPrice)}
                  </small>
                </span>
                <b>{money(l.quantity * l.unitPrice)}</b>
              </li>
            ))}
          </ul>
          <p className="order-total big">
            <span>Итого</span>
            <b>{money(preview.total ?? 0)}</b>
          </p>
          <dl className="facts">
            <div>
              <dt>Получение</dt>
              <dd>{form.receive === "delivery" ? `Доставка: ${cityInfo?.label}, ${form.address}` : `Самовывоз: ${cityInfo?.label}, ${cityInfo?.pickup}`}</dd>
            </div>
            <div>
              <dt>День</dt>
              <dd>{dayLabel(preview.deliveryDate ?? date, catalog?.today ?? date)}</dd>
            </div>
            <div>
              <dt>Оплата</dt>
              <dd>
                {(preview.parts ?? []).length > 1
                  ? `Придёт ${preview.parts!.length} счёта Kaspi: ${preview.parts!.map((p) => `${p.farmLabel} на ${money(p.amount)}`).join(", ")}.`
                  : `Счёт Kaspi${preview.parts?.[0]?.farmLabel ? ` от ${preview.parts[0].farmLabel}` : ""} придёт на номер ${form.otherKaspi ? form.kaspiPhone : form.phone}.`}{" "}
                Заказ собираем после оплаты.
              </dd>
            </div>
          </dl>
          {catalog && !catalog.ordersOpen && <p className="note">Приём заказов на сайте пока не открыт. Расчёт верный, оформить заказ можно через менеджера{wa ? " в WhatsApp" : ""}.</p>}
          {formError && (
            <p className="error" role="alert">
              {formError}
            </p>
          )}
          <button type="button" className="btn" disabled={busy || (catalog ? !catalog.ordersOpen : false)} onClick={() => void place()}>
            {busy ? "Оформляем…" : "Оформить заказ и получить счёт"}
          </button>
        </main>
      )}

      {view === "done" && done && (
        <main className="narrow">
          <h1>Заказ №{done.code} принят</h1>
          {done.message && <p>{done.message}</p>}
          <ul className="review">
            {(done.items ?? []).map((l) => (
              <li key={itemKey(l)}>
                <span>
                  {l.variety}, {/^\d+$/.test(l.grade) ? `${l.grade} см` : l.grade}
                  <small>
                    {stems(l.quantity)} × {money(l.unitPrice)}
                  </small>
                </span>
                <b>{money(l.quantity * l.unitPrice)}</b>
              </li>
            ))}
          </ul>
          <p className="order-total big">
            <span>Итого</span>
            <b>{money(done.total ?? 0)}</b>
          </p>
          <ul className="steps">
            {(done.invoices ?? []).map((i) => (
              <li key={i.farmLabel}>
                {i.result === "sent"
                  ? `Счёт Kaspi от ${i.farmLabel} на ${money(i.amount)} отправлен на номер ${i.phone}. Откройте приложение Kaspi и оплатите его.`
                  : `Счёт от ${i.farmLabel} на ${money(i.amount)} выставит менеджер и напишет вам в WhatsApp.`}
              </li>
            ))}
            <li>После оплаты склад соберёт заказ к выбранному дню: {dayLabel(done.deliveryDate ?? date, catalog?.today ?? date)}.</li>
            <li>{form.receive === "delivery" ? "Время и стоимость доставки подтвердит менеджер." : `Забрать заказ: ${cityInfo?.label}, ${cityInfo?.pickup}. Назовите номер заказа.`}</li>
          </ul>
          <button type="button" className="btn ghost" onClick={() => go("catalog")}>
            Вернуться к наличию
          </button>
        </main>
      )}

      <footer className="foot">
        <p>Ecoculture. Мы производим радость.</p>
        <p className="muted">Розы, хризантемы и эустома выращены в Казахстане. Цены указаны за стебель, в тенге.</p>
      </footer>
    </div>
  );
}
