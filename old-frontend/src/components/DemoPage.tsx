import { useMemo, useRef, useState } from "react";

type VideoMode = "source" | "processed";
type DemoState =
  | "available"
  | "waiting_service"
  | "alert_overdue"
  | "serviced"
  | "dining"
  | "needs_cleaning"
  | "cleaning";

interface DemoEvent {
  time: number;
  label: string;
  detail: string;
}

interface DemoMetrics {
  state: DemoState;
  guests: number;
  occupied: boolean;
  occupancySeconds: number | null;
  waitingSeconds: number;
  firstContactSeconds: number | null;
  visits: number;
  staffAtTable: boolean;
  dishesDetected: boolean;
  preExistingService: boolean;
  needsCleaningSeconds: number;
  cleaningSeconds: number;
}

const TABLE_CAPACITY = 4;
const VIDEO_DURATION = 112.5;
const GUEST_SITS_AT = 12;
const FIRST_CONTACT_AT = 28;
const GUESTS_LEAVE_AT = 91;
const CLEANING_STARTS_AT = 99;
const TABLE_READY_AT = 110;
const SLA_LIMIT_SECONDS = 300;
const VISITS = [28, 54, 68, 78];
const STAFF_INTERVALS: [number, number][] = [
  [24, 36],
  [50, 62],
  [65, 73],
  [75, 85],
  [94, TABLE_READY_AT],
];

const EVENTS: DemoEvent[] = [
  { time: GUEST_SITS_AT, label: "Гость занял стол", detail: "T-01 · 1 гость · запущен таймер ожидания" },
  { time: FIRST_CONTACT_AT, label: "Первый контакт", detail: "T-01 · официант подошёл через 00:16" },
  { time: 54, label: "Визит официанта 2", detail: "T-01 · обслуживание гостя" },
  { time: 68, label: "Визит официанта 3", detail: "T-01 · проверка стола" },
  { time: 78, label: "Визит официанта 4", detail: "T-01 · обслуживание гостя" },
  { time: GUESTS_LEAVE_AT, label: "Гость покинул стол", detail: "T-01 · обнаружена посуда · нужна уборка" },
  { time: CLEANING_STARTS_AT, label: "Уборка началась", detail: "T-01 · сотрудник в зоне обслуживания" },
  { time: TABLE_READY_AT, label: "Стол готов", detail: "T-01 · уборка завершена · свободен" },
];

const STATE_LABEL: Record<DemoState, string> = {
  available: "Свободен",
  waiting_service: "Ждёт официанта",
  alert_overdue: "Ожидание SLA",
  serviced: "Первый контакт",
  dining: "Трапеза",
  needs_cleaning: "Нужна уборка",
  cleaning: "Уборка",
};

const VIDEO_URLS: Record<VideoMode, string> = {
  source: `${import.meta.env.BASE_URL}demo/waiter_table_lifecycle_1080p.mp4`,
  processed: `${import.meta.env.BASE_URL}demo/waiter_table_lifecycle_processed.mp4`,
};

function getMetrics(time: number): DemoMetrics {
  const guestSeated = time >= GUEST_SITS_AT && time < GUESTS_LEAVE_AT;
  const waiting = guestSeated && time < FIRST_CONTACT_AT;
  const inFirstContact = time >= FIRST_CONTACT_AT && time < 36;
  const needsCleaning = time >= GUESTS_LEAVE_AT && time < CLEANING_STARTS_AT;
  const cleaning = time >= CLEANING_STARTS_AT && time < TABLE_READY_AT;
  const staffAtTable = STAFF_INTERVALS.some(([start, end]) => time >= start && time < end);
  const visits = VISITS.filter((visit) => time >= visit).length;

  let state: DemoState = "available";
  if (waiting) state = "waiting_service";
  else if (inFirstContact) state = "serviced";
  else if (guestSeated) state = "dining";
  else if (needsCleaning) state = "needs_cleaning";
  else if (cleaning) state = "cleaning";

  return {
    state,
    guests: guestSeated ? 1 : 0,
    occupied: guestSeated,
    occupancySeconds: guestSeated ? time - GUEST_SITS_AT : null,
    waitingSeconds: waiting ? time - GUEST_SITS_AT : 0,
    firstContactSeconds: time >= FIRST_CONTACT_AT ? FIRST_CONTACT_AT - GUEST_SITS_AT : null,
    visits: time < TABLE_READY_AT ? visits : 0,
    staffAtTable,
    dishesDetected: time >= 52 && time < TABLE_READY_AT,
    preExistingService: false,
    needsCleaningSeconds: needsCleaning ? time - GUESTS_LEAVE_AT : 0,
    cleaningSeconds: cleaning ? time - CLEANING_STARTS_AT : 0,
  };
}

