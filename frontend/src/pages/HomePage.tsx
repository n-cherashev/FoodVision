import { Link } from "react-router-dom";
import { useAppData } from "@/app/providers/DataProvider";
import { getPeriodDateRange } from "@/app/router/routes";
import { useRouter } from "@/app/router/RouterContext";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";
import { getVenueName } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { CameraPreviewThumb } from "@/widgets/camera-video/CameraPreviewThumb";
import { EventList } from "@/widgets/events-list/EventList";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";

export function HomePage() {
  const { restaurant, period, periodLabel, dataDate, params, url } = useRouter();
  const {
    allTables,
    allEvents,
    reviews,
    rules,
    cameras,
    scenariosByVenue,
    staffPosts,
    hourlyOccupancyByVenue,
    openEventModal,
    openPeriodModal,
    saveReport,
  } = useAppData();

  const occupied = allTables.filter((t) => t.state === "occupied").length;
  const dirty = allTables.filter((t) => t.state === "dirty").length;
  const ready = allTables.length - occupied - dirty;
  const guests = allTables.reduce((s, t) => s + t.guests, 0);
  const totalCap = Math.max(1, allTables.reduce((s, t) => s + t.capacity, 0));
  const occPct = allTables.length > 0 ? Math.round((guests / totalCap) * 100) : 0;
  const occupancyIssues = allEvents.filter((event) => event.module === "occupancy" && event.color === "red");
  const dateRange = getPeriodDateRange(params);
  const displayDate = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const dashboardPeriodLabel = `${displayDate(dateRange.from)} — ${displayDate(dateRange.to)} | Весь день`;

  const attentionEvents = [
    ...allEvents.filter((event) => event.key === "SlaOverdue" || event.title === "Превышено ожидание официанта"),
    ...allEvents.filter((event) => event.key !== "SlaOverdue" && event.title !== "Превышено ожидание официанта"),
  ].slice(0, 4);

  const staffOnlyPosts = staffPosts.filter((p) => p.zoneType === "staff_post");
  const staffRestZones = staffPosts.filter((p) => p.zoneType === "rest_zone");
  const activeStaffPostsCount = staffOnlyPosts.filter((p) => p.presentNow).length;
  const avgStaffPresencePct = staffOnlyPosts.length
    ? Math.round(
        staffOnlyPosts.reduce((s, p) => s + p.presencePct, 0) / staffOnlyPosts.length
      )
    : 0;
  const staffViolations = staffPosts.reduce((sum, post) => sum + post.phoneIncidents + post.incidentsCount, 0);

  const hourlyPoints = aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant).filter(
    (point) => point.hour >= 8 && point.hour <= 22
  );
  const hasHourlyData = hourlyPoints.some((p) => p.hasData);
  const peakPoint = hourlyPoints.reduce(
    (best, cur) => (cur.maxGuests > best.maxGuests ? cur : best),
    hourlyPoints[0] ?? { label: "—", maxGuests: 0, hasData: false }
  );

  function handleExport() {
    const report = createAndDownloadReport({
      module: "all",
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
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title="Текущие показатели"
        subtitle="Выберите направление, чтобы перейти к камерам и подробной аналитике."
        hideEyebrow
        extra={
          <div className="home-head-actions">
            <button type="button" className="btn home-period-button" onClick={openPeriodModal}>
              <Icon name="calendar" />
              <span>{dashboardPeriodLabel}</span>
            </button>
          </div>
        }
        onExport={handleExport}
      />

      <div className="module-grid home-module-grid">
        <Link className="module-card home-module-card table-module-card" to={url("service")}>
          <div className="module-top">
            <span className="module-icon">
              <Icon name="table" />
            </span>
            <span className="module-name">Статус столов</span>
          </div>
          <div className="home-table-stats">
            <div className="home-table-stat is-occupied"><span>Заняты</span><strong>{occupied}</strong><small>из {allTables.length}</small></div>
            <div className="home-table-stat is-ready"><span>Готовы к посадке</span><strong>{ready}</strong></div>
            <div className="home-table-stat is-dirty"><span>Нужна уборка</span><strong>{dirty}</strong></div>
          </div>
          <div className="home-status-bar" aria-label={`${occupied} заняты, ${ready} готовы к посадке, ${dirty} требуют уборки`}>
            <span className="occupied" style={{ width: `${allTables.length ? occupied / allTables.length * 100 : 0}%` }} />
            <span className="ready" style={{ width: `${allTables.length ? ready / allTables.length * 100 : 0}%` }} />
            <span className="dirty" style={{ width: `${allTables.length ? dirty / allTables.length * 100 : 0}%` }} />
          </div>
          <div className="module-footer">
            Посмотреть столы
            <Icon name="chevron" />
          </div>
        </Link>

        <Link className="module-card home-module-card occupancy-module-card" to={url("occupancy")}>
          <div className="module-top">
            <span className="module-icon">
              <Icon name="users" />
            </span>
            <span className="module-name">Загрузка зала</span>
          </div>
          <div className="home-occupancy-stats">
            <div><span>Гостей в зале</span><strong>{guests}</strong><small>все столы</small></div>
            <div><span>Заполненность зала</span><strong>{occPct}%</strong><small>посадочных мест</small></div>
          </div>
          <Badge className="home-module-badge" color={occupancyIssues.length ? "amber" : ""}>
            {occupancyIssues.length ? `Событий: ${occupancyIssues.length}` : "Нет событий"}
          </Badge>
          <div className="module-footer">
            Изучить загрузку
            <Icon name="chevron" />
          </div>
        </Link>

        <Link className="module-card home-module-card staff-module-card" to={url("staff")}>
          <div className="module-top">
            <span className="module-icon">
              <Icon name="staff" />
            </span>
            <span className="module-name">Работа персонала</span>
          </div>
          <div className="home-staff-stats">
            <div><span>Присутствие</span><strong>{staffOnlyPosts.length ? `${avgStaffPresencePct}%` : "—"}</strong></div>
            <div><span>На постах</span><strong>{staffOnlyPosts.length ? activeStaffPostsCount : "—"}</strong><small>{staffOnlyPosts.length ? `из ${staffOnlyPosts.length}` : "не размечены"}</small></div>
            <div><span>В зонах отдыха</span><strong>{staffRestZones.length ? staffRestZones.filter((post) => post.presentNow).length : "—"}</strong><small>{staffRestZones.length ? `из ${staffRestZones.length}` : "не размечены"}</small></div>
          </div>
          <Badge className="home-module-badge" color={staffViolations ? "red" : ""}>{staffViolations ? `Нарушения: ${staffViolations}` : "Нет нарушений"}</Badge>
          <div className="module-footer">
            Проверить смену
            <Icon name="chevron" />
          </div>
        </Link>
      </div>

      <div className="home-grid has-cameras">
        <Panel
          title="Требуют внимания"
          subtitle="Последние отклонения от нормативов"
          right={
            <Link className="text-link" to={url("events")}>
              Все события
            </Link>
          }
        >
          <EventList
            events={attentionEvents}
            onSelectEvent={(ev) => openEventModal(ev.id)}
          />
        </Panel>

        <Panel
          title="Гости в течение дня"
          subtitle="Количество одновременно присутствующих гостей"
        >
          <div className="panel-body">
            <div className="spread home-guests-now">
              <div className="occupancy-number">
                {guests} <span>в зале на {new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</span>
              </div>
            </div>
            <HourlyChart points={hourlyPoints} />
            <div className="insight-line">
              <Icon name="calendar" />
              <span>
                  {hasHourlyData && peakPoint.maxGuests > 0
                  ? `Зафиксированный пик за период — ${peakPoint.maxGuests} гостей в ${peakPoint.label}.`
                  : "После запуска наблюдения здесь отобразится фактический пиковый час."}
              </span>
            </div>
            <div style={{ marginTop: 14 }}>
              <Link className="btn" to={url("forecast")}>
                <Icon name="calendar" />
                <span>План смены</span>
              </Link>
            </div>
          </div>
        </Panel>

        <Panel
          title="Камеры"
          subtitle="AI-разметка · 1 кадр в 5 сек"
          right={<Badge>{cameras.length}</Badge>}
        >
          <div className="home-camera-list">
            {cameras.map((cam) => {
              const isRunning = cam.status === "running";
              const zonesCount = cam.zonesCount ?? 0;
              const statusLabel = isRunning
                ? "Live"
                : zonesCount > 0
                  ? `${zonesCount} зон`
                  : "Без зон";
              const badgeColor = isRunning ? "green" : zonesCount > 0 ? "amber" : "";
              const scenario = scenariosByVenue[cam.venueId];
              const cameraTables = allTables.filter((table) => table.venue === cam.venueId && table.camera === cam.id);
              const cameraSeats = cameraTables.reduce((sum, table) => sum + table.capacity, 0);

              return (
                <article key={`${cam.venueId}-${cam.id}`} className="home-camera-item">
                  <Link className="home-camera-frame camera-preview-link" to={url("service", { restaurant: cam.venueId, camera: cam.id })} aria-label={`Открыть статус столов: ${cam.name}`}>
                    <CameraPreviewThumb
                      previewUrl={scenario?.previewUrl}
                      posterUrl={scenario?.posterUrl}
                      title={`${cam.name} · ${getVenueName(cam.venueId)}`}
                      cameraCode={cam.code}
                      statusLabel={statusLabel}
                      badgeColor={badgeColor}
                    />
                  </Link>
                  <div className="home-camera-meta">
                    <strong>{cam.name}</strong>
                    <span>
                      {getVenueName(cam.venueId)} · Столов: {cameraTables.length} · {cameraSeats} мест
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </Panel>
      </div>
    </>
  );
}
