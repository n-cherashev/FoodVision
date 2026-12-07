import type {
  DailyHourlyRow,
  EventReview,
  HourlyOccupancyPoint,
  ModuleId,
  OperationalEvent,
  PeriodPreset,
  RulesConfig,
  SavedReport,
  StaffPostSummary,
  TableEntity,
  VenueScope,
} from "@/shared/api/contracts";
import { exportExcelReportRemote, IS_STATIC_MODE } from "@/shared/api/backendClient";
import { triggerBlobDownload, triggerWorkbookDownload, type XlsxSheet } from "@/shared/lib/xlsx";
import { getVenueName, MODULES } from "@/shared/mocks/directory";
import { getTableStateLabel } from "@/entities/table/model";

export interface ReportMetricsFlags {
  tables?: boolean;
  service?: boolean;
  occupancy?: boolean;
  staff?: boolean;
  events?: boolean;
  forecast?: boolean;
}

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
  heatmap?: DailyHourlyRow[];
  staffPosts?: StaffPostSummary[];
  events: OperationalEvent[];
  reviews: Record<string, EventReview>;
  rules: RulesConfig;
  metricsFlags?: ReportMetricsFlags;
  forecastContext?: {
    planDate: string;
    peak: number;
    norm: number;
    need: number;
  };
  forecastHours?: Array<{
    label: string;
    expectedAvgGuests: number;
    expectedPeakGuests: number;
    expectedOccupancyPct: number;
    waiters: number;
    hostess: number;
    bartenders: number;
  }>;
}

const REVIEW_STATUS_LABELS: Record<string, string> = {
  new: "Новое",
  review: "На проверке",
  confirmed: "Подтверждено",
  closed: "Закрыто",
  false: "Ложное",
};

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
    heatmap = [],
    staffPosts = [],
    events,
    reviews,
    metricsFlags,
    forecastContext,
  } = input;

  const includeTables =
    metricsFlags?.tables ?? (withMetrics && (module === "all" || module === "tables" || module === "service"));
  const includeOccupancy =
    metricsFlags?.occupancy ?? (withMetrics && (module === "all" || module === "occupancy"));
  const includeStaff = metricsFlags?.staff ?? (withMetrics && staffPosts.length > 0);
  const includeEvents = metricsFlags?.events ?? withEvents;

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

  if (includeTables) {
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

  if (includeOccupancy) {
    sheets.push([
      "Загрузка по часам",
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

    if (heatmap.length > 0) {
      const hrs = Array.from({ length: 13 }, (_, idx) => idx + 10);
      sheets.push([
        "Загрузка по дням",
        [
          ["Дата", "День", ...hrs.map((h) => `${String(h).padStart(2, "0")}:00`)],
          ...heatmap.map((row) => {
            const byH = new Map(row.hours.map((h) => [h.hour, h]));
            return [
              row.date,
              row.dayLabel,
              ...hrs.map((hr) => (byH.get(hr)?.hasData ? byH.get(hr)!.maxGuests : 0)),
            ];
          }),
        ],
      ]);
    }
  }

  if (includeStaff && staffPosts.length > 0) {
    sheets.push([
      "Персонал и посты",
      [
        ["Филиал", "Зона / Пост", "Роль", "Статус", "Присутствие, %", "На посту, сек", "Телефон, эп."],
        ...staffPosts.map((p) => [
          getVenueName(p.venue),
          p.zoneName,
          p.role,
          p.presentNow ? "На посту" : "Пустует",
          p.presencePct,
          p.presentSeconds,
          p.phoneIncidents,
        ]),
      ],
    ]);
  }

  if (forecastContext || (input.forecastHours && input.forecastHours.length > 0 && (metricsFlags?.forecast ?? true))) {
    const forecastRows: (string | number)[][] = [];
    if (forecastContext) {
      forecastRows.push(
        ["Показатель", "Значение"],
        ["Дата", forecastContext.planDate],
        ["Пик гостей", forecastContext.peak],
        ["Гостей на официанта", forecastContext.norm],
        ["Рекомендовано официантов", forecastContext.need],
        []
      );
    }
    if (input.forecastHours && input.forecastHours.length > 0) {
      forecastRows.push(
        ["Час", "Ср. гостей", "Пик гостей", "Загрузка, %", "Официанты", "Хостес", "Бармены"],
        ...input.forecastHours.map((h) => [
          h.label,
          h.expectedAvgGuests,
          h.expectedPeakGuests,
          h.expectedOccupancyPct,
          h.waiters,
          h.hostess,
          h.bartenders,
        ])
      );
    }
    sheets.push(["План смены", forecastRows]);
  }

  if (includeEvents) {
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
        ],
        ...filtered.map((e) => [
          e.date,
          e.time,
          getVenueName(e.venue),
          MODULES[e.module].name,
          e.title,
          e.subject,
          e.actual,
          e.norm,
          e.unitLabel,
          REVIEW_STATUS_LABELS[reviews[e.id]?.status ?? "new"] ?? "Новое",
        ]),
      ],
    ]);
  }

  return sheets;
}

