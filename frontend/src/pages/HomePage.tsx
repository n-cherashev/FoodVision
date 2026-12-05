import { Link } from "react-router-dom";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";
import { getEventReviewStatus } from "@/entities/event/model";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { getHourlyOccupancy } from "@/shared/mocks/baselineData";
import { getScopeVenueIds } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { EventList } from "@/widgets/events-list/EventList";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";

export function HomePage() {
  const { restaurant, period, periodLabel, dataDate, url } = useRouter();
  const {
    allTables,
    allEvents,
    reviews,
    staff,
    rules,
    backendConnected,
    cameras,
    openEventModal,
    saveReport,
  } = useAppData();

  const occupied = allTables.filter((t) => t.state === "occupied").length;
  const dirty = allTables.filter((t) => t.state === "dirty").length;
  const ready = allTables.length - occupied - dirty;
  const guests = allTables.reduce((s, t) => s + t.guests, 0);
  const totalCap = Math.max(1, allTables.reduce((s, t) => s + t.capacity, 0));
  const occPct = allTables.length > 0 ? Math.round((guests / totalCap) * 100) : 0;
  const scopeCount = getScopeVenueIds(restaurant).length;
  const approachSamples = allTables
    .map((t) => t.approachMinutes)
    .filter((v): v is number => v !== null);
  const avgApproachLabel =
    approachSamples.length > 0
      ? String(
          Math.round(
            (approachSamples.reduce((a, b) => a + b, 0) / approachSamples.length) * 10
          ) / 10
        ).replace(".", ",")
      : "—";
  const runningCameras = cameras.filter((c) => c.status === "running").length;

  const attentionEvents = allEvents
    .filter((e) => !["closed", "false"].includes(getEventReviewStatus(e.id, reviews)))
    .slice(0, 4);

  const staffIssuesCount = allEvents.filter(
    (e) =>
      e.module === "staff" &&
      !["closed", "false"].includes(getEventReviewStatus(e.id, reviews))
  ).length;

  const serviceIssuesCount = allEvents.filter(
    (e) =>
      e.module === "service" &&
      !["closed", "false"].includes(getEventReviewStatus(e.id, reviews))
  ).length;

  const hourlyValues = getHourlyOccupancy(restaurant, period);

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
      staff,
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
        <Link className="module-card" to={url("tables")}>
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
            <span>мин до официанта</span>
          </div>
          <p className="module-description">Среднее время первого подхода</p>
          <div className="card-mini">
            <Badge color="amber">Событий: {serviceIssuesCount}</Badge>
            <span className="muted">в текущей посадке</span>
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
              points="0,30 20,25 40,28 60,18 80,12 100,19 120,9 140,13 160,4 180,7 200,2"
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
            {staff.length - scopeCount}
            <span>из {staff.length} на постах</span>
          </div>
          <p className="module-description">Присутствие и рабочие действия</p>
          <div className="card-mini">
            <Badge color="amber">Эпизодов: {staffIssuesCount}</Badge>
            <span className="muted">нужна проверка</span>
          </div>
          <div className="module-footer">
            Проверить смену
            <Icon name="staff" />
          </div>
        </Link>
      </div>

      <div className="home-grid">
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
            reviews={reviews}
            onSelectEvent={(ev) => openEventModal(ev.id)}
          />
        </Panel>

        <Panel
          title="Гости в течение дня"
          subtitle="Количество одновременно присутствующих гостей"
          right={
            <Link className="text-link" to={url("forecast")}>
              План смены
            </Link>
          }
          note="Период после 15:20 показан по среднему профилю сопоставимых дней."
        >
          <div className="panel-body">
            <div className="spread">
              <div className="occupancy-number">
                {guests} <span>в зале по видео</span>
              </div>
              <Badge>{runningCameras > 0 ? "Live с backend" : "Ожидание запуска"}</Badge>
            </div>
            <div className="progress">
              <span style={{ width: `${Math.min(100, occPct)}%` }} />
            </div>
            <HourlyChart values={hourlyValues} />
            <div className="insight-line">
              <Icon name="calendar" />
              <span>
                Ожидаемый вечерний пик — 20:00. Проверьте состав смены до начала высокой
                загрузки.
              </span>
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}
