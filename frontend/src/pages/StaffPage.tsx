import { Link } from "react-router-dom";
import type { VenueId } from "@/shared/api/contracts";
import { filterOperationalEvents, getEventReviewStatus } from "@/entities/event/model";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatVideoSeconds } from "@/shared/lib/format";
import { FilterBar } from "@/shared/ui/FilterBar";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { EventList } from "@/widgets/events-list/EventList";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function StaffPage() {
  const { restaurant, period, periodLabel, dataDate, params, url, go, setFilter } =
    useRouter();
  const {
    modules,
    cameras,
    staff,
    scenariosByVenue,
    videoTimes,
    setVideoTime,
    rules,
    reviews,
    allEvents,
    openPersonModal,
    openEventModal,
    saveReport,
  } = useAppData();

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);

  const activeCamera = cameras.find((c) => c.id === params.get("camera")) ?? cameras[0];
  const roleFilter = params.get("role") ?? "";
  const personFilter = params.get("person") ?? "";
  const typeFilter = params.get("type") ?? "";

  const venueStaff = staff.filter((p) => p.venue === venueId);
  const filteredPeople = venueStaff.filter(
    (p) => (!roleFilter || p.role === roleFilter) && (!personFilter || p.name === personFilter)
  );

  const uniqueRoles = Array.from(new Set(venueStaff.map((p) => p.role)));
  const avgPresence = filteredPeople.length
    ? Math.round(
        filteredPeople.reduce((s, p) => s + p.presencePercent, 0) / filteredPeople.length
      )
    : 0;
  const breakExcess = filteredPeople.some((p) => p.breakMinutes > rules.break)
    ? Math.max(0, 22 - rules.break)
    : 0;

  const staffEvents = filterOperationalEvents(allEvents, reviews, {
    module: "staff",
    camera: activeCamera?.id ?? null,
    type: typeFilter || undefined,
  });

  const openEpisodes = staffEvents.filter(
    (e) => !["false", "closed"].includes(getEventReviewStatus(e.id, reviews))
  ).length;

  function handleExport() {
    const report = createAndDownloadReport({
      module: "staff",
      withMetrics: true,
      withEvents: true,
      scope: venueId,
      period,
      periodLabel,
      dataDate,
      cameraId: activeCamera?.id ?? "hall-01",
      tables: evaluation.tables,
      staff: filteredPeople,
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title="Работа персонала"
        subtitle={modules.staff.intro}
        extra={
          <Link className="btn ghost" to={url("settings")}>
            <Icon name="settings" />
            <span>Нормативы</span>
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
        <Link className="text-link" to={url("staff", { camera: null })}>
          Выбрать другую камеру
        </Link>
      </div>

      <FilterBar onReset={() => go("staff", { camera: activeCamera?.id ?? "hall-01" })}>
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
          Должность
          <select
            className="control"
            value={roleFilter}
            onChange={(e) => setFilter("role", e.target.value)}
          >
            <option value="">Все должности</option>
            {uniqueRoles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          Сотрудник
          <select
            className="control"
            value={personFilter}
            onChange={(e) => setFilter("person", e.target.value)}
          >
            <option value="">Все сотрудники</option>
            {venueStaff.map((p) => (
              <option key={p.id} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          Эпизоды
          <select
            className="control"
            value={typeFilter}
            onChange={(e) => setFilter("type", e.target.value)}
          >
            <option value="">Все типы</option>
            <option value="Телефон">Телефон</option>
            <option value="Перерыв">Перерыв</option>
          </select>
        </label>
      </FilterBar>

      <StatStrip
        items={[
          {
            label: "Сотрудников в зоне",
            value: filteredPeople.length,
            sub: "По выбранной камере и фильтрам",
          },
          {
            label: "Время в рабочих зонах",
            value: filteredPeople.length ? `${avgPresence}%` : "—",
            sub: "От наблюдаемого времени смены",
          },
          {
            label: "Превышение перерыва",
            value: `${breakExcess} мин`,
            sub: "По выбранным сотрудникам",
            tone: breakExcess > 0 ? "warn" : "good",
          },
          {
            label: "Эпизоды для проверки",
            value: openEpisodes,
            sub: "Телефон и возвращение с перерыва",
          },
        ]}
      />

      <div className="module-workspace">
        <Panel
          title="Присутствие в течение смены"
          subtitle="Время в зоне не равно производительности. Эпизоды проверяет управляющий."
        >
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Сотрудник / пост</th>
                  <th>Наблюдаемый период · 12:00–15:20</th>
                  <th>В рабочих зонах</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredPeople.length ? (
                  filteredPeople.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="person">
                          <span className="avatar">{p.initials}</span>
                          <div>
                            <strong>{p.name}</strong>
                            <div className="small muted">
                              {p.role} · {p.post}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div
                          className="staff-timeline"
                          aria-label="Рабочая зона, перерыв, рабочая зона"
                        >
                          <span style={{ flex: 4 }} />
                          <span className="break" style={{ flex: 1 }} />
                          <span style={{ flex: 3 }} />
                          {p.breakMinutes > rules.break ? (
                            <span className="off" style={{ flex: 0.7 }} />
                          ) : null}
                          <span style={{ flex: 2 }} />
                        </div>
                        <div className="timeline-hours">
                          <span>12:00</span>
                          <span>13:00</span>
                          <span>14:00</span>
                          <span>15:20</span>
                        </div>
                      </td>
                      <td>{p.presencePercent}%</td>
                      <td>
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => openPersonModal(p.id)}
                        >
                          Подробнее
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4}>Сотрудников по выбранным условиям нет.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="panel-body">
            <div className="legend">
              <span>
                <i style={{ background: "#87b69a" }} />
                Рабочая зона
              </span>
              <span>
                <i style={{ background: "#e4c77b" }} />
                Разрешённый перерыв
              </span>
              <span>
                <i style={{ background: "#d99a9d" }} />
                Превышение
              </span>
            </div>
          </div>
        </Panel>

        <Panel
          title="Камера"
          subtitle="Рабочие посты и зоны персонала"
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
          title="Эпизоды для проверки"
          subtitle="Должностные нормативы применяются до формирования события"
          note="Телефон может использоваться по рабочей задаче. Отсутствие движения само по себе не считается нарушением."
        >
          <EventList
            events={staffEvents}
            reviews={reviews}
            onSelectEvent={(ev) => openEventModal(ev.id)}
          />
        </Panel>
      </div>
    </>
  );
}
