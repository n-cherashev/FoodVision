import type { Camera } from "@/shared/api/contracts";
import { useAppData } from "@/app/providers/DataProvider";
import { Badge } from "@/shared/ui/Badge";
import { Icon } from "@/shared/ui/Icon";

interface DataFreshnessBannerProps {
  camera?: Camera | null;
  dataFreshness?: "Fresh" | "Stale" | "NoData";
  qualityStatus?: "ok" | "degraded" | "critical" | "unknown";
  qualityIssues?: string[];
}

export function DataFreshnessBanner({
  camera,
  dataFreshness,
  qualityStatus,
  qualityIssues,
}: DataFreshnessBannerProps) {
  const { staticMode } = useAppData();
  const freshness = camera?.dataFreshness ?? dataFreshness ?? "NoData";
  const status = camera?.qualityStatus ?? qualityStatus ?? "unknown";
  const issues = camera?.qualityIssues ?? qualityIssues ?? [];
  const camStatus = camera?.status;
  const freshnessRu =
    freshness === "Fresh" ? "актуальна" : freshness === "Stale" ? "устарела" : "нет данных";

  if (staticMode && freshness === "Fresh") {
    return (
      <div className="row wrap" style={{ marginBottom: 12, gap: 8 }}>
        <Badge color="green">Статический срез CV · Видимость в норме</Badge>
      </div>
    );
  }

  if (camStatus === "running" && freshness === "Fresh" && status === "ok") {
    return (
      <div className="row wrap" style={{ marginBottom: 12, gap: 8 }}>
        <Badge color="green">Видимость в норме · Актуальность: {freshnessRu}</Badge>
      </div>
    );
  }

  if (freshness === "Stale" || status === "critical" || status === "degraded") {
    return (
      <div className="zone-error" role="status" style={{ marginBottom: 14 }}>
        <Icon name="alert" />{" "}
        <strong>Качество видеопотока ({freshnessRu}):</strong>{" "}
        {issues.length > 0
          ? issues.join("; ")
          : "поток устарел или видимость снижена — показатели могут быть неполными."}
      </div>
    );
  }

  if (camStatus && camStatus !== "running") {
    return (
      <div className="recommendation" style={{ marginBottom: 14 }}>
        <Icon name="info" />
        <span>
          <strong>Актуальность данных: {freshnessRu}</strong> — наблюдение камеры остановлено или не
          запущено; отображаются последние сохранённые данные из БД.
        </span>
      </div>
    );
  }

  return null;
}
