import type { ModuleId, PeriodPreset, VenueScope } from "@/shared/api/contracts";
import { formatShortDate } from "@/shared/lib/format";

export type AppRoutePage =
  | "home"
  | ModuleId
  | "staff"
  | "events"
  | "reports"
  | "forecast"
  | "settings";

export const ROUTE_PATHS: Record<AppRoutePage, string> = {
  home: "/home",
  tables: "/tables",
  service: "/service",
  occupancy: "/occupancy",
  staff: "/staff",
  events: "/events",
  reports: "/reports",
  forecast: "/forecast",
  settings: "/settings",
};

export const PAGE_TITLES: Record<AppRoutePage, string> = {
  home: "Мониторинг",
  tables: "Статус столов",
  service: "Обслуживание гостей",
  occupancy: "Загрузка зала",
  staff: "Работа персонала",
  events: "События",
  reports: "Отчёты",
  forecast: "Планирование смен",
  settings: "Настройки",
};

export function resolvePageFromPathname(pathname: string): AppRoutePage {
  const clean = pathname.replace(/^\//, "");
  if (clean in ROUTE_PATHS) return clean as AppRoutePage;
  return "home";
}

export function buildRouteTarget(
  currentParams: URLSearchParams,
  page: AppRoutePage,
  patch: Record<string, string | null | undefined> = {},
  keep = false
): string {
  const next = new URLSearchParams();
  for (const globalKey of ["restaurant", "period", "from", "to"]) {
    const val = currentParams.get(globalKey);
    if (val) next.set(globalKey, val);
  }
  if (keep) {
    for (const [k, v] of currentParams.entries()) {
      next.set(k, v);
    }
  }
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || v === "") next.delete(k);
    else next.set(k, v);
  }
  const qs = next.toString();
  return `${ROUTE_PATHS[page]}${qs ? `?${qs}` : ""}`;
}

export function resolveVenueScope(params: URLSearchParams): VenueScope {
  const raw = params.get("restaurant");
  if (raw === "all" || raw === "pat" || raw === "pok") return raw;
  return "pat";
}

export function resolvePeriod(params: URLSearchParams): PeriodPreset {
  const raw = params.get("period");
  if (raw === "today" || raw === "tomorrow" || raw === "yesterday" || raw === "week" || raw === "custom") {
    return raw;
  }
  return "today";
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getPeriodDateRange(params: URLSearchParams): { from: string; to: string } {
  const period = resolvePeriod(params);
  const now = new Date();
  const shiftDays = (base: Date, days: number) => {
    const d = new Date(base);
    d.setDate(d.getDate() + days);
    return d;
  };
  if (period === "tomorrow") {
    const end = shiftDays(now, 1);
    const start = shiftDays(end, -6);
    return { from: toIsoDate(start), to: toIsoDate(end) };
  }
  if (period === "yesterday") {
    const end = shiftDays(now, -1);
    const start = shiftDays(end, -6);
    return { from: toIsoDate(start), to: toIsoDate(end) };
  }
  if (period === "custom") {
    const toRaw = params.get("to") || toIsoDate(now);
    const fromRaw = params.get("from");
    if (fromRaw) {
      return fromRaw <= toRaw ? { from: fromRaw, to: toRaw } : { from: toRaw, to: fromRaw };
    }
    const end = new Date(`${toRaw}T12:00:00`);
    const start = shiftDays(end, -6);
    return { from: toIsoDate(start), to: toIsoDate(end) };
  }
  const start = shiftDays(now, -6);
  return { from: toIsoDate(start), to: toIsoDate(now) };
}

export function getPeriodLabel(params: URLSearchParams): string {
  const period = resolvePeriod(params);
  const { from, to } = getPeriodDateRange(params);
  const span = `${formatShortDate(from)} — ${formatShortDate(to)}`;
  if (period === "today") return `Неделя по сегодня · ${span}`;
  if (period === "tomorrow") return `Неделя по завтра · ${span}`;
  if (period === "yesterday") return `Неделя по вчера · ${span}`;
  if (period === "week") return `7 дней · ${span}`;
  return span;
}

export function getDataDate(params: URLSearchParams): string {
  return getPeriodDateRange(params).to;
}
