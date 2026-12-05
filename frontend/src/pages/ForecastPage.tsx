import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { ForecastForm } from "@/features/shift-forecast/ForecastForm";
import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";
import { formatShortDate } from "@/shared/lib/format";
import { getVenueName } from "@/shared/mocks/directory";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function ForecastPage() {
  const { restaurant, period, periodLabel, dataDate, params, go } = useRouter();
  const {
    allTables,
    allEvents,
    hourlyOccupancyByVenue,
    summaryByVenue,
    reviews,
    rules,
    plans,
    savePlan,
    saveReport,
  } = useAppData();

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const defaultPlanDate = tomorrow.toISOString().slice(0, 10);

  const planDate = params.get("planDate") ?? defaultPlanDate;
  const norm = Number(params.get("norm")) || rules.guests;
  const min = Number(params.get("min")) || rules.min;

  const hourlyPoints = aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant);
  const hourlyPeak = Math.max(0, ...hourlyPoints.map((p) => p.maxGuests));
  const summaryPeak =
    restaurant === "all"
      ? summaryByVenue.pat.peakGuests + summaryByVenue.pok.peakGuests
      : summaryByVenue[restaurant].peakGuests;
  const peak = Math.max(summaryPeak, hourlyPeak);
  const peakHourPoint = hourlyPoints.reduce(
    (best, cur) => (cur.maxGuests > best.maxGuests ? cur : best),
    hourlyPoints[0] ?? { label: "—", maxGuests: 0, hasData: false }
  );

  const need = peak > 0 ? Math.max(min, Math.ceil(peak / norm)) : min;
  const totalSeats = allTables.reduce((s, t) => s + t.capacity, 0);

  function handleExport() {
    const report = createAndDownloadReport({
      module: "occupancy",
      withMetrics: true,
      withEvents: true,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: null,
      tables: allTables,
      hourlyOccupancy: hourlyPoints,
      events: allEvents,
      reviews,
      rules,
      forecastContext: { planDate, peak, norm, need },
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title="Планирование смен"
        subtitle="Расчёт потребности в официантах по фактической пиковой загрузке из API."
        onExport={handleExport}
      />

      <ForecastForm
        planDate={planDate}
        norm={norm}
        min={min}
        onApply={(next) =>
          go(
            "forecast",
            {
              planDate: next.planDate,
              norm: String(next.norm),
              min: String(next.min),
            },
            true
          )
        }
      />

      <StatStrip
        items={[
          {
            label: "Зафиксированный пик",
            value: `${peak} гостей`,
            sub: peak > 0 ? `Пиковый час: ${peakHourPoint.label}` : "Нет наблюдений за период",
          },
          {
            label: "Официантов в пик",
            value: need,
            sub: `⌈${peak} / ${norm}⌉, минимум ${min}`,
          },
          {
            label: "Вместимость зала",
            value: `${totalSeats} мест`,
            sub: `Столов в разметке: ${allTables.length}`,
          },
          {
            label: "Минимальный состав",
            value: min,
            sub: "Согласно нормативам ресторана",
            tone: "good",
          },
        ]}
      />

      <div className="two-col">
        <Panel
          title="Почасовой профиль загрузки"
          subtitle={`${formatShortDate(planDate)} · по фактическим данным из БД`}
        >
          <div className="panel-body">
            <HourlyChart points={hourlyPoints} forecast />
            <div className="legend">
              <span>
                <i className="current" />
                Макс. гостей по часам
              </span>
            </div>
            <div className="forecast-source">
              Основа расчёта: фактические снимки загрузки из PostgreSQL за выбранный период.
            </div>
          </div>
        </Panel>

        <Panel
          title="Рекомендация по составу"
          subtitle="Расчёт потребности на основе пикового числа гостей и нормативов"
          note="Штатное расписание и табель смен не подключены; отображается расчётная потребность по залу."
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Показатель</th>
                  <th>Значение</th>
                  <th>Основание</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Пик гостей (факт)</td>
                  <td>
                    <strong>{peak}</strong>
                  </td>
                  <td>По снимкам видеоаналитики</td>
                </tr>
                <tr>
                  <td>Норматив нагрузки</td>
                  <td>{norm} гост.</td>
                  <td>На одного официанта</td>
                </tr>
                <tr>
                  <td>Рекомендовано официантов</td>
                  <td>
                    <strong>{need}</strong>
                  </td>
                  <td>
                    max({min}, ⌈{peak} / {norm}⌉)
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="panel-body">
            <div className="recommendation">
              <Icon name="info" />
              <span>
                {peak > 0
                  ? `При пике ${peak} гостей достаточно ${need} официантов (с учётом минимума ${min}).`
                  : `Пока нет зафиксированных пиков, применяется минимальный состав — ${min} официантов.`}
              </span>
            </div>
            <button
              type="button"
              className="btn primary"
              style={{ marginTop: 14 }}
              onClick={() =>
                savePlan({
                  date: planDate,
                  need,
                  peak,
                  venue: getVenueName(restaurant),
                  saved: new Date().toLocaleString("ru-RU", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                })
              }
            >
              <Icon name="check" />
              Сохранить план
            </button>
          </div>
        </Panel>
      </div>

      {plans.length ? (
        <div style={{ marginTop: 22 }}>
          <Panel title="Сохранённые планы" subtitle="Планы сохранены в PostgreSQL">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Дата смены</th>
                    <th>Ресторан</th>
                    <th>Пик гостей</th>
                    <th>Официантов</th>
                    <th>Сохранён</th>
                  </tr>
                </thead>
                <tbody>
                  {plans.slice(0, 5).map((p) => (
                    <tr key={`${p.venue}-${p.date}`}>
                      <td>{formatShortDate(p.date)}</td>
                      <td>{p.venue}</td>
                      <td>{p.peak}</td>
                      <td>{p.need}</td>
                      <td>{p.saved}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      ) : null}
    </>
  );
}
