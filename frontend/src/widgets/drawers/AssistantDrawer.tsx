import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  HourlyOccupancyPoint,
  RulesConfig,
  TableEntity,
  VenueScope,
} from "@/shared/api/contracts";
import { sendAssistantChat } from "@/shared/api/backendClient";
import { getVenueName } from "@/shared/mocks/directory";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";
import { getPeriodDateRange, resolvePageFromPathname, type AppRoutePage } from "@/app/router/routes";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

interface AssistantMessage {
  id: string;
  sender: "user" | "bot";
  text?: string;
  paragraphs?: string[];
  linkPage?: AppRoutePage;
  linkPatch?: Record<string, string | null>;
  linkLabel?: string;
  sourceNote?: string;
  toolCalls?: Array<{ tool: string; summary: string; rowCount: number }>;
}

interface AssistantDrawerProps {
  open: boolean;
  scope: VenueScope;
  periodLabel: string;
  tables: TableEntity[];
  hourlyOccupancy: HourlyOccupancyPoint[];
  peakGuests: number;
  rules: RulesConfig;
  onNavigate: (page: AppRoutePage, patch?: Record<string, string | null>) => void;
  onClose: () => void;
}

const SUGGESTIONS = [
  "Какие столы требуют внимания?",
  "Что сейчас происходит на посту персонала?",
  "Сколько нарушений SLA зафиксировано в БД?",
  "Какая загрузка зала за неделю и сколько нужно официантов?",
];

