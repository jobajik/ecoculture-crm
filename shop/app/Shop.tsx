"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WHATSAPP, boxes, cropOf, dayLabel, daysBetween, fetchCatalog, itemKey, money, sendOrder, stems, type Catalog, type CropKey, type OrderResult, type ShopItem } from "@/lib/api";
import type { SceneHit, SceneLine, ShopScene } from "./scene/scene";

type Cart = Record<string, number>;
type Step = "pick" | "order" | "review" | "go" | "done";

const CROPS: Record<CropKey, { name: string; bg: string; road: string; box: string }> = {
  r: { name: "Роза", bg: "#f4d06f", road: "#b98f35", box: "#f3a9b8" },
  a: { name: "Хризантема", bg: "#ee8d6d", road: "#ab5038", box: "#fff8ea" },
  e: { name: "Эустома", bg: "#b3c4ee", road: "#6f84bd", box: "#f5b9c4" },
};
const CROP_KEYS: CropKey[] = ["r", "a", "e"];

/** Решение владельца (13.12.2026): хризантема на сайте — только Altaj. Пустой список — показывать все сорта. */
const ONLY_VARIETIES: Partial<Record<CropKey, string[]>> = { a: ["Altaj"] };
/** Коробка для картинки там, где её размер не назван. */
const VISUAL_BOX = 200;

const CART_KEY = "ecoculture-shop-cart";
const FORM_KEY = "ecoculture-shop-contact";
const CITY_KEY = "ecoculture-shop-city";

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

/** Что показываем: разрешённые сорта; одна и та же позиция у двух хозяйств — та, которой больше. */
function shown(items: ShopItem[]): ShopItem[] {
  const best = new Map<string, ShopItem>();
  for (const i of items) {
    const crop = cropOf(i.flowerType);
    if (!crop) continue;
    const only = ONLY_VARIETIES[crop];
    if (only && !only.includes(i.variety)) continue;
    const key = `${crop}|${i.variety}|${i.grade}`;
    const old = best.get(key);
    if (!old || i.available > old.available) best.set(key, i);
  }
  return Array.from(best.values());
}
const boxesOf = (i: ShopItem, qty: number) => Math.ceil(qty / (i.box || VISUAL_BOX));

