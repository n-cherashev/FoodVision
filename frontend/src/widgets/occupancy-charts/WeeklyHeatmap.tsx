import type { DailyHourlyRow } from "@/shared/api/contracts";
import { EmptyState } from "@/shared/ui/EmptyState";

interface WeeklyHeatmapProps {
  rows: DailyHourlyRow[];
  onSelectHour: (hour: string) => void;
}

export function WeeklyHeatmap({ rows, onSelectHour }: WeeklyHeatmapProps) {
  if (rows.length === 0) {
    return (
      <div className="panel-body">
        <EmptyState
          iconName="chart"
          title="Пока нет данных за выбранные дни"
          description="Запустите наблюдение за камерой, чтобы система зафиксировала фактическую загрузку по часам."
        />
      </div>
    );
  }

  const hours = rows[0].hours;

  return (
    <div className="panel-body">
      <div
        className="heatmap"
        style={{
          gridTemplateColumns: `76px repeat(${hours.length}, minmax(26px, 1fr))`,
        }}
      >
        <span />
        {hours.map((h) => (
          <span key={h.hour} style={{ textAlign: "center" }}>
            {h.hour}
          </span>
        ))}
        {rows.map((row) => (
          <DayRow key={row.date} row={row} onSelectHour={onSelectHour} />
        ))}
      </div>
      <div className="legend" style={{ marginTop: 15 }}>
        <span>Меньше гостей</span>
        <span>
          <i style={{ background: "#fff4cb" }} />
          <i style={{ background: "#f6d45a" }} />
          <i style={{ background: "#a78a26" }} />
        </span>
        <span>Больше гостей</span>
      </div>
    </div>
  );
}

function DayRow({
  row,
  onSelectHour,
}: {
  row: DailyHourlyRow;
  onSelectHour: (hour: string) => void;
}) {
  return (
    <>
      <span>{row.dayLabel}</span>
      {row.hours.map((h) => {
        const level = h.hasData ? Math.min(4, Math.max(1, Math.ceil(h.occupancyPct / 25))) : 0;
        const title = h.hasData
          ? `${row.dayLabel} · ${h.label} · ${h.occupancyPct}% (макс. ${h.maxGuests}, ср. ${h.avgGuests} гост.)`
          : `${row.dayLabel} · ${h.label} · нет наблюдений`;
        return (
          <button
            key={`${row.date}-${h.hour}`}
            type="button"
            className={level > 0 ? `heat-${level}` : "empty"}
            aria-label={title}
            title={title}
            onClick={() => onSelectHour(String(h.hour))}
          >
            {h.hasData ? `${h.occupancyPct}%` : "—"}
          </button>
        );
      })}
    </>
  );
}
