"use client";

import { PhoneInput } from "@/components/PhoneInput";
import { useEffect, useMemo, useState, useTransition } from "react";
import Pager, { pageSlice } from "@/components/Pager";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { createBroadcastAction, sendTestAction, uploadFilePartAction } from "@/app/clients/broadcasts/actions";
import { unwrapValue } from "@/lib/actionResult";
import { OPT_OUT_LINE, greetingName, personalize, type AudienceRow } from "@/lib/broadcast";
import { LEAD_STAGES } from "@/lib/leads";
import { FLOWER_TYPE_LABELS } from "@/lib/constants";
import { fillPrices, insertTag, priceTagOptions } from "@/lib/broadcastPrices";
import { readAsDataUrl, shrinkImage } from "@/lib/imageShrink";
import { CATALOG_FILE, ROTATION_FILE, isSpecialFile, specialFileLabel } from "@/lib/botPhotos";
import { FormError } from "@/components/FormError";
import { FormDone } from "@/components/FormDone";

/**
 * Новая рассылка: кому (клиенты, лиды, фильтры, галочки), что (текст с {имя},
 * картинка или PDF), проверка на свой номер — и создание. Отправка начинается
 * на странице рассылки, отдельной кнопкой.
 */

type Row = Pick<
  AudienceRow,
  "kind" | "refId" | "name" | "contactPerson" | "city" | "managerEmail" | "clientType" | "stage" | "campaign" | "segment" | "daysSinceOrder" | "flowers" | "waPhone" | "excluded"
> & { dead?: string };

const ORDER_FILTERS = [
  { key: "", label: "любые" },
  { key: "14", label: "не заказывали 2+ недели" },
  { key: "30", label: "не заказывали 30+ дней" },
  { key: "60", label: "не заказывали 60+ дней" },
  { key: "never", label: "ни разу не заказывали" },
];

const BOUGHT_FILTERS = [
  { key: "", label: "любой цветок" },
  { key: "rose", label: "брали розу" },
  { key: "chrysanthemum", label: "брали хризантему" },
  { key: "eustoma", label: "брали эустому" },
];

const FLOWER_ORDER = ["chrysanthemum", "rose", "eustoma"];

const PART_CHARS = 600_000;

