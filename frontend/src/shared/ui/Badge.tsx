import type { ReactNode } from "react";

export type BadgeColor = "" | "green" | "red" | "amber" | "blue" | "yellow";

interface BadgeProps {
  children: ReactNode;
  color?: BadgeColor;
  className?: string;
}

export function Badge({ children, color = "", className = "" }: BadgeProps) {
  const cls = ["badge", color, className].filter(Boolean).join(" ");
  return <span className={cls}>{children}</span>;
}
