import { useMemo } from "react";
import type { VenueId } from "@/shared/api/contracts";
import { AssistantEntry } from "@/shared/ui/AssistantEntry";
import { KpiStrip, type KpiCardData } from "@/shared/ui/KpiStrip";
import { Panel } from "@/shared/ui/Panel";
import { StatSummaryPanel, type StatItem } from "@/shared/ui/StatCard";
import { CameraPanel } from "@/widgets/camera-video/CameraPanel";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";
import { MonitoringMenu } from "@/widgets/app-shell/MonitoringMenu";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

function minutesValue(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  return (Math.round((seconds / 60) * 10) / 10).toFixed(1).replace(".", ",");
}

export function OccupancyPage() {
  const { restaurant, params, setFilter } = useRouter();
  const {
    cameras,
    scenariosByVenue,
    sessionsByVenue,
    hourlyOccupancyByVenue,
    summaryByVenue,
    videoTimes,
    setVideoTime,
    rules,
    openAssistantModal,
  } = useAppData();

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const summary = summaryByVenue[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);
  const hourlyPoints = hourlyOccupancyByVenue[venueId] ?? [];
  const sessions = sessionsByVenue[venueId] ?? [];

  const venueCameras = cameras.filter((camera) => camera.venueId === venueId);
  const activeCamera =
    venueCameras.find((camera) => camera.id === params.get("camera")) ?? venueCameras[0] ?? cameras[0];

  const hourFilter = params.get("hour") ?? "";
  const activeHourly = hourlyPoints.filter((point) => point.hasData);
  const totalGuests =
    evaluation.totalGuests ?? evaluation.seatedGuests + (evaluation.standingGuests ?? 0);

  const avgFlow =
    activeHourly.length > 0
      ? Math.round(activeHourly.reduce((sum, point) => sum + point.maxGuests, 0) / activeHourly.length)
      : 0;
  const avgGuests =
    activeHourly.length > 0
      ? Math.round(activeHourly.reduce((sum, point) => sum + point.avgGuests, 0) / activeHourly.length)
      : 0;
  const maxGuests = activeHourly.length > 0 ? Math.max(...activeHourly.map((point) => point.maxGuests)) : 0;

  const tableCodes = evaluation.tables.map((table) => table.code);
  const tablesRange = tableCodes.length
    ? `Столы ${tableCodes[0]} – ${tableCodes[tableCodes.length - 1]}`
    : activeCamera?.zone ?? "Все столы";

  const avgIntervalSeconds = useMemo(() => {
    const byTable = new Map<string, number[]>();
    for (const session of sessions) {
      const list = byTable.get(session.tableId) ?? [];
      list.push(session.startedAt);
      byTable.set(session.tableId, list);
    }
    const gaps: number[] = [];
    for (const starts of byTable.values()) {
      starts.sort((a, b) => a - b);
      for (let index = 1; index < starts.length; index += 1) {
        const gap = starts[index] - starts[index - 1];
        if (gap > 0) gaps.push(gap);
      }
    }
    if (!gaps.length) return null;
    return gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  }, [sessions]);

  const seatingsPerTable = useMemo(() => {
    const distinctTables = new Set(sessions.map((session) => session.tableId)).size;
    if (!distinctTables) return null;
    return Math.round((sessions.length / distinctTables) * 10) / 10;
  }, [sessions]);

  /** Minutes each table was occupied (or idle) during the observed period. */
  const occupiedMinutesPerTable = useMemo(() => {
    const tables = new Set(sessions.map((session) => session.tableId));
    if (!tables.size) return null;
    const total = sessions.reduce(
      (sum, session) =>
        sum + Math.max(0, (session.endedAt ?? session.startedAt) - session.startedAt),
      0
    );
    return Math.round(total / tables.size / 60);
  }, [sessions]);

  const peakHours = activeHourly
    .filter(
      (point) =>
        point.occupancyPct >= 70 ||
        (maxGuests > 0 && point.maxGuests >= Math.ceil(maxGuests * 0.8))
    )
    .slice(0, 5);

  const visiblePoints = hourFilter
    ? hourlyPoints.filter((point) => {
        const hour = Number(hourFilter);
        return point.hour >= hour && point.hour <= hour + 1;
      })
    : hourlyPoints;

  const stats: StatItem[] = [
    { label: "Число гостей в зале", value: totalGuests, sub: tablesRange },
    {
      label: "Средний входящий поток гостей",
      value: avgFlow,
      sub: "В час",
    },
    {
      label: "Среднее количество гостей",
      value: avgGuests,
      sub: "В час",
    },
    {
      label: "Макс. количество гостей",
      value: maxGuests,
      sub: "В час",
    },
  ];

  const loadCards = useMemo(() => {
    const cards: KpiCardData[] = [];
    const visit = minutesValue(summary.avgVisitSeconds);
    if (visit !== null) {
      cards.push({ value: visit, title: "Средняя продолжительность визита", unit: "мин." });
    }
    const interval = minutesValue(avgIntervalSeconds);
    if (interval !== null) {
      cards.push({ value: interval, title: "Средний интервал между посадками", unit: "мин." });
    }
    if (seatingsPerTable !== null) {
      cards.push({
        value: String(seatingsPerTable).replace(".", ","),
        title: "Кол-во посадок на каждый стол за отчетный период",
        unit: "шт.",
      });
    }
    if (occupiedMinutesPerTable !== null) {
      cards.push({
        value: String(occupiedMinutesPerTable),
        title: "Доля времени, когда каждый стол занят или в простое",
        unit: "мин.",
      });
    }
    return cards;
  }, [summary.avgVisitSeconds, avgIntervalSeconds, seatingsPerTable, occupiedMinutesPerTable]);

  return (
    <>
      <MonitoringMenu active="occupancy" />

      <StatSummaryPanel title="Текущая статистика по залу" items={stats} />

      <div className="content-columns">
        <Panel
          className="chart-panel"
          title="Гости в течение дня"
          subtitle="Фактические наблюдения из PostgreSQL по часам"
          right={
            <label className="select-control is-compact">
              <span className="sr-only">Интервал часов</span>
              <select
                value={hourFilter}
                onChange={(event) => setFilter("hour", event.target.value || null)}
                aria-label="Интервал часов"
              >
                <option value="">Весь день</option>
                {hourlyPoints.map((point) => (
                  <option key={point.hour} value={String(point.hour)}>
                    {point.label}
                  </option>
                ))}
              </select>
            </label>
          }
          note={
            activeHourly.length > 0
              ? `Пики загрузки: ${peakHours.map((point) => `${point.label} (${point.maxGuests} г.)`).join(", ") || "выраженных пиков не выявлено"}.`
              : "Данных за выбранный период пока нет — запустите наблюдение камеры."
          }
        >
          <div className="panel-body">
            <div className="chart-board">
              <HourlyChart
                points={visiblePoints.length ? visiblePoints : hourlyPoints}
              />
            </div>
            <div className="chart-legend">
              <span>
                <i className="current" />
                Макс. гостей в час
              </span>
              <span>
                <i className="average" />
                Среднее гостей в час
              </span>
            </div>
          </div>
        </Panel>

        <CameraPanel
          cameras={venueCameras.length ? venueCameras : cameras}
          activeCameraId={activeCamera?.id ?? "hall-01"}
          subtitle={tablesRange}
          scenario={scenario}
          currentTime={currentTime}
          onTimeChange={(seconds) => setVideoTime(venueId, seconds)}
          onSelectCamera={(cameraId) => setFilter("camera", cameraId)}
        />
      </div>

      <KpiStrip title="Определение статуса подготовки стола" cards={loadCards} />

      <AssistantEntry onClick={openAssistantModal} />
    </>
  );
}