export default function BroadcastComposer({
  rows,
  managers,
  names,
  cities,
  campaigns,
  segments,
  clientTypes,
  prices,
  photoCount,
  lines = [],
}: {
  rows: Row[];
  managers: { email: string; name: string }[];
  /** Имена всех сотрудников по почте — у клиента бывает менеджер, которого нет в списке выбора. */
  names: Record<string, string>;
  cities: string[];
  campaigns: string[];
  segments: string[];
  clientTypes: string[];
  /** Действующий клиентский прайс «цветок|сорт|длина» → цена — для предпросмотра меток {цены …}. */
  prices: Record<string, number>;
  /** Сколько фото включено в ротацию («Фото и каталог»). */
  photoCount: number;
  /**
   * С какого номера слать (16.10.2026): основной, Земфиры, номера менеджеров. `talkers` — последние 10 цифр
   * номеров, с кем этот номер уже переписывался: с номера менеджера слать лучше только им.
   */
  lines?: { code: string; label: string; talkers: string[] }[];
}) {
  const router = useRouter();
  const [useClients, setUseClients] = useState(true);
  const [useLeads, setUseLeads] = useState(false);
  const [city, setCity] = useState("");
  const [manager, setManager] = useState("");
  const [clientType, setClientType] = useState("");
  const [orders, setOrders] = useState("");
  const [bought, setBought] = useState("");
  const tagOptions = useMemo(() => priceTagOptions(prices), [prices]);
  const [stage, setStage] = useState("");
  const [campaign, setCampaign] = useState("");
  const [segment, setSegment] = useState("");
  const [search, setSearch] = useState("");
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const [line, setLine] = useState("");
  const [onlyTalkers, setOnlyTalkers] = useState(true);
  const [skipDead, setSkipDead] = useState(true);
  const talkers = useMemo(() => new Set(lines.find((l) => l.code === line)?.talkers ?? []), [lines, line]);

  const [title, setTitle] = useState("");
  const [text, setText] = useState("Здравствуйте, {имя}! ");
  const [withOptOut, setWithOptOut] = useState(true);
  const [file, setFile] = useState<{ id: string; name: string; mime: string } | null>(null);
  const [uploading, setUploading] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (r.kind === "client" && !useClients) return false;
      if (r.kind === "lead" && !useLeads) return false;
      if (city && r.city.trim().toLowerCase() !== city.toLowerCase()) return false;
      if (manager === "none" ? !!r.managerEmail : manager && r.managerEmail !== manager) return false;
      if (clientType && r.clientType !== clientType) return false;
      if (r.kind === "client" && bought && !r.flowers.includes(bought)) return false;
      if (r.kind === "client" && orders) {
        if (orders === "never" ? r.daysSinceOrder !== null : r.daysSinceOrder === null || r.daysSinceOrder < Number(orders)) return false;
      }
      if (r.kind === "lead") {
        if (stage && r.stage !== stage) return false;
        if (campaign && r.campaign !== campaign) return false;
        if (segment && r.segment !== segment) return false;
      }
      if (q && !`${r.name} ${r.contactPerson} ${r.waPhone} ${r.city}`.toLowerCase().includes(q)) return false;
      // С номера менеджера или Земфиры — только тем, кто с этим номером уже переписывался.
      if (line && onlyTalkers && !talkers.has(String(r.waPhone || "").replace(/\D/g, "").slice(-10))) return false;
      return true;
    });
  }, [rows, useClients, useLeads, city, manager, clientType, orders, bought, stage, campaign, segment, search, line, onlyTalkers, talkers]);

  const key = (r: Row) => `${r.kind}:${r.refId}`;
  // Почему человек не получит: общие причины, а при включённой галочке — ещё и группа «Мёртвые».
  const why = (r: Row) => r.excluded || (skipDead && r.dead ? `в «Мёртвых»: ${r.dead}` : "");
  const deadCount = filtered.filter((r) => !r.excluded && r.dead).length;
  const sendable = filtered.filter((r) => !why(r));
  const chosen = sendable.filter((r) => !unchecked.has(key(r)));
  const excludedCount = filtered.length - sendable.length;
  // Сначала те, кому уйдёт, — исключённые (нет мобильного, повтор) ниже.
  // `why` зависит только от `skipDead` — он и стоит в зависимостях.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ordered = useMemo(() => [...filtered].sort((a, b) => Number(!!why(a)) - Number(!!why(b))), [filtered, skipDead]);
  useEffect(() => setPage(0), [filtered]);
  const shown = pageSlice(ordered, page);
  const managerName = new Map([...Object.entries(names), ...managers.map((m) => [m.email, m.name] as [string, string])]);

  function toggle(r: Row) {
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (next.has(key(r))) next.delete(key(r));
      else next.add(key(r));
      return next;
    });
  }

  async function onFile(f: File | null) {
    setError(null);
    setFile(null);
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(f.type)) {
      setError("Можно картинку (JPG, PNG) или PDF");
      return;
    }
    try {
      setUploading("Готовлю файл…");
      const prepared = await shrinkImage(f);
      if (prepared.blob.size > 5 * 1024 * 1024) throw new Error("Файл больше 5 МБ — уменьшите");
      const base64 = (await readAsDataUrl(prepared.blob)).split(",")[1] || "";
      let fileId = "";
      let offset = 0;
      const parts = Math.ceil(base64.length / PART_CHARS);
      for (let i = 0; i < parts; i++) {
        setUploading(`Загружаю ${Math.round((i / parts) * 100)} %…`);
        const r = unwrapValue(
          await uploadFilePartAction({
            fileId,
            name: prepared.name,
            mime: prepared.mime,
            size: prepared.blob.size,
            partOffset: offset,
            data: base64.slice(i * PART_CHARS, (i + 1) * PART_CHARS),
          })
        );
        fileId = r.fileId;
        offset = r.nextOffset;
      }
      setFile({ id: fileId, name: prepared.name, mime: prepared.mime });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Файл не загрузился");
    } finally {
      setUploading("");
    }
  }

  function sendTest() {
    setError(null);
    setNote(null);
    startTransition(async () => {
      try {
        unwrapValue(await sendTestAction({ text, fileId: file?.id ?? "", fileName: file?.name ?? "", phone: testPhone, withOptOut }));
        setNote("Проверочное сообщение ушло — посмотрите, как оно выглядит в WhatsApp.");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не отправилось");
      }
    });
  }

  function create() {
    setError(null);
    setNote(null);
    const audience = [
      useClients && "клиенты",
      useLeads && "лиды",
      city && city,
      manager && (manager === "none" ? "без менеджера" : managerName.get(manager) ?? manager),
      clientType,
      orders && ORDER_FILTERS.find((o) => o.key === orders)?.label,
      stage && LEAD_STAGES.find((s) => s.key === stage)?.label,
      campaign,
      segment,
    ]
      .filter(Boolean)
      .join(" · ");
    startTransition(async () => {
      try {
        const r = unwrapValue(
          await createBroadcastAction({
            title,
            text,
            fileId: file?.id ?? "",
            fileName: file?.name ?? "",
            withOptOut,
            audience: line ? `${audience}${audience ? " · " : ""}с номера: ${lines.find((l) => l.code === line)?.label ?? line}` : audience,
            refs: chosen.map((c) => ({ kind: c.kind, refId: c.refId })),
            line,
            skipDead,
          })
        );
        router.push(`/clients/broadcasts/${r.broadcastId}`);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не получилось создать рассылку");
      }
    });
  }

  const sample = chosen[0] ?? sendable[0];
  const preview = personalize(fillPrices(text, prices), sample ? greetingName(sample.contactPerson, sample.name) : "Айгуль", withOptOut);
  const select = "input !w-auto !py-1.5 text-sm";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_440px] items-start">
      <section className="card !p-0 overflow-hidden min-w-0">
        <div className="p-4 sm:p-5 space-y-4 border-b border-line-hairline">
        <h2 className="font-display text-lg font-bold">1. Кому</h2>
        {lines.length > 1 && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              <span className="text-ink-secondary">С какого номера:</span>
              <select className="input !py-1 !min-h-0 w-auto" value={line} onChange={(e) => setLine(e.target.value)}>
                {lines.map((l) => (
                  <option key={l.code || "main"} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            {line && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={onlyTalkers} onChange={(e) => setOnlyTalkers(e.target.checked)} />
                Только тем, кто уже переписывался с этим номером ({talkers.size})
              </label>
            )}
            {line && <span className="text-xs text-ink-muted">Темп осторожный: до 20 в час, 10:00–19:00; незнакомым — не больше 10 в день.</span>}
          </div>
        )}
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={useClients} onChange={(e) => setUseClients(e.target.checked)} />
            Клиенты из базы
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={useLeads} onChange={(e) => setUseLeads(e.target.checked)} />
            Лиды
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <select className={select} value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">Все города</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select className={select} value={manager} onChange={(e) => setManager(e.target.value)}>
            <option value="">Все менеджеры</option>
            <option value="none">Без менеджера</option>
            {managers.map((m) => (
              <option key={m.email} value={m.email}>
                {m.name}
              </option>
            ))}
          </select>
          <select className={select} value={clientType} onChange={(e) => setClientType(e.target.value)}>
            <option value="">Любой тип точки</option>
            {clientTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          {useClients && (
            <select className={select} value={bought} onChange={(e) => setBought(e.target.value)}>
              {BOUGHT_FILTERS.map((o) => (
                <option key={o.key} value={o.key}>
                  Клиенты: {o.label}
                </option>
              ))}
            </select>
          )}
          {useClients && (
            <select className={select} value={orders} onChange={(e) => setOrders(e.target.value)}>
              {ORDER_FILTERS.map((o) => (
                <option key={o.key} value={o.key}>
                  Клиенты: {o.label}
                </option>
              ))}
            </select>
          )}
          {useLeads && (
            <>
              <select className={select} value={stage} onChange={(e) => setStage(e.target.value)}>
                <option value="">Лиды: любая стадия</option>
                {LEAD_STAGES.filter((s) => s.key !== "lost").map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              {campaigns.length > 0 && (
                <select className={select} value={campaign} onChange={(e) => setCampaign(e.target.value)}>
                  <option value="">Любой обзвон</option>
                  {campaigns.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
              {segments.length > 0 && (
                <select className={select} value={segment} onChange={(e) => setSegment(e.target.value)}>
                  <option value="">Любая группа</option>
                  {segments.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
          <input className="input !w-56 !py-1.5 text-sm" placeholder="Поиск по имени, номеру" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        </div>

        <div className="text-sm px-4 sm:px-5 py-3 border-b border-line-hairline bg-surface-plane/60">
          <b className="text-lg font-display">{chosen.length}</b> получат сообщение
          {excludedCount > 0 && (
            <span className="text-ink-muted">
              {" "}· не пойдёт {excludedCount} (нет мобильного, отписались, повтор номера{skipDead && deadCount > 0 ? ", «мёртвые»" : ""})
            </span>
          )}
          {deadCount > 0 && (
            <label className="ml-3 inline-flex items-center gap-1.5 text-ink-muted">
              <input type="checkbox" checked={skipDead} onChange={(e) => setSkipDead(e.target.checked)} />
              не писать «мёртвым» ({deadCount})
            </label>
          )}
          {sendable.length > 0 && (
            <span className="ml-2 space-x-2">
              <button type="button" className="text-accent hover:underline" onClick={() => setUnchecked(new Set())}>
                отметить всех
              </button>
              <button
                type="button"
                className="text-accent hover:underline"
                onClick={() => setUnchecked(new Set(sendable.map(key)))}
              >
                снять всех
              </button>
            </span>
          )}
        </div>

        {filtered.length > 0 && (
          <div>
            <table className="w-full text-sm">
              <tbody>
                {shown.map((r) => (
                  <tr key={key(r)} className={clsx("border-b border-line-hairline last:border-0", why(r) && "text-ink-muted")}>
                    <td className="w-10 pl-4 pr-2 py-1.5">
                      <input type="checkbox" disabled={!!why(r)} checked={!why(r) && !unchecked.has(key(r))} onChange={() => toggle(r)} />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="truncate max-w-[260px]">{r.name || "Без имени"}</div>
                      <div className="text-xs text-ink-muted">
                        {r.kind === "client" ? "клиент" : "лид"}
                        {r.city && ` · ${r.city}`}
                        {r.managerEmail && ` · ${managerName.get(r.managerEmail) ?? r.managerEmail}`}
                      </div>
                    </td>
                    <td className="pl-2 pr-4 py-1.5 text-right tabular-nums whitespace-nowrap">
                      {why(r) ? <span className="text-xs">{why(r)}</span> : `+${r.waPhone}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager total={ordered.length} page={page} onPage={setPage} what="получателей" />
          </div>
        )}
      </section>

      <div className="space-y-5 min-w-0">
      <section className="card space-y-4">
        <h2 className="font-display text-lg font-bold">2. Сообщение</h2>
        <input className="input" placeholder="Название для себя: «Прайс на неделю», «Акция хризантема»" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="grid gap-4">
          <div className="space-y-2">
            <textarea className="input min-h-[160px]" value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <button type="button" className="btn-secondary !py-1" onClick={() => setText((t) => `${t}{имя}`)}>
                + {"{имя}"}
              </button>
              <span className="text-ink-muted">подставится имя клиента; нет имени — слово уберётся</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {tagOptions.length > 0 && (
                <select
                  className="input !w-auto !py-1.5 text-sm"
                  value=""
                  onChange={(e) => {
                    const tag = e.target.value;
                    if (tag) setText((t) => insertTag(t, tag));
                  }}
                >
                  <option value="">+ Вставить цены из прайса…</option>
                  {FLOWER_ORDER.filter((f) => tagOptions.some((o) => o.flower === f)).map((f) => (
                    <optgroup key={f} label={FLOWER_TYPE_LABELS[f]}>
                      {tagOptions
                        .filter((o) => o.flower === f)
                        .map((o) => (
                          <option key={o.tag} value={o.tag}>
                            {o.label}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              )}
              <span className="text-ink-muted">цены встанут из прайса на день создания рассылки</span>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={withOptOut} onChange={(e) => setWithOptOut(e.target.checked)} />
              Добавить в конце «{OPT_OUT_LINE}»
            </label>
            <div className="space-y-1 text-sm">
              <div className="label">Картинка или прайс (PDF), до 5 МБ</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={clsx("rounded-lg border px-3 py-1", file?.id === ROTATION_FILE ? "border-accent bg-accent-soft text-accent" : "border-line-strong")}
                  disabled={photoCount === 0}
                  title={photoCount === 0 ? "Сначала загрузите фото в «Фото и каталог»" : ""}
                  onClick={() => setFile({ id: ROTATION_FILE, name: "", mime: "image/jpeg" })}
                >
                  Фото из ротации{photoCount ? ` (${photoCount})` : ""}
                </button>
                <button
                  type="button"
                  className={clsx("rounded-lg border px-3 py-1", file?.id === CATALOG_FILE ? "border-accent bg-accent-soft text-accent" : "border-line-strong")}
                  onClick={() => setFile({ id: CATALOG_FILE, name: "", mime: "image/jpeg" })}
                >
                  Каталог JPEG
                </button>
              </div>
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
              {uploading && <div className="text-ink-muted">{uploading}</div>}
              {file && (
                <div className="text-status-good-ink">
                  Прикреплено: {isSpecialFile(file.id) ? specialFileLabel(file.id) : file.name}{" "}
                  <button type="button" className="text-ink-muted hover:underline" onClick={() => setFile(null)}>
                    убрать
                  </button>
                </div>
              )}
            </div>
          </div>
          <div>
            <div className="label">Так увидит клиент</div>
            <div className="rounded-xl bg-[#e5ddd5] p-4">
              {file && (
                <div className="mb-2 ml-auto w-fit max-w-[85%] rounded-lg bg-white px-3 py-2 text-sm shadow-sm">
                  {isSpecialFile(file.id) ? `[${specialFileLabel(file.id)}]` : file.mime.startsWith("image/") ? "[фото] " : "[PDF] "}
                  {isSpecialFile(file.id) ? "" : file.name}
                </div>
              )}
              <div className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-lg bg-[#dcf8c6] px-3 py-2 text-sm shadow-sm">
                {preview || "…"}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="font-display text-lg font-bold">3. Проверить и создать</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="label">Отправить пробное на свой номер</span>
            <PhoneInput className="input !w-56" value={testPhone} onChange={setTestPhone} />
          </label>
          <button type="button" className="btn-secondary" disabled={pending || !testPhone.trim()} onClick={sendTest}>
            Отправить пробное
          </button>
        </div>
        <p className="text-sm text-ink-secondary">
          Сообщения уходят по одному, с паузой 25–50 секунд, и не больше дневного предела — так WhatsApp реже
          блокирует номер. Отправка идёт, пока открыта страница рассылки.
        </p>
        {error && <FormError>{error}</FormError>}
        <FormDone inline className="block">{note}</FormDone>
        <button type="button" className="btn-primary" disabled={pending || !!uploading || chosen.length === 0} onClick={create}>
          {pending ? "Создаю…" : `Создать рассылку · ${chosen.length} получателей`}
        </button>
      </section>
      </div>
    </div>
  );
}
