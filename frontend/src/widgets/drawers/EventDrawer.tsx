import type {
  ModuleId,
  ModuleMeta,
  OccupancySessionItem,
  OperationalEvent,
  VideoScenario,
} from "@/shared/api/contracts";
import { apiUrl } from "@/shared/api/backendClient";
import { formatDurationRu, formatVideoSeconds } from "@/shared/lib/format";
import { getVenueName } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";

interface EventDrawerProps {
  event: OperationalEvent | null;
  scenario: VideoScenario | null;
  sessions?: OccupancySessionItem[];
  currentTime: number;
  modules: Record<ModuleId, ModuleMeta>;
  onTimeChange: (seconds: number) => void;
  onClose: () => void;
}

function findMatchingSession(
  event: OperationalEvent | null,
  sessions: OccupancySessionItem[]
): OccupancySessionItem | null {
  if (!event?.tableCode || sessions.length === 0) return null;
  const tableSessions = sessions.filter((s) => s.tableId === event.tableCode);
  if (tableSessions.length === 0) return null;

  const seek = event.seekSeconds;
  if (seek === undefined || !Number.isFinite(seek)) {
    return tableSessions[0];
  }

  const exact = tableSessions.find(
    (s) => seek >= s.startedAt - 2 && seek <= (s.endedAt ?? Number.POSITIVE_INFINITY) + 15
  );
  if (exact) return exact;

  return tableSessions.reduce((best, cur) => {
    const bestDist = Math.min(
      Math.abs(seek - best.startedAt),
      best.endedAt !== null ? Math.abs(seek - best.endedAt) : Number.POSITIVE_INFINITY
    );
    const curDist = Math.min(
      Math.abs(seek - cur.startedAt),
      cur.endedAt !== null ? Math.abs(seek - cur.endedAt) : Number.POSITIVE_INFINITY
    );
    return curDist < bestDist ? cur : best;
  });
}

export function EventDrawer({
  event,
  scenario,
  sessions = [],
  currentTime,
  modules,
  onTimeChange,
  onClose,
}: EventDrawerProps) {
  const matchedSession = findMatchingSession(event, sessions);

  return (
    <ModalDialog
      open={Boolean(event && scenario)}
      onClose={onClose}
      className="drawer"
      labelledBy="detail-title"
    >
      {event && scenario ? (
        <>
          <div className="dialog-head">
            <div>
              <h2 id="detail-title">{event.title}</h2>
              <p>
                {event.date} · {event.time} · {getVenueName(event.venue)}
              </p>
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
            <p className="small" style={{ lineHeight: 1.7 }}>
              {event.description}
            </p>

            <div className="detail-facts">
              <div>
                <span>Фактическое значение</span>
                <strong>
                  {event.actual} {event.unitLabel}
                </strong>
              </div>
              <div>
                <span>Норматив</span>
                <strong>
                  {event.norm} {event.unitLabel}
                </strong>
              </div>
              <div>
                <span>Объект</span>
                <strong>{event.subject}</strong>
              </div>
              <div>
                <span>Направление</span>
                <strong>{modules[event.module].name}</strong>
              </div>
            </div>

            {matchedSession ? (
              <div className="detail-section" style={{ marginTop: 0, marginBottom: 18 }}>
                <h3>Данные визита (сессия)</h3>
                <div className="detail-facts" style={{ margin: "10px 0 0" }}>
                  <div>
                    <span>Стол</span>
                    <strong>{matchedSession.tableId}</strong>
                  </div>
                  <div>
                    <span>Макс. гостей</span>
                    <strong>{matchedSession.maxPeople}</strong>
                  </div>
                  <div>
                    <span>Интервал ролика</span>
                    <strong>
                      {formatVideoSeconds(matchedSession.startedAt)} –{" "}
                      {matchedSession.endedAt !== null
                        ? formatVideoSeconds(matchedSession.endedAt)
                        : "активно"}
                    </strong>
                  </div>
                  <div>
                    <span>1-й подход</span>
                    <strong>
                      {matchedSession.firstContactAt !== null ? (
                        <Badge color={matchedSession.slaViolated ? "red" : "green"}>
                          {formatDurationRu(matchedSession.firstContactAt)}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </strong>
                  </div>
                  <div>
                    <span>Подходов персонала</span>
                    <strong>{matchedSession.staffVisitsCount}</strong>
                  </div>
                  <div>
                    <span>Уборка</span>
                    <strong>{formatDurationRu(matchedSession.cleaningDurationSeconds)}</strong>
                  </div>
                </div>
              </div>
            ) : null}

            {event.clipUrl ? (
              <div className="detail-section" style={{ marginBottom: 16 }}>
                <h3>Сохранённый видеоэпизод события</h3>
                <video
                  key={event.clipUrl}
                  src={apiUrl(event.clipUrl)}
                  controls
                  playsInline
                  preload="metadata"
                  style={{ width: "100%", borderRadius: 10, background: "#111" }}
                />
                <p className="small muted" style={{ marginTop: 6 }}>
                  Фрагмент (до и после момента события), сохранённый кольцевым буфером аналитики.
                </p>
              </div>
            ) : null}

            <CameraVideoPanel
              key={event.id}
              scenario={scenario}
              currentTime={currentTime}
              onTimeChange={onTimeChange}
              focusSeconds={event.seekSeconds}
              compact
            />
          </div>
        </>
      ) : null}
    </ModalDialog>
  );
}
