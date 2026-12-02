"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { draftReplyAction, sendReplyAction } from "@/app/clients/chats/actions";
import { markTodayDoneAction } from "@/app/clients/today/actions";
import { unwrap, unwrapValue } from "@/lib/actionResult";
import { toast } from "@/lib/toast";
import { FormError } from "./FormError";
import Pill from "./Pill";

export interface TodayMessage {
  id: string;
  at: string;
  direction: "in" | "out";
  type: string;
  text: string;
  by: "ai" | "crm" | "";
}

export interface TodayPerson {
  key: string;
  name: string;
  /** Номер для WhatsApp: только цифры. */
  phone: string;
  groupLabel: string;
  wait: string;
  late: boolean;
  why: string;
  /** Кто это: «Клиент · Алматы · заявок 12 на 1 240 000 ₸». */
  facts: string;
  owner: string;
  cardHref: string;
  /** Новая заявка этому клиенту; пусто — карточки клиента ещё нет. */
  orderHref: string;
  /** Номер, с которого шла переписка: код и подпись. */
  line: string;
  lineLabel: string;
  hasThread: boolean;
}

/** Время по Алматы — одинаково на сервере и в браузере. */
function moment(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d).replace(",", "");
}

function bodyOf(m: TodayMessage): string {
  if (m.type === "text") return m.text;
  if (m.type === "voice") return m.text ? `Голосовое: ${m.text}` : "Голосовое";
  const label: Record<string, string> = { image: "фото", video: "видео", document: "файл", audio: "аудио", location: "место", contact: "контакт", sticker: "стикер" };
  return `[${label[m.type] ?? "вложение"}]${m.text ? ` ${m.text}` : ""}`;
}

/**
 * Правая часть экрана «Клиенты → Сегодня»: кто это и почему он в очереди, переписка, ответ и что сделать дальше.
 * Ответ уходит тем же действием, что в «Переписках» (права те же: со своего номера менеджер, с номера Земфиры она,
 * РОП и админ; с основного отвечает бот). Отправили или нажали «Сделано» — человек уходит из очереди до завтра,
 * и открывается следующий.
 */
