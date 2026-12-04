import { useEffect, useState } from "react";
import { fetchRestaurantStatus } from "../api";
import type { RestaurantStatus, RestaurantTableStatus, TableServiceState } from "../types";

interface RestaurantStatusPanelProps {
  onSelectTable?(tableId: string): void;
}

const STATE_META: Record<
  TableServiceState,
  { label: string; cssClass: string }
> = {
  available: { label: "Свободен", cssClass: "st-available" },
  waiting_service: { label: "Ожидает официанта", cssClass: "st-waiting" },
  alert_overdue: { label: "SLA просрочен", cssClass: "st-overdue" },
  serviced: { label: "Обслуживается", cssClass: "st-dining" },
  dining: { label: "Трапеза (DINING)", cssClass: "st-dining" },
  needs_cleaning: { label: "Требует уборки", cssClass: "st-dirty" },
  cleaning: { label: "Идёт уборка", cssClass: "st-cleaning" },
};

function formatSeconds(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getPrimaryTimer(t: RestaurantTableStatus): { label: string; value: string } {
  const st = t.service_state || (t.count > 0 ? "dining" : "available");
  if (st === "waiting_service" || st === "alert_overdue") {
    return { label: "Ожидание", value: t.waiting_formatted || formatSeconds(t.waiting_seconds || 0) };
  }
  if (st === "needs_cleaning") {
    return { label: "Простой", value: formatSeconds(t.needs_cleaning_seconds || 0) };
  }
  if (st === "cleaning") {
    return { label: "Уборка", value: formatSeconds(t.cleaning_seconds || 0) };
  }
  if (st === "serviced" || st === "dining") {
    return {
      label: "Визит",
      value: t.occupancy_seconds !== null ? t.occupancy_formatted : "00:00",
    };
  }
  return { label: "Свободен", value: "00:00" };
}

export function RestaurantStatusPanel({ onSelectTable }: RestaurantStatusPanelProps) {
  const [status, setStatus] = useState<RestaurantStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showVisualStream, setShowVisualStream] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadStatus() {
      try {
        const data = await fetchRestaurantStatus();
        if (isMounted) {
          setStatus(data);
          setError(null);
          setLoading(false);
        }
      } catch (err) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : String(err));
          setLoading(false);
        }
      }
    }

    void loadStatus();
    const interval = setInterval(() => {
      void loadStatus();
    }, 1000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  const analyticsUrl = import.meta.env.VITE_ANALYTICS_URL || "http://localhost:5000";

  return (
    <div className="restaurant-status-card">
      <div className="restaurant-status-header">
        <div className="status-title-group">
          <h3>Мониторинг столов</h3>
          <span className="live-indicator">
            <span className="live-pulse" /> LIVE
          </span>
        </div>
        {status && (
          <div className="status-timer-badge" title="Текущая позиция видео">
            {status.video_time_formatted}
          </div>
        )}
      </div>

      {loading && !status && (
        <div className="status-loading">Подключение к аналитике зала...</div>
      )}

      {error && !status && (
        <div className="status-error">
          Не удалось получить статус: {error}
        </div>
      )}

      {status && (
        <>
          <div className="stat-metric-boxes">
            <div className="stat-metric-box">
              <span className="metric-label">Занятость столов</span>
              <div className="metric-value">
                <strong>{status.occupied_tables}</strong>
                <span className="metric-denom">/ {status.total_tables}</span>
                <span className="metric-percent">{status.occupancy_rate}%</span>
              </div>
              <div className="status-progress-bar">
                <div
                  className="status-progress-fill occupancy-fill"
                  style={{ width: `${Math.min(status.occupancy_rate, 100)}%` }}
                />
              </div>
            </div>

            <div className="stat-metric-box">
              <span className="metric-label">Гостей в зале</span>
              <div className="metric-value">
                <strong>{status.seated_guests}</strong>
                <span className="metric-denom">/ {status.total_capacity}</span>
                <span className="metric-percent">{status.capacity_rate}%</span>
              </div>
              <div className="status-progress-bar">
                <div
                  className="status-progress-fill guests-fill"
                  style={{ width: `${Math.min(status.capacity_rate, 100)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="stat-summary-strip">
            <span className="summary-chip">
              Персонал у столов: <strong className="mono">{status.staff_at_tables ?? 0}</strong>
            </span>
            <span className={`summary-chip ${(status.alerts_count ?? 0) > 0 ? "has-alerts" : ""}`}>
              SLA алерты: <strong className="mono">{status.alerts_count ?? 0}</strong>
            </span>
          </div>

          <div className="tables-status-section">
            <div className="tables-section-title">
              <span>Состояние и таймеры</span>
              <small className="mono">{status.tables.length} зон</small>
            </div>

            <div className="tables-status-list">
              {status.tables.map((t) => {
                const st: TableServiceState =
                  t.service_state || (t.count > 0 ? "dining" : "available");
                const meta = STATE_META[st] || STATE_META.available;
                const timer = getPrimaryTimer(t);

                return (
                  <div
                    key={t.id}
                    className={`table-status-card ${meta.cssClass}`}
                    onClick={() => onSelectTable?.(t.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectTable?.(t.id);
                      }
                    }}
                  >
                    <div className="table-card-top">
                      <div className="table-row-left">
                        <span className="table-code-badge">{t.name}</span>
                        <span className={`table-state-tag ${meta.cssClass}`}>{meta.label}</span>
                        {t.staff_at_table && (
                          <span className="rv-staff-pill" title="Сотрудник в зоне обслуживания">
                            STAFF
                          </span>
                        )}
                      </div>

                      <div className="table-row-right">
                        <span className="table-timer-label">{timer.label}</span>
                        <span className={`table-timer-value ${meta.cssClass}`}>{timer.value}</span>
                      </div>
                    </div>

                    <div className="table-card-bottom">
                      <div className="table-meta-pills">
                        <span className="meta-pill mono">
                          Гости: <strong>{t.count}/{t.max}</strong>
                        </span>
                        <span className="meta-pill mono" title="Количество подходов персонала">
                          Подходы: <strong>v:{t.staff_visits_count ?? 0}</strong>
                        </span>
                        {t.dishes_detected && (
                          <span className="meta-pill dish-pill">Посуда</span>
                        )}
                        {t.pre_existing_service && (
                          <span className="meta-pill pre-pill">Со старта</span>
                        )}
                      </div>

                      <div className="table-contact-meta mono">
                        {t.first_contact_formatted ? (
                          <span className={t.sla_violated ? "contact-late" : "contact-ok"}>
                            1-й контакт: {t.first_contact_formatted}
                          </span>
                        ) : t.sla_violated ? (
                          <span className="contact-late">SLA нарушен</span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="dashboard-visual-stream-toggle">
            <button
              type="button"
              className="text-button"
              onClick={() => setShowVisualStream(!showVisualStream)}
            >
              {showVisualStream ? "Скрыть OpenCV-панель" : "Показать OpenCV-панель (MJPEG)"}
            </button>
            {showVisualStream && (
              <div className="visual-dashboard-wrapper">
                <img
                  src={`${analyticsUrl}/stream/dashboard`}
                  alt="OpenCV-дашборд статуса"
                  className="visual-dashboard-img"
                />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
