import { useCallback, useEffect, useRef, useState } from "react";
import type { TablePointDto, TableZoneDto, VenueId, ZoneType } from "@/shared/api/contracts";
import {
  autodetectCameraTables,
  fetchCameraFrame,
  fetchTableZones,
  saveTableZones,
  startCameraObservation,
} from "@/shared/api/backendClient";
import { formatVideoSeconds } from "@/shared/lib/format";
import { Badge } from "@/shared/ui/Badge";
import { ModalDialog } from "@/shared/ui/Dialog";
import { Icon } from "@/shared/ui/Icon";

interface ZoneEditorDialogProps {
  open: boolean;
  venueId: VenueId;
  cameraId: string;
  venueName: string;
  videoFilename: string;
  durationSeconds: number;
  onClose: () => void;
  onSavedAndUpdated: (message: string) => Promise<void> | void;
}

type LayerKind = "countingPolygon" | "displayPolygon";

export function ZoneEditorDialog({
  open,
  venueId,
  cameraId,
  venueName,
  videoFilename,
  durationSeconds,
  onClose,
  onSavedAndUpdated,
}: ZoneEditorDialogProps) {
  const [zones, setZones] = useState<TableZoneDto[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [editingLayer, setEditingLayer] = useState<LayerKind>("countingPolygon");
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [frameSize, setFrameSize] = useState({ width: 1280, height: 720 });
  const [frameTime, setFrameTime] = useState(0);
  const [loading, setLoading] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const frameUrlRef = useRef<string | null>(null);
  const dragRef = useRef<
    | { kind: "vertex"; tableIdx: number; pointIdx: number }
    | { kind: "zone"; tableIdx: number; startX: number; startY: number; orig: TableZoneDto }
    | null
  >(null);

  const loadFrame = useCallback(
    async (timeSec?: number) => {
      try {
        const res = await fetchCameraFrame(venueId, cameraId, timeSec);
        if (frameUrlRef.current) URL.revokeObjectURL(frameUrlRef.current);
        frameUrlRef.current = res.url;
        setFrameUrl(res.url);
        setFrameSize({ width: res.width, height: res.height });
        setFrameTime(res.time);
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Не удалось загрузить кадр");
      }
    },
    [cameraId, venueId]
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setErrorMsg(null);

    Promise.all([
      fetchTableZones(venueId).catch(() => [] as TableZoneDto[]),
      fetchCameraFrame(venueId, cameraId, 0).catch(() => null),
    ])
      .then(([loadedZones, frame]) => {
        if (!active) return;
        setZones(loadedZones);
        setSelectedIndex(0);
        if (frame) {
          if (frameUrlRef.current) URL.revokeObjectURL(frameUrlRef.current);
          frameUrlRef.current = frame.url;
          setFrameUrl(frame.url);
          setFrameSize({ width: frame.width, height: frame.height });
          setFrameTime(frame.time);
        } else {
          const poster = `${import.meta.env.BASE_URL}demo/${
            venueId === "pat" ? "waiter_table_lifecycle_poster.jpg" : "cctv_restaurant_demo_poster.jpg"
          }`;
          setFrameUrl(poster);
          setFrameSize({ width: 1280, height: 720 });
          setFrameTime(0);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (frameUrlRef.current) {
        URL.revokeObjectURL(frameUrlRef.current);
        frameUrlRef.current = null;
      }
    };
  }, [cameraId, open, venueId]);

  function toSvgCoords(clientX: number, clientY: number): TablePointDto {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * frameSize.width;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * frameSize.height;
    return {
      x: Math.round(Math.max(0, Math.min(frameSize.width, x))),
      y: Math.round(Math.max(0, Math.min(frameSize.height, y))),
    };
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const pt = toSvgCoords(e.clientX, e.clientY);

    setZones((prev) =>
      prev.map((z, idx) => {
        if (idx !== drag.tableIdx) return z;
        if (drag.kind === "vertex") {
          const updatedPts = z[editingLayer].map((p, pIdx) =>
            pIdx === drag.pointIdx ? pt : p
          );
          return { ...z, [editingLayer]: updatedPts };
        }
        const dx = pt.x - drag.startX;
        const dy = pt.y - drag.startY;
        const shift = (pts: TablePointDto[]) =>
          pts.map((p) => ({
            x: Math.round(Math.max(0, Math.min(frameSize.width, p.x + dx))),
            y: Math.round(Math.max(0, Math.min(frameSize.height, p.y + dy))),
          }));
        return {
          ...z,
          displayPolygon: shift(drag.orig.displayPolygon),
          countingPolygon: shift(drag.orig.countingPolygon),
        };
      })
    );
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  async function handleAutodetect() {
    setDetecting(true);
    setErrorMsg(null);
    try {
      const res = await autodetectCameraTables(venueId, cameraId, frameTime);
      setFrameSize({ width: res.frame_width, height: res.frame_height });
      const mapped: TableZoneDto[] = res.tables.map((t, idx) => {
        const name = t.name || `T-${String(idx + 1).padStart(2, "0")}`;
        return {
          id: `${venueId}:${name}`,
          name,
          capacity: t.capacity || t.max || 4,
          displayPolygon: t.display_polygon.map(([x, y]) => ({ x, y })),
          countingPolygon: t.counting_polygon.map(([x, y]) => ({ x, y })),
          isActive: true,
        };
      });
      if (mapped.length === 0) {
        setErrorMsg("На текущем кадре столы не обнаружены — добавьте стол вручную или выберите другой кадр.");
      } else {
        setZones(mapped);
        setSelectedIndex(0);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ошибка автодетекта столов");
    } finally {
      setDetecting(false);
    }
  }

  function handleAddTable(zoneType: ZoneType = "table") {
    const sameTypeCount = zones.filter((z) => (z.zoneType ?? "table") === zoneType).length + 1;
    const prefix =
      zoneType === "standing_hall"
        ? "HALL"
        : zoneType === "staff_post"
          ? "POST"
          : zoneType === "rest_zone"
            ? "REST"
            : "T";
    const name = `${prefix}-${String(sameTypeCount).padStart(2, "0")}`;
    const cx = Math.round(frameSize.width * (0.28 + ((zones.length * 0.14) % 0.5)));
    const cy = Math.round(frameSize.height * (0.35 + ((zones.length * 0.12) % 0.35)));
    const dw = Math.round(frameSize.width * 0.08);
    const dh = Math.round(frameSize.height * 0.09);
    const cw = Math.round(dw * 1.5);
    const ch = Math.round(dh * 1.6);

    const next: TableZoneDto = {
      id: `${venueId}:${name}`,
      name,
      capacity: zoneType === "table" ? 4 : 0,
      zoneType,
      role: zoneType === "staff_post" ? "Кассир / Хостес" : zoneType === "rest_zone" ? "Персонал" : null,
      cameraId,
      displayPolygon: [
        { x: cx - dw, y: cy - dh },
        { x: cx + dw, y: cy - dh },
        { x: cx + dw, y: cy + dh },
        { x: cx - dw, y: cy + dh },
      ],
      countingPolygon: [
        { x: cx - cw, y: cy - ch },
        { x: cx + cw, y: cy - ch },
        { x: cx + cw, y: cy + ch },
        { x: cx - cw, y: cy + ch },
      ],
      isActive: true,
    };

    setZones((prev) => {
      const updated = [...prev, next];
      setSelectedIndex(updated.length - 1);
      return updated;
    });
  }

  function handleRemoveSelected() {
    if (!zones.length) return;
    setZones((prev) => {
      const next = prev.filter((_, idx) => idx !== selectedIndex);
      setSelectedIndex(Math.max(0, Math.min(selectedIndex, next.length - 1)));
      return next;
    });
  }

  async function handleSave(andStart: boolean) {
    if (zones.length === 0) {
      setErrorMsg("Добавьте хотя бы одну зону стола перед сохранением.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = zones.map((z) => ({
        ...z,
        id: `${venueId}:${z.name}`,
        isActive: true,
      }));
      await saveTableZones(venueId, payload);
      if (andStart) {
        await startCameraObservation(venueId, cameraId);
      }
      await onSavedAndUpdated(
        andStart
          ? `Зоны (${payload.length}) сохранены в БД, наблюдение запущено`
          : `Зоны (${payload.length}) сохранены в БД`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ошибка сохранения зон");
    } finally {
      setSaving(false);
    }
  }

  const selectedZone = zones[selectedIndex] ?? null;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      className="modal-card modal-wide zone-editor-modal"
      labelledBy="zone-editor-title"
    >
      <div className="modal-header">
        <div>
          <span className="eyebrow">Разметка зон · {venueName}</span>
          <h2 id="zone-editor-title">Настройка столов для {videoFilename}</h2>
        </div>
        <button type="button" className="icon-btn" aria-label="Закрыть" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>

      <div className="modal-body zone-editor-body">
        <div className="zone-toolbar">
          <div className="row wrap">
            <button
              type="button"
              className="btn small-btn"
              onClick={handleAutodetect}
              disabled={detecting || loading}
            >
              {detecting ? "Поиск столов…" : "Автодетект столов"}
            </button>
            <button type="button" className="btn ghost small-btn" onClick={() => handleAddTable("table")}>
              + Стол
            </button>
            <button type="button" className="btn ghost small-btn" onClick={() => handleAddTable("standing_hall")}>
              + Вход / Бар
            </button>
            <button type="button" className="btn ghost small-btn" onClick={() => handleAddTable("staff_post")}>
              + Пост персонала
            </button>
            <button type="button" className="btn ghost small-btn" onClick={() => handleAddTable("rest_zone")}>
              + Зона отдыха
            </button>
            <div className="segmented" role="group" aria-label="Слой редактирования">
              <button
                type="button"
                aria-pressed={editingLayer === "countingPolygon"}
                onClick={() => setEditingLayer("countingPolygon")}
              >
                Зона посадки
              </button>
              <button
                type="button"
                aria-pressed={editingLayer === "displayPolygon"}
                onClick={() => setEditingLayer("displayPolygon")}
              >
                Контур стола
              </button>
            </div>
          </div>
          <Badge>{zones.length ? `Столов: ${zones.length}` : "Зоны не заданы"}</Badge>
        </div>

        <div className="zone-scrubber">
          <label className="small muted" htmlFor="zone-frame-range">
            Кадр видео: <strong className="num">{formatVideoSeconds(frameTime)}</strong>
          </label>
          <input
            id="zone-frame-range"
            type="range"
            min={0}
            max={Math.max(1, Math.floor(durationSeconds || 40))}
            step={1}
            value={Math.round(frameTime)}
            onChange={(e) => setFrameTime(Number(e.target.value))}
          />
          <button
            type="button"
            className="btn ghost small-btn"
            onClick={() => void loadFrame(frameTime)}
          >
            Обновить кадр
          </button>
        </div>

        {errorMsg ? <div className="zone-error">{errorMsg}</div> : null}

        <div className="zone-workspace">
          <div className="zone-canvas-wrap">
            {frameUrl ? (
              <svg
                ref={svgRef}
                className="zone-svg"
                viewBox={`0 0 ${frameSize.width} ${frameSize.height}`}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
              >
                <image
                  href={frameUrl}
                  x={0}
                  y={0}
                  width={frameSize.width}
                  height={frameSize.height}
                  preserveAspectRatio="none"
                />
                {zones.map((z, idx) => {
                  const isSelected = idx === selectedIndex;
                  const zType = z.zoneType ?? "table";
                  const zoneStroke =
                    zType === "standing_hall"
                      ? "#06b6d4"
                      : zType === "staff_post"
                        ? "#a855f7"
                        : zType === "rest_zone"
                          ? "#f97316"
                          : isSelected
                            ? "#ffd33d"
                            : "#38bdf8";
                  const countPts = z.countingPolygon.map((p) => `${p.x},${p.y}`).join(" ");
                  const dispPts = z.displayPolygon.map((p) => `${p.x},${p.y}`).join(" ");
                  const activePts = z[editingLayer];
                  const cx =
                    activePts.reduce((s, p) => s + p.x, 0) / Math.max(1, activePts.length);
                  const cy =
                    activePts.reduce((s, p) => s + p.y, 0) / Math.max(1, activePts.length);

                  return (
                    <g
                      key={`${z.name}-${idx}`}
                      onPointerDown={(e) => {
                        setSelectedIndex(idx);
                        const pt = toSvgCoords(e.clientX, e.clientY);
                        dragRef.current = {
                          kind: "zone",
                          tableIdx: idx,
                          startX: pt.x,
                          startY: pt.y,
                          orig: JSON.parse(JSON.stringify(z)) as TableZoneDto,
                        };
                      }}
                      style={{ cursor: "move" }}
                    >
                      <polygon
                        points={countPts}
                        fill={isSelected ? "rgba(255, 211, 61, 0.22)" : "rgba(56, 189, 248, 0.14)"}
                        stroke={zoneStroke}
                        strokeWidth={isSelected ? 3 : 2}
                        strokeDasharray="6 4"
                      />
                      <polygon
                        points={dispPts}
                        fill={isSelected ? "rgba(34, 197, 94, 0.22)" : "rgba(255, 255, 255, 0.12)"}
                        stroke={isSelected ? "#22c55e" : "#ffffff"}
                        strokeWidth={2}
                      />
                      <text
                        x={cx}
                        y={cy}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#ffffff"
                        fontSize={22}
                        fontWeight={700}
                        style={{ pointerEvents: "none", paintOrder: "stroke", stroke: "#111", strokeWidth: 4 }}
                      >
                        {z.name}
                        {zType === "table" ? ` (${z.capacity})` : z.role ? ` · ${z.role}` : ""}
                      </text>
                      {isSelected
                        ? activePts.map((pt, pIdx) => (
                            <circle
                              key={pIdx}
                              cx={pt.x}
                              cy={pt.y}
                              r={8}
                              fill={editingLayer === "countingPolygon" ? "#ffd33d" : "#22c55e"}
                              stroke="#202125"
                              strokeWidth={2}
                              style={{ cursor: "grab" }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                dragRef.current = {
                                  kind: "vertex",
                                  tableIdx: idx,
                                  pointIdx: pIdx,
                                };
                              }}
                            />
                          ))
                        : null}
                    </g>
                  );
                })}
              </svg>
            ) : (
              <div className="zone-empty">Загрузка кадра камеры…</div>
            )}
          </div>

          <aside className="zone-sidebar">
            <h3>Столы ({zones.length})</h3>
            <div className="zone-list">
              {zones.map((z, idx) => (
                <button
                  key={`${z.name}-${idx}`}
                  type="button"
                  className={`zone-list-item ${idx === selectedIndex ? "is-active" : ""}`}
                  onClick={() => setSelectedIndex(idx)}
                >
                  <strong>{z.name}</strong>
                  <span>{z.capacity} мест</span>
                </button>
              ))}
              {zones.length === 0 ? (
                <p className="muted small">
                  Нажмите «Автодетект столов» или «+ Добавить стол», затем перетащите углы полигона.
                </p>
              ) : null}
            </div>

            {selectedZone ? (
              <div className="zone-props">
                <label className="field">
                  Тип зоны
                  <select
                    className="control"
                    value={selectedZone.zoneType ?? "table"}
                    onChange={(e) => {
                      const nextType = e.target.value as ZoneType;
                      setZones((prev) =>
                        prev.map((z, idx) =>
                          idx === selectedIndex ? { ...z, zoneType: nextType } : z
                        )
                      );
                    }}
                  >
                    <option value="table">Стол зала</option>
                    <option value="standing_hall">Вход / очередь / бар (стоящие гости)</option>
                    <option value="staff_post">Рабочий пост персонала</option>
                    <option value="rest_zone">Зона отдыха / перерыва</option>
                  </select>
                </label>
                <label className="field">
                  Код зоны / стола
                  <input
                    className="control"
                    value={selectedZone.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setZones((prev) =>
                        prev.map((z, idx) =>
                          idx === selectedIndex
                            ? { ...z, name: nextName, id: `${venueId}:${nextName}` }
                            : z
                        )
                      );
                    }}
                  />
                </label>
                {(selectedZone.zoneType ?? "table") === "staff_post" ||
                (selectedZone.zoneType ?? "table") === "rest_zone" ? (
                  <label className="field">
                    Роль (обезличенно)
                    <input
                      className="control"
                      placeholder="Кассир / Бармен / Хостес"
                      value={selectedZone.role ?? ""}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        setZones((prev) =>
                          prev.map((z, idx) =>
                            idx === selectedIndex ? { ...z, role: nextRole } : z
                          )
                        );
                      }}
                    />
                  </label>
                ) : (
                  <label className="field">
                    Посадочных мест
                    <input
                      className="control"
                      type="number"
                      min={0}
                      max={30}
                      value={selectedZone.capacity}
                      onChange={(e) => {
                        const cap = Math.max(0, Number.parseInt(e.target.value, 10) || 0);
                        setZones((prev) =>
                          prev.map((z, idx) =>
                            idx === selectedIndex ? { ...z, capacity: cap } : z
                          )
                        );
                      }}
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="btn ghost small-btn"
                  onClick={handleRemoveSelected}
                >
                  Удалить выбранный стол
                </button>
              </div>
            ) : null}
          </aside>
        </div>

        <div className="zone-footer">
          <button type="button" className="btn ghost" onClick={onClose} disabled={saving}>
            Отмена
          </button>
          <div className="row">
            <button
              type="button"
              className="btn ghost"
              onClick={() => void handleSave(false)}
              disabled={saving}
            >
              Сохранить зоны в БД
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void handleSave(true)}
              disabled={saving}
            >
              {saving ? "Сохранение…" : "Сохранить и запустить наблюдение"}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
