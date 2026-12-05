import type {
  Camera,
  CameraStatus,
  EventReview,
  ModuleId,
  OperationalEvent,
  PhysicalTableState,
  RulesConfig,
  SavedPlan,
  TableEntity,
  TablePointDto,
  TableTimelineStep,
  TableZoneDto,
  Venue,
  VenueId,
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
}

export interface BackendOverviewDto {
  venues: BackendVenueOverviewDto[];
  rules: RulesConfig;
  reviews: Record<string, EventReview>;
  plans: SavedPlan[];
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

export async function fetchPlatformOverview(): Promise<BackendOverviewDto> {
  return requestJson<BackendOverviewDto>("/api/platform/overview");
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
  unit: "мин" | "сек" | "гостей";
  actual: number;
} {
  switch (evt.eventType) {
    case "CleaningRequired":
      return {
        module: "tables",
        title: "Требуется уборка стола",
        type: "Уборка",
        icon: "table",
        color: "amber",
        normKey: "clean",
        unit: "мин",
        actual: 1,
      };
    case "CleaningStarted":
      return {
        module: "tables",
        title: "Начата уборка стола",
        type: "Уборка",
        icon: "table",
        color: "blue",
        normKey: "clean",
        unit: "мин",
        actual: 1,
      };
    case "CleaningCompleted":
      return {
        module: "tables",
        title: "Уборка стола завершена",
        type: "Готовность",
        icon: "table",
        color: "blue",
        normKey: "clean",
        unit: "мин",
        actual: 0,
      };
    case "SlaOverdue":
      return {
        module: "service",
        title: "Превышено ожидание официанта",
        type: "Ожидание",
        icon: "service",
        color: "red",
        normKey: "approach",
        unit: "мин",
        actual: 5,
      };
    case "StaffApproached":
      return {
        module: "service",
        title: "Подход официанта к столу",
        type: "Подход",
        icon: "staff",
        color: "blue",
        normKey: "approach",
        unit: "мин",
        actual: 1,
      };
    case "ServiceStarted":
      return {
        module: "service",
        title: "Начато ожидание обслуживания",
        type: "Посадка",
        icon: "service",
        color: "amber",
        normKey: "approach",
        unit: "сек",
        actual: Math.round(evt.videoPositionSeconds ?? 0),
      };
    case "PeopleArrived":
    case "OccupancyChanged":
      return {
        module: "occupancy",
        title: "Изменение посадки за столом",
        type: "Посадка",
        icon: "users",
        color: "blue",
        normKey: "guests",
        unit: "гостей",
        actual: 1,
      };
    case "PeopleLeft":
      return {
        module: "occupancy",
        title: "Гости покинули стол",
        type: "Освобождение",
        icon: "users",
        color: "amber",
        normKey: "clean",
        unit: "мин",
        actual: 0,
      };
    default:
      return {
        module: "tables",
        title: evt.eventType,
        type: "Событие",
        icon: "bell",
        color: "amber",
        normKey: "clean",
        unit: "сек",
        actual: Math.round(evt.videoPositionSeconds ?? 0),
      };
  }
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
    modules: ["tables", "service", "occupancy", "staff"],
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
  const allTables: TableEntity[] = [];
  const allEvents: OperationalEvent[] = [];

  for (const v of overview.venues) {
    const liveMap = new Map<string, BackendLiveTableStatusDto>(
      (v.camera.latestStatus?.tables ?? []).map((t) => [t.name, t])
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
          ? tableEvents.slice(0, 6).map((e) => ({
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
        subject: `${e.tableId} · ${v.name}`,
        tableCode: e.tableId,
        person: "CV-аналитика",
        actual: meta.actual,
        normKey: meta.normKey,
        unit: meta.unit,
        type: meta.type,
        icon: meta.icon,
        color: meta.color,
        description: e.description,
      };
    });

    for (const ev of scenarioEvents) {
      allEvents.push({
        id: ev.id,
        key: ev.normKey,
        time: ev.timeLabel,
        date: new Date().toLocaleDateString("ru-RU"),
        venue: v.id,
        camera: v.camera.id,
        module: ev.module,
        title: ev.title,
        subject: ev.subject,
        tableCode: ev.tableCode,
        person: ev.person,
        actual: ev.actual,
        norm: rules[ev.normKey],
        unitLabel: ev.unit,
        type: ev.type,
        icon: ev.icon,
        color: ev.color,
        description: ev.description,
        seekSeconds: ev.timeSeconds,
      });
    }

    const totalSeats = v.zones.reduce((s, z) => s + z.capacity, 0);
    const seatedGuests = v.camera.latestStatus?.seated_guests ?? tables.reduce((s, t) => s + t.guests, 0);
    const staffAtTables =
      v.camera.latestStatus?.staff_at_tables ?? tables.filter((t) => t.staffAtTable).length;
    const approachSamples = tables
      .map((t) => t.approachMinutes)
      .filter((x): x is number => x !== null);
    const avgApproachMinutes =
      approachSamples.length > 0
        ? Math.round((approachSamples.reduce((a, b) => a + b, 0) / approachSamples.length) * 10) / 10
        : 0;
    const cleanSamples = v.occupancySessions
      .map((s) => s.cleaningDurationSeconds)
      .filter((x): x is number => x !== null);
    const avgCleaningMinutes =
      cleanSamples.length > 0
        ? Math.round((cleanSamples.reduce((a, b) => a + b, 0) / cleanSamples.length / 60) * 10) / 10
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
        v.id === "pok"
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

  return { venues, cameras, scenariosByVenue, allTables, allEvents };
}
