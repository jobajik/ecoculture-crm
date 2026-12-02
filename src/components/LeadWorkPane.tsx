import type { Lead, LeadAnalysis, LeadTouch, WaMessage } from "@/lib/types";
import { isClosedStage, stageLabel, whatsappLink } from "@/lib/leads";
import { newSinceAnalysis, touchPrefill } from "@/lib/talkAnalysis";
import { minutesSince, replyStats } from "@/lib/whatsapp";
import { outcomeLabel } from "@/lib/calls";
import { formatDay, formatMoment } from "@/lib/formatDate";
import { greenConfig } from "@/lib/greenApi";
import { openAiConfigured } from "@/lib/openai";
import Section from "./Section";
import PaneTabs from "./PaneTabs";
import LeadTouchForm from "./LeadTouchForm";
import LeadTalkPanel from "./LeadTalkPanel";
import WaChat from "./WaChat";

/**
 * Работа с человеком: касания, переписка и разбор ИИ — одна панель на карточке лида и на карточке клиента
 * (02.12.2026, «одна карточка человека вместо двух»). Раньше это жило только на карточке лида, и у человека с
 * карточкой клиента касания и разбор лежали на второй странице. На карточке клиента переписка уже стоит во вкладках
 * заявок, поэтому здесь она не повторяется (`withChat = false`). Без «use client»: рисует сервер.
 */
export default function LeadWorkPane({
  lead,
  stage,
  history,
  messages,
  analysis,
  work,
  today,
  nameOf,
  note,
  withChat = true,
}: {
  lead: Lead;
  stage: string;
  /** Касания этого лида, свежие сверху. */
  history: LeadTouch[];
  /** Переписка с номером лида со всех номеров. */
  messages: WaMessage[];
  analysis: LeadAnalysis | null;
  /** Может ли человек записывать касания и запускать разбор. */
  work: boolean;
  today: string;
  nameOf: (email: string) => string;
  /** Что сказать вместо формы касания тому, кто только смотрит. */
  note: string;
  withChat?: boolean;
}) {
  const closed = isClosedStage(stage);
  const talkStats = replyStats(messages);
  const waitingMinutes = !closed && talkStats.waitingSince ? minutesSince(talkStats.waitingSince, new Date()) : null;
  const prefill = analysis && work && !closed ? touchPrefill(analysis, lead, today) : null;
  const waConnected = !!greenConfig();
  const aiReady = openAiConfigured();
  const showTalk = messages.length > 0 || !!analysis || waConnected || (aiReady && work);

  return (
    <PaneTabs
      initial={withChat && waitingMinutes !== null ? "chat" : "touches"}
      // То же событие, что шлёт «Перенести в касание» (LeadTalkPanel → TOUCH_PREFILL_EVENT): открыть форму.
      switchOn={{ event: "lead-touch-prefill", to: "touches" }}
      tabs={[
        {
          key: "touches",
          label: "Касания",
          count: history.length,
          content: (
            <>
              {work ? <LeadTouchForm leadId={lead.leadId} stage={stage} hasClient={!!lead.clientId} today={today} /> : <p className="card text-sm text-ink-secondary">{note}</p>}
              <Section tone="leads" icon="phone" title={`История касаний · ${history.length}`} flush className="!mb-0">
                {history.length === 0 ? (
                  <p className="px-4 pb-4 text-sm text-ink-muted">Ещё не связывались.</p>
                ) : (
                  <ol className="divide-y divide-line-hairline/70 border-t border-line-hairline">
                    {history.map((t) => (
                      <li key={t.touchId} className="px-4 py-3 text-sm space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-ink-muted">
                          <span className="tabular-nums">{formatMoment(t.createdAt)}</span>
                          <span>· {t.channel}</span>
                          <span>· {nameOf(t.managerEmail)}</span>
                          {t.outcome && <span className="font-medium text-section-leads">· {outcomeLabel(t.outcome)}</span>}
                          {t.stageTo && t.stageFrom !== t.stageTo && (
                            <span className="text-accent">
                              · {stageLabel(t.stageFrom)} → {stageLabel(t.stageTo)}
                            </span>
                          )}
                        </div>
                        <p className="whitespace-pre-line">{t.comment}</p>
                        {t.nextTouchAt && <p className="text-xs text-ink-muted">следующее: {formatDay(t.nextTouchAt)}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </Section>
            </>
          ),
        },
        {
          key: "chat",
          label: "Переписка",
          count: messages.length || undefined,
          alert: waitingMinutes !== null,
          content: withChat && (messages.length > 0 || waConnected) ? <WaChat messages={messages} waLink={whatsappLink(lead.phone)} replyMinutes={talkStats.replyMinutes} waitingMinutes={waitingMinutes} /> : null,
        },
        {
          key: "ai",
          label: "Разбор ИИ",
          content: showTalk ? (
            <LeadTalkPanel
              leadId={lead.leadId}
              canRun={work}
              aiReady={aiReady}
              analysis={analysis}
              prefill={prefill}
              newMessages={newSinceAnalysis(messages, analysis ?? undefined)}
              currentStage={stage}
              hasMessages={messages.length > 0}
              waConnected={waConnected}
              managerName={lead.managerEmail ? nameOf(lead.managerEmail) : ""}
            />
          ) : null,
        },
      ]}
    />
  );
}
