"""Periodic food/drink/tableware detection on restaurant tables with smoothing & baseline."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import logging
from pathlib import Path

import cv2
import numpy as np
from ultralytics import YOLO

from config import PROJECT_ROOT, settings
from utils.device import resolve_device, select_predict_device

logger = logging.getLogger(__name__)

# COCO-80 classes representing bottles, drinkware, cutlery, bowls, and food items.
DISH_COCO_CLASS_IDS: tuple[int, ...] = (
    39,  # bottle
    40,  # wine glass
    41,  # cup
    42,  # fork
    43,  # knife
    44,  # spoon
    45,  # bowl
    46,  # banana
    47,  # apple
    48,  # sandwich
    49,  # orange
    50,  # broccoli
    51,  # carrot
    52,  # hot dog
    53,  # pizza
    54,  # donut
    55,  # cake
)

# Per-class minimum confidence thresholds to suppress low-confidence decor noise.
DISH_CLASS_CONFS: dict[int, float] = {
    39: 0.42,  # bottle
    40: 0.38,  # wine glass
    41: 0.36,  # cup
    42: 0.40,  # fork
    43: 0.40,  # knife
    44: 0.40,  # spoon
    45: 0.35,  # bowl
    46: 0.40,
    47: 0.40,
    48: 0.38,
    49: 0.40,
    50: 0.40,
    51: 0.40,
    52: 0.38,
    53: 0.36,
    54: 0.38,
    55: 0.36,
}

CUSTOM_PLATE_CLASSES: tuple[str, ...] = (
    "plate",
    "dish",
    "tray",
    "bowl",
    "cup",
    "wine glass",
)


@dataclass
class _BaselineBox:
    cls_id: int
    box: np.ndarray
    hits: int = 1
    locked: bool = False


def _box_iou(a: np.ndarray, b: np.ndarray) -> float:
    x1 = max(float(a[0]), float(b[0]))
    y1 = max(float(a[1]), float(b[1]))
    x2 = min(float(a[2]), float(b[2]))
    y2 = min(float(a[3]), float(b[3]))
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, float(a[2] - a[0])) * max(0.0, float(a[3] - a[1]))
    area_b = max(0.0, float(b[2] - b[0])) * max(0.0, float(b[3] - b[1]))
    union = area_a + area_b - inter
    return inter / union if union > 0.0 else 0.0


def _same_spot(a: np.ndarray, b: np.ndarray, max_center_dist: float = 18.0, min_iou: float = 0.50) -> bool:
    if _box_iou(a, b) >= min_iou:
        return True
    acx, acy = (float(a[0]) + float(a[2])) / 2.0, (float(a[1]) + float(a[3])) / 2.0
    bcx, bcy = (float(b[0]) + float(b[2])) / 2.0, (float(b[1]) + float(b[3])) / 2.0
    return float(np.hypot(acx - bcx, acy - bcy)) <= max_center_dist


class DishDetector:
    """Detects tableware, drinks, and food inside configured table polygons."""

    def __init__(
        self,
        model_path: str | None = None,
        conf: float | None = None,
        device: str | None = None,
        *,
        custom_model_path: str | None = None,
        smoothing_window: int | None = None,
        smoothing_min_hits: int | None = None,
        baseline_min_samples: int | None = None,
        static_baseline_max_conf: float | None = None,
        imgsz: int | None = None,
        shared_model=None,
        shared_custom_model=None,
    ):
        if model_path is None:
            model_path = getattr(settings, "TABLE_MODEL_PATH", "models/yolo11x.onnx")
        self.conf = float(conf if conf is not None else getattr(settings, "DISH_DETECTION_CONF", 0.36))
        self.imgsz = max(320, int(imgsz if imgsz is not None else getattr(settings, "DISH_IMGSZ", 640)))
        resolved = resolve_device(str(device or getattr(settings, "DEVICE", "auto")))
        self.device = select_predict_device(model_path, resolved)
        self.model = shared_model if shared_model is not None else self._load_model(model_path)

        custom_path = (
            custom_model_path
            if custom_model_path is not None
            else str(getattr(settings, "CUSTOM_DISH_MODEL_PATH", ""))
        )
        self.custom_conf = float(getattr(settings, "CUSTOM_DISH_CONF", 0.32))
        self.custom_device = select_predict_device(custom_path, resolved) if custom_path else self.device
        self.custom_model = (
            shared_custom_model
            if shared_custom_model is not None
            else self._load_custom_plate_model(custom_path)
        )

        self.smoothing_window = max(
            1, int(smoothing_window if smoothing_window is not None else getattr(settings, "DISH_SMOOTHING_WINDOW", 5))
        )
        self.smoothing_min_hits = max(
            1,
            min(
                self.smoothing_window,
                int(
                    smoothing_min_hits
                    if smoothing_min_hits is not None
                    else getattr(settings, "DISH_SMOOTHING_MIN_HITS", 3)
                ),
            ),
        )
        self.baseline_min_samples = max(
            1,
            int(
                baseline_min_samples
                if baseline_min_samples is not None
                else getattr(settings, "DISH_BASELINE_MIN_SAMPLES", 2)
            ),
        )
        self.static_baseline_max_conf = float(
            static_baseline_max_conf
            if static_baseline_max_conf is not None
            else getattr(settings, "DISH_STATIC_BASELINE_MAX_CONF", 0.50)
        )

        self._history: dict[str, deque[bool]] = {}
        self._baseline: dict[str, list[_BaselineBox]] = {}

    def reset(self) -> None:
        """Reset temporal smoothing buffers and empty-table baseline decor state."""
        self._history.clear()
        self._baseline.clear()

    def _load_model(self, model_path: str):
        full_path = Path(model_path)
        if not full_path.is_absolute():
            full_path = PROJECT_ROOT / full_path

        if not full_path.exists():
            logger.warning("DishDetector model not found at %s; dish detection disabled", full_path)
            return None

        try:
            model = YOLO(str(full_path), task="detect")
            logger.info("DishDetector loaded model from %s", full_path)
            return model
        except Exception as exc:
            logger.warning("DishDetector failed to load %s (%s); dish detection disabled", full_path, exc)
            return None

    def _load_custom_plate_model(self, custom_path: str):
        if not custom_path:
            return None
        full_path = Path(custom_path)
        if not full_path.is_absolute():
            full_path = PROJECT_ROOT / full_path
        if not full_path.exists():
            logger.info("Custom plate/tray model not found at %s; using base COCO model", full_path)
            return None
        try:
            model = YOLO(str(full_path), task="detect")
            if hasattr(model, "set_classes"):
                try:
                    model.set_classes(list(CUSTOM_PLATE_CLASSES))
                except Exception as exc:
                    logger.debug("set_classes not applied for %s: %s", full_path, exc)
            logger.info("DishDetector loaded custom plate/tray model from %s", full_path)
            return model
        except Exception as exc:
            logger.warning("Failed to load custom dish model %s (%s); falling back to COCO", full_path, exc)
            return None

    def predict_objects(
        self,
        frame: np.ndarray,
        classes: list[int],
        conf: float,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Run a single YOLO detection pass for ``classes`` and return (boxes, cls_ids, confs)."""
        if self.model is None or frame is None:
            return np.empty((0, 4), dtype=np.float32), np.empty((0,), dtype=np.int32), np.empty((0,), dtype=np.float32)

        try:
            prediction = self.model.predict(
                frame,
                classes=classes,
                conf=conf,
                imgsz=self.imgsz,
                device=self.device,
                verbose=False,
            )[0]
            if prediction.boxes is None or len(prediction.boxes) == 0:
                return (
                    np.empty((0, 4), dtype=np.float32),
                    np.empty((0,), dtype=np.int32),
                    np.empty((0,), dtype=np.float32),
                )
            boxes = prediction.boxes.xyxy.cpu().numpy()
            cls_ids = prediction.boxes.cls.cpu().numpy().astype(np.int32)
            confs = prediction.boxes.conf.cpu().numpy().astype(np.float32)
            return boxes, cls_ids, confs
        except Exception as exc:
            logger.debug("DishDetector prediction error: %s", exc)
            return np.empty((0, 4), dtype=np.float32), np.empty((0,), dtype=np.int32), np.empty((0,), dtype=np.float32)

    def _predict_custom_plates(self, frame: np.ndarray) -> list[tuple[np.ndarray, int, float]]:
        if self.custom_model is None or frame is None:
            return []
        try:
            pred = self.custom_model.predict(
                frame,
                conf=self.custom_conf,
                device=self.custom_device,
                verbose=False,
            )[0]
            if pred.boxes is None or len(pred.boxes) == 0:
                return []
            boxes = pred.boxes.xyxy.cpu().numpy()
            cls_ids = pred.boxes.cls.cpu().numpy().astype(np.int32)
            confs = pred.boxes.conf.cpu().numpy().astype(np.float32)
            return [
                (boxes[i], 1000 + int(cls_ids[i]), float(confs[i]))
                for i in range(len(boxes))
                if float(confs[i]) >= self.custom_conf
            ]
        except Exception as exc:
            logger.debug("Custom plate model prediction error: %s", exc)
            return []

    def _is_suppressed_by_baseline(
        self,
        table_name: str,
        box: np.ndarray,
        cls_id: int,
        conf: float,
        is_table_empty: bool,
        table_area: float,
    ) -> bool:
        """Track stationary low/medium-confidence decor on empty tables and filter it out."""
        entries = self._baseline.setdefault(table_name, [])
        for entry in entries:
            if entry.cls_id == cls_id and _same_spot(entry.box, box):
                if entry.locked:
                    return True
                if is_table_empty:
                    entry.hits += 1
                    entry.box = 0.5 * entry.box + 0.5 * box
                    if entry.hits >= self.baseline_min_samples:
                        entry.locked = True
                        return True
                return False

        if is_table_empty:
            box_area = max(0.0, float(box[2] - box[0])) * max(0.0, float(box[3] - box[1]))
            rel_area = (box_area / table_area) if table_area > 0 else 1.0
            if conf <= self.static_baseline_max_conf or rel_area < 0.04:
                entries.append(_BaselineBox(cls_id=cls_id, box=box.copy(), hits=1, locked=False))
                # Do not treat a brand-new low-confidence empty-table candidate as a dish on frame 1
                if conf <= self.static_baseline_max_conf and self.baseline_min_samples > 1:
                    return True
        return False

    def evaluate_detections(
        self,
        boxes: np.ndarray,
        cls_ids: np.ndarray,
        confs: np.ndarray,
        zones: list[dict],
        *,
        extra_detections: list[tuple[np.ndarray, int, float]] | None = None,
        empty_tables: set[str] | None = None,
        edge_tolerance_px: float = 15.0,
    ) -> dict[str, bool]:
        """Evaluate pre-computed detections against table polygons with baseline & smoothing."""
        raw_hits = {zone["name"]: False for zone in zones}
        if not zones:
            return raw_hits

        table_polys: list[tuple[str, np.ndarray, tuple[float, float], float]] = []
        for zone in zones:
            raw_poly = zone.get("dish_polygon")
            if raw_poly is None:
                raw_poly = zone.get("display_polygon") or zone.get("counting_polygon")
            if raw_poly is None or len(raw_poly) < 3:
                continue
            poly = np.array(raw_poly, dtype=np.int32)
            centroid = (float(poly[:, 0].mean()), float(poly[:, 1].mean()))
            area = float(abs(cv2.contourArea(poly)))
            table_polys.append((zone["name"], poly, centroid, area))

        candidates: list[tuple[np.ndarray, int, float]] = []
        for i in range(len(boxes)):
            cls_id = int(cls_ids[i])
            if cls_id not in DISH_COCO_CLASS_IDS:
                continue
            c_val = float(confs[i])
            min_conf = max(self.conf, DISH_CLASS_CONFS.get(cls_id, self.conf))
            if c_val < min_conf:
                continue
            candidates.append((boxes[i], cls_id, c_val))

        if extra_detections:
            candidates.extend(extra_detections)

        for box, cls_id, c_val in candidates:
            cx = (float(box[0]) + float(box[2])) / 2.0
            cy = (float(box[1]) + float(box[3])) / 2.0

            best_name = None
            best_dist = float("inf")
            best_area = 0.0
            for name, poly, (tx, ty), area in table_polys:
                dist = cv2.pointPolygonTest(poly, (cx, cy), True)
                if dist >= -edge_tolerance_px:
                    d_center = float(np.hypot(cx - tx, cy - ty))
                    if d_center < best_dist:
                        best_dist = d_center
                        best_name = name
                        best_area = area

            if best_name is not None:
                is_empty = bool(empty_tables and best_name in empty_tables)
                if not self._is_suppressed_by_baseline(best_name, box, cls_id, c_val, is_empty, best_area):
                    raw_hits[best_name] = True

        smoothed: dict[str, bool] = {}
        for zone in zones:
            name = zone["name"]
            buf = self._history.setdefault(name, deque(maxlen=self.smoothing_window))
            buf.append(raw_hits[name])
            smoothed[name] = sum(buf) >= self.smoothing_min_hits
        return smoothed

    def detect_dishes_by_table(
        self,
        frame: np.ndarray,
        zones: list[dict],
        edge_tolerance_px: float = 15.0,
        *,
        empty_tables: set[str] | None = None,
    ) -> dict[str, bool]:
        """Return {table_name: dishes_present} for the given frame and table zones."""
        result = {zone["name"]: False for zone in zones}
        if (self.model is None and self.custom_model is None) or not zones or frame is None:
            return result

        boxes, cls_ids, confs = self.predict_objects(frame, list(DISH_COCO_CLASS_IDS), self.conf)
        extra = self._predict_custom_plates(frame)
        return self.evaluate_detections(
            boxes,
            cls_ids,
            confs,
            zones,
            extra_detections=extra,
            empty_tables=empty_tables,
            edge_tolerance_px=edge_tolerance_px,
        )
