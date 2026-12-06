import type {
  OperationalEvent,
  RulesConfig,
  StaffPostSummary,
  VideoScenario,
} from "@/shared/api/contracts";
import { formatDurationRu } from "@/shared/lib/format";
import { getVenueName } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { EventList } from "@/widgets/events-list/EventList";

interface StaffPostDrawerProps {
  post: StaffPostSummary | null;
  scenario: VideoScenario | null;
  currentTime: number;
  rules: RulesConfig;
  relatedEvents: OperationalEvent[];
  onTimeChange: (seconds: number) => void;
  onSelectEvent: (eventId: string) => void;
  onClose: () => void;
}

export function StaffPostDrawer({
  post,
  scenario,
  currentTime,
  rules,
  relatedEvents,
  onTimeChange,
  onSelectEvent,
  onClose,
}: StaffPostDrawerProps) {
  return (
    <ModalDialog
      open={Boolean(post && scenario)}
      onClose={onClose}
      className="drawer"
      labelledBy="staff-post-title"
    >
      {post && scenario ? (
        <>
          <div className="dialog-head">
            <div>
              <h2 id="staff-post-title">{post.zoneName}</h2>
              <p>
                {post.role} · {getVenueName(post.venue)} · Обезличенный контроль поста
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
            <div className="row wrap" style={{ justifyContent: "space-between", alignItems: "center" }}>
              {post.zoneType === "rest_zone" ? (
                <Badge color={post.presentNow ? "amber" : "green"}>
                  {post.presentNow ? "Перерыв" : "Зона отдыха свободна"}
                </Badge>
              ) : (
                <Badge color={post.presentNow ? "green" : "red"}>
                  {post.presentNow ? "Сотрудник на посту" : "Пост пустует"}
                </Badge>
              )}
              <span className="small muted">Без биометрии · 152-ФЗ / 572-ФЗ</span>
            </div>

            <div className="detail-facts">
              <div>
                <span>Рабочий пост</span>
                <strong>
                  {post.zoneName} ({post.zoneType === "rest_zone" ? "Зона отдыха" : "Пост"})
                </strong>
              </div>
              <div>
                <span>В рабочих зонах %</span>
                <strong>
                  {post.zoneType === "staff_post"
                    ? `${post.presencePct}% (${formatDurationRu(post.presentSeconds)})`
                    : "—"}
                </strong>
              </div>
              <div>
                <span>Перерыв / Отсутствие</span>
                <strong>
                  {post.zoneType === "staff_post"
                    ? `${formatDurationRu(post.absentSeconds)} (лимит ${rules.off} мин)`
                    : `${formatDurationRu(post.presentSeconds)} (норма ${rules.break} мин)`}
                </strong>
              </div>
              <div>
                <span>Телефон</span>
                <strong>
                  {post.zoneType === "staff_post"
                    ? post.phoneIncidents > 0
                      ? `${post.phoneIncidents} эп. (${formatDurationRu(post.phoneSeconds)})`
                      : formatDurationRu(post.phoneSeconds)
                    : "—"}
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
              <h3>Эпизоды по посту и зоне</h3>
              {relatedEvents.length > 0 ? (
                <EventList
                  events={relatedEvents}
                  onSelectEvent={(ev) => {
                    onClose();
                    onSelectEvent(ev.id);
                  }}
                />
              ) : (
                <p className="small muted">
                  Отклонений по выбранному посту за период не зафиксировано.
                </p>
              )}
            </div>

            <p className="detail-note">
              Система оценивает только факт присутствия в размеченной зоне поста, перерывы и
              использование телефона. Автоматическая фиксация не является кадровым решением.
            </p>
          </div>
        </>
      ) : null}
    </ModalDialog>
  );
}
