"""Background video execution and MJPEG streaming.

This module runs the video pipeline in one background thread and streams the
latest processed frames to browsers. It owns thread lifecycle, the shared
frame mailbox, and synchronization only: per-frame detection, filtering, and
counting live in ``services.video_processor.VideoProcessor``, and occupancy
sessions are managed by ``services.occupancy_service.OccupancyService``.
Browsers only read the mailbox -- connecting, refreshing, or disconnecting
never starts a processing run and never touches processing state.
"""

import threading
import time

import cv2
import numpy as np
import supervision as sv

from config import settings
from dashboard import RestaurantDashboard, _format_duration
from services.video_processor import VideoProcessor
from utils.video_utils import encode_frame, resize_frame
from utils.video_writer import close_writer, open_writer, write_frame

VIDEO_PATH = settings.VIDEO_PATH

# --- shared frame state ---
#
# One background thread processes the video exactly once and publishes each
# encoded frame into this thread-safe mailbox; MJPEG clients only read it.

_frame_condition = threading.Condition()
_latest_chunk = None
_latest_video_chunk = None
_latest_dashboard_chunk = None
_latest_combined_chunk = None
_frame_seq = 0
_processing_done = False

_stats_lock = threading.Lock()
_latest_restaurant_status = {
    "total_tables": 0,
    "occupied_tables": 0,
    "occupancy_rate": 0.0,
    "seated_guests": 0,
    "total_capacity": 0,
    "capacity_rate": 0.0,
    "staff_at_tables": 0,
    "alerts_count": 0,
    "video_time": 0.0,
    "video_time_formatted": "00:00",
    "tables": [],
}

_processing_thread = None
_thread_lock = threading.Lock()
_stop_event = threading.Event()

_raw_frame_lock = threading.Lock()
_latest_raw_frame = None
_latest_video_time = 0.0

_processor = None  # shared VideoProcessor (tests may pass a stand-in)


def _get_processor() -> VideoProcessor:
    global _processor
    if _processor is None:
        _processor = VideoProcessor()
    return _processor


def _publish_chunks(video_chunk, dashboard_chunk=None, combined_chunk=None):
    """Store the newest encoded frames and wake every waiting streamer."""
    global _latest_chunk, _latest_video_chunk, _latest_dashboard_chunk, _latest_combined_chunk, _frame_seq
    with _frame_condition:
        _latest_video_chunk = video_chunk
        _latest_dashboard_chunk = dashboard_chunk
        _latest_combined_chunk = combined_chunk
        _latest_chunk = video_chunk  # Default is pure video without side panel
        _frame_seq += 1
        _frame_condition.notify_all()


def _set_processing_done():
    global _processing_done
    with _frame_condition:
        _processing_done = True
        _frame_condition.notify_all()


