import { useMemo, useRef, useState } from "react";

type VideoMode = "source" | "processed";
type DemoState = "available" | "waiting_service" | "dining" | "needs_cleaning" | "cleaning";

interface DemoTable {
  id: string;
  seats: string;
  state: DemoState;
  timer: string;
  visits: number;
}

interface DemoEvent {
  time: number;
  label: string;
  detail: string;
}

const TABLES: DemoTable[] = [
  { id: "T-01", seats: "2 / 4", state: "dining", timer: "18:42", visits: 2 },
  { id: "T-02", seats: "2 / 4", state: "waiting_service", timer: "02:14", visits: 0 },
  { id: "T-03", seats: "0 / 4", state: "needs_cleaning", timer: "04:38", visits: 0 },
  { id: "T-04", seats: "0 / 4", state: "available", timer: "—", visits: 0 },
  { id: "T-05", seats: "3 / 4", state: "dining", timer: "11:06", visits: 1 },
  { id: "T-06", seats: "0 / 4", state: "cleaning", timer: "00:36", visits: 0 },
];

const STATE_LABEL: Record<DemoState, string> = {
  available: "Свободен",
  waiting_service: "Ждёт официанта",
  dining: "Трапеза",
  needs_cleaning: "Нужна уборка",
  cleaning: "Уборка",
};

const EVENTS: DemoEvent[] = [
  { time: 12.8, label: "Гости сели за стол", detail: "T-01 · 2 гостя · 12:08" },
  { time: 13.4, label: "Первый контакт", detail: "T-01 · официант подошёл через 0:36" },
  { time: 17.4, label: "Официант у стола", detail: "T-01 · подход 1 · заказ принят" },
  { time: 43.0, label: "Повторный подход", detail: "T-01 · проверка стола" },
  { time: 92.1, label: "Гости ушли", detail: "T-01 · стол ожидает уборку" },
  { time: 100.6, label: "Уборка началась", detail: "T-01 · сотрудник в зоне обслуживания" },
  { time: 111.1, label: "Стол готов", detail: "T-01 · уборка завершена · свободен" },
];

const VIDEO_URLS: Record<VideoMode, string> = {
  source: `${import.meta.env.BASE_URL}demo/waiter_table_lifecycle_1080p.mp4`,
  processed: `${import.meta.env.BASE_URL}demo/waiter_table_lifecycle_processed.mp4`,
};

