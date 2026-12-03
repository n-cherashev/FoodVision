"""Per-frame video processing: detection, filtering, counting, drawing."""

import time
import cv2
import numpy as np
import supervision as sv
from ultralytics import YOLO

from config import settings
from counting.logged_count import LoggedCount
from database.repository import load_active_zones, sync_table_state
from filters.standing_filter import StandingFilter
from services.occupancy_service import OccupancyService


def _make_zone(polygon_points, triggering_anchors=(sv.Position.CENTER,)):
    return sv.PolygonZone(
        polygon=np.array(polygon_points, dtype=np.int32),
        triggering_anchors=triggering_anchors,
    )


def filter_containment(detections: sv.Detections, ios_thresh: float = 0.50) -> sv.Detections:
    """Filter out duplicate detections largely contained within another box (Intersection over Smaller)."""
    if len(detections) <= 1:
        return detections
    boxes = detections.xyxy
    confs = detections.confidence
    order = np.argsort(-confs) if confs is not None else np.arange(len(boxes))
    keep = []
    for i in order:
        box_i = boxes[i]
        area_i = (box_i[2] - box_i[0]) * (box_i[3] - box_i[1])
        suppressed = False
        for k in keep:
            box_k = boxes[k]
            area_k = (box_k[2] - box_k[0]) * (box_k[3] - box_k[1])
            x1 = max(box_i[0], box_k[0])
            y1 = max(box_i[1], box_k[1])
            x2 = min(box_i[2], box_k[2])
            y2 = min(box_i[3], box_k[3])
            inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
            smaller = min(area_i, area_k)
            if smaller > 0 and (inter / smaller) >= ios_thresh:
                suppressed = True
                break
        if not suppressed:
            keep.append(i)
    return detections[np.array(sorted(keep))]


