import { useEffect, useState } from "react";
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
  onConfirmCleaning?: (
    table: TableEntity,
    videoPositionSeconds: number
  ) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export function TableDrawer({
  table,
  scenario,
  currentTime,
  rules,
  onTimeChange,
  onConfirmCleaning,
  onClose,
}: TableDrawerProps) {
  const [confirming, setConfirming] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [confirmedOk, setConfirmedOk] = useState(false);

  useEffect(() => {
    setConfirming(false);
    setDomainError(null);
    setConfirmedOk(false);
  }, [table?.venue, table?.code]);

  async function handleConfirmReady() {
    if (!table || !onConfirmCleaning) return;
    setConfirming(true);
    setDomainError(null);
    setConfirmedOk(false);
    try {
      const res = await onConfirmCleaning(table, currentTime);
      if (res.ok) {
        setConfirmedOk(true);
      } else {
        setDomainError(res.error ?? "Подтверждение отклонено доменной проверкой.");
      }
    } finally {
      setConfirming(false);
    }
  }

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
            <div className="row wrap" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <TableStatusBadge state={table.state} />
              {onConfirmCleaning ? (
                <button
                  type="button"
                  className="btn primary small-btn"
                  disabled={confirming}
                  onClick={() => void handleConfirmReady()}
                >
                  <Icon name="check" />
                  <span>{confirming ? "Проверка…" : "Подтвердить готовность"}</span>
                </button>
              ) : null}
            </div>

            {domainError ? (
              <div className="zone-error" role="alert" style={{ marginTop: 12 }}>
                <strong>Отклонено доменом:</strong> {domainError}
              </div>
            ) : null}

            {confirmedOk ? (
              <div className="recommendation" style={{ marginTop: 12 }}>
                <Icon name="check" />
                <span>Готовность стола {table.code} к посадке подтверждена.</span>
              </div>
            ) : null}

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
                <span>Оставленные вещи</span>
                <strong>{table.hasBelongings ? "Обнаружены" : "Нет"}</strong>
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
