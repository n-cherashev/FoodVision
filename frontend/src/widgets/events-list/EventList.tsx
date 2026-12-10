import type { OperationalEvent } from "@/shared/api/contracts";
import { getVenueName } from "@/shared/mocks/directory";
import { EmptyState } from "@/shared/ui/EmptyState";
import { Icon } from "@/shared/ui/Icon";

interface EventListProps {
  events: OperationalEvent[];
  onSelectEvent: (event: OperationalEvent) => void;
  onResetFilters?: () => void;
}

export function EventList({
  events,
  onSelectEvent,
  onResetFilters,
}: EventListProps) {
  if (!events.length) {
    return (
      <EmptyState
        title="Событий по этим условиям нет"
        description="Измените фильтры или перемотайте видеосценарий, чтобы увидеть новые события."
        action={
          onResetFilters ? (
            <button type="button" className="text-link" onClick={onResetFilters}>
              Сбросить фильтры
            </button>
          ) : null
        }
      />
    );
  }

  return (
    <div className="event-list">
      {events.map((ev) => (
        <button
          key={ev.id}
          type="button"
          className="event-card"
          onClick={() => onSelectEvent(ev)}
        >
          <span className="event-card-main">
            <time className="event-time">{ev.time}</time>
            <span className={`event-icon ${ev.color}`}>
              <Icon name={ev.icon} />
            </span>
            <span className="event-info">
              <span className="event-title">{ev.title}</span>
              <span className="event-meta">
                {getVenueName(ev.venue)} · {ev.subject}
              </span>
            </span>
          </span>
          <Icon name="chevron" className="event-chevron" />
        </button>
      ))}
    </div>
  );
}
