import { useEffect, useState, type ChangeEvent, type DragEvent } from "react";
import { SetupEditor } from "./SetupEditor";
import { RestaurantStatusPanel } from "./RestaurantStatusPanel";
import { uploadVideoFile, saveTableZones } from "../api";
import type { TableZone } from "../types";

const analyticsUrl = import.meta.env.VITE_ANALYTICS_URL || "http://localhost:5000";

interface VideoFileAnalysisPageProps {
  initialZones: TableZone[];
}

type Step = "select" | "layout" | "playback";
type StreamLayout = "split" | "video_only" | "status_only";

export function VideoFileAnalysisPage({ initialZones }: VideoFileAnalysisPageProps) {
  const [step, setStep] = useState<Step>("select");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>("");
  const [videoName, setVideoName] = useState<string>("");
  const [customZones, setCustomZones] = useState<TableZone[]>(initialZones);
  const [isDragOver, setIsDragOver] = useState(false);

  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [frameDimensions, setFrameDimensions] = useState<{ width: number; height: number }>({
    width: 1280,
    height: 720,
  });
  const [frameExtractionLoading, setFrameExtractionLoading] = useState(false);

  const [streamLayout, setStreamLayout] = useState<StreamLayout>("split");
  const [streamKey, setStreamKey] = useState<number>(() => Date.now());
  const [streamError, setStreamError] = useState(false);
  const [syncingToServer, setSyncingToServer] = useState(false);
  const [syncMessage, setSyncMessage] = useState<{ kind: "info" | "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (initialZones.length > 0 && customZones.length === 0) {
      setCustomZones(initialZones);
    }
  }, [initialZones, customZones.length]);

  useEffect(() => {
    return () => {
      if (videoUrl.startsWith("blob:")) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [videoUrl]);

  async function extractFrameFromVideoUrl(url: string): Promise<{ url: string; width: number; height: number }> {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.preload = "auto";
      video.muted = true;
      video.playsInline = true;
      video.src = url;

      video.onloadedmetadata = () => {
        video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
      };

      video.onseeked = () => {
        const canvas = document.createElement("canvas");
        const w = video.videoWidth || 1280;
        const h = video.videoHeight || 720;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
          resolve({ url: dataUrl, width: w, height: h });
        } else {
          reject(new Error("Не удалось получить контекст канваса"));
        }
      };

      video.onerror = () => {
        reject(new Error("Не удалось загрузить стоп-кадр из видео"));
      };
    });
  }

  async function processSelectedFile(file: File) {
    if (videoUrl.startsWith("blob:")) {
      URL.revokeObjectURL(videoUrl);
    }

    const objUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoUrl(objUrl);
    setVideoName(file.name);
    setSyncMessage(null);

    setFrameExtractionLoading(true);
    try {
      const extracted = await extractFrameFromVideoUrl(objUrl);
      setFrameUrl(extracted.url);
      setFrameDimensions({ width: extracted.width, height: extracted.height });
      setStep("layout");
    } catch {
      setStep("layout");
    } finally {
      setFrameExtractionLoading(false);
    }
  }

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  }

  async function handleApplyZonesAndStartAnalysis(newZones: TableZone[]) {
    if (!videoFile) {
      setSyncMessage({ kind: "error", text: "Сначала выберите видеофайл с компьютера." });
      setStep("select");
      return;
    }

    setCustomZones(newZones);
    setSyncingToServer(true);
    setSyncMessage({
      kind: "info",
      text: `Загрузка «${videoName}» и применение разметки (${newZones.length} столов) в AI-сервисе...`,
    });
    try {
      await uploadVideoFile(videoFile);
      await saveTableZones(newZones);
      setStreamKey(Date.now());
      setStreamError(false);
      setStep("playback");
      setSyncMessage({
        kind: "success",
        text: `Анализ запущен: «${videoName}» · ${newZones.length} зон столов.`,
      });
    } catch (err) {
      setSyncMessage({
        kind: "error",
        text: `Ошибка запуска анализа: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setSyncingToServer(false);
    }
  }

  async function handleRestartStream() {
    if (!videoFile) return;
    setSyncingToServer(true);
    setSyncMessage({ kind: "info", text: `Перезапуск анализа «${videoName}»...` });
    try {
      await uploadVideoFile(videoFile);
      await saveTableZones(customZones);
      setStreamKey(Date.now());
      setStreamError(false);
      setSyncMessage({ kind: "success", text: `Видеопоток «${videoName}» перезапущен.` });
    } catch (err) {
      setSyncMessage({
        kind: "error",
        text: `Ошибка перезапуска: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setSyncingToServer(false);
    }
  }

  return (
    <div className="video-file-page-container">
      <div className="file-workflow-bar">
        <div className="workflow-title-block">
          <p className="rv-eyebrow">Видеоанализ записи</p>
          <h2>Анализ видеофайла с ПК</h2>
        </div>

        <div className="step-pill-group" role="tablist" aria-label="Этапы анализа">
          <button
            type="button"
            className={`step-pill ${step === "select" ? "active" : ""}`}
            onClick={() => setStep("select")}
          >
            <span className="step-num">01</span> Загрузка видео
          </button>
          <button
            type="button"
            className={`step-pill ${step === "layout" ? "active" : ""}`}
            onClick={() => videoFile && setStep("layout")}
            disabled={!videoFile}
          >
            <span className="step-num">02</span> Разметка столов ({customZones.length})
          </button>
          <button
            type="button"
            className={`step-pill ${step === "playback" ? "active" : ""}`}
            onClick={() => videoFile && setStep("playback")}
            disabled={!videoFile}
          >
            <span className="step-num">03</span> Мониторинг и метрики
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className={`workflow-alert ${syncMessage.kind}`}>
          {syncMessage.text}
        </div>
      )}

      {step === "select" && (
        <div className="file-selection-panel">
          <div
            className={`file-dropzone-box ${isDragOver ? "drag-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
          >
            <div className="dropzone-badge">MP4 · MOV · MKV · AVI</div>
            <h3>Перетащите видеофайл сюда</h3>
            <p>
              Выберите видеозапись с компьютера. После выбора файла вы сможете
              автоматически определить столы или уточнить полигоны перед запуском AI-анализа.
            </p>

            <label className="primary-button pick-file-btn">
              Выбрать файл с ПК
              <input
                type="file"
                accept="video/*"
                style={{ display: "none" }}
                onChange={handleFileSelected}
              />
            </label>

            {frameExtractionLoading && (
              <p className="frame-extraction-status">Извлечение опорного кадра из видео...</p>
            )}
          </div>

          <div className="current-file-meta-card">
            <h4>Выбранный файл</h4>
            {videoFile ? (
              <>
                <p className="mono-filename">{videoName}</p>
                <div className="file-meta-rows">
                  <span>Размер</span>
                  <strong className="mono">{(videoFile.size / (1024 * 1024)).toFixed(1)} МБ</strong>
                </div>
                <div className="file-meta-rows">
                  <span>Разрешение</span>
                  <strong className="mono">{frameDimensions.width} × {frameDimensions.height}</strong>
                </div>
                <button
                  type="button"
                  className="primary-button proceed-btn"
                  onClick={() => setStep("layout")}
                >
                  Далее: разметка столов →
                </button>
              </>
            ) : (
              <p className="no-file-placeholder">
                Файл ещё не выбран. Загрузите видеозапись слева, чтобы перейти к разметке.
              </p>
            )}
          </div>
        </div>
      )}

      {step === "layout" && (
        <div className="file-layout-editor-pane">
          <div className="layout-editor-actions-strip">
            <button
              type="button"
              className="secondary-button"
              onClick={() => setStep("select")}
            >
              ← Сменить файл ({videoName})
            </button>

            <button
              type="button"
              className="primary-button"
              disabled={syncingToServer}
              onClick={() => void handleApplyZonesAndStartAnalysis(customZones)}
            >
              {syncingToServer ? "Запуск AI-анализа..." : "Запустить AI-анализ →"}
            </button>
          </div>

          <SetupEditor
            videoSource={videoUrl}
            initialFrameUrl={frameUrl}
            initialFrameDimensions={frameDimensions}
            initialZones={customZones}
            onSaveZones={(newZones) => void handleApplyZonesAndStartAnalysis(newZones)}
            title={`Разметка столов · ${videoName}`}
            subtitle="Выберите кадр на таймлайне, используйте автодетект столов YOLO или настройте вершины полигонов вручную."
            saveButtonLabel="Применить и запустить анализ"
            showSaveDbButton={false}
            showVideoUpload={false}
          />
        </div>
      )}

      {step === "playback" && (
        <div className="file-playback-pane">
          <div className="playback-top-controls">
            <div className="playback-file-info">
              <span className="live-indicator">
                <span className="live-pulse" /> LIVE
              </span>
              <span className="mono">{videoName}</span>
              <span className="zones-count-pill">{customZones.length} столов</span>
            </div>

            <div className="playback-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setStep("layout")}
              >
                Изменить разметку
              </button>

              <button
                type="button"
                className="secondary-button"
                onClick={() => void handleRestartStream()}
                disabled={syncingToServer}
              >
                {syncingToServer ? "Обновление..." : "Перезапустить анализ"}
              </button>
            </div>
          </div>

          <div className="viewer-mode-bar">
            <div className="stream-layout-toggles">
              <span className="layout-toggle-label">Макет:</span>
              <button
                type="button"
                className={`layout-btn ${streamLayout === "split" ? "active" : ""}`}
                onClick={() => setStreamLayout("split")}
              >
                Видео + Статус
              </button>
              <button
                type="button"
                className={`layout-btn ${streamLayout === "video_only" ? "active" : ""}`}
                onClick={() => setStreamLayout("video_only")}
              >
                Только видео
              </button>
              <button
                type="button"
                className={`layout-btn ${streamLayout === "status_only" ? "active" : ""}`}
                onClick={() => setStreamLayout("status_only")}
              >
                Только статус
              </button>
            </div>
          </div>

          <div className="stream-frame-container">
            <div className={`ai-stream-split-layout layout-${streamLayout}`}>
              {(streamLayout === "split" || streamLayout === "video_only") && (
                <div className="stream-video-pane">
                  <div className="stream-video-header">
                    <span className="video-stream-badge">AI-поток · {videoName}</span>
                    <span className="stream-fps-badge">YOLO11 Pose + Dish · {customZones.length} зон</span>
                  </div>

                  {!streamError ? (
                    <img
                      key={streamKey}
                      src={`${analyticsUrl}/stream/video?t=${streamKey}`}
                      alt="AI Video Stream"
                      className="ai-stream-img"
                      onError={() => setStreamError(true)}
                    />
                  ) : (
                    <div className="stream-fallback">
                      <p>Сервер видеоаналитики ({analyticsUrl}) недоступен или перезапускается.</p>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setStreamError(false);
                          setStreamKey(Date.now());
                        }}
                      >
                        Повторить подключение
                      </button>
                    </div>
                  )}

                  <div className="stream-footer-info">
                    <span>Источник: <strong className="mono">{videoName}</strong></span>
                    <span>Посадка · Персонал · Посуда · SLA</span>
                  </div>
                </div>
              )}

              {(streamLayout === "split" || streamLayout === "status_only") && (
                <div className="stream-status-pane">
                  <RestaurantStatusPanel />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
