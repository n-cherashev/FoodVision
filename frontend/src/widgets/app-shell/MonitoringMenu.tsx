import { Link } from "react-router-dom";
import { Icon, type IconName } from "@/shared/ui/Icon";
import { useRouter } from "@/app/router/RouterContext";
import type { AppRoutePage } from "@/app/router/routes";
import { PagePeriodButton } from "@/widgets/app-shell/PagePeriodButton";

type MonitoringPage = "service" | "occupancy" | "staff";

const TABS: Array<{ page: MonitoringPage; label: string; icon: IconName }> = [
  { page: "service", label: "Статус столов", icon: "cup" },
  { page: "occupancy", label: "Загрузка зала", icon: "table" },
  { page: "staff", label: "Работа персонала", icon: "users" },
];

export function MonitoringMenu({ active }: { active: MonitoringPage }) {
  const { url, page } = useRouter();

  return (
    <div className="mmenu">
      <div className="mmenu-left">
        <Link className="mmenu-back" to={url("monitoring" as AppRoutePage)} aria-label="Все камеры">
          <Icon name="back" />
        </Link>
        <h1>Мониторинг</h1>
        <PagePeriodButton className="monitoring-period-trigger" />
      </div>

      <div className="mmenu-tabs" role="tablist" aria-label="Разделы мониторинга">
        {TABS.map((tab) => {
          const isActive = page === tab.page || active === tab.page;
          return (
            <Link
              key={tab.page}
              role="tab"
              aria-selected={isActive}
              className={`mmenu-tab ${isActive ? "is-active" : ""}`.trim()}
              to={url(tab.page as AppRoutePage)}
            >
              <Icon name={tab.icon} />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