export default function Shop({ initial }: { initial: Catalog | null }) {
  const [city, setCity] = useState(initial?.city ?? "almaty");
  const [catalog, setCatalog] = useState<Catalog | null>(initial);
  const [loadError, setLoadError] = useState("");
  const [cart, setCart] = useState<Cart>({});
  const [crop, setCrop] = useState<CropKey>("a");
  const [picked, setPicked] = useState<Partial<Record<CropKey, { variety: string; grade: string }>>>({});
  const [step, setStep] = useState<Step>("pick");
  const [form, setForm] = useState({ name: "", shopName: "", phone: "", kaspiPhone: "", otherKaspi: false, receive: "pickup" as "pickup" | "delivery", address: "", date: "", note: "", website: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<OrderResult | null>(null);
  const [done, setDone] = useState<OrderResult | null>(null);
  const [sent, setSent] = useState(0);
  const [noGl, setNoGl] = useState(false);
  const [live, setLive] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panel = useRef<HTMLElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const scene = useRef<ShopScene | null>(null);
  const restored = useRef(false);

  useEffect(() => {
    setCart(readStore<Cart>(CART_KEY, {}));
    const saved = readStore<{ name?: string; shopName?: string; phone?: string }>(FORM_KEY, {});
    setForm((f) => ({ ...f, name: saved.name ?? "", shopName: saved.shopName ?? "", phone: saved.phone ?? "" }));
    setCity(readStore<string>(CITY_KEY, "almaty"));
    restored.current = true;
  }, []);
  useEffect(() => {
    if (restored.current) writeStore(CART_KEY, cart);
  }, [cart]);

  const asked = useRef("");
  const load = useCallback(async (code: string, quiet = false) => {
    asked.current = code;
    try {
      const next = await fetchCatalog(code, { cache: "no-store" });
      if (asked.current !== code) return; // пока ждали, выбрали другой город
      setCatalog(next);
      setLoadError("");
    } catch (err) {
      if (!quiet && asked.current === code) setLoadError(err instanceof Error ? err.message : "Наличие сейчас не загрузилось");
    }
  }, []);
  useEffect(() => {
    void load(city);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(city, true);
    }, 120_000);
    return () => window.clearInterval(timer);
  }, [city, load]);

  const here = catalog?.city === city;
  const items = useMemo(() => (here ? shown(catalog!.items) : []), [catalog, here]);
  const byKey = useMemo(() => new Map(items.map((i) => [itemKey(i), i])), [items]);
  const lines = useMemo(
    () =>
      Object.entries(cart)
        .map(([key, qty]) => ({ key, item: byKey.get(key), qty }))
        .filter((l): l is { key: string; item: ShopItem; qty: number } => !!l.item && l.qty > 0)
        .map((l) => ({ ...l, qty: Math.min(l.qty, l.item.available) })),
    [cart, byKey]
  );
  const total = lines.reduce((s, l) => s + l.qty * l.item.price, 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const boxCount = lines.reduce((s, l) => s + boxesOf(l.item, l.qty), 0);
  const gone = here ? Object.keys(cart).filter((k) => cart[k] > 0 && !byKey.has(k)).length : 0;

  // Выбранная позиция: культура → сорт → длина или категория.
  const ofCrop = items.filter((i) => cropOf(i.flowerType) === crop);
  // Первым — сорт, который и стоит в рядах на картинке.
  const varieties = Array.from(new Set(ofCrop.map((i) => i.variety))).sort((a, b) => Number(b === "Jumilia") - Number(a === "Jumilia"));
  const want = picked[crop];
  const variety = want && varieties.includes(want.variety) ? want.variety : varieties[0] ?? "";
  const grades = ofCrop.filter((i) => i.variety === variety);
  const item = grades.find((i) => i.grade === want?.grade) ?? grades[Math.min(2, grades.length - 1)];
  const qty = item ? lines.find((l) => l.key === itemKey(item))?.qty ?? 0 : 0;

  const discount = (catalog?.discounts ?? []).find((d) => cropOf(d.flowerType) === crop);
  const discountHit = (catalog?.discounts ?? []).some((d) => lines.filter((l) => cropOf(l.item.flowerType) === cropOf(d.flowerType)).reduce((s, l) => s + l.qty, 0) >= d.from);

  const change = (i: ShopItem, next: number) => {
    const snapped = Math.max(0, Math.min(i.available, Math.round(next / i.step) * i.step));
    setCart((c) => {
      const n = { ...c };
      if (snapped > 0) n[itemKey(i)] = snapped;
      else delete n[itemKey(i)];
      return n;
    });
  };

  /* ---- сцена ---- */
  const hit = useRef<(h: SceneHit) => void>(() => undefined);
  hit.current = (h) => {
    if (h.type === "plants") {
      if (step === "pick" && item && scene.current?.mode === "idle") change(item, qty + (item.box || item.step));
      return;
    }
    if (step !== "pick" && step !== "order") return;
    const l = lines.find((x) => x.key === h.key);
    if (l) change(l.item, (boxesOf(l.item, l.qty) - 1) * (l.item.box || VISUAL_BOX));
  };
  const resize = useCallback(() => {
    const s = scene.current;
    if (!s || !panel.current || !view.current) return;
    const w = window.innerWidth;
    if (w <= 860) {
      const st = document.body.dataset.step;
      s.size(w, view.current.clientHeight, { l: 0, r: 0, t: st === "order" || st === "review" ? 8 : 50, b: 6 });
    } else s.size(w, window.innerHeight, { l: panel.current.getBoundingClientRect().right - 10, r: 10, t: 40, b: 14 });
  }, []);
  const cropNow = useRef(crop);
  cropNow.current = crop;
  useEffect(() => {
    let off = false;
    void import("./scene/scene")
      .then(async ({ createScene }) => {
        if (off || !canvas.current || scene.current) return;
        const s = createScene(canvas.current, CROPS, { hit: (h) => hit.current(h) });
        scene.current = s;
        resize();
        await s.ready;
        s.crop(cropNow.current);
        s.start();
        setLive(true);
      })
      .catch((err) => {
        console.warn("scene:", err);
        setNoGl(true);
      });
    window.addEventListener("resize", resize);
    // На телефоне высота сцены зависит от панели под ней: другая культура — другая высота.
    const watch = new ResizeObserver(resize);
    if (view.current) watch.observe(view.current);
    return () => {
      off = true;
      watch.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [resize]);
  useEffect(() => {
    document.documentElement.style.setProperty("--bg", CROPS[crop].bg);
    if (live) scene.current?.crop(crop);
  }, [crop, live]);
  useEffect(() => {
    document.body.dataset.step = step;
    resize();
    panel.current?.querySelector(".scroll")?.scrollTo(0, 0);
  }, [step, resize]);

  // Коробки в кузове = строки заказа. Пачка в уже стоящую коробку — цветы летят в неё.
  const before = useRef<Record<string, { qty: number; boxes: number }>>({});
  useEffect(() => {
    if (!live || !scene.current || step === "go" || step === "done") return;
    if (!here) return; // город переключают: наличие ещё не пришло, коробки не трогаем
    const list: (SceneLine & { qty: number })[] = lines.map((l) => ({
      key: l.key,
      crop: cropOf(l.item.flowerType)!,
      label: `${l.item.variety} ${l.item.gradeLabel}`,
      boxes: boxesOf(l.item, l.qty),
      qty: l.qty,
    }));
    scene.current.sync(list);
    for (const l of list) {
      const b = before.current[l.key];
      if (b && b.boxes === l.boxes && l.qty > b.qty) scene.current.extra(l);
    }
    before.current = Object.fromEntries(list.map((l) => [l.key, { qty: l.qty, boxes: l.boxes }]));
  }, [lines, live, step, here]);

  /* ---- оформление ---- */
  const cityInfo = catalog?.cities.find((c) => c.code === city);
  const days = here && catalog ? daysBetween(catalog.minDate, catalog.maxDate) : [];
  const date = days.includes(form.date) ? form.date : days[0] ?? "";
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
  const to = (s: Step) => {
    setError("");
    setStep(s);
  };
  const check = async () => {
    setBusy(true);
    setError("");
    writeStore(FORM_KEY, { name: form.name, shopName: form.shopName, phone: form.phone });
    const res = await sendOrder({ ...body(), preview: true });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      void load(city, true);
      return;
    }
    setPreview(res);
    to("review");
  };
  const place = async () => {
    setBusy(true);
    setError("");
    const res = await sendOrder(body());
    setBusy(false);
    // Машина уезжает только когда сервер принял заказ.
    if (!res.ok || (!res.code && !res.manager)) {
      setError(res.message || "Заказ не оформился. Попробуйте ещё раз.");
      void load(city, true);
      return;
    }
    setDone(res);
    setSent(boxCount);
    to("go");
    const finish = () => {
      before.current = {};
      setCart({});
      setStep("done");
      void load(city, true);
    };
    if (scene.current && live) scene.current.depart(finish);
    else window.setTimeout(finish, 500);
  };
  const again = () => {
    scene.current?.arrive();
    setDone(null);
    setPreview(null);
    to("pick");
  };

  const wa = WHATSAPP ? `https://wa.me/${WHATSAPP}` : "";
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const summary = `${boxes(boxCount)}, ${stems(count)}`;
  const gradeName = (l: { flowerType: string; variety: string; grade: string }) => {
    const i = byKey.get(itemKey(l));
    const c = cropOf(l.flowerType);
    return `${c ? CROPS[c].name : ""} ${l.variety}, ${i ? i.gradeLabel : /^\d+$/.test(l.grade) ? `${l.grade} см` : l.grade}`;
  };
  const errorBox = error ? (
    <p className="err" role="alert">
      {error}
    </p>
  ) : null;

  return (
    <div className={live ? "app ready" : "app"}>
      <div className="logo">ecoculture</div>
      <div className="view" ref={view}>
        <canvas ref={canvas} aria-label="Теплица с выбранной культурой и машина, в которую грузятся коробки" />
        {noGl && <p className="nogl">Браузер не показывает 3D. Заказать всё равно можно.</p>}
      </div>
      {step === "pick" && catalog && (
        <label className="city">
          <select
            aria-label="Город получения"
            value={city}
            onChange={(e) => {
              writeStore(CITY_KEY, e.target.value);
              setCity(e.target.value);
            }}
          >
            {catalog.cities.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <section className="panel" ref={panel} aria-label="Заказ">
        {step === "pick" && (
          <>
            <div className="crops" role="group" aria-label="Культура">
              {CROP_KEYS.map((k) => (
                <button key={k} type="button" aria-pressed={k === crop} onClick={() => setCrop(k)}>
                  {CROPS[k].name}
                </button>
              ))}
            </div>
            <div className="mid">
              {loadError && !here ? (
                <div className="err" role="alert">
                  {loadError}{" "}
                  <button type="button" className="lnk" onClick={() => void load(city)}>
                    Загрузить ещё раз
                  </button>
                </div>
              ) : !here ? (
                <p>Загружаем наличие…</p>
              ) : !item ? (
                <p>
                  {CROPS[crop].name}: на складе ({cityInfo?.label}) сейчас нет. Выберите другую культуру или город.
                </p>
              ) : (
                <>
                  <div className={varieties.length > 1 ? "sorts" : "sorts one"} role="group" aria-label="Сорт">
                    {varieties.map((v) => {
                      const photo = ofCrop.find((i) => i.variety === v && i.photo)?.photo;
                      return (
                        <button key={v} type="button" aria-pressed={v === variety} onClick={() => setPicked((p) => ({ ...p, [crop]: { variety: v, grade: item.grade } }))}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {photo ? <img src={photo} alt="" loading="lazy" /> : null}
                          {v}
                        </button>
                      );
                    })}
                  </div>
                  <div className="chips" role="group" aria-label={crop === "a" ? "Категория" : "Длина"}>
                    {grades.map((g) => (
                      <button key={g.grade} type="button" aria-pressed={g === item} onClick={() => setPicked((p) => ({ ...p, [crop]: { variety, grade: g.grade } }))}>
                        {g.gradeLabel}
                      </button>
                    ))}
                  </div>
                  <div className="price">
                    <b>{money(item.price)}</b>
                    <span>за стебель, есть {stems(item.available)}</span>
                  </div>
                  <div className="adds" style={item.box ? undefined : { gridTemplateColumns: "1fr" }}>
                    {item.box > 0 && (
                      <div className="unit">
                        <button type="button" disabled={!qty} aria-label="Убрать коробку" onClick={() => change(item, qty - item.box)}>
                          −
                        </button>
                        <span>
                          <b>Коробка</b>
                          <small>{item.box} шт.</small>
                        </span>
                        <button type="button" className="pl" disabled={qty >= item.available} aria-label="Добавить коробку" onClick={() => change(item, qty + item.box)}>
                          +
                        </button>
                      </div>
                    )}
                    <div className="unit">
                      <button type="button" disabled={!qty} aria-label="Убрать пачку" onClick={() => change(item, qty - item.step)}>
                        −
                      </button>
                      <span>
                        <b>{item.pack ? "Пачка" : "Штуки"}</b>
                        <small>{item.step} шт.</small>
                      </span>
                      <button type="button" className="pl" disabled={qty >= item.available} aria-label="Добавить пачку" onClick={() => change(item, qty + item.step)}>
                        +
                      </button>
                    </div>
                  </div>
                  {discount && (
                    <p className="hint">
                      От {stems(discount.from)} индивидуальная скидка до {discount.upToPercent}%
                    </p>
                  )}
                </>
              )}
              {gone > 0 && <p className="hint">Часть заказа в этом городе сейчас не продаётся, она не посчитана.</p>}
            </div>
            <div className="bar">
              <div className="sum" aria-live="polite">
                {count ? (
                  <>
                    <b>{money(total)}</b>
                    <span>{summary}</span>
                  </>
                ) : (
                  <>
                    <b>Машина пустая</b>
                    <span>Добавьте коробку или нажмите на грядку</span>
                  </>
                )}
              </div>
              <button type="button" className="cta" disabled={!count} onClick={() => to("order")}>
                К оформлению
              </button>
            </div>
          </>
        )}

        {step === "order" && (
          <form
            className="fill"
            onSubmit={(e) => {
              e.preventDefault();
              void check();
            }}
          >
            <div className="scroll">
              <button type="button" className="lnk" onClick={() => to("pick")}>
                Назад к цветам
              </button>
              <h1>Ваш заказ</h1>
              <div>
                {lines.map((l) => (
                  <div className="ln" key={l.key}>
                    <span>
                      <b>{gradeName(l.item)}</b>
                      <small>
                        {boxes(boxesOf(l.item, l.qty))}, {stems(l.qty)}
                      </small>
                    </span>
                    <span className="r">
                      <b>{money(l.qty * l.item.price)}</b>
                      <button type="button" className="lnk" aria-label={`Убрать: ${gradeName(l.item)}`} onClick={() => change(l.item, 0)}>
                        убрать
                      </button>
                    </span>
                  </div>
                ))}
              </div>
              <label>
                Имя
                <input required autoComplete="name" value={form.name} onChange={(e) => set({ name: e.target.value })} />
              </label>
              <label>
                Магазин или компания, если есть
                <input autoComplete="organization" value={form.shopName} onChange={(e) => set({ shopName: e.target.value })} />
              </label>
              <label>
                Мобильный телефон
                <input required type="tel" autoComplete="tel" placeholder="+7 7__ ___ __ __" value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
              </label>
              <label className="tick">
                <input type="checkbox" checked={form.otherKaspi} onChange={(e) => set({ otherKaspi: e.target.checked })} />
                Kaspi на другом номере
              </label>
              {form.otherKaspi && (
                <label>
                  Номер Kaspi для счёта
                  <input required type="tel" placeholder="+7 7__ ___ __ __" value={form.kaspiPhone} onChange={(e) => set({ kaspiPhone: e.target.value })} />
                </label>
              )}
              <fieldset>
                <legend>Получение, {cityInfo?.label}</legend>
                <div className="chips">
                  <button type="button" aria-pressed={form.receive === "pickup"} onClick={() => set({ receive: "pickup" })}>
                    Заберу со склада
                  </button>
                  <button type="button" aria-pressed={form.receive === "delivery"} onClick={() => set({ receive: "delivery" })}>
                    Доставка по городу
                  </button>
                </div>
                {form.receive === "delivery" ? (
                  <>
                    <label>
                      Адрес доставки
                      <input required autoComplete="street-address" value={form.address} onChange={(e) => set({ address: e.target.value })} />
                    </label>
                    <p>Стоимость и время доставки подтвердит менеджер.</p>
                  </>
                ) : (
                  <p>{cityInfo?.pickup}</p>
                )}
              </fieldset>
              <label>
                День получения
                <select value={date} onChange={(e) => set({ date: e.target.value })}>
                  {days.map((d) => (
                    <option key={d} value={d}>
                      {dayLabel(d, catalog?.today ?? d)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Пожелания
                <textarea rows={2} value={form.note} onChange={(e) => set({ note: e.target.value })} />
              </label>
              {/* Поле-ловушка для скриптов: человек его не видит. */}
              <input className="trap" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => set({ website: e.target.value })} />
            </div>
            {errorBox}
            <div className="bar">
              <div className="sum">
                <b>{money(total)}</b>
                <span>{summary}</span>
              </div>
              <button type="submit" className="cta" disabled={busy || !count}>
                {busy ? "Проверяем склад…" : "Проверить заказ"}
              </button>
            </div>
          </form>
        )}

        {step === "review" && preview && (
          <div className="fill">
            <div className="scroll">
              <button type="button" className="lnk" onClick={() => to("order")}>
                Изменить данные
              </button>
              <h1>Проверьте заказ</h1>
              <div>
                {(preview.items ?? []).map((l) => (
                  <div className="ln" key={itemKey(l)}>
                    <span>
                      <b>{gradeName(l)}</b>
                      <small>
                        {stems(l.quantity)} по {money(l.unitPrice)}
                      </small>
                    </span>
                    <span className="r">
                      <b>{money(l.quantity * l.unitPrice)}</b>
                    </span>
                  </div>
                ))}
              </div>
              <p>
                {form.receive === "delivery" ? `Доставка: ${cityInfo?.label}, ${form.address}` : `Самовывоз: ${cityInfo?.label}, ${cityInfo?.pickup}`}. День: {dayLabel(preview.deliveryDate ?? date, catalog?.today ?? date)}.
              </p>
              <p>
                {preview.manager || discountHit
                  ? "На такой объём действует скидка. Менеджер посчитает цену и напишет вам в WhatsApp, счёт придёт после этого."
                  : (preview.parts ?? []).length > 1
                    ? `Придёт ${preview.parts!.length} счёта Kaspi: ${preview.parts!.map((p) => `${p.farmLabel} на ${money(p.amount)}`).join(", ")}. Заказ собираем после оплаты.`
                    : `Счёт Kaspi придёт на номер ${form.otherKaspi ? form.kaspiPhone : form.phone}. Заказ собираем после оплаты.`}
              </p>
              {catalog && !catalog.ordersOpen && (
                <p className="err">
                  Приём заказов на сайте пока не открыт. {wa ? <a href={wa}>Напишите нам в WhatsApp</a> : "Оформить можно у менеджера."}
                </p>
              )}
            </div>
            {errorBox}
            <div className="bar">
              <div className="sum">
                <b>{money(preview.total ?? 0)}</b>
                <span>{summary}</span>
              </div>
              <button type="button" className="cta" disabled={busy || !catalog?.ordersOpen} onClick={() => void place()}>
                {busy ? "Оформляем…" : preview.manager ? "Отправить заказ" : "Получить счёт"}
              </button>
            </div>
          </div>
        )}

        {step === "go" && (
          <div className="done" role="status">
            <h1>Закрываем кузов</h1>
            <p>В машине {boxes(sent)}.</p>
          </div>
        )}

        {step === "done" && done && (
          <div className="done" role="status">
            <h1>{done.code ? `Заказ №${done.code} принят` : "Заказ у менеджера"}</h1>
            {done.message && <p>{done.message}</p>}
            {done.code && (
              <ul>
                {(done.invoices ?? []).map((i) => (
                  <li key={i.farmLabel}>
                    {i.result === "sent"
                      ? `Счёт Kaspi на ${money(i.amount)} (${i.farmLabel}) отправлен на ${i.phone}. Откройте Kaspi и оплатите.`
                      : `Счёт на ${money(i.amount)} (${i.farmLabel}) выставит менеджер и напишет вам в WhatsApp.`}
                  </li>
                ))}
                <li>После оплаты соберём заказ: {dayLabel(done.deliveryDate ?? date, catalog?.today ?? date)}.</li>
                <li>{form.receive === "delivery" ? "Время и стоимость доставки подтвердит менеджер." : `Забрать: ${cityInfo?.label}, ${cityInfo?.pickup}. Назовите номер заказа.`}</li>
              </ul>
            )}
            <button type="button" className="cta" onClick={again}>
              Новый заказ
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
