import type { RulesConfig, TableEntity, VideoScenario } from "@/shared/api/contracts";
import { getVenueName } from "@/shared/mocks/directory";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";
import { TableStatusBadge } from "@/entities/table/ui/TableStatusBadge";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";

interface TableDrawerProps {
  table: TableEntity | null;
  scenario: VideoScenario | null;
  currentTime: number;
  rules: RulesConfig;
  onTimeChange: (seconds: number) => void;
  onClose: () => void;
}

export function TableDrawer({
  table,
  scenario,
  currentTime,
  rules,
  onTimeChange,
  onClose,
}: TableDrawerProps) {
  return (
    <ModalDialog
      open={Boolean(table && scenario)}
      onClose={onClose}
      className="drawer"
      labelledBy="detail-title"
    >
      {table && scenario ? (
        <>
          <div className="dialog-head">
            <div>
              <h2 id="detail-title">Стол {table.code}</h2>
              <p>История посадки · {getVenueName(table.venue)}</p>
            </div>
            <button
              type="button"
              className="btn ghost icon-only"
              aria-label="Закрыть"
              onClick={onClose}
            >
              <Icon name="close" />
            </button>
          </div>

          <div className="dialog-body">
            <TableStatusBadge state={table.state} />

            <div className="detail-facts">
              <div>
                <span>Гостей</span>
                <strong>{table.guests || "—"}</strong>
              </div>
              <div>
                <span>Вместимость</span>
                <strong>{table.capacity} мест</strong>
              </div>
              <div>
                <span>Посуда на столе</span>
                <strong>{table.dishesDetected ? "Обнаружена" : "Нет"}</strong>
              </div>
              <div>
                <span>Персонал у стола</span>
                <strong>
                  {table.staffAtTable
                    ? "Да"
                    : table.staffVisitsCount > 0
                      ? `Подходов: ${table.staffVisitsCount}`
                      : "Нет"}
                </strong>
              </div>
            </div>

            <CameraVideoPanel
              scenario={scenario}
              currentTime={currentTime}
              onTimeChange={onTimeChange}
              compact
            />

            <div className="detail-section">
              <h3>Этапы обслуживания</h3>
              <ol className="visit-timeline">
                {table.timeline.map((step, idx) => (
                  <li key={`${step.title}-${idx}`}>
                    <time>{step.timeLabel}</time>
                    <span>
                      {step.seekSeconds !== undefined ? (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => onTimeChange(step.seekSeconds ?? 0)}
                        >
                          {step.title}
                        </button>
                      ) : (
                        step.title
                      )}
                      <small>{step.detail}</small>
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            {table.state === "dirty" ? (
              <div className="recommendation">
                <Icon name="alert" />
                <span>
                  Стол ожидает уборки. Норматив начала уборки — {rules.clean} минут после ухода
                  гостей.
                </span>
              </div>
            ) : null}

            <p className="detail-note">
              Отображаются данные компьютерного зрения по выбранному столу, синхронизированные с
              текущей секундой видеоролика.
            </p>
          </div>
        </>
      ) : null}
    </ModalDialog>
  );
}