def _process_video(processor):
    """Run the processing pipeline once and publish frames for the streamers."""
    global _latest_raw_frame, _latest_video_time, _latest_restaurant_status
    print(f"[VIDEO_PROCESSOR] Thread _process_video started on {VIDEO_PATH}!", flush=True)
    cap = None
    writer = None
    writer_tried = False
    completed = False

    frame_index = 0
    use_pts = True
    last_pts_ms = None
    video_time = 0.0

    try:
        # Failures while initializing the run (drawing panel, session setup,
        # video file) still have to run the cleanup below.
        processor.begin_run()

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

        cap = cv2.VideoCapture(VIDEO_PATH)

        if not cap.isOpened():
            print(f"[VIDEO_PROCESSOR] Error reading video file: {VIDEO_PATH}", flush=True)
            raise RuntimeError(f"Error reading video file: {VIDEO_PATH}")

        fps = sv.VideoInfo.from_video_path(VIDEO_PATH).fps
        print(f"[VIDEO_PROCESSOR] Video opened successfully. FPS: {fps}", flush=True)
        # Frame-index timeline fallback when presentation timestamps are unusable.
        timeline_fps = fps if fps and np.isfinite(fps) and fps > 0 else None
        loop_offset_time = 0.0
        frame_interval = 1.0 / (timeline_fps or 25.0)

        while not _stop_event.is_set():
            loop_start = time.monotonic()
            ret, frame = cap.read()

            if not ret:
                # Video reached the end -> loop seamlessly back to beginning for live CCTV stream
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                frame_index = 0
                last_pts_ms = None
                loop_offset_time = video_time
                processor.begin_run()
                ret, frame = cap.read()
                if not ret:
                    break

            # Video timeline in seconds: the presentation timestamp when
            # reliable (finite, non-negative, strictly increasing),
            # otherwise frame index / the video's actual FPS.
            if use_pts:
                pts_ms = cap.get(cv2.CAP_PROP_POS_MSEC)
                if (
                    np.isfinite(pts_ms)
                    and pts_ms >= 0
                    and (last_pts_ms is None or pts_ms > last_pts_ms)
                ):
                    last_pts_ms = pts_ms
                    video_time = loop_offset_time + (pts_ms / 1000.0)
                else:
                    use_pts = False
            if not use_pts and timeline_fps is not None:
                video_time = loop_offset_time + (frame_index / timeline_fps)

            with _raw_frame_lock:
                _latest_raw_frame = frame.copy()
                _latest_video_time = video_time

            frame, stats = processor.process_frame(frame, video_time)

            # Resize the video frame if configured
            if settings.RESIZE_VIDEO:
                frame = resize_frame(frame, width=settings.VIDEO_WIDTH)

            # 1. Pure video frame (clean 16:9 view with detections and polygons, no glued sidebar)
            video_frame_data = encode_frame(frame)

            # 2. Render dashboard panel separately
            table_services = stats.get("table_services", {})
            dashboard.tables = list(processor.tables)
            dashboard.update(
                table_counts=stats["table_counts"],
                seated_guests=stats["seated_guests"],
                occupancy_seconds=stats["occupancy_seconds"],
                table_services=table_services,
            )
            panel = dashboard.render(height=frame.shape[0])
            dashboard_frame_data = encode_frame(panel)

            # 3. Combined frame (for legacy /stream?mode=combined)
            combined_frame = np.hstack([frame, panel])
            combined_frame_data = encode_frame(combined_frame)

            # 4. Structured restaurant status JSON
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
                service_state = svc.get(
                    "service_state", "dining" if count > 0 else "available"
                )
                is_occ = count > 0 or service_state in (
                    "waiting_service",
                    "alert_overdue",
                    "serviced",
                    "dining",
                )
                if count > 0:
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
                    "pre_existing_service": bool(svc.get("pre_existing_service", False)),
                    "needs_cleaning_seconds": round(needs_cleaning_sec, 1),
                    "cleaning_seconds": round(cleaning_sec, 1),
                })

            total_tables = len(processor.tables)
            occ_rate = round((occupied_count / total_tables * 100), 1) if total_tables > 0 else 0.0
            cap_rate = round((stats["seated_guests"] / total_capacity * 100), 1) if total_capacity > 0 else 0.0

            with _stats_lock:
                _latest_restaurant_status = {
                    "total_tables": total_tables,
                    "occupied_tables": occupied_count,
                    "occupancy_rate": occ_rate,
                    "seated_guests": stats["seated_guests"],
                    "total_capacity": total_capacity,
                    "capacity_rate": cap_rate,
                    "staff_at_tables": int(stats.get("staff_at_tables", 0)),
                    "alerts_count": alerts_count,
                    "video_time": round(video_time, 1),
                    "video_time_formatted": _format_duration(video_time),
                    "tables": table_statuses,
                }

            if not writer_tried:
                writer = open_writer(frame, fps)
                writer_tried = True

            write_frame(writer, frame)

            _publish_chunks(video_frame_data, dashboard_frame_data, combined_frame_data)

            if frame_index == 0 or frame_index % 25 == 0:
                print(f"[VIDEO_PROCESSOR] Frame {frame_index}, time: {video_time:.1f}s, seated: {stats['seated_guests']}, counts: {stats['table_counts']}", flush=True)

            frame_index += 1

            # Real-time pacing so playback matches actual video speed
            elapsed = time.monotonic() - loop_start
            sleep_time = frame_interval - elapsed
            if sleep_time > 0:
                time.sleep(sleep_time)

        completed = not _stop_event.is_set()
    finally:
        if cap is not None:
            cap.release()
        close_writer(writer, completed)
        # Processing has ended: close sessions that are still active (people
        # may still be seated) at the last processed video timestamp. A
        # failure there must not leave the stream waiting forever, so the
        # completion flag is always set.
        try:
            processor.end_run(video_time)
        finally:
            _set_processing_done()


