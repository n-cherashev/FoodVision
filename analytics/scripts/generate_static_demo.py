"""Generate H.264 pipeline-processed demo videos and real static telemetry JSON for GitHub Pages."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import cv2
import httpx
from ultralytics import YOLO

from config import settings
from services.dish_detector import DishDetector
from services.video_processor import VideoProcessor

_p = Path(__file__).resolve()
REPO_ROOT = _p.parents[2] if len(_p.parents) > 2 else Path("/app")
DEMO_DIR = Path(os.environ.get("DEMO_SRC_DIR", str(REPO_ROOT / "frontend" / "public" / "demo")))
OUT_DIR = Path(os.environ.get("DEMO_OUT_DIR", str(DEMO_DIR)))
CLIPS_OUT_DIR = OUT_DIR / "clips"
STATIC_JSON_PATH = OUT_DIR / "static-platform-data.json"
MODELS_DIR = Path(os.environ.get("MODELS_DIR", str(REPO_ROOT / "models")))
BACKEND_URL = os.environ.get("BACKEND_URL", "http://localhost:8080")


def _transcode_h264(raw_path: Path, out_path: Path, crf: int = 24) -> None:
    if shutil.which("ffmpeg") is None:
        shutil.copy2(raw_path, out_path)
        return
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(raw_path),
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            str(crf),
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(out_path),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def _fetch_live_overview() -> dict:
    with httpx.Client(timeout=15.0) as client:
        res = client.get(f"{BACKEND_URL}/api/platform/overview")
        res.raise_for_status()
        return res.json()


def _fetch_live_forecasts(today_iso: str) -> dict[str, dict]:
    forecasts: dict[str, dict] = {}
    with httpx.Client(timeout=15.0) as client:
        for scope in ("all", "pat", "pok"):
            res = client.get(
                f"{BACKEND_URL}/api/platform/forecast",
                params={"date": today_iso, "restaurant": scope, "norm": 12, "min": 2},
            )
            res.raise_for_status()
            forecasts[scope] = res.json()
    return forecasts


def _build_live_tables(stats: dict | None, zones_cfg: list[dict]) -> list[dict]:
    table_zones = [z for z in zones_cfg if str(z.get("zone_type", "table")).lower() == "table"]
    if not stats:
        return []
    result = []
    for z in table_zones:
        name = z["name"]
        count = int(stats.get("table_counts", {}).get(name, 0))
        occ_sec = stats.get("occupancy_seconds", {}).get(name)
        svc = stats.get("table_services", {}).get(name, {})
        result.append(
            {
                "id": name,
                "name": name,
                "count": count,
                "max": int(z["max"]),
                "state": "occupied" if (count > 0 or svc.get("has_belongings")) else "available",
                "occupancy_seconds": round(float(occ_sec), 1) if occ_sec is not None else None,
                "service_state": svc.get("service_state", "available"),
                "waiting_seconds": svc.get("waiting_seconds", 0.0),
                "first_contact_seconds": svc.get("first_contact_seconds"),
                "sla_violated": svc.get("sla_violated", False),
                "staff_visits_count": svc.get("staff_visits_count", 0),
                "staff_at_table": svc.get("staff_at_table", False),
                "dishes_detected": svc.get("dishes_detected", False),
                "has_belongings": svc.get("has_belongings", False),
                "needs_cleaning_seconds": svc.get("needs_cleaning_seconds", 0.0),
                "cleaning_seconds": svc.get("cleaning_seconds", 0.0),
            }
        )
    return result


def _compute_metrics_summary(sessions: list[dict], latest_tables: list[dict]) -> dict:
    peak_guests = max(
        [sum(int(t.get("count", 0)) for t in latest_tables)]
        + [int(s.get("maxPeople", 0)) for s in sessions]
    )
    completed = [s for s in sessions if s.get("endedAt") is not None]
    visit_durs = [max(0.0, float(s["endedAt"]) - float(s["startedAt"])) for s in completed]
    avg_visit = round(sum(visit_durs) / len(visit_durs), 1) if visit_durs else None

    first_contacts = [
        max(0.0, float(s["firstContactAt"]) - float(s["startedAt"]))
        for s in sessions
        if s.get("firstContactAt") is not None
    ]
    avg_first = round(sum(first_contacts) / len(first_contacts), 1) if first_contacts else None

    clean_durs = [
        float(s["cleaningDurationSeconds"])
        for s in sessions
        if s.get("cleaningDurationSeconds") is not None
    ]
    avg_clean = round(sum(clean_durs) / len(clean_durs), 1) if clean_durs else None

    total_approaches = sum(int(s.get("staffVisitsCount", 0)) for s in sessions)
    sla_count = sum(1 for s in sessions if s.get("slaViolated"))
    return {
        "peakGuests": peak_guests,
        "totalVisits": len(sessions),
        "completedVisits": len(completed),
        "avgVisitSeconds": avg_visit,
        "avgFirstContactSeconds": avg_first,
        "avgCleaningSeconds": avg_clean,
        "totalApproaches": total_approaches,
        "slaViolationsCount": sla_count,
        "hasPosData": False,
        "avgOrderToFoodSeconds": None,
        "avgBillToCloseSeconds": None,
    }


def _process_venue_video(
    venue_overview: dict,
    pose_model: YOLO,
    dish_detector: DishDetector,
    pose_device: str,
    tmp_dir: Path,
    base_dt: datetime,
) -> tuple[dict, list[dict]]:
    venue_id = venue_overview["id"]
    cam = venue_overview["camera"]
    cam_id = cam["id"]
    session_id = f"{venue_id}-{cam_id}"
    src_video = DEMO_DIR / cam["videoFilename"]

    is_pat = venue_id == "pat"
    out_video = OUT_DIR / (
        "sample_video_1_processed.mp4" if is_pat else "cctv_restaurant_demo_processed.mp4"
    )
    poster_path = OUT_DIR / (
        "sample_video_1_poster.jpg" if is_pat else "cctv_restaurant_demo_poster.jpg"
    )
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    zones_cfg = [
        {
            "id": z["id"],
            "name": z["name"],
            "max": z["capacity"],
            "zone_type": z.get("zoneType", "table"),
            "role": z.get("role"),
            "counting_polygon": [[p["x"], p["y"]] for p in z.get("countingPolygon", [])],
            "display_polygon": [[p["x"], p["y"]] for p in z.get("displayPolygon", [])],
            **(
                {"service_polygon": [[p["x"], p["y"]] for p in z["servicePolygon"]]}
                if z.get("servicePolygon")
                else {}
            ),
        }
        for z in venue_overview["zones"]
    ]

    recorded_events: list[dict] = []
    recorded_sessions: list[dict] = []
    active_sessions: dict[str, dict] = {}
    prev_people: dict[str, int] = {}
    prev_belongings: dict[str, bool] = {}
    prev_occupied: dict[str, bool] = {}
    clips_staging = tmp_dir / f"clips_{venue_id}"
    clips_staging.mkdir(parents=True, exist_ok=True)
    clip_rewrites: list[tuple[dict, str]] = []
    event_ver = 1

    def _add_event(
        table_id: str,
        event_type: str,
        vt: float,
        description: str,
        clip_url: str | None = None,
        actual_val: float | None = None,
        unit: str = "сек",
    ) -> None:
        nonlocal event_ver
        ts_iso = (base_dt + timedelta(seconds=vt)).isoformat()
        ev_obj = {
            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{session_id}:{table_id}:{event_type}:{vt:.2f}:{event_ver}")),
            "sessionId": session_id,
            "tableId": table_id,
            "eventType": event_type,
            "source": "VideoAnalytics",
            "videoPositionSeconds": round(vt, 2),
            "timestamp": ts_iso,
            "description": description,
            "actionId": None,
            "version": event_ver,
            "createdAt": ts_iso,
            "clipUrl": None,
            "actualValue": round(actual_val if actual_val is not None else vt, 1),
            "unit": unit,
        }
        if clip_url and clip_url.startswith("/api/clips/"):
            clip_rewrites.append((ev_obj, clip_url.split("/")[-1]))
        recorded_events.append(ev_obj)
        event_ver += 1

    def _fake_sync_table_state(
        session_id: str,
        table_id: str,
        people_count: int,
        is_occupied: bool,
        video_time: float,
        restaurant_id: str = "default",
        service_state: str | None = None,
        service_events: list | None = None,
        has_belongings: bool = False,
        freshness: str = "Fresh",
    ) -> None:
        had_people = prev_people.get(table_id, 0) > 0
        has_people_now = people_count > 0
        if has_people_now != had_people:
            _add_event(
                table_id,
                "PeopleArrived" if has_people_now else "PeopleLeft",
                video_time,
                f"Гости сели за стол (человек: {people_count})" if has_people_now else "Гости покинули стол",
                actual_val=float(people_count if has_people_now else 0),
                unit="гостей",
            )
        prev_people[table_id] = people_count

        had_bel = prev_belongings.get(table_id, False)
        if has_belongings != had_bel:
            _add_event(
                table_id,
                "ItemsPlaced" if has_belongings else "ItemsRemoved",
                video_time,
                "На столе обнаружены личные вещи" if has_belongings else "Личные вещи убраны со стола",
            )
        prev_belongings[table_id] = has_belongings

        was_occ = prev_occupied.get(table_id, False)
        if is_occupied != was_occ:
            _add_event(
                table_id,
                "OccupancyChanged",
                video_time,
                "Стол занят (люди или оставленные вещи)" if is_occupied else "Стол освободился",
            )
        prev_occupied[table_id] = is_occupied

        for evt in service_events or []:
            etype = evt.event_type if hasattr(evt, "event_type") else evt["event_type"]
            desc = evt.description if hasattr(evt, "description") else evt["description"]
            evt_vt = evt.video_time if hasattr(evt, "video_time") else evt["video_time"]
            clip = getattr(evt, "clip_url", None) if hasattr(evt, "clip_url") else evt.get("clip_url")
            actual = evt_vt
            unit = "сек"
            if etype == "StaffApproached":
                if "#" in desc:
                    continue
                try:
                    actual = float(desc.replace(",", ".").split()[-2])
                except Exception:
                    actual = evt_vt
            _add_event(table_id, etype, evt_vt, desc, clip_url=clip, actual_val=actual, unit=unit)

    def _fake_start_session(name: str, started_at: float, max_people: int, **kwargs) -> None:
        sess = {
            "id": len(recorded_sessions) + 1,
            "tableId": name,
            "restaurantId": venue_id,
            "sessionId": session_id,
            "startedAt": round(started_at, 2),
            "endedAt": None,
            "maxPeople": int(max_people),
            "firstContactAt": None,
            "staffVisitsCount": 0,
            "slaViolated": False,
            "cleaningDurationSeconds": None,
        }
        active_sessions[name] = sess
        recorded_sessions.append(sess)

    def _fake_update_max(name: str, max_people: int, **kwargs) -> None:
        if name in active_sessions:
            active_sessions[name]["maxPeople"] = max(active_sessions[name]["maxPeople"], int(max_people))

    def _fake_close_session(name: str, ended_at: float, **kwargs) -> None:
        if name in active_sessions:
            active_sessions[name]["endedAt"] = round(max(active_sessions[name]["startedAt"], ended_at), 2)
            del active_sessions[name]

    def _fake_sync_service(
        table_id: str,
        first_contact_at: float | None,
        staff_visits_count: int,
        sla_violated: bool,
        cleaning_duration_seconds: float | None = None,
        **kwargs,
    ) -> None:
        target = active_sessions.get(table_id)
        if target is None:
            for s in reversed(recorded_sessions):
                if s["tableId"] == table_id:
                    target = s
                    break
        if target is None:
            return
        if first_contact_at is not None and target["firstContactAt"] is None:
            target["firstContactAt"] = round(target["startedAt"] + float(first_contact_at), 2)
        target["staffVisitsCount"] = max(int(target["staffVisitsCount"]), int(staff_visits_count))
        target["slaViolated"] = bool(target["slaViolated"] or sla_violated)
        if cleaning_duration_seconds is not None:
            target["cleaningDurationSeconds"] = round(float(cleaning_duration_seconds), 1)

    with (
        patch.object(settings, "MODEL_PATH", str(MODELS_DIR / "yolo11x-pose.pt")),
        patch.object(settings, "HALF", False),
        patch.object(settings, "DISH_CHECK_INTERVAL_SECONDS", 0.5),
        patch.object(settings, "CLIPS_DIR", str(clips_staging)),
        patch("services.video_processor.sync_table_state", side_effect=_fake_sync_table_state),
        patch("services.video_processor.sync_session_service_metrics", side_effect=_fake_sync_service),
        patch("services.video_processor.insert_occupancy_snapshot"),
        patch("services.video_processor.sync_staff_post_stats"),
        patch("services.occupancy_service.close_leftover_sessions"),
        patch("services.occupancy_service.start_session", side_effect=_fake_start_session),
        patch("services.occupancy_service.update_session_max", side_effect=_fake_update_max),
        patch("services.occupancy_service.close_session", side_effect=_fake_close_session),
        patch("services.occupancy_service.close_all_sessions"),
    ):
        proc = VideoProcessor(
            dish_detector=dish_detector,
            zones_config=zones_cfg,
            pose_model=pose_model,
            device=pose_device,
            inference_stride=3,
            async_inference=False,
            restaurant_id=venue_id,
            camera_id=cam_id,
            session_id=session_id,
        )
        # Skip offline rendering CPU FPS drops inside StreamQualityMonitor
        orig_eval = proc.quality_monitor.evaluate
        proc.quality_monitor.evaluate = lambda frame, check_fps=False: orig_eval(frame, check_fps=False)

        proc.begin_run()
        cap = cv2.VideoCapture(str(src_video))
        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)

        raw_out = tmp_dir / f"{venue_id}_processed_raw.mp4"
        writer = cv2.VideoWriter(str(raw_out), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
        assert writer.isOpened()

        timeline: list[dict] = []
        last_sample_t = -1.0
        last_stats: dict | None = None
        last_vt = 0.0
        frame_idx = 0

        while True:
            ret, frame = cap.read()
            if not ret:
                break
            vt = frame_idx / fps
            last_vt = vt
            if frame_idx == 0:
                cv2.imwrite(str(poster_path), frame, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
            annotated, stats = proc.process_frame(frame, vt)
            writer.write(annotated)
            last_stats = stats

            if vt - last_sample_t >= 0.5 or frame_idx == total_frames - 1:
                last_sample_t = vt
                timeline.append(
                    {
                        "time": round(vt, 2),
                        "seated_guests": int(stats["seated_guests"]),
                        "standing_guests": int(stats["standing_guests"]),
                        "total_guests": int(stats["total_guests"]),
                        "staff_at_tables": int(stats["staff_at_tables"]),
                        "tables": _build_live_tables(stats, zones_cfg),
                        "staff_posts": list(stats.get("staff_posts", [])),
                    }
                )
            frame_idx += 1

        cap.release()
        writer.release()
        proc.end_run(last_vt)
        proc.close()

        # Transcode to browser-playable H.264 MP4
        _transcode_h264(raw_out, out_video, crf=24)

    for ev_obj, fname in clip_rewrites:
        src_clip = clips_staging / fname
        if src_clip.exists():
            CLIPS_OUT_DIR.mkdir(parents=True, exist_ok=True)
            dst_clip = CLIPS_OUT_DIR / fname
            _transcode_h264(src_clip, dst_clip, crf=26)
            ev_obj["clipUrl"] = f"demo/clips/{fname}"

    for sess in list(active_sessions.values()):
        sess["endedAt"] = round(max(sess["startedAt"], last_vt), 2)

    final_tables = _build_live_tables(last_stats, zones_cfg)
    table_states = []
    for t in final_tables:
        cleaning_status = (
            "NeedsCleaning"
            if t["service_state"] in ("needs_cleaning", "cleaning")
            else ("Ready" if not t["count"] and not t.get("has_belongings") else "Unknown")
        )
        table_states.append(
            {
                "sessionId": session_id,
                "tableId": t["id"],
                "restaurantId": venue_id,
                "hasPeople": t["count"] > 0,
                "peopleCount": int(t["count"]),
                "hasBelongings": bool(t.get("has_belongings", False)),
                "hasOpenOrders": False,
                "isOccupied": bool(t["count"] > 0 or t.get("has_belongings", False)),
                "cleaningStatus": cleaning_status,
                "videoFreshness": "Fresh",
                "ordersFreshness": "NoData",
                "lastVideoPositionSeconds": round(last_vt, 2),
                "lastVideoObservationTime": (base_dt + timedelta(seconds=last_vt)).isoformat(),
                "lastOrderUpdateTime": None,
                "wasUsedInSession": bool(t["staff_visits_count"] > 0 or t["count"] > 0),
            }
        )

    # Sort newest first matching Backend API order
    recorded_events.sort(key=lambda e: (e["videoPositionSeconds"], e["version"]), reverse=True)
    recorded_sessions_sorted = sorted(recorded_sessions, key=lambda s: s["startedAt"], reverse=True)

    updated_venue = {
        **venue_overview,
        "camera": {
            **cam,
            "status": "idle",
            "error": None,
            "videoTime": round(last_vt, 2),
            "durationSeconds": round(last_vt, 2),
            "dataFreshness": "Fresh",
            "qualityStatus": "ok",
            "qualityIssues": [],
            "latestStatus": {
                "total_tables": len(final_tables),
                "occupied_tables": sum(1 for t in final_tables if t["state"] == "occupied"),
                "seated_guests": int((last_stats or {}).get("seated_guests", 0)),
                "standing_guests": int((last_stats or {}).get("standing_guests", 0)),
                "total_guests": int((last_stats or {}).get("total_guests", 0)),
                "staff_at_tables": int((last_stats or {}).get("staff_at_tables", 0)),
                "staff_posts": list((last_stats or {}).get("staff_posts", [])),
                "alerts_count": sum(1 for e in recorded_events if e["eventType"] in ("SlaOverdue", "PhoneUsageDetected", "PostUnattended")),
                "video_time": round(last_vt, 2),
                "tables": final_tables,
            },
        },
        "tableStates": table_states,
        "staffPosts": [
            {
                "sessionId": session_id,
                "restaurantId": venue_id,
                **sp,
            }
            for sp in list((last_stats or {}).get("staff_posts", []))
        ],
        "events": recorded_events,
        "occupancySessions": recorded_sessions_sorted,
        "metricsSummary": _compute_metrics_summary(recorded_sessions_sorted, final_tables),
    }
    updated_venue["cameras"] = [updated_venue["camera"]]
    print(
        f"[{venue_id}] frames={frame_idx}, duration={last_vt:.2f}s, "
        f"timeline_pts={len(timeline)}, events={len(recorded_events)}, sessions={len(recorded_sessions)}, "
        f"out={out_video.name} ({out_video.stat().st_size // 1024} KB)"
    )
    return updated_venue, timeline


def main() -> None:
    if CLIPS_OUT_DIR.exists():
        shutil.rmtree(CLIPS_OUT_DIR)

    overview = _fetch_live_overview()
    today_iso = (overview.get("periodRange") or {}).get("today") or datetime.now(timezone.utc).date().isoformat()
    forecasts = _fetch_live_forecasts(today_iso)

    pose_model_path = MODELS_DIR / "yolo11x-pose.pt"
    dish_model_path = MODELS_DIR / "yolo11x.onnx"
    import torch

    if torch.cuda.is_available():
        pose_device = "cuda:0"
    elif torch.backends.mps.is_available():
        pose_device = "mps"
    else:
        pose_device = "cpu"
    print(f"[generate_static_demo] pose_device={pose_device}", flush=True)
    pose_model = YOLO(str(pose_model_path), task="pose")
    dish_detector = DishDetector(model_path=str(dish_model_path), device="cpu")

    base_dt = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)

    new_venues: list[dict] = []
    timelines: dict[str, list[dict]] = {}
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for v in overview["venues"]:
            updated_v, tl = _process_venue_video(
                v, pose_model, dish_detector, pose_device, tmp_dir, base_dt
            )
            new_venues.append(updated_v)
            timelines[v["id"]] = tl

    static_payload = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "overview": {
            "venues": new_venues,
            "rules": overview["rules"],
            "reviews": {},
            "plans": overview.get("plans", []),
            "periodRange": overview.get("periodRange"),
        },
        "forecasts": forecasts,
        "timelines": timelines,
    }
    STATIC_JSON_PATH.write_text(
        json.dumps(static_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Wrote {STATIC_JSON_PATH} ({STATIC_JSON_PATH.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
