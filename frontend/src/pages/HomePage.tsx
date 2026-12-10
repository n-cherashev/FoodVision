import { Link } from "react-router-dom";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";
import { formatDurationRu } from "@/shared/lib/format";
import { getVenueName } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { CameraPreviewThumb } from "@/widgets/camera-video/CameraPreviewThumb";
import { EventList } from "@/widgets/events-list/EventList";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";

export function HomePage() {
  const { restaurant, period, periodLabel, dataDate, url } = useRouter();
  const {
    allTables,
    allEvents,
    reviews,
    rules,
    backendConnected,
    cameras,
    scenariosByVenue,
    staffPosts,
    hourlyOccupancyByVenue,
    summaryByVenue,
    openEventModal,
    saveReport,
  } = useAppData();

  const occupied = allTables.filter((t) => t.state === "occupied").length;
  const dirty = allTables.filter((t) => t.state === "dirty").length;
  const ready = allTables.length - occupied - dirty;
  const guests = allTables.reduce((s, t) => s + t.guests, 0);
  const totalCap = Math.max(1, allTables.reduce((s, t) => s + t.capacity, 0));
  const occPct = allTables.length > 0 ? Math.round((guests / totalCap) * 100) : 0;

  const avgApproachSeconds =
    restaurant === "all"
      ? (() => {
          const vals = [summaryByVenue.pat.avgFirstContactSeconds, summaryByVenue.pok.avgFirstContactSeconds].filter(
            (v): v is number => v !== null
          );
          return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        })()
      : summaryByVenue[restaurant].avgFirstContactSeconds;

  const avgApproachLabel = formatDurationRu(avgApproachSeconds);
  const runningCameras = cameras.filter((c) => c.status === "running").length;

  const attentionEvents = allEvents.slice(0, 4);

  const serviceIssuesCount = allEvents.filter((e) => e.module === "service").length;
  const staffOnlyPosts = staffPosts.filter((p) => p.zoneType === "staff_post");
  const activeStaffPostsCount = staffOnlyPosts.filter((p) => p.presentNow).length;
  const avgStaffPresencePct = staffOnlyPosts.length
    ? Math.round(
        staffOnlyPosts.reduce((s, p) => s + p.presencePct, 0) / staffOnlyPosts.length
      )
    : 0;
  const staffPhoneIncidents = staffOnlyPosts.reduce((s, p) => s + p.phoneIncidents, 0);

  const hourlyPoints = aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant);
  const hasHourlyData = hourlyPoints.some((p) => p.hasData);
  const peakPoint = hourlyPoints.reduce(
    (best, cur) => (cur.maxGuests > best.maxGuests ? cur : best),
    hourlyPoints[0] ?? { label: "—", maxGuests: 0, hasData: false }
  );

  const sparkMax = Math.max(1, ...hourlyPoints.map((p) => p.maxGuests));
  const sparkPoints =
    hourlyPoints.length > 1
      ? hourlyPoints
          .map((p, idx) => {
            const x = Math.round((idx / (hourlyPoints.length - 1)) * 200);
            const y = Math.round(32 - (p.maxGuests / sparkMax) * 28);
            return `${x},${y}`;
          })
          .join(" ")
      : "0,32 200,32";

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
        title="Текущий мониторинг"
        subtitle="Выберите направление, чтобы перейти к камерам и подробной аналитике."
        hideEyebrow
        extra={
          <span className="snapshot">
            <Icon name="clock" />
            {backendConnected
              ? `Backend · камер активно: ${runningCameras}/${cameras.length}`
              : "Подключение к backend…"}
          </span>
        }
        onExport={handleExport}
      />

      <div className="module-grid">
        <Link className="module-card" to={url("service")}>
          <div className="module-top">
            <span className="module-icon">
              <Icon name="table" />
            </span>
            <span className="module-name">Статус столов</span>
          </div>
          <div className="big-value">
            {occupied}
            <span>из {allTables.length} заняты</span>
          </div>
          <p className="module-description">
            Готовы к посадке: {ready} · нужна уборка: {dirty}
          </p>
          <div className="mini-states">
            <span style={{ flex: Math.max(0.2, occupied) }} />
            <span className="dirty" style={{ flex: Math.max(0.2, dirty) }} />
            <span className="ready" style={{ flex: Math.max(0.2, ready) }} />
          </div>
          <div className="module-footer">
            Посмотреть столы
            <Icon name="table" />
          </div>
        </Link>

        <Link className="module-card" to={url("service")}>
          <div className="module-top">
            <span className="module-icon">
              <Icon name="service" />
            </span>
            <span className="module-name">Обслуживание гостей</span>
          </div>
          <div className="big-value">
            {avgApproachLabel}
            <span>до официанта</span>
          </div>
          <p className="module-description">Среднее время первого подхода по CV</p>
          <div className="card-mini">
            <Badge color="amber">Событий: {serviceIssuesCount}</Badge>
            <span className="muted">по видеоаналитике</span>
          </div>
          <div className="module-footer">
            Проверить обслуживание
            <Icon name="service" />
          </div>
        </Link>

        <Link className="module-card" to={url("occupancy")}>
          <div className="module-top">
            <span className="module-icon">
              <Icon name="users" />
            </span>
            <span className="module-name">Загрузка зала</span>
          </div>
          <div className="big-value">
            {guests}
            <span>гостей в зале</span>
          </div>
          <p className="module-description">{occPct}% посадочных мест занято</p>
          <svg className="mini-spark" viewBox="0 0 200 35" aria-hidden="true">
            <polyline
              points={sparkPoints}
              stroke="#d4af24"
              fill="none"
              strokeWidth="2"
            />
          </svg>
          <div className="module-footer">
            Изучить загрузку
            <Icon name="chart" />
          </div>
        </Link>

        <Link className="module-card" to={url("staff")}>
          <div className="module-top">
            <span className="module-icon">
              <Icon name="staff" />
            </span>
            <span className="module-name">Работа персонала</span>
          </div>
          <div className="big-value">
            {staffOnlyPosts.length > 0 ? activeStaffPostsCount : "—"}
            <span>
              {staffOnlyPosts.length > 0
                ? `из ${staffOnlyPosts.length} постов`
                : "посты не размечены"}
            </span>
          </div>
          <p className="module-description">Присутствие и рабочие действия</p>
          <div className="card-mini">
            <Badge
              color={
                staffPhoneIncidents > 0
                  ? "amber"
                  : staffOnlyPosts.length > 0
                    ? "green"
                    : ""
              }
            >
              {staffOnlyPosts.length > 0
                ? `Присутствие: ${avgStaffPresencePct}%`
                : "Обезличенный учёт"}
            </Badge>
          </div>
          <div className="module-footer">
            Проверить смену
            <Icon name="staff" />
          </div>
        </Link>
      </div>

      <div className="home-grid has-cameras">
        <Panel
          title="Требуют внимания"
          subtitle="Последние наблюдения и отклонения от нормативов"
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
          subtitle="Пиковое количество гостей по часам из БД"
          note={
            hasHourlyData
              ? "Показаны фактические наблюдения видеоаналитики за выбранный период."
              : "Запустите наблюдение камеры, чтобы собрать почасовую статистику."
          }
        >
          <div className="panel-body">
            <div className="spread" style={{ marginBottom: 14 }}>
              <div className="occupancy-number">
                {guests} <span>в зале по видео</span>
              </div>
              <Badge>{runningCameras > 0 ? "Live с backend" : "Ожидание запуска"}</Badge>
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

              return (
                <article key={`${cam.venueId}-${cam.id}`} className="home-camera-item">
                  <div className="home-camera-frame">
                    <CameraPreviewThumb
                      previewUrl={scenario?.previewUrl}
                      posterUrl={scenario?.posterUrl}
                      title={`${cam.name} · ${getVenueName(cam.venueId)}`}
                      cameraCode={cam.code}
                      statusLabel={statusLabel}
                      badgeColor={badgeColor}
                    />
                  </div>
                  <div className="home-camera-meta">
                    <strong>{cam.name}</strong>
                    <span>
                      {getVenueName(cam.venueId)} · {cam.zone}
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
