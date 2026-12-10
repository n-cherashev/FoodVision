import { Icon } from "@/shared/ui/Icon";

export interface KpiCardData {
  value: string;
  title: string;
  unit?: string;
  /** Change against the previous comparable period. Rendered only when known. */
  delta?: {
    label: string;
    direction: "up" | "down";
    good?: boolean;
  };
}

interface KpiCardProps {
  card: KpiCardData;
}

/** Grey metric plate with a white value box, title and chips. */
export function KpiCard({ card }: KpiCardProps) {
  return (
    <article className="kpi-card">
      <div className="kpi-value-box num">{card.value}</div>
      <div className="kpi-body">
        <p className="kpi-title">{card.title}</p>
        <div className="kpi-chips">
          {card.unit ? <span className="kpi-chip is-unit">{card.unit}</span> : null}
          {card.delta ? (
            <span className={`kpi-chip is-delta ${card.delta.good ? "is-good" : "is-bad"}`.trim()}>
              <Icon name="up" />
              {card.delta.label}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}

interface KpiStripProps {
  title: string;
  cards: KpiCardData[];
}

/** White panel with a headline and a row of grey metric plates (`Frame 86`). */
export function KpiStrip({ title, cards }: KpiStripProps) {
  if (!cards.length) return null;
  return (
    <section className="kpi-strip">
      <h2 className="kpi-strip-title">{title}</h2>
      <div className="kpi-row">
        {cards.map((card) => (
          <KpiCard card={card} key={card.title} />
        ))}
      </div>
    </section>
  );
}
