import type { ModuleId, PeriodPreset, VenueScope } from "@/shared/api/contracts";
import { formatShortDate } from "@/shared/lib/format";

export type AppRoutePage =
  | "home"
  | ModuleId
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
  if (raw === "today" || raw === "yesterday" || raw === "week" || raw === "custom") {
    return raw;
  }
  return "today";
}

export function getPeriodLabel(params: URLSearchParams): string {
  const period = resolvePeriod(params);
  if (period === "yesterday") return "3 декабря 2026";
  if (period === "week") return "28 нояб. — 4 дек. 2026";
  if (period === "custom") {
    return `${formatShortDate(params.get("from"))} — ${formatShortDate(params.get("to"))}`;
  }
  return "4 декабря 2026";
}

export function getDataDate(params: URLSearchParams): string {
  const period = resolvePeriod(params);
  if (period === "yesterday") return "2026-12-03";
  if (period === "custom") return params.get("to") || "2026-12-04";
  return "2026-12-04";
}
