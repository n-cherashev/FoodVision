import { Link } from "react-router-dom";
import type { ModuleId } from "@/shared/api/contracts";
import { getVenueName } from "@/shared/mocks/directory";
import { Badge } from "@/shared/ui/Badge";
import { Icon } from "@/shared/ui/Icon";
import { useAppData } from "@/app/providers/DataProvider";
import { useRouter } from "@/app/router/RouterContext";
import { createAndDownloadReport } from "@/features/report-export/exportWorkbook";
import { PageHead } from "@/widgets/app-shell/PageHead";

interface CameraChooserPageProps {
  moduleId: ModuleId;
}

export function CameraChooserPage({ moduleId }: CameraChooserPageProps) {
  const { restaurant, period, periodLabel, dataDate, url } = useRouter();
  const {
    dataSource,
    modules,
    allTables,
    staff,
    allEvents,
    reviews,
    rules,
    saveReport,
  } = useAppData();

  const mod = modules[moduleId];
  const visibleCameras = dataSource.getCameras(restaurant, moduleId);

  function handleExport() {
    const report = createAndDownloadReport({
      module: moduleId,
      withMetrics: true,
      withEvents: true,
      scope: restaurant,
      period,
      periodLabel,
      dataDate,
      cameraId: null,
      tables: allTables,
      staff,
      events: allEvents,
      reviews,
      rules,
    });
    saveReport(report);
  }

  return (
    <>
      <PageHead title={mod.name} subtitle={mod.intro} onExport={handleExport} />

      <div className="view-heading spread wrap">
        <div>
          <h2>Выберите камеру</h2>
          <p className="muted small" style={{ marginTop: 7 }}>
            Показаны камеры, на которых подключено направление «{mod.name}».
          </p>
        </div>
        <Badge>Камер: {visibleCameras.length}</Badge>
      </div>

      <div className="camera-grid">
        {visibleCameras.map((cam) => (
          <Link
            key={`${cam.venueId}-${cam.id}`}
            className="camera-card"
            to={url(moduleId, { restaurant: cam.venueId, camera: cam.id })}
          >
            <div className="camera-illustration">
              <span className="camera-id">{cam.code}</span>
              <Icon name="camera" />
              <Badge color="green">Видео подключено</Badge>
            </div>
            <div className="camera-card-body">
              <h2>{cam.name}</h2>
              <p>
                {getVenueName(cam.venueId)}
                <br />
                {cam.zone}
              </p>
              <div className="camera-card-bottom">
                <span>Открыть аналитику</span>
                <Icon name={mod.icon} />
              </div>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
