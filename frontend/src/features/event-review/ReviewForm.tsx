import { useState, type FormEvent } from "react";
import type { EventReview, EventReviewStatus } from "@/shared/api/contracts";
import { EVENT_STATUS_META } from "@/entities/event/model";

interface ReviewFormProps {
  initialReview?: EventReview;
  defaultOwner: string;
  onSave: (review: EventReview) => void;
}

export function ReviewForm({ initialReview, defaultOwner, onSave }: ReviewFormProps) {
  const [status, setStatus] = useState<EventReviewStatus>(initialReview?.status ?? "new");
  const [owner, setOwner] = useState(initialReview?.owner ?? defaultOwner);
  const [note, setNote] = useState(initialReview?.note ?? "");
  const [error, setError] = useState("");

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = note.trim();
    if ((status === "closed" || status === "false") && !trimmed) {
      setError("При закрытии или отклонении события укажите основание решения.");
      return;
    }
    setError("");
    onSave({
      status,
      owner,
      note: trimmed,
      updated: new Date().toLocaleString("ru-RU"),
    });
  }

  return (
    <form className="detail-actions" onSubmit={handleSubmit}>
      <label className="field">
        Результат проверки
        <select
          className="control"
          value={status}
          onChange={(e) => setStatus(e.target.value as EventReviewStatus)}
        >
          {(Object.entries(EVENT_STATUS_META) as [EventReviewStatus, { label: string }][]).map(
            ([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            )
          )}
        </select>
      </label>

      <label className="field">
        Ответственный
        <select className="control" value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="Екатерина Коваль">Екатерина Коваль</option>
          <option value="Артём Громов">Артём Громов</option>
          <option value="Менеджер смены">Менеджер смены</option>
        </select>
      </label>

      <label className="field">
        Комментарий
        <textarea
          className="control"
          maxLength={1000}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (error) setError("");
          }}
          placeholder="Что проверено и какое действие принято"
        />
      </label>

      {error ? <p className="form-error">{error}</p> : null}
      <p className="field-help small muted">
        При закрытии или отклонении события укажите основание решения.
      </p>
      <button className="btn primary" type="submit">
        Сохранить решение
      </button>
    </form>
  );
}