class VideoProcessor:
    """Process individual frames of the restaurant video.

    Owns the YOLO model and the frame-processing dependencies (regions,
    annotators, ``StandingFilter``, one ``LoggedCount`` per table) and
    delegates occupancy-session updates to ``OccupancyService``. Standing
    people are removed from counting only; the original detections are
    always drawn.
    """

    def __init__(self):
        self.model = YOLO(settings.MODEL_PATH)
        self.conf = settings.CONF
        self.iou = settings.IOU
        self.imgsz = settings.IMGSZ

        self.blur_annotator = sv.BlurAnnotator(kernel_size=12)
        self.corner_annotator = sv.BoxCornerAnnotator(color=sv.Color.WHITE)
        self.standing_filter = StandingFilter(max_seated_ratio=0.55)

        self._last_synced_counts: dict[str, int] = {}
        self._last_sync_time: float = 0.0

        self.reload_zones()

    def reload_zones(self, zones_config: list[dict] | None = None) -> None:
        """Reload table zones from database or config without restarting."""
        if zones_config is None:
            zones_config = load_active_zones()

        self.tables = [
            {"id": config["name"], "max": config["max"]} for config in zones_config
        ]

        self.zones = []
        for config in zones_config:
            poly = np.array(config["counting_polygon"], dtype=np.int32)
            centroid = (float(poly[:, 0].mean()), float(poly[:, 1].mean())) if len(poly) > 0 else (0.0, 0.0)
            self.zones.append({
                "name": config["name"],
                "max": config["max"],
                "counting_zone": _make_zone(config["counting_polygon"]),
                "centroid": centroid,
                "annotator": (
                    sv.PolygonZoneAnnotator(
                        zone=_make_zone(config["display_polygon"]),
                        color=sv.Color.WHITE,
                        thickness=2,
                    )
                    if "display_polygon" in config and len(config["display_polygon"]) >= 3
                    else None
                ),
            })

        self.count_stabilizers = {
            config["name"]: LoggedCount(
                increase_seconds=settings.COUNT_INCREASE_DELAY,
                decrease_seconds=settings.COUNT_DECREASE_DELAY,
                history_size=settings.COUNT_HISTORY_SIZE,
                empty_seconds=settings.COUNT_EMPTY_DELAY,
            )
            for config in zones_config
        }
        self.occupancy = OccupancyService([config["name"] for config in zones_config])

    def begin_run(self) -> None:
        """Called once when a processing run starts."""
        self.occupancy.begin_run()

    def end_run(self, last_video_time: float) -> None:
        """Called once when a processing run ends (see ``OccupancyService``)."""
        self.occupancy.end_run(last_video_time)

    def process_frame(self, frame, video_time: float):
        """Process one frame; return the annotated frame and dashboard stats."""
        results = self.model.predict(
            frame,
            conf=self.conf,
            iou=self.iou,
            imgsz=self.imgsz,
            verbose=False,
        )[0]

        detections = sv.Detections.from_ultralytics(results)

        keypoints = results.keypoints
        filtered_detections = self.standing_filter.filter(
            detections,
            keypoints.xy if keypoints is not None else None,
            keypoints.conf if keypoints is not None else None,
        )

        # Containment deduplication to eliminate duplicate overlapping boxes on a single person
        if len(filtered_detections) > 0:
            filtered_detections = filter_containment(filtered_detections, ios_thresh=0.60)

        # Unfiltered detections are drawn; only counting uses the filtered set.
        annotated_frame = self.blur_annotator.annotate(
            scene=frame,
            detections=detections,
        )
        annotated_frame = self.corner_annotator.annotate(
            scene=annotated_frame,
            detections=detections,
        )

        stats = {
            "table_counts": {},
            "seated_guests": 0,
            "occupancy_seconds": {},
        }

        # Exclusive table assignment with centroid-distance conflict resolution
        raw_counts = {zone["name"]: 0 for zone in self.zones}
        for i in range(len(filtered_detections)):
            b = filtered_detections.xyxy[i]
            # Use anchor point at 60% of bounding box height (lap / waist level)
            pt = ((float(b[0]) + float(b[2])) / 2.0, float(b[1]) + 0.60 * float(b[3] - b[1]))

            # 1. Check exact containment in any table zone
            exact_matches = []
            for zone in self.zones:
                dist = cv2.pointPolygonTest(zone["counting_zone"].polygon, pt, True)
                if dist >= 0:
                    cx, cy = zone["centroid"]
                    dist_to_center = np.hypot(pt[0] - cx, pt[1] - cy)
                    exact_matches.append((zone["name"], dist_to_center))

            if len(exact_matches) == 1:
                raw_counts[exact_matches[0][0]] += 1
            elif len(exact_matches) > 1:
                # If point is inside overlapping zones, pick table whose centroid is closest
                exact_matches.sort(key=lambda x: x[1])
                raw_counts[exact_matches[0][0]] += 1
            else:
                # 2. Border tolerance: if point is just slightly outside due to slanted angle (within 20 px)
                near_matches = []
                for zone in self.zones:
                    dist = cv2.pointPolygonTest(zone["counting_zone"].polygon, pt, True)
                    if dist >= -20.0:
                        near_matches.append((zone["name"], dist))
                if near_matches:
                    near_matches.sort(key=lambda x: -x[1])  # closest to boundary
                    raw_counts[near_matches[0][0]] += 1

        for zone in self.zones:
            name = zone["name"]
            raw_count = raw_counts[name]
            count = self.count_stabilizers[name].update(raw_count, video_time)
            maximum = zone["max"]
            stats["table_counts"][name] = count

            stats["occupancy_seconds"][name] = self.occupancy.update(
                name, count, video_time
            )

            if count == 0:
                color = sv.Color.GREEN
            elif count < maximum:
                color = sv.Color.YELLOW
            else:
                color = sv.Color.RED

            if zone["annotator"] is not None:
                zone["annotator"].color = color
                annotated_frame = zone["annotator"].annotate(
                    scene=annotated_frame,
                    label=f"{zone['name']}: {count}/{maximum}",
                )

        # SEATED GUESTS is the sum of the stabilized table counts, so the total
        # always matches the per-table numbers, colors, and occupancy.
        stats["seated_guests"] = sum(stats["table_counts"].values())

        # Throttled sync to PostgreSQL
        now = time.time()
        should_sync_all = (now - self._last_sync_time) >= 2.0
        for zone in self.zones:
            name = zone["name"]
            count = stats["table_counts"][name]
            if should_sync_all or self._last_synced_counts.get(name) != count:
                self._last_synced_counts[name] = count
                sync_table_state(
                    session_id=settings.SESSION_ID,
                    table_id=name,
                    people_count=count,
                    is_occupied=(count > 0),
                    video_time=video_time,
                )
        if should_sync_all:
            self._last_sync_time = now

        return annotated_frame, stats
