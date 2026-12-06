import { useEffect, useState } from "react";
import type { HourlyOccupancyPoint, ShiftForecastResponse } from "@/shared/api/contracts";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { ForecastForm } from "@/features/shift-forecast/ForecastForm";
import { aggregateHourlyOccupancy, fetchShiftForecast } from "@/shared/api/backendClient";
import { formatShortDate } from "@/shared/lib/format";
import { getVenueName } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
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
    staffPosts,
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

  const [forecast, setForecast] = useState<ShiftForecastResponse | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingForecast(true);
    void fetchShiftForecast({ date: planDate, restaurant, norm, min })
      .then((res) => {
        if (active) setForecast(res);
      })
      .catch(() => {
        if (active) setForecast(null);
      })
      .finally(() => {
        if (active) setLoadingForecast(false);
      });
    return () => {
      active = false;
    };
  }, [min, norm, planDate, restaurant]);

  const fallbackHourly = aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant);
  const hourlyPoints: HourlyOccupancyPoint[] = forecast
    ? forecast.hours.map((h) => ({
        hour: h.hour,
        label: h.label,
        avgGuests: h.expectedAvgGuests,
        maxGuests: h.expectedPeakGuests,
        occupancyPct: h.expectedOccupancyPct,
        samplesCount: h.hasData ? 1 : 0,
        hasData: h.hasData,
      }))
    : fallbackHourly;

  const hourlyPeak = Math.max(0, ...hourlyPoints.map((p) => p.maxGuests));
  const summaryPeak =
    restaurant === "all"
      ? summaryByVenue.pat.peakGuests + summaryByVenue.pok.peakGuests
      : summaryByVenue[restaurant].peakGuests;
  const peak = forecast ? forecast.peakGuests : Math.max(summaryPeak, hourlyPeak);
  const peakHourPoint = hourlyPoints.reduce(
    (best, cur) => (cur.maxGuests > best.maxGuests ? cur : best),
    hourlyPoints[0] ?? { label: "—", maxGuests: 0, hasData: false }
  );

  const need = forecast
    ? forecast.recommendedRoles.waiters
    : peak > 0
      ? Math.max(min, Math.ceil(peak / norm))
      : min;
  const totalSeats = allTables.reduce((s, t) => s + t.capacity, 0);

  const activePosts = staffPosts.filter((p) => p.zoneType === "staff_post" && p.presentNow);
  const countActiveRole = (keywords: string[]) =>
    activePosts.filter((p) =>
      keywords.some((kw) => p.role.toLowerCase().includes(kw))
    ).length;

  const recommendedRoleSummary = [
    {
      role: "Официанты",
      now: countActiveRole(["офиц", "зал"]),
      peakCount: forecast ? forecast.recommendedRoles.waiters : need,
    },
    {
      role: "Хостес",
      now: countActiveRole(["хостес", "вход"]),
      peakCount: forecast ? forecast.recommendedRoles.hostess : peak >= norm ? 1 : 0,
    },
    {
      role: "Бармен",
      now: countActiveRole(["бар"]),
      peakCount: forecast ? forecast.recommendedRoles.bartenders : 1,
    },
  ];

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
        subtitle="Почасовой прогноз по дню недели из истории occupancy_snapshots (до 8 недель) и расчёт штата по ролям."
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
        onReset={() => go("forecast")}
      />

      <StatStrip
        items={[
          {
            label: "Прогнозный пик",
            value: `${peak} гостей`,
            sub:
              peak > 0
                ? `Пиковый час: ${peakHourPoint.label} · история: ${forecast?.historyDaysCount ?? 1} дн.`
                : "Нет исторических наблюдений",
          },
          {
            label: "Официантов в пик",
            value: need,
            sub: `⌈${peak} / ${norm}⌉, минимум ${min}`,
          },
          {
            label: "Вся смена в пик",
            value: forecast ? forecast.recommendedRoles.total : need + 1,
            sub: forecast
              ? `Офиц: ${forecast.recommendedRoles.waiters} · Хостес: ${forecast.recommendedRoles.hostess} · Бар: ${forecast.recommendedRoles.bartenders}`
              : `Вместимость зала: ${totalSeats} мест`,
          },
          {
            label: "Пики и спады",
            value: forecast
              ? `${forecast.peakIntervals.length} / ${forecast.lowLoadIntervals.length}`
              : "—",
            sub: "Пиковых / тихих часов в прогнозе",
            tone: "good",
          },
        ]}
      />

      <div className="two-col">
        <Panel
          title="Почасовой прогноз загрузки"
          subtitle={`${formatShortDate(planDate)} (${forecast?.dayOfWeek ?? ""}) · ${
            forecast?.usedSameWeekdayOnly
              ? "по тем же дням недели за 8 недель"
              : "по накопленной истории за 8 недель"
          }`}
        >
          <div className="panel-body">
            <HourlyChart points={hourlyPoints} forecast />
            <div className="legend">
              <span>
                <i className="current" />
                Прогноз пика гостей по часам {loadingForecast ? "(обновление…)" : ""}
              </span>
            </div>
            {forecast ? (
              <div className="stack" style={{ marginTop: 12, gap: 8 }}>
                <div className="recommendation">
                  <Icon name="alert" />
                  <span>
                    <strong>Усилить смену (пики):</strong>{" "}
                    {forecast.peakIntervals.length > 0
                      ? forecast.peakIntervals
                          .map((p) => `${p.label} (${p.expectedPeakGuests} г., нужно ${p.recommendedWaiters} офиц.)`)
                          .join("; ")
                      : "выраженных пиковых часов не выявлено."}
                  </span>
                </div>
                <div className="recommendation">
                  <Icon name="info" />
                  <span>
                    <strong>Можно сократить штат (низкая загрузка):</strong>{" "}
                    {forecast.lowLoadIntervals.length > 0
                      ? forecast.lowLoadIntervals
                          .map((p) => `${p.label} (${p.occupancyPct}%, ${p.expectedPeakGuests} г.)`)
                          .join("; ")
                      : "периодов низкой загрузки (≤25%) не выявлено."}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </Panel>

        <Panel
          title="Рекомендуемый состав"
          subtitle="Сводка по ролям и распределение по полусменам из RulesConfig"
          note="Итоговое расписание утверждает управляющий; прогноз служит ориентиром."
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Должность</th>
                  <th>Сейчас</th>
                  <th>В пик</th>
                </tr>
              </thead>
              <tbody>
                {recommendedRoleSummary.map((item) => (
                  <tr key={item.role}>
                    <td>
                      <strong>{item.role}</strong>
                    </td>
                    <td className="num">{activePosts.length > 0 ? item.now : "—"}</td>
                    <td className="num">
                      <strong>{item.peakCount}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="table-wrap" style={{ borderTop: "1px solid var(--line)" }}>
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Полусмена</th>
                  <th>Пик / Ср.</th>
                  <th>Официанты</th>
                  <th>Хостес</th>
                  <th>Бар</th>
                  <th>Всего</th>
                </tr>
              </thead>
              <tbody>
                {(forecast?.halfShifts ?? []).map((hs) => (
                  <tr key={hs.title}>
                    <td>
                      <strong>{hs.title}</strong>
                      <div className="small muted">{hs.range}</div>
                    </td>
                    <td className="num">
                      {hs.peakGuests} / {hs.avgGuests}
                    </td>
                    <td>
                      <strong>{hs.waiters}</strong>
                    </td>
                    <td>{hs.hostess}</td>
                    <td>{hs.bartenders}</td>
                    <td>
                      <strong>{hs.totalStaff}</strong>
                    </td>
                  </tr>
                ))}
                {!forecast ? (
                  <tr>
                    <td>Вся смена</td>
                    <td>{peak}</td>
                    <td>{need}</td>
                    <td>{peak >= norm ? 1 : 0}</td>
                    <td>1</td>
                    <td>{need + (peak >= norm ? 1 : 0) + 1}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="panel-body">
            <button
              type="button"
              className="btn primary"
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

      {forecast ? (
        <div style={{ marginTop: 22 }}>
          <Panel
            title="Почасовой расчёт потребности по ролям"
            subtitle="Подсветка пиковых интервалов (усиление) и спадов нагрузки (сокращение)"
          >
            <div className="table-wrap">
              <table className="data-table compact-table">
                <thead>
                  <tr>
                    <th>Час</th>
                    <th>Ср. гостей</th>
                    <th>Пик гостей</th>
                    <th>Загрузка</th>
                    <th>Интервал</th>
                    <th>Официанты</th>
                    <th>Хостес</th>
                    <th>Бар</th>
                    <th>Итого</th>
                  </tr>
                </thead>
                <tbody>
                  {forecast.hours.map((h) => (
                    <tr key={h.hour}>
                      <td className="num">
                        <strong>{h.label}</strong>
                      </td>
                      <td className="num">{h.hasData ? h.expectedAvgGuests : "—"}</td>
                      <td className="num">{h.hasData ? h.expectedPeakGuests : "—"}</td>
                      <td className="num">{h.hasData ? `${h.expectedOccupancyPct}%` : "—"}</td>
                      <td>
                        {h.loadZone === "peak" ? (
                          <Badge color="red">Пик · усилить</Badge>
                        ) : h.loadZone === "low" ? (
                          <Badge color="green">Спад · сократить</Badge>
                        ) : h.loadZone === "normal" ? (
                          <Badge color="amber">Стандарт</Badge>
                        ) : (
                          <Badge>Нет данных</Badge>
                        )}
                      </td>
                      <td>
                        <strong>{h.waiters}</strong>
                      </td>
                      <td>{h.hostess}</td>
                      <td>{h.bartenders}</td>
                      <td>
                        <strong>{h.totalStaff}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      ) : null}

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
