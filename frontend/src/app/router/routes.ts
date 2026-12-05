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
  if (raw === "today" || raw === "yesterday" || raw === "week" || raw === "custom") {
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

function formatLongRuDate(d: Date): string {
  return d.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function getPeriodLabel(params: URLSearchParams): string {
  const period = resolvePeriod(params);
  const now = new Date();
  if (period === "yesterday") {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return formatLongRuDate(d);
  }
  if (period === "week") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return `${formatShortDate(toIsoDate(start))} — ${formatShortDate(toIsoDate(now))}`;
  }
  if (period === "custom") {
    return `${formatShortDate(params.get("from"))} — ${formatShortDate(params.get("to"))}`;
  }
  return formatLongRuDate(now);
}

export function getDataDate(params: URLSearchParams): string {
  const period = resolvePeriod(params);
  const now = new Date();
  if (period === "yesterday") {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return toIsoDate(d);
  }
  if (period === "custom") return params.get("to") || toIsoDate(now);
  return toIsoDate(now);
}
