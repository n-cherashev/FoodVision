"""Anonymized staff post presence and break-duration monitoring (by zone and role)."""

from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np
import supervision as sv

from config import settings


@dataclass(frozen=True)
class PostPresenceEvent:
    table_id: str
    event_type: str
    video_time: float
    description: str
    zone_type: str
    role: str
    clip_url: str | None = None


@dataclass
class _PostRuntime:
    zone_name: str
    zone_type: str
    role: str
    present_now: bool = False
    occupied_count: int = 0
    present_seconds: float = 0.0
    absent_seconds: float = 0.0
    absent_since: float | None = None
    unattended_alerted: bool = False
    break_stay_since: float | None = None
    break_alerted: bool = False
    incidents_count: int = 0
    phone_seconds: float = 0.0
    phone_incidents: int = 0


class PostPresenceMonitor:
    """Tracks anonymized presence/absence on staff posts and break times in rest zones."""

    def __init__(
        self,
        *,
        off_limit_seconds: float | None = None,
        break_limit_seconds: float | None = None,
    ):
        self.off_limit_seconds = float(
            off_limit_seconds
            if off_limit_seconds is not None
            else getattr(settings, "POST_OFF_LIMIT_SECONDS", 300.0)
        )
        self.break_limit_seconds = float(
            break_limit_seconds
            if break_limit_seconds is not None
            else getattr(settings, "POST_BREAK_LIMIT_SECONDS", 900.0)
        )
        self._posts: dict[str, _PostRuntime] = {}
        self._last_time: float | None = None

    def configure_zones(self, zones: list[dict]) -> None:
        new_posts: dict[str, _PostRuntime] = {}
        for z in zones:
            zt = str(z.get("zone_type") or "table").lower()
            if zt not in ("staff_post", "rest_zone"):
                continue
            name = z["name"]
            role = str(z.get("role") or ("Персонал" if zt == "rest_zone" else "Пост"))
            existing = self._posts.get(name)
            if existing is not None and existing.zone_type == zt:
                existing.role = role
                new_posts[name] = existing
            else:
                new_posts[name] = _PostRuntime(zone_name=name, zone_type=zt, role=role)
        self._posts = new_posts

    def reset(self) -> None:
        self._last_time = None
        for st in self._posts.values():
            st.present_now = False
            st.occupied_count = 0
            st.present_seconds = 0.0
            st.absent_seconds = 0.0
            st.absent_since = None
            st.unattended_alerted = False
            st.break_stay_since = None
            st.break_alerted = False
            st.incidents_count = 0
            st.phone_seconds = 0.0
            st.phone_incidents = 0

    def record_phone_metrics(self, zone_name: str, dt: float, episode_fired: bool) -> None:
        st = self._posts.get(zone_name)
        if st is None:
            return
        if dt > 0:
            st.phone_seconds += dt
        if episode_fired:
            st.phone_incidents += 1
            st.incidents_count += 1

    def update(
        self,
        zones: list[dict],
        detections: sv.Detections,
        video_time: float,
        *,
        extra_boxes: list[np.ndarray] | None = None,
    ) -> tuple[list[dict], list[PostPresenceEvent]]:
        """Update presence/absence & break timers and return (post_summaries, events)."""
        if not self._posts:
            self.configure_zones(zones)

        dt = 0.0
        if self._last_time is not None and video_time >= self._last_time:
            dt = min(2.5, video_time - self._last_time)
        self._last_time = video_time

        counts: dict[str, int] = {name: 0 for name in self._posts}
        zone_map = {z["name"]: z for z in zones if z["name"] in self._posts}

        candidate_boxes: list[np.ndarray] = [
            detections.xyxy[i] for i in range(len(detections))
        ]
        if extra_boxes:
            for eb in extra_boxes:
                eb_arr = np.asarray(eb, dtype=np.float32)
                ecx = (float(eb_arr[0]) + float(eb_arr[2])) / 2.0
                ecy = (float(eb_arr[1]) + float(eb_arr[3])) / 2.0
                dup = False
                for pb in candidate_boxes:
                    x1 = max(float(eb_arr[0]), float(pb[0]))
                    y1 = max(float(eb_arr[1]), float(pb[1]))
                    x2 = min(float(eb_arr[2]), float(pb[2]))
                    y2 = min(float(eb_arr[3]), float(pb[3]))
                    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
                    area_e = max(1.0, float(eb_arr[2] - eb_arr[0]) * float(eb_arr[3] - eb_arr[1]))
                    area_p = max(1.0, float(pb[2] - pb[0]) * float(pb[3] - pb[1]))
                    iou = inter / max(1.0, area_e + area_p - inter)
                    pcx = (float(pb[0]) + float(pb[2])) / 2.0
                    pcy = (float(pb[1]) + float(pb[3])) / 2.0
                    if iou >= 0.30 or np.hypot(ecx - pcx, ecy - pcy) <= 28.0:
                        dup = True
                        break
                if not dup:
                    candidate_boxes.append(eb_arr)

        for b in candidate_boxes:
            cx = (float(b[0]) + float(b[2])) / 2.0
            # Check both torso center (for staff occluded behind counters) and lower body anchor.
            pt_mid = (cx, (float(b[1]) + float(b[3])) / 2.0)
            pt_low = (cx, float(b[1]) + 0.75 * float(b[3] - b[1]))
            for name, z in zone_map.items():
                poly = z["counting_zone"].polygon
                if (
                    cv2.pointPolygonTest(poly, pt_mid, True) >= 0
                    or cv2.pointPolygonTest(poly, pt_low, True) >= 0
                ):
                    counts[name] += 1

        events: list[PostPresenceEvent] = []
        for name, st in self._posts.items():
            cnt = counts.get(name, 0)
            st.occupied_count = cnt
            st.present_now = cnt > 0

            if st.zone_type == "staff_post":
                if cnt > 0:
                    st.present_seconds += dt
                    st.absent_since = None
                    st.unattended_alerted = False
                else:
                    st.absent_seconds += dt
                    if st.absent_since is None:
                        st.absent_since = video_time
                    unattended_dur = video_time - st.absent_since
                    if unattended_dur + 1e-9 >= self.off_limit_seconds and not st.unattended_alerted:
                        st.unattended_alerted = True
                        st.incidents_count += 1
                        events.append(
                            PostPresenceEvent(
                                table_id=name,
                                event_type="PostUnattended",
                                video_time=video_time,
                                description=(
                                    f"Пост «{name}» ({st.role}) без сотрудника {unattended_dur:.0f} с "
                                    f"(норматив {self.off_limit_seconds:.0f} с)"
                                ),
                                zone_type="staff_post",
                                role=st.role,
                            )
                        )
            else:
                # rest_zone: track continuous break duration
                if cnt > 0:
                    st.present_seconds += dt
                    if st.break_stay_since is None:
                        st.break_stay_since = video_time
                    stay_dur = video_time - st.break_stay_since
                    if stay_dur + 1e-9 >= self.break_limit_seconds and not st.break_alerted:
                        st.break_alerted = True
                        st.incidents_count += 1
                        events.append(
                            PostPresenceEvent(
                                table_id=name,
                                event_type="BreakExceeded",
                                video_time=video_time,
                                description=(
                                    f"Превышен перерыв в зоне «{name}» ({st.role}): "
                                    f"{stay_dur:.0f} с (норматив {self.break_limit_seconds:.0f} с)"
                                ),
                                zone_type="rest_zone",
                                role=st.role,
                            )
                        )
                else:
                    st.absent_seconds += dt
                    st.break_stay_since = None
                    st.break_alerted = False

        return self.get_summaries(video_time), events

    def get_summaries(self, video_time: float = 0.0) -> list[dict]:
        out: list[dict] = []
        for st in self._posts.values():
            total = st.present_seconds + st.absent_seconds
            presence_pct = round((st.present_seconds / total * 100.0), 1) if total > 0 else (100.0 if st.present_now else 0.0)
            unattended_cur = (
                max(0.0, video_time - st.absent_since)
                if st.zone_type == "staff_post" and st.absent_since is not None
                else 0.0
            )
            break_cur = (
                max(0.0, video_time - st.break_stay_since)
                if st.zone_type == "rest_zone" and st.break_stay_since is not None
                else 0.0
            )
            out.append({
                "zoneName": st.zone_name,
                "zoneType": st.zone_type,
                "role": st.role,
                "presentNow": st.present_now,
                "occupiedCount": st.occupied_count,
                "presencePct": presence_pct,
                "presentSeconds": round(st.present_seconds, 1),
                "absentSeconds": round(st.absent_seconds, 1),
                "currentUnattendedSeconds": round(unattended_cur, 1),
                "currentBreakSeconds": round(break_cur, 1),
                "phoneSeconds": round(st.phone_seconds, 1),
                "phoneIncidents": st.phone_incidents,
                "incidentsCount": st.incidents_count,
            })
        return out
