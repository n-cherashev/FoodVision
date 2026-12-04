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
  const [fromVal, setFromVal] = useState(from || "2026-11-28");
  const [toVal, setToVal] = useState(to || "2026-12-04");

  useEffect(() => {
    if (open) {
      setFromVal(from || "2026-11-28");
      setToVal(to || "2026-12-04");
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
        <div className="period-presets">
          {[
            ["today", "Сегодня"],
            ["yesterday", "Вчера"],
            ["week", "Последние 7 дней"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`btn ${period === key ? "primary" : ""}`}
              onClick={() => {
                onApplyPreset(key as PeriodPreset);
                onClose();
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="period-inputs">
          <label className="field">
            С
            <input
              className="control"
              type="date"
              value={fromVal}
              min="2026-11-01"
              max="2026-12-04"
              required
              onChange={(e) => setFromVal(e.target.value)}
            />
          </label>
          <label className="field">
            По
            <input
              className="control"
              type="date"
              value={toVal}
              min="2026-11-01"
              max="2026-12-04"
              required
              onChange={(e) => setToVal(e.target.value)}
            />
          </label>
        </div>

        <p className="small muted">
          Доступны демонстрационные данные за ноябрь и декабрь 2026 года.
        </p>

        <button className="btn primary" type="submit">
          Применить период
        </button>
      </form>
    </ModalDialog>
  );
}
