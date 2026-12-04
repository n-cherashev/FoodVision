import { useEffect } from "react";
import type { VideoScenario } from "@/shared/api/contracts";
import { formatVideoSeconds } from "@/shared/lib/format";
import { getVenueName } from "@/shared/mocks/directory";
import { useVideoTimeline } from "@/features/video-sync/useVideoTimeline";

interface CameraVideoPanelProps {
  scenario: VideoScenario;
  currentTime: number;
  onTimeChange: (seconds: number) => void;
  focusSeconds?: number;
  compact?: boolean;
}

export function CameraVideoPanel({
  scenario,
  currentTime,
  onTimeChange,
  focusSeconds,
  compact = false,
}: CameraVideoPanelProps) {
  const {
    videoRef,
    videoMode,
    switchMode,
    seekTo,
    handleLoadedMetadata,
    handleTimeSync,
  } = useVideoTimeline({
    currentTime,
    durationSeconds: scenario.durationSeconds,
    onTimeChange,
  });

  useEffect(() => {
    if (focusSeconds !== undefined) {
      seekTo(focusSeconds, false);
    }
  }, [focusSeconds, seekTo]);

  const activeSrc = videoMode === "source" ? scenario.sourceUrl : scenario.processedUrl;

  return (
    <div className={`video-widget ${compact ? "is-compact" : ""}`}>
      <div className="video-controls-bar">
        <div className="segmented" role="group" aria-label="Режим видео">
          <button
            type="button"
            aria-pressed={videoMode === "source"}
            onClick={() => switchMode("source")}
          >
            Оригинал
          </button>
          <button
            type="button"
            aria-pressed={videoMode === "processed"}
            onClick={() => switchMode("processed")}
          >
            AI-разметка
          </button>
        </div>
        <div className="row">
          <span className="video-time-pill num">
            {formatVideoSeconds(currentTime)} / {formatVideoSeconds(scenario.durationSeconds)}
          </span>
          <button
            type="button"
            className="btn ghost small-btn"
            onClick={() => seekTo(0, true)}
          >
            С начала
          </button>
        </div>
      </div>

      <div className="video-player-box">
        <video
          ref={videoRef}
          src={activeSrc}
          poster={scenario.posterUrl}
          controls
          playsInline
          preload="metadata"
          aria-label={
            videoMode === "source"
              ? `${scenario.title} — оригинал`
              : `${scenario.title} — видео с AI-разметкой`
          }
          onLoadedMetadata={(e) => handleLoadedMetadata(e.currentTarget)}
          onTimeUpdate={(e) => handleTimeSync(e.currentTarget.currentTime)}
          onSeeked={(e) => handleTimeSync(e.currentTarget.currentTime)}
        />
        {videoMode === "processed" ? (
          <span className="video-mode-badge">AI · ОБРАБОТАНО</span>
        ) : null}
      </div>

      <div className="video-caption">
        <strong>Основной зал · CAM 01</strong>
        <span>
          {getVenueName(scenario.venueId)} · метрики синхронизированы с видео
        </span>
      </div>
    </div>
  );
}
