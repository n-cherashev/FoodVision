"""Async mock camera connector streaming the two default demo videos into CV pipelines."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
import logging
from pathlib import Path
import threading
import time
from typing import AsyncIterator

import cv2
import numpy as np
import supervision as sv
from ultralytics import YOLO

from config import get_demo_videos_dir, settings
from dashboard import RestaurantDashboard, _format_duration
from database.repository import (
    delete_camera_in_db,
    load_active_zones,
    load_cameras_from_db,
    load_platform_rules,
    sync_tables,
    upsert_camera_in_db,
)
from services.dish_detector import DishDetector
from services.table_detector import TableDetector
from services.video_processor import VideoProcessor
from utils.device import configure_torch_threads, resolve_device
from utils.video_utils import encode_frame, resize_frame

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class MockCameraSpec:
    venue_id: str
    camera_id: str
    code: str
    name: str
    venue_name: str
    video_filename: str = ""
    source_type: str = "mp4"  # mp4 | rtsp | http
    stream_url: str = ""

    @property
    def key(self) -> str:
        return f"{self.venue_id}:{self.camera_id}"

    @property
    def session_id(self) -> str:
        return f"{self.venue_id}-{self.camera_id}"

    @property
    def is_live_stream(self) -> bool:
        return self.source_type in ("rtsp", "http") and bool(self.stream_url)


DEFAULT_MOCK_CAMERAS: tuple[MockCameraSpec, ...] = (
    MockCameraSpec(
        venue_id="pat",
        camera_id="hall-01",
        code="CAM 01",
        name="Основной зал",
        venue_name="На Патриарших",
        video_filename="waiter_table_lifecycle_1080p.mp4",
    ),
    MockCameraSpec(
        venue_id="pok",
        camera_id="hall-01",
        code="CAM 01",
        name="Основной зал",
        venue_name="На Покровке",
        video_filename="cctv_restaurant_demo.mp4",
    ),
)


@dataclass
class CameraRuntimeState:
    spec: MockCameraSpec
    status: str = "idle"  # idle | starting | running | stopped | error
    error: str | None = None
    video_time: float = 0.0
    duration_seconds: float = 0.0
    fps: float = 25.0
    frame_width: int = 1280
    frame_height: int = 720
    frame_seq: int = 0
    latest_video_chunk: bytes | None = None
    latest_dashboard_chunk: bytes | None = None
    latest_combined_chunk: bytes | None = None
    latest_raw_frame: np.ndarray | None = None
    latest_status: dict = field(
        default_factory=lambda: {
            "total_tables": 0,
            "occupied_tables": 0,
            "occupancy_rate": 0.0,
            "seated_guests": 0,
            "standing_guests": 0,
            "total_guests": 0,
            "total_capacity": 0,
            "capacity_rate": 0.0,
            "staff_at_tables": 0,
            "alerts_count": 0,
            "video_time": 0.0,
            "video_time_formatted": "00:00",
            "tables": [],
        }
    )
    processor: VideoProcessor | None = None
    task: asyncio.Task | None = None
    stop_event: asyncio.Event | None = None
    frame_condition: asyncio.Condition | None = None


class AsyncMockCameraConnectorManager:
    """Manages concurrent async CV pipelines for MP4 and RTSP/HTTP cameras backed by DB."""

    def __init__(self, specs: tuple[MockCameraSpec, ...] | None = None):
        if specs is not None:
            resolved_specs = list(specs)
        else:
            resolved_specs = self._load_or_seed_specs()

        self._specs: dict[str, MockCameraSpec] = {s.key: s for s in resolved_specs}
        self._states: dict[str, CameraRuntimeState] = {}
        for spec in resolved_specs:
            state = CameraRuntimeState(spec=spec)
            self._probe_video_metadata(state)
            self._states[spec.key] = state

        self._executor = ThreadPoolExecutor(max_workers=max(4, len(resolved_specs) * 2), thread_name_prefix="cam-cv")
        self._predict_lock = threading.Lock()
        self._detect_lock = threading.Lock()
        self._model_lock = threading.Lock()
        self._pose_model: YOLO | None = None
        self._dish_detector: DishDetector | None = None
        self._table_detector: TableDetector | None = None

    @staticmethod
    def _load_or_seed_specs() -> list[MockCameraSpec]:
        db_rows = load_cameras_from_db()
        if db_rows:
            return [
                MockCameraSpec(
                    venue_id=r["venue_id"],
                    camera_id=r["camera_id"],
                    code=r["code"],
                    name=r["name"],
                    venue_name=r["venue_name"],
                    video_filename=r["video_filename"],
                    source_type=r["source_type"],
                    stream_url=r["stream_url"],
                )
                for r in db_rows
            ]
        for s in DEFAULT_MOCK_CAMERAS:
            upsert_camera_in_db({
                "id": s.key,
                "venue_id": s.venue_id,
                "camera_id": s.camera_id,
                "code": s.code,
                "name": s.name,
                "venue_name": s.venue_name,
                "source_type": s.source_type,
                "stream_url": s.stream_url,
                "video_filename": s.video_filename,
            })
        return list(DEFAULT_MOCK_CAMERAS)

    def upsert_camera(self, spec: MockCameraSpec) -> dict:
        upsert_camera_in_db({
            "id": spec.key,
            "venue_id": spec.venue_id,
            "camera_id": spec.camera_id,
            "code": spec.code,
            "name": spec.name,
            "venue_name": spec.venue_name,
            "source_type": spec.source_type,
            "stream_url": spec.stream_url,
            "video_filename": spec.video_filename,
        })
        self._specs[spec.key] = spec
        existing = self._states.get(spec.key)
        if existing is not None:
            existing.spec = spec
            self._probe_video_metadata(existing)
        else:
            st = CameraRuntimeState(spec=spec)
            self._probe_video_metadata(st)
            self._states[spec.key] = st
        return self.get_camera_summary(spec.venue_id, spec.camera_id)

    async def remove_camera(self, venue_id: str, camera_id: str) -> None:
        key = f"{venue_id}:{camera_id}"
        if key in self._states:
            await self.stop_camera(venue_id, camera_id)
            self._states.pop(key, None)
        self._specs.pop(key, None)
        delete_camera_in_db(venue_id, camera_id)

    def resolve_source_target(self, spec: MockCameraSpec) -> str:
        if spec.is_live_stream:
            return spec.stream_url
        return str(self.resolve_video_path(spec))

    def resolve_video_path(self, spec: MockCameraSpec) -> Path:
        demo_dir = get_demo_videos_dir()
        candidate = demo_dir / spec.video_filename
        if candidate.exists():
            return candidate
        videos_dir = Path(settings.VIDEO_PATH).parent
        v_candidate = videos_dir / spec.video_filename
        if v_candidate.exists():
            return v_candidate
        fallback = Path(settings.VIDEO_PATH)
        if fallback.name == spec.video_filename and fallback.exists():
            return fallback
        return candidate

    def _probe_video_metadata(self, state: CameraRuntimeState) -> None:
        if state.spec.is_live_stream:
            state.fps = 25.0
            state.duration_seconds = 0.0
            return
        path = self.resolve_video_path(state.spec)
        if not path.exists():
            return
        cap = cv2.VideoCapture(str(path))
        if not cap.isOpened():
            return
        try:
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
            if not np.isfinite(fps) or fps <= 0:
                fps = 25.0
            frame_count = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0)
            w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280)
            h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720)
            state.fps = fps
            state.duration_seconds = round(frame_count / fps, 2) if frame_count > 0 else 0.0
            state.frame_width = w
            state.frame_height = h
        finally:
            cap.release()

    def _get_shared_models(self) -> tuple[YOLO, DishDetector]:
        with self._model_lock:
            if self._pose_model is None:
                configure_torch_threads(getattr(settings, "TORCH_NUM_THREADS", 0))
                self._pose_model = YOLO(settings.MODEL_PATH, task="pose")
            if self._dish_detector is None:
                resolved = resolve_device(str(getattr(settings, "DEVICE", "auto")))
                self._dish_detector = DishDetector(device=resolved)
            return self._pose_model, self._dish_detector

    def _get_table_detector(self) -> TableDetector:
        with self._model_lock:
            if self._table_detector is None:
                self._table_detector = TableDetector()
            return self._table_detector

    def get_state(self, venue_id: str, camera_id: str) -> CameraRuntimeState:
        key = f"{venue_id}:{camera_id}"
        state = self._states.get(key)
        if state is None:
            raise KeyError(f"Camera '{key}' is not registered in mock connector")
        return state

    def list_cameras(self) -> list[dict]:
        items = []
        for state in self._states.values():
            spec = state.spec
            zones = load_active_zones(
                restaurant_id=spec.venue_id,
                fallback_to_file=False,
                camera_id=spec.camera_id,
            )
            video_path = self.resolve_video_path(spec)
            items.append({
                "venueId": spec.venue_id,
                "venueName": spec.venue_name,
                "cameraId": spec.camera_id,
                "code": spec.code,
                "name": spec.name,
                "sessionId": spec.session_id,
                "sourceType": spec.source_type,
                "streamUrl": spec.stream_url,
                "videoFilename": spec.video_filename,
                "videoAvailable": spec.is_live_stream or video_path.exists(),
                "durationSeconds": state.duration_seconds,
                "fps": round(state.fps, 2),
                "frameWidth": state.frame_width,
                "frameHeight": state.frame_height,
                "status": state.status,
                "error": state.error,
                "videoTime": round(state.video_time, 2),
                "zonesCount": len(zones),
                "dataFreshness": state.latest_status.get(
                    "data_freshness", "Fresh" if state.status == "running" else "NoData"
                ),
                "qualityStatus": state.latest_status.get("quality_status", "unknown"),
                "qualityIssues": state.latest_status.get("quality_issues", []),
                "processingFps": state.latest_status.get("processing_fps", 0.0),
                "latestStatus": dict(state.latest_status),
            })
        return items

    def get_frame_at_sync(self, venue_id: str, camera_id: str, seconds: float | None = None) -> tuple[np.ndarray | None, float]:
        state = self.get_state(venue_id, camera_id)
        if (seconds is None or state.spec.is_live_stream) and state.latest_raw_frame is not None:
            return state.latest_raw_frame.copy(), state.video_time

        source_target = self.resolve_source_target(state.spec)
        if not state.spec.is_live_stream and not Path(source_target).exists():
            return None, 0.0

        cap = cv2.VideoCapture(source_target)
        if not cap.isOpened():
            return None, 0.0
        try:
            if state.spec.is_live_stream:
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                ret, frame = cap.read()
                return (frame if ret else None), 0.0
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
            if not np.isfinite(fps) or fps <= 0:
                fps = 25.0
            target_sec = max(0.0, float(seconds if seconds is not None else 0.0))
            if state.duration_seconds > 0:
                target_sec = min(target_sec, max(0.0, state.duration_seconds - 0.05))
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(target_sec * fps))
            ret, frame = cap.read()
            if not ret:
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                ret, frame = cap.read()
                target_sec = 0.0
            return (frame if ret else None), target_sec
        finally:
            cap.release()

    async def get_frame_at(self, venue_id: str, camera_id: str, seconds: float | None = None) -> tuple[np.ndarray | None, float]:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._executor, self.get_frame_at_sync, venue_id, camera_id, seconds)

    async def autodetect_tables(self, venue_id: str, camera_id: str, seconds: float | None = None) -> dict:
        frame, ts = await self.get_frame_at(venue_id, camera_id, seconds)
        if frame is None:
            raise FileNotFoundError(f"Video frame unavailable for camera {venue_id}:{camera_id}")

        def _detect():
            detector = self._get_table_detector()
            with self._predict_lock:
                return detector.detect_tables(frame)

        loop = asyncio.get_running_loop()
        detected = await loop.run_in_executor(self._executor, _detect)
        h, w = frame.shape[:2]
        return {"tables": detected, "frame_width": w, "frame_height": h, "video_time": ts}

    async def start_camera(self, venue_id: str, camera_id: str) -> dict:
        state = self.get_state(venue_id, camera_id)
        if state.task is not None and not state.task.done():
            await self.reload_camera_zones(venue_id, camera_id)
            return self.get_camera_summary(venue_id, camera_id)

        zones = load_active_zones(
            restaurant_id=venue_id,
            fallback_to_file=False,
            camera_id=camera_id,
        )
        if not zones:
            raise ValueError(f"Зоны столов для ресторана '{venue_id}' ещё не заданы и не сохранены в БД.")

        source_target = self.resolve_source_target(state.spec)
        if not state.spec.is_live_stream and not Path(source_target).exists():
            raise FileNotFoundError(f"Видео файл '{source_target}' не найден для камеры {state.spec.key}")

        state.status = "starting"
        state.error = None
        state.latest_video_chunk = None
        state.latest_dashboard_chunk = None
        state.latest_combined_chunk = None
        state.frame_seq = 0
        state.stop_event = asyncio.Event()
        state.frame_condition = asyncio.Condition()

        loop = asyncio.get_running_loop()

        def _init_processor() -> VideoProcessor:
            pose_model, shared_dish = self._get_shared_models()
            # Give each camera its own DishDetector state (history + baseline) while sharing heavy weights.
            cam_dish_detector = DishDetector(
                shared_model=shared_dish.model,
                shared_custom_model=shared_dish.custom_model,
            )
            sync_tables([(z["name"], z["max"]) for z in zones])
            rules = load_platform_rules()
            approach_min = rules.get("approach")
            sla_wait = (
                float(approach_min) * 60.0
                if isinstance(approach_min, (int, float)) and approach_min > 0
                else float(settings.SLA_WAIT_SECONDS)
            )
            off_min = rules.get("off")
            break_min = rules.get("break")
            phone_min = rules.get("phone")
            proc = VideoProcessor(
                dish_detector=cam_dish_detector,
                restaurant_id=venue_id,
                camera_id=camera_id,
                session_id=state.spec.session_id,
                zones_config=zones,
                pose_model=pose_model,
                predict_lock=self._predict_lock,
                detect_lock=self._detect_lock,
                sla_wait_seconds=sla_wait,
                post_off_limit_seconds=(
                    float(off_min) * 60.0
                    if isinstance(off_min, (int, float)) and off_min > 0
                    else None
                ),
                post_break_limit_seconds=(
                    float(break_min) * 60.0
                    if isinstance(break_min, (int, float)) and break_min > 0
                    else None
                ),
                post_phone_seconds=(
                    float(phone_min) * 60.0
                    if isinstance(phone_min, (int, float)) and phone_min > 0
                    else None
                ),
            )
            proc.begin_run()
            frame0, _ = self.get_frame_at_sync(venue_id, camera_id, 0.0)
            if frame0 is not None:
                proc.warmup(frame0, 0.0)
            return proc

        state.processor = await loop.run_in_executor(self._executor, _init_processor)
        state.task = asyncio.create_task(
            self._run_camera_loop(state, Path(source_target) if not state.spec.is_live_stream else source_target),
            name=f"camera-{state.spec.key}",
        )
        return self.get_camera_summary(venue_id, camera_id)

    async def stop_camera(self, venue_id: str, camera_id: str) -> dict:
        state = self.get_state(venue_id, camera_id)
        if state.stop_event is not None:
            state.stop_event.set()
        if state.frame_condition is not None:
            async with state.frame_condition:
                state.frame_condition.notify_all()
        if state.task is not None and not state.task.done():
            try:
                await asyncio.wait_for(state.task, timeout=10.0)
            except asyncio.TimeoutError:
                state.task.cancel()
                try:
                    await state.task
                except asyncio.CancelledError:
                    pass
        state.task = None
        state.status = "stopped"
        return self.get_camera_summary(venue_id, camera_id)

    async def reload_camera_zones(self, venue_id: str, camera_id: str) -> int:
        state = self.get_state(venue_id, camera_id)
        zones = load_active_zones(
            restaurant_id=venue_id,
            fallback_to_file=False,
            camera_id=camera_id,
        )
        if state.processor is not None and zones:
            loop = asyncio.get_running_loop()
            await loop.run_in_executor(self._executor, state.processor.reload_zones, zones)
        return len(zones)

    async def stop_all(self) -> None:
        tasks = [
            self.stop_camera(state.spec.venue_id, state.spec.camera_id)
            for state in self._states.values()
            if state.task is not None and not state.task.done()
        ]
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._executor.shutdown(wait=False)

    async def auto_start_if_configured(self) -> None:
        if not getattr(settings, "AUTO_START_CAMERAS", False):
            return
        for state in self._states.values():
            zones = load_active_zones(restaurant_id=state.spec.venue_id, fallback_to_file=False)
            if zones and self.resolve_video_path(state.spec).exists():
                try:
                    await self.start_camera(state.spec.venue_id, state.spec.camera_id)
                except Exception as exc:
                    logger.warning("Auto-start failed for %s: %s", state.spec.key, exc)

    def get_camera_summary(self, venue_id: str, camera_id: str) -> dict:
        state = self.get_state(venue_id, camera_id)
        spec = state.spec
        zones = load_active_zones(restaurant_id=spec.venue_id, fallback_to_file=False)
        return {
            "venueId": spec.venue_id,
            "venueName": spec.venue_name,
            "cameraId": spec.camera_id,
            "code": spec.code,
            "name": spec.name,
            "sessionId": spec.session_id,
            "videoFilename": spec.video_filename,
            "status": state.status,
            "error": state.error,
            "videoTime": round(state.video_time, 2),
            "durationSeconds": state.duration_seconds,
            "zonesCount": len(zones),
            "dataFreshness": state.latest_status.get(
                "data_freshness", "Fresh" if state.status == "running" else "NoData"
            ),
            "qualityStatus": state.latest_status.get("quality_status", "unknown"),
            "qualityIssues": state.latest_status.get("quality_issues", []),
            "processingFps": state.latest_status.get("processing_fps", 0.0),
            "latestStatus": dict(state.latest_status),
        }

    async def stream_frames(self, venue_id: str, camera_id: str, mode: str = "video") -> AsyncIterator[bytes]:
        state = self.get_state(venue_id, camera_id)
        if state.frame_condition is None:
            state.frame_condition = asyncio.Condition()
        last_seq = 0
        while True:
            cond = state.frame_condition
            async with cond:
                while state.frame_seq == last_seq:
                    if state.stop_event is not None and state.stop_event.is_set():
                        return
                    if state.status in ("stopped", "error"):
                        return
                    try:
                        await asyncio.wait_for(cond.wait(), timeout=0.5)
                    except asyncio.TimeoutError:
                        continue
                last_seq = state.frame_seq
                if mode == "dashboard":
                    chunk = state.latest_dashboard_chunk
                elif mode == "combined":
                    chunk = state.latest_combined_chunk
                else:
                    chunk = state.latest_video_chunk
            if chunk is not None:
                yield chunk

    async def _run_camera_loop(self, state: CameraRuntimeState, video_source: Path | str) -> None:
        assert state.processor is not None
        assert state.stop_event is not None
        assert state.frame_condition is not None

        loop = asyncio.get_running_loop()
        processor = state.processor
        cap: cv2.VideoCapture | None = None
        video_time = 0.0
        is_live = state.spec.is_live_stream
        source_str = str(video_source)

        def _open_capture():
            c = cv2.VideoCapture(source_str)
            if not c.isOpened():
                raise RuntimeError(f"Could not open video source: {source_str}")
            if is_live:
                c.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                fps = float(c.get(cv2.CAP_PROP_FPS) or 25.0)
            else:
                fps = sv.VideoInfo.from_video_path(source_str).fps
            return c, (float(fps) if fps and np.isfinite(fps) and fps > 0 else 25.0)

        def _step_frame(
            c: cv2.VideoCapture,
            timeline_fps: float,
            frame_index: int,
            last_clip_time: float,
            use_pts: bool,
            last_pts_ms: float | None,
            frames_to_advance: int,
            live_elapsed: float,
        ):
            restarted = False
            if is_live:
                # Drain buffered frames on live RTSP/HTTP stream so latency stays low.
                for _ in range(min(3, max(0, frames_to_advance - 1))):
                    c.grab()
                ret, frame = c.read()
                if not ret:
                    return None
                clip_time = live_elapsed
            else:
                if frames_to_advance > 1:
                    for _ in range(frames_to_advance - 1):
                        if not c.grab():
                            c.set(cv2.CAP_PROP_POS_FRAMES, 0)
                            frame_index = 0
                            last_pts_ms = None
                            restarted = True
                            processor.end_run(last_clip_time)
                            processor.begin_run()
                            break
                        frame_index += 1

                ret, frame = c.read()
                if not ret:
                    c.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    frame_index = 0
                    last_pts_ms = None
                    restarted = True
                    processor.end_run(last_clip_time)
                    processor.begin_run()
                    ret, frame = c.read()
                    if not ret:
                        return None

                clip_time = frame_index / timeline_fps
                if use_pts:
                    pts_ms = c.get(cv2.CAP_PROP_POS_MSEC)
                    if np.isfinite(pts_ms) and pts_ms >= 0 and (last_pts_ms is None or pts_ms > last_pts_ms):
                        last_pts_ms = pts_ms
                        clip_time = pts_ms / 1000.0
                    else:
                        use_pts = False
            current_time = clip_time

            raw_copy = frame.copy()
            annotated, stats = processor.process_frame(frame, current_time)
            if settings.RESIZE_VIDEO:
                annotated = resize_frame(annotated, width=settings.VIDEO_WIDTH)
            video_chunk = encode_frame(annotated)

            dash_chunk: bytes | None = None
            comb_chunk: bytes | None = None
            if settings.SHOW_DASHBOARD:
                table_services = stats.get("table_services", {})
                dashboard.tables = list(processor.tables)
                dashboard.update(
                    table_counts=stats["table_counts"],
                    seated_guests=stats["seated_guests"],
                    occupancy_seconds=stats["occupancy_seconds"],
                    table_services=table_services,
                )
                panel = dashboard.render(height=annotated.shape[0])
                dash_chunk = encode_frame(panel)
                comb_chunk = encode_frame(np.hstack([annotated, panel]))

            return (
                restarted,
                frame_index + 1,
                use_pts,
                last_pts_ms,
                current_time,
                clip_time,
                raw_copy,
                video_chunk,
                dash_chunk,
                comb_chunk,
                stats,
            )

        try:
            cap, timeline_fps = await loop.run_in_executor(self._executor, _open_capture)
            dashboard = RestaurantDashboard(
                tables=processor.tables,
                width=settings.DASHBOARD_WIDTH,
                title_scale=0.48,
                title_thickness=1,
                heading_scale=0.44,
                heading_thickness=1,
                stat_scale=0.72,
                stat_thickness=1,
                table_id_scale=0.45,
                table_id_thickness=1,
                table_count_scale=0.37,
                table_count_thickness=1,
                timer_scale=0.4,
                timer_thickness=1,
                text_scale=0.5,
                text_thickness=1,
            )
            state.status = "running"
            stream_fps = (
                min(timeline_fps, float(settings.STREAM_FPS))
                if getattr(settings, "STREAM_FPS", 0.0) > 0
                else timeline_fps
            )
            frame_interval = 1.0 / stream_fps
            frame_index = 0
            last_clip_time = 0.0
            use_pts = True
            last_pts_ms: float | None = None
            loop_wall_start: float | None = None

            logger.info(
                "Async camera loop started: %s (%s @ %.1f fps, stream=%.1f fps, async_cv=%s)",
                state.spec.key,
                source_str,
                timeline_fps,
                stream_fps,
                processor.async_inference,
            )

            live_start_wall = time.monotonic()
            reconnect_attempts = 0
            while not state.stop_event.is_set():
                now_wall = time.monotonic()
                if loop_wall_start is None:
                    loop_wall_start = now_wall
                    frames_to_advance = 1
                else:
                    target_frame = int((now_wall - loop_wall_start) * timeline_fps)
                    frames_to_advance = max(1, target_frame - frame_index + 1)

                step_result = await loop.run_in_executor(
                    self._executor,
                    _step_frame,
                    cap,
                    timeline_fps,
                    frame_index,
                    last_clip_time,
                    use_pts,
                    last_pts_ms,
                    frames_to_advance,
                    now_wall - live_start_wall,
                )
                if step_result is None:
                    if is_live and reconnect_attempts < 5 and not state.stop_event.is_set():
                        reconnect_attempts += 1
                        logger.warning("Live stream %s dropped; reconnecting (%d/5)", state.spec.key, reconnect_attempts)
                        await loop.run_in_executor(self._executor, cap.release)
                        await asyncio.sleep(min(4.0, 0.5 * reconnect_attempts))
                        cap, timeline_fps = await loop.run_in_executor(self._executor, _open_capture)
                        continue
                    break
                reconnect_attempts = 0

                (
                    restarted,
                    frame_index,
                    use_pts,
                    last_pts_ms,
                    current_time,
                    clip_time,
                    raw_copy,
                    video_chunk,
                    dash_chunk,
                    comb_chunk,
                    stats,
                ) = step_result

                if restarted:
                    loop_wall_start = time.monotonic()
                last_clip_time = clip_time
                video_time = clip_time
                state.video_time = clip_time
                state.latest_raw_frame = raw_copy
                state.latest_status = self._build_status_payload(processor, stats, clip_time)

                async with state.frame_condition:
                    state.latest_video_chunk = video_chunk
                    state.latest_dashboard_chunk = dash_chunk
                    state.latest_combined_chunk = comb_chunk
                    state.frame_seq += 1
                    state.frame_condition.notify_all()

                elapsed = time.monotonic() - now_wall
                sleep_time = frame_interval - elapsed
                if sleep_time > 0:
                    await asyncio.sleep(sleep_time)
                else:
                    await asyncio.sleep(0)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Camera loop error for %s", state.spec.key)
            state.status = "error"
            state.error = str(exc)
        finally:
            if cap is not None:
                await loop.run_in_executor(self._executor, cap.release)
            try:
                await loop.run_in_executor(self._executor, processor.end_run, video_time)
            except Exception:
                logger.exception("Error ending run for %s", state.spec.key)
            processor.close()
            if state.status != "error":
                state.status = "stopped"
            if state.frame_condition is not None:
                async with state.frame_condition:
                    state.frame_condition.notify_all()

    @staticmethod
    def _build_status_payload(processor: VideoProcessor, stats: dict, video_time: float) -> dict:
        table_services = stats.get("table_services", {})
        table_statuses = []
        total_capacity = 0
        occupied_count = 0
        alerts_count = 0
        for t in processor.tables:
            tid = t["id"]
            tmax = t["max"]
            total_capacity += tmax
            count = stats["table_counts"].get(tid, 0)
            svc = table_services.get(tid, {})
            service_state = svc.get("service_state", "dining" if count > 0 else "available")
            has_belongings = bool(svc.get("has_belongings", False))
            is_occ = count > 0 or has_belongings or service_state in ("waiting_service", "alert_overdue", "serviced", "dining")
            if count > 0 or has_belongings:
                occupied_count += 1
            if service_state == "alert_overdue":
                alerts_count += 1
            occ_sec = stats["occupancy_seconds"].get(tid)
            waiting_sec = float(svc.get("waiting_seconds", 0.0))
            first_contact_sec = svc.get("first_contact_seconds")
            needs_cleaning_sec = float(svc.get("needs_cleaning_seconds", 0.0))
            cleaning_sec = float(svc.get("cleaning_seconds", 0.0))
            table_statuses.append({
                "id": tid,
                "name": tid,
                "count": count,
                "max": tmax,
                "state": "occupied" if is_occ else "available",
                "occupancy_seconds": round(occ_sec, 1) if occ_sec is not None else None,
                "occupancy_formatted": _format_duration(occ_sec) if occ_sec is not None else "СВОБОДЕН",
                "service_state": service_state,
                "waiting_seconds": round(waiting_sec, 1),
                "waiting_formatted": _format_duration(waiting_sec),
                "first_contact_seconds": round(first_contact_sec, 1) if first_contact_sec is not None else None,
                "first_contact_formatted": _format_duration(first_contact_sec) if first_contact_sec is not None else None,
                "sla_violated": bool(svc.get("sla_violated", False)),
                "staff_visits_count": int(svc.get("staff_visits_count", 0)),
                "staff_at_table": bool(svc.get("staff_at_table", False)),
                "dishes_detected": bool(svc.get("dishes_detected", False)),
                "has_belongings": has_belongings,
                "pre_existing_service": bool(svc.get("pre_existing_service", False)),
                "needs_cleaning_seconds": round(needs_cleaning_sec, 1),
                "cleaning_seconds": round(cleaning_sec, 1),
            })

        total_tables = len(processor.tables)
        occ_rate = round((occupied_count / total_tables * 100), 1) if total_tables > 0 else 0.0
        cap_rate = round((stats["seated_guests"] / total_capacity * 100), 1) if total_capacity > 0 else 0.0

        return {
            "total_tables": total_tables,
            "occupied_tables": occupied_count,
            "occupancy_rate": occ_rate,
            "seated_guests": stats["seated_guests"],
            "standing_guests": int(stats.get("standing_guests", 0)),
            "total_guests": int(stats.get("total_guests", stats["seated_guests"])),
            "standing_hall_counts": dict(stats.get("standing_hall_counts", {})),
            "total_capacity": total_capacity,
            "capacity_rate": cap_rate,
            "staff_at_tables": int(stats.get("staff_at_tables", 0)),
            "staff_posts": list(stats.get("staff_posts", [])),
            "data_freshness": stats.get("data_freshness", "Fresh"),
            "quality_status": stats.get("quality_status", "ok"),
            "quality_issues": list(stats.get("quality_issues", [])),
            "processing_fps": float(stats.get("processing_fps", 0.0)),
            "alerts_count": alerts_count,
            "video_time": round(video_time, 1),
            "video_time_formatted": _format_duration(video_time),
            "tables": table_statuses,
        }


camera_manager = AsyncMockCameraConnectorManager()
