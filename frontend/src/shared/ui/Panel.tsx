import type { ReactNode } from "react";

interface PanelProps {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  note?: string;
  children: ReactNode;
  className?: string;
}

export function Panel({ title, subtitle, right, note, children, className = "" }: PanelProps) {
  return (
    <section className={`panel ${className}`.trim()}>
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {right}
      </div>
      {children}
      {note ? <div className="panel-note">{note}</div> : null}
    </section>
  );
}
