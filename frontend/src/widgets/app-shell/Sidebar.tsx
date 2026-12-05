import { Link } from "react-router-dom";
import type { AuthUser, ModuleId, ModuleMeta } from "@/shared/api/contracts";
import { Icon } from "@/shared/ui/Icon";
import { useRouter } from "@/app/router/RouterContext";
import type { AppRoutePage } from "@/app/router/routes";

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onLogout: () => void;
  modules: Record<ModuleId, ModuleMeta>;
  venuesCount: number;
  backendConnected: boolean;
  newEventsCount: number;
  criticalAlertsCount?: number;
}

export function Sidebar({
  open,
  onClose,
  user,
  onLogout,
  modules,
  venuesCount,
  backendConnected,
  newEventsCount,
  criticalAlertsCount = 0,
}: SidebarProps) {
  const { page, url } = useRouter();

  const navLinkClass = (target: AppRoutePage) => (page === target ? "active" : "");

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
        <Link className="brand" to={url("home")} onClick={onClose}>
          <Icon name="mark" className="brand-mark" />
          Restovision
        </Link>

        <div className="workspace-label">
          <span className="workspace-icon">Л</span>
          <div>
            <strong>Листва</strong>
            <small>Сеть ресторанов · {venuesCount} точки</small>
          </div>
        </div>

        <nav className="nav" aria-label="Основная навигация">
          <Link className={navLinkClass("home")} to={url("home")} onClick={onClose}>
            <Icon name="dashboard" />
            Мониторинг
          </Link>
          {(Object.entries(modules) as [ModuleId, ModuleMeta][]).map(([key, mod]) => (
            <Link key={key} className={navLinkClass(key)} to={url(key)} onClick={onClose}>
              <Icon name={mod.icon} />
              {mod.name}
            </Link>
          ))}
          <Link className={navLinkClass("staff")} to={url("staff")} onClick={onClose}>
            <Icon name="shield" />
            Работа персонала
          </Link>
        </nav>

        <div className="nav-divider" />

        <nav className="nav" aria-label="Аналитика и управление">
          <Link className={navLinkClass("events")} to={url("events")} onClick={onClose}>
            <Icon name="bell" />
            События
            <span className={`count ${criticalAlertsCount > 0 ? "is-critical" : ""}`}>
              {criticalAlertsCount > 0 ? `${criticalAlertsCount} !` : newEventsCount}
            </span>
          </Link>
          <Link className={navLinkClass("reports")} to={url("reports")} onClick={onClose}>
            <Icon name="file" />
            Отчёты
          </Link>
          <Link className={navLinkClass("forecast")} to={url("forecast")} onClick={onClose}>
            <Icon name="calendar" />
            Планирование смен
          </Link>
        </nav>

        <div className="sidebar-bottom">
          <nav className="nav">
            <Link className={navLinkClass("settings")} to={url("settings")} onClick={onClose}>
              <Icon name="settings" />
              Настройки
            </Link>
          </nav>

          <div className="system-health">
            <Icon name="shield" />
            {backendConnected ? "API и CV · подключено" : "Подключение к API…"}
          </div>

          <div className="profile">
            <span className="avatar">{user.initials}</span>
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
        </div>
      </aside>
    </>
  );
}
