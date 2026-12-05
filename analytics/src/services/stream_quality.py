"""Fast video-stream visibility, occlusion, brightness, and FPS freshness monitor."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
import time

import cv2
import numpy as np

from config import settings


@dataclass(frozen=True)
class StreamQualityReport:
    data_freshness: str  # Fresh | Stale | NoData
    quality_status: str  # ok | degraded | critical | unknown
    issues: list[str] = field(default_factory=list)
    brightness: float = 0.0
    contrast_std: float = 0.0
    laplacian_var: float = 0.0
    processing_fps: float = 0.0
    alert_description: str | None = None


class StreamQualityMonitor:
    """Monitors camera frame quality (occlusion, darkness, glare, FPS lag) in <0.5ms/frame."""

    def __init__(
        self,
        *,
        min_brightness: float | None = None,
        max_brightness: float | None = None,
        min_contrast_std: float | None = None,
        min_laplacian_var: float | None = None,
        min_fps: float | None = None,
        stale_seconds: float | None = None,
        confirm_bad_frames: int = 5,
        confirm_good_frames: int = 3,
    ):
        self.min_brightness = float(
            min_brightness
            if min_brightness is not None
            else getattr(settings, "QUALITY_MIN_BRIGHTNESS", 18.0)
        )
        self.max_brightness = float(
            max_brightness
            if max_brightness is not None
            else getattr(settings, "QUALITY_MAX_BRIGHTNESS", 242.0)
        )
        self.min_contrast_std = float(
            min_contrast_std
            if min_contrast_std is not None
            else getattr(settings, "QUALITY_MIN_CONTRAST_STD", 8.0)
        )
        self.min_laplacian_var = float(
            min_laplacian_var
            if min_laplacian_var is not None
            else getattr(settings, "QUALITY_MIN_LAPLACIAN_VAR", 12.0)
        )
        self.min_fps = float(
            min_fps if min_fps is not None else getattr(settings, "QUALITY_MIN_FPS", 4.0)
        )
        self.stale_seconds = float(
            stale_seconds
            if stale_seconds is not None
            else getattr(settings, "QUALITY_STALE_SECONDS", 5.0)
        )
        self.confirm_bad_frames = max(1, confirm_bad_frames)
        self.confirm_good_frames = max(1, confirm_good_frames)
        self.reset()

    def reset(self) -> None:
        self._wall_times: deque[float] = deque(maxlen=20)
        self._bad_streak = 0
        self._good_streak = 0
        self._is_stale = False
        self._alert_sent = False
        self._last_report = StreamQualityReport(
            data_freshness="NoData",
            quality_status="unknown",
        )

    def evaluate(
        self,
        frame: np.ndarray | None,
        *,
        wall_time: float | None = None,
        check_fps: bool = True,
    ) -> StreamQualityReport:
        now = wall_time if wall_time is not None else time.monotonic()
        if frame is None or frame.size == 0:
            self._is_stale = True
            self._last_report = StreamQualityReport(
                data_freshness="NoData",
                quality_status="critical",
                issues=["Кадр видеопотока недоступен"],
            )
            return self._last_report

        self._wall_times.append(now)
        fps = 0.0
        if len(self._wall_times) >= 4:
            span = self._wall_times[-1] - self._wall_times[0]
            if span > 1e-3:
                fps = (len(self._wall_times) - 1) / span

        small = cv2.resize(frame, (160, 90), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY) if small.ndim == 3 else small

        brightness = float(gray.mean())
        contrast_std = float(gray.std())
        lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())

        issues: list[str] = []
        severity = "ok"

        if brightness < self.min_brightness:
            issues.append(f"Слишком тёмный кадр (яркость {brightness:.0f}/255)")
            severity = "critical"
        elif brightness > self.max_brightness:
            issues.append(f"Сильный засвет кадра (яркость {brightness:.0f}/255)")
            severity = "critical"
        elif contrast_std < self.min_contrast_std or lap_var < self.min_laplacian_var:
            issues.append(
                f"Камера перекрыта или расфокусирована (контраст {contrast_std:.1f}, резкость {lap_var:.1f})"
            )
            severity = "critical"

        if check_fps and len(self._wall_times) >= 6 and fps < self.min_fps:
            issues.append(f"Низкая частота обработки потока ({fps:.1f} FPS)")
            if severity == "ok":
                severity = "degraded"

        if issues:
            self._bad_streak += 1
            self._good_streak = 0
            if self._bad_streak >= self.confirm_bad_frames:
                self._is_stale = True
        else:
            self._good_streak += 1
            self._bad_streak = 0
            if self._good_streak >= self.confirm_good_frames:
                self._is_stale = False
                self._alert_sent = False

        freshness = "Stale" if self._is_stale else "Fresh"
        alert_desc: str | None = None
        if self._is_stale and not self._alert_sent and issues:
            self._alert_sent = True
            alert_desc = "; ".join(issues)

        self._last_report = StreamQualityReport(
            data_freshness=freshness,
            quality_status=severity if issues else "ok",
            issues=issues,
            brightness=round(brightness, 1),
            contrast_std=round(contrast_std, 1),
            laplacian_var=round(lap_var, 1),
            processing_fps=round(fps, 1),
            alert_description=alert_desc,
        )
        return self._last_report