export function DemoPage() {
  const [videoMode, setVideoMode] = useState<VideoMode>("processed");
  const [selectedTableId, setSelectedTableId] = useState("T-01");
  const [selectedEventIndex, setSelectedEventIndex] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  const selectedTable = useMemo(
    () => TABLES.find((table) => table.id === selectedTableId) ?? TABLES[0],
    [selectedTableId],
  );

  function selectEvent(index: number) {
    setSelectedEventIndex(index);
    const video = videoRef.current;
    if (video) {
      video.currentTime = EVENTS[index].time;
      void video.play().catch(() => undefined);
    }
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
        <div className="demo-mode-pill"><span /> ДЕМО · ЗАГОТОВЛЕННЫЕ ДАННЫЕ</div>
      </header>

      <main className="demo-main">
        <section className="demo-heading">
          <div>
            <p className="rv-eyebrow">Видеоаналитика зала</p>
            <h1>Сервис под контролем</h1>
            <p className="demo-lead">Посмотрите, как система отмечает посадку гостей, работу официанта и готовность стола.</p>
          </div>
          <button
            className="demo-reset-button"
            type="button"
            onClick={() => {
              setSelectedTableId("T-01");
              selectEvent(0);
              if (videoRef.current) videoRef.current.currentTime = 0;
            }}
          >
            Сначала сценария
          </button>
        </section>

        <section className="demo-kpis" aria-label="Сводные показатели">
          <article className="demo-kpi"><span>Занятость зала</span><strong>3 <small>/ 6</small></strong><em>50% столов занято</em></article>
          <article className="demo-kpi"><span>Гости в зале</span><strong>7</strong><em>из 24 посадочных мест</em></article>
          <article className="demo-kpi"><span>Первый контакт</span><strong>00:36</strong><em>среднее время ожидания</em></article>
          <article className="demo-kpi"><span>Нужна уборка</span><strong>1</strong><em>стол ожидает сотрудника</em></article>
        </section>

        <div className="demo-content-grid">
          <section className="demo-video-panel">
            <div className="demo-section-heading">
              <div><p className="rv-eyebrow">Сценарий обслуживания</p><h2>Стол T-01 · полный цикл</h2></div>
              <div className="demo-video-toggle" role="group" aria-label="Версия видео">
                <button className={videoMode === "source" ? "active" : ""} onClick={() => setVideoMode("source")} type="button">Оригинал</button>
                <button className={videoMode === "processed" ? "active" : ""} onClick={() => setVideoMode("processed")} type="button">AI-разметка</button>
              </div>
            </div>
            <div className="demo-video-frame">
              <video
                key={videoMode}
                ref={videoRef}
                src={VIDEO_URLS[videoMode]}
                controls
                playsInline
                preload="metadata"
                poster={`${import.meta.env.BASE_URL}demo/waiter_table_lifecycle_poster.jpg`}
                aria-label={videoMode === "source" ? "Исходное видео сценария" : "Видео сценария с AI-разметкой"}
                onLoadedMetadata={(event) => {
                  event.currentTarget.currentTime = EVENTS[selectedEventIndex].time;
                }}
              />
              {videoMode === "processed" && <span className="demo-video-label">AI · ОБРАБОТАНО</span>}
            </div>
            <div className="demo-event-list">
              <div className="demo-events-title"><span>Хронология событий</span><span>{EVENTS.length} событий</span></div>
              {EVENTS.map((event, index) => (
                <button
                  key={event.label}
                  type="button"
                  className={`demo-event ${selectedEventIndex === index ? "is-selected" : ""}`}
                  onClick={() => selectEvent(index)}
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
              <div className="demo-section-heading compact"><div><p className="rv-eyebrow">Мониторинг зала</p><h2>Столы</h2></div><span className="demo-live"><i /> LIVE</span></div>
              <div className="demo-table-list">
                {TABLES.map((table) => (
                  <button
                    type="button"
                    key={table.id}
                    className={`demo-table ${table.state} ${selectedTableId === table.id ? "is-selected" : ""}`}
                    onClick={() => setSelectedTableId(table.id)}
                  >
                    <span className="demo-table-id">{table.id}</span>
                    <span className="demo-table-description"><strong>{STATE_LABEL[table.state]}</strong><small>Гости {table.seats} · визиты {table.visits}</small></span>
                    <span className="demo-table-timer">{table.timer}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="demo-detail-panel">
              <p className="rv-eyebrow">Карточка стола</p>
              <div className="demo-detail-title"><h2>{selectedTable.id}</h2><span className={`demo-state-badge ${selectedTable.state}`}>{STATE_LABEL[selectedTable.state]}</span></div>
              <div className="demo-detail-row"><span>Гости за столом</span><strong>{selectedTable.seats}</strong></div>
              <div className="demo-detail-row"><span>Подходы официанта</span><strong>{selectedTable.visits}</strong></div>
              <div className="demo-detail-row"><span>Статус сценария</span><strong>{selectedTable.id === "T-01" ? "Полный цикл" : "Демо-данные"}</strong></div>
              <p className="demo-disclaimer">Демонстрационные показатели подготовлены заранее и не обновляются с камеры.</p>
            </section>
          </aside>
        </div>
        <footer className="demo-footer"><span>RESTOVISION</span><span>Интерактивная демонстрация · без подключения к ресторану</span></footer>
      </main>
    </div>
  );
}

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
