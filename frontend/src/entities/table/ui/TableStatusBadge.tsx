import type { PhysicalTableState } from "@/shared/api/contracts";
import { Badge } from "@/shared/ui/Badge";
import { getTableStateColor, getTableStateLabel } from "@/entities/table/model";

interface TableStatusBadgeProps {
  state: PhysicalTableState;
}

export function TableStatusBadge({ state }: TableStatusBadgeProps) {
  return <Badge color={getTableStateColor(state)}>{getTableStateLabel(state)}</Badge>;
}
