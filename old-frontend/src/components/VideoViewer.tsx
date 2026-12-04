import { forwardRef, useEffect, useState, type ChangeEvent } from "react";
import { uploadVideoFile, fetchCurrentVideoInfo } from "../api";
import { RestaurantStatusPanel } from "./RestaurantStatusPanel";
import type { DetectedTable, OrderDetails } from "../types";

const analyticsStreamUrl = import.meta.env.VITE_ANALYTICS_URL || "http://localhost:5000";

interface VideoViewerProps {
  source?: string;
  tables: DetectedTable[];
  orders?: OrderDetails[];
  currentTime?: number;
  onTimeUpdate?(currentTime: number): void;
}

type StreamLayout = "split" | "video_only" | "status_only";

export const VideoViewer = forwardRef<HTMLVideoElement, VideoViewerProps>(function VideoViewer(
  { source, tables, orders = [], currentTime = 0, onTimeUpdate },
  ref,
) {
  const [viewMode, setViewMode] = useState<"stream" | "video">("stream");
  const [streamLayout, setStreamLayout] = useState<StreamLayout>("split");
  const [streamError, setStreamError] = useState(false);

  const [videoSource, setVideoSource] = useState<string>(
    source && !source.includes("/stream") ? source : ""
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [activeFileName, setActiveFileName] = useState<string>("Активный поток");
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  useEffect(() => {
    void fetchCurrentVideoInfo()
      .then((info) => {
        if (info.filename) {
          setActiveFileName(info.filename);
        }
        if (info.url && (!source || source.includes("/stream"))) {
          setVideoSource(info.url);
        }
      })
      .catch(() => {});
  }, [source]);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setActiveFileName(file.name);
    const localUrl = URL.createObjectURL(file);
    setVideoSource(localUrl);
    setUploadStatus(`Выбран файл «${file.name}». Нажмите «Загрузить в аналитику» для запуска.`);
  }

  async function handleUploadToServer() {
    if (!selectedFile) return;
    setUploading(true);
    setUploadStatus(`Загрузка «${selectedFile.name}» в сервис аналитики...`);
    try {
      await uploadVideoFile(selectedFile);
      setUploadStatus(`Файл «${selectedFile.name}» загружен и запущен в обработку.`);
    } catch (err) {
      setUploadStatus(`Ошибка загрузки: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="viewer-wrapper">
      <div className="viewer-mode-bar">
        <div className="mode-toggle-group">
          <button
            type="button"
            className={`mode-btn ${viewMode === "stream" ? "active" : ""}`}
            onClick={() => {
              setViewMode("stream");
              setStreamError(false);
            }}
          >
            AI-трансляция
          </button>
          <button
            type="button"
            className={`mode-btn ${viewMode === "video" ? "active" : ""}`}
            onClick={() => setViewMode("video")}
          >
            Локальный плеер
          </button>
        </div>

        {viewMode === "stream" && (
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
            <span className="live-pill">
              <span className="live-dot" /> LIVE MJPEG
            </span>
          </div>
        )}
      </div>

      {viewMode === "stream" ? (
        <div className="stream-frame-container">
          {streamError ? (
            <div className="stream-fallback">
              <p>AI-трансляция временно недоступна (порт 5000).</p>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setStreamError(false)}
              >
                Повторить подключение
              </button>
            </div>
          ) : (
            <div className={`ai-stream-split-layout layout-${streamLayout}`}>
              {(streamLayout === "split" || streamLayout === "video_only") && (
                <div className="stream-video-pane">
                  <div className="stream-video-header">
                    <span className="video-stream-badge">
                      Камера · <strong className="mono">{activeFileName}</strong>
                    </span>
                    <span className="stream-fps-badge">YOLO11 Pose + Dish</span>
                  </div>
                  <img
                    src={`${analyticsStreamUrl}/stream/video`}
                    alt="AI видеопоток зала"
                    className="ai-stream-img"
                    onError={() => setStreamError(true)}
                  />
                  <div className="stream-footer-info">
                    <span>Посадка гостей · Детекция персонала · Контроль SLA и уборки</span>
                  </div>
                </div>
              )}

              {(streamLayout === "split" || streamLayout === "status_only") && (
                <div className="stream-status-pane">
                  <RestaurantStatusPanel />
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="video-playback-container">
          <div className="video-upload-toolbar">
            <div className="toolbar-left">
              <label className="secondary-button file-picker-label">
                Выбрать файл с ПК
                <input
                  type="file"
                  accept="video/*"
                  style={{ display: "none" }}
                  onChange={handleFileChange}
                  disabled={uploading}
                />
              </label>

              {selectedFile && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={handleUploadToServer}
                  disabled={uploading}
                >
                  {uploading ? "Загрузка..." : "Загрузить в аналитику"}
                </button>
              )}
            </div>

            <div className="toolbar-right">
              <span className="active-video-badge">
                Файл: <strong className="mono">{activeFileName}</strong>
              </span>
            </div>
          </div>

          {uploadStatus && (
            <div className="workflow-alert info">
              {uploadStatus}
            </div>
          )}

          {videoSource ? (
            <div className="video-frame">
              <video
                ref={ref}
                key={videoSource}
                src={videoSource}
                controls
                preload="metadata"
                onTimeUpdate={(e) => onTimeUpdate?.(e.currentTarget.currentTime)}
              />
              <div className="table-overlay" aria-hidden="true">
                {tables.map((table, index) => {
                  const tableOrders = orders.filter((o) => o.tableId === table.id);
                  const activeOrder = tableOrders.find(
                    (o) => o.status === "Open" || o.status === 0 || o.status === "Paid" || o.status === 1
                  );
                  const currentSeg = table.segments?.find(
                    (s) => currentTime >= s.startSeconds && currentTime <= s.endSeconds
                  );
                  const state = currentSeg ? currentSeg.state : "available";

                  return (
                    <div
                      className={`table-marker state-${state.replaceAll("_", "-")}`}
                      key={table.id}
                      style={{
                        left: `${table.bounds.x * 100}%`,
                        top: `${table.bounds.y * 100}%`,
                        width: `${table.bounds.width * 100}%`,
                        height: `${table.bounds.height * 100}%`,
                      }}
                    >
                      <span>
                        {table.id || `Стол ${index + 1}`}
                        {activeOrder && (
                          <strong className="table-active-order-badge">
                            {activeOrder.orderNumber || "Заказ"} ({activeOrder.totalAmount} ₽)
                          </strong>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="stream-fallback">
              <p>Выберите локальный видеофайл с ПК для воспроизведения.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
