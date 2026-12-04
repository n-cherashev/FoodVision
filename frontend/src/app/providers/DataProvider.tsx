import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AnalyticsDataSource,
  AuthUser,
  Camera,
  EventReview,
  ModuleId,
  ModuleMeta,
  OperationalEvent,
  RulesConfig,
  SavedPlan,
  SavedReport,
  StaffMember,
  TableEntity,
  Venue,
  VenueId,
  VideoScenario,
} from "@/shared/api/contracts";
import { mockDataSource } from "@/shared/api/mockDataSource";
import { getScopeVenueIds } from "@/shared/mocks/directory";
import { collectOperationalEvents } from "@/entities/event/model";
import { useRouter } from "@/app/router/RouterContext";

export type ActiveModal =
  | { type: "table"; venue: VenueId; tableId: number }
  | { type: "person"; personId: string }
  | { type: "event"; eventId: string }
  | { type: "period" }
  | { type: "assistant" }
  | null;

interface DataContextValue {
  dataSource: AnalyticsDataSource;
  user: AuthUser | null;
  authPresets: AuthUser[];
  loginWithCredentials: (email: string, password: string) => void;
  loginAsPreset: (userId: string) => void;
  logout: () => void;
  modules: Record<ModuleId, ModuleMeta>;
  venues: Venue[];
  cameras: Camera[];
  staff: StaffMember[];
  rules: RulesConfig;
  reviews: Record<string, EventReview>;
  plans: SavedPlan[];
  reports: SavedReport[];
  scenariosByVenue: Record<VenueId, VideoScenario>;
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
  openPersonModal: (personId: string) => void;
  openEventModal: (eventId: string) => void;
  openPeriodModal: () => void;
  openAssistantModal: () => void;
  closeModal: () => void;
  toastMessage: string | null;
  showToast: (text: string) => void;
}

const DataContext = createContext<DataContextValue | null>(null);

export function DataProvider({
  dataSource = mockDataSource,
  children,
}: {
  dataSource?: AnalyticsDataSource;
  children: ReactNode;
}) {
  const { restaurant, period, go, page } = useRouter();

  const [user, setUser] = useState<AuthUser | null>(() => dataSource.getStoredSession());
  const [rules, setRules] = useState<RulesConfig>(() => dataSource.getRules());
  const [reviews, setReviews] = useState<Record<string, EventReview>>(() =>
    dataSource.getReviews()
  );
  const [plans, setPlans] = useState<SavedPlan[]>(() => dataSource.getPlans());
  const [reports, setReports] = useState<SavedReport[]>(() => dataSource.getReports());

  const scenariosByVenue = useMemo<Record<VenueId, VideoScenario>>(
    () => ({
      pat: dataSource.getScenarioByVenue("pat"),
      pok: dataSource.getScenarioByVenue("pok"),
    }),
    [dataSource]
  );

  const [videoTimes, setVideoTimes] = useState<Record<VenueId, number>>(() => ({
    pat: dataSource.getScenarioByVenue("pat").defaultPreviewSeconds,
    pok: dataSource.getScenarioByVenue("pok").defaultPreviewSeconds,
  }));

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

  const setVideoTime = useCallback((venue: VenueId, seconds: number) => {
    setVideoTimes((prev) => {
      if (Math.abs(prev[venue] - seconds) < 0.15) return prev;
      return { ...prev, [venue]: seconds };
    });
  }, []);

  const loginWithCredentials = useCallback(
    (email: string, password: string) => {
      const nextUser = dataSource.loginWithCredentials(email, password);
      setUser(nextUser);
      go("home", { restaurant: nextUser.defaultVenue === "all" ? "pat" : nextUser.defaultVenue });
      showToast(`Добро пожаловать, ${nextUser.name}`);
    },
    [dataSource, go, showToast]
  );

  const loginAsPreset = useCallback(
    (userId: string) => {
      const nextUser = dataSource.loginAsPreset(userId);
      setUser(nextUser);
      go("home", { restaurant: nextUser.defaultVenue === "all" ? "pat" : nextUser.defaultVenue });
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
  const venues = useMemo(() => dataSource.getVenues(), [dataSource]);
  const authPresets = useMemo(() => dataSource.getAuthPresets(), [dataSource]);
  const cameras = useMemo(() => dataSource.getCameras(restaurant), [dataSource, restaurant]);
  const staff = useMemo(() => dataSource.getStaff(restaurant), [dataSource, restaurant]);

  const allTables = useMemo(
    () =>
      getScopeVenueIds(restaurant).flatMap(
        (venueId) => scenariosByVenue[venueId].evaluateAt(videoTimes[venueId], rules).tables
      ),
    [restaurant, scenariosByVenue, videoTimes, rules]
  );

  const allEvents = useMemo(
    () =>
      collectOperationalEvents({
        scope: restaurant,
        period,
        rules,
        scenariosByVenue,
        videoTimes,
      }),
    [restaurant, period, rules, scenariosByVenue, videoTimes]
  );

  const saveRules = useCallback(
    (next: RulesConfig) => {
      dataSource.saveRules(next);
      setRules(next);
      showToast("Нормативы сохранены");
    },
    [dataSource, showToast]
  );

  const restoreRules = useCallback(() => {
    const defaults = dataSource.resetRules();
    setRules(defaults);
    showToast("Исходные нормативы восстановлены");
  }, [dataSource, showToast]);

  const saveReview = useCallback(
    (eventId: string, review: EventReview) => {
      const next = dataSource.saveReview(eventId, review);
      setReviews(next);
      setActiveModal(null);
      showToast("Решение сохранено");
    },
    [dataSource, showToast]
  );

  const savePlan = useCallback(
    (plan: SavedPlan) => {
      const next = dataSource.savePlan(plan);
      setPlans(next);
      showToast("План смены сохранён в этом браузере");
    },
    [dataSource, showToast]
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
      user,
      authPresets,
      loginWithCredentials,
      loginAsPreset,
      logout,
      modules,
      venues,
      cameras,
      staff,
      rules,
      reviews,
      plans,
      reports,
      scenariosByVenue,
      videoTimes,
      setVideoTime,
      allTables,
      allEvents,
      saveRules,
      restoreRules,
      saveReview,
      savePlan,
      saveReport,
      activeModal,
      openTableModal: (venue, tableId) => setActiveModal({ type: "table", venue, tableId }),
      openPersonModal: (personId) => setActiveModal({ type: "person", personId }),
      openEventModal: (eventId) => setActiveModal({ type: "event", eventId }),
      openPeriodModal: () => setActiveModal({ type: "period" }),
      openAssistantModal: () => setActiveModal({ type: "assistant" }),
      closeModal: () => setActiveModal(null),
      toastMessage,
      showToast,
    }),
    [
      dataSource,
      user,
      authPresets,
      loginWithCredentials,
      loginAsPreset,
      logout,
      modules,
      venues,
      cameras,
      staff,
      rules,
      reviews,
      plans,
      reports,
      scenariosByVenue,
      videoTimes,
      setVideoTime,
      allTables,
      allEvents,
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
