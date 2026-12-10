import { Link } from "react-router-dom";
import type { AuthUser, VenueScope } from "@/shared/api/contracts";
import { NETWORK_NAME } from "@/shared/mocks/directory";
import { Icon, type IconName } from "@/shared/ui/Icon";
import { useRouter } from "@/app/router/RouterContext";
import type { AppRoutePage } from "@/app/router/routes";

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onLogout: () => void;
  venuesCount: number;
  backendConnected: boolean;
  newEventsCount: number;
  criticalAlertsCount?: number;
  venues: Array<{ id: string; name: string }>;
}

const NAV_MAIN: Array<{ page: AppRoutePage; label: string; icon: IconName }> = [
  { page: "home", label: "Дашборд", icon: "dashboard" },
  { page: "monitoring", label: "Мониторинг", icon: "camera" },
];

const NAV_SECONDARY: Array<{ page: AppRoutePage; label: string; icon: IconName }> = [
  { page: "events", label: "События", icon: "bell" },
  { page: "reports", label: "Отчёты", icon: "file" },
  { page: "forecast", label: "Планирование смен", icon: "calendar" },
];

const MONITORING_SECTION: AppRoutePage[] = ["monitoring", "service", "occupancy", "staff"];

export function Sidebar({
  open,
  onClose,
  user,
  onLogout,
  venuesCount,
  backendConnected,
  newEventsCount,
  criticalAlertsCount = 0,
  venues,
}: SidebarProps) {
  const { page, restaurant, url, go } = useRouter();

  const isActive = (target: AppRoutePage) =>
    target === "monitoring"
      ? MONITORING_SECTION.includes(page)
      : page === target;

  const navLink = (item: { page: AppRoutePage; label: string; icon: IconName }) => (
    <Link
      key={item.page}
      className={`nav-link ${isActive(item.page) ? "active" : ""}`.trim()}
      to={url(item.page)}
      onClick={onClose}
    >
      <Icon name={item.icon} />
      {item.label}
      {item.page === "events" && criticalAlertsCount + newEventsCount > 0 ? (
        <span className={`nav-count ${criticalAlertsCount > 0 ? "is-critical" : ""}`.trim()}>
          {criticalAlertsCount > 0 ? `${criticalAlertsCount} !` : newEventsCount}
        </span>
      ) : null}
    </Link>
  );

  return (
    <>
      <button
        type="button"
        className={`mobile-scrim ${open ? "open" : ""}`}
        tabIndex={-1}
        aria-label="Закрыть меню"
        onClick={onClose}
      />
      <aside className={`sidebar ${open ? "open" : ""}`}>
        <Link className="sidebar-brand" to={url("home")} onClick={onClose}>
          <Icon name="mark" />
          <span>Restovision</span>
        </Link>

        <div className="sidebar-rule" />

        <div className="sidebar-workspace">
          <div className="sidebar-workspace-head">
            <span className="sidebar-workspace-icon">Л</span>
            <div>
              <strong>{NETWORK_NAME}</strong>
              <small>Ресторан · {venuesCount} точки</small>
            </div>
          </div>
          <label className="sidebar-venue-pill">
            <Icon name="location" />
            <span className="sr-only">Выбрать ресторан</span>
            <select
              className="sidebar-venue-select"
              value={restaurant}
              onChange={(event) =>
                go(page, { restaurant: event.target.value as VenueScope, camera: null }, true)
              }
            >
              <option value="all">Вся сеть</option>
              {venues.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  {venue.name}
                </option>
              ))}
            </select>
            <Icon name="down" />
          </label>
        </div>

        <div className="sidebar-rule" />

        <nav className="sidebar-nav" aria-label="Основная навигация">
          {NAV_MAIN.map(navLink)}
        </nav>

        <div className="sidebar-rule" />

        <nav className="sidebar-nav" aria-label="Аналитика и управление">
          {NAV_SECONDARY.map(navLink)}
        </nav>

        <div className="sidebar-spacer" />

        <nav className="sidebar-nav" aria-label="Настройки">
          {navLink({ page: "settings", label: "Настройки", icon: "settings" })}
        </nav>

        <div className="sidebar-environment" title={backendConnected ? "Backend подключён" : "Демонстрационные данные"}>
          <Icon name="shield" />
          <span>{backendConnected ? "Рабочая среда" : "Демонстрационная среда"}</span>
        </div>

        <div className="sidebar-profile">
          <span className="sidebar-avatar">{user.initials}</span>
          <div>
            <strong>{user.name}</strong>
            <small>{user.roleTitle}</small>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Выйти из аккаунта"
            aria-label="Выйти из аккаунта"
          >
            <Icon name="logout" />
          </button>
        </div>
      </aside>
    </>
  );
}
