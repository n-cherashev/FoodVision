"""Phone usage detector restricted exclusively to stationary staff_post zones."""

from __future__ import annotations

from dataclasses import dataclass
import logging
from typing import Any

import cv2
import numpy as np
import supervision as sv

from config import settings
from services.post_monitor import PostPresenceEvent

logger = logging.getLogger(__name__)

CELL_PHONE_COCO_ID = 67


@dataclass
class _PhoneZoneState:
    active_since: float | None = None
    last_seen: float | None = None
    last_step_time: float | None = None
    episode_reported: bool = False


class PostPhoneDetector:
    """Detects sustained phone usage inside ``staff_post`` zones using pose + phone crops.

    Never runs on guest dining tables to avoid false positives on guests or notepads.
    """

    def __init__(
        self,
        *,
        phone_hold_seconds: float | None = None,
        phone_conf: float | None = None,
        occlusion_grace_seconds: float = 2.0,
    ):
        self.phone_hold_seconds = float(
            phone_hold_seconds
            if phone_hold_seconds is not None
            else getattr(settings, "POST_PHONE_SECONDS", 180.0)
        )
        self.phone_conf = float(
            phone_conf
            if phone_conf is not None
            else getattr(settings, "POST_PHONE_CONF", 0.30)
        )
        self.occlusion_grace_seconds = occlusion_grace_seconds
        self._zones: dict[str, _PhoneZoneState] = {}

    def reset(self) -> None:
        self._zones.clear()

    @staticmethod
    def _has_phone_posture(
        person_box: np.ndarray,
        person_xy: np.ndarray | None,
        person_conf: np.ndarray | None,
    ) -> bool:
        """Check whether wrist keypoints (9, 10) are raised into head/chest interaction region."""
        if person_xy is None:
            return True
        y_min = float(person_box[1])
        y_max = float(person_box[3])
        h = max(1.0, y_max - y_min)

        # Check COCO-17 left/right wrists (9, 10) relative to shoulders (5, 6) and nose (0)
        for wrist_idx in (9, 10):
            if person_conf is not None and person_conf[wrist_idx] < 0.25:
                continue
            wx, wy = float(person_xy[wrist_idx][0]), float(person_xy[wrist_idx][1])
            if wx <= 0 and wy <= 0:
                continue
            # Wrist raised into upper 65% of body box (reading/calling posture)
            if wy <= y_min + 0.65 * h:
                return True
        return False

    @staticmethod
    def _crop_hand_or_upper_roi(
        frame: np.ndarray,
        person_box: np.ndarray,
        person_xy: np.ndarray | None,
        person_conf: np.ndarray | None,
    ) -> np.ndarray | None:
        fh, fw = frame.shape[:2]
        x1, y1, x2, y2 = [int(v) for v in person_box]
        bw = max(20, x2 - x1)
        bh = max(20, y2 - y1)

        # Prefer tight upper-body/wrist ROI around wrists and head if keypoints exist
        pts: list[tuple[float, float]] = []
        if person_xy is not None:
            for idx in (0, 5, 6, 9, 10):
                if person_conf is not None and person_conf[idx] < 0.25:
                    continue
                px, py = float(person_xy[idx][0]), float(person_xy[idx][1])
                if px > 0 or py > 0:
                    pts.append((px, py))

        if pts:
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            pad = max(32, int(0.22 * max(bw, bh)))
            rx1 = max(0, int(min(xs)) - pad)
            ry1 = max(0, int(min(ys)) - pad)
            rx2 = min(fw, int(max(xs)) + pad)
            ry2 = min(fh, int(max(ys)) + pad)
        else:
            rx1 = max(0, x1 - 12)
            ry1 = max(0, y1 - 12)
            rx2 = min(fw, x2 + 12)
            ry2 = min(fh, min(y2, y1 + int(0.75 * bh)) + 12)

        if rx2 - rx1 < 24 or ry2 - ry1 < 24:
            return None
        return frame[ry1:ry2, rx1:rx2]

    def evaluate(
        self,
        frame: np.ndarray | None,
        staff_post_zones: list[dict],
        detections: sv.Detections,
        kp_xy: Any,
        kp_conf: Any,
        video_time: float,
        *,
        detect_model: Any = None,
        device: str = "cpu",
        precomputed_phone_boxes: np.ndarray | None = None,
    ) -> tuple[dict[str, tuple[float, bool]], list[PostPresenceEvent]]:
        """Evaluate ``staff_post`` zones only.

        Returns ({zone_name: (dt_phone_seconds, episode_fired)}, events).
        """
        results_map: dict[str, tuple[float, bool]] = {}
        events: list[PostPresenceEvent] = []
        if not staff_post_zones:
            return results_map, events

        kp_xy_np = kp_xy.cpu().numpy() if hasattr(kp_xy, "cpu") else kp_xy
        kp_conf_np = kp_conf.cpu().numpy() if hasattr(kp_conf, "cpu") else kp_conf

        for z in staff_post_zones:
            if str(z.get("zone_type") or "").lower() != "staff_post":
                continue
            zname = z["name"]
            role = str(z.get("role") or "Персонал")
            poly = z["counting_zone"].polygon
            st = self._zones.setdefault(zname, _PhoneZoneState())

            dt_active = 0.0
            if st.last_step_time is not None and video_time >= st.last_step_time:
                step_dt = min(2.5, video_time - st.last_step_time)
            else:
                step_dt = 0.0
            st.last_step_time = video_time

            detected_now = False
            for i in range(len(detections)):
                box = detections.xyxy[i]
                pt = (
                    (float(box[0]) + float(box[2])) / 2.0,
                    float(box[1]) + 0.75 * float(box[3] - box[1]),
                )
                if cv2.pointPolygonTest(poly, pt, True) < 0:
                    continue

                p_xy = kp_xy_np[i] if kp_xy_np is not None and i < len(kp_xy_np) else None
                p_conf = kp_conf_np[i] if kp_conf_np is not None and i < len(kp_conf_np) else None
                if not self._has_phone_posture(box, p_xy, p_conf):
                    continue

                if precomputed_phone_boxes is not None:
                    for pb in precomputed_phone_boxes:
                        pcx = (float(pb[0]) + float(pb[2])) / 2.0
                        pcy = (float(pb[1]) + float(pb[3])) / 2.0
                        if (box[0] - 15) <= pcx <= (box[2] + 15) and (box[1] - 15) <= pcy <= (box[3] + 15):
                            detected_now = True
                            break
                elif detect_model is not None and frame is not None:
                    crop = self._crop_hand_or_upper_roi(frame, box, p_xy, p_conf)
                    if crop is not None:
                        try:
                            pred = list(
                                detect_model.predict(
                                    crop,
                                    classes=[CELL_PHONE_COCO_ID],
                                    conf=self.phone_conf,
                                    device=device,
                                    verbose=False,
                                )
                            )[0]
                            if pred.boxes is not None and len(pred.boxes) > 0:
                                detected_now = True
                        except Exception as exc:
                            logger.debug("PostPhoneDetector crop predict error: %s", exc)

                if detected_now:
                    break

            episode_fired = False
            if detected_now:
                if st.active_since is None:
                    st.active_since = video_time
                    st.episode_reported = False
                st.last_seen = video_time
                dt_active = step_dt
                held = video_time - st.active_since
                if held + 1e-9 >= self.phone_hold_seconds and not st.episode_reported:
                    st.episode_reported = True
                    episode_fired = True
                    events.append(
                        PostPresenceEvent(
                            table_id=zname,
                            event_type="PhoneUsageDetected",
                            video_time=video_time,
                            description=(
                                f"Использование телефона на посту «{zname}» ({role}) "
                                f"в течение {held:.0f} с — на проверку менеджером"
                            ),
                            zone_type="staff_post",
                            role=role,
                        )
                    )
            else:
                if st.last_seen is not None and (video_time - st.last_seen) > self.occlusion_grace_seconds:
                    st.active_since = None
                    st.last_seen = None
                    st.episode_reported = False

            results_map[zname] = (dt_active, episode_fired)

        return results_map, events
