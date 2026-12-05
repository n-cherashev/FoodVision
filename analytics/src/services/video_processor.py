"""Per-frame video processing: detection, filtering, counting, service state, drawing."""

from __future__ import annotations

from concurrent.futures import Future, ThreadPoolExecutor
import threading
import time
from typing import Any, cast

import cv2
import numpy as np
import supervision as sv
from ultralytics import YOLO

from config import settings
from counting.logged_count import LoggedCount
from database.repository import (
    insert_occupancy_snapshot,
    load_active_zones,
    sync_session_service_metrics,
    sync_table_state,
)
from filters.standing_filter import StandingFilter
from services.dish_detector import DishDetector
from services.occupancy_service import OccupancyService
from services.table_state_machine import TableServiceStateMachine
from utils.device import (
    configure_torch_threads,
    resolve_device,
    resolve_half,
    select_predict_device,
)

_STATE_COLORS: dict[str, sv.Color] = {
    "available": sv.Color(34, 197, 94),       # #22C55E
    "waiting_service": sv.Color(233, 173, 0), # #E9AD00
    "alert_overdue": sv.Color(239, 68, 68),   # #EF4444
    "serviced": sv.Color(56, 189, 248),       # #38BDF8
    "dining": sv.Color(56, 189, 248),         # #38BDF8
    "needs_cleaning": sv.Color(249, 115, 22), # #F97316
    "cleaning": sv.Color(168, 85, 247),       # #A855F7
}


def _make_zone(polygon_points, triggering_anchors=(sv.Position.CENTER,)):
    return sv.PolygonZone(
        polygon=np.array(polygon_points, dtype=np.int32),
        triggering_anchors=triggering_anchors,
    )


def expand_polygon(polygon: list | np.ndarray, buffer_px: float) -> np.ndarray:
    """Expand a polygon radially outward from its centroid by ``buffer_px`` pixels."""
    pts = np.array(polygon, dtype=np.float64)
    if len(pts) == 0 or buffer_px <= 0:
        return pts.astype(np.int32)
    centroid = pts.mean(axis=0)
    deltas = pts - centroid
    norms = np.hypot(deltas[:, 0], deltas[:, 1])
    safe_norms = np.where(norms > 1e-6, norms, 1.0)
    unit = deltas / safe_norms[:, None]
    expanded = np.maximum(pts + unit * float(buffer_px), 0.0)
    return np.round(expanded).astype(np.int32)


def filter_containment(detections: sv.Detections, ios_thresh: float = 0.50) -> sv.Detections:
    """Filter out duplicate detections largely contained within another box (Intersection over Smaller)."""
    if len(detections) <= 1:
        return detections
    boxes = detections.xyxy
    confs = detections.confidence
    order = np.argsort(-confs) if confs is not None else np.arange(len(boxes))
    keep: list[int] = []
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
            keep.append(int(i))
    return cast(sv.Detections, detections[np.array(sorted(keep))])