export function DemoPage() {
  const [videoMode, setVideoMode] = useState<VideoMode>("processed");
  const [currentTime, setCurrentTime] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const resumePlaybackRef = useRef(false);
  const currentTimeRef = useRef(0);
  const sourceChangingRef = useRef(false);

  const metrics = useMemo(() => getMetrics(currentTime), [currentTime]);
  const selectedEventIndex = useMemo(() => {
    let activeIndex = -1;
    EVENTS.forEach((event, index) => {
      if (event.time <= currentTime) activeIndex = index;
    });
    return activeIndex;
  }, [currentTime]);

  const occupiedTables = metrics.occupied ? 1 : 0;
  const occupancyRate = occupiedTables * 100;
  const capacityRate = Math.round((metrics.guests / TABLE_CAPACITY) * 100);
  const alertsCount = metrics.waitingSeconds >= SLA_LIMIT_SECONDS ? 1 : 0;

  function seekTo(time: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = time;
    currentTimeRef.current = time;
    setCurrentTime(time);
    void video.play().catch(() => undefined);
  }

  function switchVideoMode(mode: VideoMode) {
    const video = videoRef.current;
    if (video) currentTimeRef.current = video.currentTime;
    sourceChangingRef.current = true;
    resumePlaybackRef.current = video ? !video.paused : false;
    setVideoMode(mode);
  }

  function syncVideoTime(time: number) {
    if (sourceChangingRef.current) return;
    currentTimeRef.current = time;
    setCurrentTime(time);
  }

  return (
    <div className="app-shell demo-shell">
      <header className="rv-topbar demo-topbar">
        <div className="rv-brand">
          <div className="rv-logo-mark" aria-hidden="true">RV</div>
          <div className="rv-brand-text">
            <span className="rv-wordmark">RESTOVISION</span>
            <span className="rv-tagline">Аналитика сервиса ресторана</span>
          </div>
        </div>
        <div className="demo-mode-pill"><span /> ДЕМО · ПОДГОТОВЛЕННЫЕ ДАННЫЕ</div>
      </header>

      <main className="demo-main">
        <section className="demo-heading">
          <div>
            <p className="rv-eyebrow">Видеоаналитика зала</p>
            <h1>Сервис под контролем</h1>
            <p className="demo-lead">Метрики и события обновляются при воспроизведении и перемотке ролика.</p>
          </div>
          <button className="demo-reset-button" type="button" onClick={() => seekTo(0)}>
            Сначала сценария
          </button>
        </section>

        <section className="demo-kpis" aria-label="Сводные показатели">
          <article className="demo-kpi">
            <span>Занятость столов</span>
            <strong>{occupiedTables} <small>/ 1 · {occupancyRate}%</small></strong>
            <em>Текущий статус видеосценария</em>
          </article>
          <article className="demo-kpi">
            <span>Гости в зале</span>
            <strong>{metrics.guests} <small>/ {TABLE_CAPACITY}</small></strong>
            <em>Заполненность посадочных мест · {capacityRate}%</em>
          </article>
          <article className="demo-kpi">
            <span>Первый контакт</span>
            <strong>{metrics.firstContactSeconds === null ? "—" : formatTime(metrics.firstContactSeconds)}</strong>
            <em>{metrics.firstContactSeconds === null ? "Ожидание официанта" : "От посадки до первого подхода"}</em>
          </article>
          <article className="demo-kpi">
            <span>SLA alerts</span>
            <strong>{alertsCount}</strong>
            <em>Порог ожидания · {formatTime(SLA_LIMIT_SECONDS)}</em>
          </article>
        </section>

        <div className="demo-content-grid">
          <section className="demo-video-panel">
            <div className="demo-section-heading">
              <div><p className="rv-eyebrow">Сценарий обслуживания</p><h2>Стол T-01 · полный цикл</h2></div>
              <div className="demo-video-toggle" role="group" aria-label="Версия видео">
                <button className={videoMode === "source" ? "active" : ""} onClick={() => switchVideoMode("source")} type="button">Оригинал</button>
                <button className={videoMode === "processed" ? "active" : ""} onClick={() => switchVideoMode("processed")} type="button">AI-разметка</button>
              </div>
            </div>
            <div className="demo-video-frame">
              <video
                ref={videoRef}
                src={VIDEO_URLS[videoMode]}
                controls
                playsInline
                preload="metadata"
                poster={`${import.meta.env.BASE_URL}demo/waiter_table_lifecycle_poster.jpg`}
                aria-label={videoMode === "source" ? "Исходное видео сценария" : "Видео сценария с AI-разметкой"}
                onLoadedMetadata={(event) => {
                  const restoredTime = Math.min(currentTimeRef.current, event.currentTarget.duration || VIDEO_DURATION);
                  event.currentTarget.currentTime = restoredTime;
                  currentTimeRef.current = restoredTime;
                  setCurrentTime(restoredTime);
                  sourceChangingRef.current = false;
                  if (resumePlaybackRef.current) {
                    resumePlaybackRef.current = false;
                    void event.currentTarget.play().catch(() => undefined);
                  }
                }}
                onTimeUpdate={(event) => syncVideoTime(event.currentTarget.currentTime)}
                onSeeked={(event) => syncVideoTime(event.currentTarget.currentTime)}
              />
              {videoMode === "processed" && <span className="demo-video-label">AI · ОБРАБОТАНО</span>}
            </div>
            <div className="demo-event-list">
              <div className="demo-events-title">
                <span>Хронология событий</span>
                <span>{formatTime(currentTime)} / {formatTime(VIDEO_DURATION)}</span>
              </div>
              {EVENTS.map((event, index) => (
                <button
                  key={event.label}
                  type="button"
                  className={`demo-event ${selectedEventIndex === index ? "is-selected" : ""}`}
                  onClick={() => seekTo(event.time)}
                >
                  <span className="demo-event-time">{formatTime(event.time)}</span>
                  <span className="demo-event-marker" />
                  <span className="demo-event-copy"><strong>{event.label}</strong><small>{event.detail}</small></span>
                  <span className="demo-event-arrow">↗</span>
                </button>
              ))}
            </div>
          </section>

          <aside className="demo-side-column">
            <section className="demo-tables-panel">
              <div className="demo-section-heading compact">
                <div><p className="rv-eyebrow">Мониторинг зала</p><h2>Стол T-01</h2></div>
                <span className="demo-live"><i /> {formatTime(currentTime)}</span>
              </div>
              <div className="demo-table-list">
                <div className={`demo-table ${metrics.state} is-selected`}>
                  <span className="demo-table-id">T-01</span>
                  <span className="demo-table-description">
                    <strong>{STATE_LABEL[metrics.state]}</strong>
                    <small>Гости {metrics.guests}/{TABLE_CAPACITY} · визиты {metrics.visits}</small>
                  </span>
                  <span className="demo-table-timer">{metrics.state === "waiting_service" ? formatTime(metrics.waitingSeconds) : metrics.state === "cleaning" ? formatTime(metrics.cleaningSeconds) : ""}</span>
                </div>
              </div>
              <div className="demo-summary-strip">
                <span>Персонал у стола <strong>{metrics.staffAtTable ? 1 : 0}</strong></span>
                <span>SLA alerts <strong>{alertsCount}</strong></span>
              </div>
            </section>

            <section className="demo-detail-panel">
              <p className="rv-eyebrow">Метрики стола · API статуса ресторана</p>
              <div className="demo-detail-title"><h2>T-01</h2><span className={`demo-state-badge ${metrics.state}`}>{STATE_LABEL[metrics.state]}</span></div>
              <MetricRow label="Гости / вместимость" value={`${metrics.guests} / ${TABLE_CAPACITY}`} />
              <MetricRow label="Занят стол" value={metrics.occupied ? "Да" : "Нет"} />
              <MetricRow label="Время занятости" value={metrics.occupancySeconds === null ? "—" : formatTime(metrics.occupancySeconds)} />
              <MetricRow label="Ожидание первого контакта" value={formatTime(metrics.waitingSeconds)} />
              <MetricRow label="Первый контакт" value={metrics.firstContactSeconds === null ? "—" : formatTime(metrics.firstContactSeconds)} />
              <MetricRow label="Нарушение SLA" value={alertsCount ? "Да" : "Нет"} />
              <MetricRow label="Подходы персонала" value={String(metrics.visits)} />
              <MetricRow label="Персонал у стола" value={metrics.staffAtTable ? "Да" : "Нет"} />
              <MetricRow label="Посуда обнаружена" value={metrics.dishesDetected ? "Да" : "Нет"} />
              <MetricRow label="Обслуживание началось до видео" value={metrics.preExistingService ? "Да" : "Нет"} />
              <MetricRow label="Ожидание уборки" value={formatTime(metrics.needsCleaningSeconds)} />
              <MetricRow label="Время уборки" value={formatTime(metrics.cleaningSeconds)} />
              <p className="demo-disclaimer">Данные заранее подготовлены по этому ролику и синхронизированы с его текущей секундой. Подключение к камере или серверу не требуется.</p>
            </section>
          </aside>
        </div>
        <footer className="demo-footer"><span>RESTOVISION</span><span>Интерактивная демонстрация · без подключения к ресторану</span></footer>
      </main>
    </div>
  );
}

interface MetricRowProps {
  label: string;
  value: string;
}

function MetricRow({ label, value }: MetricRowProps) {
  return <div className="demo-detail-row"><span>{label}</span><strong>{value}</strong></div>;
}

function formatTime(seconds: number): string {
  const wholeSeconds = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(wholeSeconds / 60);
  const secs = wholeSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
