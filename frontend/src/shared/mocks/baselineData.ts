import type { OperationalEvent, PeriodPreset, RulesConfig, VenueId, VenueScope } from "@/shared/api/contracts";
import { getScopeVenueIds, getVenueName } from "./directory";

export function getHourlyOccupancy(
  scope: VenueScope,
  period: PeriodPreset,
  seed = 0
): number[] {
  const base = [9, 14, 21, 32, 40, 36, 29, 26, 37, 49, 55, 42];
  const scopeMultiplier = scope === "all" ? 1.85 : scope === "pok" ? 0.8 : 1.0;
  const periodShift = period === "yesterday" ? -3 : 0;

  return base.map((val, index) =>
    Math.max(1, Math.round(val * scopeMultiplier + periodShift + (index > 4 ? seed : 0)))
  );
}

export function getBaselineOperationalEvents(
  scope: VenueScope,
  period: PeriodPreset,
  rules: RulesConfig
): OperationalEvent[] {
  const dateTag =
    period === "yesterday"
      ? "03"
      : period === "week"
        ? "week"
        : period === "custom"
          ? "custom"
          : "04";

  const dateLabel = period === "yesterday" ? "03.12.2026" : "04.12.2026";

  const perVenueEvents = (venue: VenueId, offsetIndex: number): OperationalEvent[] => [
    {
      id: `${venue}-${dateTag}-phone`,
      key: "phone",
      time: offsetIndex ? "15:05" : "15:08",
      date: dateLabel,
      venue,
      camera: "hall-01",
      module: "staff",
      title: "Использование телефона — 5 минут",
      subject: venue === "pat" ? "Дарья Волкова" : "Софья Лебедева",
      person: venue === "pat" ? "Дарья Волкова" : "Софья Лебедева",
      actual: 5,
      norm: rules.phone,
      unitLabel: "мин",
      type: "Телефон",
      icon: "phone",
      color: "amber",
      description:
        "В рабочей зоне зафиксировано использование телефона с 15:03 до 15:08. Управляющий проверяет, связано ли действие с рабочей задачей.",
    },
    {
      id: `${venue}-${dateTag}-break`,
      key: "break",
      time: "14:57",
      date: dateLabel,
      venue,
      camera: "hall-01",
      module: "staff",
      title: "Возвращение с перерыва: задержка 7 минут",
      subject: venue === "pat" ? "Михаил Орлов" : "Иван Белов",
      person: venue === "pat" ? "Михаил Орлов" : "Иван Белов",
      actual: 22,
      norm: rules.break,
      unitLabel: "мин",
      type: "Перерыв",
      icon: "cup",
      color: "red",
      description:
        "Перерыв начался в 14:35 и закончился в 14:57. Фактическая длительность — 22 минуты.",
    },
    {
      id: `${venue}-${dateTag}-load`,
      key: "load",
      time: "14:30",
      date: dateLabel,
      venue,
      camera: "hall-01",
      module: "occupancy",
      title: "Нагрузка на официанта выше норматива",
      subject: `Основной зал · ${getVenueName(venue)}`,
      person: venue === "pat" ? "Анна Соколова" : "Софья Лебедева",
      actual: 14,
      norm: rules.guests,
      unitLabel: "гостей",
      type: "Нагрузка",
      icon: "users",
      color: "blue",
      description: `За сменой в часы пиковой посадки закреплено 14 гостей одновременно при нормативе ${rules.guests} гостей.`,
    },
  ];

  return getScopeVenueIds(scope).flatMap((v, idx) => perVenueEvents(v, idx));
}
