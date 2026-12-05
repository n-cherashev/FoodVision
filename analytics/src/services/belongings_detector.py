"""Detects personal belongings left on tables/chairs to enforce occupancy rules."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import logging
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from ultralytics import YOLO

from config import PROJECT_ROOT, settings
from utils.device import resolve_device, select_predict_device

logger = logging.getLogger(__name__)

# COCO-80 classes for personal belongings left at a table or on chairs.
BELONGINGS_COCO_CLASS_IDS: tuple[int, ...] = (
    24,  # backpack
    25,  # umbrella
    26,  # handbag
    28,  # suitcase / briefcase
    63,  # laptop
    67,  # cell phone
    73,  # book / folder
)

BELONGINGS_CLASS_CONFS: dict[int, float] = {
    24: 0.30,  # backpack
    25: 0.34,  # umbrella
    26: 0.30,  # handbag
    28: 0.32,  # suitcase / briefcase
    63: 0.34,  # laptop
    67: 0.38,  # cell phone
    73: 0.36,  # book / folder
}


@dataclass
class _BelongingsTableState:
    seen_with_people: bool = False
    unattended_since: float | None = None
    absent_since: float | None = None
    confirmed: bool = False


class BelongingsDetector:
    """Detects unattended personal belongings inside table zones with time filtering."""

    def __init__(
        self,
        model_path: str | None = None,
        conf: float | None = None,
        device: str | None = None,
        *,
        after_leave_seconds: float | None = None,
        confirm_seconds: float | None = None,
        removal_grace_seconds: float | None = None,
        smoothing_window: int = 3,
        smoothing_min_hits: int = 2,
        load_own_model: bool = False,
    ):
        self.conf = float(
            conf if conf is not None else getattr(settings, "BELONGINGS_DETECTION_CONF", 0.32)
        )
        self.after_leave_seconds = float(
            after_leave_seconds
            if after_leave_seconds is not None
            else getattr(settings, "BELONGINGS_AFTER_LEAVE_SECONDS", 2.0)
        )
        self.confirm_seconds = float(
            confirm_seconds
            if confirm_seconds is not None
            else getattr(settings, "BELONGINGS_CONFIRM_SECONDS", 3.0)
        )
        self.removal_grace_seconds = float(
            removal_grace_seconds
            if removal_grace_seconds is not None
            else getattr(settings, "BELONGINGS_REMOVAL_GRACE_SECONDS", 2.0)
        )
        self.smoothing_window = max(1, smoothing_window)
        self.smoothing_min_hits = max(1, min(self.smoothing_window, smoothing_min_hits))

        self.model = None
        self.device = "cpu"
        if load_own_model:
            resolved_path = str(model_path or getattr(settings, "TABLE_MODEL_PATH", "models/yolo11x.onnx"))
            full_path = Path(resolved_path)
            if not full_path.is_absolute():
                full_path = PROJECT_ROOT / full_path
            if full_path.exists():
                resolved = resolve_device(str(device or getattr(settings, "DEVICE", "auto")))
                self.device = select_predict_device(str(full_path), resolved)
                try:
                    self.model = YOLO(str(full_path), task="detect")
                except Exception as exc:
                    logger.warning("BelongingsDetector failed to load %s: %s", full_path, exc)

        self._history: dict[str, deque[bool]] = {}
        self._states: dict[str, _BelongingsTableState] = {}

    def reset(self) -> None:
        self._history.clear()
        self._states.clear()

    def _update_table_state(
        self,
        table_name: str,
        raw_detected: bool,
        people_present: bool,
        video_time: float,
    ) -> bool:
        buf = self._history.setdefault(table_name, deque(maxlen=self.smoothing_window))
        buf.append(raw_detected)
        smoothed = sum(buf) >= self.smoothing_min_hits

        st = self._states.setdefault(table_name, _BelongingsTableState())

        if people_present:
            st.seen_with_people = True
            st.unattended_since = None
            if not smoothed and st.confirmed:
                if st.absent_since is None:
                    st.absent_since = video_time
                if (video_time - st.absent_since) + 1e-9 >= self.removal_grace_seconds:
                    st.confirmed = False
                    st.absent_since = None
            elif smoothed:
                st.absent_since = None
            return st.confirmed

        # No people currently seated/standing at the table
        if smoothed:
            st.absent_since = None
            if st.unattended_since is None:
                st.unattended_since = video_time
            required = self.after_leave_seconds if st.seen_with_people else self.confirm_seconds
            if (video_time - st.unattended_since) + 1e-9 >= required:
                st.confirmed = True
        else:
            st.unattended_since = None
            if st.confirmed:
                if st.absent_since is None:
                    st.absent_since = video_time
                if (video_time - st.absent_since) + 1e-9 >= self.removal_grace_seconds:
                    st.confirmed = False
                    st.absent_since = None
                    st.seen_with_people = False
            else:
                st.seen_with_people = False

        return st.confirmed

    def evaluate_detections(
        self,
        boxes: np.ndarray,
        cls_ids: np.ndarray,
        confs: np.ndarray,
        zones: list[dict],
        *,
        people_present_by_table: dict[str, bool] | None = None,
        video_time: float = 0.0,
        edge_tolerance_px: float = 15.0,
    ) -> dict[str, bool]:
        """Evaluate pre-computed detections for belongings inside table polygons."""
        raw_hits = {zone["name"]: False for zone in zones}
        if not zones:
            return raw_hits

        table_polys: list[tuple[str, np.ndarray, tuple[float, float]]] = []
        for zone in zones:
            raw_poly = zone.get("counting_polygon") or zone.get("display_polygon")
            if raw_poly is None or len(raw_poly) < 3:
                continue
            poly = np.array(raw_poly, dtype=np.int32)
            centroid = (float(poly[:, 0].mean()), float(poly[:, 1].mean()))
            table_polys.append((zone["name"], poly, centroid))

        for i in range(len(boxes)):
            cls_id = int(cls_ids[i])
            if cls_id not in BELONGINGS_COCO_CLASS_IDS:
                continue
            c_val = float(confs[i])
            min_conf = max(self.conf, BELONGINGS_CLASS_CONFS.get(cls_id, self.conf))
            if c_val < min_conf:
                continue

            box = boxes[i]
            cx = (float(box[0]) + float(box[2])) / 2.0
            cy = (float(box[1]) + float(box[3])) / 2.0

            best_name = None
            best_dist = float("inf")
            for name, poly, (tx, ty) in table_polys:
                dist = cv2.pointPolygonTest(poly, (cx, cy), True)
                if dist >= -edge_tolerance_px:
                    d_center = float(np.hypot(cx - tx, cy - ty))
                    if d_center < best_dist:
                        best_dist = d_center
                        best_name = name

            if best_name is not None:
                raw_hits[best_name] = True

        result: dict[str, bool] = {}
        people_map = people_present_by_table or {}
        for zone in zones:
            name = zone["name"]
            result[name] = self._update_table_state(
                name,
                raw_hits[name],
                bool(people_map.get(name, False)),
                video_time,
            )
        return result

    def detect_belongings_by_table(
        self,
        frame: np.ndarray,
        zones: list[dict],
        *,
        people_present_by_table: dict[str, bool] | None = None,
        video_time: float = 0.0,
        edge_tolerance_px: float = 15.0,
    ) -> dict[str, bool]:
        """Standalone frame detection for personal belongings."""
        if self.model is None or not zones or frame is None:
            return {zone["name"]: False for zone in zones}

        try:
            pred: Any = list(
                self.model.predict(
                    frame,
                    classes=list(BELONGINGS_COCO_CLASS_IDS),
                    conf=self.conf,
                    device=self.device,
                    verbose=False,
                )
            )[0]
            if pred.boxes is None or len(pred.boxes) == 0:
                boxes = np.empty((0, 4), dtype=np.float32)
                cls_ids = np.empty((0,), dtype=np.int32)
                confs = np.empty((0,), dtype=np.float32)
            else:
                boxes = pred.boxes.xyxy.cpu().numpy()
                cls_ids = pred.boxes.cls.cpu().numpy().astype(np.int32)
                confs = pred.boxes.conf.cpu().numpy().astype(np.float32)
        except Exception as exc:
            logger.debug("BelongingsDetector prediction error: %s", exc)
            return {zone["name"]: False for zone in zones}

        return self.evaluate_detections(
            boxes,
            cls_ids,
            confs,
            zones,
            people_present_by_table=people_present_by_table,
            video_time=video_time,
            edge_tolerance_px=edge_tolerance_px,
        )
