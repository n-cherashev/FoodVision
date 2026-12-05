import { Link } from "react-router-dom";
import type { Venue } from "@/shared/api/contracts";
import { Icon } from "@/shared/ui/Icon";
import { useAppData } from "@/app/providers/DataProvider";
import { PAGE_TITLES } from "@/app/router/routes";
import { useRouter } from "@/app/router/RouterContext";

interface TopbarProps {
  venues: Venue[];
  hasNewEvents: boolean;
  onOpenMenu: () => void;
  onOpenPeriod: () => void;
}

export function Topbar({
  venues,
  hasNewEvents,
  onOpenMenu,
  onOpenPeriod,
}: TopbarProps) {
  const { page, restaurant, period, url, go } = useRouter();
  const { backendConnected } = useAppData();

  const periodBtnLabel =
    period === "today"
      ? "Сегодня"
      : period === "yesterday"
        ? "Вчера"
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
          {backendConnected ? "Live · Backend + CV" : "Подключение к backend…"}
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

        <Link
          className="btn ghost icon-only bell"
          to={url("events", { eventStatus: "new" })}
          aria-label="Новые события"
        >
          <Icon name="bell" />
          {hasNewEvents ? <span className="bell-count" /> : null}
        </Link>
      </div>
    </header>
  );
}
