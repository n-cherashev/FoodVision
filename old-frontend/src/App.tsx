import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchTableZones, getOrdersBySession } from "./api";
import { SetupEditor } from "./components/SetupEditor";
import { VideoViewer } from "./components/VideoViewer";
import { OrdersPanel } from "./components/OrdersPanel";
import { VideoFileAnalysisPage } from "./components/VideoFileAnalysisPage";
import type { DetectedTable, OrderDetails, TableZone } from "./types";

type AppPage = "file_analysis" | "stream" | "editor" | "orders";

export default function App() {
  const [page, setPage] = useState<AppPage>("file_analysis");
  const [sessionId] = useState<string>("live-stream");
  const [orders, setOrders] = useState<OrderDetails[]>([]);
  const [zones, setZones] = useState<TableZone[]>([]);
  const [currentTime, setCurrentTime] = useState<number>(0);

  const refreshOrders = useCallback(async () => {
    try {
      const list = await getOrdersBySession(sessionId);
      setOrders(list);
    } catch {
      // Session might not have orders yet
    }
  }, [sessionId]);

  const refreshZones = useCallback(async () => {
    try {
      const list = await fetchTableZones();
      setZones(list);
    } catch {
      // Zones might not be initialized yet
    }
  }, []);

  useEffect(() => {
    void refreshOrders();
    void refreshZones();
    const interval = setInterval(() => {
      void refreshOrders();
    }, 4000);
    return () => clearInterval(interval);
  }, [refreshOrders, refreshZones]);

  const detectedTables: DetectedTable[] = useMemo(() => {
    return zones.map((z) => {
      const xs = z.displayPolygon.map((p) => p[0]);
      const ys = z.displayPolygon.map((p) => p[1]);
      const minX = xs.length ? Math.min(...xs) : 0;
      const maxX = xs.length ? Math.max(...xs) : 100;
      const minY = ys.length ? Math.min(...ys) : 0;
      const maxY = ys.length ? Math.max(...ys) : 100;

      return {
        id: z.name || z.id,
        bounds: {
          x: minX,
          y: minY,
          width: Math.max(maxX - minX, 10),
          height: Math.max(maxY - minY, 10),
        },
        segments: [
          {
            startSeconds: 0,
            endSeconds: 999999,
            state: "available",
          },
        ],
      };
    });
  }, [zones]);

  return (
    <div className="app-shell">
      <header className="rv-topbar">
        <div className="rv-brand">
          <div className="rv-logo-mark" aria-hidden="true">RV</div>
          <div className="rv-brand-text">
            <span className="rv-wordmark">RESTOVISION</span>
            <span className="rv-tagline">AI-аналитика зала и сервиса</span>
          </div>
        </div>

        <nav className="rv-nav" aria-label="Разделы приложения">
          <button
            type="button"
            className={`rv-tab ${page === "file_analysis" ? "active" : ""}`}
            onClick={() => setPage("file_analysis")}
          >
            Анализ видео
          </button>
          <button
            type="button"
            className={`rv-tab ${page === "stream" ? "active" : ""}`}
            onClick={() => setPage("stream")}
          >
            Мониторинг зала
          </button>
          <button
            type="button"
            className={`rv-tab ${page === "editor" ? "active" : ""}`}
            onClick={() => {
              setPage("editor");
              void refreshZones();
            }}
          >
            Разметка столов
          </button>
          <button
            type="button"
            className={`rv-tab ${page === "orders" ? "active" : ""}`}
            onClick={() => setPage("orders")}
          >
            Заказы
            <span className="rv-tab-count">{orders.length}</span>
          </button>
        </nav>
      </header>

      <main className="rv-main">
        {page === "file_analysis" && (
          <VideoFileAnalysisPage initialZones={zones} />
        )}

        {page === "stream" && (
          <section className="rv-panel" aria-labelledby="results-heading">
            <div className="rv-panel-header">
              <div>
                <p className="rv-eyebrow">Мониторинг в реальном времени</p>
                <h1 id="results-heading" className="rv-title">Живой поток камеры и статусы обслуживания</h1>
              </div>
              <div className="rv-legend">
                <span className="rv-legend-item"><i className="dot-available" /> Свободен</span>
                <span className="rv-legend-item"><i className="dot-waiting" /> Ожидание</span>
                <span className="rv-legend-item"><i className="dot-overdue" /> SLA просрочен</span>
                <span className="rv-legend-item"><i className="dot-dining" /> Обслуживается / Трапеза</span>
                <span className="rv-legend-item"><i className="dot-dirty" /> Требует уборки</span>
                <span className="rv-legend-item"><i className="dot-cleaning" /> Уборка</span>
                <span className="rv-legend-item"><span className="rv-staff-pill">STAFF</span> Сотрудник</span>
              </div>
            </div>

            <VideoViewer
              tables={detectedTables}
              orders={orders}
              currentTime={currentTime}
              onTimeUpdate={setCurrentTime}
            />
          </section>
        )}

        {page === "editor" && (
          <SetupEditor
            initialZones={zones}
            onSaveZones={refreshZones}
            title="Разметка столов в PostgreSQL"
            subtitle="Настройте полигоны столешниц и зон посадки для активной камеры. Изменения мгновенно применяются к AI-потоку."
            saveButtonLabel="Сохранить разметку в БД"
            showSaveDbButton={true}
          />
        )}

        {page === "orders" && (
          <section className="rv-panel">
            <OrdersPanel
              sessionId={sessionId}
              tables={detectedTables}
              orders={orders}
              currentTime={currentTime}
              onSeek={setCurrentTime}
              onRefreshOrders={refreshOrders}
            />
          </section>
        )}
      </main>
    </div>
  );
}