def stream_frames(mode: str = "video"):
    """Yield MJPEG chunks with the latest frames from the background thread.

    mode:
      'video'     - pure video stream with YOLO poses and table polygon zones (no sidebar).
      'dashboard' - separate visual stream of the restaurant status dashboard.
      'combined'  - legacy combined frame (video + dashboard sidebar).
    """
    last_seq = 0
    while not _stop_event.is_set():
        with _frame_condition:
            while (
                _frame_seq == last_seq
                and not _processing_done
                and not _stop_event.is_set()
            ):
                _frame_condition.wait(timeout=0.5)
            if _stop_event.is_set():
                return
            if _frame_seq == last_seq and _processing_done:
                return
            last_seq = _frame_seq
            if mode == "dashboard":
                chunk = _latest_dashboard_chunk
            elif mode == "combined":
                chunk = _latest_combined_chunk
            else:
                chunk = _latest_video_chunk
        if chunk is not None:
            yield chunk


def get_restaurant_status() -> dict:
    """Return the latest restaurant statistics (occupancy, guest count, table statuses)."""
    with _stats_lock:
        return dict(_latest_restaurant_status)


def start_processing(processor=None):
    """Start the single background processing thread (idempotent).

    Calling this again while processing is running is a no-op, so only one
    thread can ever process the video. ``processor`` defaults to a shared
    ``VideoProcessor``; tests may pass a lightweight stand-in.
    """
    global _processing_thread, _latest_chunk, _frame_seq, _processing_done

    with _thread_lock:
        if _processing_thread is not None and _processing_thread.is_alive():
            print("[VIDEO_PROCESSOR] start_processing called, but thread already alive", flush=True)
            return

        print("[VIDEO_PROCESSOR] Initializing processor and starting thread...", flush=True)
        if processor is None:
            processor = _get_processor()

        with _frame_condition:
            _latest_chunk = None
            _frame_seq = 0
            _processing_done = False

        _stop_event.clear()
        thread = threading.Thread(
            target=_process_video,
            args=(processor,),
            name="video-processing",
            daemon=True,
        )
        _processing_thread = thread
        thread.start()
        print("[VIDEO_PROCESSOR] Thread started!", flush=True)


def stop_processing():
    """Stop the background thread and release the video resources.

    The thread reference is cleared only after the thread has actually
    stopped. While it is still running the reference stays visible, so
    ``start_processing`` can never spawn a second processing thread
    alongside it.
    """
    global _processing_thread

    _stop_event.set()
    with _frame_condition:
        _frame_condition.notify_all()

    with _thread_lock:
        thread = _processing_thread
        if thread is not None:
            thread.join(timeout=10.0)
            if not thread.is_alive():
                _processing_thread = None


def get_latest_raw_frame() -> tuple[np.ndarray | None, float]:
    """Return a copy of the latest raw video frame and its timestamp."""
    global _latest_raw_frame, _latest_video_time
    with _raw_frame_lock:
        if _latest_raw_frame is None:
            return None, 0.0
        return _latest_raw_frame.copy(), _latest_video_time


def get_frame_at(seconds: float) -> np.ndarray | None:
    """Read a specific frame from the video file by timestamp in seconds."""
    cap = cv2.VideoCapture(VIDEO_PATH)
    if not cap.isOpened():
        return None
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    cap.set(cv2.CAP_PROP_POS_FRAMES, int(seconds * fps))
    ret, frame = cap.read()
    cap.release()
    return frame if ret else None


def reload_processor_zones(zones: list[dict] | None = None) -> None:
    """Hot-reload zones in the running processor without stopping the stream."""
    proc = _get_processor()
    proc.reload_zones(zones)


def set_video_path(new_path: str) -> None:
    """Switch to a new video file and restart processing."""
    global VIDEO_PATH
    VIDEO_PATH = new_path
    stop_processing()
    start_processing()
