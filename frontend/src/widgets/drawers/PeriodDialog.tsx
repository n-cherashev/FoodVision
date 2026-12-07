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
  const defaultFrom = from || isoDateOffset(defaultTo, -6);

  const [fromVal, setFromVal] = useState(defaultFrom);
  const [toVal, setToVal] = useState(defaultTo);

  useEffect(() => {
    if (open) {
      const nextTo = to || todayIso();
      const nextFrom = from || isoDateOffset(nextTo, -6);
      setFromVal(nextFrom);
      setToVal(nextTo);
    }
  }, [open, from, to]);

  function handleAnchorChange(anchorIso: string) {
    setToVal(anchorIso);
    setFromVal(isoDateOffset(anchorIso, -6));
  }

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
        <h2 id="period-title">Неделя аналитики</h2>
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
            ["today", "Сегодня (неделя)"],
            ["tomorrow", "Завтра (неделя)"],
            ["yesterday", "Вчера (неделя)"],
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

        <label className="field">
          Опорный день (выводится выбранный день и 6 дней до него)
          <input
            className="control"
            type="date"
            value={toVal}
            required
            onChange={(e) => handleAnchorChange(e.target.value)}
          />
        </label>

        <div className="period-inputs">
          <label className="field">
            С
            <input
              className="control"
              type="date"
              value={fromVal}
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
              required
              onChange={(e) => setToVal(e.target.value)}
            />
          </label>
        </div>

        <p className="small muted">
          Ролики зациклены по расписанию на 7 дней: окно {fromVal.split("-").reverse().join(".")} — {toVal.split("-").reverse().join(".")}.
        </p>

        <button className="btn primary" type="submit">
          Применить период
        </button>
      </form>
    </ModalDialog>
  );
}
