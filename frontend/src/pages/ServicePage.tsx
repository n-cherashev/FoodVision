import { useMemo } from "react";
import type { OperationalEvent, VenueId } from "@/shared/api/contracts";
import { filterOperationalEvents } from "@/entities/event/model";
import { KpiStrip, type KpiCardData } from "@/shared/ui/KpiStrip";
import { Panel } from "@/shared/ui/Panel";
import { StatSummaryPanel, type StatItem } from "@/shared/ui/StatCard";
import { CameraPanel } from "@/widgets/camera-video/CameraPanel";
import { EventList } from "@/widgets/events-list/EventList";
import { FloorPlanPanel, resolveFloorState, type FloorTableState } from "@/widgets/floor-plan/FloorPlanPanel";
import { MonitoringMenu } from "@/widgets/app-shell/MonitoringMenu";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

function minutesLabel(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  return (Math.round((seconds / 60) * 10) / 10).toFixed(1).replace(".", ",");
}

function formatHms(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  return [hours, minutes, rest].map((value) => String(value).padStart(2, "0")).join(":");
}

const DEMO_METRIC_VALUE = "6,2";
const DEMO_METRIC_DELTA = { label: "+20%", direction: "up" as const, good: true };

export function ServicePage() {
  const { restaurant, params, setFilter } = useRouter();
  const {
    cameras,
    scenariosByVenue,
    sessionsByVenue,
    summaryByVenue,
    videoTimes,
    setVideoTime,
    rules,
    reviews,
    allEvents,
    openTableModal,
    openEventModal,
  } = useAppData();

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const summary = summaryByVenue[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);

  const venueCameras = cameras.filter((camera) => camera.venueId === venueId);
  const activeCamera =
    venueCameras.find((camera) => camera.id === params.get("camera")) ?? venueCameras[0] ?? cameras[0];

  const stageFilter = params.get("stage") ?? "";
  const onlyDelays = params.get("delays") === "1";
  const viewMode = params.get("view") === "list" ? "list" : "map";
  const stateFilter = (params.get("state") ?? "") as FloorTableState | "";

  const states = evaluation.tables.map((table) => resolveFloorState(table));
  const occupiedCount = states.filter((state) => state === "occupied" || state === "awaiting").length;
  const awaitingCount = states.filter((state) => state === "awaiting").length;
  const readyCount = states.filter((state) => state === "ready").length;
  const dirtyCount = states.filter((state) => state === "dirty").length;
  const guestsSeated = evaluation.seatedGuests;

  const dirtyOverrun = useMemo(() => {
    const dirtyTables = evaluation.tables.filter((table) => resolveFloorState(table) === "dirty");
    if (!dirtyTables.length) return null;
    const worst = Math.max(...dirtyTables.map((table) => table.elapsedMinutes));
    const overrunSeconds = Math.max(0, worst - rules.clean) * 60;
    return overrunSeconds;
  }, [evaluation.tables, rules.clean]);

  const cleaningSeconds = useMemo(() => {
    const samples = (sessionsByVenue[venueId] ?? [])
      .map((session) => session.cleaningDurationSeconds)
      .filter((value): value is number => value !== null);
    if (!samples.length) return { avg: summary.avgCleaningSeconds, overrunShare: null as number | null };
    const avg = samples.reduce((sum, value) => sum + value, 0) / samples.length;
    const overruns = samples.filter((value) => value > rules.clean * 60).length;
    return { avg, overrunShare: Math.round((overruns / samples.length) * 100) };
  }, [sessionsByVenue, venueId, summary.avgCleaningSeconds, rules.clean]);

  const avgDepartureToCleaningSeconds = useMemo(() => {
    const sessions = sessionsByVenue[venueId] ?? [];
    const cleaningStarts = allEvents.filter(
      (event) =>
        event.venue === venueId &&
        event.eventCode === "CleaningStarted" &&
        event.tableCode &&
        typeof event.seekSeconds === "number" &&
        Number.isFinite(event.seekSeconds)
    );
    const seenSessions = new Set<string>();
    const intervals: number[] = [];

    for (const session of sessions) {
      if (session.endedAt === null) continue;
      const sessionKey = `${session.tableId}:${Math.round(session.endedAt * 10)}`;
      if (seenSessions.has(sessionKey)) continue;
      seenSessions.add(sessionKey);

      const nextSessionStart = sessions
        .filter((next) => next.tableId === session.tableId && next.startedAt > session.endedAt!)
        .reduce((earliest, next) => Math.min(earliest, next.startedAt), Number.POSITIVE_INFINITY);
      const cleaningStart = cleaningStarts
        .filter(
          (event) =>
            event.tableCode === session.tableId &&
            event.seekSeconds! >= session.endedAt! &&
            event.seekSeconds! < nextSessionStart
        )
        .reduce(
          (earliest, event) => Math.min(earliest, event.seekSeconds!),
          Number.POSITIVE_INFINITY
        );

      if (Number.isFinite(cleaningStart)) intervals.push(cleaningStart - session.endedAt);
    }

    if (intervals.length === 0) return null;
    return intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length;
  }, [sessionsByVenue, venueId, allEvents]);

  const firstContactOverrunShare = useMemo(() => {
    const sessions = (sessionsByVenue[venueId] ?? []).filter(
      (session) => session.firstContactAt !== null
    );
    if (!sessions.length) return null;
    const overruns = sessions.filter(
      (session) =>
        session.firstContactAt !== null &&
        session.firstContactAt - session.startedAt > rules.approach * 60
    ).length;
    return Math.round((overruns / sessions.length) * 100);
  }, [sessionsByVenue, venueId, rules.approach]);

  const serviceEvents: OperationalEvent[] = filterOperationalEvents(allEvents, reviews, {
    module: "service",
    venue: venueId,
    camera: activeCamera?.id ?? null,
  })
    .filter((event) => {
      if (stageFilter === "approach" && event.key !== "approach") return false;
      if (stageFilter === "clean" && event.key !== "clean") return false;
      if (onlyDelays && event.color !== "red" && event.actual <= event.norm) return false;
      return true;
    })
    .slice(0, 2);

  const stats: StatItem[] = [
    {
      label: "Занято",
      value: `${occupiedCount} из ${evaluation.tables.length}`,
      sub: `Гостей в зале: ${guestsSeated}`,
      tone: "",
    },
    {
      label: "Готовы к посадке",
      value: readyCount,
      sub: "Можно принимать гостей",
      tone: "good",
    },
    {
      label: "Нужна уборка",
      value: dirtyCount,
      sub:
        dirtyOverrun !== null && dirtyOverrun > 0
          ? `Превышение норматива ${formatHms(dirtyOverrun)}`
          : "В пределах норматива",
      tone: dirtyOverrun !== null && dirtyOverrun > 0 ? "critical" : "good",
    },
    {
      label: "Ожидает первого подхода",
      value: awaitingCount,
      sub: awaitingCount > 0 ? "Гости ждут официанта" : "Новых гостей пока нет",
      tone: awaitingCount > 0 ? "critical" : "",
    },
  ];

  const prepCards = useMemo(() => {
    const departureToCleaning = minutesLabel(avgDepartureToCleaningSeconds);
    const cleaningDuration = minutesLabel(cleaningSeconds.avg);
    const cleaningOverrunShare =
      cleaningSeconds.overrunShare === null ? null : String(cleaningSeconds.overrunShare);

    return [
      {
        value: departureToCleaning ?? DEMO_METRIC_VALUE,
        title: "Среднее время от ухода гостей до начала уборки",
        unit: "мин.",
        ...(departureToCleaning === null ? { delta: DEMO_METRIC_DELTA } : {}),
      },
      {
        value: cleaningDuration ?? DEMO_METRIC_VALUE,
        title: "Средняя продолжительность подготовки стола",
        unit: "мин.",
        ...(cleaningDuration === null ? { delta: DEMO_METRIC_DELTA } : {}),
      },
      {
        value: cleaningOverrunShare ?? DEMO_METRIC_VALUE,
        title: "Доля подготовок с превышением норматива",
        unit: "%",
        ...(cleaningOverrunShare === null ? { delta: DEMO_METRIC_DELTA } : {}),
      },
    ];
  }, [avgDepartureToCleaningSeconds, cleaningSeconds]);

  const serviceCards = useMemo(() => {
    const cards: KpiCardData[] = [];
    const approach = minutesLabel(summary.avgFirstContactSeconds);
    if (approach !== null) {
      cards.push({
        value: approach,
        title: "Среднее время от посадки гостей до первого подхода официанта",
        unit: "мин.",
      });
    }
    if (firstContactOverrunShare !== null) {
      cards.push({
        value: String(firstContactOverrunShare),
        title: "Превышение норматива ожидания первого подхода официанта",
        unit: "%",
      });
    }
    return cards;
  }, [summary.avgFirstContactSeconds, firstContactOverrunShare]);

  function handleChangeStatus(status: string) {
    setFilter("state", status || null);
  }

  return (
    <>
      <MonitoringMenu active="service" />

      <StatSummaryPanel title="Текущая статистика по столам" items={stats} />

      <div className="content-columns">
        <FloorPlanPanel
          tables={evaluation.tables}
          statusFilter={stateFilter}
          viewMode={viewMode}
          rules={rules}
          currentTime={currentTime}
          onChangeStatus={handleChangeStatus}
          onChangeView={(mode) => setFilter("view", mode === "list" ? "list" : null)}
          onOpenTable={(table) => openTableModal(table.venue, table.id)}
        />

        <CameraPanel
          cameras={venueCameras.length ? venueCameras : cameras}
          activeCameraId={activeCamera?.id ?? "hall-01"}
          subtitle={
            evaluation.tables.length
              ? `Столы ${evaluation.tables[0].code} – ${evaluation.tables[evaluation.tables.length - 1].code}`
              : activeCamera?.zone
          }
          scenario={scenario}
          currentTime={currentTime}
          onTimeChange={(seconds) => setVideoTime(venueId, seconds)}
          onSelectCamera={(cameraId) => setFilter("camera", cameraId)}
        />
      </div>

      <KpiStrip title="Определение статуса подготовки стола" cards={prepCards} />

      <div className="content-columns is-aside">
        <Panel
          className="events-panel"
          title="События по столам"
          subtitle="Уборка и подготовка к посадке"
        >
          <EventList
            events={serviceEvents}
            onSelectEvent={(event) => openEventModal(event.id)}
          />
        </Panel>

        <section className="side-panel">
          <h2>Обслуживание столов</h2>
          <div className="kpi-row is-stacked">
            {serviceCards.map((card) => (
              <div className="kpi-card" key={card.title}>
                <div className="kpi-value-box num">{card.value}</div>
                <div className="kpi-body">
                  <p className="kpi-title">{card.title}</p>
                  <div className="kpi-chips">
                    {card.unit ? <span className="kpi-chip is-unit">{card.unit}</span> : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
