import type { ReactNode } from "react";
import { Icon } from "./Icon";

interface EmptyStateProps {
  title: string;
  description: string;
  iconName?: "check" | "file" | "chart";
  action?: ReactNode;
}

export function EmptyState({
  title,
  description,
  iconName = "check",
  action,
}: EmptyStateProps) {
  return (
    <div className="empty">
      <Icon name={iconName} />
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
