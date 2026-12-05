import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  HourlyOccupancyPoint,
  RulesConfig,
  TableEntity,
  VenueScope,
} from "@/shared/api/contracts";
import { getVenueName } from "@/shared/mocks/directory";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";
import type { AppRoutePage } from "@/app/router/routes";

interface AssistantMessage {
  id: string;
  sender: "user" | "bot";
  text?: string;
  paragraphs?: string[];
  linkPage?: AppRoutePage;
  linkPatch?: Record<string, string | null>;
  linkLabel?: string;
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
  "Где задержки в обслуживании?",
  "Какая текущая загрузка зала?",
  "Сколько официантов нужно по пику?",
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
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) setMessages([]);
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  function buildAnswer(question: string): AssistantMessage {
    const q = question.toLowerCase();
    const occupied = tables.filter((t) => t.state === "occupied");
    const dirty = tables.filter((t) => t.state === "dirty");
    const ready = tables.filter((t) => t.state === "ready");
    const seatedGuests = tables.reduce((s, t) => s + t.guests, 0);

    if (/завтра|смен|прогноз|сколько.*официант/.test(q)) {
      const hourlyPeak = Math.max(0, ...hourlyOccupancy.map((h) => h.maxGuests));
      const peak = Math.max(peakGuests, hourlyPeak);
      const need = peak > 0 ? Math.max(rules.min, Math.ceil(peak / rules.guests)) : rules.min;
      return {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: [
          peak > 0
            ? `По зафиксированным данным за период пик составил ${peak} гостей. При нормативе ${rules.guests} гостей на официанта рекомендуется ${need} официантов.`
            : `За выбранный период пока нет зафиксированных посадок — рекомендуется минимальный состав смены (${rules.min} официантов).`,
          `Расчёт: ⌈${peak} / ${rules.guests}⌉, минимум — ${rules.min}.`,
        ],
        linkPage: "forecast",
        linkLabel: "Открыть планирование смен",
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
      };
    }

    if (/обслуж|задерж|блюд|подход/.test(q)) {
      return {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: [
          `Сейчас занято столов: ${occupied.length}. В разделе «События» фиксируются моменты посадки, ожидания официанта и подходы к столам.`,
          `Откройте события обслуживания, чтобы перейти к нужному кадру видео и проверить фактическое время реакции.`,
        ],
        linkPage: "events",
        linkPatch: { eventModule: "service" },
        linkLabel: "Проверить обслуживание",
      };
    }

    if (/гост|нагруз|загруз/.test(q)) {
      return {
        id: `${Date.now()}-bot`,
        sender: "bot",
        paragraphs: [
          `В зале зафиксировано ${seatedGuests} гостей за ${occupied.length} столами (пик за период — ${peakGuests}).`,
          `Проверьте почасовой профиль и тепловую карту в разделе «Загрузка зала».`,
        ],
        linkPage: "occupancy",
        linkLabel: "Открыть загрузку зала",
      };
    }

    return {
      id: `${Date.now()}-bot`,
      sender: "bot",
      paragraphs: [
        "Могу разобрать состояние столов, задержки обслуживания, фактическую загрузку зала и потребность в официантах по данным API.",
      ],
      linkPage: "home",
      linkLabel: "Перейти к мониторингу",
    };
  }

  function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const userMsg: AssistantMessage = {
      id: `${Date.now()}-u`,
      sender: "user",
      text: trimmed,
    };
    const botMsg = buildAnswer(trimmed);
    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput("");
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    sendQuestion(input);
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
              <p>Restovision</p>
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
              <span className="badge yellow">Аналитика простыми словами</span>
              <h3>Что происходит в ресторане?</h3>
              <p>
                Спросите о столах, обслуживании или загрузке. Покажу актуальные
                показатели из API и связанные события.
              </p>
              <div className="suggestion-list">
                {SUGGESTIONS.map((q) => (
                  <button key={q} type="button" onClick={() => sendQuestion(q)}>
                    {q}
                    <Icon name="spark" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) =>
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
                    Источник: {getVenueName(scope)} · {periodLabel} · данные API.
                  </p>
                </div>
              )
            )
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
              placeholder="Спросите об аналитике…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendQuestion(input);
                }
              }}
            />
            <button
              className="btn primary icon-only"
              type="submit"
              aria-label="Отправить вопрос"
            >
              <Icon name="send" />
            </button>
          </form>
          <small>Ответы формируются по данным видеоаналитики. Решения принимает управляющий.</small>
        </div>
      </div>
    </ModalDialog>
  );
}
