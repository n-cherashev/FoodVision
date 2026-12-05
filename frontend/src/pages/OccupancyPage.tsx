import { Link } from "react-router-dom";
import type { VenueId } from "@/shared/api/contracts";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatDurationRu, formatVideoSeconds } from "@/shared/lib/format";
import { FilterBar } from "@/shared/ui/FilterBar";
import { DataFreshnessBanner } from "@/shared/ui/DataFreshnessBanner";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";
import { WeeklyHeatmap } from "@/widgets/occupancy-charts/WeeklyHeatmap";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function OccupancyPage() {
  const { restaurant, period, periodLabel, dataDate, params, url, go, setFilter } =
    useRouter();
  const {
    modules,
    cameras,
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
      <PageHead
        title="Загрузка зала"
        subtitle={modules.occupancy.intro}
        extra={
          <Link className="btn" to={url("forecast")}>
            <Icon name="calendar" />
            <span>План смены</span>
          </Link>
        }
        onExport={handleExport}
      />

      <div className="camera-context">
        <Icon name="camera" />
        <strong>{activeCamera?.name ?? "Основной зал"}</strong>
        <span>
          {activeCamera?.code ?? "CAM 01"} · {activeCamera?.zone}
        </span>
        <Link className="text-link" to={url("occupancy", { camera: null })}>
          Выбрать другую камеру
        </Link>
      </div>

      <DataFreshnessBanner
        camera={activeCamera}
        dataFreshness={scenario.dataFreshness}
        qualityStatus={scenario.qualityStatus}
        qualityIssues={scenario.qualityIssues}
      />

      <FilterBar onReset={() => go("occupancy", { camera: activeCamera?.id ?? "hall-01" })}>
        <label className="field">
          Камера
          <select
            className="control"
            value={activeCamera?.id ?? "hall-01"}
            onChange={(e) => setFilter("camera", e.target.value)}
          >
            {cameras.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          Час
          <select
            className="control"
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
        </label>
      </FilterBar>

      <StatStrip
        items={[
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
          },
          {
            label: "Пиковая загрузка",
            value: `${peak} гостей`,
            sub: "Максимум за выбранный период",
          },
          {
            label: "Посадок за период",
            value: summary.totalVisits,
            sub:
              summary.avgVisitSeconds !== null
                ? `Средний визит: ${formatDurationRu(summary.avgVisitSeconds)}`
                : "По зафиксированным сессиям",
          },
        ]}
      />

      <div className="module-workspace">
        <Panel
          title="Гости в течение дня"
          subtitle="Фактические наблюдения из PostgreSQL по часам"
          note={
            hourlyPoints.some((p) => p.hasData)
              ? "Отображаются зафиксированные видеоаналитикой значения за выбранный период."
              : "Данных за выбранный период пока нет — запустите наблюдение камеры."
          }
        >
          <div className="panel-body">
            <HourlyChart points={visibleHourlyPoints.length ? visibleHourlyPoints : hourlyPoints} />
            <div className="legend">
              <span>
                <i className="current" />
                Макс. гостей в час
              </span>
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

      <div style={{ marginTop: 22 }}>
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
      </div>
    </>
  );
}
