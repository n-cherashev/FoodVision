import type {
  PhysicalTableState,
  RulesConfig,
  TableEntity,
  TableTimelineStep,
  VideoScenario,
  VideoScenarioEvent,
} from "@/shared/api/contracts";
import { formatVideoSeconds } from "@/shared/lib/format";

const BASE = import.meta.env.BASE_URL;

const GUEST_SITS_AT = 12;
const FIRST_CONTACT_AT = 28;
const GUESTS_LEAVE_AT = 91;
const CLEANING_STARTS_AT = 99;
const TABLE_READY_AT = 110;
const VISITS = [28, 54, 68, 78];
const STAFF_INTERVALS: [number, number][] = [
  [24, 36],
  [50, 62],
  [65, 73],
  [75, 85],
  [94, TABLE_READY_AT],
];

function buildTimeline(t: number): TableTimelineStep[] {
  const steps: TableTimelineStep[] = [];
  if (t >= GUEST_SITS_AT) {
    steps.push({
      timeLabel: "15:18",
      title: "Гость занял стол (ожидает официанта)",
      detail: `1 гость · видео ${formatVideoSeconds(GUEST_SITS_AT)}`,
      seekSeconds: GUEST_SITS_AT,
    });
  }
  if (t >= FIRST_CONTACT_AT) {
    steps.push({
      timeLabel: "15:18",
      title: "Первый подход официанта",
      detail: `Через 00:16 после посадки · видео ${formatVideoSeconds(FIRST_CONTACT_AT)}`,
      seekSeconds: FIRST_CONTACT_AT,
    });
  }
  if (t >= 54) {
    steps.push({
      timeLabel: "15:19",
      title: "Повторные визиты официанта",
      detail: `Зафиксировано подходов: ${VISITS.filter((v) => t >= v).length}`,
      seekSeconds: 54,
    });
  }
  if (t >= GUESTS_LEAVE_AT) {
    steps.push({
      timeLabel: "15:19",
      title: "Гость покинул стол · нужна уборка",
      detail: `Посадка длилась 01:19 · видео ${formatVideoSeconds(GUESTS_LEAVE_AT)}`,
      seekSeconds: GUESTS_LEAVE_AT,
    });
  }
  if (t >= CLEANING_STARTS_AT) {
    steps.push({
      timeLabel: "15:20",
      title: "Уборка началась",
      detail: `Через 8 сек после ухода гостя · видео ${formatVideoSeconds(CLEANING_STARTS_AT)}`,
      seekSeconds: CLEANING_STARTS_AT,
    });
  }
  if (t >= TABLE_READY_AT) {
    steps.push({
      timeLabel: "15:20",
      title: "Стол готов к посадке",
      detail: `Уборка завершена за 11 сек · видео ${formatVideoSeconds(TABLE_READY_AT)}`,
      seekSeconds: TABLE_READY_AT,
    });
  }
  if (steps.length === 0) {
    steps.push({
      timeLabel: "15:18",
      title: "Стол свободен и готов к посадке",
      detail: "Ожидание прихода гостей",
      seekSeconds: 0,
    });
  }
  return steps;
}