class VideoProcessor:
    """Process individual frames of the restaurant video.

    Owns the YOLO pose model, dish detector, ``StandingFilter``, per-table
    ``LoggedCount`` stabilizers, ``TableServiceStateMachine`` instances, and
    ``OccupancyService``.
    """

    def __init__(
        self,
        dish_detector: DishDetector | None = None,
        *,
        restaurant_id: str = "default",
        session_id: str | None = None,
        zones_config: list[dict] | None = None,
        pose_model: YOLO | None = None,
        predict_lock: threading.Lock | None = None,
        device: str | None = None,
        inference_stride: int | None = None,
        async_inference: bool | None = None,
        sla_wait_seconds: float | None = None,
    ):
        configure_torch_threads(getattr(settings, "TORCH_NUM_THREADS", 0))
        resolved_device = resolve_device(str(device or getattr(settings, "DEVICE", "auto")))
        self.device = select_predict_device(settings.MODEL_PATH, resolved_device)
        self.half = resolve_half(self.device, getattr(settings, "HALF", None))
        self.inference_stride = max(
            1, int(inference_stride if inference_stride is not None else getattr(settings, "INFERENCE_STRIDE", 1))
        )
        self.async_inference = bool(
            async_inference
            if async_inference is not None
            else getattr(settings, "ASYNC_INFERENCE", False)
        )
        self._inference_executor: ThreadPoolExecutor | None = (
            ThreadPoolExecutor(max_workers=1, thread_name_prefix=f"cv-{restaurant_id}")
            if self.async_inference
            else None
        )
        self._pending_inference: Future[tuple[Any, ...]] | None = None
        self._inference_generation: int = 0
        self._pending_generation: int = 0

        self.restaurant_id = restaurant_id
        self.session_id = session_id or settings.SESSION_ID
        self._predict_lock = predict_lock
        self.model = pose_model if pose_model is not None else YOLO(settings.MODEL_PATH, task="pose")
        self.dish_detector = (
            dish_detector if dish_detector is not None else DishDetector(device=resolved_device)
        )
        self.conf = settings.CONF
        self.iou = settings.IOU
        self.imgsz = settings.IMGSZ

        self.blur_annotator = sv.BlurAnnotator(kernel_size=12)
        self.corner_annotator = sv.BoxCornerAnnotator(color=sv.Color.WHITE)
        self.passerby_annotator = sv.BoxCornerAnnotator(color=sv.Color(156, 163, 175))
        self.staff_box_annotator = sv.BoxAnnotator(color=sv.Color(233, 173, 0), thickness=2)
        self.staff_label_annotator = sv.LabelAnnotator(
            color=sv.Color(233, 173, 0),
            text_color=sv.Color(30, 31, 36),
            text_scale=0.48,
            text_thickness=1,
            text_padding=4,
        )
        self.standing_filter = StandingFilter(max_seated_ratio=0.55)

        self._last_synced_counts: dict[str, int] = {}
        self._last_synced_states: dict[str, str] = {}
        self._last_sync_time: float = 0.0
        self._last_snapshot_time: float = 0.0
        self._last_snapshot_signature: tuple[int, int] | None = None
        self._sla_wait_seconds: float = (
            float(sla_wait_seconds) if sla_wait_seconds is not None else float(settings.SLA_WAIT_SECONDS)
        )
        self._run_start_video_time: float | None = None
        self._last_dish_check_time: float | None = None
        self._pose_steps_since_dish: int = 0
        self._last_dishes_by_table: dict[str, bool] = {}
        self._frame_counter: int = 0
        self._cached_inference: tuple | None = None

        self.reload_zones(zones_config)

    def reload_zones(self, zones_config: list[dict] | None = None) -> None:
        """Reload table zones from database or config without restarting."""
        if zones_config is None:
            zones_config = load_active_zones(
                restaurant_id=self.restaurant_id if self.restaurant_id != "default" else None,
                fallback_to_file=(self.restaurant_id == "default"),
            )

        self.tables = [
            {"id": config["name"], "max": config["max"]} for config in zones_config
        ]

        self.zones = []
        for config in zones_config:
            poly = np.array(config["counting_polygon"], dtype=np.int32)
            centroid = (
                (float(poly[:, 0].mean()), float(poly[:, 1].mean()))
                if len(poly) > 0
                else (0.0, 0.0)
            )
            explicit_service = config.get("service_polygon")
            if explicit_service and len(explicit_service) >= 3:
                service_poly = np.array(explicit_service, dtype=np.int32)
            else:
                service_poly = expand_polygon(poly, settings.SERVICE_ZONE_BUFFER_PX)

            display_poly = config.get("display_polygon")
            dish_poly = (
                display_poly
                if display_poly and len(display_poly) >= 3
                else config["counting_polygon"]
            )

            self.zones.append({
                "name": config["name"],
                "max": config["max"],
                "counting_polygon": config["counting_polygon"],
                "display_polygon": display_poly,
                "dish_polygon": dish_poly,
                "counting_zone": _make_zone(config["counting_polygon"]),
                "service_polygon": service_poly,
                "centroid": centroid,
                "annotator": (
                    sv.PolygonZoneAnnotator(
                        zone=_make_zone(display_poly),
                        color=sv.Color.WHITE,
                        thickness=2,
                    )
                    if display_poly and len(display_poly) >= 3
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
        self.state_machines = {
            config["name"]: TableServiceStateMachine(
                config["name"],
                bootstrap_window_seconds=settings.DISH_BOOTSTRAP_SECONDS,
                seat_confirm_seconds=settings.SEAT_CONFIRM_SECONDS,
                approach_min_seconds=settings.APPROACH_MIN_SECONDS,
                approach_leave_grace_seconds=settings.APPROACH_LEAVE_GRACE_SECONDS,
                sla_wait_seconds=self._sla_wait_seconds,
                departure_confirm_seconds=settings.DEPARTURE_CONFIRM_SECONDS,
                cleaning_min_seconds=settings.CLEANING_MIN_SECONDS,
            )
            for config in zones_config
        }
        self.occupancy = OccupancyService(
            [config["name"] for config in zones_config],
            session_id=self.session_id,
            restaurant_id=self.restaurant_id,
        )
        self._run_start_video_time = None
        self._last_dish_check_time = None
        self._pose_steps_since_dish = 0
        self._last_dishes_by_table = {config["name"]: False for config in zones_config}
        self._last_synced_counts = {}
        self._last_synced_states = {}
        self._frame_counter = 0
        self._cached_inference = None
        self._inference_generation += 1

    def begin_run(self) -> None:
        """Called once when a processing run starts (or loops)."""
        self.occupancy.begin_run()
        for stabilizer in self.count_stabilizers.values():
            stabilizer.reset()
        for machine in self.state_machines.values():
            machine.reset()
        self._run_start_video_time = None
        self._last_dish_check_time = None
        self._pose_steps_since_dish = 0
        self._last_dishes_by_table = {zone["name"]: False for zone in self.zones}
        self._last_synced_counts = {}
        self._last_synced_states = {}
        self._last_sync_time = 0.0
        self._last_snapshot_time = 0.0
        self._last_snapshot_signature = None
        self._frame_counter = 0
        self._cached_inference = None
        self._inference_generation += 1

    def close(self) -> None:
        """Release any background inference executor held by this processor."""
        if self._pending_inference is not None:
            self._pending_inference.cancel()
            self._pending_inference = None
        if self._inference_executor is not None:
            self._inference_executor.shutdown(wait=False)
            self._inference_executor = None

    def warmup(self, frame: np.ndarray, video_time: float = 0.0) -> None:
        """Run initial synchronous inference on frame 0 so streaming starts immediately."""
        self._cached_inference = self._run_pose_and_dishes(frame, video_time)

    def end_run(self, last_video_time: float) -> None:
        """Called once when a processing run ends (see ``OccupancyService``)."""
        self.occupancy.end_run(last_video_time)

    def _should_check_dishes(self, video_time: float) -> bool:
        if self._run_start_video_time is None:
            self._run_start_video_time = video_time
        if self._last_dish_check_time is None or video_time < self._last_dish_check_time:
            return True
        delta = video_time - self._last_dish_check_time
        in_bootstrap = (video_time - self._run_start_video_time) <= settings.DISH_BOOTSTRAP_SECONDS
        if in_bootstrap:
            if delta < settings.DISH_BOOTSTRAP_INTERVAL:
                return False
            # Avoid running DishDetector on consecutive inference steps when skipping frames.
            return self._pose_steps_since_dish >= 1
        if delta < settings.DISH_CHECK_INTERVAL_SECONDS:
            return False
        # Require at least 3 pose-only steps between dish checks so CPU frame-skipping
        # cannot lock DishDetector into executing on every single step.
        return self._pose_steps_since_dish >= 3

    def _assign_seated_to_tables(self, seated_detections: sv.Detections) -> dict[str, int]:
        raw_counts = {zone["name"]: 0 for zone in self.zones}
        for i in range(len(seated_detections)):
            b = seated_detections.xyxy[i]
            pt = (
                (float(b[0]) + float(b[2])) / 2.0,
                float(b[1]) + 0.60 * float(b[3] - b[1]),
            )

            exact_matches = []
            for zone in self.zones:
                dist = cv2.pointPolygonTest(zone["counting_zone"].polygon, pt, True)
                if dist >= 0:
                    cx, cy = zone["centroid"]
                    dist_to_center = float(np.hypot(pt[0] - cx, pt[1] - cy))
                    exact_matches.append((zone["name"], dist_to_center))

            if len(exact_matches) == 1:
                raw_counts[exact_matches[0][0]] += 1
            elif len(exact_matches) > 1:
                exact_matches.sort(key=lambda x: x[1])
                raw_counts[exact_matches[0][0]] += 1
            else:
                near_matches = []
                for zone in self.zones:
                    dist = cv2.pointPolygonTest(zone["counting_zone"].polygon, pt, True)
                    if dist >= -20.0:
                        near_matches.append((zone["name"], dist))
                if near_matches:
                    near_matches.sort(key=lambda x: -x[1])
                    raw_counts[near_matches[0][0]] += 1
        return raw_counts

    def _assign_standing_to_tables(
        self, standing_detections: sv.Detections
    ) -> tuple[dict[str, int], dict[int, str]]:
        """Assign standing people to nearest table service_polygon via lower-box anchor (0.85*h)."""
        staff_counts = {zone["name"]: 0 for zone in self.zones}
        assigned_labels: dict[int, str] = {}

        for i in range(len(standing_detections)):
            b = standing_detections.xyxy[i]
            pt = (
                (float(b[0]) + float(b[2])) / 2.0,
                float(b[1]) + 0.85 * float(b[3] - b[1]),
            )

            matches = []
            for zone in self.zones:
                dist = cv2.pointPolygonTest(zone["service_polygon"], pt, True)
                if dist >= 0:
                    cx, cy = zone["centroid"]
                    dist_to_center = float(np.hypot(pt[0] - cx, pt[1] - cy))
                    matches.append((zone["name"], dist_to_center))

            if matches:
                matches.sort(key=lambda x: x[1])
                chosen = matches[0][0]
                staff_counts[chosen] += 1
                assigned_labels[i] = chosen

        return staff_counts, assigned_labels

    def _run_pose_and_dishes(self, frame, video_time: float):
        if self._predict_lock is not None:
            with self._predict_lock:
                results: Any = list(
                    self.model.predict(
                        frame,
                        conf=self.conf,
                        iou=self.iou,
                        imgsz=self.imgsz,
                        device=self.device,
                        half=self.half,
                        verbose=False,
                    )
                )[0]
        else:
            results = list(
                self.model.predict(
                    frame,
                    conf=self.conf,
                    iou=self.iou,
                    imgsz=self.imgsz,
                    device=self.device,
                    half=self.half,
                    verbose=False,
                )
            )[0]

        detections = sv.Detections.from_ultralytics(results)
        keypoints = results.keypoints
        kp_xy = keypoints.xy if keypoints is not None else None
        kp_conf = keypoints.conf if keypoints is not None else None

        seated_detections, standing_detections = self.standing_filter.filter_both(
            detections, kp_xy, kp_conf
        )

        if len(seated_detections) > 0:
            seated_detections = filter_containment(seated_detections, ios_thresh=0.60)
        if len(standing_detections) > 0:
            standing_detections = filter_containment(standing_detections, ios_thresh=0.60)

        raw_counts = self._assign_seated_to_tables(seated_detections)
        staff_counts, staff_assignments = self._assign_standing_to_tables(standing_detections)

        if self._should_check_dishes(video_time):
            if self._predict_lock is not None:
                with self._predict_lock:
                    self._last_dishes_by_table = self.dish_detector.detect_dishes_by_table(
                        frame, self.zones
                    )
            else:
                self._last_dishes_by_table = self.dish_detector.detect_dishes_by_table(
                    frame, self.zones
                )
            self._last_dish_check_time = video_time
            self._pose_steps_since_dish = 0
        else:
            self._pose_steps_since_dish += 1

        return (
            detections,
            seated_detections,
            standing_detections,
            raw_counts,
            staff_counts,
            staff_assignments,
        )

    def process_frame(self, frame, video_time: float):
        """Process one frame; return the annotated frame and dashboard stats."""
        if self.async_inference and self._inference_executor is not None:
            if self._pending_inference is not None and self._pending_inference.done():
                try:
                    result = self._pending_inference.result()
                    if self._pending_generation == self._inference_generation:
                        self._cached_inference = result
                except Exception:
                    pass
                finally:
                    self._pending_inference = None

            if self._cached_inference is None:
                self._cached_inference = self._run_pose_and_dishes(frame, video_time)
            elif self._pending_inference is None:
                self._pending_generation = self._inference_generation
                self._pending_inference = self._inference_executor.submit(
                    self._run_pose_and_dishes,
                    frame.copy(),
                    video_time,
                )
        else:
            should_infer = (
                self._cached_inference is None
                or (self._frame_counter % self.inference_stride) == 0
            )
            self._frame_counter += 1
            if should_infer or self._cached_inference is None:
                self._cached_inference = self._run_pose_and_dishes(frame, video_time)

        cached = self._cached_inference
        assert cached is not None
        (
            detections,
            seated_detections,
            standing_detections,
            raw_counts,
            staff_counts,
            staff_assignments,
        ) = cached

        # Privacy blur on all detected people; distinct visual markers for guests vs staff.
        annotated_frame = self.blur_annotator.annotate(scene=frame, detections=detections)
        if len(seated_detections) > 0:
            annotated_frame = self.corner_annotator.annotate(
                scene=annotated_frame, detections=seated_detections
            )

        if len(standing_detections) > 0:
            staff_indices = sorted(staff_assignments.keys())
            passerby_indices = [
                idx for idx in range(len(standing_detections)) if idx not in staff_assignments
            ]
            if passerby_indices:
                annotated_frame = self.passerby_annotator.annotate(
                    scene=annotated_frame,
                    detections=standing_detections[np.array(passerby_indices)],
                )
            if staff_indices:
                staff_dets = standing_detections[np.array(staff_indices)]
                labels = [f"STAFF · {staff_assignments[idx]}" for idx in staff_indices]
                annotated_frame = self.staff_box_annotator.annotate(
                    scene=annotated_frame, detections=staff_dets
                )
                annotated_frame = self.staff_label_annotator.annotate(
                    scene=annotated_frame, detections=staff_dets, labels=labels
                )

        stats: dict = {
            "table_counts": {},
            "seated_guests": 0,
            "occupancy_seconds": {},
            "table_services": {},
            "staff_at_tables": 0,
        }

        now = time.time()
        should_sync_all = (now - self._last_sync_time) >= 2.0

        for zone in self.zones:
            name = zone["name"]
            raw_count = raw_counts[name]
            count = self.count_stabilizers[name].update(raw_count, video_time)
            maximum = zone["max"]
            stats["table_counts"][name] = count
            stats["occupancy_seconds"][name] = self.occupancy.update(name, count, video_time)

            staff_count = staff_counts[name]
            dishes_detected = self._last_dishes_by_table.get(name, False)
            snapshot = self.state_machines[name].update(
                seated_count=raw_count,
                staff_count=staff_count,
                dishes_detected=dishes_detected,
                video_time=video_time,
            )

            stats["table_services"][name] = {
                "service_state": snapshot.service_state,
                "waiting_seconds": round(snapshot.waiting_seconds, 1),
                "first_contact_seconds": (
                    round(snapshot.first_contact_seconds, 1)
                    if snapshot.first_contact_seconds is not None
                    else None
                ),
                "sla_violated": snapshot.sla_violated,
                "staff_visits_count": snapshot.staff_visits_count,
                "staff_at_table": snapshot.staff_at_table,
                "dishes_detected": snapshot.dishes_detected,
                "pre_existing_service": snapshot.pre_existing_service,
                "needs_cleaning_seconds": round(snapshot.needs_cleaning_seconds, 1),
                "cleaning_seconds": round(snapshot.cleaning_seconds, 1),
            }
            if snapshot.staff_at_table:
                stats["staff_at_tables"] += 1

            if zone["annotator"] is not None:
                color = _STATE_COLORS.get(snapshot.service_state, sv.Color.WHITE)
                zone["annotator"].color = color
                label = (
                    f"{name}: {count}/{maximum} | "
                    f"{snapshot.service_state.upper()} (v:{snapshot.staff_visits_count})"
                )
                annotated_frame = zone["annotator"].annotate(
                    scene=annotated_frame,
                    label=label,
                )

            count_changed = self._last_synced_counts.get(name) != count
            state_changed = self._last_synced_states.get(name) != snapshot.service_state
            if should_sync_all or count_changed or state_changed or snapshot.events:
                self._last_synced_counts[name] = count
                self._last_synced_states[name] = snapshot.service_state
                sync_table_state(
                    session_id=self.session_id,
                    table_id=name,
                    people_count=count,
                    is_occupied=(count > 0),
                    video_time=video_time,
                    restaurant_id=self.restaurant_id,
                    service_state=snapshot.service_state,
                    service_events=snapshot.events,
                )
                if snapshot.events or (count > 0 and should_sync_all):
                    cleaning_completed = any(
                        e.event_type == "CleaningCompleted" for e in snapshot.events
                    )
                    sync_session_service_metrics(
                        table_id=name,
                        first_contact_at=snapshot.first_contact_seconds,
                        staff_visits_count=snapshot.staff_visits_count,
                        sla_violated=snapshot.sla_violated,
                        cleaning_duration_seconds=(
                            snapshot.last_cleaning_duration_seconds
                            if cleaning_completed
                            else None
                        ),
                        session_id=self.session_id,
                    )

        if should_sync_all:
            self._last_sync_time = now

        stats["seated_guests"] = sum(stats["table_counts"].values())
        occupied_tables = sum(1 for c in stats["table_counts"].values() if c > 0)
        total_tables = len(self.zones)
        total_capacity = sum(int(z["max"]) for z in self.zones)
        snap_sig = (int(stats["seated_guests"]), int(occupied_tables))
        if (
            self._last_snapshot_signature != snap_sig
            or (now - self._last_snapshot_time) >= 2.0
        ):
            self._last_snapshot_signature = snap_sig
            self._last_snapshot_time = now
            insert_occupancy_snapshot(
                restaurant_id=self.restaurant_id,
                session_id=self.session_id,
                video_time=video_time,
                seated_guests=int(stats["seated_guests"]),
                occupied_tables=occupied_tables,
                total_tables=total_tables,
                total_capacity=total_capacity,
            )
        return annotated_frame, stats
