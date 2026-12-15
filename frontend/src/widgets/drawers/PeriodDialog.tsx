import { useEffect, useState, type FormEvent } from "react";
import type { PeriodPreset } from "@/shared/api/contracts";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";

interface PeriodDialogProps {
  open: boolean;
  period: PeriodPreset;
  from: string;
  to: string;
  onApplyPreset: (preset: PeriodPreset) => void;
  onApplyCustom: (from: string, to: string) => void;
  onError: (msg: string) => void;
  onClose: () => void;
}

function isoDateOffset(baseIso: string, deltaDays: number): string {
  const d = new Date(`${baseIso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setDate(d.getDate() + deltaDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function PeriodDialog({
  open,
  period,
  from,
  to,
  onApplyPreset,
  onApplyCustom,
  onError,
  onClose,
}: PeriodDialogProps) {
  const defaultTo = to || todayIso();
  const defaultFrom = from || defaultTo;

  const [fromVal, setFromVal] = useState(defaultFrom);
  const [toVal, setToVal] = useState(defaultTo);

  useEffect(() => {
    if (open) {
      const nextTo = to || todayIso();
      const nextFrom = from || nextTo;
      setFromVal(nextFrom);
      setToVal(nextTo);
    }
  }, [open, from, to]);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (fromVal > toVal) {
      onError("Дата начала должна быть не позже даты окончания");
      return;
    }
    onApplyCustom(fromVal, toVal);
    onClose();
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      className="period-dialog"
      labelledBy="period-title"
    >
      <div className="dialog-head">
        <h2 id="period-title">Период аналитики</h2>
        <button
          type="button"
          className="btn ghost icon-only"
          aria-label="Закрыть"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>

      <form className="period-body" onSubmit={handleSubmit}>
        <div className="period-picker-grid">
          <section className="period-presets" aria-label="Быстрый выбор периода">
            {[
              ["today", "Сегодня"],
              ["yesterday", "Вчера"],
              ["week", "Текущая неделя"],
              ["week", "Предыдущая неделя"],
              ["custom", "Текущий месяц"],
              ["custom", "Предыдущий месяц"],
              ["custom", "Свои значения"],
            ].map(([key, label], index) => (
              <button
                key={`${key}-${index}`}
                type="button"
                className={`period-preset ${period === key && index < 3 ? "is-active" : ""}`}
                onClick={() => {
                  if (index < 3) {
                    onApplyPreset(key as PeriodPreset);
                    onClose();
                  } else if (index === 3) {
                    const end = isoDateOffset(todayIso(), -7);
                    setToVal(end);
                    setFromVal(isoDateOffset(end, -6));
                  } else if (index === 4 || index === 5) {
                    const date = new Date(`${todayIso()}T12:00:00`);
                    date.setDate(1);
                    if (index === 5) date.setMonth(date.getMonth() - 1);
                    const y = date.getFullYear();
                    const m = String(date.getMonth() + 1).padStart(2, "0");
                    const last = new Date(y, date.getMonth() + 1, 0).getDate();
                    setFromVal(`${y}-${m}-01`);
                    setToVal(`${y}-${m}-${String(last).padStart(2, "0")}`);
                  }
                }}
              >
                {label}
              </button>
            ))}
            <button type="button" className="text-link period-reset" onClick={() => {
              setFromVal(todayIso());
              setToVal(todayIso());
            }}>Сбросить</button>
          </section>
          <section className="period-calendar" aria-label="Диапазон дат">
            <h3>Диапазон дат</h3>
            <div className="period-inputs">
              <label className="field">С<input className="control" type="date" value={fromVal} required onChange={(e) => setFromVal(e.target.value)} /></label>
              <label className="field">По<input className="control" type="date" value={toVal} required onChange={(e) => setToVal(e.target.value)} /></label>
            </div>
            <p className="small muted">Выбранный период: {fromVal.split("-").reverse().join(".")} — {toVal.split("-").reverse().join(".")}</p>
          </section>
          <section className="period-time" aria-label="Временной период">
            <h3>Временной период</h3>
            <div className="period-time-slots">
              {Array.from({ length: 15 }, (_, index) => index + 8).map((hour) => (
                <span key={hour} className="period-time-slot">{String(hour).padStart(2, "0")}:00–{String(hour + 1).padStart(2, "0")}:00</span>
              ))}
            </div>
            <p className="small muted">Интервалы показаны для навигации по почасовой аналитике.</p>
          </section>
        </div>
        <button className="btn primary period-apply" type="submit">Применить</button>
      </form>
    </ModalDialog>
  );
}
