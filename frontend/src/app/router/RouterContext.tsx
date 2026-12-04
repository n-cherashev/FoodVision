import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import type { PeriodPreset, VenueScope } from "@/shared/api/contracts";
import {
  buildRouteTarget,
  getDataDate,
  getPeriodLabel,
  PAGE_TITLES,
  resolvePageFromPathname,
  resolvePeriod,
  resolveVenueScope,
  type AppRoutePage,
} from "@/app/router/routes";

interface RouterContextValue {
  page: AppRoutePage;
  params: URLSearchParams;
  restaurant: VenueScope;
  period: PeriodPreset;
  periodLabel: string;
  dataDate: string;
  dateLabel: string;
  url: (
    targetPage: AppRoutePage,
    patch?: Record<string, string | null | undefined>,
    keep?: boolean
  ) => string;
  go: (
    targetPage: AppRoutePage,
    patch?: Record<string, string | null | undefined>,
    keep?: boolean
  ) => void;
  setFilter: (key: string, value: string | null) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const page = useMemo(
    () => resolvePageFromPathname(location.pathname),
    [location.pathname]
  );

  const restaurant = useMemo(() => resolveVenueScope(searchParams), [searchParams]);
  const period = useMemo(() => resolvePeriod(searchParams), [searchParams]);
  const periodLabel = useMemo(() => getPeriodLabel(searchParams), [searchParams]);
  const dataDate = useMemo(() => getDataDate(searchParams), [searchParams]);
  const dateLabel = useMemo(() => dataDate.split("-").reverse().join("."), [dataDate]);

  useEffect(() => {
    document.title = `${PAGE_TITLES[page]} — Restovision`;
  }, [page]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);

  const url = useCallback(
    (
      targetPage: AppRoutePage,
      patch: Record<string, string | null | undefined> = {},
      keep = false
    ) => buildRouteTarget(searchParams, targetPage, patch, keep),
    [searchParams]
  );

  const go = useCallback(
    (
      targetPage: AppRoutePage,
      patch: Record<string, string | null | undefined> = {},
      keep = false
    ) => {
      navigate(buildRouteTarget(searchParams, targetPage, patch, keep));
    },
    [navigate, searchParams]
  );

  const setFilter = useCallback(
    (key: string, value: string | null) => {
      go(page, { [key]: value || null }, true);
    },
    [go, page]
  );

  const value = useMemo<RouterContextValue>(
    () => ({
      page,
      params: searchParams,
      restaurant,
      period,
      periodLabel,
      dataDate,
      dateLabel,
      url,
      go,
      setFilter,
    }),
    [page, searchParams, restaurant, period, periodLabel, dataDate, dateLabel, url, go, setFilter]
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error("useRouter must be used inside RouterProvider");
  return ctx;
}
