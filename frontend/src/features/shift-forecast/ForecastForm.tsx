import { useState, type FormEvent } from "react";

interface ForecastFormProps {
  planDate: string;
  norm: number;
  min: number;
  onApply: (next: { planDate: string; norm: number; min: number }) => void;
}

export function ForecastForm({ planDate, norm, min, onApply }: ForecastFormProps) {
  const [dateVal, setDateVal] = useState(planDate);
  const [normVal, setNormVal] = useState(norm);
  const [minVal, setMinVal] = useState(min);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    onApply({
      planDate: dateVal,
      norm: Math.max(1, normVal),
      min: Math.max(1, minVal),
    });
  }

  return (
    <form className="filterbar forecast-form" onSubmit={handleSubmit}>
      <div className="filter-fields">
        <label className="field">
          Дата смены
          <input
            className="control"
            type="date"
            value={dateVal}
            min="2026-12-05"
            max="2027-03-04"
            required
            onChange={(e) => setDateVal(e.target.value)}
          />
        </label>
        <label className="field">
          Гостей на официанта
          <input
            className="control"
            type="number"
            min={1}
            max={40}
            required
            value={normVal}
            onChange={(e) => setNormVal(Number(e.target.value))}
          />
        </label>
        <label className="field">
          Минимум официантов
          <input
            className="control"
            type="number"
            min={1}
            max={30}
            required
            value={minVal}
            onChange={(e) => setMinVal(Number(e.target.value))}
          />
        </label>
      </div>
      <button className="btn primary" type="submit">
        Пересчитать
      </button>
    </form>
  );
}
