import { Link } from "react-router-dom";
import type { VenueId } from "@/shared/api/contracts";
import { filterOperationalEvents } from "@/entities/event/model";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatDurationRu, formatVideoSeconds } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/Badge";
import { DataFreshnessBanner } from "@/shared/ui/DataFreshnessBanner";
import { FilterBar } from "@/shared/ui/FilterBar";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { EventList } from "@/widgets/events-list/EventList";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function ServicePage() {
  const { restaurant, period, periodLabel, dataDate, params, url, go, setFilter } =
    useRouter();
  const {
    modules,
    cameras,
    scenariosByVenue,
    hourlyOccupancyByVenue,
    summaryByVenue,
    sessionsByVenue,
    videoTimes,
    setVideoTime,
    rules,
    reviews,
    allEvents,
    openTableModal,
    saveReport,
    openEventModal,
  } = useAppData();

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);
  const summary = summaryByVenue[venueId];
  const sessions = sessionsByVenue[venueId] ?? [];

  const stageFilter = params.get("stage") ?? "";
  const onlyDelays = params.get("delays") === "1";
  const activeCamera = cameras.find((c) => c.id === params.get("camera")) ?? cameras[0];

  let occupiedTables = evaluation.tables.filter((t) => t.state === "occupied");
  if (onlyDelays) {
    occupiedTables = occupiedTables.filter((t) => {
      if (stageFilter === "approach") return (t.approachMinutes ?? 0) > rules.approach;
      if (stageFilter === "food") return t.foodMinutes > rules.food;
      if (stageFilter === "bill") return t.billMinutes > rules.bill;
      return (t.approachMinutes ?? 0) > rules.approach || t.waitingSeconds > rules.approach * 60;
    });
  }

  const serviceEvents = filterOperationalEvents(allEvents, reviews, {
    module: "service",
    camera: activeCamera?.id ?? null,
  });

  const avgApproachMinutes =
    summary.avgFirstContactSeconds !== null
      ? Math.round((summary.avgFirstContactSeconds / 60) * 10) / 10
      : null;
  const avgCleaningMinutes =
    summary.avgCleaningSeconds !== null
      ? Math.round((summary.avgCleaningSeconds / 60) * 10) / 10
      : null;
  const avgVisitMinutes =
    summary.avgVisitSeconds !== null
      ? Math.round((summary.avgVisitSeconds / 60) * 10) / 10
      : null;

  function handleExport() {
    const report = createAndDownloadReport({
      module: "service",
      withMetrics: true,
      withEvents: true,
      scope: venueId,
      period,
      periodLabel,
      dataDate,
      cameraId: activeCamera?.id ?? "hall-01",
      tables: evaluation.tables,
      hourlyOccupancy: hourlyOccupancyByVenue[venueId] ?? [],
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  const stageRows: Array<{
    label: string;
    valueSeconds: number | null;
    normMinutes: number | null;
    scaleMinutes: number;
  }> = [
    {
      label: "Посадка → первый подход",
      valueSeconds: summary.avgFirstContactSeconds,
      normMinutes: rules.approach,
      scaleMinutes: Math.max(5, rules.approach * 2),
    },
    {
      label: "Длительность визита",
      valueSeconds: summary.avgVisitSeconds,
      normMinutes: null,
      scaleMinutes: 60,
    },
    {
      label: "Длительность уборки",
      valueSeconds: summary.avgCleaningSeconds,
      normMinutes: rules.clean,
      scaleMinutes: Math.max(10, rules.clean * 2),
    },
  ];

  if (summary.hasPosData) {
    stageRows.push(
      {
        label: "Заказ → первое блюдо (POS)",
        valueSeconds: summary.avgOrderToFoodSeconds,
        normMinutes: rules.food,
        scaleMinutes: 30,
      },
      {
        label: "Запрос счёта → расчёт (POS)",
        valueSeconds: summary.avgBillToCloseSeconds,
        normMinutes: rules.bill,
        scaleMinutes: 15,
      }
    );
  }

  return (
    <>
      <PageHead
        title="Обслуживание гостей"
        subtitle={modules.service.intro}
        onExport={handleExport}
      />

      <div className="camera-context">
        <Icon name="camera" />
        <strong>{activeCamera?.name ?? "Основной зал"}</strong>
        <span>
          {activeCamera?.code ?? "CAM 01"} · {activeCamera?.zone}
        </span>
        <Link className="text-link" to={url("service", { camera: null })}>
          Выбрать другую камеру
        </Link>
      </div>

      <DataFreshnessBanner
        camera={activeCamera}
        dataFreshness={scenario.dataFreshness}
        qualityStatus={scenario.qualityStatus}
        qualityIssues={scenario.qualityIssues}
      />

      <FilterBar
        onReset={() => go("service", { camera: activeCamera?.id ?? "hall-01" })}
        right={
          <label className="row small">
            <input
              type="checkbox"
              checked={onlyDelays}
              onChange={(e) => setFilter("delays", e.target.checked ? "1" : null)}
            />
            Только задержки
          </label>
        }
      >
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
          Этап
          <select
            className="control"
            value={stageFilter}
            onChange={(e) => setFilter("stage", e.target.value)}
          >
            <option value="">Все этапы</option>
            <option value="approach">Первый подход</option>
            <option value="clean">Уборка</option>
          </select>
        </label>
      </FilterBar>

      <StatStrip
        items={[
          {
            label: "До первого подхода",
            value: formatDurationRu(summary.avgFirstContactSeconds),
            sub: `Норматив — ${rules.approach} мин`,
            tone:
              avgApproachMinutes !== null && avgApproachMinutes > rules.approach
                ? "warn"
                : "good",
          },
          {
            label: "Средняя длительность визита",
            value: formatDurationRu(summary.avgVisitSeconds),
            sub: `Завершённых визитов: ${summary.completedVisits}`,
          },
          {
            label: "Подходов персонала",
            value: summary.totalApproaches,
            sub: `Всего посадок: ${summary.totalVisits} · нарушений SLA: ${summary.slaViolationsCount}`,
            tone: summary.slaViolationsCount > 0 ? "warn" : "good",
          },
          {
            label: "Посадок в работе",
            value: occupiedTables.length,
            sub: "Занято на текущей секунде",
          },
        ]}
      />

      <div className="module-workspace">
        <Panel
          title="Время по этапам"
          subtitle="Средние фактические значения из БД по видеоаналитике"
          note={
            summary.hasPosData
              ? "Этапы заказа и расчёта получены из модуля заказов (POS)."
              : "Модуль POS-заказов не содержит записей для этой сессии — отображаются только этапы CV-аналитики."
          }
        >
          <div className="stage-bars">
            {stageRows.map((row) => {
              const mins =
                row.valueSeconds !== null ? row.valueSeconds / 60 : null;
              const isLate =
                mins !== null && row.normMinutes !== null && mins > row.normMinutes;
              return (
                <div className="stage-row" key={row.label}>
                  <div className="spread small">
                    <span>{row.label}</span>
                    <strong>{formatDurationRu(row.valueSeconds)}</strong>
                  </div>
                  <div className="bar">
                    {mins !== null ? (
                      <span
                        className={isLate ? "late" : ""}
                        style={{
                          width: `${Math.min(100, Math.max(2, (mins / row.scaleMinutes) * 100))}%`,
                        }}
                      />
                    ) : null}
                    {row.normMinutes !== null ? (
                      <i
                        className="threshold"
                        style={{
                          left: `${Math.min(100, (row.normMinutes / row.scaleMinutes) * 100)}%`,
                        }}
                        title={`Норматив ${row.normMinutes} мин`}
                      />
                    ) : null}
                  </div>
                  <small className="muted">
                    {row.normMinutes !== null
                      ? `Норматив — ${row.normMinutes} мин`
                      : avgVisitMinutes !== null
                        ? `Среднее — ${String(avgVisitMinutes).replace(".", ",")} мин`
                        : "По завершённым сессиям"}
                  </small>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel
          title="Камера"
          subtitle="Проверка эпизодов обслуживания"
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
        <Panel title="Текущие посадки" subtitle="Занятые столы в реальном времени">
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Стол</th>
                  <th>Гостей</th>
                  <th>Первый подход</th>
                  <th>Подходов</th>
                  <th>Ожидание</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {occupiedTables.length ? (
                  occupiedTables.map((t) => (
                    <tr key={t.code}>
                      <td>
                        <strong>{t.code}</strong>
                      </td>
                      <td>
                        {t.guests} / {t.capacity}
                      </td>
                      <td>
                        {t.firstContactSeconds !== null ? (
                          <Badge color="green">{formatDurationRu(t.firstContactSeconds)}</Badge>
                        ) : (
                          <Badge color="amber">Ожидает подхода</Badge>
                        )}
                      </td>
                      <td>{t.staffVisitsCount}</td>
                      <td>{formatDurationRu(t.waitingSeconds)}</td>
                      <td>
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => openTableModal(t.venue, t.id)}
                        >
                          История
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6}>Сейчас занятых столов нет.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="История визитов (сессии)" subtitle="Фактические посадки, зафиксированные в БД">
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Стол</th>
                  <th>Макс. гостей</th>
                  <th>Интервал ролика</th>
                  <th>1-й подход</th>
                  <th>Подходов</th>
                  <th>Уборка</th>
                </tr>
              </thead>
              <tbody>
                {sessions.length ? (
                  sessions.slice(0, 8).map((s) => (
                    <tr key={s.id}>
                      <td>
                        <strong>{s.tableId}</strong>
                      </td>
                      <td>{s.maxPeople}</td>
                      <td className="num">
                        {formatVideoSeconds(s.startedAt)} –{" "}
                        {s.endedAt !== null ? formatVideoSeconds(s.endedAt) : "активно"}
                      </td>
                      <td>
                        {s.firstContactAt !== null ? (
                          <Badge color={s.slaViolated ? "red" : "green"}>
                            {formatDurationRu(s.firstContactAt)}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>{s.staffVisitsCount}</td>
                      <td>{formatDurationRu(s.cleaningDurationSeconds)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6}>Зафиксированных визитов пока нет.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <div style={{ marginTop: 22 }}>
        <Panel
          title="События обслуживания"
          subtitle="Посадки, ожидание первого подхода и контакты с гостями"
        >
          <EventList
            events={serviceEvents}
            reviews={reviews}
            onSelectEvent={(ev) => openEventModal(ev.id)}
          />
        </Panel>
      </div>
    </>
  );
}
