import type {
  Camera,
  CameraStatus,
  DailyHourlyRow,
  EventReview,
  HourlyOccupancyPoint,
  ModuleId,
  OccupancySessionItem,
  OperationalEvent,
  PeriodPreset,
  PhysicalTableState,
  RulesConfig,
  SavedPlan,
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
      staff_at_tables: number;
      alerts_count: number;
      video_time: number;
      tables: BackendLiveTableStatusDto[];
    } | null;
  };
  zones: TableZoneDto[];
  tableStates: BackendTableSessionStateDto[];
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

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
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
  return requestJson<TableZoneDto[]>(`/api/tables/zones?restaurantId=${encodeURIComponent(venueId)}`);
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
    if (live.count > 0 || live.state === "occupied") {
      return "occupied";
    }
    return "ready";
  }
  if (persisted) {
    if (persisted.cleaningStatus === "NeedsCleaning") return "dirty";
    if (persisted.isOccupied || persisted.peopleCount > 0) return "occupied";
  }
  return "ready";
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
    case "StaffApproached": {
      const isVisitCount = evt.unit === "подход" || evt.description.includes("#");
      return {
        module: "service",
        title: isVisitCount ? "Повторный подход официанта" : "Первый подход официанта к столу",
        type: "Подход",
        icon: "service",
        color: "blue",
        normKey: "approach",
        unit: evt.unit ?? (isVisitCount ? "подход" : "сек"),
        actual: realActual,
      };
    }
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
    default:
      return {
        module: "tables",
        title: evt.eventType,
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

export function mapOverviewToFrontendState(
  overview: BackendOverviewDto,
  rules: RulesConfig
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
} {
  const venues: Venue[] = overview.venues.map((v) => ({
    id: v.id,
    name: v.name,
    address: v.address,
    scenarioId: v.scenarioId,
  }));

  const cameras: Camera[] = overview.venues.map((v) => ({
    id: v.camera.id,
    venueId: v.id,
    name: v.camera.name,
    code: v.camera.code,
    modules: ["tables", "service", "occupancy"],
    zone:
      v.zones.length > 0
        ? `Столов: ${v.zones.length} · ${v.zones.reduce((s, z) => s + z.capacity, 0)} мест`
        : "Зоны не размечены",
    scenarioId: v.scenarioId,
    status: v.camera.status,
    videoFilename: v.camera.videoFilename,
    zonesCount: v.zones.length,
    videoTime: v.camera.videoTime,
    durationSeconds: v.camera.durationSeconds,
    error: v.camera.error,
  }));

  const scenariosByVenue = {} as Record<VenueId, VideoScenario>;
  const hourlyOccupancyByVenue = {} as Record<VenueId, HourlyOccupancyPoint[]>;
  const heatmapByVenue = {} as Record<VenueId, DailyHourlyRow[]>;
  const summaryByVenue = {} as Record<VenueId, VenueMetricsSummary>;
  const sessionsByVenue = {} as Record<VenueId, OccupancySessionItem[]>;
  const allTables: TableEntity[] = [];
  const allEvents: OperationalEvent[] = [];

  for (const v of overview.venues) {
    hourlyOccupancyByVenue[v.id] = v.hourlyOccupancy ?? [];
    heatmapByVenue[v.id] = v.dailyHourlyHeatmap ?? [];
    summaryByVenue[v.id] = v.metricsSummary ?? EMPTY_SUMMARY;
    sessionsByVenue[v.id] = v.occupancySessions ?? [];

    const isLive = v.camera.status === "running";
    const liveMap = new Map<string, BackendLiveTableStatusDto>(
      isLive ? (v.camera.latestStatus?.tables ?? []).map((t) => [t.name, t]) : []
    );
    const stateMap = new Map<string, BackendTableSessionStateDto>(
      v.tableStates.map((s) => [s.tableId, s])
    );
    const sessionMap = new Map<string, BackendOccupancySessionDto>();
    for (const sess of v.occupancySessions) {
      if (!sessionMap.has(sess.tableId)) sessionMap.set(sess.tableId, sess);
    }

    const eventsByTable = new Map<string, BackendTableEventDto[]>();
    for (const evt of v.events) {
      const arr = eventsByTable.get(evt.tableId) ?? [];
      arr.push(evt);
      eventsByTable.set(evt.tableId, arr);
    }

    const tables: TableEntity[] = v.zones.map((zone, idx) => {
      const live = liveMap.get(zone.name);
      const persisted = stateMap.get(zone.name);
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

      const tableEvents = eventsByTable.get(zone.name) ?? [];
      const timeline: TableTimelineStep[] =
        tableEvents.length > 0
          ? tableEvents.slice(0, 8).map((e) => ({
              timeLabel: new Date(e.timestamp).toLocaleTimeString("ru-RU", {
                hour: "2-digit",
                minute: "2-digit",
              }),
              title: mapEventMeta(e).title,
              detail: e.description,
              seekSeconds: e.videoPositionSeconds ?? undefined,
            }))
          : [
              {
                timeLabel: formatVideoSeconds(v.camera.videoTime),
                title:
                  state === "occupied"
                    ? "Стол занят гостями"
                    : state === "dirty"
                      ? "Требуется уборка"
                      : "Стол готов к посадке",
                detail:
                  v.camera.status === "running"
                    ? "Данные поступают в реальном времени от CV-аналитики"
                    : "Нажмите «Запустить наблюдение» для старта CV-пайплайна",
                seekSeconds: v.camera.videoTime,
              },
            ];

      return {
        id: parseTableNumber(zone.name, idx),
        code: zone.name,
        venue: v.id,
        camera: v.camera.id,
        state,
        guests,
        capacity: zone.capacity,
        elapsedMinutes: Math.max(0, Math.round((elapsedSec / 60) * 10) / 10),
        approachMinutes:
          firstContactSec !== null ? Math.round((firstContactSec / 60) * 10) / 10 : null,
        foodMinutes: 0,
        billMinutes: 0,
        dishesDetected: live?.dishes_detected ?? false,
        staffAtTable: live?.staff_at_table ?? false,
        staffVisitsCount: live?.staff_visits_count ?? sess?.staffVisitsCount ?? 0,
        waitingSeconds: waitSec,
        occupancySeconds: occSec,
        firstContactSeconds: firstContactSec,
        timeline,
      };
    });

    allTables.push(...tables);

    const scenarioEvents: VideoScenarioEvent[] = v.events.map((e) => {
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
        subject: `Стол ${e.tableId}`,
        tableCode: e.tableId,
        person: "CV-аналитика",
        actual: meta.actual,
        normKey: meta.normKey,
        unit: meta.unit as VideoScenarioEvent["unit"],
        type: meta.type,
        icon: meta.icon,
        color: meta.color,
        description: e.description,
      };
    });

    v.events.forEach((rawEvt, idx) => {
      const ev = scenarioEvents[idx];
      const normRaw = rules[ev.normKey];
      const normValue =
        ev.unit === "сек" && (ev.normKey === "approach" || ev.normKey === "clean")
          ? normRaw * 60
          : normRaw;
      allEvents.push({
        id: ev.id,
        key: ev.normKey,
        time: ev.timeLabel,
        date: new Date(rawEvt.timestamp).toLocaleDateString("ru-RU"),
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
      });
    });

    const totalSeats = v.zones.reduce((s, z) => s + z.capacity, 0);
    const seatedGuests = isLive
      ? (v.camera.latestStatus?.seated_guests ?? tables.reduce((s, t) => s + t.guests, 0))
      : tables.reduce((s, t) => s + t.guests, 0);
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

    scenariosByVenue[v.id] = {
      id: v.scenarioId,
      venueId: v.id,
      cameraId: v.camera.id,
      title: `${v.camera.name} · ${v.name}`,
      subtitle: `${v.camera.videoFilename} · ${v.zones.length} зон`,
      durationSeconds: v.camera.durationSeconds || 45,
      defaultPreviewSeconds: v.camera.videoTime || 0,
      sourceUrl: getCameraVideoUrl(v.id, v.camera.id),
      processedUrl: getCameraVideoUrl(v.id, v.camera.id),
      streamUrl: getCameraStreamUrl(v.id, v.camera.id, "video"),
      cameraStatus: v.camera.status,
      zonesCount: v.zones.length,
      videoTime: v.camera.videoTime,
      cameraError: v.camera.error,
      posterUrl:
        v.id === "pat"
          ? `${import.meta.env.BASE_URL}demo/waiter_table_lifecycle_poster.jpg`
          : `${import.meta.env.BASE_URL}demo/cctv_restaurant_demo_poster.jpg`,
      totalSeats,
      evaluateAt: () => ({
        tables,
        seatedGuests,
        staffAtTables,
        avgApproachMinutes,
        avgCleaningMinutes,
        events: scenarioEvents,
      }),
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
  };
}
