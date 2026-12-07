import { useEffect } from "react";
import type { VideoScenario } from "@/shared/api/contracts";
import { formatVideoSeconds } from "@/shared/lib/format";
import { getVenueName } from "@/shared/mocks/directory";
import { useVideoTimeline } from "@/features/video-sync/useVideoTimeline";
import { useAppData } from "@/app/providers/DataProvider";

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
  const { staticMode, openZoneEditor, startObservation, stopObservation } = useAppData();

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

  const cameraStatus = scenario.cameraStatus ?? "idle";
  const zonesCount = scenario.zonesCount ?? 0;
  const isRunning = cameraStatus === "running";
  const showLiveStream =
    videoMode === "processed" && isRunning && Boolean(scenario.streamUrl) && !staticMode;
  const showProcessedClip =
    videoMode === "processed" && !showLiveStream && (staticMode || (!isRunning && Boolean(scenario.processedUrl)));

  useEffect(() => {
    if (focusSeconds !== undefined) {
      if (!isRunning && !staticMode && videoMode !== "source") {
        switchMode("source");
      }
      seekTo(focusSeconds, false);
    }
  }, [focusSeconds, isRunning, seekTo, staticMode, switchMode, videoMode]);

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

        <div className="row wrap">
          <span className="video-time-pill num">
            {formatVideoSeconds(currentTime)} / {formatVideoSeconds(scenario.durationSeconds)}
          </span>
          <button
            type="button"
            className="btn ghost small-btn"
            onClick={() => openZoneEditor(scenario.venueId, scenario.cameraId)}
          >
            Зоны ({zonesCount})
          </button>
          {staticMode ? null : isRunning ? (
            <button
              type="button"
              className="btn ghost small-btn"
              onClick={() => void stopObservation(scenario.venueId, scenario.cameraId)}
            >
              Стоп
            </button>
          ) : (
            <button
              type="button"
              className="btn small-btn"
              onClick={() => {
                if (zonesCount === 0) {
                  openZoneEditor(scenario.venueId, scenario.cameraId);
                } else {
                  void startObservation(scenario.venueId, scenario.cameraId);
                }
              }}
            >
              {zonesCount === 0 ? "Настроить зоны" : "Запустить"}
            </button>
          )}
        </div>
      </div>

      <div className="video-player-box">
        {videoMode === "source" ? (
          <video
            ref={videoRef}
            src={scenario.sourceUrl}
            poster={scenario.posterUrl}
            controls
            loop
            playsInline
            preload="metadata"
            aria-label={`${scenario.title} — оригинал`}
            onLoadedMetadata={(e) => handleLoadedMetadata(e.currentTarget)}
            onTimeUpdate={(e) => handleTimeSync(e.currentTarget.currentTime)}
            onSeeked={(e) => handleTimeSync(e.currentTarget.currentTime)}
          />
        ) : showLiveStream ? (
          <>
            <img
              className="live-stream-img"
              src={scenario.streamUrl}
              alt={`${scenario.title} — живой поток AI-аналитики`}
            />
            <span className="video-mode-badge">LIVE · AI-ПОТОК</span>
          </>
        ) : showProcessedClip ? (
          <video
            ref={videoRef}
            src={scenario.processedUrl}
            poster={scenario.posterUrl}
            controls
            loop
            playsInline
            preload="metadata"
            aria-label={`${scenario.title} — AI-разметка`}
            onLoadedMetadata={(e) => handleLoadedMetadata(e.currentTarget)}
            onTimeUpdate={(e) => handleTimeSync(e.currentTarget.currentTime)}
            onSeeked={(e) => handleTimeSync(e.currentTarget.currentTime)}
          />
        ) : (
          <div className="video-status-overlay">
            <img
              className="live-stream-poster"
              src={scenario.posterUrl}
              alt={scenario.title}
            />
            <div className="video-status-card">
              <strong>
                {cameraStatus === "starting"
                  ? "Запуск пайплайна аналитики…"
                  : zonesCount === 0
                    ? "Зоны столов ещё не заданы"
                    : "Наблюдение не запущено"}
              </strong>
              <p className="muted small">
                {scenario.cameraError
                  ? scenario.cameraError
                  : zonesCount === 0
                    ? "Разметьте столы на кадре камеры и сохраните их в БД."
                    : `Размечено зон: ${zonesCount}. Нажмите «Запустить наблюдение», чтобы начать поток CV.`}
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn ghost small-btn"
                  onClick={() => openZoneEditor(scenario.venueId, scenario.cameraId)}
                >
                  Настроить зоны
                </button>
                {zonesCount > 0 ? (
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => void startObservation(scenario.venueId, scenario.cameraId)}
                  >
                    Запустить наблюдение
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="video-caption">
        <strong>Основной зал · CAM 01</strong>
        <span>
          {getVenueName(scenario.venueId)} ·{" "}
          {isRunning
            ? "данные поступают с backend в реальном времени"
            : staticMode
              ? "предрасчитанная запись с CV-разметкой"
              : "камера готова к запуску"}
        </span>
      </div>
    </div>
  );
}
