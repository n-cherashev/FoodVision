import type {
  EventReview,
  HourlyOccupancyPoint,
  ModuleId,
  OperationalEvent,
  PeriodPreset,
  RulesConfig,
  SavedReport,
  TableEntity,
  VenueScope,
} from "@/shared/api/contracts";
import { triggerWorkbookDownload, type XlsxSheet } from "@/shared/lib/xlsx";
import { getVenueName, MODULES } from "@/shared/mocks/directory";
import { EVENT_STATUS_META, getEventReviewStatus } from "@/entities/event/model";
import { getTableStateLabel } from "@/entities/table/model";

export interface BuildReportInput {
  module: ModuleId | "all";
  withMetrics: boolean;
  withEvents: boolean;
  scope: VenueScope;
  period: PeriodPreset;
  periodLabel: string;
  dataDate: string;
  cameraId: string | null;
  tables: TableEntity[];
  hourlyOccupancy?: HourlyOccupancyPoint[];
  events: OperationalEvent[];
  reviews: Record<string, EventReview>;
  rules: RulesConfig;
  forecastContext?: {
    planDate: string;
    peak: number;
    norm: number;
    need: number;
  };
}

export function buildReportSheets(input: BuildReportInput): XlsxSheet[] {
  const {
    module,
    withMetrics,
    withEvents,
    scope,
    periodLabel,
    cameraId,
    tables,
    hourlyOccupancy = [],
    events,
    reviews,
    forecastContext,
  } = input;

  const sheets: XlsxSheet[] = [
    [
      "Параметры",
      [
        ["Параметр", "Значение"],
        ["Платформа", "Restovision"],
        ["Ресторан", getVenueName(scope)],
        ["Период", periodLabel],
        ["Направление", module === "all" ? "Все направления" : MODULES[module].name],
        ["Камера", cameraId ?? "Все камеры"],
        ["Источник данных", "Backend API · PostgreSQL + CV-аналитика"],
      ],
    ],
  ];

  if (withMetrics) {
    if (module === "all" || module === "tables" || module === "service") {
      sheets.push([
        "Столы и обслуживание",
        [
          [
            "Ресторан",
            "Камера",
            "Стол",
            "Состояние",
            "Гостей",
            "Мест",
            "В состоянии, мин",
            "Первый подход, сек",
            "Посуда",
          ],
          ...tables.map((t) => [
            getVenueName(t.venue),
            t.camera,
            t.code,
            getTableStateLabel(t.state),
            t.guests,
            t.capacity,
            t.elapsedMinutes,
            t.firstContactSeconds ?? "",
            t.dishesDetected ? "Да" : "Нет",
          ]),
        ],
      ]);
    }

    if (module === "all" || module === "occupancy") {
      sheets.push([
        "Загрузка",
        [
          ["Час", "Макс. гостей", "Ср. гостей", "Загрузка, %", "Наблюдений"],
          ...hourlyOccupancy.map((pt) => [
            pt.label,
            pt.maxGuests,
            pt.avgGuests,
            pt.occupancyPct,
            pt.samplesCount,
          ]),
        ],
      ]);
    }

    if (forecastContext) {
      sheets.push([
        "План смены",
        [
          ["Показатель", "Значение"],
          ["Дата", forecastContext.planDate],
          ["Пик гостей", forecastContext.peak],
          ["Гостей на официанта", forecastContext.norm],
          ["Рекомендовано официантов", forecastContext.need],
        ],
      ]);
    }
  }

  if (withEvents) {
    const filtered = module === "all" ? events : events.filter((e) => e.module === module);
    sheets.push([
      "События",
      [
        [
          "Дата",
          "Время",
          "Ресторан",
          "Направление",
          "Событие",
          "Объект",
          "Факт",
          "Норматив",
          "Единица",
          "Статус",
          "Ответственный",
          "Комментарий",
        ],
        ...filtered.map((e) => {
          const st = getEventReviewStatus(e.id, reviews);
          return [
            e.date,
            e.time,
            getVenueName(e.venue),
            MODULES[e.module].name,
            e.title,
            e.subject,
            e.actual,
            e.norm,
            e.unitLabel,
            EVENT_STATUS_META[st].label,
            reviews[e.id]?.owner ?? "",
            reviews[e.id]?.note ?? "",
          ];
        }),
      ],
    ]);
  }

  return sheets;
}

export function createAndDownloadReport(input: BuildReportInput): SavedReport {
  const sheets = buildReportSheets(input);
  const name = `Restovision_${input.module}_${input.dataDate}.xlsx`;
  const report: SavedReport = {
    id: String(Date.now()),
    name,
    venue: getVenueName(input.scope),
    period: input.periodLabel,
    created: new Date().toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }),
    sheets,
  };

  triggerWorkbookDownload(sheets, name);
  return report;
}
