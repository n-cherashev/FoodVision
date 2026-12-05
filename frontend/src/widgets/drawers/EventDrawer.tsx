import type {
  EventReview,
  ModuleId,
  ModuleMeta,
  OperationalEvent,
  VideoScenario,
} from "@/shared/api/contracts";
import { apiUrl } from "@/shared/api/backendClient";
import { getVenueName } from "@/shared/mocks/directory";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";
import { EVENT_STATUS_META, getEventReviewStatus } from "@/entities/event/model";
import { EventStatusBadge } from "@/entities/event/ui/EventStatusBadge";
import { ReviewForm } from "@/features/event-review/ReviewForm";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";

interface EventDrawerProps {
  event: OperationalEvent | null;
  scenario: VideoScenario | null;
  currentTime: number;
  review?: EventReview;
  defaultOwner: string;
  modules: Record<ModuleId, ModuleMeta>;
  onTimeChange: (seconds: number) => void;
  onSaveReview: (eventId: string, review: EventReview) => void;
  onClose: () => void;
}

export function EventDrawer({
  event,
  scenario,
  currentTime,
  review,
  defaultOwner,
  modules,
  onTimeChange,
  onSaveReview,
  onClose,
}: EventDrawerProps) {
  const currentStatus = event ? getEventReviewStatus(event.id, review ? { [event.id]: review } : {}) : "new";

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
            <EventStatusBadge status={currentStatus} />
            <p className="small" style={{ lineHeight: 1.7, marginTop: 16 }}>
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

            <ReviewForm
              key={event.id}
              initialReview={review}
              defaultOwner={defaultOwner}
              onSave={(next) => onSaveReview(event.id, next)}
            />

            {review?.updated ? (
              <div className="audit-log">
                {review.updated} · {review.owner}
                <br />
                {EVENT_STATUS_META[review.status].label}
                {review.note ? (
                  <>
                    <br />
                    {review.note}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </ModalDialog>
  );
}
