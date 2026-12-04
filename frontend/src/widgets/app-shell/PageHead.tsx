import type { ReactNode } from "react";
import { Icon } from "@/shared/ui/Icon";
import { getVenueName } from "@/shared/mocks/directory";
import { useRouter } from "@/app/router/RouterContext";

interface PageHeadProps {
  title: string;
  subtitle: string;
  extra?: ReactNode;
  onExport: () => void;
}

export function PageHead({ title, subtitle, extra, onExport }: PageHeadProps) {
  const { restaurant, periodLabel } = useRouter();

  return (
    <div className="page-head">
      <div>
        <div className="eyebrow">
          <Icon name="location" />
          {getVenueName(restaurant)}
          <span className="dot-separator">/</span>
          {periodLabel}
        </div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="head-actions">
        {extra}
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
