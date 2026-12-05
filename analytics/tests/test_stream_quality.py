"""Unit tests for StreamQualityMonitor (darkness, glare, occlusion, FPS lag, hysteresis)."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from services.stream_quality import StreamQualityMonitor


def _textured_frame(brightness: int = 120) -> np.ndarray:
    rng = np.random.default_rng(42)
    base = rng.integers(
        max(0, brightness - 45),
        min(255, brightness + 45),
        size=(180, 320, 3),
        dtype=np.uint8,
    )
    return base


class StreamQualityMonitorTests(unittest.TestCase):
    def test_detects_darkness_and_recovers_with_hysteresis(self):
        mon = StreamQualityMonitor(
            min_brightness=20.0,
            confirm_bad_frames=3,
            confirm_good_frames=2,
            min_fps=2.0,
        )
        dark = np.zeros((180, 320, 3), dtype=np.uint8)

        # 2 bad frames not stale yet (hysteresis=3)
        r1 = mon.evaluate(dark, wall_time=0.0)
        r2 = mon.evaluate(dark, wall_time=0.1)
        self.assertEqual(r1.data_freshness, "Fresh")
        self.assertEqual(r2.data_freshness, "Fresh")

        # 3rd bad frame flips to Stale and emits alert_description once
        r3 = mon.evaluate(dark, wall_time=0.2)
        self.assertEqual(r3.data_freshness, "Stale")
        self.assertEqual(r3.quality_status, "critical")
        self.assertIsNotNone(r3.alert_description)

        # 4th bad frame keeps Stale without re-emitting alert
        r4 = mon.evaluate(dark, wall_time=0.3)
        self.assertEqual(r4.data_freshness, "Stale")
        self.assertIsNone(r4.alert_description)

        # Good frames recover after confirm_good_frames=2
        good = _textured_frame(120)
        g1 = mon.evaluate(good, wall_time=0.4)
        self.assertEqual(g1.data_freshness, "Stale")
        g2 = mon.evaluate(good, wall_time=0.5)
        self.assertEqual(g2.data_freshness, "Fresh")
        self.assertEqual(g2.quality_status, "ok")

    def test_detects_occlusion_and_overexposure(self):
        mon = StreamQualityMonitor(confirm_bad_frames=2, min_fps=1.0)
        # Uniform gray frame (occluded lens, normal brightness ~128, zero contrast/edges)
        occluded = np.full((180, 320, 3), 128, dtype=np.uint8)
        mon.evaluate(occluded, wall_time=0.0)
        r = mon.evaluate(occluded, wall_time=0.1)
        self.assertEqual(r.data_freshness, "Stale")
        self.assertTrue(any("перекрыта" in issue for issue in r.issues))

        mon.reset()
        whiteout = np.full((180, 320, 3), 250, dtype=np.uint8)
        mon.evaluate(whiteout, wall_time=0.0)
        r2 = mon.evaluate(whiteout, wall_time=0.1)
        self.assertEqual(r2.data_freshness, "Stale")
        self.assertTrue(any("засвет" in issue for issue in r2.issues))

    def test_detects_fps_drop(self):
        mon = StreamQualityMonitor(min_fps=5.0, confirm_bad_frames=2)
        good = _textured_frame(120)
        report = None
        for i in range(8):
            report = mon.evaluate(good, wall_time=float(i) * 0.5)  # 2 FPS < 5 FPS
        assert report is not None
        self.assertEqual(report.data_freshness, "Stale")
        self.assertEqual(report.quality_status, "degraded")


if __name__ == "__main__":
    unittest.main(verbosity=2)
