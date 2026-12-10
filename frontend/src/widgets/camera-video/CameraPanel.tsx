import type { Camera, VideoScenario } from "@/shared/api/contracts";
import { formatVideoSeconds } from "@/shared/lib/format";
import { Panel } from "@/shared/ui/Panel";
import { CameraVideoPanel } from "@/widgets/camera-video/CameraVideoPanel";

interface CameraPanelProps {
  cameras: Camera[];
  activeCameraId: string;
  subtitle?: string;
  scenario: VideoScenario;
  currentTime: number;
  onTimeChange: (seconds: number) => void;
  onSelectCamera: (cameraId: string) => void;
}

export function CameraPanel({
  cameras,
  activeCameraId,
  subtitle = "Текущая зона наблюдения",
  scenario,
  currentTime,
  onTimeChange,
  onSelectCamera,
}: CameraPanelProps) {
  return (
    <Panel
      className="camera-panel"
      title="Камера"
      subtitle={subtitle}
      right={
        <label className="select-control">
          <span className="sr-only">Выбрать камеру</span>
          <select
            value={activeCameraId}
            onChange={(event) => onSelectCamera(event.target.value)}
            aria-label="Камера"
          >
            {cameras.map((camera) => (
              <option key={`${camera.venueId}-${camera.id}`} value={camera.id}>
                {camera.code} | {camera.name}
              </option>
            ))}
          </select>
        </label>
      }
      note={`Текущая секунда ролика: ${formatVideoSeconds(currentTime)}`}
    >
      <div className="panel-body">
        <CameraVideoPanel
          scenario={scenario}
          currentTime={currentTime}
          onTimeChange={onTimeChange}
        />
      </div>
    </Panel>
  );
}
