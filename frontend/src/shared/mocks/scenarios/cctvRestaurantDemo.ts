import type {
  PhysicalTableState,
  RulesConfig,
  TableEntity,
  TableTimelineStep,
  VideoScenario,
  VideoScenarioEvent,
} from "@/shared/api/contracts";
import { formatClockMinutes, formatVideoSeconds } from "@/shared/lib/format";

const BASE = import.meta.env.BASE_URL;
const SLICE_MINUTES = 15 * 60 + 20;

const T03_SEAT_AT = 13.73;
const T04_SEAT_AT = 35.2;
const T05_DIRTY_AT = 2.5;

const STAFF_NEAR_T01_INTERVALS: [number, number][] = [[1.0, 11.5]];
const STAFF_NEAR_T02_INTERVALS: [number, number][] = [[0.0, 12.0]];

function inAny(t: number, intervals: [number, number][]): boolean {
  return intervals.some(([s, e]) => t >= s && t <= e);
}

function buildTimeline(
  tableId: number,
  state: PhysicalTableState,
  guests: number,
  t: number
): TableTimelineStep[] {
  const startMin = SLICE_MINUTES - 12;
  if (tableId === 3 && state === "occupied") {
    return [
      {
        timeLabel: formatClockMinutes(startMin),
        title: "Гости сели за стол",
        detail: `${guests} гостя · видео ${formatVideoSeconds(T03_SEAT_AT)}`,
        seekSeconds: T03_SEAT_AT,
      },
      {
        timeLabel: formatClockMinutes(startMin + Math.max(1, Math.floor((t - T03_SEAT_AT) / 60))),
        title: "Стол ожидает официанта",
        detail: `Ожидание первого подхода: ${formatVideoSeconds(Math.max(0, t - T03_SEAT_AT))}`,
        seekSeconds: t,
      },
    ];
  }
  if (tableId === 4 && state === "occupied") {
    return [
      {
        timeLabel: formatClockMinutes(startMin + 5),
        title: "Гости сели за стол",
        detail: `${guests} гостя · видео ${formatVideoSeconds(T04_SEAT_AT)}`,
        seekSeconds: T04_SEAT_AT,
      },
      {
        timeLabel: formatClockMinutes(startMin + 5),
        title: "Стол ожидает официанта",
        detail: `Ожидание первого подхода: ${formatVideoSeconds(Math.max(0, t - T04_SEAT_AT))}`,
        seekSeconds: t,
      },
    ];
  }
  if (tableId === 5 && state === "dirty") {
    return [
      {
        timeLabel: formatClockMinutes(startMin - 20),
        title: "Предыдущая посадка завершена",
        detail: "Гости покинули стол до начала записи",
      },
      {
        timeLabel: formatClockMinutes(startMin - 18),
        title: "Обнаружена посуда — нужна уборка",
        detail: `Зафиксировано CV на ${formatVideoSeconds(T05_DIRTY_AT)}`,
        seekSeconds: T05_DIRTY_AT,
      },
    ];
  }
  return [
    {
      timeLabel: formatClockMinutes(SLICE_MINUTES - 15),
      title: "Стол готов к посадке",
      detail: "Посуды и гостей не обнаружено",
      seekSeconds: 0,
    },
  ];
}

