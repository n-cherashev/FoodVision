import { Link } from "react-router-dom";
import type { ModuleId } from "@/shared/api/contracts";
import { getVenueName } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
import { Icon } from "@/shared/ui/Icon";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";
import { aggregateHourlyOccupancy } from "@/shared/api/backendClient";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { PageHead } from "@/widgets/app-shell/PageHead";
import { CameraPreviewThumb } from "@/widgets/camera-video/CameraPreviewThumb";

interface CameraChooserPageProps {
  moduleId: ModuleId | "staff";
}

export function CameraChooserPage({ moduleId }: CameraChooserPageProps) {
  const { restaurant, period, periodLabel, dataDate, url } = useRouter();
  const {
    modules,
    cameras,
    scenariosByVenue,
    allTables,
    hourlyOccupancyByVenue,
    allEvents,
    reviews,
    rules,
    saveReport,
    openZoneEditor,
    startObservation,
    stopObservation,
  } = useAppData();

  const mod =
    moduleId === "staff"
      ? {
          id: "staff" as const,
          name: "Работа персонала",
          icon: "staff" as const,
          intro:
            "Обезличенный контроль присутствия на стационарных постах, перерывов и использования телефона по зонам и ролям.",
        }
      : modules[moduleId];
  const visibleCameras =
    moduleId === "staff" ? cameras : cameras.filter((c) => c.modules.includes(moduleId));

  function handleExport() {
    const report = createAndDownloadReport({
      module: moduleId === "staff" ? "service" : moduleId,
      withMetrics: true,
      withEvents: true,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: null,
      tables: allTables,
      hourlyOccupancy: aggregateHourlyOccupancy(hourlyOccupancyByVenue, restaurant),
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead
        title={mod.name}
        subtitle={mod.intro}
        backTo={url("home")}
        backLabel="Вернуться к мониторингу"
        onExport={handleExport}
      />

      <div className="view-heading spread wrap">
        <div>
          <h2>Выберите камеру</h2>
          <p className="muted small" style={{ marginTop: 7 }}>
            Разметьте зоны столов и запустите наблюдение камеры, чтобы получать метрики в реальном времени.
          </p>
        </div>
        <Badge>Камер: {visibleCameras.length}</Badge>
      </div>

      <div className="camera-grid">
        {visibleCameras.map((cam) => {
          const isRunning = cam.status === "running";
          const zonesCount = cam.zonesCount ?? 0;
          const badgeColor = isRunning ? "green" : zonesCount > 0 ? "amber" : "";
          const statusLabel = isRunning
            ? "Наблюдение активно"
            : zonesCount > 0
              ? `Готово (${zonesCount} зон)`
              : "Зоны не заданы";
          const scenario = scenariosByVenue[cam.venueId];

          return (
            <div key={`${cam.venueId}-${cam.id}`} className="camera-card">
              <Link
                className="camera-card-link"
                to={url(moduleId, { restaurant: cam.venueId, camera: cam.id })}
              >
                <div className="camera-illustration">
                  <CameraPreviewThumb
                    previewUrl={scenario?.previewUrl}
                    posterUrl={scenario?.posterUrl}
                    title={`${cam.name} · ${getVenueName(cam.venueId)}`}
                    cameraCode={cam.code}
                    statusLabel={statusLabel}
                    badgeColor={badgeColor}
                  />
                </div>
                <div className="camera-card-body">
                  <h2>{cam.name}</h2>
                  <p>
                    {getVenueName(cam.venueId)}
                    <br />
                    {cam.videoFilename ? `${cam.videoFilename} · ` : ""}
                    {cam.zone}
                  </p>
                  <div className="camera-card-bottom">
                    <span>Открыть аналитику</span>
                    <Icon name={mod.icon} />
                  </div>
                </div>
              </Link>
              <div className="camera-card-actions">
                <button
                  type="button"
                  className="btn ghost small-btn"
                  onClick={() => openZoneEditor(cam.venueId, cam.id)}
                >
                  Разметка зон
                </button>
                {isRunning ? (
                  <button
                    type="button"
                    className="btn ghost small-btn"
                    onClick={() => void stopObservation(cam.venueId, cam.id)}
                  >
                    Остановить
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => {
                      if (zonesCount === 0) {
                        openZoneEditor(cam.venueId, cam.id);
                      } else {
                        void startObservation(cam.venueId, cam.id);
                      }
                    }}
                  >
                    {zonesCount === 0 ? "Настроить и запустить" : "Запустить"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
