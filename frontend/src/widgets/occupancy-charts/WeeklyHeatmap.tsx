const HOURS = [10, 12, 14, 16, 18, 20, 21, 22];
const DAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

interface WeeklyHeatmapProps {
  onSelectHour: (hour: string) => void;
}

export function WeeklyHeatmap({ onSelectHour }: WeeklyHeatmapProps) {
  return (
    <div className="panel-body">
      <div className="heatmap">
        <span />
        {HOURS.map((h) => (
          <span key={h}>{h}</span>
        ))}
        {DAYS.map((day, dIdx) => (
          <FragmentRow
            key={day}
            day={day}
            dayIndex={dIdx}
            onSelectHour={onSelectHour}
          />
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

function FragmentRow({
  day,
  dayIndex,
  onSelectHour,
}: {
  day: string;
  dayIndex: number;
  onSelectHour: (hour: string) => void;
}) {
  return (
    <>
      <span>{day}</span>
      {HOURS.map((h, i) => {
        const value = 15 + ((dayIndex * 13 + i * 9) % 65);
        const level = Math.ceil(value / 20);
        const targetHour = h === 21 || h === 22 ? "20" : String(h);
        return (
          <button
            key={`${day}-${h}`}
            type="button"
            className={`heat-${level}`}
            aria-label={`${day}, ${h}:00, загрузка ${value}%`}
            title={`${day} · ${h}:00 · ${value}%`}
            onClick={() => onSelectHour(targetHour)}
          >
            {value}
          </button>
        );
      })}
    </>
  );
}
