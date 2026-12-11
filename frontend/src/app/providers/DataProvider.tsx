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
  StaffPostSummary,
  TableEntity,
  Venue,
  VenueId,
  VenueMetricsSummary,
  VideoScenario,
} from "@/shared/api/contracts";
import {
  IS_STATIC_MODE,
  confirmTableCleaning,
  fetchPlatformOverview,
  getCameraStreamUrl,
  getCameraVideoUrl,
  getEventsWsUrl,
  loadStaticPlatformData,
  localizeEventTypeLabel,
  mapOverviewToFrontendState,
  resetRulesRemote,
  savePlanRemote,
  saveReviewRemote,
  saveRulesRemote,
  startCameraObservation,
  stopCameraObservation,
  type BackendOverviewDto,
  type StaticPlatformPayload,
} from "@/shared/api/backendClient";
import { mockDataSource } from "@/shared/api/mockDataSource";
import { getScopeVenueIds } from "@/shared/mocks/directory";
import { getPeriodDateRange } from "@/app/router/routes";
import { useRouter } from "@/app/router/RouterContext";

export type ActiveModal =
  | { type: "table"; venue: VenueId; tableId: number }
  | { type: "event"; eventId: string }
  | { type: "zones"; venue: VenueId; cameraId: string }
  | { type: "period" }
  | { type: "assistant" }
  | null;

