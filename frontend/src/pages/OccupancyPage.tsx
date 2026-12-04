import { Link } from "react-router-dom";
import type { VenueId } from "@/shared/api/contracts";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { formatDecimalRu, formatVideoSeconds } from "@/shared/lib/format";
import { getHourlyOccupancy } from "@/shared/mocks/baselineData";
import { FilterBar } from "@/shared/ui/FilterBar";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { StatStrip } from "@/shared/ui/StatCard";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { HourlyChart } from "@/widgets/occupancy-charts/HourlyChart";
import { WeeklyHeatmap } from "@/widgets/occupancy-charts/WeeklyHeatmap";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function OccupancyPage() {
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
    saveReport,
  } = useAppData();

  const venueId: VenueId = restaurant === "pok" ? "pok" : "pat";
  const scenario = scenariosByVenue[venueId];
  const currentTime = videoTimes[venueId];
  const evaluation = scenario.evaluateAt(currentTime, rules);

  const hourFilter = params.get("hour") ?? "";
  const activeCamera = cameras.find((c) => c.id === params.get("camera")) ?? cameras[0];
  const totalCap = Math.max(1, evaluation.tables.reduce((s, t) => s + t.capacity, 0));
  const occPct = Math.round((evaluation.seatedGuests / totalCap) * 100);
  const hourlyValues = getHourlyOccupancy(venueId, period, hourFilter ? Number(hourFilter) % 5 : 0);
  const peak = Math.max(...hourlyValues);

  function handleExport() {
    const report = createAndDownloadReport({
      module: "occupancy",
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
        title="Загрузка зала"
        subtitle={modules.occupancy.intro}
        extra={
          <Link className="btn" to={url("forecast")}>
            <Icon name="calendar" />
            <span>План смены</span>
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
        <Link className="text-link" to={url("occupancy", { camera: null })}>
          Выбрать другую камеру
        </Link>
      </div>

      <FilterBar onReset={() => go("occupancy", { camera: activeCamera?.id ?? "hall-01" })}>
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
          Интервал
          <select
            className="control"
            value={hourFilter}
            onChange={(e) => setFilter("hour", e.target.value)}
          >
            <option value="">Весь день</option>
            <option value="10">10:00–12:00</option>
            <option value="12">12:00–14:00</option>
            <option value="14">14:00–16:00</option>
            <option value="16">16:00–18:00</option>
            <option value="18">18:00–20:00</option>
            <option value="20">20:00–22:00</option>
          </select>
        </label>
      </FilterBar>

      <StatStrip
        items={[
          {
            label: "Гостей в зале",
            value: evaluation.seatedGuests,
            sub: `На ${formatVideoSeconds(currentTime)} ролика`,
          },
          {
            label: "Посадочных мест занято",
            value: `${occPct}%`,
            sub: `${evaluation.seatedGuests} из ${totalCap} мест`,
          },
          {
            label: "Пиковая загрузка",
            value: `${peak} гостей`,
            sub: "По профилю выбранного дня",
          },
          {
            label: "Гостей на официанта",
            value: formatDecimalRu(evaluation.seatedGuests / 3),
            sub: "По 3 официантам на смене",
          },
        ]}
      />

      <div className="module-workspace">
        <Panel
          title="Гости в течение дня"
          subtitle="Наведите на точки графика, чтобы увидеть значение"
          note="Данные после среза 15:20 — средние значения сопоставимых дней, используемые для планирования."
        >
          <div className="panel-body">
            <HourlyChart values={hourlyValues} />
            <div className="legend">
              <span>
                <i className="current" />
                Гости в зале
              </span>
            </div>
            {hourFilter ? (
              <p className="insight-line">
                <Icon name="filter" />
                <span>
                  Выбран интервал {hourFilter}:00–{Number(hourFilter) + 2}:00. Подробности:{" "}
                  {Number(hourFilter) < 16 ? "текущий день" : "сопоставимые дни"}.
                </span>
              </p>
            ) : null}
          </div>
        </Panel>

        <Panel
          title="Камера"
          subtitle="Контроль выбранной зоны"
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
          title="Загрузка по дням и часам"
          subtitle="Средняя занятость мест за 4 сопоставимые недели"
        >
          <WeeklyHeatmap onSelectHour={(h) => setFilter("hour", h)} />
        </Panel>

        <Panel
          title="Команда и нагрузка"
          subtitle="Число сотрудников учитывается по должностям"
          note="Нагрузка кухни и бара рассчитывается по заказам при подключении POS. По камерам доступно присутствие на постах."
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Должность</th>
                  <th>На постах</th>
                  <th>Нагрузка</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Официанты</td>
                  <td>3</td>
                  <td>{formatDecimalRu(evaluation.seatedGuests / 3)} гостя / сотрудника</td>
                </tr>
                <tr>
                  <td>Хостес</td>
                  <td>1</td>
                  <td>Входящий поток</td>
                </tr>
                <tr>
                  <td>Бармен</td>
                  <td>1</td>
                  <td>По заказам бара</td>
                </tr>
                <tr>
                  <td>Кухня</td>
                  <td>3</td>
                  <td>По производственным постам</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="panel-body" style={{ paddingTop: 18 }}>
            <Link className="btn primary" to={url("forecast")}>
              <Icon name="calendar" />
              Рассчитать состав смены
            </Link>
          </div>
        </Panel>
      </div>
    </>
  );
}
