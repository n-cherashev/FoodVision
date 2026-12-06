import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Camera } from "@/shared/api/contracts";
import { Icon } from "@/shared/ui/Icon";

interface ModulePageHeadProps {
  title: string;
  backTo: string;
  backLabel?: string;
  cameras: Camera[];
  selectedCameraId: string;
  onSelectCamera: (cameraId: string) => void;
  zoneMeta?: string;
  extra?: ReactNode;
  onExport: () => void;
}

export function ModulePageHead({
  title,
  backTo,
  backLabel = "Вернуться к выбору камер",
  cameras,
  selectedCameraId,
  onSelectCamera,
  zoneMeta,
  extra,
  onExport,
}: ModulePageHeadProps) {
  const activeCamera = cameras.find((c) => c.id === selectedCameraId) ?? cameras[0];
  const metaText = zoneMeta ?? activeCamera?.zone ?? "Зона камеры";

  return (
    <div className="module-head">
      <div className="module-head-capsule">
        <Link className="back-btn" to={backTo} aria-label={backLabel} title={backLabel}>
          <Icon name="back" />
        </Link>

        <h1>{title}</h1>

        {cameras.length > 0 ? (
          <>
            <span className="head-divider" aria-hidden="true" />
            <label className="sr-only" htmlFor="module-camera-select">
              Камера
            </label>
            <select
              id="module-camera-select"
              className="control head-camera-select"
              value={activeCamera?.id ?? selectedCameraId}
              onChange={(e) => onSelectCamera(e.target.value)}
            >
              {cameras.map((cam) => (
                <option key={`${cam.venueId}-${cam.id}`} value={cam.id}>
                  {cam.code} | {cam.name}
                </option>
              ))}
            </select>
          </>
        ) : null}

        {metaText ? (
          <>
            <span className="head-divider" aria-hidden="true" />
            <span className="head-meta">{metaText}</span>
          </>
        ) : null}
      </div>

      <div className="module-head-actions">
        {extra}
        <button
          type="button"
          className="btn"
          aria-label="Выгрузить аналитику в Excel"
          onClick={onExport}
        >
          <Icon name="download" />
          <span>Выгрузить Excel</span>
        </button>
      </div>
    </div>
  );
}
