import type {
  Camera,
  CameraStatus,
  DailyHourlyRow,
  EventReview,
  HourlyOccupancyPoint,
  ModuleId,
  NotificationSettings,
  OccupancySessionItem,
  OperationalEvent,
  PeriodPreset,
  PhysicalTableState,
  RulesConfig,
  SavedPlan,
  ShiftForecastResponse,
  StaffPostSummary,
  TableEntity,
  TablePointDto,
  TableTimelineStep,
  TableZoneDto,
  Venue,
  VenueId,
  VenueMetricsSummary,
  VenueScope,
  VideoScenario,
  VideoScenarioEvent,
} from "@/shared/api/contracts";
import { formatVideoSeconds } from "@/shared/lib/format";

export interface BackendTableSessionStateDto {
  sessionId: string;
  tableId: string;
  restaurantId: string;
  hasPeople: boolean;
  peopleCount: number;
  hasBelongings: boolean;
  hasOpenOrders: boolean;
  isOccupied: boolean;
  cleaningStatus: string;
  videoFreshness: string;
  ordersFreshness: string;
  lastVideoPositionSeconds: number | null;
  lastVideoObservationTime: string | null;
  lastOrderUpdateTime: string | null;
  wasUsedInSession: boolean;
  version: number;
  updatedAt: string;
}

export interface BackendTableEventDto {
  id: string;
  sessionId: string;
  tableId: string;
  eventType: string;
  source: string;
  videoPositionSeconds: number | null;
  timestamp: string;
  description: string;
  actionId: string | null;
  version: number;
  createdAt: string;
  clipUrl?: string | null;
  actualValue?: number;
  unit?: string;
}

export interface BackendOccupancySessionDto {
  id: number;
  tableId: string;
  restaurantId: string;
  sessionId: string;
  startedAt: number;
  endedAt: number | null;
  maxPeople: number;
  firstContactAt: number | null;
  staffVisitsCount: number;
  slaViolated: boolean;
  cleaningDurationSeconds: number | null;
}

export interface BackendLiveTableStatusDto {
  id: string;
  name: string;
  count: number;
  max: number;
  state: string;
  occupancy_seconds: number | null;
  service_state: string;
  waiting_seconds: number;
  first_contact_seconds: number | null;
  sla_violated: boolean;
  staff_visits_count: number;
  staff_at_table: boolean;
  dishes_detected: boolean;
  has_belongings?: boolean;
  needs_cleaning_seconds: number;
  cleaning_seconds: number;
}

export interface BackendVenueOverviewDto {
  id: VenueId;
  name: string;
  address: string;
  scenarioId: string;
  camera: {
    id: string;
    venueId: VenueId;
    name: string;
    code: string;
    sessionId: string;
    status: CameraStatus;
    error: string | null;
    videoFilename: string;
    videoTime: number;
    durationSeconds: number;
    frameWidth: number;
    frameHeight: number;
    latestStatus?: {
      total_tables: number;
      occupied_tables: number;
      seated_guests: number;
      standing_guests?: number;
      total_guests?: number;
      staff_at_tables: number;
      staff_posts?: Array<{
        zoneName: string;
        zoneType: string;
        role: string;
        presentNow: boolean;
        presencePct: number;
        presentSeconds: number;
        absentSeconds: number;
        phoneSeconds: number;
        phoneIncidents: number;
        incidentsCount: number;
      }>;
      alerts_count: number;
      video_time: number;
      tables: BackendLiveTableStatusDto[];
    } | null;
    sourceType?: "mp4" | "rtsp" | "http";
    streamUrl?: string;
    dataFreshness?: "Fresh" | "Stale" | "NoData";
    qualityStatus?: "ok" | "degraded" | "critical" | "unknown";
    qualityIssues?: string[];
  };
  cameras?: Array<BackendVenueOverviewDto["camera"]>;
  zones: TableZoneDto[];
  tableStates: BackendTableSessionStateDto[];
  staffPosts?: Array<{
    sessionId: string;
    zoneName: string;
    restaurantId: string;
    zoneType: string;
    role: string;
    presentNow: boolean;
    presencePct: number;
    presentSeconds: number;
    absentSeconds: number;
    phoneSeconds: number;
    phoneIncidents: number;
    incidentsCount: number;
  }>;
  events: BackendTableEventDto[];
  occupancySessions: BackendOccupancySessionDto[];
  hourlyOccupancy?: HourlyOccupancyPoint[];
  dailyHourlyHeatmap?: DailyHourlyRow[];
  metricsSummary?: VenueMetricsSummary;
}

export interface BackendOverviewDto {
  venues: BackendVenueOverviewDto[];
  rules: RulesConfig;
  reviews: Record<string, EventReview>;
  plans: SavedPlan[];
  periodRange?: {
    from: string;
    to: string;
    today: string;
  };
}

export interface StaticTimelinePoint {
  time: number;
  seated_guests: number;
  standing_guests: number;
  total_guests: number;
  staff_at_tables: number;
  tables: BackendLiveTableStatusDto[];
  staff_posts?: BackendVenueOverviewDto["staffPosts"];
}

export interface StaticPlatformPayload {
  generatedAt: string;
  overview: BackendOverviewDto;
  forecasts?: Partial<Record<VenueScope, ShiftForecastResponse>>;
  timelines?: Partial<Record<VenueId, StaticTimelinePoint[]>>;
}

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === "true";

let staticPayloadPromise: Promise<StaticPlatformPayload> | null = null;

export async function loadStaticPlatformData(): Promise<StaticPlatformPayload> {
  if (!staticPayloadPromise) {
    const url = `${import.meta.env.BASE_URL}demo/static-platform-data.json`;
    staticPayloadPromise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<StaticPlatformPayload>;
      })
      .catch((err) => {
        staticPayloadPromise = null;
        throw err;
      });
  }
  return staticPayloadPromise;
}

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export function apiUrl(path: string): string {
  if (path.startsWith("demo/")) {
    return `${import.meta.env.BASE_URL}${path}`;
  }
  return `${API_BASE}${path}`;
}

