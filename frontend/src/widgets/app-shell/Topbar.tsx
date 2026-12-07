import { Link } from "react-router-dom";
import type { Venue } from "@/shared/api/contracts";
import { Icon } from "@/shared/ui/Icon";
import { useAppData } from "@/app/providers/DataProvider";
import { PAGE_TITLES } from "@/app/router/routes";
import { useRouter } from "@/app/router/RouterContext";

interface TopbarProps {
  venues: Venue[];
  hasNewEvents: boolean;
  criticalAlertsCount?: number;
  onOpenMenu: () => void;
  onOpenPeriod: () => void;
}

export function Topbar({
  venues,
  hasNewEvents,
  criticalAlertsCount = 0,
  onOpenMenu,
  onOpenPeriod,
}: TopbarProps) {
  const { page, restaurant, period, url, go } = useRouter();
  const { backendConnected, staticMode, wsConnected, soundMuted, toggleSoundMuted } = useAppData();

  const periodBtnLabel =
    period === "today"
      ? "Сегодня (неделя)"
      : period === "tomorrow"
        ? "Завтра (неделя)"
        : period === "yesterday"
          ? "Вчера (неделя)"
          : period === "week"
            ? "7 дней"
            : "Период";

  return (
    <header className="topbar">
      <button
        type="button"
        className="btn ghost icon-only mobile-menu"
        aria-label="Открыть меню"
        onClick={onOpenMenu}
      >
        <Icon name="menu" />
      </button>

      <div className="breadcrumbs">
        <Link to={url("home")}>Платформа</Link>
        <Icon name="chevron" />
        <strong>{PAGE_TITLES[page]}</strong>
      </div>

      <div className="top-actions">
        <span className="badge demo-label">
          {backendConnected
            ? wsConnected
              ? "Live · WS + CV"
              : "Live · Backend + CV"
            : staticMode
              ? "Демо · Статические данные CV"
              : "Подключение к backend…"}
        </span>

        <label className="venue-field">
          <Icon name="location" />
          <span className="sr-only">Выбрать ресторан</span>
          <select
            className="venue-select"
            value={restaurant}
            onChange={(e) => go(page, { restaurant: e.target.value, camera: null })}
          >
            <option value="all">Вся сеть · {venues.length} ресторана</option>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>

        <span className="top-separator" />

        <button
          type="button"
          className="btn ghost period-trigger"
          aria-label="Выбрать период"
          onClick={onOpenPeriod}
        >
          <Icon name="calendar" />
          <span>{periodBtnLabel}</span>
        </button>

        <button
          type="button"
          className="btn ghost small-btn"
          title={soundMuted ? "Включить звук алертов" : "Выключить звук алертов"}
          onClick={toggleSoundMuted}
        >
          {soundMuted ? "Звук выкл." : "Звук вкл."}
        </button>

        <Link
          className={`btn ghost icon-only bell ${criticalAlertsCount > 0 ? "has-critical" : ""}`}
          to={url("events")}
          aria-label="События"
        >
          <Icon name="bell" />
          {criticalAlertsCount > 0 ? (
            <span className="bell-badge-num">{criticalAlertsCount}</span>
          ) : hasNewEvents ? (
            <span className="bell-count" />
          ) : null}
        </Link>
      </div>
    </header>
  );
}
