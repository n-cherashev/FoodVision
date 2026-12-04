import type { EventReview, OperationalEvent } from "@/shared/api/contracts";
import { getVenueName } from "@/shared/mocks/directory";
import { EmptyState } from "@/shared/ui/EmptyState";
import { Icon } from "@/shared/ui/Icon";
import { getEventReviewStatus } from "@/entities/event/model";
import { EventStatusBadge } from "@/entities/event/ui/EventStatusBadge";

interface EventListProps {
  events: OperationalEvent[];
  reviews: Record<string, EventReview>;
  onSelectEvent: (event: OperationalEvent) => void;
  onResetFilters?: () => void;
}

export function EventList({
  events,
  reviews,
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
          className="event-row"
          onClick={() => onSelectEvent(ev)}
        >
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
          <EventStatusBadge status={getEventReviewStatus(ev.id, reviews)} />
          <Icon name="chevron" />
        </button>
      ))}
    </div>
  );
}
