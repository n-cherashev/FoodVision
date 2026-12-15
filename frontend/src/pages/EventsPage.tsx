import type { ModuleId } from "@/shared/api/contracts";
import { filterOperationalEvents } from "@/entities/event/model";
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
  const cameraFilter = params.get("camera") ?? "";
  const searchQuery = params.get("search") ?? "";

  const filtered = filterOperationalEvents(allEvents, reviews, {
    eventModule,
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
        subtitle="События видеоаналитики, отклонения от нормативов и видеоэпизоды."
        showPeriodControl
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
        subtitle="Нажмите «Открыть», чтобы просмотреть видеоэпизод и детали визита."
      >
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Время</th>
                <th>Событие</th>
                <th>Ресторан / камера</th>
                <th>Факт / норматив</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length ? (
                filtered.map((ev) => {
                  const camName =
                    cameras.find((c) => c.id === ev.camera && c.venueId === ev.venue)?.name ??
                    "Основной зал";
                  return (
                    <tr
                      key={ev.id}
                      className="is-clickable"
                      onClick={() => openEventModal(ev.id)}
                    >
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
                        <div className="small muted">{camName}</div>
                      </td>
                      <td className="num">
                        {ev.actual} / {ev.norm} {ev.unitLabel}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn small-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEventModal(ev.id);
                          }}
                        >
                          Открыть
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5}>Событий по выбранным условиям нет. Измените фильтры.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