export default function TodayPanel({
  person,
  thread,
  canSend,
  cantSendWhy,
  aiReady,
  nextHref,
  backHref,
}: {
  person: TodayPerson;
  thread: TodayMessage[];
  canSend: boolean;
  /** Почему отсюда нельзя отправить: показываем словами, а не прячем кнопку молча. */
  cantSendWhy: string;
  aiReady: boolean;
  nextHref: string;
  backHref: string;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [aiNote, setAiNote] = useState("");
  const [busy, setBusy] = useState<"" | "draft" | "send" | "done">("");
  const [error, setError] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  // Другой человек — чистое поле: чужой черновик нельзя отправить не тому.
  useEffect(() => {
    setText("");
    setAiNote("");
    setError("");
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [person.key]);

  const next = () => {
    router.push(nextHref);
    router.refresh();
  };

  async function draft() {
    setBusy("draft");
    setError("");
    try {
      const d = unwrapValue(await draftReplyAction(person.line, person.phone));
      setAiNote(d.note || "");
      if (d.silent || !d.text) setError(d.note ? "" : "ИИ считает, что отвечать сейчас не нужно");
      else setText(d.text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось получить черновик");
    } finally {
      setBusy("");
    }
  }

  async function send() {
    if (!text.trim()) {
      setError("Напишите сообщение или нажмите «Предложить ответ»");
      return;
    }
    setBusy("send");
    setError("");
    try {
      unwrap(await sendReplyAction(person.line, person.phone, text));
      // Отправка уже ушла: отметка «сделано» не должна превращать успех в ошибку.
      try {
        unwrap(await markTodayDoneAction(person.key));
      } catch {
        /* человек останется в очереди до следующего пересчёта — это не потеря */
      }
      toast(`Отправлено: ${person.name}`);
      next();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отправить");
    } finally {
      setBusy("");
    }
  }

  async function done() {
    setBusy("done");
    setError("");
    try {
      unwrap(await markTodayDoneAction(person.key));
      toast(`Сделано: ${person.name}`);
      next();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отметить");
    } finally {
      setBusy("");
    }
  }

  const wa = `https://wa.me/${person.phone}${text.trim() ? `?text=${encodeURIComponent(text.trim())}` : ""}`;

  return (
    <div className="card !p-0 overflow-hidden" data-form>
      <div className="px-4 py-3 border-b border-line-hairline">
        <Link href={backHref} className="lg:hidden text-sm text-accent inline-block mb-1.5">
          ← К очереди
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="font-display font-semibold text-lg leading-6 break-words min-w-0">{person.name}</h2>
          <Pill tone={person.late ? "bad" : "muted"}>{person.groupLabel}{person.wait ? ` · ${person.wait}` : ""}</Pill>
          {person.cardHref && (
            <Link href={person.cardHref} className="ml-auto text-sm text-accent hover:underline whitespace-nowrap">
              Открыть карточку
            </Link>
          )}
        </div>
        <p className="text-sm text-ink-secondary mt-1 break-words">{[person.facts, person.owner].filter(Boolean).join(" · ")}</p>
        <p className="text-sm mt-1.5 break-words">
          <span className="text-ink-muted">Почему сегодня: </span>
          {person.why}
        </p>
      </div>

      {person.hasThread ? (
        <div ref={box} className="max-h-[46vh] overflow-y-auto px-4 py-3 space-y-2 bg-surface-plane" aria-label={`Переписка, номер: ${person.lineLabel}`}>
          {thread.map((m) => (
            <div key={m.id} className={clsx("flex", m.direction === "out" ? "justify-end" : "justify-start")}>
              <div
                className={clsx(
                  "max-w-[85%] rounded-xl px-3 py-2 text-sm whitespace-pre-line break-words",
                  m.direction === "out" ? (m.by === "ai" ? "bg-accent-soft" : "bg-[#dcf8c6]") : "bg-surface border border-line-hairline"
                )}
              >
                {bodyOf(m)}
                <div className="text-xs text-ink-muted text-right mt-0.5">
                  {m.by === "ai" ? "ИИ · " : m.by === "crm" ? "из CRM · " : ""}
                  {moment(m.at)}
                </div>
              </div>
            </div>
          ))}
          <div ref={bottom} />
        </div>
      ) : (
        <div className="px-4 py-6 text-sm text-ink-muted bg-surface-plane">
          Переписки с этим человеком в CRM нет. Напишите первым из WhatsApp или позвоните.
        </div>
      )}

      <div className="px-4 py-3 border-t border-line-hairline space-y-2">
        {person.hasThread && <p className="text-xs text-ink-muted">Номер переписки: {person.lineLabel}</p>}
        <label className="block">
          <span className="sr-only">Сообщение клиенту</span>
          <textarea
            className="input w-full min-h-[96px]"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={canSend ? "Сообщение клиенту" : "Черновик: откройте его в WhatsApp"}
          />
        </label>
        {aiNote && <p className="text-xs text-status-warning-ink">ИИ советует: {aiNote}</p>}
        {!canSend && cantSendWhy && <p className="text-xs text-ink-muted">{cantSendWhy}</p>}
        <FormError>{error}</FormError>
        <div className="flex flex-wrap items-center gap-2">
          {canSend ? (
            <button type="button" className="btn-primary" onClick={send} disabled={!!busy}>
              {busy === "send" ? "Отправляю…" : "Отправить"}
            </button>
          ) : (
            <a href={wa} target="_blank" rel="noreferrer" className="btn-primary">
              Открыть в WhatsApp
            </a>
          )}
          {aiReady && (
            <button type="button" className="btn-secondary" onClick={draft} disabled={!!busy}>
              {busy === "draft" ? "ИИ пишет…" : text ? "Другой вариант (ИИ)" : "Предложить ответ (ИИ)"}
            </button>
          )}
          {person.orderHref && (
            <Link href={person.orderHref} className="btn-secondary">
              + Заявка
            </Link>
          )}
          <button type="button" className="btn-ghost sm:ml-auto" onClick={done} disabled={!!busy}>
            {busy === "done" ? "Отмечаю…" : "Сделано, без ответа"}
          </button>
        </div>
      </div>
    </div>
  );
}
