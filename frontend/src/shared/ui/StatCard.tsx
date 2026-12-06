export interface StatItem {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "good" | "warn" | "critical" | "";
}

interface StatStripProps {
  items: StatItem[];
}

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
