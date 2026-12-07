import type {
  EventReview,
  EventReviewStatus,
  ModuleId,
  OperationalEvent,
  VenueId,
} from "@/shared/api/contracts";
import type { BadgeColor } from "@/shared/ui/Badge";
import { getVenueName } from "@/shared/mocks/directory";

export const EVENT_STATUS_META: Record<EventReviewStatus, { label: string; color: BadgeColor }> = {
  new: { label: "Новое", color: "amber" },
  review: { label: "На проверке", color: "blue" },
  confirmed: { label: "Подтверждено", color: "red" },
  closed: { label: "Закрыто", color: "green" },
  false: { label: "Не подтвердилось", color: "" },
};

export function getEventReviewStatus(
  eventId: string,
  reviews: Record<string, EventReview>
): EventReviewStatus {
  return reviews[eventId]?.status ?? "new";
}

export interface EventFilterCriteria {
  module?: ModuleId;
  venue?: VenueId | null;
  camera?: string | null;
  eventStatus?: EventReviewStatus | "";
  eventModule?: ModuleId | "";
  type?: string;
  stage?: string;
  search?: string;
}

export function filterOperationalEvents(
  events: OperationalEvent[],
  reviews: Record<string, EventReview>,
  criteria: EventFilterCriteria
): OperationalEvent[] {
  let result = events;

  if (criteria.module) {
    result = result.filter((e) => e.module === criteria.module);
  }
  if (criteria.venue) {
    result = result.filter((e) => e.venue === criteria.venue);
  }
  if (criteria.camera) {
    result = result.filter((e) => e.camera === criteria.camera);
  }
  if (criteria.eventStatus) {
    result = result.filter((e) => getEventReviewStatus(e.id, reviews) === criteria.eventStatus);
  }
  if (criteria.eventModule) {
    result = result.filter((e) => e.module === criteria.eventModule);
  }
  if (criteria.type) {
    result = result.filter((e) => e.type === criteria.type);
  }
  if (criteria.stage) {
    result = result.filter((e) => e.key === criteria.stage);
  }
  if (criteria.search?.trim()) {
    const q = criteria.search.trim().toLowerCase();
    result = result.filter((e) =>
      `${e.title} ${e.subject} ${e.person} ${getVenueName(e.venue)}`.toLowerCase().includes(q)
    );
  }

  return result;
}