export const WAITER_LIFECYCLE_SCENARIO: VideoScenario = {
  id: "waiter_lifecycle",
  venueId: "pok",
  cameraId: "hall-01",
  title: "Основной зал · Покровка",
  subtitle: "Стол T-01 (полный цикл) · реальный прогон waiter_table_lifecycle_1080p.mp4",
  durationSeconds: 112.5,
  defaultPreviewSeconds: 54.0,
  sourceUrl: `${BASE}demo/waiter_table_lifecycle_1080p.mp4`,
  processedUrl: `${BASE}demo/waiter_table_lifecycle_processed.mp4`,
  posterUrl: `${BASE}demo/waiter_table_lifecycle_poster.jpg`,
  totalSeats: 4,
  evaluateAt(rawTime: number, _rules: RulesConfig) {
    const t = Math.max(0, Math.min(rawTime, 112.5));
    const guestSeated = t >= GUEST_SITS_AT && t < GUESTS_LEAVE_AT;
    const dirty = t >= GUESTS_LEAVE_AT && t < TABLE_READY_AT;
    const waiting = guestSeated && t < FIRST_CONTACT_AT;
    const staffAtTable = STAFF_INTERVALS.some(([s, e]) => t >= s && t < e);
    const visits = t < TABLE_READY_AT ? VISITS.filter((v) => t >= v).length : 0;
    const dishesDetected = t >= 52 && t < TABLE_READY_AT;

    // Strictly 3 physical table states: occupied, dirty, ready
    let state: PhysicalTableState = "ready";
    if (guestSeated) state = "occupied";
    else if (dirty) state = "dirty";

    const elapsedMinutes = guestSeated
      ? Math.max(1, Math.round((t - GUEST_SITS_AT) / 60))
      : dirty
        ? Math.max(1, Math.round((t - GUESTS_LEAVE_AT) / 60))
        : 2;

    const table: TableEntity = {
      id: 1,
      code: "T-01",
      venue: "pok",
      camera: "hall-01",
      state,
      guests: guestSeated ? 1 : 0,
      capacity: 4,
      elapsedMinutes,
      approachMinutes: t >= FIRST_CONTACT_AT ? 1 : waiting ? 1 : null,
      foodMinutes: t >= 52 ? 1 : 0,
      billMinutes: 0,
      dishesDetected,
      staffAtTable,
      staffVisitsCount: visits,
      waitingSeconds: waiting ? Math.round(t - GUEST_SITS_AT) : 0,
      occupancySeconds: guestSeated ? Math.round(t - GUEST_SITS_AT) : null,
      firstContactSeconds: t >= FIRST_CONTACT_AT ? FIRST_CONTACT_AT - GUEST_SITS_AT : null,
      timeline: buildTimeline(t),
    };

    const events: VideoScenarioEvent[] = [];
    if (t >= GUEST_SITS_AT) {
      events.push({
        id: "pok-t01-seated",
        timeSeconds: GUEST_SITS_AT,
        timeLabel: "15:18",
        module: "service",
        title: "Стол 1: гость занял стол, ожидает официанта",
        subject: "Стол 1",
        tableCode: "T-01",
        person: "Зал · Основной",
        actual: 16,
        normKey: "approach",
        unit: "сек",
        type: "Первый подход",
        icon: "service",
        color: "amber",
        description:
          "На 00:12 гость занял стол T-01. Система запустила таймер ожидания первого подхода официанта.",
      });
    }
    if (t >= FIRST_CONTACT_AT) {
      events.push({
        id: "pok-t01-contact",
        timeSeconds: FIRST_CONTACT_AT,
        timeLabel: "15:18",
        module: "service",
        title: "Стол 1: первый подход официанта через 16 сек",
        subject: "Стол 1",
        tableCode: "T-01",
        person: "Зал · Основной",
        actual: 1,
        normKey: "approach",
        unit: "мин",
        type: "Первый подход",
        icon: "service",
        color: "blue",
        description:
          "На 00:28 зафиксирован первый контакт сотрудника с гостем у стола T-01 (в пределах норматива).",
      });
    }
    if (t >= GUESTS_LEAVE_AT) {
      events.push({
        id: "pok-t01-dirty",
        timeSeconds: GUESTS_LEAVE_AT,
        timeLabel: "15:19",
        module: "tables",
        title: "Стол 1: гость ушёл, нужна уборка",
        subject: "Стол 1",
        tableCode: "T-01",
        person: "Зал · Основной",
        actual: 1,
        normKey: "clean",
        unit: "мин",
        type: "Уборка",
        icon: "table",
        color: "amber",
        description:
          "На 01:31 гость покинул стол T-01, на столе обнаружена посуда. Стол перешёл в статус «Нужна уборка».",
      });
    }
    if (t >= CLEANING_STARTS_AT) {
      events.push({
        id: "pok-t01-cleaning",
        timeSeconds: CLEANING_STARTS_AT,
        timeLabel: "15:20",
        module: "tables",
        title: "Стол 1: уборка началась",
        subject: "Стол 1",
        tableCode: "T-01",
        person: "Зал · Основной",
        actual: 1,
        normKey: "clean",
        unit: "мин",
        type: "Уборка",
        icon: "table",
        color: "blue",
        description:
          "На 01:39 сотрудник зашёл в зону обслуживания стола T-01 и начал уборку.",
      });
    }
    if (t >= TABLE_READY_AT) {
      events.push({
        id: "pok-t01-ready",
        timeSeconds: TABLE_READY_AT,
        timeLabel: "15:20",
        module: "tables",
        title: "Стол 1: стол готов к посадке",
        subject: "Стол 1",
        tableCode: "T-01",
        person: "Зал · Основной",
        actual: 1,
        normKey: "clean",
        unit: "мин",
        type: "Уборка",
        icon: "table",
        color: "blue",
        description:
          "На 01:50 уборка завершена, посуды на столе нет. Стол готов к приёму следующих гостей.",
      });
    }

    return {
      tables: [table],
      seatedGuests: table.guests,
      staffAtTables: staffAtTable ? 1 : 0,
      avgApproachMinutes: t >= FIRST_CONTACT_AT ? 0.3 : waiting ? 0.2 : 0,
      avgCleaningMinutes: 0.2,
      events,
    };
  },
};
