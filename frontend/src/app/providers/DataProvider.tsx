import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AnalyticsDataSource,
  AuthUser,
  Camera,
  DailyHourlyRow,
  EventReview,
  HourlyOccupancyPoint,
  ModuleId,
  ModuleMeta,
  OccupancySessionItem,
  OperationalEvent,
  RulesConfig,
  SavedPlan,
  SavedReport,
  TableEntity,
  Venue,
  VenueId,
  VenueMetricsSummary,
  VideoScenario,
} from "@/shared/api/contracts";
import {
  fetchPlatformOverview,
  getCameraStreamUrl,
  getCameraVideoUrl,
  mapOverviewToFrontendState,
  resetRulesRemote,
  savePlanRemote,
  saveReviewRemote,
  saveRulesRemote,
  startCameraObservation,
  stopCameraObservation,
  type BackendOverviewDto,
} from "@/shared/api/backendClient";
import { mockDataSource } from "@/shared/api/mockDataSource";
import { getScopeVenueIds } from "@/shared/mocks/directory";
import { useRouter } from "@/app/router/RouterContext";

export type ActiveModal =
  | { type: "table"; venue: VenueId; tableId: number }
  | { type: "event"; eventId: string }
  | { type: "zones"; venue: VenueId; cameraId: string }
  | { type: "period" }
  | { type: "assistant" }
  | null;

interface DataContextValue {
  dataSource: AnalyticsDataSource;
  backendConnected: boolean;
  backendError: string | null;
  refreshPlatform: () => Promise<void>;
  startObservation: (venueId: VenueId, cameraId: string) => Promise<void>;
  stopObservation: (venueId: VenueId, cameraId: string) => Promise<void>;
  openZoneEditor: (venueId: VenueId, cameraId: string) => void;
  user: AuthUser | null;
  authPresets: AuthUser[];
  loginWithCredentials: (email: string, password: string) => void;
  loginAsPreset: (userId: string) => void;
  logout: () => void;
  modules: Record<ModuleId, ModuleMeta>;
  venues: Venue[];
  cameras: Camera[];
  rules: RulesConfig;
  reviews: Record<string, EventReview>;
  plans: SavedPlan[];
  reports: SavedReport[];
  scenariosByVenue: Record<VenueId, VideoScenario>;
  hourlyOccupancyByVenue: Record<VenueId, HourlyOccupancyPoint[]>;
  heatmapByVenue: Record<VenueId, DailyHourlyRow[]>;
  summaryByVenue: Record<VenueId, VenueMetricsSummary>;
  sessionsByVenue: Record<VenueId, OccupancySessionItem[]>;
  videoTimes: Record<VenueId, number>;
  setVideoTime: (venue: VenueId, seconds: number) => void;
  allTables: TableEntity[];
  allEvents: OperationalEvent[];
  saveRules: (next: RulesConfig) => void;
  restoreRules: () => void;
  saveReview: (eventId: string, review: EventReview) => void;
  savePlan: (plan: SavedPlan) => void;
  saveReport: (report: SavedReport) => void;
  activeModal: ActiveModal;
  openTableModal: (venue: VenueId, tableId: number) => void;
  openEventModal: (eventId: string) => void;
  openPeriodModal: () => void;
  openAssistantModal: () => void;
  closeModal: () => void;
  toastMessage: string | null;
  showToast: (text: string) => void;
}

const DataContext = createContext<DataContextValue | null>(null);

const EMPTY_SUMMARY: VenueMetricsSummary = {
  peakGuests: 0,
  totalVisits: 0,
  completedVisits: 0,
  avgVisitSeconds: null,
  avgFirstContactSeconds: null,
  avgCleaningSeconds: null,
  totalApproaches: 0,
  slaViolationsCount: 0,
  hasPosData: false,
  avgOrderToFoodSeconds: null,
  avgBillToCloseSeconds: null,
};

function makeFallbackScenario(venueId: VenueId): VideoScenario {
  const isPat = venueId === "pat";
  return {
    id: isPat ? "waiter_lifecycle" : "cctv_restaurant_demo",
    venueId,
    cameraId: "hall-01",
    title: isPat ? "Основной зал · На Патриарших" : "Основной зал · На Покровке",
    subtitle: isPat
      ? "waiter_table_lifecycle_1080p.mp4 · ожидание подключения"
      : "cctv_restaurant_demo.mp4 · ожидание подключения",
    durationSeconds: isPat ? 112.5 : 43.43,
    defaultPreviewSeconds: 0,
    sourceUrl: getCameraVideoUrl(venueId, "hall-01"),
    processedUrl: getCameraVideoUrl(venueId, "hall-01"),
    streamUrl: getCameraStreamUrl(venueId, "hall-01", "video"),
    cameraStatus: "idle",
    zonesCount: 0,
    videoTime: 0,
    posterUrl: `${import.meta.env.BASE_URL}demo/${
      isPat ? "waiter_table_lifecycle_poster.jpg" : "cctv_restaurant_demo_poster.jpg"
    }`,
    totalSeats: 0,
    evaluateAt: () => ({
      tables: [],
      seatedGuests: 0,
      staffAtTables: 0,
      avgApproachMinutes: 0,
      avgCleaningMinutes: 0,
      events: [],
    }),
  };
}

