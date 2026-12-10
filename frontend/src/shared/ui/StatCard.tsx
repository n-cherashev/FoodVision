import { Icon, type IconName } from "@/shared/ui/Icon";

export interface StatItem {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "good" | "warn" | "critical" | "";
}

interface StatStripProps {
  items: StatItem[];
}

/** Compact metrics strip kept for secondary screens. */
export function StatStrip({ items }: StatStripProps) {
  return (
    <div className="stats">
      {items.map((item) => (
        <div className="stat" key={item.label}>
          <div className="stat-label">{item.label}</div>
          <div className="stat-value num">{item.value}</div>
          <div className={`stat-sub ${item.tone ?? ""}`.trim()}>
            <span className="stat-dot" aria-hidden="true" />
            <span>{item.sub ?? "За выбранный период"}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

interface StatSummaryPanelProps {
  title: string;
  icon?: IconName;
  items: StatItem[];
}

/**
 * "Текущая статистика по …" — white panel with a headline and a row of
 * metric cards (Figma `Frame 43` / `Frame 87`).
 */
export function StatSummaryPanel({ title, icon = "chart", items }: StatSummaryPanelProps) {
  return (
    <section className="stat-panel">
      <h2 className="stat-panel-title">
        <Icon name={icon} />
        <span>{title}</span>
      </h2>
      <div className="stat-cards">
        {items.map((item) => (
          <article className="stat-card" key={item.label}>
            <span className="stat-card-label">{item.label}</span>
            <span className="stat-card-value num">{item.value}</span>
            {item.sub ? (
              <span className={`stat-card-sub ${item.tone ?? ""}`.trim()}>
                <i aria-hidden="true" />
                <span>{item.sub}</span>
              </span>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
