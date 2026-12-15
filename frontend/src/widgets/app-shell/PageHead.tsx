import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@/shared/ui/Icon";
import { getVenueName } from "@/shared/mocks/directory";
import { useRouter } from "@/app/router/RouterContext";
import { PagePeriodButton } from "@/widgets/app-shell/PagePeriodButton";

interface PageHeadProps {
  title: string;
  subtitle: string;
  extra?: ReactNode;
  hideEyebrow?: boolean;
  showPeriodControl?: boolean;
  backTo?: string;
  backLabel?: string;
  onExport: () => void;
}

export function PageHead({
  title,
  subtitle,
  extra,
  hideEyebrow = false,
  showPeriodControl = false,
  backTo,
  backLabel = "Назад",
  onExport,
}: PageHeadProps) {
  const { restaurant, periodLabel } = useRouter();

  return (
    <div className="page-head">
      <div>
        {!hideEyebrow ? (
          <div className="eyebrow">
            <Icon name="location" />
            {getVenueName(restaurant)}
            <span className="dot-separator">/</span>
            {periodLabel}
          </div>
        ) : null}
        <div className="page-head-title-row">
          {backTo ? (
            <Link className="back-btn" to={backTo} aria-label={backLabel} title={backLabel}>
              <Icon name="back" />
            </Link>
          ) : null}
          <h1>{title}</h1>
        </div>
        <p>{subtitle}</p>
      </div>
      <div className="head-actions">
        {extra}
        {showPeriodControl ? <PagePeriodButton /> : null}
        <button
          type="button"
          className="btn"
          aria-label="Выгрузить аналитику в Excel"
          onClick={onExport}
        >
          <Icon name="download" />
          <span>Выгрузить Excel</span>
        </button>
      </div>
    </div>
  );
}
