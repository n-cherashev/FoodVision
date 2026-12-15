import { getPeriodDateRange } from "@/app/router/routes";
import { useRouter } from "@/app/router/RouterContext";
import { useAppData } from "@/app/providers/DataProvider";
import { Icon } from "@/shared/ui/Icon";

function displayDate(value: string): string {
  return new Date(`${value}T12:00:00`).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function PagePeriodButton({ className = "" }: { className?: string }) {
  const { params } = useRouter();
  const { openPeriodModal } = useAppData();
  const { from, to } = getPeriodDateRange(params);

  return (
    <button
      type="button"
      className={`btn page-period-trigger ${className}`.trim()}
      aria-label={`Выбрать период: ${displayDate(from)} — ${displayDate(to)}, весь день`}
      onClick={openPeriodModal}
    >
      <Icon name="calendar" />
      <span>{displayDate(from)} — {displayDate(to)} | Весь день</span>
    </button>
  );
}
