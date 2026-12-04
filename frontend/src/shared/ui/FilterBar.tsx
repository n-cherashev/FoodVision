import type { ReactNode } from "react";

interface FilterBarProps {
  children: ReactNode;
  right?: ReactNode;
  onReset?: () => void;
}

export function FilterBar({ children, right, onReset }: FilterBarProps) {
  return (
    <div className="filterbar">
      <div className="filter-fields">{children}</div>
      <div className="row">
        {right}
        {onReset ? (
          <button type="button" className="btn ghost small-btn" onClick={onReset}>
            Сбросить
          </button>
        ) : null}
      </div>
    </div>
  );
}