export function AssistantDrawer({
  open,
  scope,
  periodLabel,
  tables,
  hourlyOccupancy,
  peakGuests,
  rules,
  onNavigate,
  onClose,
}: AssistantDrawerProps) {
  const { staticMode, staffPosts, allEvents } = useAppData();
  const { params } = useRouter();
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      setMessages([]);
      setLoading(false);
    }
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  function buildFallbackAnswer(question: string): AssistantMessage {
    const q = question.toLowerCase();
    const occupied = tables.filter((t) => t.state === "occupied");
    const dirty = tables.filter((t) => t.state === "dirty");
    const ready = tables.filter((t) => t.state === "ready");
    const seatedGuests = tables.reduce((s, t) => s + t.guests, 0);

    if (/пост|персонал|телефон|сотрудник/.test(q)) {
      const posts = staffPosts.filter((p) => scope === "all" || p.venue === scope);
      return {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: posts.length
          ? posts.map(
              (p) =>
                `${p.zoneName} (${p.role}): ${p.presentNow ? "на посту" : "пустует"}, присутствие ${p.presencePct}%, телефонных эпизодов: ${p.phoneIncidents}.`
            )
          : ["По выбранному филиалу посты персонала пока не размечены."],
        linkPage: "staff",
        linkLabel: "Открыть работу персонала",
        sourceNote: `Источник: ${getVenueName(scope)} · ${periodLabel} · локальный анализ.`,
      };
    }

    if (/завтра|смен|прогноз|сколько.*официант/.test(q)) {
      const hourlyPeak = Math.max(0, ...hourlyOccupancy.map((h) => h.maxGuests));
      const peak = Math.max(peakGuests, hourlyPeak);
      const need = peak > 0 ? Math.max(rules.min, Math.ceil(peak / rules.guests)) : rules.min;
      return {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: [
          peak > 0
            ? `По данным за неделю пик составил ${peak} гостей. При нормативе ${rules.guests} гостей на официанта рекомендуется ${need} официантов.`
            : `За выбранный период пока нет зафиксированных посадок — рекомендуется минимальный состав смены (${rules.min} официантов).`,
          `Расчёт: ⌈${peak} / ${rules.guests}⌉, минимум — ${rules.min}.`,
        ],
        linkPage: "forecast",
        linkLabel: "Открыть планирование смен",
        sourceNote: `Источник: ${getVenueName(scope)} · ${periodLabel} · локальный расчёт.`,
      };
    }

    if (/стол|убор/.test(q)) {
      return {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: [
          `Сейчас на выбранных камерах: ${occupied.length} столов занято, ${dirty.length} требуют уборки и ${ready.length} готовы к посадке.`,
          dirty.length
            ? `Столы, требующие уборки: ${dirty.map((d) => d.code).join(", ")}. Норматив начала уборки — ${rules.clean} минут.`
            : `Все освободившиеся столы убраны и готовы принимать гостей.`,
        ],
        linkPage: "events",
        linkPatch: { eventModule: "tables" },
        linkLabel: "Открыть события по столам",
        sourceNote: `Источник: ${getVenueName(scope)} · ${periodLabel} · локальный анализ.`,
      };
    }

    if (/обслуж|задерж|блюд|подход|sla/.test(q)) {
      const slaEvents = allEvents.filter((e) => e.module === "service");
      return {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: [
          `Сейчас занято столов: ${occupied.length}. В разделе «События» зафиксировано ${slaEvents.length} событий обслуживания.`,
          `Откройте события обслуживания, чтобы перейти к нужному кадру видео и проверить фактическое время реакции.`,
        ],
        linkPage: "events",
        linkPatch: { eventModule: "service" },
        linkLabel: "Проверить обслуживание",
        sourceNote: `Источник: ${getVenueName(scope)} · ${periodLabel} · локальный анализ.`,
      };
    }

    if (/гост|нагруз|загруз/.test(q)) {
      return {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: [
          `В зале зафиксировано ${seatedGuests} гостей за ${occupied.length} столами (пик за неделю — ${peakGuests}).`,
          `Проверьте почасовой профиль и тепловую карту в разделе «Загрузка зала».`,
        ],
        linkPage: "occupancy",
        linkLabel: "Открыть загрузку зала",
        sourceNote: `Источник: ${getVenueName(scope)} · ${periodLabel} · локальный анализ.`,
      };
    }

    return {
      id: `${Date.now()}-bot`,
      sender: "bot",
      paragraphs: [
        "Могу разобрать состояние столов, посты персонала, задержки SLA, загрузку зала за неделю и потребность в официантах.",
      ],
      linkPage: "home",
      linkLabel: "Перейти к мониторингу",
      sourceNote: `Источник: ${getVenueName(scope)} · ${periodLabel}.`,
    };
  }

  async function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    const userMsg: AssistantMessage = {
      id: `${Date.now()}-u`,
      sender: "user",
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");

    if (staticMode) {
      setMessages((prev) => [...prev, buildFallbackAnswer(trimmed)]);
      return;
    }

    setLoading(true);
    try {
      const range = getPeriodDateRange(params);
      const res = await sendAssistantChat({
        question: trimmed,
        scope,
        from: range.from,
        to: range.to,
        periodLabel,
      });
      const paragraphs = res.answer
        .split(/\n{2,}|\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const suggested = res.suggestedPage
        ? resolvePageFromPathname(`/${res.suggestedPage}`)
        : undefined;
      const modeTag = res.usedLlm
        ? `ИИ (${res.model}) + PostgreSQL`
        : "PostgreSQL аналитика";
      const botMsg: AssistantMessage = {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: paragraphs.length > 0 ? paragraphs : [res.answer],
        linkPage: suggested,
        linkLabel: res.suggestedLabel ?? undefined,
        toolCalls: res.toolCalls,
        sourceNote: `Источник: ${modeTag} · ${getVenueName(scope)} · ${periodLabel}`,
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch {
      setMessages((prev) => [...prev, buildFallbackAnswer(trimmed)]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void sendQuestion(input);
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      className="assistant"
      labelledBy="assistant-title"
    >
      <div className="assistant-layout">
        <div className="dialog-head">
          <div className="assistant-title-row">
            <span className="ai-logo">
              <Icon name="spark" />
            </span>
            <div>
              <h2 id="assistant-title">ИИ-помощник</h2>
              <p>{staticMode ? "Restovision · Демо" : "Restovision · Qwen 2.5 (3B) + PostgreSQL"}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn ghost icon-only"
            aria-label="Закрыть помощника"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="assistant-context">
          {getVenueName(scope)} · {periodLabel} · Основной зал CAM 01
        </div>

        <div className="messages" aria-live="polite" ref={scrollRef}>
          {messages.length === 0 ? (
            <div className="assistant-welcome">
              <span className="badge yellow">
                {staticMode ? "Аналитика простыми словами" : "Прямые запросы к PostgreSQL через tool-calling"}
              </span>
              <h3>Что происходит в ресторане?</h3>
              <p>
                Спросите о столах, постах персонала, нарушениях SLA или загрузке за неделю.
                Помощник сам запрашивает актуальные записи из базы данных.
              </p>
              <div className="suggestion-list">
                {SUGGESTIONS.map((q) => (
                  <button key={q} type="button" onClick={() => void sendQuestion(q)}>
                    {q}
                    <Icon name="spark" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((m) =>
                m.sender === "user" ? (
                  <div key={m.id} className="message user">
                    {m.text}
                  </div>
                ) : (
                  <div key={m.id} className="message bot">
                    <div className="message-brand">
                      <Icon name="spark" />
                      Restovision
                    </div>
                    {m.paragraphs?.map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                    {m.toolCalls && m.toolCalls.length > 0 ? (
                      <div className="row wrap small" style={{ marginTop: 8, gap: 6 }}>
                        {m.toolCalls.map((tc, idx) => (
                          <span key={`${tc.tool}-${idx}`} className="badge">
                            БД: {tc.summary} ({tc.rowCount})
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {m.linkPage ? (
                      <button
                        type="button"
                        className="btn small-btn message-link"
                        onClick={() => {
                          onClose();
                          onNavigate(m.linkPage!, m.linkPatch);
                        }}
                      >
                        {m.linkLabel}
                      </button>
                    ) : null}
                    <p className="small muted" style={{ marginTop: 10 }}>
                      {m.sourceNote ?? `Источник: ${getVenueName(scope)} · ${periodLabel}.`}
                    </p>
                  </div>
                )
              )}
              {loading ? (
                <div className="message bot">
                  <div className="message-brand">
                    <Icon name="spark" />
                    Restovision
                  </div>
                  <p className="muted">Выполняю запрос к PostgreSQL и формирую ответ…</p>
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="assistant-input">
          <form onSubmit={handleSubmit}>
            <label className="sr-only" htmlFor="ai-question">
              Вопрос по аналитике
            </label>
            <textarea
              id="ai-question"
              rows={1}
              maxLength={1000}
              required
              disabled={loading}
              placeholder="Спросите об аналитике…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendQuestion(input);
                }
              }}
            />
            <button
              className="btn primary icon-only"
              type="submit"
              disabled={loading}
              aria-label="Отправить вопрос"
            >
              <Icon name="send" />
            </button>
          </form>
          <small>
            {staticMode
              ? "Ответы формируются по данным демо-видеоаналитики."
              : "Ответы формируются моделью qwen2.5:3b на основе реальных SQL-запросов к PostgreSQL."}
          </small>
        </div>
      </div>
    </ModalDialog>
  );
}