function buildBackendReportPayload(input: BuildReportInput): Record<string, unknown> {
  const occupiedCount = input.tables.filter((t) => t.state === "occupied").length;
  const totalGuests = input.tables.reduce((s, t) => s + t.guests, 0);
  const peakHourly = Math.max(0, ...(input.hourlyOccupancy ?? []).map((h) => h.maxGuests));
  const filteredEvents =
    input.module === "all" ? input.events : input.events.filter((e) => e.module === input.module);
  const flags = input.metricsFlags ?? {
    tables: input.withMetrics && (input.module === "all" || input.module === "tables" || input.module === "service"),
    service: input.withMetrics && (input.module === "all" || input.module === "service"),
    occupancy: input.withMetrics && (input.module === "all" || input.module === "occupancy"),
    staff: input.withMetrics && (input.staffPosts?.length ?? 0) > 0,
    events: input.withEvents,
    forecast: Boolean(input.forecastHours && input.forecastHours.length > 0),
  };

  return {
    meta: {
      venueName: getVenueName(input.scope),
      periodLabel: input.periodLabel,
      moduleLabel: input.module === "all" ? "Все направления" : MODULES[input.module].name,
      generatedAt: new Date().toLocaleString("ru-RU"),
      sourceLabel: "PostgreSQL + CV-аналитика (зацикленная неделя)",
    },
    metrics: flags,
    kpis: [
      { label: "Занято столов", value: `${occupiedCount} / ${input.tables.length}` },
      { label: "Гостей за столами", value: totalGuests },
      { label: "Пик загрузки за неделю", value: peakHourly },
      { label: "Событий за период", value: filteredEvents.length },
      { label: "Рабочих постов", value: input.staffPosts?.length ?? 0 },
    ],
    tables: input.tables.map((t) => ({
      venueName: getVenueName(t.venue),
      camera: t.camera,
      code: t.code,
      state: t.state,
      stateLabel: getTableStateLabel(t.state),
      guests: t.guests,
      capacity: t.capacity,
      elapsedMinutes: t.elapsedMinutes,
      firstContactSeconds: t.firstContactSeconds,
      dishesDetected: t.dishesDetected,
    })),
    hourlyOccupancy: input.hourlyOccupancy ?? [],
    heatmap: input.heatmap ?? [],
    staffPosts: (input.staffPosts ?? []).map((p) => ({
      ...p,
      venueName: getVenueName(p.venue),
    })),
    events: filteredEvents.map((e) => ({
      date: e.date,
      time: e.time,
      venueName: getVenueName(e.venue),
      moduleName: MODULES[e.module].name,
      title: e.title,
      type: e.type,
      subject: e.subject,
      actual: e.actual,
      norm: e.norm,
      unitLabel: e.unitLabel,
      reviewStatus: REVIEW_STATUS_LABELS[input.reviews[e.id]?.status ?? "new"] ?? "Новое",
    })),
    forecastHours: input.forecastHours ?? [],
  };
}

export function createAndDownloadReport(input: BuildReportInput): SavedReport {
  const sheets = buildReportSheets(input);
  const name = `Restovision_${input.scope}_${input.module}_${input.dataDate}.xlsx`;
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

  if (IS_STATIC_MODE) {
    const usePrebuiltStyled = input.module === "all" && input.withMetrics && input.withEvents;
    if (usePrebuiltStyled) {
      const staticReportUrl = `${import.meta.env.BASE_URL}demo/reports/Restovision_${input.scope}.xlsx`;
      void fetch(staticReportUrl)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.blob();
        })
        .then((blob) => {
          triggerBlobDownload(blob, name);
        })
        .catch(() => {
          triggerWorkbookDownload(sheets, name);
        });
    } else {
      triggerWorkbookDownload(sheets, name);
    }
    return report;
  }

  const payload = buildBackendReportPayload(input);
  void exportExcelReportRemote(payload)
    .then((blob) => {
      triggerBlobDownload(blob, name);
    })
    .catch(() => {
      triggerWorkbookDownload(sheets, name);
    });

  return report;
}
