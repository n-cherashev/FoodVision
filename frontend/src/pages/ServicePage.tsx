import { Link } from "react-router-dom";
import type { VenueId } from "@/shared/api/contracts";
import { filterOperationalEvents } from "@/entities/event/model";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatVideoSeconds } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/Badge";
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
    videoTimes,
    setVideoTime,
    rules,
    reviews,
    staff,
    allEvents,
    openTableModal,
    openEventModal,
    saveReport,
  } = useAppData();

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);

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

  const avgApproachDisplay = evaluation.avgApproachMinutes
    ? `${String(evaluation.avgApproachMinutes).replace(".", ",")} мин`
    : "—";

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
            <option value="food">Первое блюдо</option>
            <option value="bill">Расчёт</option>
          </select>
        </label>
      </FilterBar>

      <StatStrip
        items={[
          {
            label: "До первого подхода",
            value: avgApproachDisplay,
            sub: `Норматив — ${rules.approach} минуты`,
            tone: evaluation.avgApproachMinutes > rules.approach ? "warn" : "good",
          },
          {
            label: "Заказ → первое блюдо",
            value: "16,4 мин",
            sub: `Норматив — ${rules.food} минут`,
            tone: "good",
          },
          {
            label: "Запрос счёта → расчёт",
            value: "4,0 мин",
            sub: `Норматив — ${rules.bill} минут`,
            tone: "good",
          },
          {
            label: "Посадок в работе",
            value: occupiedTables.length,
            sub: "Занятые столы по текущему фильтру",
          },
        ]}
      />

      <div className="module-workspace">
        <Panel
          title="Время по этапам"
          subtitle="Средние значения за выбранный период"
          note="Момент заказа и запроса счёта сопоставляется с данными POS. Подходы и посадки определяются по видео."
        >
          <div className="stage-bars">
            {[
              ["Посадка → первый подход", Math.max(0.3, evaluation.avgApproachMinutes || 1.5), rules.approach],
              ["Заказ → первое блюдо", 16.4, rules.food],
              ["Запрос счёта → расчёт", 4.0, rules.bill],
            ].map(([label, val, norm]) => {
              const numVal = Number(val);
              const numNorm = Number(norm);
              return (
                <div className="stage-row" key={String(label)}>
                  <div className="spread small">
                    <span>{label}</span>
                    <strong>{String(numVal).replace(".", ",")} мин</strong>
                  </div>
                  <div className="bar">
                    <span
                      className={numVal > numNorm ? "late" : ""}
                      style={{ width: `${Math.min(100, (numVal / 30) * 100)}%` }}
                    />
                    <i
                      className="threshold"
                      style={{ left: `${Math.min(100, (numNorm / 30) * 100)}%` }}
                      title={`Норматив ${numNorm} мин`}
                    />
                  </div>
                  <small className="muted">Норматив — {numNorm} мин</small>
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

      <div style={{ marginTop: 22 }}>
        <Panel title="Текущие посадки" subtitle="Занятые столы на текущей секунде видео">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Стол</th>
                  <th>Гостей</th>
                  <th>Первый подход</th>
                  <th>Подходов персонала</th>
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
                          <Badge color="green">{formatVideoSeconds(t.firstContactSeconds)}</Badge>
                        ) : (
                          <Badge color="amber">Ожидает подхода</Badge>
                        )}
                      </td>
                      <td>{t.staffVisitsCount}</td>
                      <td>{formatVideoSeconds(t.waitingSeconds)}</td>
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
                    <td colSpan={6}>Посадок по выбранным условиям нет.</td>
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
