"""Ring-buffered MP4 clip recorder for event evidence playback."""

from __future__ import annotations

from collections import deque
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
import logging
from pathlib import Path
import threading
import uuid

import cv2
import numpy as np

from config import PROJECT_ROOT, settings

logger = logging.getLogger(__name__)


@dataclass
class _PendingClip:
    filename: str
    out_path: Path
    frames: list[bytes]
    stop_at_video_time: float
    fps: float
    frame_width: int
    frame_height: int
    metadata: dict = field(default_factory=dict)


class ClipRecorder:
    """Maintains a rolling JPEG frame buffer and writes short MP4 clips around events."""

    def __init__(
        self,
        clips_dir: str | Path | None = None,
        *,
        pre_seconds: float | None = None,
        post_seconds: float | None = None,
        target_fps: float = 15.0,
        max_buffer_frames: int = 300,
    ):
        raw_dir = Path(clips_dir) if clips_dir is not None else Path(getattr(settings, "CLIPS_DIR", "data/clips"))
        if not raw_dir.is_absolute():
            raw_dir = PROJECT_ROOT / raw_dir
        self.clips_dir = raw_dir
        self.pre_seconds = float(
            pre_seconds if pre_seconds is not None else getattr(settings, "CLIP_PRE_SECONDS", 10.0)
        )
        self.post_seconds = float(
            post_seconds if post_seconds is not None else getattr(settings, "CLIP_POST_SECONDS", 5.0)
        )
        self.target_fps = max(1.0, float(target_fps))
        self._buffer: deque[tuple[float, bytes]] = deque(maxlen=max_buffer_frames)
        self._pending: list[_PendingClip] = []
        self._active_futures: list[Future[None]] = []
        self._lock = threading.Lock()
        self._executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="clip-writer")
        self._frame_size: tuple[int, int] = (1280, 720)
        self._last_recorded_vt: float = -1e9

    def reset(self) -> None:
        self.flush_pending()
        with self._lock:
            self._buffer.clear()
            self._last_recorded_vt = -1e9

    def close(self) -> None:
        self.flush_pending()
        self._executor.shutdown(wait=True)

    def push_frame(self, frame: np.ndarray, video_time: float) -> None:
        """Append frame to the rolling ring buffer and finalize any elapsed post-event clips."""
        if frame is None:
            return
        h, w = frame.shape[:2]
        self._frame_size = (w, h)

        # Sample at most ~target_fps to bound memory and keep clip playback smooth.
        min_step = 1.0 / self.target_fps
        if video_time >= self._last_recorded_vt and (video_time - self._last_recorded_vt) < (min_step * 0.75):
            return
        self._last_recorded_vt = video_time

        ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 75])
        if not ok:
            return
        jpg_bytes = buf.tobytes()

        to_write: list[_PendingClip] = []
        with self._lock:
            self._buffer.append((video_time, jpg_bytes))
            cutoff = video_time - self.pre_seconds
            while len(self._buffer) > 1 and self._buffer[0][0] < cutoff:
                self._buffer.popleft()

            remaining: list[_PendingClip] = []
            for job in self._pending:
                job.frames.append(jpg_bytes)
                if video_time >= job.stop_at_video_time or len(job.frames) >= 450:
                    to_write.append(job)
                else:
                    remaining.append(job)
            self._pending = remaining

        for job in to_write:
            fut = self._executor.submit(self._write_clip_sync, job)
            with self._lock:
                self._active_futures = [f for f in self._active_futures if not f.done()]
                self._active_futures.append(fut)

    def trigger_clip(
        self,
        *,
        venue_id: str,
        camera_id: str,
        event_type: str,
        video_time: float,
    ) -> str:
        """Schedule an MP4 clip around ``video_time`` and return its public ``/api/clips/...`` URL."""
        safe_event = "".join(c for c in event_type if c.isalnum() or c in ("_", "-")) or "event"
        filename = f"clip_{venue_id}_{camera_id}_{safe_event}_{int(max(0.0, video_time) * 1000)}_{uuid.uuid4().hex[:6]}.mp4"
        out_path = self.clips_dir / filename

        with self._lock:
            pre_frames = [b for (_, b) in self._buffer]
            w, h = self._frame_size
            job = _PendingClip(
                filename=filename,
                out_path=out_path,
                frames=list(pre_frames),
                stop_at_video_time=video_time + self.post_seconds,
                fps=self.target_fps,
                frame_width=w,
                frame_height=h,
            )
            if self.post_seconds <= 0.0:
                immediate = job
                pending_added = False
            else:
                self._pending.append(job)
                immediate = None
                pending_added = True

        if immediate is not None and not pending_added:
            fut = self._executor.submit(self._write_clip_sync, immediate)
            with self._lock:
                self._active_futures = [f for f in self._active_futures if not f.done()]
                self._active_futures.append(fut)

        return f"/api/clips/{filename}"

    def flush_pending(self) -> None:
        with self._lock:
            jobs = list(self._pending)
            self._pending.clear()
            futures = list(self._active_futures)
            self._active_futures.clear()
        for fut in futures:
            try:
                fut.result(timeout=10.0)
            except Exception:
                pass
        for job in jobs:
            self._write_clip_sync(job)

    @staticmethod
    def _write_clip_sync(job: _PendingClip) -> None:
        if not job.frames:
            return
        try:
            job.out_path.parent.mkdir(parents=True, exist_ok=True)
            w = max(2, job.frame_width // 2 * 2)
            h = max(2, job.frame_height // 2 * 2)

            tmp_path = job.out_path.with_suffix(".tmp.mp4")
            writer = None
            for codec in ("avc1", "mp4v"):
                fourcc = cv2.VideoWriter_fourcc(*codec)  # type: ignore[attr-defined]
                candidate = cv2.VideoWriter(str(tmp_path), fourcc, job.fps, (w, h))
                if candidate.isOpened():
                    writer = candidate
                    break
                candidate.release()

            if writer is None:
                logger.warning("Could not open VideoWriter for clip %s", job.out_path)
                return

            try:
                for jpg in job.frames:
                    arr = np.frombuffer(jpg, dtype=np.uint8)
                    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
                    if img is None:
                        continue
                    if img.shape[1] != w or img.shape[0] != h:
                        img = cv2.resize(img, (w, h))
                    writer.write(img)
            finally:
                writer.release()

            if tmp_path.exists():
                tmp_path.replace(job.out_path)
        except Exception as exc:
            logger.warning("Failed to write clip %s: %s", job.out_path, exc)
