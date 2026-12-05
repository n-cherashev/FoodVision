"""Waiter vs standing-guest disambiguation using multi-frame ByteTrack IDs."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

import cv2
import numpy as np
import supervision as sv

from config import settings


@dataclass
class _TrackedBox:
    track_id: int
    box: np.ndarray
    velocity: np.ndarray
    lost_frames: int = 0


class PersonByteTracker:
    """Two-stage (high/low confidence) ByteTrack-style multi-frame person tracker."""

    def __init__(
        self,
        *,
        track_activation_threshold: float = 0.28,
        lost_track_buffer: int = 45,
        minimum_iou_threshold: float = 0.25,
        max_center_dist_ratio: float = 1.25,
    ):
        self.track_activation_threshold = track_activation_threshold
        self.lost_track_buffer = lost_track_buffer
        self.minimum_iou_threshold = minimum_iou_threshold
        self.max_center_dist_ratio = max_center_dist_ratio
        self._next_id = 1
        self._tracks: dict[int, _TrackedBox] = {}

    def reset(self) -> None:
        self._next_id = 1
        self._tracks.clear()

    @staticmethod
    def _iou(a: np.ndarray, b: np.ndarray) -> float:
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

    def _match_stage(
        self,
        det_indices: list[int],
        track_ids: list[int],
        boxes: np.ndarray,
    ) -> tuple[dict[int, int], list[int], list[int]]:
        if not det_indices or not track_ids:
            return {}, det_indices, track_ids

        pairs: list[tuple[float, int, int]] = []
        for d_idx in det_indices:
            d_box = boxes[d_idx]
            dcx = (float(d_box[0]) + float(d_box[2])) / 2.0
            dcy = (float(d_box[1]) + float(d_box[3])) / 2.0
            d_diag = max(20.0, float(np.hypot(d_box[2] - d_box[0], d_box[3] - d_box[1])))
            for tid in track_ids:
                tr = self._tracks[tid]
                pred_box = tr.box + np.array(
                    [tr.velocity[0], tr.velocity[1], tr.velocity[0], tr.velocity[1]],
                    dtype=np.float32,
                )
                iou = self._iou(d_box, pred_box)
                pcx = (float(pred_box[0]) + float(pred_box[2])) / 2.0
                pcy = (float(pred_box[1]) + float(pred_box[3])) / 2.0
                dist_norm = float(np.hypot(dcx - pcx, dcy - pcy)) / d_diag
                if iou >= self.minimum_iou_threshold or dist_norm <= self.max_center_dist_ratio:
                    score = iou + max(0.0, 0.5 * (1.0 - dist_norm / self.max_center_dist_ratio))
                    pairs.append((score, d_idx, tid))

        pairs.sort(key=lambda x: -x[0])
        matched: dict[int, int] = {}
        used_dets: set[int] = set()
        used_tids: set[int] = set()
        for _, d_idx, tid in pairs:
            if d_idx in used_dets or tid in used_tids:
                continue
            matched[d_idx] = tid
            used_dets.add(d_idx)
            used_tids.add(tid)

        unmatched_dets = [d for d in det_indices if d not in used_dets]
        unmatched_tids = [t for t in track_ids if t not in used_tids]
        return matched, unmatched_dets, unmatched_tids

    def update(self, detections: sv.Detections) -> np.ndarray:
        """Assign persistent ``tracker_id`` for each row in ``detections`` without reordering."""
        n = len(detections)
        if n == 0:
            for tid in list(self._tracks.keys()):
                self._tracks[tid].lost_frames += 1
                if self._tracks[tid].lost_frames > self.lost_track_buffer:
                    del self._tracks[tid]
            return np.empty((0,), dtype=np.int32)

        boxes = detections.xyxy.astype(np.float32)
        confs = (
            detections.confidence.astype(np.float32)
            if detections.confidence is not None
            else np.ones((n,), dtype=np.float32)
        )

        high_dets = [i for i in range(n) if float(confs[i]) >= self.track_activation_threshold]
        low_dets = [i for i in range(n) if float(confs[i]) < self.track_activation_threshold]

        active_tids = [tid for tid, tr in self._tracks.items() if tr.lost_frames == 0]
        lost_tids = [tid for tid, tr in self._tracks.items() if tr.lost_frames > 0]

        # Stage 1: match high-confidence detections to active tracks, then lost tracks
        matched_1, rem_high, rem_active = self._match_stage(high_dets, active_tids, boxes)
        matched_lost, rem_high, _ = self._match_stage(rem_high, lost_tids, boxes)

        # Stage 2 (ByteTrack): match remaining active tracks to low-confidence detections
        matched_2, _, _ = self._match_stage(low_dets, rem_active, boxes)

        assigned = np.full((n,), -1, dtype=np.int32)
        matched_tids: set[int] = set()

        for d_idx, tid in {**matched_1, **matched_lost, **matched_2}.items():
            tr = self._tracks[tid]
            old_cx = (float(tr.box[0]) + float(tr.box[2])) / 2.0
            old_cy = (float(tr.box[1]) + float(tr.box[3])) / 2.0
            new_box = boxes[d_idx]
            new_cx = (float(new_box[0]) + float(new_box[2])) / 2.0
            new_cy = (float(new_box[1]) + float(new_box[3])) / 2.0
            vel = np.array([new_cx - old_cx, new_cy - old_cy], dtype=np.float32)
            tr.velocity = 0.6 * tr.velocity + 0.4 * vel
            tr.box = new_box.copy()
            tr.lost_frames = 0
            assigned[d_idx] = tid
            matched_tids.add(tid)

        for tid in list(self._tracks.keys()):
            if tid not in matched_tids:
                self._tracks[tid].lost_frames += 1
                if self._tracks[tid].lost_frames > self.lost_track_buffer:
                    del self._tracks[tid]

        for d_idx in rem_high:
            tid = self._next_id
            self._next_id += 1
            self._tracks[tid] = _TrackedBox(
                track_id=tid,
                box=boxes[d_idx].copy(),
                velocity=np.zeros((2,), dtype=np.float32),
                lost_frames=0,
            )
            assigned[d_idx] = tid

        return assigned


@dataclass
class _TrackMemory:
    seated_tables: dict[str, float] = field(default_factory=dict)
    trajectory: deque[tuple[float, float, float]] = field(default_factory=lambda: deque(maxlen=90))
    visited_staff_post: bool = False
    last_seen: float = 0.0


class WaiterApproachFilter:
    """Filters standing detections near tables to separate waiters from recently stood guests."""

    def __init__(
        self,
        *,
        guest_stand_cooldown_seconds: float | None = None,
        min_travel_px: float | None = None,
    ):
        self.guest_stand_cooldown_seconds = float(
            guest_stand_cooldown_seconds
            if guest_stand_cooldown_seconds is not None
            else getattr(settings, "WAITER_GUEST_STAND_COOLDOWN_SECONDS", 25.0)
        )
        self.min_travel_px = float(
            min_travel_px
            if min_travel_px is not None
            else getattr(settings, "WAITER_MIN_TRAVEL_PX", 50.0)
        )
        self._tracks: dict[int, _TrackMemory] = {}

    def reset(self) -> None:
        self._tracks.clear()

    def _prune_stale(self, video_time: float, ttl_seconds: float = 120.0) -> None:
        stale = [
            tid
            for tid, mem in self._tracks.items()
            if (video_time - mem.last_seen) > ttl_seconds
        ]
        for tid in stale:
            del self._tracks[tid]

    def record_seated(
        self,
        seated_detections: sv.Detections,
        zones: list[dict],
        video_time: float,
    ) -> None:
        """Record which table each tracked seated person occupies."""
        tracker_ids = seated_detections.tracker_id
        if tracker_ids is None or len(seated_detections) == 0:
            return

        for i in range(len(seated_detections)):
            raw_tid = tracker_ids[i]
            if raw_tid is None or int(raw_tid) < 0:
                continue
            tid = int(raw_tid)
            b = seated_detections.xyxy[i]
            pt = (
                (float(b[0]) + float(b[2])) / 2.0,
                float(b[1]) + 0.60 * float(b[3] - b[1]),
            )
            mem = self._tracks.setdefault(tid, _TrackMemory())
            mem.last_seen = video_time
            mem.trajectory.append((video_time, pt[0], pt[1]))

            for zone in zones:
                if zone.get("zone_type", "table") != "table":
                    continue
                poly = zone["counting_zone"].polygon
                if cv2.pointPolygonTest(poly, pt, True) >= -15.0:
                    mem.seated_tables[zone["name"]] = video_time

    def record_staff_posts(
        self,
        all_detections: sv.Detections,
        staff_post_zones: list[dict],
        video_time: float,
    ) -> None:
        """Mark track IDs observed inside staff_post zones."""
        tracker_ids = all_detections.tracker_id
        if tracker_ids is None or len(all_detections) == 0 or not staff_post_zones:
            return
        for i in range(len(all_detections)):
            raw_tid = tracker_ids[i]
            if raw_tid is None or int(raw_tid) < 0:
                continue
            tid = int(raw_tid)
            b = all_detections.xyxy[i]
            pt = (
                (float(b[0]) + float(b[2])) / 2.0,
                float(b[1]) + 0.85 * float(b[3] - b[1]),
            )
            for zone in staff_post_zones:
                poly = zone["counting_zone"].polygon
                if cv2.pointPolygonTest(poly, pt, True) >= 0:
                    mem = self._tracks.setdefault(tid, _TrackMemory())
                    mem.visited_staff_post = True
                    mem.last_seen = video_time
                    break

    def filter_standing_approaches(
        self,
        standing_detections: sv.Detections,
        table_zones: list[dict],
        video_time: float,
    ) -> tuple[dict[str, int], dict[int, str], set[int]]:
        """Assign standing people to table service zones, excluding guests who just stood up.

        Returns (staff_counts_by_table, assigned_staff_labels_by_idx, filtered_guest_indices).
        """
        staff_counts = {zone["name"]: 0 for zone in table_zones}
        assigned_labels: dict[int, str] = {}
        filtered_guest_indices: set[int] = set()

        tracker_ids = standing_detections.tracker_id
        self._prune_stale(video_time)

        for i in range(len(standing_detections)):
            b = standing_detections.xyxy[i]
            pt = (
                (float(b[0]) + float(b[2])) / 2.0,
                float(b[1]) + 0.85 * float(b[3] - b[1]),
            )

            tid: int | None = None
            if tracker_ids is not None and tracker_ids[i] is not None and int(tracker_ids[i]) >= 0:
                tid = int(tracker_ids[i])
                mem = self._tracks.setdefault(tid, _TrackMemory())
                mem.last_seen = video_time
                mem.trajectory.append((video_time, pt[0], pt[1]))
            else:
                mem = None

            matches: list[tuple[str, float, np.ndarray]] = []
            for zone in table_zones:
                dist = cv2.pointPolygonTest(zone["service_polygon"], pt, True)
                if dist >= 0:
                    cx, cy = zone["centroid"]
                    dist_to_center = float(np.hypot(pt[0] - cx, pt[1] - cy))
                    matches.append((zone["name"], dist_to_center, zone["counting_zone"].polygon))

            if not matches:
                continue

            matches.sort(key=lambda x: x[1])
            chosen_table, _, counting_poly = matches[0]

            if mem is not None and not mem.visited_staff_post:
                last_seated = mem.seated_tables.get(chosen_table)
                if last_seated is not None and (video_time - last_seated) <= self.guest_stand_cooldown_seconds:
                    # This person was seated at this very table moments ago — treat as standing guest.
                    filtered_guest_indices.add(i)
                    continue

                # Check if track started inside this table's counting polygon without arriving from outside.
                if len(mem.trajectory) >= 2:
                    _, x0, y0 = mem.trajectory[0]
                    started_inside = cv2.pointPolygonTest(counting_poly, (x0, y0), True) >= 0
                    travel = float(np.hypot(pt[0] - x0, pt[1] - y0))
                    if started_inside and travel < self.min_travel_px and any(
                        (video_time - ts) <= self.guest_stand_cooldown_seconds
                        for ts in mem.seated_tables.values()
                    ):
                        filtered_guest_indices.add(i)
                        continue

            staff_counts[chosen_table] += 1
            assigned_labels[i] = chosen_table

        return staff_counts, assigned_labels, filtered_guest_indices