function getInclusiveDayCount(from: string, to: string): number {
  const start = new Date(`${from}T12:00:00`).getTime();
  const end = new Date(`${to}T12:00:00`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 1;
  return Math.max(1, Math.floor(Math.abs(end - start) / 86400000) + 1);
}

interface DataContextValue {
  dataSource: AnalyticsDataSource;
  backendConnected: boolean;
  staticMode: boolean;
  wsConnected: boolean;
  soundMuted: boolean;
  toggleSoundMuted: () => void;
  backendError: string | null;
  refreshPlatform: () => Promise<void>;
  startObservation: (venueId: VenueId, cameraId: string) => Promise<void>;
  stopObservation: (venueId: VenueId, cameraId: string) => Promise<void>;
  confirmCleaning: (table: TableEntity, videoPositionSeconds: number) => Promise<{ ok: boolean; error?: string }>;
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
  staffPosts: StaffPostSummary[];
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
    id: isPat ? "sample_video_1" : "cctv_restaurant_demo",
    venueId,
    cameraId: "hall-01",
    title: isPat ? "Основной зал · На Патриарших" : "Основной зал · На Покровке",
    subtitle: isPat
      ? "sample_video_1.mp4 · ожидание подключения"
      : "cctv_restaurant_demo.mp4 · ожидание подключения",
    durationSeconds: isPat ? 193.13 : 43.43,
    defaultPreviewSeconds: 0,
    sourceUrl: getCameraVideoUrl(venueId, "hall-01"),
    processedUrl: getCameraVideoUrl(venueId, "hall-01"),
    previewUrl: `${import.meta.env.BASE_URL}demo/${
      isPat ? "sample_video_1_preview.mp4" : "cctv_restaurant_demo_preview.mp4"
    }`,
    streamUrl: getCameraStreamUrl(venueId, "hall-01", "video"),
    cameraStatus: "idle",
    zonesCount: 0,
    videoTime: 0,
    posterUrl: `${import.meta.env.BASE_URL}demo/${
      isPat ? "sample_video_1_poster.jpg" : "cctv_restaurant_demo_poster.jpg"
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
  const { restaurant, period, dataDate, params, go, page } = useRouter();
  const fromParam = params.get("from");
  const toParam = params.get("to");
  const { from: periodStartDate } = getPeriodDateRange(params);

  const [user, setUser] = useState<AuthUser | null>(() => dataSource.getStoredSession());
  const [rules, setRules] = useState<RulesConfig>(() => dataSource.getDefaultRules());
  const [reviews, setReviews] = useState<Record<string, EventReview>>({});
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [reports, setReports] = useState<SavedReport[]>(() => dataSource.getReports());

  const [overview, setOverview] = useState<BackendOverviewDto | null>(null);
  const [timelines, setTimelines] = useState<StaticPlatformPayload["timelines"]>(undefined);
  const [staticMode, setStaticMode] = useState(IS_STATIC_MODE);
  const [backendConnected, setBackendConnected] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("restovision_sound_muted") === "1";
    } catch {
      return false;
    }
  });
  const [backendError, setBackendError] = useState<string | null>(null);

  const [videoTimes, setVideoTimes] = useState<Record<VenueId, number>>({
    pat: 0,
    pok: 0,
  });

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const knownCriticalIdsRef = useRef<Set<string>>(new Set());
  const notificationRangeRef = useRef<string | null>(null);
  const soundMutedRef = useRef(soundMuted);
  soundMutedRef.current = soundMuted;

  const toggleSoundMuted = useCallback(() => {
    setSoundMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("restovision_sound_muted", next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const playCriticalChime = useCallback(() => {
    if (soundMutedRef.current) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(660, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.34);
      window.setTimeout(() => {
        void ctx.close();
      }, 500);
    } catch {
      // ignore audio autoplay restrictions
    }
  }, []);

  const showToast = useCallback((text: string) => {
    setToastMessage(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  }, []);

  const refreshPlatform = useCallback(async () => {
    const applyStatic = async () => {
      const payload = await loadStaticPlatformData();
      setOverview(payload.overview);
      setTimelines(payload.timelines);
      setRules({ ...payload.overview.rules, ...dataSource.getRules() });
      setReviews({ ...payload.overview.reviews, ...dataSource.getReviews() });
      setPlans(dataSource.getPlans().length > 0 ? dataSource.getPlans() : payload.overview.plans);
      setBackendConnected(false);
      setStaticMode(true);
      setBackendError(null);
      setVideoTimes((prev) => ({
        pat: prev.pat > 0 ? prev.pat : 18,
        pok: prev.pok > 0 ? prev.pok : 18,
      }));
    };

    if (IS_STATIC_MODE) {
      try {
        await applyStatic();
      } catch (err) {
        setBackendError(err instanceof Error ? err.message : "Не удалось загрузить статические данные");
      }
      return;
    }

    try {
      const next = await fetchPlatformOverview({
        period,
        from: fromParam,
        to: toParam,
      });
      setOverview(next);
      // Keep precomputed video timelines available for offline/idle video scrubbing (e.g. StaffPage).
      loadStaticPlatformData()
        .then((payload) => setTimelines(payload.timelines))
        .catch(() => setTimelines(undefined));
      setRules(next.rules);
      setReviews(next.reviews);
      setPlans(next.plans);
      setBackendConnected(true);
      setStaticMode(false);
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
      try {
        await applyStatic();
      } catch {
        setBackendConnected(false);
        setBackendError(err instanceof Error ? err.message : "Нет связи с backend");
      }
    }
  }, [dataSource, fromParam, period, toParam]);

  useEffect(() => {
    void refreshPlatform();
    if (IS_STATIC_MODE || staticMode) return;
    const intervalMs = wsConnected ? 5000 : 1500;
    const timer = window.setInterval(() => {
      void refreshPlatform();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [refreshPlatform, staticMode, wsConnected]);

  useEffect(() => {
    if (IS_STATIC_MODE || staticMode) {
      setWsConnected(false);
      return;
    }
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let refreshDebounce: number | null = null;

    function connect() {
      if (closed) return;
      try {
        ws = new WebSocket(getEventsWsUrl());
      } catch {
        setWsConnected(false);
        return;
      }

      ws.onopen = () => {
        if (!closed) setWsConnected(true);
      };

      ws.onmessage = (msg) => {
        if (closed) return;
        try {
          const parsed = JSON.parse(String(msg.data)) as {
            type?: string;
            eventType?: string;
            tableId?: string;
            description?: string;
          };
          if (parsed.type === "critical_alert") {
            const eventTitle = localizeEventTypeLabel(parsed.eventType);
            showToast(
              parsed.description ||
                `Критическое оповещение: ${eventTitle}${parsed.tableId ? ` (${parsed.tableId})` : ""}`
            );
            playCriticalChime();
          }
          if (parsed.type === "observation" || parsed.type === "critical_alert") {
            if (refreshDebounce) window.clearTimeout(refreshDebounce);
            refreshDebounce = window.setTimeout(() => {
              void refreshPlatform();
            }, 250);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (closed) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connect, 3000);
      };

      ws.onerror = () => {
        setWsConnected(false);
      };
    }

    connect();

    return () => {
      closed = true;
      setWsConnected(false);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (refreshDebounce) window.clearTimeout(refreshDebounce);
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [playCriticalChime, refreshPlatform, showToast, staticMode]);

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
        staffPosts: [] as StaffPostSummary[],
        hourlyOccupancyByVenue: { pat: [], pok: [] } as Record<VenueId, HourlyOccupancyPoint[]>,
        heatmapByVenue: { pat: [], pok: [] } as Record<VenueId, DailyHourlyRow[]>,
        summaryByVenue: {
          pat: EMPTY_SUMMARY,
          pok: EMPTY_SUMMARY,
        } as Record<VenueId, VenueMetricsSummary>,
        sessionsByVenue: { pat: [], pok: [] } as Record<VenueId, OccupancySessionItem[]>,
      };
    }
    return mapOverviewToFrontendState(
      overview,
      rules,
      timelines,
      staticMode,
      dataDate,
      periodStartDate
    );
  }, [dataDate, dataSource, overview, periodStartDate, rules, staticMode, timelines]);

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

  const currentStaffPosts = useMemo(() => {
    const periodDays = staticMode ? getInclusiveDayCount(periodStartDate, dataDate) : 1;
    return mapped.venues.flatMap((venue) => {
      const scenario = mapped.scenariosByVenue[venue.id];
      const evaluation = scenario.evaluateAt(videoTimes[venue.id], rules);
      const evaluatedPosts = evaluation.staffPosts?.length
        ? evaluation.staffPosts
        : mapped.staffPosts.filter((post) => post.venue === venue.id);
      return evaluatedPosts.map((post) => ({
        ...post,
        presentSeconds: post.presentSeconds * periodDays,
        absentSeconds: post.absentSeconds * periodDays,
        phoneSeconds: post.phoneSeconds * periodDays,
        phoneIncidents: post.phoneIncidents * periodDays,
        incidentsCount: post.incidentsCount * periodDays,
      }));
    });
  }, [dataDate, mapped, periodStartDate, rules, staticMode, videoTimes]);

  const scopedStaffPosts = useMemo(() => {
    const scopeIds = getScopeVenueIds(restaurant);
    return currentStaffPosts.filter((post) => scopeIds.includes(post.venue));
  }, [currentStaffPosts, restaurant]);

  useEffect(() => {
    const rangeKey = `${periodStartDate}:${dataDate}`;
    if (notificationRangeRef.current !== rangeKey) {
      notificationRangeRef.current = rangeKey;
      knownCriticalIdsRef.current = new Set(
        mapped.allEvents.filter((event) => event.color === "red").map((event) => event.id)
      );
      return;
    }
    const criticals = mapped.allEvents.filter((e) => e.color === "red");
    if (knownCriticalIdsRef.current.size === 0 && criticals.length > 0) {
      for (const c of criticals) knownCriticalIdsRef.current.add(c.id);
      return;
    }
    let newest: OperationalEvent | null = null;
    for (const c of criticals) {
      if (!knownCriticalIdsRef.current.has(c.id)) {
        knownCriticalIdsRef.current.add(c.id);
        newest = c;
      }
    }
    if (newest && !wsConnected) {
      showToast(`Алерт: ${newest.title} · ${newest.subject}`);
      playCriticalChime();
    }
  }, [dataDate, mapped.allEvents, periodStartDate, playCriticalChime, showToast, wsConnected]);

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

  const confirmCleaning = useCallback(
    async (table: TableEntity, videoPositionSeconds: number) => {
      if (staticMode) {
        if (table.state === "occupied" || table.hasBelongings) {
          const reason = "Нельзя подтвердить окончание уборки: стол занят.";
          showToast(reason);
          return { ok: false, error: reason };
        }
        showToast(`Стол ${table.code}: готовность подтверждена в демо-режиме`);
        return { ok: true };
      }
      const sessionId = table.sessionId || `${table.venue}-${table.camera}`;
      try {
        await confirmTableCleaning(sessionId, table.code, videoPositionSeconds);
        await refreshPlatform();
        showToast(`Стол ${table.code}: готовность к посадке подтверждена`);
        return { ok: true };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Не удалось подтвердить готовность стола";
        showToast(message);
        return { ok: false, error: message };
      }
    },
    [refreshPlatform, showToast, staticMode]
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
      dataSource.saveRules(next);
      if (staticMode) {
        showToast("Нормативы сохранены локально (демо-режим)");
        return;
      }
      void saveRulesRemote(next)
        .then((saved) => {
          setRules(saved);
          showToast("Нормативы сохранены в БД");
        })
        .catch(() => {
          showToast("Не удалось сохранить нормативы в БД");
        });
    },
    [dataSource, showToast, staticMode]
  );

  const restoreRules = useCallback(() => {
    if (staticMode) {
      const defaults = dataSource.resetRules();
      setRules(defaults);
      showToast("Исходные нормативы восстановлены");
      return;
    }
    void resetRulesRemote()
      .then((defaults) => {
        setRules(defaults);
        showToast("Исходные нормативы восстановлены");
      })
      .catch(() => {
        showToast("Не удалось восстановить нормативы");
      });
  }, [dataSource, showToast, staticMode]);

  const saveReview = useCallback(
    (eventId: string, review: EventReview) => {
      setActiveModal(null);
      if (staticMode) {
        const next = dataSource.saveReview(eventId, review);
        setReviews((prev) => ({ ...prev, ...next }));
        showToast("Решение сохранено локально (демо-режим)");
        return;
      }
      void saveReviewRemote(eventId, review)
        .then((next) => {
          setReviews(next);
          showToast("Решение сохранено в БД");
        })
        .catch(() => {
          showToast("Не удалось сохранить решение в БД");
        });
    },
    [dataSource, showToast, staticMode]
  );

  const savePlan = useCallback(
    (plan: SavedPlan) => {
      if (staticMode) {
        const next = dataSource.savePlan(plan);
        setPlans(next);
        showToast("План смены сохранён локально (демо-режим)");
        return;
      }
      void savePlanRemote(plan)
        .then((next) => {
          setPlans(next);
          showToast("План смены сохранён в БД");
        })
        .catch(() => {
          showToast("Не удалось сохранить план смены в БД");
        });
    },
    [dataSource, showToast, staticMode]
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
      staticMode,
      wsConnected,
      soundMuted,
      toggleSoundMuted,
      backendError,
      refreshPlatform,
      startObservation,
      stopObservation,
      confirmCleaning,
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
      staffPosts: scopedStaffPosts,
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
      staticMode,
      wsConnected,
      soundMuted,
      toggleSoundMuted,
      backendError,
      refreshPlatform,
      startObservation,
      stopObservation,
      confirmCleaning,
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
      scopedStaffPosts,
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
