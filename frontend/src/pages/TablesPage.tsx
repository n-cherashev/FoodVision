import { Link } from "react-router-dom";
import type { PhysicalTableState, VenueId } from "@/shared/api/contracts";
import { filterOperationalEvents } from "@/entities/event/model";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatDurationRu, formatVideoSeconds } from "@/shared/lib/format";
import { FilterBar } from "@/shared/ui/FilterBar";
import { DataFreshnessBanner } from "@/shared/ui/DataFreshnessBanner";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { EventList } from "@/widgets/events-list/EventList";
import { FloorPlanPanel } from "@/widgets/floor-plan/FloorPlanPanel";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function TablesPage() {
  const { restaurant, period, periodLabel, dataDate, params, url, go, setFilter } =
    useRouter();
  const {
    modules,
    cameras,
    scenariosByVenue,
    hourlyOccupancyByVenue,
    summaryByVenue,
    videoTimes,
    setVideoTime,
    rules,
    reviews,
    allEvents,
    openTableModal,
    openEventModal,
    saveReport,
  } = useAppData();

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);
  const summary = summaryByVenue[venueId];
  const tables = evaluation.tables;

  const statusFilter = (params.get("status") ?? "") as PhysicalTableState | "";
  const viewMode = params.get("view") === "list" ? "list" : "map";
  const activeCamera = cameras.find((c) => c.id === params.get("camera")) ?? cameras[0];

  const occupiedCount = tables.filter((t) => t.state === "occupied").length;
  const dirtyCount = tables.filter((t) => t.state === "dirty").length;
  const readyCount = tables.filter((t) => t.state === "ready").length;
  const tableEvents = filterOperationalEvents(allEvents, reviews, {
    module: "tables",
    camera: activeCamera?.id ?? null,
  });

  function handleExport() {
    const report = createAndDownloadReport({
      module: "tables",
      withMetrics: true,
      withEvents: true,
      scope: venueId,
      period,
      periodLabel,
      dataDate,
      cameraId: activeCamera?.id ?? "hall-01",
      tables,
      hourlyOccupancy: hourlyOccupancyByVenue[venueId] ?? [],
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title="Статус столов"
        subtitle={modules.tables.intro}
        onExport={handleExport}
      />

      <div className="camera-context">
        <Icon name="camera" />
        <strong>{activeCamera?.name ?? "Основной зал"}</strong>
        <span>
          {activeCamera?.code ?? "CAM 01"} · {activeCamera?.zone}
        </span>
        <Link className="text-link" to={url("tables", { camera: null })}>
          Выбрать другую камеру
        </Link>
      </div>

      <DataFreshnessBanner
        camera={activeCamera}
        dataFreshness={scenario.dataFreshness}
        qualityStatus={scenario.qualityStatus}
        qualityIssues={scenario.qualityIssues}
      />

      <FilterBar onReset={() => go("tables", { camera: activeCamera?.id ?? "hall-01" })}>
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
          Состояние
          <select
            className="control"
            value={statusFilter}
            onChange={(e) => setFilter("status", e.target.value)}
          >
            <option value="">Все состояния</option>
            <option value="occupied">Занят</option>
            <option value="dirty">Нужна уборка</option>
            <option value="ready">Готов к посадке</option>
          </select>
        </label>
      </FilterBar>

      <StatStrip
        items={[
          {
            label: "Занято",
            value: `${occupiedCount} из ${tables.length}`,
            sub: `Гостей в зале: ${evaluation.seatedGuests}`,
          },
          {
            label: "Нужна уборка",
            value: dirtyCount,
            sub: dirtyCount ? "Обнаружена посуда на пустом столе" : "Все столы убраны",
            tone: dirtyCount ? "warn" : "good",
          },
          {
            label: "Готовы к посадке",
            value: readyCount,
            sub: "Можно принимать гостей",
            tone: "good",
          },
          {
            label: "Среднее время уборки",
            value: formatDurationRu(summary.avgCleaningSeconds),
            sub: `Норматив — ${rules.clean} минут`,
            tone:
              summary.avgCleaningSeconds !== null &&
              summary.avgCleaningSeconds > rules.clean * 60
                ? "warn"
                : "good",
          },
        ]}
      />

      <div className="module-workspace">
        <FloorPlanPanel
          tables={tables}
          statusFilter={statusFilter}
          viewMode={viewMode}
          rules={rules}
          onChangeView={(mode) => setFilter("view", mode)}
          onOpenTable={(t) => openTableModal(t.venue, t.id)}
        />

        <Panel
          title="Камера"
          subtitle={scenario.subtitle}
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
          title="События по столам"
          subtitle="Уборка и подготовка к посадке по видеосценарию"
        >
          <EventList
            events={tableEvents}
            reviews={reviews}
            onSelectEvent={(ev) => openEventModal(ev.id)}
          />
        </Panel>

        <Panel
          title="Показатели наблюдения"
          subtitle="Живые данные CV-пайплайна"
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Стол</th>
                  <th>Гостей</th>
                  <th>Посуда</th>
                  <th>Персонал рядом</th>
                </tr>
              </thead>
              <tbody>
                {tables.map((t) => (
                  <tr key={t.code}>
                    <td>
                      <strong>{t.code}</strong>
                    </td>
                    <td>
                      {t.guests} / {t.capacity}
                    </td>
                    <td>{t.dishesDetected ? "Да" : "Нет"}</td>
                    <td>{t.staffAtTable ? "Да" : "Нет"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  );
}
