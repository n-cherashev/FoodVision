import { useEffect, useRef, useState } from "react";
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
  const [venueMenuOpen, setVenueMenuOpen] = useState(false);
  const venuePickerRef = useRef<HTMLDivElement>(null);
  const venueTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!venueMenuOpen) return;

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!venuePickerRef.current?.contains(event.target as Node)) {
        setVenueMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setVenueMenuOpen(false);
        venueTriggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [venueMenuOpen]);

  const venueOptions: Array<{ id: VenueScope; label: string }> = [
    { id: "all", label: "Вся сеть" },
    ...venues.map((venue) => ({ id: venue.id as VenueScope, label: venue.name })),
  ];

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
          <div
            ref={venuePickerRef}
            className={`sidebar-venue-picker ${venueMenuOpen ? "is-open" : ""}`.trim()}
          >
            <button
              ref={venueTriggerRef}
              type="button"
              className="sidebar-venue-trigger"
              aria-label="Выбрать ресторан"
              aria-haspopup="menu"
              aria-expanded={venueMenuOpen}
              aria-controls="sidebar-venue-options"
              onClick={() => setVenueMenuOpen((isOpen) => !isOpen)}
            >
              <Icon name="location" />
              <span>
                {restaurant === "all"
                  ? "Вся сеть"
                  : venues.find((venue) => venue.id === restaurant)?.name ?? "Выберите ресторан"}
              </span>
              <Icon name="down" className={venueMenuOpen ? "is-open" : ""} />
            </button>
            <div
              id="sidebar-venue-options"
              className="sidebar-venue-options"
              role="menu"
              hidden={!venueMenuOpen}
            >
              {venueOptions.map((option) => {
                const selected = restaurant === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`sidebar-venue-option ${selected ? "is-selected" : ""}`.trim()}
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      go(page, { restaurant: option.id, camera: null }, true);
                      setVenueMenuOpen(false);
                    }}
                  >
                    {selected ? <Icon name="check" /> : <span className="sidebar-venue-dot" />}
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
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
