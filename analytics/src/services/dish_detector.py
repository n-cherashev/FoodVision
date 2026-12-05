"""Periodic food/drink/tableware detection on restaurant tables using YOLO COCO classes."""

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


class DishDetector:
    """Detects tableware, drinks, and food inside configured table polygons."""

    def __init__(self, model_path: str | None = None, conf: float | None = None, device: str | None = None):
        if model_path is None:
            model_path = getattr(settings, "TABLE_MODEL_PATH", "models/yolo11x.onnx")
        self.conf = conf if conf is not None else getattr(settings, "DISH_DETECTION_CONF", 0.20)
        resolved = resolve_device(str(device or getattr(settings, "DEVICE", "auto")))
        self.device = select_predict_device(model_path, resolved)
        self.model = self._load_model(model_path)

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

    def detect_dishes_by_table(
        self,
        frame: np.ndarray,
        zones: list[dict],
        edge_tolerance_px: float = 15.0,
    ) -> dict[str, bool]:
        """Return {table_name: dishes_present} for the given frame and table zones."""
        result = {zone["name"]: False for zone in zones}
        if self.model is None or not zones or frame is None:
            return result

        try:
            prediction = self.model.predict(
                frame,
                classes=list(DISH_COCO_CLASS_IDS),
                conf=self.conf,
                device=self.device,
                verbose=False,
            )[0]
            boxes = prediction.boxes.xyxy.cpu().numpy()
        except Exception as exc:
            logger.debug("DishDetector prediction error: %s", exc)
            return result

        if len(boxes) == 0:
            return result

        table_polys: list[tuple[str, np.ndarray, tuple[float, float]]] = []
        for zone in zones:
            raw_poly = zone.get("dish_polygon")
            if raw_poly is None:
                raw_poly = zone.get("display_polygon") or zone.get("counting_polygon")
            if raw_poly is None or len(raw_poly) < 3:
                continue
            poly = np.array(raw_poly, dtype=np.int32)
            centroid = (float(poly[:, 0].mean()), float(poly[:, 1].mean()))
            table_polys.append((zone["name"], poly, centroid))

        for box in boxes:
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
                result[best_name] = True

        return result
