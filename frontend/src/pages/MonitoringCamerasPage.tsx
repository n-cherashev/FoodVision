import { Link } from "react-router-dom";
import { getVenueName } from "@/shared/mocks/directory";
import { Icon } from "@/shared/ui/Icon";
import { AssistantEntry } from "@/shared/ui/AssistantEntry";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";
import { CameraPreviewThumb } from "@/widgets/camera-video/CameraPreviewThumb";

const MONITORING_MODULES = ["tables", "service", "occupancy"] as const;

function seatsLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} место`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} места`;
  return `${count} мест`;
}

export function MonitoringCamerasPage() {
  const { restaurant, url } = useRouter();
  const { cameras, allTables, scenariosByVenue, openAssistantModal } = useAppData();

  const visibleCameras = cameras.filter(
    (camera) =>
      (restaurant === "all" || camera.venueId === restaurant) &&
      MONITORING_MODULES.some((moduleId) => camera.modules.includes(moduleId))
  );

  return (
    <>
      <div className="page-heading">
        <Link className="page-back" to={url("home")} aria-label="На дашборд">
          <Icon name="back" />
        </Link>
        <h1>Все камеры</h1>
      </div>

      <div className="camera-heading">
        <div>
          <h2>Выберите камеру</h2>
          <p>
            Разметьте зоны столов и запустите наблюдение камеры, чтобы получать метрики в
            реальном времени.
          </p>
        </div>
        <span className="camera-count">Камер: {visibleCameras.length}</span>
      </div>

      <div className="camera-grid">
        {visibleCameras.map((cam, index) => {
          const scenario = scenariosByVenue[cam.venueId];
          const venueTables = allTables.filter(
            (table) => table.venue === cam.venueId && table.camera === cam.id
          );
          const tablesCount = venueTables.length;
          const seatsCount = venueTables.reduce((sum, table) => sum + table.capacity, 0);
          const isRunning = cam.status === "running";
          const statusLabel =
            cam.status === "error"
              ? "Ошибка"
              : cam.status === "starting"
                ? "Запуск"
                : isRunning
                  ? "Доступна"
                  : "Остановлена";
          const statusTone =
            cam.status === "error" ? "red" : isRunning ? "green" : "amber";

          return (
            <article className="camera-card" key={`${cam.venueId}-${cam.id}-${index}`}>
              <div className="camera-preview">
                <CameraPreviewThumb
                  previewUrl={scenario?.previewUrl}
                  posterUrl={scenario?.posterUrl}
                  title={`${cam.name} · ${getVenueName(cam.venueId)}`}
                  cameraCode={cam.code}
                  statusLabel={statusLabel}
                  badgeColor={statusTone === "green" ? "green" : statusTone === "red" ? "red" : "amber"}
                />
              </div>
              <div className="camera-description">
                <h3>{cam.name}</h3>
                <p>{getVenueName(cam.venueId)}</p>
                <p>
                  {tablesCount > 0
                    ? `Столы 1–${tablesCount} · ${seatsLabel(seatsCount)}`
                    : cam.zone}
                </p>
                <Link
                  className="camera-open"
                  to={url("service", { restaurant: cam.venueId, camera: cam.id })}
                >
                  <span>Открыть аналитику</span>
                  <Icon name="chevron" />
                </Link>
              </div>
            </article>
          );
        })}
      </div>

      <AssistantEntry onClick={openAssistantModal} />
    </>
  );
}
