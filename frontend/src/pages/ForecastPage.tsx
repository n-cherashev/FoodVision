import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { ForecastForm } from "@/features/shift-forecast/ForecastForm";
import { formatShortDate } from "@/shared/lib/format";
import { getHourlyOccupancy } from "@/shared/mocks/baselineData";
import { getScopeVenueIds, getVenueName } from "@/shared/mocks/directory";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function ForecastPage() {
  const { restaurant, period, periodLabel, dataDate, params, go } = useRouter();
  const { allTables, staff, allEvents, reviews, rules, plans, savePlan, saveReport } =
    useAppData();

  const planDate = params.get("planDate") ?? "2026-12-05";
  const norm = Number(params.get("norm")) || rules.guests;
  const min = Number(params.get("min")) || rules.min;

  const isSaturday = new Date(`${planDate}T12:00:00`).getDay() === 6;
  const values = getHourlyOccupancy(restaurant, period, isSaturday ? 10 : 4);
  const peak = Math.max(...values);
  const need = Math.max(min, Math.ceil(peak / norm));
  const venueCount = getScopeVenueIds(restaurant).length;
  const currentWaiters = 3 * venueCount;
  const delta = need - currentWaiters;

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
      staff,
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
        subtitle="Прогноз посещаемости и рекомендуемый состав команды по должностям."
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
          { label: "Ожидаемый пик", value: `${peak} гостей`, sub: "Одновременно · 20:00" },
          { label: "Официантов в пик", value: need, sub: `При нормативе ${norm} гостей` },
          {
            label: "Текущий состав",
            value: currentWaiters,
            sub: "Официантов в выбранных ресторанах",
          },
          {
            label: "Изменение к текущей смене",
            value: `${delta > 0 ? "+" : ""}${delta}`,
            sub: "Официанта в часы пик",
            tone: delta > 0 ? "warn" : "good",
          },
        ]}
      />

      <div className="two-col">
        <Panel
          title="Прогноз по часам"
          subtitle={`${formatShortDate(planDate)} · 10:00–22:00`}
        >
          <div className="panel-body">
            <HourlyChart values={values} forecast />
            <div className="legend">
              <span>
                <i className="current" />
                Прогноз гостей в зале
              </span>
            </div>
            <div className="forecast-source">
              Основа: профиль посещений сопоставимых дней недели за 4 недели. В демонстрации
              показан расчётный сценарий.
            </div>
          </div>
        </Panel>

        <Panel
          title="Рекомендуемый состав"
          subtitle="Рекомендация на часы высокой нагрузки"
          note="Для кухни и бара сохраняется минимальный состав. Дополнительная потребность рассчитывается по заказам после подключения POS."
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Должность</th>
                  <th>Сейчас</th>
                  <th>В пик</th>
                  <th>Основание</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Официант</td>
                  <td>{currentWaiters}</td>
                  <td>
                    <strong>{need}</strong>
                  </td>
                  <td>
                    ⌈{peak} / {norm}⌉, минимум {min}
                  </td>
                </tr>
                <tr>
                  <td>Хостес</td>
                  <td>{venueCount}</td>
                  <td>{venueCount}</td>
                  <td>Минимальный состав</td>
                </tr>
                <tr>
                  <td>Бармен</td>
                  <td>{venueCount}</td>
                  <td>{venueCount}</td>
                  <td>Минимальный состав</td>
                </tr>
                <tr>
                  <td>Повар</td>
                  <td>{3 * venueCount}</td>
                  <td>{3 * venueCount}</td>
                  <td>Минимальный состав</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="panel-body">
            <div className="recommendation">
              <Icon name="info" />
              <span>
                {delta > 0
                  ? `К вечернему пику потребуется ещё ${delta} официанта. `
                  : "Текущий состав покрывает прогнозируемый пик. "}
                Управляющий утверждает итоговый план.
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
          <Panel title="Сохранённые планы" subtitle="Планы сохранены в этом браузере">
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
