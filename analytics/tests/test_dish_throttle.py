"""Tests for DishDetector throttling and async generation guard in VideoProcessor."""

import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from services.video_processor import VideoProcessor


def _dummy_yolo_result():
    result = MagicMock()
    result.obb = None
    result.masks = None
    result.boxes = MagicMock()
    result.boxes.xyxy = np.empty((0, 4), dtype=np.float32)
    result.boxes.conf = np.empty((0,), dtype=np.float32)
    result.boxes.cls = np.empty((0,), dtype=np.float32)
    result.boxes.id = None
    result.keypoints = None
    result.names = {0: "person"}
    return result


class DishThrottleTests(unittest.TestCase):
    def _make_processor(self, *, async_inference: bool = False):
        pose_model = MagicMock()
        pose_model.predict.side_effect = lambda *a, **k: [_dummy_yolo_result()]

        dish_detector = MagicMock()
        dish_detector.detect_dishes_by_table.return_value = {"T-01": False}

        zones = [
            {
                "name": "T-01",
                "max": 4,
                "counting_polygon": [[10, 10], [100, 10], [100, 100], [10, 100]],
            }
        ]
        with patch("services.video_processor.sync_table_state"), patch(
            "services.video_processor.sync_session_service_metrics"
        ), patch("services.video_processor.insert_occupancy_snapshot"):
            proc = VideoProcessor(
                dish_detector=dish_detector,
                zones_config=zones,
                pose_model=pose_model,
                async_inference=async_inference,
                inference_stride=1,
            )
        return proc, dish_detector

    def test_large_video_time_jumps_do_not_trigger_dish_every_step(self):
        proc, dish_detector = self._make_processor()
        frame = np.zeros((120, 160, 3), dtype=np.uint8)

        with patch("services.video_processor.sync_table_state"), patch(
            "services.video_processor.sync_session_service_metrics"
        ), patch("services.video_processor.insert_occupancy_snapshot"), patch(
            "services.occupancy_service.close_leftover_sessions"
        ):
            proc.begin_run()
            # Simulate severe frame skipping (+3.0s per inference step past bootstrap).
            for step, vt in enumerate((0.0, 3.0, 6.0, 9.0, 12.0, 15.0)):
                proc._run_pose_and_dishes(frame, vt)

        # Frame 0 runs dish check; then steps at 3.0, 6.0, 9.0 must be pose-only (gap=3),
        # and step at 12.0 runs dish check, followed by pose-only at 15.0.
        self.assertEqual(dish_detector.detect_dishes_by_table.call_count, 2)

    def test_begin_run_invalidates_pending_async_generation(self):
        proc, _ = self._make_processor(async_inference=True)
        try:
            with patch("services.occupancy_service.close_leftover_sessions"):
                proc.begin_run()
                gen_before = proc._inference_generation
                proc._pending_generation = gen_before
                fake_future = MagicMock()
                fake_future.done.return_value = True
                fake_future.result.return_value = ("stale",)
                proc._pending_inference = fake_future

                proc.begin_run()
                self.assertEqual(proc._inference_generation, gen_before + 1)
                self.assertIsNone(proc._cached_inference)
        finally:
            proc.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
