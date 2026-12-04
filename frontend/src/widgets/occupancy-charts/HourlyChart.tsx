interface HourlyChartProps {
  values: number[];
  forecast?: boolean;
}

export function HourlyChart({ values, forecast = false }: HourlyChartProps) {
  const width = 560;
  const height = 200;
  const pad = 30;
  const maxVal = Math.max(20, Math.ceil(Math.max(...values) / 20) * 20);
  const step = (width - 2 * pad) / Math.max(1, values.length - 1);

  const coords = values.map((v, i) => ({
    x: pad + i * step,
    y: height - 30 - (v / maxVal) * (height - 55),
    value: v,
    hour: 10 + i,
  }));

  const pointsStr = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const observedStr = coords
    .slice(0, 6)
    .map((c) => `${c.x},${c.y}`)
    .join(" ");
  const projectedStr = coords
    .slice(5)
    .map((c) => `${c.x},${c.y}`)
    .join(" ");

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
            <line className="grid" x1={30} x2={540} y1={y} y2={y} />
            <text x={4} y={y + 4}>
              {Math.round(maxVal * k)}
            </text>
          </g>
        );
      })}
      <polygon points={`30,170 ${pointsStr} 530,170`} fill="#ffd33d" opacity="0.16" />
      {forecast ? (
        <polyline
          points={pointsStr}
          fill="none"
          stroke="#d3aa18"
          strokeWidth="2.5"
          strokeDasharray="6 5"
        />
      ) : (
        <>
          <polyline points={observedStr} fill="none" stroke="#d3aa18" strokeWidth="2.5" />
          <polyline
            points={projectedStr}
            fill="none"
            stroke="#d3aa18"
            strokeWidth="2.5"
            strokeDasharray="6 5"
          />
        </>
      )}
      {coords.map((c, i) => (
        <g key={c.hour}>
          {i % 2 === 0 ? (
            <text x={c.x} y={193} textAnchor="middle">
              {c.hour}:00
            </text>
          ) : null}
          <circle cx={c.x} cy={c.y} r="3" fill="#d3aa18">
            <title>
              {c.hour}:00 · {c.value} гостей
            </title>
          </circle>
        </g>
      ))}
    </svg>
  );
}
