import type {
  EventReview,
  OperationalEvent,
  RulesConfig,
  StaffMember,
  VideoScenario,
} from "@/shared/api/contracts";
import { getVenueName } from "@/shared/mocks/directory";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";
import { EventList } from "@/widgets/events-list/EventList";

interface PersonDrawerProps {
  person: StaffMember | null;
  scenario: VideoScenario | null;
  currentTime: number;
  rules: RulesConfig;
  events: OperationalEvent[];
  reviews: Record<string, EventReview>;
  onTimeChange: (seconds: number) => void;
  onSelectEvent: (event: OperationalEvent) => void;
  onClose: () => void;
}

export function PersonDrawer({
  person,
  scenario,
  currentTime,
  rules,
  events,
  reviews,
  onTimeChange,
  onSelectEvent,
  onClose,
}: PersonDrawerProps) {
  const relatedEvents = person
    ? events.filter((e) => e.person === person.name && e.module === "staff")
    : [];

  return (
    <ModalDialog
      open={Boolean(person && scenario)}
      onClose={onClose}
      className="drawer"
      labelledBy="detail-title"
    >
      {person && scenario ? (
        <>
          <div className="dialog-head">
            <div>
              <h2 id="detail-title">{person.name}</h2>
              <p>
                {person.role} · {getVenueName(person.venue)} · смена 12:00–20:00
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
            <div className="detail-facts">
              <div>
                <span>Рабочий пост</span>
                <strong>{person.post}</strong>
              </div>
              <div>
                <span>В рабочих зонах</span>
                <strong>{person.presencePercent}%</strong>
              </div>
              <div>
                <span>Перерыв</span>
                <strong>
                  {person.breakMinutes} мин / {rules.break} мин
                </strong>
              </div>
              <div>
                <span>Телефон</span>
                <strong>{person.phoneMinutes} мин</strong>
              </div>
            </div>

            <CameraVideoPanel
              scenario={scenario}
              currentTime={currentTime}
              onTimeChange={onTimeChange}
              compact
            />

            <div className="detail-section">
              <h3>Различимые рабочие действия</h3>
              <div className="detail-facts">
                <div>
                  <span>
                    {person.role === "Официант"
                      ? "Подходы к столам"
                      : "Действия на рабочем посту"}
                  </span>
                  <strong>{person.actionsCount}</strong>
                </div>
                <div>
                  <span>
                    {person.role === "Официант"
                      ? "Подача блюд"
                      : "Обслуженные рабочие циклы"}
                  </span>
                  <strong>{person.cyclesCount}</strong>
                </div>
              </div>
              <p className="small muted">
                Количество наблюдаемых действий за смену. Сравнивается с нагрузкой и
                обязанностями сотрудника.
              </p>
            </div>

            <div className="detail-section">
              <h3>Связанные эпизоды</h3>
              <EventList
                events={relatedEvents}
                reviews={reviews}
                onSelectEvent={onSelectEvent}
              />
            </div>

            <p className="detail-note">
              Доля времени рассчитана от периода, в котором сотрудник различим на камерах.
              Рабочие действия и разрешённые перерывы оцениваются по согласованным правилам
              должности.
            </p>
          </div>
        </>
      ) : null}
    </ModalDialog>
  );
}
