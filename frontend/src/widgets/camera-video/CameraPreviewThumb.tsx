import { useState } from "react";
import { Badge, type BadgeColor } from "@/shared/ui/Badge";
import { Icon } from "@/shared/ui/Icon";

interface CameraPreviewThumbProps {
  previewUrl?: string;
  posterUrl?: string;
  title: string;
  cameraCode: string;
  statusLabel?: string;
  badgeColor?: BadgeColor;
}

/** Compressed 1-frame-per-5s processed video thumbnail with poster/icon fallback. */
export function CameraPreviewThumb({
  previewUrl,
  posterUrl,
  title,
  cameraCode,
  statusLabel,
  badgeColor = "",
}: CameraPreviewThumbProps) {
  const [videoFailed, setVideoFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  return (
    <div className="camera-preview-box">
      {previewUrl && !videoFailed ? (
        <video
          className="camera-preview-media"
          src={previewUrl}
          poster={posterUrl}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          aria-label={title}
          onError={() => setVideoFailed(true)}
        />
      ) : posterUrl && !posterFailed ? (
        <img
          className="camera-preview-media"
          src={posterUrl}
          alt={title}
          onError={() => setPosterFailed(true)}
        />
      ) : (
        <Icon name="camera" />
      )}
      <span className="camera-id">{cameraCode}</span>
      {statusLabel ? <Badge color={badgeColor}>{statusLabel}</Badge> : null}
    </div>
  );
}
