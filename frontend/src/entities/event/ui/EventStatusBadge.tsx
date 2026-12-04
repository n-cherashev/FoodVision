import type { EventReviewStatus } from "@/shared/api/contracts";
import { Badge } from "@/shared/ui/Badge";
import { EVENT_STATUS_META } from "@/entities/event/model";

interface EventStatusBadgeProps {
  status: EventReviewStatus;
}

export function EventStatusBadge({ status }: EventStatusBadgeProps) {
  const meta = EVENT_STATUS_META[status] ?? EVENT_STATUS_META.new;
  return <Badge color={meta.color}>{meta.label}</Badge>;
}
