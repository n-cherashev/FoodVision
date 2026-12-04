import { useState, type FormEvent } from "react";
import type { RulesConfig } from "@/shared/api/contracts";
import { Badge } from "@/shared/ui/Badge";
import { Panel } from "@/shared/ui/Panel";

interface RulesFormProps {
  rules: RulesConfig;
  onSave: (next: RulesConfig) => void;
  onRestore: () => void;
}

export function RulesForm({ rules, onSave, onRestore }: RulesFormProps) {
  const [draft, setDraft] = useState<RulesConfig>(rules);

  function updateField(key: keyof RulesConfig, rawValue: string) {
    setDraft((prev) => ({ ...prev, [key]: Number(rawValue) || 1 }));
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    onSave(draft);
  }

  return (
    <form className="stack" onSubmit={handleSubmit}>
      <div className="settings-grid">
        <Panel
          title="Столы и обслуживание"
          subtitle="Событие создаётся при превышении согласованного времени"
        >
          <div className="settings-form">
            {[
              ["clean", "Начало уборки после ухода гостей", "мин"],
              ["approach", "Первый подход после посадки", "мин"],
              ["food", "Первое блюдо после заказа", "мин"],
              ["bill", "Расчёт после запроса счёта", "мин"],
            ].map(([key, label, unit]) => {
              const fieldKey = key as keyof RulesConfig;
              return (
                <label className="field" key={key}>
                  {label}
                  <div className="row">
                    <input
                      className="control"
                      type="number"
                      min={1}
                      max={180}
                      required
                      value={draft[fieldKey]}
                      onChange={(e) => updateField(fieldKey, e.target.value)}
                    />
                    <span className="muted small">{unit}</span>
                  </div>
                </label>
              );
            })}
          </div>
        </Panel>

        <Panel
          title="Работа персонала"
          subtitle="Управляющий проверяет контекст каждого эпизода"
        >
          <div className="settings-form">
            {[
              ["phone", "Телефон: длительность эпизода для проверки"],
              ["break", "Разрешённый перерыв"],
              ["off", "Отсутствие на закреплённом посту"],
            ].map(([key, label]) => {
              const fieldKey = key as keyof RulesConfig;
              return (
                <label className="field" key={key}>
                  {label}
                  <div className="row">
                    <input
                      className="control"
                      type="number"
                      min={1}
                      max={120}
                      required
                      value={draft[fieldKey]}
                      onChange={(e) => updateField(fieldKey, e.target.value)}
                    />
                    <span className="muted small">мин</span>
                  </div>
                </label>
              );
            })}
            <p className="field-help">
              Для демонстрации применяются общие правила. В рабочей системе нормативы задаются по
              должностям и зонам.
            </p>
          </div>
        </Panel>

        <Panel
          title="Нагрузка и планирование"
          subtitle="Основа рекомендации по составу смены"
        >
          <div className="settings-form">
            <label className="field">
              Гостей одновременно на официанта
              <input
                className="control"
                type="number"
                min={1}
                max={40}
                required
                value={draft.guests}
                onChange={(e) => updateField("guests", e.target.value)}
              />
            </label>
            <label className="field">
              Минимум официантов на смене
              <input
                className="control"
                type="number"
                min={1}
                max={30}
                required
                value={draft.min}
                onChange={(e) => updateField("min", e.target.value)}
              />
            </label>
            <p className="field-help">
              Расчёт: пиковое число гостей / норматив, с округлением вверх. Минимальный состав
              соблюдается всегда.
            </p>
          </div>
        </Panel>

        <Panel
          title="Источники данных"
          subtitle="Конфигурация демонстрационной среды"
          note="Видеопотоки обработаны моделью аналитики и синхронизированы с таймлайном. Учёт заказов требует интеграции с POS."
        >
          <div className="table-wrap">
            <table className="data-table compact-table">
              <tbody>
                <tr>
                  <td>Камеры</td>
                  <td>
                    <Badge color="green">2 видеосценария активны</Badge>
                  </td>
                </tr>
                <tr>
                  <td>План зала и зоны столов</td>
                  <td>
                    <Badge color="green">Настроены</Badge>
                  </td>
                </tr>
                <tr>
                  <td>POS: заказы и расчёты</td>
                  <td>
                    <Badge>Демонстрационный источник</Badge>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      <div className="row wrap">
        <button className="btn primary" type="submit">
          Сохранить нормативы
        </button>
        <button
          className="btn"
          type="button"
          onClick={() => {
            onRestore();
          }}
        >
          Вернуть исходные значения
        </button>
        <span className="small muted">Изменения сохраняются в этом браузере</span>
      </div>
    </form>
  );
}
