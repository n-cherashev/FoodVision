import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { ModuleId, PeriodPreset, VenueScope } from "@/shared/api/contracts";
import {
  aggregateHourlyOccupancy,
  fetchPlatformOverview,
  fetchShiftForecast,
  mapOverviewToFrontendState,
} from "@/shared/api/backendClient";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { triggerWorkbookDownload } from "@/shared/lib/xlsx";
import { formatShortDate } from "@/shared/lib/format";
import { getVenueName, MODULES, VENUES } from "@/shared/mocks/directory";
import { EmptyState } from "@/shared/ui/EmptyState";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

function isoShift(baseIso: string, delta: number): string {
  const d = new Date(`${baseIso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function ReportsPage() {
  const { restaurant, period, dataDate, params } = useRouter();
  const {
    allTables,
    hourlyOccupancyByVenue,
    heatmapByVenue,
    staffPosts,
    allEvents,
    reviews,
    rules,
    reports,
    staticMode,
    saveReport,
    showToast,
  } = useAppData();

  const [reportScope, setReportScope] = useState<VenueScope>(restaurant);
  const [reportPeriod, setReportPeriod] = useState<PeriodPreset>(period);
  const [anchorDate, setAnchorDate] = useState<string>(dataDate || todayIso());
  const [selectedModule, setSelectedModule] = useState<ModuleId | "all">("all");
  const [metricTables, setMetricTables] = useState(true);
  const [metricOccupancy, setMetricOccupancy] = useState(true);
  const [metricStaff, setMetricStaff] = useState(true);
  const [metricEvents, setMetricEvents] = useState(true);
  const [metricForecast, setMetricForecast] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setReportScope(restaurant);
  }, [restaurant]);

  useEffect(() => {
    setReportPeriod(period);
    setAnchorDate(dataDate || todayIso());
  }, [period, dataDate]);

  const effectiveRange = useMemo(() => {
    const nowIso = todayIso();
    if (reportPeriod === "today") {
      return { from: isoShift(nowIso, -6), to: nowIso };
    }
    if (reportPeriod === "tomorrow") {
      const tom = isoShift(nowIso, 1);
      return { from: isoShift(tom, -6), to: tom };
    }
    if (reportPeriod === "yesterday") {
      const yest = isoShift(nowIso, -1);
      return { from: isoShift(yest, -6), to: yest };
    }
    if (reportPeriod === "custom") {
      const end = anchorDate || params.get("to") || nowIso;
      const selectedFrom = params.get("from");
      const selectedTo = params.get("to");
      const from = selectedFrom && selectedTo === end ? selectedFrom : isoShift(end, -6);
      return from <= end ? { from, to: end } : { from: end, to: from };
    }
    return { from: isoShift(nowIso, -6), to: nowIso };
  }, [anchorDate, params, reportPeriod]);

  const effectivePeriodLabel = `${formatShortDate(effectiveRange.from)} — ${formatShortDate(effectiveRange.to)}`;

  async function triggerExport() {
    if (!metricTables && !metricOccupancy && !metricStaff && !metricEvents && !metricForecast) {
      showToast("Выберите хотя бы одну метрику или раздел отчёта");
      return;
    }

    setExporting(true);
    try {
      let tablesForScope = allTables.filter((t) => reportScope === "all" || t.venue === reportScope);
      let hourlyForScope = aggregateHourlyOccupancy(hourlyOccupancyByVenue, reportScope);
      let heatmapForScope =
        reportScope === "all"
          ? heatmapByVenue.pok.length >= heatmapByVenue.pat.length
            ? heatmapByVenue.pok
            : heatmapByVenue.pat
          : heatmapByVenue[reportScope] ?? [];
      let staffForScope = staffPosts.filter((p) => reportScope === "all" || p.venue === reportScope);
      let eventsForScope = allEvents.filter((e) => reportScope === "all" || e.venue === reportScope);

      if (!staticMode) {
        try {
          const freshOverview = await fetchPlatformOverview({
            period: "custom",
            from: effectiveRange.from,
            to: effectiveRange.to,
          });
          const mapped = mapOverviewToFrontendState(freshOverview, rules, undefined, false, effectiveRange.to);
          tablesForScope = mapped.allTables.filter((t) => reportScope === "all" || t.venue === reportScope);
          hourlyForScope = aggregateHourlyOccupancy(mapped.hourlyOccupancyByVenue, reportScope);
          heatmapForScope =
            reportScope === "all"
              ? mapped.heatmapByVenue.pok.length >= mapped.heatmapByVenue.pat.length
                ? mapped.heatmapByVenue.pok
                : mapped.heatmapByVenue.pat
              : mapped.heatmapByVenue[reportScope] ?? [];
          staffForScope = mapped.staffPosts.filter((p) => reportScope === "all" || p.venue === reportScope);
          eventsForScope = mapped.allEvents.filter((e) => reportScope === "all" || e.venue === reportScope);
        } catch {
          // keep currently loaded state if network request fails
        }
      }

      let forecastHours: Array<{
        label: string;
        expectedAvgGuests: number;
        expectedPeakGuests: number;
        expectedOccupancyPct: number;
        waiters: number;
        hostess: number;
        bartenders: number;
      }> = [];
      if (metricForecast) {
        try {
          const fc = await fetchShiftForecast({
            date: effectiveRange.to,
            restaurant: reportScope,
            norm: rules.guests,
            min: rules.min,
          });
          forecastHours = fc.hours;
        } catch {
          forecastHours = [];
        }
      }

      const report = createAndDownloadReport({
        module: selectedModule,
        withMetrics: metricTables || metricOccupancy || metricStaff,
        withEvents: metricEvents,
        scope: reportScope,
        period: reportPeriod,
        periodLabel: effectivePeriodLabel,
        dataDate: effectiveRange.to,
        cameraId: null,
        tables: tablesForScope,
        hourlyOccupancy: hourlyForScope,
        heatmap: heatmapForScope,
        staffPosts: staffForScope,
        events: eventsForScope,
        reviews,
        rules,
        metricsFlags: {
          tables: metricTables && (selectedModule === "all" || selectedModule === "tables" || selectedModule === "service"),
          service: metricTables && (selectedModule === "all" || selectedModule === "service"),
          occupancy: metricOccupancy && (selectedModule === "all" || selectedModule === "occupancy"),
          staff: metricStaff,
          events: metricEvents,
          forecast: metricForecast,
        },
        forecastHours,
      });
      saveReport(report);
      showToast("Excel-отчёт с графиками сформирован");
    } finally {
      setExporting(false);
    }
  }

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void triggerExport();
  }

  return (
    <>
      <PageHead
        title="Отчёты"
        subtitle="Гибкие фильтры по дате, филиалу и метрикам. Формирует оформленный шаблон Excel с графиками."
        onExport={() => void triggerExport()}
      />

      <div className="two-col">
        <Panel
          title="Конструктор отчёта"
          subtitle="Выберите филиал, неделю анализа и нужные разделы"
        >
          <form className="settings-form" onSubmit={handleFormSubmit}>
            <label className="field">
              Филиал
              <select
                className="control"
                value={reportScope}
                onChange={(e) => setReportScope(e.target.value as VenueScope)}
              >
                <option value="all">Вся сеть ({VENUES.length} филиала)</option>
                {VENUES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.address}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              Период недели
              <select
                className="control"
                value={reportPeriod}
                onChange={(e) => {
                  const nextP = e.target.value as PeriodPreset;
                  setReportPeriod(nextP);
                  if (nextP === "tomorrow") setAnchorDate(isoShift(todayIso(), 1));
                  else if (nextP === "yesterday") setAnchorDate(isoShift(todayIso(), -1));
                  else if (nextP === "today" || nextP === "week") setAnchorDate(todayIso());
                }}
              >
                <option value="today">Сегодня (неделя назад)</option>
                <option value="tomorrow">Завтра (неделя от завтра)</option>
                <option value="yesterday">Вчера (неделя от вчера)</option>
                <option value="custom">Выбрать опорную дату…</option>
              </select>
            </label>

            <label className="field">
              Опорная дата (неделя {effectivePeriodLabel})
              <input
                className="control"
                type="date"
                value={anchorDate}
                onChange={(e) => {
                  setAnchorDate(e.target.value);
                  setReportPeriod("custom");
                }}
              />
            </label>

            <label className="field">
              Направление
              <select
                className="control"
                value={selectedModule}
                onChange={(e) => setSelectedModule(e.target.value as ModuleId | "all")}
              >
                <option value="all">Все направления</option>
                {(Object.entries(MODULES) as [ModuleId, { name: string }][]).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>

            <span className="field">Метрики и листы Excel</span>

            <label className="row small">
              <input
                type="checkbox"
                checked={metricTables}
                onChange={(e) => setMetricTables(e.target.checked)}
              />
              Столы и время обслуживания
            </label>

            <label className="row small">
              <input
                type="checkbox"
                checked={metricOccupancy}
                onChange={(e) => setMetricOccupancy(e.target.checked)}
              />
              Загрузка зала, тепловая карта и графики
            </label>

            <label className="row small">
              <input
                type="checkbox"
                checked={metricStaff}
                onChange={(e) => setMetricStaff(e.target.checked)}
              />
              Работа персонала и стационарные посты
            </label>

            <label className="row small">
              <input
                type="checkbox"
                checked={metricEvents}
                onChange={(e) => setMetricEvents(e.target.checked)}
              />
              События и решения управляющего
            </label>

            <label className="row small">
              <input
                type="checkbox"
                checked={metricForecast}
                onChange={(e) => setMetricForecast(e.target.checked)}
              />
              План смены и потребность в персонале
            </label>

            <div className="disabled-info">
              Филиал: <strong>{getVenueName(reportScope)}</strong>
              <br />
              Окно недели: <strong>{effectivePeriodLabel}</strong>
            </div>

            <button className="btn primary" type="submit" disabled={exporting}>
              <Icon name="download" />
              {exporting ? "Формируем Excel…" : "Скачать Excel (.xlsx)"}
            </button>
          </form>
        </Panel>

        <Panel
          title="Структура шаблонного Excel-отчёта"
          subtitle="Автоматическое оформление таблиц и встроенные диаграммы"
        >
          <div className="panel-body stack">
            <div>
              <h3>Сводка и графики</h3>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.7 }}>
                Брендированная шапка Restovision, таблица ключевых KPI и встроенные графики
                почасовой загрузки и распределения событий.
              </p>
            </div>
            <div>
              <h3>Столы, персонал и загрузка</h3>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.7 }}>
                Отдельные листы с состоянием столов, матрицей 7-дневной тепловой карты и графиком
                динамики по дням недели.
              </p>
            </div>
            <div>
              <h3>События и план смены</h3>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.7 }}>
                Фактические значения, нормативы, статусы проверки и почасовой расчёт смен.
              </p>
            </div>
            <div className="insight-line">
              <Icon name="file" />
              <span>Совместимо с Microsoft Excel, LibreOffice Calc и Apple Numbers.</span>
            </div>
          </div>
        </Panel>
      </div>

      <div className="reports-history">
        <Panel
          title="История выгрузок"
          subtitle="Последние 10 файлов. История сохраняется в этом браузере."
        >
          {reports.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Отчёт</th>
                    <th>Ресторан</th>
                    <th>Период</th>
                    <th>Создан</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={r.id}>
                      <td>{r.name}</td>
                      <td>{r.venue}</td>
                      <td>{r.period}</td>
                      <td>{r.created}</td>
                      <td>
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => {
                            triggerWorkbookDownload(r.sheets, r.name);
                            showToast("Файл передан на скачивание");
                          }}
                        >
                          Скачать
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              iconName="file"
              title="Пока нет выгрузок"
              description="Создайте первый отчёт — он появится здесь."
            />
          )}
        </Panel>
      </div>
    </>
  );
}
