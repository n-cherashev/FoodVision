import type { PhysicalTableState, RulesConfig, TableEntity } from "@/shared/api/contracts";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { getTableStateLabel } from "@/entities/table/model";
import { TableStatusBadge } from "@/entities/table/ui/TableStatusBadge";

interface FloorPlanPanelProps {
  tables: TableEntity[];
  statusFilter: PhysicalTableState | "";
  viewMode: "map" | "list";
  rules: RulesConfig;
  onChangeStatus: (status: PhysicalTableState | "") => void;
  onChangeView: (view: "map" | "list") => void;
  onOpenTable: (table: TableEntity) => void;
}

export function FloorPlanPanel({
  tables,
  statusFilter,
  viewMode,
  rules,
  onChangeStatus,
  onChangeView,
  onOpenTable,
}: FloorPlanPanelProps) {
  const filtered = tables.filter((t) => !statusFilter || t.state === statusFilter);
  const isList = viewMode === "list";

  return (
    <Panel
      title="Схема зала"
      subtitle="Три базовых состояния в реальном времени по видеоаналитике"
      right={
        <div className="panel-head-controls">
          <select
            className="control"
            aria-label="Состояние столов"
            value={statusFilter}
            onChange={(e) => onChangeStatus(e.target.value as PhysicalTableState | "")}
          >
            <option value="">Все состояния</option>
            <option value="occupied">Занят</option>
            <option value="dirty">Нужна уборка</option>
            <option value="ready">Готов к посадке</option>
          </select>
          <div className="segmented" aria-label="Вид столов">
            <button
              type="button"
              className="icon-btn-seg"
              aria-label="Схема"
              aria-pressed={!isList}
              onClick={() => onChangeView("map")}
            >
              <Icon name="grid" />
            </button>
            <button
              type="button"
              className="icon-btn-seg"
              aria-label="Список"
              aria-pressed={isList}
              onClick={() => onChangeView("list")}
            >
              <Icon name="list" />
            </button>
          </div>
        </div>
      }
      note="Нажмите на стол, чтобы увидеть историю посадки, обнаружение посуды и этапы обслуживания."
    >
      {isList ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Стол</th>
                <th>Состояние</th>
                <th>Гостей</th>
                <th>Посуда</th>
                <th>В этом состоянии</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length ? (
                filtered.map((t) => (
                  <tr
                    key={`${t.venue}-${t.id}`}
                    className="is-clickable"
                    onClick={() => onOpenTable(t)}
                  >
                    <td>
                      <strong>{t.code}</strong>
                    </td>
                    <td>
                      <TableStatusBadge state={t.state} />
                    </td>
                    <td>{t.guests ? `${t.guests} / ${t.capacity}` : "—"}</td>
                    <td>{t.dishesDetected ? "Обнаружена" : "Нет"}</td>
                    <td>{t.elapsedMinutes} мин</td>
                    <td>
                      <button
                        type="button"
                        className="text-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenTable(t);
                        }}
                      >
                        Открыть
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>Нет столов по выбранным условиям.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="floor-wrap">
          <div className="floor">
            <div className="floor-labels">
              <span>План расстановки</span>
              <span>Вход в зал</span>
            </div>
            <div className="floor-tables">
              {tables.map((t) => {
                const visible = !statusFilter || t.state === statusFilter;
                const needsAttention = t.state === "dirty" && t.elapsedMinutes > rules.clean;
                return (
                  <button
                    key={`${t.venue}-${t.id}`}
                    type="button"
                    className={[
                      "floor-table",
                      t.state,
                      visible ? "" : "filtered",
                      needsAttention ? "attention" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-label={`${t.code}, ${getTableStateLabel(t.state)}, ${t.elapsedMinutes} минут`}
                    onClick={() => onOpenTable(t)}
                  >
                    <strong>{t.code}</strong>
                    <small>
                      {t.state === "occupied"
                        ? `${t.guests} гост. · ${t.elapsedMinutes} мин`
                        : t.state === "dirty"
                          ? `Уборка · ${t.elapsedMinutes} мин`
                          : `Свободен · ${t.elapsedMinutes} мин`}
                    </small>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="floor-legend">
            <span>
              <i />
              Занят
            </span>
            <span>
              <i className="dirty" />
              Нужна уборка
            </span>
            <span>
              <i className="ready" />
              Готов к посадке
            </span>
          </div>
        </div>
      )}
    </Panel>
  );
}
