import type { PhysicalTableState } from "@/shared/api/contracts";
import type { BadgeColor } from "@/shared/ui/Badge";

export const TABLE_STATE_LABEL: Record<PhysicalTableState, string> = {
  occupied: "Занят",
  dirty: "Нужна уборка",
  ready: "Готов к посадке",
};

export const TABLE_STATE_COLOR: Record<PhysicalTableState, BadgeColor> = {
  occupied: "blue",
  dirty: "amber",
  ready: "green",
};

export function getTableStateLabel(state: PhysicalTableState): string {
  return TABLE_STATE_LABEL[state];
}

export function getTableStateColor(state: PhysicalTableState): BadgeColor {
  return TABLE_STATE_COLOR[state];
}
