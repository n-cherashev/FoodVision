import type {
  EventReview,
  EventReviewStatus,
  ModuleId,
  OperationalEvent,
  PeriodPreset,
  RulesConfig,
  VenueId,
  VenueScope,
} from "@/shared/api/contracts";
import type { BadgeColor } from "@/shared/ui/Badge";
import { getBaselineOperationalEvents } from "@/shared/mocks/baselineData";
import { getScopeVenueIds, getVenueName } from "@/shared/mocks/directory";
import type { VideoScenario } from "@/shared/api/contracts";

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

export function collectOperationalEvents(params: {
  scope: VenueScope;
  period: PeriodPreset;
  rules: RulesConfig;
  scenariosByVenue: Record<VenueId, VideoScenario>;
  videoTimes: Record<VenueId, number>;
}): OperationalEvent[] {
  const { scope, period, rules, scenariosByVenue, videoTimes } = params;
  const dateLabel = period === "yesterday" ? "03.12.2026" : "04.12.2026";
  const dateTag =
    period === "yesterday"
      ? "03"
      : period === "week"
        ? "week"
        : period === "custom"
          ? "custom"
          : "04";

  const scenarioEvents: OperationalEvent[] = getScopeVenueIds(scope).flatMap((venueId) => {
    const scenario = scenariosByVenue[venueId];
    const evalResult = scenario.evaluateAt(videoTimes[venueId], rules);

    return evalResult.events.map((ev) => ({
      id: `${ev.id}-${dateTag}`,
      key: ev.normKey,
      time: ev.timeLabel,
      date: dateLabel,
      venue: venueId,
      camera: scenario.cameraId,
      module: ev.module,
      title: ev.title,
      subject: ev.subject,
      tableCode: ev.tableCode,
      person: ev.person,
      actual: ev.actual,
      norm: rules[ev.normKey],
      unitLabel: ev.unit,
      type: ev.type,
      icon: ev.icon,
      color: ev.color,
      description: ev.description,
      seekSeconds: ev.timeSeconds,
    }));
  });

  const baselineEvents = getBaselineOperationalEvents(scope, period, rules);

  return [...scenarioEvents, ...baselineEvents].sort((a, b) =>
    b.time.localeCompare(a.time)
  );
}

export interface EventFilterCriteria {
  module?: ModuleId;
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
