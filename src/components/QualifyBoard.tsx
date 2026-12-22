"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { qualifyAction } from "@/app/clients/qualify/actions";
import { unwrapValue } from "@/lib/actionResult";
import { CLIENT_TYPES } from "@/lib/constants";
import { whatsappLink } from "@/lib/leads";
import { formatDay, formatMoment } from "@/lib/formatDate";
import { QUALIFY_FLOWERS, QUALIFY_MAX, QUALIFY_MORE, QUALIFY_NOT_OURS, QUALIFY_NO_ANSWER_MAX, QUALIFY_VERDICT_LABELS, QUALIFY_VOLUMES, addDays, defaultDate, type QualifyItem, type QualifyVerdict } from "@/lib/qualify";
import { FormError } from "./FormError";
import Icon from "./Icon";

function prettyPhone(phone: string): string {
  const d = (phone || "").replace(/\D/g, "");
  if (d.length === 11) return `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
  return phone;
}
function telHref(phone: string): string {
  const d = (phone || "").replace(/\D/g, "");
  if (d.length === 11) return `tel:+7${d.slice(1)}`;
  if (d.length === 10) return `tel:+7${d}`;
  return `tel:${phone}`;
}

const VERDICT_STYLE: Record<QualifyVerdict, string> = {
  fit: "border-status-good/40 bg-status-good/10 text-status-good-ink",
  later: "border-section-leads/30 bg-section-leads-soft text-section-leads",
  not_ours: "border-status-critical/30 bg-status-critical/5 text-status-critical-ink",
  no_answer: "border-status-warning/50 bg-status-warning/10 text-status-warning-ink",
};
const VERDICT_HINT: Record<QualifyVerdict, string> = {
  fit: "оптовик, работаем дальше",
  later: "подходит, но сейчас не берёт",
  not_ours: "убираем из работы",
  no_answer: "выдадим ещё раз завтра",
};
const DONE_DOT: Record<string, string> = { fit: "bg-status-good", later: "bg-accent", not_ours: "bg-status-critical", no_answer: "bg-status-warning" };

type Done = { verdict: string; label: string; took: boolean; clientId?: string };

const chip = (on: boolean) =>
  clsx(
    "min-h-[40px] rounded-lg border px-3 py-1.5 text-sm text-left leading-snug",
    on ? "border-accent bg-accent-soft text-accent font-medium" : "border-line-hairline bg-surface text-ink-primary hover:border-line-strong"
  );

/**
 * «Клиенты → Квалификация» — экран менеджера (11.12.2026, правила — `src/lib/qualify.ts`): слева список на сегодня,
 * справа человек — звонок, что о нём известно и анкета кнопками. После записи открывается следующий; список живёт
 * здесь, без перезагрузки страницы: каждое перечитывание — вся база из Google (грабли 1.17).
 */
/** `pool` — сотрудник квалификации с закреплённым пулом: клиентов на себя не записывает, «своих» и «ничьих» у него нет. */
export default function QualifyBoard({ items, today, count, daily, leftOwn, leftFree, pool = false }: { items: QualifyItem[]; today: string; count: number; daily: number; leftOwn: number; leftFree: number; pool?: boolean }) {
  const [done, setDone] = useState<Record<string, Done>>(() => Object.fromEntries(items.filter((i) => i.done).map((i) => [i.key, i.done as Done])));
  const firstOpen = items.find((i) => !i.done)?.key ?? items[0]?.key ?? "";
  const [selected, setSelected] = useState(firstOpen);
  // На телефоне сначала список; нажатие открывает человека.
  const [openOnPhone, setOpenOnPhone] = useState(false);
  const [editing, setEditing] = useState(false);
  const [last, setLast] = useState<{ name: string; label: string } | null>(null);

  const current = items.find((i) => i.key === selected) ?? null;
  const doneCount = Object.keys(done).length;
  const allDone = items.length > 0 && doneCount >= items.length;

  // Анкета текущего человека.
  const [clientType, setClientType] = useState(current?.clientType ?? "");
  const [flowers, setFlowers] = useState<string[]>([]);
  const [volume, setVolume] = useState("");
  const [note, setNote] = useState("");
  const [verdict, setVerdict] = useState<QualifyVerdict | "">("");
  const [reason, setReason] = useState("");
  const [take, setTake] = useState(true);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open(key: string, onPhone = true) {
    const item = items.find((i) => i.key === key);
    setSelected(key);
    setOpenOnPhone(onPhone);
    setEditing(false);
    setClientType(item?.clientType ?? "");
    setFlowers([]);
    setVolume("");
    setNote("");
    setVerdict("");
    setReason("");
    setTake(true);
    setDate("");
    setError(null);
  }

  function pick(v: QualifyVerdict) {
    setError(null);
    if (v === "no_answer") {
      void save("no_answer");
      return;
    }
    setVerdict(v);
    setDate(defaultDate(v, today));
  }

  async function save(v: QualifyVerdict) {
    if (!current || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = unwrapValue(await qualifyAction(current.key, { verdict: v, clientType, flowers, volume, reason, note, take: !pool && v === "fit" && take && !current.own, date }, count));
      const nextDone = { ...done, [current.key]: { verdict: res.verdict, label: res.label, took: res.took, clientId: res.clientId } };
      setDone(nextDone);
      setLast({ name: current.name, label: res.label });
      const at = items.findIndex((i) => i.key === current.key);
      const next = [...items.slice(at + 1), ...items.slice(0, at)].find((i) => !nextDone[i.key]);
      if (next) open(next.key, openOnPhone);
      else {
        setEditing(false);
        setVerdict("");
        setOpenOnPhone(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось записать");
    } finally {
      setBusy(false);
    }
  }

  // «Добавить ещё 20»: сколько добавит кнопка — не больше, чем осталось в очереди и чем дневной предел.
  const more = useMemo(() => Math.max(0, Math.min(leftOwn + leftFree, QUALIFY_MORE, QUALIFY_MAX - count)), [leftOwn, leftFree, count]);
  const moreButton =
    more > 0 ? (
      <Link href={`/clients/qualify?n=${count + more}`} className="btn-primary inline-flex justify-center">
        Добавить ещё {more} {more % 10 === 1 && more !== 11 ? "клиента" : "клиентов"}
      </Link>
    ) : null;
  const noMore = leftOwn + leftFree === 0 ? "Больше людей в вашей очереди нет." : count >= QUALIFY_MAX ? `На сегодня это предел: ${QUALIFY_MAX} человек.` : "";

  if (items.length === 0) {
    return <p className="card text-sm text-ink-secondary">Людей для квалификации сейчас нет: ваши клиенты и ваша доля ничьих уже разобраны. Новые появятся здесь сами.</p>;
  }

  const currentDone = current ? done[current.key] : undefined;
  const showForm = !!current && (!currentDone || editing);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[320px_minmax(0,1fr)] gap-4 items-start">
      {/* --- Список на сегодня --- */}
      <div className={clsx("card !p-0 overflow-hidden", openOnPhone && "hidden lg:block")}>
        <div className="px-4 py-3 border-b border-line-hairline">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">Список на сегодня</span>
            <span className="tabular-nums text-ink-secondary">
              <b className="text-ink-primary">{doneCount}</b> из {items.length}
            </span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-surface-sunk overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={doneCount} aria-label="Сделано за сегодня">
            <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.round((doneCount / items.length) * 100)}%` }} />
          </div>
        </div>
        <ol className="max-h-none lg:max-h-[calc(100vh-260px)] overflow-y-auto divide-y divide-line-hairline">
          {items.map((i, n) => {
            const d = done[i.key];
            return (
              <li key={i.key}>
                <button
                  type="button"
                  onClick={() => open(i.key)}
                  aria-current={i.key === selected ? "true" : undefined}
                  className={clsx("w-full text-left px-4 py-2.5 flex items-start gap-3 min-h-[52px] hover:bg-surface-plane", i.key === selected && "lg:bg-accent-soft/60")}
                >
                  <span className={clsx("mt-0.5 w-6 shrink-0 text-xs tabular-nums", d ? "text-ink-muted" : "text-ink-secondary")}>{n + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className={clsx("block truncate text-sm", d ? "text-ink-secondary" : "font-medium")}>{i.name}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {d ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className={clsx("inline-block w-1.5 h-1.5 rounded-full", DONE_DOT[d.verdict] ?? "bg-ink-muted")} />
                          {d.label}
                        </span>
                      ) : (
                        [i.city, i.own ? "ваш" : i.ownerLabel].filter(Boolean).join(" · ")
                      )}
                    </span>
                  </span>
                  {d && <span className="text-status-good-ink text-sm" aria-hidden>✓</span>}
                </button>
              </li>
            );
          })}
        </ol>
        {/* Всех отработал — кнопка стоит и под списком: на телефоне сначала виден список, а не карточка справа. */}
        {allDone && moreButton && <div className="px-4 py-3 border-t border-line-hairline flex">{moreButton}</div>}
        {(leftOwn > 0 || leftFree > 0) && (
          <div className="px-4 py-3 border-t border-line-hairline text-xs text-ink-muted">
            {pool ? `Дальше в вашем списке: ${leftOwn + leftFree}.` : `Дальше в очереди: ваших ${leftOwn}, ничьих в вашей доле ${leftFree}.`}
          </div>
        )}
      </div>

      {/* --- Человек --- */}
      <div className={clsx("space-y-3 min-w-0", !openOnPhone && "hidden lg:block")}>
        <button type="button" className="lg:hidden text-sm text-accent" onClick={() => setOpenOnPhone(false)}>
          ← К списку
        </button>

        {last && (
          <div role="status" className="card !py-2.5 text-sm flex flex-wrap items-center gap-x-3 gap-y-1 border-status-good/30 bg-status-good/5">
            <span className="text-status-good-ink">✓</span>
            <span>
              <b>{last.name}</b> — {last.label}
            </span>
          </div>
        )}

        {allDone && !editing && (
          <div className="card space-y-2">
            <div className="text-lg font-bold">На сегодня всё: {doneCount} из {items.length}</div>
            <p className="text-sm text-ink-secondary">Завтра здесь будет новый список{daily ? ` из ${daily} человек` : ""}. Кому не дозвонились, вернутся в него сами.</p>
            {moreButton ? <p className="text-sm text-ink-secondary">Есть время — возьмите ещё: добавленные встанут в этот же список.</p> : noMore && <p className="text-sm text-ink-secondary">{noMore}</p>}
            {moreButton}
          </div>
        )}

        {current && (
          <div className="card space-y-4" data-form>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-xl font-bold break-words">{current.name}</h2>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  <span className="badge bg-surface-sunk text-ink-secondary">
                    {current.group}
                    {current.why ? `: ${current.why}` : ""}
                  </span>
                  {(current.own || current.ownerLabel) && <span className={clsx("badge", current.own ? "bg-accent-soft text-accent" : "bg-surface-sunk text-ink-secondary")}>{current.own ? "ваш клиент" : current.ownerLabel}</span>}
                  {current.city && <span className="badge bg-surface-sunk text-ink-secondary">{current.city}</span>}
                  {current.noAnswers > 0 && (
                    <span className="badge bg-status-warning/15 text-status-warning-ink">
                      не дозвонились {current.noAnswers} из {QUALIFY_NO_ANSWER_MAX}
                    </span>
                  )}
                </div>
              </div>
              {current.cardHref && (
                <Link href={current.cardHref} className="text-sm text-accent hover:underline whitespace-nowrap">
                  Карточка →
                </Link>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <a href={telHref(current.phone)} className="btn-primary !text-lg !px-5 flex items-center gap-2">
                <Icon name="phone" className="w-5 h-5" />
                <span className="tabular-nums">{prettyPhone(current.phone)}</span>
              </a>
              {whatsappLink(current.phone) && (
                <a href={whatsappLink(current.phone)} target="_blank" rel="noreferrer" className="btn-secondary">
                  WhatsApp
                </a>
              )}
            </div>
            {current.contactPerson && <p className="text-sm">Контакт: {current.contactPerson}</p>}

            {(current.facts.length > 0 || current.note) && (
              <div className="rounded-lg bg-surface-plane px-3 py-2 text-sm space-y-1">
                <div className="text-xs text-ink-muted">Что известно</div>
                {current.facts.map((f) => (
                  <p key={f} className="break-words">
                    {f}
                  </p>
                ))}
                {current.note && <p className="break-words text-ink-secondary">{current.note}</p>}
              </div>
            )}
            {current.recent.length > 0 && (
              <ul className="text-sm space-y-1">
                {current.recent.map((t, n) => (
                  <li key={n} className="flex gap-2">
                    <span className="text-xs text-ink-muted tabular-nums whitespace-nowrap pt-px">{formatMoment(t.at)}</span>
                    <span className="min-w-0 break-words">{t.comment}</span>
                  </li>
                ))}
              </ul>
            )}

            {currentDone && !editing && (
              <div className="rounded-lg border border-status-good/30 bg-status-good/5 px-3 py-2.5 text-sm flex flex-wrap items-center gap-x-3 gap-y-2">
                <span>
                  <span className="text-status-good-ink">✓</span> Записано: <b>{currentDone.label}</b>
                </span>
                <span className="ml-auto flex flex-wrap gap-2">
                  {currentDone.verdict === "fit" && currentDone.clientId && (
                    <Link href={`/orders/new?client=${encodeURIComponent(currentDone.clientId)}`} className="btn-primary !py-1 !min-h-0 text-sm">
                      Оформить заявку →
                    </Link>
                  )}
                  <button type="button" className="btn-ghost !py-1 !min-h-0 text-sm" onClick={() => setEditing(true)}>
                    Исправить
                  </button>
                </span>
              </div>
            )}

            {showForm && (
              <div className="space-y-4 border-t border-line-hairline pt-4">
                <fieldset>
                  <legend className="label">Кто это *</legend>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {CLIENT_TYPES.map((t) => (
                      <button key={t} type="button" aria-pressed={clientType === t} className={chip(clientType === t)} onClick={() => setClientType(clientType === t ? "" : t)}>
                        {t}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-2 gap-4">
                  <fieldset>
                    <legend className="label">Что берёт</legend>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {QUALIFY_FLOWERS.map((f) => {
                        const on = flowers.includes(f);
                        return (
                          <button key={f} type="button" aria-pressed={on} className={chip(on)} onClick={() => setFlowers(on ? flowers.filter((x) => x !== f) : [...flowers, f])}>
                            {f}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className="label">Сколько берёт</legend>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {QUALIFY_VOLUMES.map((v) => (
                        <button key={v} type="button" aria-pressed={volume === v} className={chip(volume === v)} onClick={() => setVolume(volume === v ? "" : v)}>
                          {v}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </div>
                <label className="block">
                  <span className="label">Что ещё узнали</span>
                  <textarea
                    className="input min-h-[64px] mt-1"
                    placeholder="Чем занимается, где берёт цветок сейчас, с кем говорили"
                    value={note}
                    maxLength={1000}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>

                <fieldset>
                  <legend className="label">Итог звонка</legend>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 mt-1">
                    {(["fit", "later", "not_ours", "no_answer"] as QualifyVerdict[]).map((v) => (
                      <button
                        key={v}
                        type="button"
                        disabled={busy}
                        aria-pressed={verdict === v}
                        onClick={() => pick(v)}
                        className={clsx("rounded-lg border px-3 py-2.5 text-left leading-snug min-h-[56px] disabled:opacity-50", VERDICT_STYLE[v], verdict === v && "ring-2 ring-offset-1 ring-current")}
                      >
                        <span className="block text-sm font-medium">{QUALIFY_VERDICT_LABELS[v]}</span>
                        <span className="block text-xs opacity-80">{VERDICT_HINT[v]}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>

                {verdict === "fit" && (
                  <div className="rounded-lg border border-line-hairline p-3 space-y-3 text-sm">
                    {pool ? (
                      <p className="text-ink-secondary">Клиент подходит: руководитель увидит его в сводке и передаст менеджеру.</p>
                    ) : current.own ? (
                      <p className="text-ink-secondary">Это ваш клиент — он остаётся за вами.</p>
                    ) : (
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input type="checkbox" className="mt-0.5 w-4 h-4" checked={take} onChange={(e) => setTake(e.target.checked)} />
                        <span>
                          <b className="font-medium">Готов работать со мной — записать на меня</b>
                          <span className="block text-xs text-ink-muted">Клиент появится в ваших «Людях» и «Сегодня». Снимите галочку, если он подходит, но вести его будете не вы.</span>
                        </span>
                      </label>
                    )}
                    <label className="block">
                      <span className="text-xs text-ink-muted">Когда позвонить снова</span>
                      <input type="date" className="input mt-1 !w-auto" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
                    </label>
                  </div>
                )}
                {verdict === "later" && (
                  <div className="rounded-lg border border-line-hairline p-3 space-y-2 text-sm">
                    <div className="text-xs text-ink-muted">Когда вернуться к нему</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        ["Через 2 недели", 14],
                        ["Через месяц", 30],
                        ["Через 3 месяца", 90],
                      ].map(([label, days]) => {
                        const d = addDays(today, days as number);
                        return (
                          <button key={label} type="button" aria-pressed={date === d} className={chip(date === d)} onClick={() => setDate(d)}>
                            {label}
                          </button>
                        );
                      })}
                      <label className="block">
                        <span className="sr-only">Свой день</span>
                        <input type="date" className="input !w-auto" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
                      </label>
                    </div>
                    {date && <div className="text-xs text-ink-muted">Напомним {formatDay(date)}.</div>}
                  </div>
                )}
                {verdict === "not_ours" && (
                  <fieldset className="rounded-lg border border-line-hairline p-3 text-sm">
                    <legend className="text-xs text-ink-muted px-1">Почему не наш *</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {QUALIFY_NOT_OURS.map((r) => (
                        <button key={r.key} type="button" aria-pressed={reason === r.key} className={chip(reason === r.key)} onClick={() => setReason(r.key)}>
                          {r.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-ink-muted mt-2">Человек уйдёт из очередей и рассылок. Если это ошибка, вернуть его можно в карточке.</p>
                  </fieldset>
                )}

                <FormError>{error}</FormError>

                {verdict && verdict !== "no_answer" && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-primary" disabled={busy} onClick={() => save(verdict)}>
                      {busy ? "Записываю…" : "Сохранить и дальше"}
                    </button>
                    {editing && (
                      <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>
                        Отмена
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