export const CCTV_RESTAURANT_DEMO_SCENARIO: VideoScenario = {
  id: "cctv_restaurant_demo",
  venueId: "pat",
  cameraId: "hall-01",
  title: "Основной зал · Патриаршие",
  subtitle: "6 столов (T-01 – T-06) · реальный прогон Cctv-Resturant-Demo.mp4",
  durationSeconds: 43.43,
  defaultPreviewSeconds: 38.0,
  sourceUrl: `${BASE}demo/cctv_restaurant_demo.mp4`,
  processedUrl: `${BASE}demo/cctv_restaurant_demo_processed.mp4`,
  posterUrl: `${BASE}demo/cctv_restaurant_demo_poster.jpg`,
  totalSeats: 24,
  evaluateAt(rawTime: number, _rules: RulesConfig) {
    const t = Math.max(0, Math.min(rawTime, 43.43));

    const t03Occupied = t >= T03_SEAT_AT;
    const t04Occupied = t >= T04_SEAT_AT;
    const t05Dirty = t >= T05_DIRTY_AT;

    const specs: Array<{
      id: number;
      code: string;
      state: PhysicalTableState;
      guests: number;
      dishes: boolean;
      staffAt: boolean;
      occSec: number | null;
      waitSec: number;
      elapsedMin: number;
    }> = [
      {
        id: 1,
        code: "T-01",
        state: "ready",
        guests: 0,
        dishes: false,
        staffAt: inAny(t, STAFF_NEAR_T01_INTERVALS),
        occSec: null,
        waitSec: 0,
        elapsedMin: 8,
      },
      {
        id: 2,
        code: "T-02",
        state: "ready",
        guests: 0,
        dishes: false,
        staffAt: inAny(t, STAFF_NEAR_T02_INTERVALS),
        occSec: null,
        waitSec: 0,
        elapsedMin: 6,
      },
      {
        id: 3,
        code: "T-03",
        state: t03Occupied ? "occupied" : "ready",
        guests: t03Occupied ? 2 : 0,
        dishes: false,
        staffAt: false,
        occSec: t03Occupied ? Math.round(t - T03_SEAT_AT) : null,
        waitSec: t03Occupied ? Math.round(t - T03_SEAT_AT) : 0,
        elapsedMin: t03Occupied ? Math.max(1, Math.round((t - T03_SEAT_AT) / 60)) : 5,
      },
      {
        id: 4,
        code: "T-04",
        state: t04Occupied ? "occupied" : "ready",
        guests: t04Occupied ? 4 : 0,
        dishes: false,
        staffAt: false,
        occSec: t04Occupied ? Math.round(t - T04_SEAT_AT) : null,
        waitSec: t04Occupied ? Math.round(t - T04_SEAT_AT) : 0,
        elapsedMin: t04Occupied ? Math.max(1, Math.round((t - T04_SEAT_AT) / 60)) : 4,
      },
      {
        id: 5,
        code: "T-05",
        state: t05Dirty ? "dirty" : "ready",
        guests: 0,
        dishes: t05Dirty,
        staffAt: false,
        occSec: null,
        waitSec: 0,
        elapsedMin: t05Dirty ? 6 : 2,
      },
      {
        id: 6,
        code: "T-06",
        state: "ready",
        guests: 0,
        dishes: false,
        staffAt: false,
        occSec: null,
        waitSec: 0,
        elapsedMin: 3,
      },
    ];

    const tables: TableEntity[] = specs.map((s) => ({
      id: s.id,
      code: s.code,
      venue: "pat",
      camera: "hall-01",
      state: s.state,
      guests: s.guests,
      capacity: 4,
      elapsedMinutes: s.elapsedMin,
      approachMinutes: s.state === "occupied" ? Math.max(1, Math.round(s.waitSec / 60)) : null,
      foodMinutes: 0,
      billMinutes: 0,
      dishesDetected: s.dishes,
      staffAtTable: s.staffAt,
      staffVisitsCount: 0,
      waitingSeconds: s.waitSec,
      occupancySeconds: s.occSec,
      firstContactSeconds: null,
      timeline: buildTimeline(s.id, s.state, s.guests, t),
    }));

    const events: VideoScenarioEvent[] = [];
    if (t >= T05_DIRTY_AT) {
      events.push({
        id: "pat-t05-dirty",
        timeSeconds: T05_DIRTY_AT,
        timeLabel: "15:14",
        module: "tables",
        title: "Стол 5: нужна уборка (обнаружена посуда)",
        subject: "Стол 5",
        tableCode: "T-05",
        person: "Зал · Основной",
        actual: 6,
        normKey: "clean",
        unit: "мин",
        type: "Уборка",
        icon: "table",
        color: "amber",
        description:
          "На пустом столе T-05 зафиксирована оставшаяся посуда (00:02 на видео). Требуется уборка перед следующей посадкой.",
      });
    }
    if (t >= T03_SEAT_AT) {
      events.push({
        id: "pat-t03-waiting",
        timeSeconds: T03_SEAT_AT,
        timeLabel: "15:16",
        module: "service",
        title: "Стол 3: 2 гостя заняли стол, ожидает официанта",
        subject: "Стол 3",
        tableCode: "T-03",
        person: "Зал · Основной",
        actual: Math.max(1, Math.round((t - T03_SEAT_AT) / 60)),
        normKey: "approach",
        unit: "мин",
        type: "Первый подход",
        icon: "service",
        color: "amber",
        description:
          "На 00:14 за стол T-03 сели 2 гостя. Первый подход официанта в рамках ролика ещё не зафиксирован.",
      });
    }
    if (t >= T04_SEAT_AT) {
      events.push({
        id: "pat-t04-waiting",
        timeSeconds: T04_SEAT_AT,
        timeLabel: "15:19",
        module: "service",
        title: "Стол 4: 4 гостя заняли стол, ожидает официанта",
        subject: "Стол 4",
        tableCode: "T-04",
        person: "Зал · Основной",
        actual: Math.max(1, Math.round((t - T04_SEAT_AT) / 60)),
        normKey: "approach",
        unit: "мин",
        type: "Первый подход",
        icon: "service",
        color: "amber",
        description:
          "На 00:35 за круглый стол T-04 сели 4 гостя. Стол перешёл в состояние «Занят» и ожидает первого подхода официанта.",
      });
    }

    const seatedGuests = tables.reduce((sum, item) => sum + item.guests, 0);
    const staffAtTables = tables.filter((item) => item.staffAtTable).length;

    return {
      tables,
      seatedGuests,
      staffAtTables,
      avgApproachMinutes: t03Occupied ? 1.5 : 0,
      avgCleaningMinutes: 5.5,
      events,
    };
  },
};