export function DataProvider({
  dataSource = mockDataSource,
  children,
}: {
  dataSource?: AnalyticsDataSource;
  children: ReactNode;
}) {
  const { restaurant, period, params, go, page } = useRouter();
  const fromParam = params.get("from");
  const toParam = params.get("to");

  const [user, setUser] = useState<AuthUser | null>(() => dataSource.getStoredSession());
  const [rules, setRules] = useState<RulesConfig>(() => dataSource.getDefaultRules());
  const [reviews, setReviews] = useState<Record<string, EventReview>>({});
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [reports, setReports] = useState<SavedReport[]>(() => dataSource.getReports());

  const [overview, setOverview] = useState<BackendOverviewDto | null>(null);
  const [backendConnected, setBackendConnected] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  const [videoTimes, setVideoTimes] = useState<Record<VenueId, number>>({
    pat: 0,
    pok: 0,
  });

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    setToastMessage(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  }, []);

  const refreshPlatform = useCallback(async () => {
    try {
      const next = await fetchPlatformOverview({
        period,
        from: fromParam,
        to: toParam,
      });
      setOverview(next);
      setRules(next.rules);
      setReviews(next.reviews);
      setPlans(next.plans);
      setBackendConnected(true);
      setBackendError(null);

      setVideoTimes((prev) => {
        const updated = { ...prev };
        for (const v of next.venues) {
          if (v.camera.status === "running") {
            updated[v.id] = v.camera.videoTime;
          }
        }
        return updated;
      });
    } catch (err) {
      setBackendConnected(false);
      setBackendError(err instanceof Error ? err.message : "Нет связи с backend");
    }
  }, [fromParam, period, toParam]);

  useEffect(() => {
    void refreshPlatform();
    const timer = window.setInterval(() => {
      void refreshPlatform();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [refreshPlatform]);

  const mapped = useMemo(() => {
    if (!overview) {
      return {
        venues: dataSource.getVenues(),
        cameras: dataSource.getCameras("all").map((c) => ({
          ...c,
          status: "idle" as const,
          zonesCount: 0,
          zone: "Загрузка с backend…",
        })),
        scenariosByVenue: {
          pat: makeFallbackScenario("pat"),
          pok: makeFallbackScenario("pok"),
        } as Record<VenueId, VideoScenario>,
        allTables: [] as TableEntity[],
        allEvents: [] as OperationalEvent[],
        hourlyOccupancyByVenue: { pat: [], pok: [] } as Record<VenueId, HourlyOccupancyPoint[]>,
        heatmapByVenue: { pat: [], pok: [] } as Record<VenueId, DailyHourlyRow[]>,
        summaryByVenue: {
          pat: EMPTY_SUMMARY,
          pok: EMPTY_SUMMARY,
        } as Record<VenueId, VenueMetricsSummary>,
        sessionsByVenue: { pat: [], pok: [] } as Record<VenueId, OccupancySessionItem[]>,
      };
    }
    return mapOverviewToFrontendState(overview, rules);
  }, [dataSource, overview, rules]);

  const cameras = useMemo(() => {
    const scopeIds = getScopeVenueIds(restaurant);
    return mapped.cameras.filter((c) => scopeIds.includes(c.venueId));
  }, [mapped.cameras, restaurant]);

  const scopedTables = useMemo(() => {
    const scopeIds = getScopeVenueIds(restaurant);
    return mapped.allTables.filter((t) => scopeIds.includes(t.venue));
  }, [mapped.allTables, restaurant]);

  const scopedEvents = useMemo(() => {
    const scopeIds = getScopeVenueIds(restaurant);
    return mapped.allEvents.filter((e) => scopeIds.includes(e.venue));
  }, [mapped.allEvents, restaurant]);

  const setVideoTime = useCallback((venue: VenueId, seconds: number) => {
    setVideoTimes((prev) => {
      if (Math.abs(prev[venue] - seconds) < 0.15) return prev;
      return { ...prev, [venue]: seconds };
    });
  }, []);

  const startObservation = useCallback(
    async (venueId: VenueId, cameraId: string) => {
      try {
        await startCameraObservation(venueId, cameraId);
        await refreshPlatform();
        showToast("Наблюдение запущено");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Не удалось запустить наблюдение");
      }
    },
    [refreshPlatform, showToast]
  );

  const stopObservation = useCallback(
    async (venueId: VenueId, cameraId: string) => {
      try {
        await stopCameraObservation(venueId, cameraId);
        await refreshPlatform();
        showToast("Наблюдение остановлено");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Не удалось остановить наблюдение");
      }
    },
    [refreshPlatform, showToast]
  );

  const loginWithCredentials = useCallback(
    (email: string, password: string) => {
      const nextUser = dataSource.loginWithCredentials(email, password);
      setUser(nextUser);
      go("home", { restaurant: nextUser.defaultVenue });
      showToast(`Добро пожаловать, ${nextUser.name}`);
    },
    [dataSource, go, showToast]
  );

  const loginAsPreset = useCallback(
    (userId: string) => {
      const nextUser = dataSource.loginAsPreset(userId);
      setUser(nextUser);
      go("home", { restaurant: nextUser.defaultVenue });
      showToast(`Вы вошли как ${nextUser.name}`);
    },
    [dataSource, go, showToast]
  );

  const logout = useCallback(() => {
    dataSource.logout();
    setUser(null);
    setActiveModal(null);
    if (page !== "home") go("home");
  }, [dataSource, go, page]);

  const modules = useMemo(() => dataSource.getModules(), [dataSource]);
  const authPresets = useMemo(() => dataSource.getAuthPresets(), [dataSource]);

  const saveRules = useCallback(
    (next: RulesConfig) => {
      setRules(next);
      void saveRulesRemote(next)
        .then((saved) => {
          setRules(saved);
          showToast("Нормативы сохранены в БД");
        })
        .catch(() => {
          showToast("Не удалось сохранить нормативы в БД");
        });
    },
    [showToast]
  );

  const restoreRules = useCallback(() => {
    void resetRulesRemote()
      .then((defaults) => {
        setRules(defaults);
        showToast("Исходные нормативы восстановлены");
      })
      .catch(() => {
        showToast("Не удалось восстановить нормативы");
      });
  }, [showToast]);

  const saveReview = useCallback(
    (eventId: string, review: EventReview) => {
      setActiveModal(null);
      void saveReviewRemote(eventId, review)
        .then((next) => {
          setReviews(next);
          showToast("Решение сохранено в БД");
        })
        .catch(() => {
          showToast("Не удалось сохранить решение в БД");
        });
    },
    [showToast]
  );

  const savePlan = useCallback(
    (plan: SavedPlan) => {
      void savePlanRemote(plan)
        .then((next) => {
          setPlans(next);
          showToast("План смены сохранён в БД");
        })
        .catch(() => {
          showToast("Не удалось сохранить план смены в БД");
        });
    },
    [showToast]
  );

  const saveReport = useCallback(
    (report: SavedReport) => {
      const next = dataSource.saveReport(report);
      setReports(next);
      showToast("Excel-файл сформирован и передан на скачивание");
    },
    [dataSource, showToast]
  );

  const value = useMemo<DataContextValue>(
    () => ({
      dataSource,
      backendConnected,
      backendError,
      refreshPlatform,
      startObservation,
      stopObservation,
      openZoneEditor: (venue, cameraId) =>
        setActiveModal({ type: "zones", venue, cameraId }),
      user,
      authPresets,
      loginWithCredentials,
      loginAsPreset,
      logout,
      modules,
      venues: mapped.venues,
      cameras,
      rules,
      reviews,
      plans,
      reports,
      scenariosByVenue: mapped.scenariosByVenue,
      hourlyOccupancyByVenue: mapped.hourlyOccupancyByVenue,
      heatmapByVenue: mapped.heatmapByVenue,
      summaryByVenue: mapped.summaryByVenue,
      sessionsByVenue: mapped.sessionsByVenue,
      videoTimes,
      setVideoTime,
      allTables: scopedTables,
      allEvents: scopedEvents,
      saveRules,
      restoreRules,
      saveReview,
      savePlan,
      saveReport,
      activeModal,
      openTableModal: (venue, tableId) => setActiveModal({ type: "table", venue, tableId }),
      openEventModal: (eventId) => setActiveModal({ type: "event", eventId }),
      openPeriodModal: () => setActiveModal({ type: "period" }),
      openAssistantModal: () => setActiveModal({ type: "assistant" }),
      closeModal: () => setActiveModal(null),
      toastMessage,
      showToast,
    }),
    [
      dataSource,
      backendConnected,
      backendError,
      refreshPlatform,
      startObservation,
      stopObservation,
      user,
      authPresets,
      loginWithCredentials,
      loginAsPreset,
      logout,
      modules,
      mapped.venues,
      mapped.scenariosByVenue,
      mapped.hourlyOccupancyByVenue,
      mapped.heatmapByVenue,
      mapped.summaryByVenue,
      mapped.sessionsByVenue,
      cameras,
      rules,
      reviews,
      plans,
      reports,
      videoTimes,
      setVideoTime,
      scopedTables,
      scopedEvents,
      saveRules,
      restoreRules,
      saveReview,
      savePlan,
      saveReport,
      activeModal,
      toastMessage,
      showToast,
    ]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export function useAppData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useAppData must be used inside DataProvider");
  return ctx;
}
