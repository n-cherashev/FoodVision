import type { PeriodPreset, VenueScope } from "@/shared/api/contracts";
import { formatShortDate } from "@/shared/lib/format";

export type AppRoutePage =
  | "home"
  | "monitoring"
  | "service"
  | "occupancy"
  | "staff"
  | "events"
  | "reports"
  | "forecast"
  | "settings";

export const ROUTE_PATHS: Record<AppRoutePage, string> = {
  home: "/home",
  monitoring: "/monitoring",
  service: "/monitoring/service",
  occupancy: "/monitoring/occupancy",
  staff: "/monitoring/staff",
  events: "/events",
  reports: "/reports",
  forecast: "/forecast",
  settings: "/settings",
};

export const PAGE_TITLES: Record<AppRoutePage, string> = {
  home: "Дашборд",
  monitoring: "Мониторинг",
  service: "Обслуживание гостей",
  occupancy: "Загрузка зала",
  staff: "Работа персонала",
  events: "События",
  reports: "Отчёты",
  forecast: "Планирование смен",
  settings: "Настройки",
};

/** Pages that belong to the "Мониторинг" section and share its tab menu. */
export const MONITORING_PAGES: AppRoutePage[] = ["service", "occupancy", "staff"];

/** Legacy flat routes kept for old links; they redirect to the monitoring section. */
export const LEGACY_ROUTE_REDIRECTS: Record<string, AppRoutePage> = {
  "/tables": "service",
  "/service": "service",
  "/occupancy": "occupancy",
  "/staff": "staff",
};

export function resolvePageFromPathname(pathname: string): AppRoutePage {
  const clean = pathname.replace(/\/+$/, "") || "/";
  for (const [page, path] of Object.entries(ROUTE_PATHS) as [AppRoutePage, string][]) {
    if (path === clean) return page;
  }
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
