import { Link } from "react-router-dom";
import type { HourlyOccupancyPoint, VenueId } from "@/shared/api/contracts";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatDurationRu, formatVideoSeconds } from "@/shared/lib/format";
import { DataFreshnessBanner } from "@/shared/ui/DataFreshnessBanner";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { ModulePageHead } from "@/widgets/app-shell/ModulePageHead";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";
import { WeeklyHeatmap } from "@/widgets/occupancy-charts/WeeklyHeatmap";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function OccupancyPage() {
  const { restaurant, period, periodLabel, dataDate, params, url, setFilter } =
    useRouter();
  const {
    cameras,
    staffPosts,
    scenariosByVenue,
    hourlyOccupancyByVenue,
    heatmapByVenue,
    summaryByVenue,
    videoTimes,
    setVideoTime,
    rules,
    reviews,
    allEvents,
    saveReport,
  } = useAppData();

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);
  const hourlyPoints = hourlyOccupancyByVenue[venueId] ?? [];
  const heatmapRows = heatmapByVenue[venueId] ?? [];
  const summary = summaryByVenue[venueId];

  const hourFilter = params.get("hour") ?? "";
  const activeCamera = cameras.find((c) => c.id === params.get("camera")) ?? cameras[0];
  const totalCap = Math.max(1, evaluation.tables.reduce((s, t) => s + t.capacity, 0));
  const standingGuests = evaluation.standingGuests ?? 0;
  const totalGuests = evaluation.totalGuests ?? evaluation.seatedGuests + standingGuests;
  const occPct = evaluation.tables.length > 0 ? Math.round((evaluation.seatedGuests / totalCap) * 100) : 0;

  const activeHourly = hourlyPoints.filter((p) => p.hasData);
  const maxHourlyPeak = Math.max(0, ...activeHourly.map((p) => p.maxGuests));
  const peakHours = activeHourly.filter(
    (p) => p.occupancyPct >= 70 || (maxHourlyPeak > 0 && p.maxGuests >= Math.ceil(maxHourlyPeak * 0.8))
  );
  const lowLoadHours = activeHourly.filter((p) => p.occupancyPct <= 25);

  const selectedHourPoint = hourFilter
    ? hourlyPoints.find((p) => String(p.hour) === hourFilter) ?? null
    : null;
  const visibleHourlyPoints = hourFilter
    ? hourlyPoints.filter((p) => {
        const h = Number(hourFilter);
        return p.hour >= h && p.hour <= h + 1;
      })
    : hourlyPoints;
  const peak =
    summary.peakGuests > 0
      ? summary.peakGuests
      : Math.max(0, ...hourlyPoints.map((p) => p.maxGuests));

  const occupiedCount = evaluation.tables.filter((t) => t.state === "occupied").length;
  const venueStaffPosts = staffPosts.filter(
    (p) => p.venue === venueId && p.zoneType === "staff_post"
  );
  const activePosts = venueStaffPosts.filter((p) => p.presentNow);
  const activeWaiters = activePosts.filter((p) => p.role.toLowerCase().includes("офиц"));
  const activeWaitersCount =
    activeWaiters.length > 0 ? activeWaiters.length : activePosts.length;
  const guestsPerWaiter =
    activeWaitersCount > 0
      ? Math.round((totalGuests / activeWaitersCount) * 10) / 10
      : null;

  const isEntranceCamera = Boolean(
    activeCamera &&
      (activeCamera.id.startsWith("entrance") ||
        activeCamera.code.toLowerCase().includes("вход") ||
        activeCamera.name.toLowerCase().includes("вход"))
  );

  const baselineHourly: HourlyOccupancyPoint[] =
    heatmapRows.length > 1
      ? hourlyPoints.map((pt) => {
          const vals = heatmapRows
            .map((r) => r.hours.find((h) => h.hour === pt.hour))
            .filter((h): h is HourlyOccupancyPoint => Boolean(h && h.hasData));
          if (vals.length === 0) return { ...pt, maxGuests: 0, avgGuests: 0, hasData: false };
          const avgMax = Math.round(
            (vals.reduce((s, h) => s + h.maxGuests, 0) / vals.length) * 10
          ) / 10;
          return { ...pt, maxGuests: avgMax, hasData: true };
        })
      : [];

  const visibleBaselineHourly = hourFilter
    ? baselineHourly.filter((p) => {
        const h = Number(hourFilter);
        return p.hour >= h && p.hour <= h + 1;
      })
    : baselineHourly;

  const countRolePosts = (keywords: string[]) => {
    const matching = venueStaffPosts.filter((p) =>
      keywords.some((kw) => p.role.toLowerCase().includes(kw))
    );
    if (matching.length === 0) return "—";
    const onPost = matching.filter((p) => p.presentNow).length;
    return `${onPost} из ${matching.length}`;
  };

  const teamRows = [
    {
      role: "Официанты",
      onPosts: countRolePosts(["офиц", "зал"]),
      load:
        guestsPerWaiter !== null
          ? `${guestsPerWaiter} гостей / сотрудника`
          : `Норматив: ${rules.guests} гост.`,
    },
    {
      role: "Хостес",
      onPosts: countRolePosts(["хостес", "вход"]),
      load: "Входящий поток",
    },
    {
      role: "Бармен",
      onPosts: countRolePosts(["бар"]),
      load: "По заказам бара",
    },
    {
      role: "Кухня",
      onPosts: countRolePosts(["кухн", "повар"]),
      load: "По рабочим постам",
    },
  ];

  function handleExport() {
    const report = createAndDownloadReport({
      module: "occupancy",
      withMetrics: true,
      withEvents: true,
      scope: venueId,
      period,
      periodLabel,
      dataDate,
      cameraId: activeCamera?.id ?? "hall-01",
      tables: evaluation.tables,
      hourlyOccupancy: hourlyPoints,
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <ModulePageHead
        title="Загрузка зала"
        backTo={url("occupancy", { camera: null })}
        cameras={cameras}
        selectedCameraId={activeCamera?.id ?? "hall-01"}
        onSelectCamera={(camId) => setFilter("camera", camId)}
        zoneMeta={activeCamera?.zone}
        onExport={handleExport}
      />

      <DataFreshnessBanner
        camera={activeCamera}
        dataFreshness={scenario.dataFreshness}
        qualityStatus={scenario.qualityStatus}
        qualityIssues={scenario.qualityIssues}
      />

      <StatStrip
        items={
          isEntranceCamera
            ? [
                {
                  label: "Вошли",
                  value: Math.max(totalGuests, summary.totalVisits),
                  sub: "Поток входной группы",
                },
                {
                  label: "Вышли",
                  value: summary.completedVisits,
                  sub: "Завершённые визиты",
                },
                {
                  label: "В ресторане",
                  value: totalGuests,
                  sub: `Занято ${occPct}% мест`,
                  tone: occPct > 85 ? "warn" : "good",
                },
                {
                  label: "Пик входящего потока",
                  value: `${peak} гостей`,
                  sub: "Максимум за выбранный период",
                },
              ]
            : [
                {
                  label: "Гостей в зале",
                  value: totalGuests,
                  sub:
                    standingGuests > 0
                      ? `За столами: ${evaluation.seatedGuests} · стоящих/бар: ${standingGuests}`
                      : `На ${formatVideoSeconds(currentTime)} ролика`,
                },
                {
                  label: "Посадочных мест занято",
                  value: `${occPct}%`,
                  sub: `${evaluation.seatedGuests} из ${totalCap} мест`,
                  tone: occPct >= 85 ? "warn" : "good",
                },
                {
                  label: "Пиковая загрузка",
                  value: `${peak} гостей`,
                  sub: "Максимум за выбранный период",
                },
                guestsPerWaiter !== null
                  ? {
                      label: "Гостей на официанта",
                      value: guestsPerWaiter,
                      sub: `На постах: ${activeWaitersCount} · норма ${rules.guests}`,
                      tone: guestsPerWaiter > rules.guests ? "critical" : "good",
                    }
                  : {
                      label: "Текущие посадки",
                      value: occupiedCount,
                      sub:
                        summary.avgVisitSeconds !== null
                          ? `Средний визит: ${formatDurationRu(summary.avgVisitSeconds)}`
                          : `Всего посадок: ${summary.totalVisits}`,
                    },
              ]
        }
      />

      <div className="module-workspace">
        <Panel
          title="Гости в течение дня"
          subtitle="Фактические наблюдения из PostgreSQL по часам"
          right={
            <div className="panel-head-controls">
              <select
                className="control"
                aria-label="Интервал часов"
                value={hourFilter}
                onChange={(e) => setFilter("hour", e.target.value)}
              >
                <option value="">Весь день</option>
                {hourlyPoints.map((pt) => (
                  <option key={pt.hour} value={String(pt.hour)}>
                    {pt.label}
                  </option>
                ))}
              </select>
            </div>
          }
          note={
            hourlyPoints.some((p) => p.hasData)
              ? "Отображаются зафиксированные видеоаналитикой значения за выбранный период."
              : "Данных за выбранный период пока нет — запустите наблюдение камеры."
          }
        >
          <div className="panel-body">
            <HourlyChart
              points={visibleHourlyPoints.length ? visibleHourlyPoints : hourlyPoints}
              baselinePoints={
                visibleBaselineHourly.length ? visibleBaselineHourly : baselineHourly
              }
            />
            <div className="legend">
              <span>
                <i className="current" />
                Макс. гостей в час
              </span>
              {baselineHourly.some((b) => b.hasData) ? (
                <span>
                  <i style={{ background: "#9aa3af" }} />
                  Средний профиль сопоставимых дней
                </span>
              ) : null}
            </div>
            {hourFilter ? (
              <p className="insight-line">
                <Icon name="filter" />
                <span>
                  {selectedHourPoint && selectedHourPoint.hasData
                    ? `Час ${selectedHourPoint.label}: макс. ${selectedHourPoint.maxGuests}, ср. ${selectedHourPoint.avgGuests} гостей (${selectedHourPoint.samplesCount} замеров).`
                    : `Час ${hourFilter}:00: наблюдений не зафиксировано.`}
                </span>
              </p>
            ) : null}
            {activeHourly.length > 0 ? (
              <div className="stack" style={{ marginTop: 12, gap: 8 }}>
                <p className="insight-line">
                  <Icon name="alert" />
                  <span>
                    <strong>Пики загрузки:</strong>{" "}
                    {peakHours.length > 0
                      ? peakHours.map((p) => `${p.label} (${p.maxGuests} г.)`).join(", ")
                      : "выраженных пиков за период не выявлено"}
                  </span>
                </p>
                <p className="insight-line">
                  <Icon name="info" />
                  <span>
                    <strong>Провалы загрузки:</strong>{" "}
                    {lowLoadHours.length > 0
                      ? lowLoadHours.map((p) => `${p.label} (${p.occupancyPct}%)`).join(", ")
                      : "интервалов с низкой загрузкой (≤25%) не зафиксировано"}
                  </span>
                </p>
              </div>
            ) : null}
            <div style={{ marginTop: 14 }}>
              <Link className="btn" to={url("forecast")}>
                <Icon name="calendar" />
                <span>План смены</span>
              </Link>
            </div>
          </div>
        </Panel>

        <Panel
          title="Камера"
          subtitle="Контроль выбранной зоны"
          note={`Текущая секунда ролика: ${formatVideoSeconds(currentTime)}`}
        >
          <div className="panel-body">
            <CameraVideoPanel
              scenario={scenario}
              currentTime={currentTime}
              onTimeChange={(sec) => setVideoTime(venueId, sec)}
            />
          </div>
        </Panel>
      </div>

      <div className="two-col" style={{ marginTop: 22 }}>
        <Panel
          title="Загрузка по дням и часам"
          subtitle={
            heatmapRows.length > 0
              ? `Фактическая занятость мест (${heatmapRows.length === 1 ? "за 1 день наблюдений" : `за ${heatmapRows.length} дн.`})`
              : "Фактическая занятость мест по данным API"
          }
        >
          <WeeklyHeatmap rows={heatmapRows} onSelectHour={(h) => setFilter("hour", h)} />
        </Panel>

        <Panel
          title="Команда и нагрузка"
          subtitle="Сопоставление активных постов с текущей нагрузкой зала"
          note="Нагрузка на кухню и бар рассчитывается точнее после подключения POS-системы."
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Должность</th>
                  <th>На постах</th>
                  <th>Нагрузка</th>
                </tr>
              </thead>
              <tbody>
                {teamRows.map((row) => (
                  <tr key={row.role}>
                    <td>
                      <strong>{row.role}</strong>
                    </td>
                    <td className="num">{row.onPosts}</td>
                    <td>{row.load}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel-body" style={{ paddingTop: 14 }}>
            <Link className="btn" to={url("forecast")}>
              <Icon name="calendar" />
              <span>Рассчитать состав смены</span>
            </Link>
          </div>
        </Panel>
      </div>
    </>
  );
}
