import { useState, type FormEvent } from "react";
import type { ModuleId } from "@/shared/api/contracts";
import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { triggerWorkbookDownload } from "@/shared/lib/xlsx";
import { getVenueName, MODULES } from "@/shared/mocks/directory";
import { EmptyState } from "@/shared/ui/EmptyState";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";

export function ReportsPage() {
  const { restaurant, period, periodLabel, dataDate } = useRouter();
  const {
    allTables,
    hourlyOccupancyByVenue,
    allEvents,
    reviews,
    rules,
    reports,
    saveReport,
    showToast,
  } = useAppData();

  const [selectedModule, setSelectedModule] = useState<ModuleId | "all">("all");
  const [includeMetrics, setIncludeMetrics] = useState(true);
  const [includeEvents, setIncludeEvents] = useState(true);

  function triggerExport(mod: ModuleId | "all", withMetrics: boolean, withEvents: boolean) {
    if (!withMetrics && !withEvents) {
      showToast("Выберите хотя бы один набор данных");
      return;
    }
    const report = createAndDownloadReport({
      module: mod,
      withMetrics,
      withEvents,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: null,
      tables: allTables,
      hourlyOccupancy: aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant),
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    triggerExport(selectedModule, includeMetrics, includeEvents);
  }

  return (
    <>
      <PageHead
        title="Отчёты"
        subtitle="Выгрузка показателей и событий в Excel с учётом ресторана и периода."
        onExport={() => triggerExport(selectedModule, includeMetrics, includeEvents)}
      />

      <div className="two-col">
        <Panel
          title="Новый отчёт"
          subtitle="Таблицы с числовыми значениями и понятными названиями столбцов"
        >
          <form className="settings-form" onSubmit={handleFormSubmit}>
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

            <span className="field">Состав отчёта</span>

            <label className="row small">
              <input
                type="checkbox"
                checked={includeMetrics}
                onChange={(e) => setIncludeMetrics(e.target.checked)}
              />
              Показатели и наблюдения
            </label>

            <label className="row small">
              <input
                type="checkbox"
                checked={includeEvents}
                onChange={(e) => setIncludeEvents(e.target.checked)}
              />
              События и решения управляющего
            </label>

            <div className="disabled-info">
              Ресторан: <strong>{getVenueName(restaurant)}</strong>
              <br />
              Период: <strong>{periodLabel}</strong>
              <br />
              Выбор ресторана и периода доступен в верхней панели.
            </div>

            <button className="btn primary" type="submit">
              <Icon name="download" />
              Скачать Excel (.xlsx)
            </button>
          </form>
        </Panel>

        <Panel
          title="Что попадёт в файл"
          subtitle="Каждый набор данных находится на отдельном листе"
        >
          <div className="panel-body stack">
            <div>
              <h3>Параметры отчёта</h3>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.7 }}>
                Ресторан, период, камера, направление и применённые фильтры.
              </p>
            </div>
            <div>
              <h3>Показатели</h3>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.7 }}>
                Состояния столов, время обслуживания и загрузка зала.
              </p>
            </div>
            <div>
              <h3>События</h3>
              <p className="small muted" style={{ marginTop: 8, lineHeight: 1.7 }}>
                Время, объект, фактическое значение, норматив, статус проверки и комментарий.
              </p>
            </div>
            <div className="insight-line">
              <Icon name="file" />
              <span>Файл открывается в Excel, Numbers и других редакторах таблиц.</span>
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
