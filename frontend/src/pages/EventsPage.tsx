import type { EventReviewStatus, ModuleId } from "@/shared/api/contracts";
import {
  EVENT_STATUS_META,
  filterOperationalEvents,
  getEventReviewStatus,
} from "@/entities/event/model";
import { EventStatusBadge } from "@/entities/event/ui/EventStatusBadge";
import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { getVenueName, MODULES } from "@/shared/mocks/directory";
import { FilterBar } from "@/shared/ui/FilterBar";
import { Panel } from "@/shared/ui/Panel";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function EventsPage() {
  const { restaurant, period, periodLabel, dataDate, params, go, setFilter } =
    useRouter();
  const {
    cameras,
    allTables,
    hourlyOccupancyByVenue,
    allEvents,
    reviews,
    rules,
    openEventModal,
    saveReport,
  } = useAppData();

  const eventModule = (params.get("eventModule") ?? "") as ModuleId | "";
  const eventStatus = (params.get("eventStatus") ?? "") as EventReviewStatus | "";
  const cameraFilter = params.get("camera") ?? "";
  const searchQuery = params.get("search") ?? "";

  const filtered = filterOperationalEvents(allEvents, reviews, {
    eventModule,
    eventStatus,
    camera: cameraFilter || null,
    search: searchQuery,
  });

  function handleExport() {
    const report = createAndDownloadReport({
      module: eventModule || "all",
      withMetrics: true,
      withEvents: true,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: cameraFilter || null,
      tables: allTables,
      hourlyOccupancy: aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant),
      events: filtered,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title="События"
        subtitle="Отклонения от нормативов, видеоэпизоды и решения управляющего."
        onExport={handleExport}
      />

      <FilterBar onReset={() => go("events")}>
        <label className="field">
          Направление
          <select
            className="control"
            value={eventModule}
            onChange={(e) => setFilter("eventModule", e.target.value)}
          >
            <option value="">Все направления</option>
            {(Object.entries(MODULES) as [ModuleId, { name: string }][]).map(([k, v]) => (
              <option key={k} value={k}>
                {v.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          Статус
          <select
            className="control"
            value={eventStatus}
            onChange={(e) => setFilter("eventStatus", e.target.value)}
          >
            <option value="">Все статусы</option>
            {(
              Object.entries(EVENT_STATUS_META) as [EventReviewStatus, { label: string }][]
            ).map(([k, meta]) => (
              <option key={k} value={k}>
                {meta.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          Камера
          <select
            className="control"
            value={cameraFilter}
            onChange={(e) => setFilter("camera", e.target.value)}
          >
            <option value="">Все камеры</option>
            {cameras.map((c) => (
              <option key={`${c.venueId}-${c.id}`} value={c.id}>
                {c.name} ({getVenueName(c.venueId)})
              </option>
            ))}
          </select>
        </label>

        <label className="field grow">
          Поиск
          <input
            className="control"
            type="search"
            placeholder="Стол, сотрудник, событие"
            value={searchQuery}
            onChange={(e) => setFilter("search", e.target.value)}
          />
        </label>
      </FilterBar>

      <Panel
        title={`Найдено событий: ${filtered.length}`}
        subtitle="Нажмите «Проверить», чтобы открыть видеоэпизод и зафиксировать решение."
      >
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Время</th>
                <th>Событие</th>
                <th>Ресторан / камера</th>
                <th>Факт / норматив</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length ? (
                filtered.map((ev) => (
                  <tr key={ev.id}>
                    <td className="num">
                      {ev.time}
                      <div className="small muted">{ev.date}</div>
                    </td>
                    <td>
                      <strong>{ev.title}</strong>
                      <div className="small muted">
                        {MODULES[ev.module].name} · {ev.subject}
                      </div>
                    </td>
                    <td>
                      {getVenueName(ev.venue)}
                      <div className="small muted">Основной зал</div>
                    </td>
                    <td className="num">
                      {ev.actual} / {ev.norm} {ev.unitLabel}
                    </td>
                    <td>
                      <EventStatusBadge status={getEventReviewStatus(ev.id, reviews)} />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn small-btn"
                        onClick={() => openEventModal(ev.id)}
                      >
                        Проверить
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>Событий по выбранным условиям нет. Измените фильтры.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