export function getEventsWsUrl(): string {
  if (API_BASE.startsWith("https://")) {
    return `wss://${API_BASE.slice("https://".length)}/api/ws/events`;
  }
  if (API_BASE.startsWith("http://")) {
    return `ws://${API_BASE.slice("http://".length)}/api/ws/events`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/api/ws/events`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const raw = await res.text();
    let msg = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; detail?: string };
      msg = parsed.error ?? parsed.detail ?? raw;
    } catch {
      // keep raw text
    }
    throw new Error(msg || `HTTP ${res.status}`);
  }

  return res.json() as Promise<T>;
}

export async function fetchPlatformOverview(params?: {
  period?: PeriodPreset;
  from?: string | null;
  to?: string | null;
}): Promise<BackendOverviewDto> {
  const qs = new URLSearchParams();
  if (params?.period) qs.set("period", params.period);
  if (params?.from) qs.set("from", params.from);
  if (params?.to) qs.set("to", params.to);
  qs.set("tzOffsetMinutes", String(-new Date().getTimezoneOffset()));
  const query = qs.toString();
  return requestJson<BackendOverviewDto>(`/api/platform/overview${query ? `?${query}` : ""}`);
}

export async function fetchTableZones(venueId: string): Promise<TableZoneDto[]> {
  if (IS_STATIC_MODE) {
    const data = await loadStaticPlatformData();
    return data.overview.venues.find((v) => v.id === venueId)?.zones ?? [];
  }
  try {
    return await requestJson<TableZoneDto[]>(`/api/tables/zones?restaurantId=${encodeURIComponent(venueId)}`);
  } catch {
    const data = await loadStaticPlatformData();
    return data.overview.venues.find((v) => v.id === venueId)?.zones ?? [];
  }
}

export async function saveTableZones(venueId: string, zones: TableZoneDto[]): Promise<TableZoneDto[]> {
  return requestJson<TableZoneDto[]>(`/api/tables/zones?restaurantId=${encodeURIComponent(venueId)}`, {
    method: "PUT",
    body: JSON.stringify(zones),
  });
}

export async function startCameraObservation(venueId: string, cameraId: string) {
  return requestJson<Record<string, unknown>>(
    `/api/cameras/${encodeURIComponent(venueId)}/${encodeURIComponent(cameraId)}/start`,
    { method: "POST" }
  );
}

export async function stopCameraObservation(venueId: string, cameraId: string) {
  return requestJson<Record<string, unknown>>(
    `/api/cameras/${encodeURIComponent(venueId)}/${encodeURIComponent(cameraId)}/stop`,
    { method: "POST" }
  );
}

export async function autodetectCameraTables(
  venueId: string,
  cameraId: string,
  time?: number
): Promise<{
  tables: Array<{
    id: string;
    name: string;
    max: number;
    capacity: number;
    display_polygon: [number, number][];
    counting_polygon: [number, number][];
  }>;
  frame_width: number;
  frame_height: number;
  video_time: number;
}> {
  const query = time !== undefined ? `?time=${encodeURIComponent(String(time))}` : "";
  return requestJson(
    `/api/cameras/${encodeURIComponent(venueId)}/${encodeURIComponent(cameraId)}/autodetect${query}`,
    { method: "POST" }
  );
}

export async function fetchCameraFrame(
  venueId: string,
  cameraId: string,
  time?: number
): Promise<{ url: string; time: number; width: number; height: number }> {
  const query = time !== undefined ? `?time=${encodeURIComponent(String(time))}` : "";
  const res = await fetch(
    apiUrl(`/api/cameras/${encodeURIComponent(venueId)}/${encodeURIComponent(cameraId)}/frame${query}`)
  );
  if (!res.ok) {
    throw new Error(`Не удалось загрузить кадр (${res.status})`);
  }
  const blob = await res.blob();
  const parsedTime = Number.parseFloat(res.headers.get("X-Video-Time") ?? "0");
  const width = Number.parseInt(res.headers.get("X-Frame-Width") ?? "1280", 10);
  const height = Number.parseInt(res.headers.get("X-Frame-Height") ?? "720", 10);
  return {
    url: URL.createObjectURL(blob),
    time: Number.isFinite(parsedTime) ? parsedTime : 0,
    width: Number.isFinite(width) ? width : 1280,
    height: Number.isFinite(height) ? height : 720,
  };
}

export function getCameraVideoUrl(venueId: string, cameraId: string): string {
  return apiUrl(`/api/cameras/${encodeURIComponent(venueId)}/${encodeURIComponent(cameraId)}/video`);
}

export function getCameraStreamUrl(venueId: string, cameraId: string, mode = "video"): string {
  return apiUrl(
    `/api/cameras/${encodeURIComponent(venueId)}/${encodeURIComponent(cameraId)}/stream?mode=${encodeURIComponent(mode)}`
  );
}

export async function saveRulesRemote(rules: RulesConfig): Promise<RulesConfig> {
  return requestJson<RulesConfig>("/api/platform/rules", {
    method: "PUT",
    body: JSON.stringify(rules),
  });
}

export async function resetRulesRemote(): Promise<RulesConfig> {
  return requestJson<RulesConfig>("/api/platform/rules/reset", { method: "POST" });
}

export async function fetchNotificationSettings(): Promise<NotificationSettings> {
  return requestJson<NotificationSettings>("/api/platform/notifications");
}

export async function saveNotificationSettings(
  settings: NotificationSettings
): Promise<NotificationSettings> {
  return requestJson<NotificationSettings>("/api/platform/notifications", {
    method: "PUT",
    body: JSON.stringify(settings),
  });
}

export async function testNotificationSettings(
  settings: NotificationSettings
): Promise<{ ok: boolean; message: string }> {
  return requestJson<{ ok: boolean; message: string }>("/api/platform/notifications/test", {
    method: "POST",
    body: JSON.stringify(settings),
  });
}

export async function saveReviewRemote(
  eventId: string,
  review: EventReview
): Promise<Record<string, EventReview>> {
  return requestJson<Record<string, EventReview>>(
    `/api/platform/reviews/${encodeURIComponent(eventId)}`,
    {
      method: "PUT",
      body: JSON.stringify(review),
    }
  );
}

export async function savePlanRemote(plan: SavedPlan): Promise<SavedPlan[]> {
  return requestJson<SavedPlan[]>("/api/platform/plans", {
    method: "POST",
    body: JSON.stringify(plan),
  });
}

function computeStaticForecast(
  base: ShiftForecastResponse,
  params: { date: string; restaurant: VenueScope; norm: number; min: number }
): ShiftForecastResponse {
  const norm = Math.max(1, params.norm);
  const min = Math.max(1, params.min);
  const ruDays = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
  const parsedDate = new Date(`${params.date}T12:00:00`);
  const dayOfWeek = Number.isNaN(parsedDate.getTime()) ? base.dayOfWeek : ruDays[parsedDate.getDay()];

  const activePeaks = base.hours.filter((h) => h.hasData).map((h) => h.expectedPeakGuests);
  const maxPeak = Math.max(base.peakGuests, ...activePeaks, 0);
  const maxRecommendedWaiters = maxPeak > 0 ? Math.max(min, Math.ceil(maxPeak / norm)) : min;

  const hours = base.hours.map((h) => {
    if (!h.hasData) {
      return {
        ...h,
        waiters: min,
        hostess: 0,
        bartenders: 1,
        totalStaff: min + 1,
      };
    }
    const waiters = h.expectedPeakGuests > 0 ? Math.max(min, Math.ceil(h.expectedPeakGuests / norm)) : min;
    const hostess = h.expectedPeakGuests >= norm ? 1 : 0;
    const bartenders = h.expectedPeakGuests >= norm * 2 ? 2 : 1;
    let loadZone: "peak" | "normal" | "low" | "no_data" = "normal";
    if (h.expectedOccupancyPct >= 70 || (maxPeak > 0 && h.expectedPeakGuests >= Math.ceil(maxPeak * 0.8))) {
      loadZone = "peak";
    } else if (h.expectedOccupancyPct <= 25 || h.expectedPeakGuests <= Math.max(2, Math.floor(norm / 2))) {
      loadZone = "low";
    }
    return {
      ...h,
      loadZone,
      waiters,
      hostess,
      bartenders,
      totalStaff: waiters + hostess + bartenders,
    };
  });

  const buildHalf = (title: string, range: string, slice: typeof hours) => {
    const active = slice.filter((x) => x.hasData);
    const peakG = active.length > 0 ? Math.max(...active.map((x) => x.expectedPeakGuests)) : 0;
    const avgG = active.length > 0 ? Math.round((active.reduce((s, x) => s + x.expectedAvgGuests, 0) / active.length) * 10) / 10 : 0;
    const w = active.length > 0 ? Math.max(...active.map((x) => x.waiters)) : min;
    const ho = active.length > 0 ? Math.max(...active.map((x) => x.hostess)) : 0;
    const ba = active.length > 0 ? Math.max(...active.map((x) => x.bartenders)) : 1;
    return {
      title,
      range,
      peakGuests: peakG,
      avgGuests: avgG,
      waiters: w,
      hostess: ho,
      bartenders: ba,
      totalStaff: w + ho + ba,
    };
  };

  const overallWaiters = maxRecommendedWaiters;
  const overallHostess = maxPeak >= norm ? 1 : 0;
  const overallBartenders = maxPeak >= norm * 2 ? 2 : 1;

  return {
    ...base,
    date: params.date,
    dayOfWeek,
    restaurant: params.restaurant,
    norm,
    minWaiters: min,
    peakGuests: maxPeak,
    hours,
    halfShifts: [
      buildHalf("Дневная полусмена", "10:00–16:00", hours.filter((h) => h.hour < 16)),
      buildHalf("Вечерняя полусмена", "16:00–23:00", hours.filter((h) => h.hour >= 16)),
    ],
    peakIntervals: hours
      .filter((h) => h.loadZone === "peak")
      .map((h) => ({
        hour: h.hour,
        label: h.label,
        expectedPeakGuests: h.expectedPeakGuests,
        occupancyPct: h.expectedOccupancyPct,
        recommendedWaiters: h.waiters,
      })),
    lowLoadIntervals: hours
      .filter((h) =>
        h.hasData &&
        (h.expectedOccupancyPct <= 25 ||
          h.expectedPeakGuests <= Math.max(2, Math.floor(norm / 2)) ||
          (maxRecommendedWaiters > min &&
            (h.waiters === min || h.expectedAvgGuests <= norm * min)))
      )
      .map((h) => ({
        hour: h.hour,
        label: h.label,
        expectedPeakGuests: h.expectedPeakGuests,
        occupancyPct: h.expectedOccupancyPct,
        recommendedWaiters: Math.max(min, Math.ceil(h.expectedAvgGuests / norm)),
      })),
    recommendedRoles: {
      waiters: overallWaiters,
      hostess: overallHostess,
      bartenders: overallBartenders,
      total: overallWaiters + overallHostess + overallBartenders,
    },
  };
}

export async function fetchShiftForecast(params: {
  date: string;
  restaurant: VenueScope;
  norm: number;
  min: number;
}): Promise<ShiftForecastResponse> {
  if (IS_STATIC_MODE) {
    const staticData = await loadStaticPlatformData();
    const base = staticData.forecasts?.[params.restaurant] ?? staticData.forecasts?.all;
    if (base) {
      const venueIds: VenueId[] = params.restaurant === "all" ? ["pat", "pok"] : [params.restaurant];
      const hourlyByVenue: Partial<Record<VenueId, HourlyOccupancyPoint[]>> = {};
      for (const venueId of venueIds) {
        const venue = staticData.overview.venues.find((item) => item.id === venueId);
        const timeline = staticData.timelines?.[venueId] ?? [];
        if (!venue || timeline.length === 0) continue;
        const capacity = venue.zones
          .filter((zone) => (zone.zoneType ?? "table") === "table")
          .reduce((sum, zone) => sum + zone.capacity, 0);
        hourlyByVenue[venueId] = buildLoopedWeekFromTimeline(
          timeline,
          capacity,
          params.date,
          params.date
        ).hourlyOccupancy;
      }
      const dateHours = aggregateHourlyOccupancy(hourlyByVenue, params.restaurant);
      const forecastBase = dateHours.length > 0
        ? {
            ...base,
            hours: base.hours.map((hour) => {
              const point = dateHours.find((item) => item.hour === hour.hour);
              return point
                ? {
                    ...hour,
                    expectedAvgGuests: point.avgGuests,
                    expectedPeakGuests: point.maxGuests,
                    expectedOccupancyPct: point.occupancyPct,
                    hasData: point.hasData,
                  }
                : hour;
            }),
            peakGuests: Math.max(...dateHours.map((hour) => hour.maxGuests)),
          }
        : base;
      return computeStaticForecast(forecastBase, params);
    }
    throw new Error("Статический прогноз не найден");
  }
  const qs = new URLSearchParams({
    date: params.date,
    restaurant: params.restaurant,
    norm: String(params.norm),
    min: String(params.min),
    tzOffsetMinutes: String(-new Date().getTimezoneOffset()),
  });
  try {
    return await requestJson<ShiftForecastResponse>(`/api/platform/forecast?${qs.toString()}`);
  } catch {
    const staticData = await loadStaticPlatformData();
    const base = staticData.forecasts?.[params.restaurant] ?? staticData.forecasts?.all;
    if (base) return computeStaticForecast(base, params);
    throw new Error("Нет связи с сервером прогноза");
  }
}

export async function upsertCameraRemote(payload: {
  venueId: VenueId;
  cameraId: string;
  code: string;
  name: string;
  venueName: string;
  sourceType: "mp4" | "rtsp" | "http";
  streamUrl: string;
  videoFilename: string;
}): Promise<Record<string, unknown>> {
  return requestJson<Record<string, unknown>>("/api/cameras", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteCameraRemote(venueId: VenueId, cameraId: string): Promise<void> {
  await requestJson<Record<string, unknown>>(
    `/api/cameras/${encodeURIComponent(venueId)}/${encodeURIComponent(cameraId)}`,
    { method: "DELETE" }
  );
}

export interface AssistantChatResponseDto {
  answer: string;
  model: string;
  usedLiveDb: boolean;
  usedLlm: boolean;
  toolCalls: Array<{ tool: string; summary: string; rowCount: number }>;
  suggestedPage?: string | null;
  suggestedLabel?: string | null;
}

export async function sendAssistantChat(payload: {
  question: string;
  scope: VenueScope;
  from?: string | null;
  to?: string | null;
  periodLabel?: string;
}): Promise<AssistantChatResponseDto> {
  return requestJson<AssistantChatResponseDto>("/api/platform/assistant/chat", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function exportExcelReportRemote(payload: Record<string, unknown>): Promise<Blob> {
  const res = await fetch(apiUrl("/api/platform/reports/excel"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.blob();
}

export async function confirmTableCleaning(
  sessionId: string,
  tableId: string,
  videoPositionSeconds = 0
): Promise<BackendTableSessionStateDto> {
  try {
    return await requestJson<BackendTableSessionStateDto>("/api/tables/cleaning/confirm", {
      method: "POST",
      body: JSON.stringify({
        sessionId,
        tableId,
        videoPositionSeconds: Math.max(0, Number.isFinite(videoPositionSeconds) ? videoPositionSeconds : 0),
      }),
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : "Не удалось подтвердить готовность стола";
    throw new Error(raw || "Домен отклонил подтверждение готовности стола");
  }
}

export function toPointsArray(pts: TablePointDto[]): [number, number][] {
  return pts.map((p) => [Math.round(p.x), Math.round(p.y)]);
}

function parseTableNumber(tableName: string, fallbackIndex: number): number {
  const m = /\d+/.exec(tableName);
  return m ? Number.parseInt(m[0], 10) : fallbackIndex + 1;
}

function mapPhysicalState(
  live: BackendLiveTableStatusDto | undefined,
  persisted: BackendTableSessionStateDto | undefined
): PhysicalTableState {
  if (live) {
    if (live.service_state === "needs_cleaning" || live.service_state === "cleaning") {
      return "dirty";
    }
    if (live.count > 0 || live.has_belongings || live.state === "occupied" || persisted?.isOccupied) {
      return "occupied";
    }
    return "ready";
  }
  if (persisted) {
    if (persisted.isOccupied || persisted.peopleCount > 0 || persisted.hasBelongings) return "occupied";
    if (persisted.cleaningStatus === "NeedsCleaning") return "dirty";
  }
  return "ready";
}

const EVENT_TYPE_LABELS: Record<string, string> = {
  CleaningRequired: "Требуется уборка стола",
  CleaningStarted: "Начата уборка стола",
  CleaningCompleted: "Уборка стола завершена",
  CleaningConfirmed: "Готовность стола подтверждена",
  CleaningOverdue: "Просрочена уборка стола",
  SlaOverdue: "Превышено ожидание официанта",
  StaffApproached: "Подход официанта к столу",
  ServiceStarted: "Начато ожидание обслуживания",
  PeopleArrived: "Гости сели за стол",
  OccupancyChanged: "Изменение посадки за столом",
  PeopleLeft: "Гости покинули стол",
  ItemsPlaced: "На столе обнаружены личные вещи",
  ItemsRemoved: "Личные вещи убраны со стола",
  OrderOpened: "Открыт заказ",
  OrderPaid: "Заказ оплачен",
  OrderClosed: "Заказ закрыт",
  OrderCancelled: "Заказ отменён",
  OrderTransferred: "Заказ перенесён на другой стол",
  FreshnessChanged: "Изменение актуальности видеоданных",
  PostUnattended: "Пост персонала без сотрудника",
  BreakExceeded: "Превышен перерыв персонала",
  PhoneUsageDetected: "Телефон на стационарном посту",
  CameraQualityAlert: "Проблема качества / видимости камеры",
};

export function localizeEventTypeLabel(eventType?: string | null): string {
  if (!eventType) return "Системное событие";
  return EVENT_TYPE_LABELS[eventType] ?? "Системное событие";
}

function localizeEventDescription(description: string): string {
  if (!description) return "";
  return description
    .replace(/\bNoData\b/g, "нет данных")
    .replace(/\bStale\b/g, "данные устарели")
    .replace(/\bFresh\b/g, "актуальны");
}

function formatEventSubject(eventType: string, tableId: string): string {
  if (
    eventType === "PostUnattended" ||
    eventType === "BreakExceeded" ||
    eventType === "PhoneUsageDetected"
  ) {
    return `Зона: ${tableId}`;
  }
  if (eventType === "CameraQualityAlert") {
    return `Камера ${tableId}`;
  }
  return `Стол ${tableId}`;
}

function mapEventMeta(evt: BackendTableEventDto): {
  module: ModuleId;
  title: string;
  type: string;
  icon: OperationalEvent["icon"];
  color: OperationalEvent["color"];
  normKey: keyof RulesConfig;
  unit: string;
  actual: number;
} {
  const realActual =
    typeof evt.actualValue === "number" && Number.isFinite(evt.actualValue)
      ? Math.round(evt.actualValue * 10) / 10
      : Math.round((evt.videoPositionSeconds ?? 0) * 10) / 10;

  switch (evt.eventType) {
    case "CleaningRequired":
      return {
        module: "tables",
        title: "Требуется уборка стола",
        type: "Уборка",
        icon: "table",
        color: "amber",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "CleaningStarted":
      return {
        module: "tables",
        title: "Начата уборка стола",
        type: "Уборка",
        icon: "table",
        color: "blue",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "CleaningCompleted":
      return {
        module: "tables",
        title: "Уборка стола завершена",
        type: "Готовность",
        icon: "table",
        color: "blue",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "CleaningConfirmed":
      return {
        module: "tables",
        title: "Готовность стола подтверждена",
        type: "Готовность",
        icon: "check",
        color: "blue",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "CleaningOverdue":
      return {
        module: "tables",
        title: "Просрочена уборка стола",
        type: "Просрочка уборки",
        icon: "alert",
        color: "red",
        normKey: "clean",
        unit: evt.unit ?? "мин",
        actual: realActual,
      };
    case "SlaOverdue":
      return {
        module: "service",
        title: "Превышено ожидание официанта",
        type: "Ожидание",
        icon: "service",
        color: "red",
        normKey: "approach",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "StaffApproached":
      return {
        module: "service",
        title: "Первый подход официанта к столу",
        type: "Подход",
        icon: "service",
        color: "blue",
        normKey: "approach",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "ServiceStarted":
      return {
        module: "service",
        title: "Начато ожидание обслуживания",
        type: "Посадка",
        icon: "service",
        color: "amber",
        normKey: "approach",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "PeopleArrived":
      return {
        module: "occupancy",
        title: "Гости сели за стол",
        type: "Посадка",
        icon: "users",
        color: "blue",
        normKey: "guests",
        unit: evt.unit ?? "гостей",
        actual: realActual,
      };
    case "OccupancyChanged":
      return {
        module: "occupancy",
        title: "Изменение посадки за столом",
        type: "Посадка",
        icon: "users",
        color: "blue",
        normKey: "guests",
        unit: evt.unit ?? "гостей",
        actual: realActual,
      };
    case "PeopleLeft":
      return {
        module: "occupancy",
        title: "Гости покинули стол",
        type: "Освобождение",
        icon: "users",
        color: "amber",
        normKey: "clean",
        unit: evt.unit ?? "гостей",
        actual: realActual,
      };
    case "ItemsPlaced":
      return {
        module: "tables",
        title: "На столе обнаружены личные вещи",
        type: "Личные вещи",
        icon: "table",
        color: "amber",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "ItemsRemoved":
      return {
        module: "tables",
        title: "Личные вещи убраны со стола",
        type: "Личные вещи",
        icon: "table",
        color: "blue",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "OrderOpened":
      return {
        module: "tables",
        title: "Открыт заказ",
        type: "Заказ",
        icon: "bell",
        color: "blue",
        normKey: "clean",
        unit: evt.unit ?? "шт",
        actual: realActual,
      };
    case "OrderPaid":
      return {
        module: "tables",
        title: "Заказ оплачен",
        type: "Заказ",
        icon: "bell",
        color: "blue",
        normKey: "clean",
        unit: evt.unit ?? "шт",
        actual: realActual,
      };
    case "OrderClosed":
      return {
        module: "tables",
        title: "Заказ закрыт",
        type: "Заказ",
        icon: "bell",
        color: "blue",
        normKey: "clean",
        unit: evt.unit ?? "шт",
        actual: realActual,
      };
    case "OrderCancelled":
      return {
        module: "tables",
        title: "Заказ отменён",
        type: "Заказ",
        icon: "alert",
        color: "amber",
        normKey: "clean",
        unit: evt.unit ?? "шт",
        actual: realActual,
      };
    case "OrderTransferred":
      return {
        module: "tables",
        title: "Заказ перенесён на другой стол",
        type: "Заказ",
        icon: "bell",
        color: "blue",
        normKey: "clean",
        unit: evt.unit ?? "шт",
        actual: realActual,
      };
    case "FreshnessChanged":
      return {
        module: "tables",
        title: "Изменение актуальности видеоданных",
        type: "Актуальность данных",
        icon: "camera",
        color: "amber",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "PostUnattended":
      return {
        module: "service",
        title: "Пост персонала без сотрудника",
        type: "Пост персонала",
        icon: "shield",
        color: "red",
        normKey: "off",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "BreakExceeded":
      return {
        module: "service",
        title: "Превышен перерыв персонала",
        type: "Перерыв",
        icon: "clock",
        color: "amber",
        normKey: "break",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "PhoneUsageDetected":
      return {
        module: "service",
        title: "Телефон на стационарном посту",
        type: "Телефон на посту",
        icon: "alert",
        color: "red",
        normKey: "phone",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    case "CameraQualityAlert":
      return {
        module: "tables",
        title: "Проблема качества / видимости камеры",
        type: "Качество камеры",
        icon: "camera",
        color: "red",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
    default:
      return {
        module: "tables",
        title: "Системное событие",
        type: "Событие",
        icon: "bell",
        color: "amber",
        normKey: "clean",
        unit: evt.unit ?? "сек",
        actual: realActual,
      };
  }
}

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

export function aggregateHourlyOccupancy(
  byVenue: Partial<Record<VenueId, HourlyOccupancyPoint[]>>,
  scope: VenueScope
): HourlyOccupancyPoint[] {
  const venueIds: VenueId[] = scope === "all" ? ["pat", "pok"] : [scope];
  const lists = venueIds
    .map((id) => byVenue[id] ?? [])
    .filter((arr) => arr.length > 0);
  if (lists.length === 0) return [];
  if (lists.length === 1) return lists[0];

  const byHour = new Map<number, HourlyOccupancyPoint[]>();
  for (const list of lists) {
    for (const pt of list) {
      const arr = byHour.get(pt.hour) ?? [];
      arr.push(pt);
      byHour.set(pt.hour, arr);
    }
  }
  return Array.from(byHour.entries())
    .sort(([a], [b]) => a - b)
    .map(([hour, pts]) => {
      const hasData = pts.some((p) => p.hasData);
      const active = pts.filter((p) => p.hasData);
      const avgGuests = Math.round(active.reduce((s, p) => s + p.avgGuests, 0) * 10) / 10;
      const maxGuests = active.reduce((s, p) => s + p.maxGuests, 0);
      const samplesCount = active.reduce((s, p) => s + p.samplesCount, 0);
      const occupancyPct = active.length
        ? Math.round(active.reduce((s, p) => s + p.occupancyPct, 0) / active.length)
        : 0;
      return {
        hour,
        label: `${String(hour).padStart(2, "0")}:00`,
        avgGuests,
        maxGuests,
        occupancyPct,
        samplesCount,
        hasData,
      };
    });
}

export function buildLoopedWeekFromTimeline(
  timeline: StaticTimelinePoint[],
  totalCapacity: number,
  endDateIso?: string | null,
  startDateIso?: string | null
): {
  hourlyOccupancy: HourlyOccupancyPoint[];
  heatmap: DailyHourlyRow[];
} {
  if (timeline.length === 0) {
    return { hourlyOccupancy: [], heatmap: [] };
  }
  const cap = Math.max(1, totalCapacity);
  const endDate = endDateIso ? new Date(`${endDateIso}T12:00:00`) : new Date();
  const ruDays = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
  const byHourAgg = new Map<number, { sumAvg: number; maxGuests: number; cnt: number }>();
  const heatmap: DailyHourlyRow[] = [];

  const startDate = startDateIso ? new Date(`${startDateIso}T12:00:00`) : new Date(endDate);
  const firstDate = startDate.getTime() <= endDate.getTime() ? startDate : endDate;
  const dayCount = Math.max(1, Math.floor((endDate.getTime() - firstDate.getTime()) / 86400000) + 1);
  for (let offsetDay = 0; offsetDay < dayCount; offsetDay++) {
    const d = new Date(firstDate);
    d.setDate(d.getDate() + offsetDay);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const dayLabel = `${ruDays[d.getDay()]} · ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}`;
    const daySeed = Math.floor(d.getTime() / 86400000);
    const hours: HourlyOccupancyPoint[] = [];

    for (let hour = 10; hour <= 22; hour++) {
      const isPeak = (hour >= 12 && hour <= 14) || (hour >= 18 && hour <= 21);
      const startIdx = isPeak
        ? Math.min(timeline.length - 1, Math.floor(timeline.length * 0.35) + ((daySeed + hour) % Math.max(1, Math.floor(timeline.length / 4))))
        : Math.abs(daySeed * 5 + hour * 3) % timeline.length;
      const samples = 10;
      const stride = Math.max(1, Math.floor(timeline.length / samples));
      let sumG = 0;
      let maxG = 0;
      for (let s = 0; s < samples; s++) {
        const pt = timeline[(startIdx + s * stride) % timeline.length];
        const g = Math.min(cap, pt.seated_guests) + (pt.standing_guests ?? 0);
        sumG += g;
        if (g > maxG) maxG = g;
      }
      const avgG = Math.round((sumG / samples) * 10) / 10;
      const pct = Math.min(100, Math.round((maxG / cap) * 100));
      hours.push({
        hour,
        label: `${String(hour).padStart(2, "0")}:00`,
        avgGuests: avgG,
        maxGuests: maxG,
        occupancyPct: pct,
        samplesCount: samples,
        hasData: true,
      });

      const cur = byHourAgg.get(hour) ?? { sumAvg: 0, maxGuests: 0, cnt: 0 };
      cur.sumAvg += avgG;
      cur.maxGuests = Math.max(cur.maxGuests, maxG);
      cur.cnt += 1;
      byHourAgg.set(hour, cur);
    }

    heatmap.push({ date: iso, dayLabel, totalCapacity: cap, hours });
  }

  const hourlyOccupancy: HourlyOccupancyPoint[] = [];
  for (let hour = 10; hour <= 22; hour++) {
    const agg = byHourAgg.get(hour);
    const avgGuests = agg && agg.cnt > 0 ? Math.round((agg.sumAvg / agg.cnt) * 10) / 10 : 0;
    const maxGuests = agg ? agg.maxGuests : 0;
    hourlyOccupancy.push({
      hour,
      label: `${String(hour).padStart(2, "0")}:00`,
      avgGuests,
      maxGuests,
      occupancyPct: Math.min(100, Math.round((avgGuests / cap) * 100)),
      samplesCount: agg ? agg.cnt * 10 : 0,
      hasData: true,
    });
  }

  return { hourlyOccupancy, heatmap };
}

export function mapOverviewToFrontendState(
  overview: BackendOverviewDto,
  rules: RulesConfig,
  timelines?: Partial<Record<VenueId, StaticTimelinePoint[]>>,
  staticMode = false,
  anchorEndDate?: string | null,
  anchorStartDate?: string | null
): {
  venues: Venue[];
  cameras: Camera[];
  scenariosByVenue: Record<VenueId, VideoScenario>;
  allTables: TableEntity[];
  allEvents: OperationalEvent[];
  hourlyOccupancyByVenue: Record<VenueId, HourlyOccupancyPoint[]>;
  heatmapByVenue: Record<VenueId, DailyHourlyRow[]>;
  summaryByVenue: Record<VenueId, VenueMetricsSummary>;
  sessionsByVenue: Record<VenueId, OccupancySessionItem[]>;
  staffPosts: StaffPostSummary[];
} {
  const venues: Venue[] = overview.venues.map((v) => ({
    id: v.id,
    name: v.name,
    address: v.address,
    scenarioId: v.scenarioId,
  }));

  const cameras: Camera[] = overview.venues.flatMap((v) => {
    const camList = v.cameras && v.cameras.length > 0 ? v.cameras : [v.camera];
    const tableZones = v.zones.filter((z) => (z.zoneType ?? "table") === "table");
    const zoneDesc =
      tableZones.length > 0
        ? `Столов: ${tableZones.length} · ${tableZones.reduce((s, z) => s + z.capacity, 0)} мест`
        : "Зоны не размечены";
    return camList.map((cam) => ({
      id: cam.id,
      venueId: v.id,
      name: cam.name,
      code: cam.code,
      modules: ["tables", "service", "occupancy"] as ModuleId[],
      zone: zoneDesc,
      scenarioId: v.scenarioId,
      sourceType: cam.sourceType ?? "mp4",
      streamUrl: cam.streamUrl ?? "",
      status: cam.status,
      videoFilename: cam.videoFilename,
      zonesCount: v.zones.length,
      videoTime: cam.videoTime,
      durationSeconds: cam.durationSeconds,
      error: cam.error,
      dataFreshness: cam.dataFreshness ?? "NoData",
      qualityStatus: cam.qualityStatus ?? "unknown",
      qualityIssues: cam.qualityIssues ?? [],
    }));
  });

  const scenariosByVenue = {} as Record<VenueId, VideoScenario>;
  const hourlyOccupancyByVenue = {} as Record<VenueId, HourlyOccupancyPoint[]>;
  const heatmapByVenue = {} as Record<VenueId, DailyHourlyRow[]>;
  const summaryByVenue = {} as Record<VenueId, VenueMetricsSummary>;
  const sessionsByVenue = {} as Record<VenueId, OccupancySessionItem[]>;
  const allTables: TableEntity[] = [];
  const allEvents: OperationalEvent[] = [];
  const staffPosts: StaffPostSummary[] = [];

  for (const v of overview.venues) {
    const tableZonesOnlyAll = v.zones.filter((z) => (z.zoneType ?? "table") === "table");
    const totalSeatsVenue = Math.max(1, tableZonesOnlyAll.reduce((s, z) => s + z.capacity, 0));
    const isLive = !staticMode && v.camera.status === "running";
    const venueTimeline = !isLive ? (timelines?.[v.id] ?? []) : [];

    if ((staticMode || !(v.hourlyOccupancy && v.hourlyOccupancy.length > 0)) && venueTimeline.length > 0) {
      const projected = buildLoopedWeekFromTimeline(
        venueTimeline,
        totalSeatsVenue,
        anchorEndDate ?? overview.periodRange?.to,
        anchorStartDate ?? overview.periodRange?.from
      );
      hourlyOccupancyByVenue[v.id] = projected.hourlyOccupancy;
      heatmapByVenue[v.id] = projected.heatmap;
    } else {
      hourlyOccupancyByVenue[v.id] = v.hourlyOccupancy ?? [];
      heatmapByVenue[v.id] = v.dailyHourlyHeatmap ?? [];
    }
    const baseSummary = v.metricsSummary ?? EMPTY_SUMMARY;
    const periodDays = staticMode && anchorStartDate && anchorEndDate
      ? Math.max(1, Math.floor((new Date(`${anchorEndDate}T12:00:00`).getTime() - new Date(`${anchorStartDate}T12:00:00`).getTime()) / 86400000) + 1)
      : 1;
    const scalePeriodCount = (value: number) => Math.round(value * periodDays);
    const hourlyMax = Math.max(0, ...hourlyOccupancyByVenue[v.id].map((h) => h.maxGuests));
    summaryByVenue[v.id] = {
      ...baseSummary,
      totalVisits: staticMode ? scalePeriodCount(baseSummary.totalVisits) : baseSummary.totalVisits,
      completedVisits: staticMode ? scalePeriodCount(baseSummary.completedVisits) : baseSummary.completedVisits,
      totalApproaches: staticMode ? scalePeriodCount(baseSummary.totalApproaches) : baseSummary.totalApproaches,
      slaViolationsCount: staticMode ? scalePeriodCount(baseSummary.slaViolationsCount) : baseSummary.slaViolationsCount,
      peakGuests: staticMode ? hourlyMax : Math.max(baseSummary.peakGuests, hourlyMax),
    };
    sessionsByVenue[v.id] = v.occupancySessions ?? [];

    const pickTimelinePoint = (timeSeconds: number): StaticTimelinePoint | undefined => {
      if (venueTimeline.length === 0) return undefined;
      let chosen = venueTimeline[0];
      for (const pt of venueTimeline) {
        if (pt.time <= timeSeconds + 0.05) {
          chosen = pt;
        } else {
          break;
        }
      }
      return chosen;
    };

    const stateMap = new Map<string, BackendTableSessionStateDto>(
      v.tableStates.map((s) => [s.tableId, s])
    );
    const sessionMap = new Map<string, BackendOccupancySessionDto>();
    for (const sess of v.occupancySessions) {
      if (!sessionMap.has(sess.tableId)) sessionMap.set(sess.tableId, sess);
    }

    const visibleEvents = v.events.filter(
      (evt) =>
        !(
          evt.eventType === "StaffApproached" &&
          (evt.unit === "подход" || evt.description.includes("#"))
        )
    );

    const eventsByTable = new Map<string, BackendTableEventDto[]>();
    for (const evt of visibleEvents) {
      const arr = eventsByTable.get(evt.tableId) ?? [];
      arr.push(evt);
      eventsByTable.set(evt.tableId, arr);
    }

    const tableZonesOnly = v.zones.filter((z) => (z.zoneType ?? "table") === "table");
    const buildTablesForSnapshot = (
      snapTables: BackendLiveTableStatusDto[] | undefined,
      atTime: number | null
    ): TableEntity[] => {
      const evalLiveMap = new Map<string, BackendLiveTableStatusDto>(
        (snapTables ?? []).map((t) => [t.name, t])
      );
      return tableZonesOnly.map((zone, idx) => {
        const live = evalLiveMap.get(zone.name);
        const persisted = live ? undefined : stateMap.get(zone.name);
        const sess = sessionMap.get(zone.name);
        const state = mapPhysicalState(live, persisted);
        const guests = live ? live.count : persisted?.peopleCount ?? 0;
        const occSec =
          live?.occupancy_seconds ??
          (sess ? Math.max(0, (sess.endedAt ?? v.camera.videoTime) - sess.startedAt) : null);
        const waitSec = live?.waiting_seconds ?? 0;
        const firstContactSec = live?.first_contact_seconds ?? sess?.firstContactAt ?? null;
        const elapsedSec =
          state === "dirty"
            ? Math.max(live?.needs_cleaning_seconds ?? 0, live?.cleaning_seconds ?? 0)
            : (occSec ?? waitSec);

        const rawTableEvents = eventsByTable.get(zone.name) ?? [];
        const filteredTableEvents =
          atTime !== null
            ? rawTableEvents.filter((e) => (e.videoPositionSeconds ?? 0) <= atTime + 0.05)
            : rawTableEvents;
        const timeline: TableTimelineStep[] =
          filteredTableEvents.length > 0
            ? filteredTableEvents.slice(0, 8).map((e) => ({
                timeLabel: new Date(e.timestamp).toLocaleTimeString("ru-RU", {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
                title: mapEventMeta(e).title,
                detail: localizeEventDescription(e.description),
                seekSeconds: e.videoPositionSeconds ?? undefined,
              }))
            : [
                {
                  timeLabel: formatVideoSeconds(atTime ?? v.camera.videoTime),
                  title:
                    state === "occupied"
                      ? "Стол занят гостями"
                      : state === "dirty"
                        ? "Требуется уборка"
                        : "Стол готов к посадке",
                  detail: isLive
                    ? "Данные поступают в реальном времени от CV-аналитики"
                    : staticMode
                      ? "Предрасчитанный кадр CV-пайплайна"
                      : "Нажмите «Запустить наблюдение» для старта CV-пайплайна",
                  seekSeconds: atTime ?? v.camera.videoTime,
                },
              ];

        return {
          id: parseTableNumber(zone.name, idx),
          code: zone.name,
          venue: v.id,
          camera: v.camera.id,
          sessionId: v.camera.sessionId,
          state,
          guests,
          capacity: zone.capacity,
          elapsedMinutes: Math.max(0, Math.round((elapsedSec / 60) * 10) / 10),
          approachMinutes:
            firstContactSec !== null ? Math.round((firstContactSec / 60) * 10) / 10 : null,
          foodMinutes: 0,
          billMinutes: 0,
          dishesDetected: live?.dishes_detected ?? false,
          hasBelongings: Boolean(live?.has_belongings ?? persisted?.hasBelongings),
          staffAtTable: live?.staff_at_table ?? false,
          staffVisitsCount: live?.staff_visits_count ?? sess?.staffVisitsCount ?? 0,
          waitingSeconds: waitSec,
          occupancySeconds: occSec,
          firstContactSeconds: firstContactSec,
          videoFreshness: persisted?.videoFreshness,
          ordersFreshness: persisted?.ordersFreshness,
          timeline,
        };
      });
    };

    const initialTimelineSnap =
      !isLive && venueTimeline.length > 0 ? venueTimeline[venueTimeline.length - 1] : undefined;
    const tables = buildTablesForSnapshot(
      isLive ? (v.camera.latestStatus?.tables ?? []) : initialTimelineSnap?.tables,
      null
    );

    allTables.push(...tables);

    const livePosts = isLive ? (v.camera.latestStatus?.staff_posts ?? []) : [];
    const livePostMap = new Map(livePosts.map((p) => [p.zoneName, p]));
    const snapshotPosts = !isLive ? (venueTimeline[venueTimeline.length - 1]?.staff_posts ?? []) : [];
    const snapshotPostMap = new Map(snapshotPosts.map((p) => [p.zoneName, p]));
    const dbPosts = v.staffPosts ?? [];
    const dbPostMap = new Map(dbPosts.map((p) => [p.zoneName, p]));
    const postZones = v.zones.filter(
      (z) => z.zoneType === "staff_post" || z.zoneType === "rest_zone"
    );
    const seenPostNames = new Set<string>();
    for (const pz of postZones) {
      seenPostNames.add(pz.name);
      const lp = livePostMap.get(pz.name);
      const tp = snapshotPostMap.get(pz.name);
      const dp = dbPostMap.get(pz.name);
      const src = lp ?? tp ?? dp;
      staffPosts.push({
        venue: v.id,
        sessionId: v.camera.sessionId,
        zoneName: pz.name,
        zoneType: pz.zoneType === "rest_zone" ? "rest_zone" : "staff_post",
        role: src?.role ?? pz.role ?? (pz.zoneType === "rest_zone" ? "Персонал" : "Пост"),
        presentNow: src?.presentNow ?? false,
        presencePct: src?.presencePct ?? 0,
        presentSeconds: src?.presentSeconds ?? 0,
        absentSeconds: src?.absentSeconds ?? 0,
        phoneSeconds: src?.phoneSeconds ?? 0,
        phoneIncidents: src?.phoneIncidents ?? 0,
        incidentsCount: src?.incidentsCount ?? 0,
      });
    }
    for (const dp of dbPosts) {
      if (seenPostNames.has(dp.zoneName)) continue;
      staffPosts.push({
        venue: v.id,
        sessionId: dp.sessionId,
        zoneName: dp.zoneName,
        zoneType: dp.zoneType === "rest_zone" ? "rest_zone" : "staff_post",
        role: dp.role,
        presentNow: dp.presentNow,
        presencePct: dp.presencePct,
        presentSeconds: dp.presentSeconds,
        absentSeconds: dp.absentSeconds,
        phoneSeconds: dp.phoneSeconds,
        phoneIncidents: dp.phoneIncidents,
        incidentsCount: dp.incidentsCount,
      });
    }

    const scenarioEvents: VideoScenarioEvent[] = visibleEvents.map((e) => {
      const meta = mapEventMeta(e);
      return {
        id: e.id,
        timeSeconds: e.videoPositionSeconds ?? 0,
        timeLabel: new Date(e.timestamp).toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        module: meta.module,
        title: meta.title,
        subject: formatEventSubject(e.eventType, e.tableId),
        tableCode: e.tableId,
        person: "Видеоаналитика",
        actual: meta.actual,
        normKey: meta.normKey,
        unit: meta.unit as VideoScenarioEvent["unit"],
        type: meta.type,
        icon: meta.icon,
        color: meta.color,
        description: localizeEventDescription(e.description),
        clipUrl: e.clipUrl ?? null,
      };
    });

    const datesForEvents: string[] = [];
    if (staticMode && anchorStartDate && anchorEndDate) {
      const start = new Date(`${anchorStartDate}T12:00:00`);
      const end = new Date(`${anchorEndDate}T12:00:00`);
      for (const date = new Date(start); date <= end; date.setDate(date.getDate() + 1)) {
        datesForEvents.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
      }
    }
    const periodEvents = staticMode && datesForEvents.length > 0
      ? datesForEvents.flatMap((date) => visibleEvents.map((event, eventIndex) => ({ event, date, eventIndex })))
      : visibleEvents.map((event, eventIndex) => ({ event, date: null as string | null, eventIndex }));
    periodEvents.forEach(({ event: rawEvt, date, eventIndex }) => {
      const ev = scenarioEvents[eventIndex];
      const normRaw = rules[ev.normKey];
      const normValue =
        ev.unit === "сек" && (ev.normKey === "approach" || ev.normKey === "clean")
          ? normRaw * 60
          : normRaw;
      const eventDateLabel =
        date
          ? new Date(`${date}T12:00:00`).toLocaleDateString("ru-RU")
          : new Date(rawEvt.timestamp).toLocaleDateString("ru-RU");
      allEvents.push({
        id: date && date !== rawEvt.timestamp.slice(0, 10) ? `${ev.id}:${date}` : ev.id,
        eventCode: rawEvt.eventType,
        key: ev.normKey,
        time: ev.timeLabel,
        date: eventDateLabel,
        venue: v.id,
        camera: v.camera.id,
        module: ev.module,
        title: ev.title,
        subject: ev.subject,
        tableCode: ev.tableCode,
        person: ev.person,
        actual: ev.actual,
        norm: normValue,
        unitLabel: ev.unit,
        type: ev.type,
        icon: ev.icon,
        color: ev.color,
        description: ev.description,
        seekSeconds: ev.timeSeconds,
        clipUrl: rawEvt.clipUrl ?? null,
      });
    });

    const totalSeats = tableZonesOnly.reduce((s, z) => s + z.capacity, 0);
    const seatedGuests = isLive
      ? (v.camera.latestStatus?.seated_guests ?? tables.reduce((s, t) => s + t.guests, 0))
      : tables.reduce((s, t) => s + t.guests, 0);
    const standingGuests = isLive ? (v.camera.latestStatus?.standing_guests ?? 0) : 0;
    const totalGuests = seatedGuests + standingGuests;
    const staffAtTables = isLive
      ? (v.camera.latestStatus?.staff_at_tables ?? tables.filter((t) => t.staffAtTable).length)
      : tables.filter((t) => t.staffAtTable).length;
    const summaryApproachSec = v.metricsSummary?.avgFirstContactSeconds ?? null;
    const approachSamples = tables
      .map((t) => t.firstContactSeconds)
      .filter((x): x is number => x !== null);
    const avgApproachMinutes =
      summaryApproachSec !== null
        ? Math.round((summaryApproachSec / 60) * 10) / 10
        : approachSamples.length > 0
          ? Math.round(
              (approachSamples.reduce((a, b) => a + b, 0) / approachSamples.length / 60) * 10
            ) / 10
          : 0;
    const summaryCleanSec = v.metricsSummary?.avgCleaningSeconds ?? null;
    const cleanSamples = v.occupancySessions
      .map((s) => s.cleaningDurationSeconds)
      .filter((x): x is number => x !== null);
    const avgCleaningMinutes =
      summaryCleanSec !== null
        ? Math.round((summaryCleanSec / 60) * 10) / 10
        : cleanSamples.length > 0
          ? Math.round((cleanSamples.reduce((a, b) => a + b, 0) / cleanSamples.length / 60) * 10) /
            10
          : 0;

    const staticSourceFile =
      v.id === "pat" ? "sample_video_1.mp4" : "cctv_restaurant_demo.mp4";
    const staticProcessedFile =
      v.id === "pat"
        ? "sample_video_1_processed.mp4"
        : "cctv_restaurant_demo_processed.mp4";
    const staticPreviewFile =
      v.id === "pat"
        ? "sample_video_1_preview.mp4"
        : "cctv_restaurant_demo_preview.mp4";
    const staticSourceUrl = `${import.meta.env.BASE_URL}demo/${staticSourceFile}`;
    const staticProcessedUrl = `${import.meta.env.BASE_URL}demo/${staticProcessedFile}`;
    const staticPreviewUrl = `${import.meta.env.BASE_URL}demo/${staticPreviewFile}`;

    const venueStaffPosts = staffPosts.filter((p) => p.venue === v.id);

    scenariosByVenue[v.id] = {
      id: v.scenarioId,
      venueId: v.id,
      cameraId: v.camera.id,
      title: `${v.camera.name} · ${v.name}`,
      subtitle: `${v.camera.videoFilename} · ${v.zones.length} зон`,
      durationSeconds: v.camera.durationSeconds || 45,
      defaultPreviewSeconds:
        staticMode && v.camera.durationSeconds
          ? Math.min(18, Math.max(0, v.camera.durationSeconds * 0.4))
          : v.camera.videoTime || 0,
      sourceUrl: staticMode ? staticSourceUrl : getCameraVideoUrl(v.id, v.camera.id),
      processedUrl: staticProcessedUrl,
      previewUrl: staticPreviewUrl,
      streamUrl: staticMode ? "" : getCameraStreamUrl(v.id, v.camera.id, "video"),
      cameraStatus: v.camera.status,
      zonesCount: v.zones.length,
      videoTime: v.camera.videoTime,
      cameraError: v.camera.error,
      dataFreshness: v.camera.dataFreshness ?? "NoData",
      qualityStatus: v.camera.qualityStatus ?? "unknown",
      qualityIssues: v.camera.qualityIssues ?? [],
      posterUrl:
        v.id === "pat"
          ? `${import.meta.env.BASE_URL}demo/sample_video_1_poster.jpg`
          : `${import.meta.env.BASE_URL}demo/cctv_restaurant_demo_poster.jpg`,
      totalSeats,
      evaluateAt: (timeSeconds) => {
        if (!isLive && venueTimeline.length > 0) {
          const snap = pickTimelinePoint(timeSeconds);
          if (snap) {
            const evalTables = buildTablesForSnapshot(snap.tables, timeSeconds);
            const evalEvents = scenarioEvents.filter(
              (ev) => ev.timeSeconds <= timeSeconds + 0.05
            );
            const snapPosts = snap.staff_posts ?? [];
            const evalStaffPosts: StaffPostSummary[] =
              snapPosts.length > 0
                ? snapPosts.map((sp) => ({
                    venue: v.id,
                    sessionId: v.camera.sessionId,
                    zoneName: sp.zoneName,
                    zoneType: sp.zoneType === "rest_zone" ? "rest_zone" : "staff_post",
                    role: sp.role,
                    presentNow: sp.presentNow,
                    presencePct: sp.presencePct,
                    presentSeconds: sp.presentSeconds,
                    absentSeconds: sp.absentSeconds,
                    phoneSeconds: sp.phoneSeconds,
                    phoneIncidents: sp.phoneIncidents,
                    incidentsCount: sp.incidentsCount,
                  }))
                : venueStaffPosts;
            return {
              tables: evalTables,
              seatedGuests: snap.seated_guests,
              standingGuests: snap.standing_guests,
              totalGuests: snap.total_guests,
              staffAtTables: snap.staff_at_tables,
              avgApproachMinutes,
              avgCleaningMinutes,
              events: evalEvents,
              staffPosts: evalStaffPosts,
            };
          }
        }
        return {
          tables,
          seatedGuests,
          standingGuests,
          totalGuests,
          staffAtTables,
          avgApproachMinutes,
          avgCleaningMinutes,
          events: scenarioEvents,
          staffPosts: venueStaffPosts,
        };
      },
    };
  }

  return {
    venues,
    cameras,
    scenariosByVenue,
    allTables,
    allEvents,
    hourlyOccupancyByVenue,
    heatmapByVenue,
    summaryByVenue,
    sessionsByVenue,
    staffPosts,
  };
}
