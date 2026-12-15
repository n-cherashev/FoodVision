import type { IconName } from "@/shared/ui/Icon";
import type { XlsxSheet } from "@/shared/lib/xlsx";

export type ModuleId = "tables" | "service" | "occupancy";
export type VenueId = "pat" | "pok";
export type VenueScope = VenueId | "all";
export type PeriodPreset = "today" | "tomorrow" | "yesterday" | "week" | "custom";
export type VideoMode = "source" | "processed";

/** Three physical states used across floor plans, cards, and table summaries. */
export type PhysicalTableState = "occupied" | "dirty" | "ready";

export type EventReviewStatus = "new" | "review" | "confirmed" | "closed" | "false";

export interface AuthUser {
  id: string;
  name: string;
  initials: string;
  roleTitle: string;
  email: string;
  defaultVenue: VenueScope;
}

export interface ModuleMeta {
  id: ModuleId;
  name: string;
  icon: IconName;
  desc: string;
  intro: string;
}

export interface Venue {
  id: VenueId;
  name: string;
  address: string;
  scenarioId: string;
}

export type CameraStatus = "idle" | "starting" | "running" | "stopped" | "error";

export interface TablePointDto {
  x: number;
  y: number;
}

export type ZoneType = "table" | "standing_hall" | "staff_post" | "rest_zone";

export interface TableZoneDto {
  id: string;
  name: string;
  capacity: number;
  displayPolygon: TablePointDto[];
  countingPolygon: TablePointDto[];
  isActive?: boolean;
  zoneType?: ZoneType;
  role?: string | null;
  cameraId?: string | null;
}

export interface Camera {
  id: string;
  venueId: VenueId;
  name: string;
  code: string;
  modules: ModuleId[];
  zone: string;
  scenarioId: string;
  sourceType?: "mp4" | "rtsp" | "http";
  streamUrl?: string;
  status?: CameraStatus;
  videoFilename?: string;
  zonesCount?: number;
  videoTime?: number;
  durationSeconds?: number;
  error?: string | null;
  dataFreshness?: "Fresh" | "Stale" | "NoData";
  qualityStatus?: "ok" | "degraded" | "critical" | "unknown";
  qualityIssues?: string[];
}

export interface TableTimelineStep {
  timeLabel: string;
  title: string;
  detail: string;
  seekSeconds?: number;
}

export interface TableEntity {
  id: number;
  code: string;
  venue: VenueId;
  camera: string;
  sessionId?: string;
  state: PhysicalTableState;
  guests: number;
  capacity: number;
  elapsedMinutes: number;
  approachMinutes: number | null;
  foodMinutes: number;
  billMinutes: number;
  dishesDetected: boolean;
  hasBelongings?: boolean;
  staffAtTable: boolean;
  staffVisitsCount: number;
  waitingSeconds: number;
  occupancySeconds: number | null;
  firstContactSeconds: number | null;
  videoFreshness?: string;
  ordersFreshness?: string;
  timeline: TableTimelineStep[];
}

export interface VideoScenarioEvent {
  id: string;
  timeSeconds: number;
  timeLabel: string;
  module: ModuleId;
  title: string;
  subject: string;
  tableCode?: string;
  person: string;
  actual: number;
  normKey: keyof RulesConfig;
  unit: "мин" | "сек" | "гостей" | "подход";
  type: string;
  icon: IconName;
  color: "amber" | "red" | "blue";
  description: string;
  clipUrl?: string | null;
}

export interface VideoScenario {
  id: string;
  venueId: VenueId;
  cameraId: string;
  title: string;
  subtitle: string;
  durationSeconds: number;
  defaultPreviewSeconds: number;
  sourceUrl: string;
  processedUrl: string;
  previewUrl?: string;
  streamUrl?: string;
  cameraStatus?: CameraStatus;
  zonesCount?: number;
  videoTime?: number;
  cameraError?: string | null;
  dataFreshness?: "Fresh" | "Stale" | "NoData";
  qualityStatus?: "ok" | "degraded" | "critical" | "unknown";
  qualityIssues?: string[];
  posterUrl: string;
  totalSeats: number;
  evaluateAt: (
    timeSeconds: number,
    rules: RulesConfig
  ) => {
    tables: TableEntity[];
    seatedGuests: number;
    standingGuests?: number;
    totalGuests?: number;
    staffAtTables: number;
    avgApproachMinutes: number;
    avgCleaningMinutes: number;
    events: VideoScenarioEvent[];
    staffPosts?: StaffPostSummary[];
  };
}

export interface StaffPostSummary {
  venue: VenueId;
  sessionId: string;
  zoneName: string;
  zoneType: "staff_post" | "rest_zone";
  role: string;
  presentNow: boolean;
  presencePct: number;
  presentSeconds: number;
  absentSeconds: number;
  phoneSeconds: number;
  phoneIncidents: number;
  incidentsCount: number;
}

