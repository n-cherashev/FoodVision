import type { PhysicalTableState, RulesConfig, TableEntity } from "@/shared/api/contracts";
import { formatVideoSeconds } from "@/shared/lib/format";
import { Icon } from "@/shared/ui/Icon";
import { Panel } from "@/shared/ui/Panel";
import { TableStatusBadge } from "@/entities/table/ui/TableStatusBadge";

export type FloorTableState = PhysicalTableState | "awaiting";

const STATE_LABEL: Record<FloorTableState, string> = {
  occupied: "Занят",
  awaiting: "Ожидает первого подхода",
  dirty: "Нужна уборка",
  ready: "Готов к посадке",
};

/** Occupied table whose first waiter contact has not been recorded yet. */
export function resolveFloorState(table: TableEntity): FloorTableState {
  if (table.state === "occupied" && table.firstContactSeconds === null) return "awaiting";
  return table.state;
}

interface FloorPlanPanelProps {
  tables: TableEntity[];
  statusFilter: FloorTableState | "";
  viewMode: "map" | "list";
  rules: RulesConfig;
  currentTime: number;
  onChangeStatus: (status: FloorTableState | "") => void;
  onChangeView: (view: "map" | "list") => void;
  onOpenTable: (table: TableEntity) => void;
}

export function FloorPlanPanel({
  tables,
  statusFilter,
  viewMode,
  rules,
  currentTime,
  onChangeStatus,
  onChangeView,
  onOpenTable,
}: FloorPlanPanelProps) {
  const filtered = tables.filter((t) => !statusFilter || resolveFloorState(t) === statusFilter);
  const isList = viewMode === "list";

  return (
    <Panel
      className="floor-panel"
      title="Схема зала"
      subtitle={`Состояние на ${formatVideoSeconds(currentTime)}`}
      right={
        <div className="panel-head-controls">
          <label className="select-control is-compact">
            <span className="sr-only">Состояние столов</span>
            <select
              value={statusFilter}
              onChange={(e) => onChangeStatus(e.target.value as FloorTableState | "")}
              aria-label="Состояние столов"
            >
              <option value="">Все состояния</option>
              <option value="occupied">Занят</option>
              <option value="awaiting">Ожидает первого подхода</option>
              <option value="dirty">Нужна уборка</option>
              <option value="ready">Готов к посадке</option>
            </select>
          </label>
          <div className="segmented icon-segmented" aria-label="Вид столов">
            <button
              type="button"
              aria-label="Схема"
              aria-pressed={!isList}
              onClick={() => onChangeView("map")}
            >
              <Icon name="grid" />
            </button>
            <button
              type="button"
              aria-label="Список"
              aria-pressed={isList}
              onClick={() => onChangeView("list")}
            >
              <Icon name="list" />
            </button>
          </div>
        </div>
      }
      note="Нажмите на стол, чтобы увидеть этапы посадки и время между ними."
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
        <>
          <div className="floor-board">
            <span className="floor-board-label">План расстановки</span>
            <div className="floor-tiles">
              {tables.map((t) => {
                const state = resolveFloorState(t);
                const visible = !statusFilter || state === statusFilter;
                const needsAttention = state === "dirty" && t.elapsedMinutes > rules.clean;
                const detail =
                  state === "dirty"
                    ? `Уборка · ${Math.round(t.elapsedMinutes)} мин`
                    : state === "ready"
                      ? `Свободен · ${Math.round(t.elapsedMinutes)} мин`
                      : `${t.guests} гостя · ${Math.round(t.elapsedMinutes)} мин`;
                return (
                  <button
                    key={`${t.venue}-${t.id}`}
                    type="button"
                    className={[
                      "status-tile",
                      state,
                      visible ? "" : "is-filtered",
                      needsAttention ? "is-attention" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-label={`${t.code}, ${STATE_LABEL[state]}, ${t.elapsedMinutes} минут`}
                    onClick={() => onOpenTable(t)}
                  >
                    <span className="status-tile-chair" aria-hidden="true" />
                    <span className="status-tile-body">
                      <strong>{t.code}</strong>
                      <small>{detail}</small>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="floor-legend">
              <span>
                <i className="occupied" />
                Занят
              </span>
              <span>
                <i className="awaiting" />
                Ожидает первого подхода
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
        </>
      )}
    </Panel>
  );
}
