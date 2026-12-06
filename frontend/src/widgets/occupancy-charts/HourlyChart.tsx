import type { HourlyOccupancyPoint } from "@/shared/api/contracts";

interface HourlyChartProps {
  points: HourlyOccupancyPoint[];
  baselinePoints?: HourlyOccupancyPoint[];
  forecast?: boolean;
}

const DEFAULT_HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];

export function HourlyChart({
  points,
  baselinePoints,
  forecast = false,
}: HourlyChartProps) {
  const series: HourlyOccupancyPoint[] =
    points.length > 0
      ? points
      : DEFAULT_HOURS.map((hour) => ({
          hour,
          label: `${hour}:00`,
          avgGuests: 0,
          maxGuests: 0,
          occupancyPct: 0,
          samplesCount: 0,
          hasData: false,
        }));

  const width = 560;
  const height = 200;
  const pad = 34;
  const values = series.map((p) => p.maxGuests);
  const baselineValues = (baselinePoints ?? []).map((p) => p.maxGuests);
  const rawMax = Math.max(0, ...values, ...baselineValues);
  const maxVal = Math.max(4, Math.ceil(rawMax / 4) * 4);
  const step = (width - 2 * pad) / Math.max(1, series.length - 1);

  const coords = series.map((p, i) => ({
    x: pad + i * step,
    y: height - 30 - (p.maxGuests / maxVal) * (height - 55),
    point: p,
  }));

  const baselineMap = new Map((baselinePoints ?? []).map((b) => [b.hour, b]));
  const hasBaseline = Boolean(baselinePoints && baselinePoints.some((b) => b.hasData));
  const baselineStr = hasBaseline
    ? series
        .map((p, i) => {
          const b = baselineMap.get(p.hour);
          const val = b?.maxGuests ?? 0;
          const x = pad + i * step;
          const y = height - 30 - (val / maxVal) * (height - 55);
          return `${x},${y}`;
        })
        .join(" ")
    : "";

  const pointsStr = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const hasAnyData = series.some((p) => p.hasData);

  return (
    <svg
      className="chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={forecast ? "Прогноз гостей по часам" : "Количество гостей по часам"}
    >
      {[0, 0.5, 1].map((k) => {
        const y = height - 30 - k * (height - 55);
        return (
          <g key={k}>
            <line className="grid" x1={pad} x2={width - pad + 10} y1={y} y2={y} />
            <text x={4} y={y + 4}>
              {Math.round(maxVal * k)}
            </text>
          </g>
        );
      })}
      {hasBaseline ? (
        <polyline
          points={baselineStr}
          fill="none"
          stroke="#9aa3af"
          strokeWidth="1.75"
          strokeDasharray="4 4"
        />
      ) : null}
      {hasAnyData ? (
        <>
          <polygon
            points={`${pad},170 ${pointsStr} ${coords[coords.length - 1]?.x ?? pad},170`}
            fill="#ffd33d"
            opacity="0.16"
          />
          <polyline
            points={pointsStr}
            fill="none"
            stroke="#d3aa18"
            strokeWidth="2.5"
            strokeDasharray={forecast ? "6 5" : undefined}
          />
        </>
      ) : null}
      {coords.map((c, i) => (
        <g key={c.point.hour}>
          {i % 2 === 0 || i === coords.length - 1 ? (
            <text x={c.x} y={193} textAnchor="middle">
              {c.point.hour}:00
            </text>
          ) : null}
          {c.point.hasData ? (
            <circle cx={c.x} cy={c.y} r="3.5" fill="#d3aa18">
              <title>
                {c.point.label} · макс. {c.point.maxGuests} (ср. {c.point.avgGuests}) гостей
              </title>
            </circle>
          ) : (
            <circle cx={c.x} cy={c.y} r="2" fill="#cbd5e1">
              <title>{c.point.label} · нет наблюдений</title>
            </circle>
          )}
        </g>
      ))}
    </svg>
  );
}