export interface StaffMember {
  id: string;
  name: string;
  role: string;
  initials: string;
  post: string;
  venue: VenueId;
  camera: string;
  presencePercent: number;
  breakMinutes: number;
  phoneMinutes: number;
  actionsCount: number;
  cyclesCount: number;
}

export interface OperationalEvent {
  id: string;
  eventCode?: string;
  key: string;
  time: string;
  date: string;
  venue: VenueId;
  camera: string;
  module: ModuleId;
  title: string;
  subject: string;
  tableCode?: string;
  person: string;
  actual: number;
  norm: number;
  unitLabel: string;
  type: string;
  icon: IconName;
  color: "amber" | "red" | "blue";
  description: string;
  seekSeconds?: number;
  clipUrl?: string | null;
}

export interface ShiftForecastHour {
  hour: number;
  label: string;
  expectedAvgGuests: number;
  expectedPeakGuests: number;
  expectedOccupancyPct: number;
  loadZone: "peak" | "normal" | "low" | "no_data";
  waiters: number;
  hostess: number;
  bartenders: number;
  totalStaff: number;
  hasData: boolean;
}

export interface ShiftHalfSummary {
  title: string;
  range: string;
  peakGuests: number;
  avgGuests: number;
  waiters: number;
  hostess: number;
  bartenders: number;
  totalStaff: number;
}

export interface ShiftForecastResponse {
  date: string;
  dayOfWeek: string;
  restaurant: string;
  norm: number;
  minWaiters: number;
  totalCapacity: number;
  historyDaysCount: number;
  usedSameWeekdayOnly: boolean;
  peakGuests: number;
  recommendedRoles: {
    waiters: number;
    hostess: number;
    bartenders: number;
    total: number;
  };
  halfShifts: ShiftHalfSummary[];
  peakIntervals: Array<{
    hour: number;
    label: string;
    expectedPeakGuests: number;
    occupancyPct: number;
    recommendedWaiters: number;
  }>;
  lowLoadIntervals: Array<{
    hour: number;
    label: string;
    expectedPeakGuests: number;
    occupancyPct: number;
    recommendedWaiters: number;
  }>;
  hours: ShiftForecastHour[];
}

export interface NotificationSettings {
  enabled: boolean;
  notifySlaOverdue: boolean;
  notifyCleaningOverdue: boolean;
  notifyStaffIncidents: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  webhookUrl: string;
}

export interface EventReview {
  status: EventReviewStatus;
  note: string;
  owner: string;
  updated: string;
}

export interface RulesConfig {
  clean: number;
  approach: number;
  food: number;
  bill: number;
  phone: number;
  break: number;
  off: number;
  guests: number;
  min: number;
}

export interface SavedPlan {
  date: string;
  need: number;
  peak: number;
  venue: string;
  saved: string;
}

export interface SavedReport {
  id: string;
  name: string;
  venue: string;
  period: string;
  created: string;
  sheets: XlsxSheet[];
}

export interface HourlyOccupancyPoint {
  hour: number;
  label: string;
  avgGuests: number;
  maxGuests: number;
  occupancyPct: number;
  samplesCount: number;
  hasData: boolean;
}

export interface DailyHourlyRow {
  date: string;
  dayLabel: string;
  totalCapacity: number;
  hours: HourlyOccupancyPoint[];
}

export interface VenueMetricsSummary {
  peakGuests: number;
  totalVisits: number;
  completedVisits: number;
  avgVisitSeconds: number | null;
  avgFirstContactSeconds: number | null;
  avgCleaningSeconds: number | null;
  totalApproaches: number;
  slaViolationsCount: number;
  hasPosData: boolean;
  avgOrderToFoodSeconds: number | null;
  avgBillToCloseSeconds: number | null;
}

export interface OccupancySessionItem {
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

export interface AnalyticsDataSource {
  readonly mode: "mock" | "remote";
  getAuthPresets(): AuthUser[];
  getStoredSession(): AuthUser | null;
  loginWithCredentials(email: string, password: string): AuthUser;
  loginAsPreset(userId: string): AuthUser;
  logout(): void;
  getModules(): Record<ModuleId, ModuleMeta>;
  getVenues(): Venue[];
  getCameras(venueScope: VenueScope, moduleId?: ModuleId): Camera[];
  getDefaultRules(): RulesConfig;
  getRules(): RulesConfig;
  saveRules(rules: RulesConfig): void;
  resetRules(): RulesConfig;
  getReviews(): Record<string, EventReview>;
  saveReview(eventId: string, review: EventReview): Record<string, EventReview>;
  getPlans(): SavedPlan[];
  savePlan(plan: SavedPlan): SavedPlan[];
  getReports(): SavedReport[];
  saveReport(report: SavedReport): SavedReport[];
}
