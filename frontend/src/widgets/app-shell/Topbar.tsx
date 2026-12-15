import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@/shared/ui/Icon";
import { useAppData } from "@/app/providers/DataProvider";
import { PAGE_TITLES, type AppRoutePage } from "@/app/router/routes";
import { useRouter } from "@/app/router/RouterContext";
import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";

interface TopbarProps {
  hasNewEvents: boolean;
  criticalAlertsCount?: number;
  onOpenMenu: () => void;
}

interface Crumb {
  label: string;
  page?: AppRoutePage;
}

function buildCrumbs(page: AppRoutePage): Crumb[] {
  if (page === "monitoring") {
    return [{ label: "Платформа", page: "home" }, { label: PAGE_TITLES.monitoring }];
  }
  if (page === "service" || page === "occupancy" || page === "staff") {
    return [
      { label: "Платформа", page: "home" },
      { label: PAGE_TITLES.monitoring, page: "monitoring" },
      { label: PAGE_TITLES[page] },
    ];
  }
  return [{ label: "Платформа", page: "home" }, { label: PAGE_TITLES[page] }];
}

export function Topbar({
  hasNewEvents,
  criticalAlertsCount = 0,
  onOpenMenu,
}: TopbarProps) {
  const { page, restaurant, period, periodLabel, dataDate, url } = useRouter();
  const {
    allTables,
    allEvents,
    hourlyOccupancyByVenue,
    reviews,
    rules,
    saveReport,
  } = useAppData();

  const crumbs = buildCrumbs(page);
  const isCamerasPage = page === "monitoring";
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  function handleExport() {
    const report = createAndDownloadReport({
      module: "all",
      withMetrics: true,
      withEvents: true,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: null,
      tables: allTables,
      hourlyOccupancy: aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant),
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <header className={`topbar ${isCamerasPage ? "is-tall" : ""} ${page === "home" ? "is-dashboard" : ""}`.trim()}>
      <button
        type="button"
        className="btn ghost icon-only mobile-menu"
        aria-label="Открыть меню"
        onClick={onOpenMenu}
      >
        <Icon name="menu" />
      </button>

      <nav className="crumbs" aria-label="Хлебные крошки">
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          return (
            <span className="crumb" key={`${crumb.label}-${index}`}>
              {index > 0 ? <Icon name="chevron" className="crumb-sep" /> : null}
              {crumb.page && !isLast ? (
                <Link to={url(crumb.page)}>{crumb.label}</Link>
              ) : (
                <span className={isLast ? "crumb-current" : "crumb-muted"}>{crumb.label}</span>
              )}
            </span>
          );
        })}
      </nav>

      <div className="top-actions">
        {isCamerasPage ? (
          <button type="button" className="btn ghost top-export" onClick={handleExport}>
            <Icon name="download" />
            <span>Выгрузить Excel</span>
          </button>
        ) : null}

        <span className="topbar-current-time" aria-label="Текущая дата и время">
          {now.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}, {now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        </span>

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
