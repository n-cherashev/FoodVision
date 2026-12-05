"""Unit tests for DishDetector (smoothing, baseline, fallback) and BelongingsDetector."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from services.belongings_detector import BelongingsDetector
from services.dish_detector import DishDetector


def _zones():
    return [
        {
            "name": "T-05",
            "max": 4,
            "display_polygon": [[440, 450], [690, 450], [690, 610], [440, 610]],
            "counting_polygon": [[400, 410], [740, 410], [740, 690], [400, 690]],
        }
    ]


class DishDetectorTests(unittest.TestCase):
    def test_missing_custom_model_falls_back_safely(self):
        det = DishDetector(
            model_path="nonexistent_base.onnx",
            custom_model_path="nonexistent_plate.onnx",
        )
        self.assertIsNone(det.model)
        self.assertIsNone(det.custom_model)
        res = det.detect_dishes_by_table(np.zeros((720, 1280, 3), dtype=np.uint8), _zones())
        self.assertEqual(res, {"T-05": False})

    def test_temporal_smoothing_ignores_single_frame_noise(self):
        det = DishDetector(
            model_path="nonexistent.onnx",
            conf=0.36,
            smoothing_window=5,
            smoothing_min_hits=3,
        )
        zones = _zones()
        boxes = np.array([[550.0, 500.0, 580.0, 540.0]], dtype=np.float32)
        cls_ids = np.array([45], dtype=np.int32)  # bowl
        confs = np.array([0.80], dtype=np.float32)

        # Single spike should not trigger True
        res1 = det.evaluate_detections(boxes, cls_ids, confs, zones)
        self.assertFalse(res1["T-05"])

        # Empty frames clear
        empty = (np.empty((0, 4), dtype=np.float32), np.empty((0,), dtype=np.int32), np.empty((0,), dtype=np.float32))
        det.evaluate_detections(*empty, zones)
        det.evaluate_detections(*empty, zones)
        self.assertFalse(det.evaluate_detections(*empty, zones)["T-05"])

        # 3 sustained hits trigger True
        det.evaluate_detections(boxes, cls_ids, confs, zones)
        det.evaluate_detections(boxes, cls_ids, confs, zones)
        res_sustained = det.evaluate_detections(boxes, cls_ids, confs, zones)
        self.assertTrue(res_sustained["T-05"])

    def test_empty_table_static_decor_baseline_is_suppressed(self):
        det = DishDetector(
            model_path="nonexistent.onnx",
            conf=0.30,
            smoothing_window=5,
            smoothing_min_hits=3,
            baseline_min_samples=2,
            static_baseline_max_conf=0.50,
        )
        zones = _zones()
        # Simulate T-05 static salt/pepper shaker (cup=41, conf=0.35, stationary)
        shaker_box = np.array([[556.0, 503.0, 573.0, 530.0]], dtype=np.float32)
        cls_ids = np.array([41], dtype=np.int32)
        confs = np.array([0.38], dtype=np.float32)

        for _ in range(6):
            res = det.evaluate_detections(
                shaker_box,
                cls_ids,
                confs,
                zones,
                empty_tables={"T-05"},
            )
            self.assertFalse(res["T-05"])

        # Now place a real high-conf plate/bowl elsewhere on the table -> detected!
        real_dish = np.array([[480.0, 480.0, 540.0, 540.0]], dtype=np.float32)
        dish_cls = np.array([45], dtype=np.int32)
        dish_conf = np.array([0.75], dtype=np.float32)
        for _ in range(3):
            res = det.evaluate_detections(
                real_dish,
                dish_cls,
                dish_conf,
                zones,
                empty_tables=set(),
            )
        self.assertTrue(res["T-05"])


class BelongingsDetectorTests(unittest.TestCase):
    def test_leftover_bag_after_people_leave_confirms_belongings(self):
        det = BelongingsDetector(
            after_leave_seconds=2.0,
            confirm_seconds=3.0,
            removal_grace_seconds=2.0,
            smoothing_window=3,
            smoothing_min_hits=2,
        )
        zones = _zones()
        bag_box = np.array([[500.0, 490.0, 560.0, 550.0]], dtype=np.float32)
        bag_cls = np.array([24], dtype=np.int32)  # backpack
        bag_conf = np.array([0.68], dtype=np.float32)

        # People seated with bag
        for t in (1.0, 2.0, 3.0):
            res = det.evaluate_detections(
                bag_box, bag_cls, bag_conf, zones, people_present_by_table={"T-05": True}, video_time=t
            )
            self.assertFalse(res["T-05"])

        # People leave; after 1.5s not confirmed yet
        res = det.evaluate_detections(
            bag_box, bag_cls, bag_conf, zones, people_present_by_table={"T-05": False}, video_time=4.0
        )
        self.assertFalse(res["T-05"])
        # At t=6.0 (>= 2.0s after leave) -> confirmed!
        res = det.evaluate_detections(
            bag_box, bag_cls, bag_conf, zones, people_present_by_table={"T-05": False}, video_time=6.0
        )
        self.assertTrue(res["T-05"])

        # Bag removed -> clears after removal_grace_seconds=2.0
        empty = (np.empty((0, 4), dtype=np.float32), np.empty((0,), dtype=np.int32), np.empty((0,), dtype=np.float32))
        det.evaluate_detections(*empty, zones, people_present_by_table={"T-05": False}, video_time=7.0)
        res = det.evaluate_detections(*empty, zones, people_present_by_table={"T-05": False}, video_time=7.5)
        self.assertTrue(res["T-05"])
        res = det.evaluate_detections(*empty, zones, people_present_by_table={"T-05": False}, video_time=9.5)
        self.assertFalse(res["T-05"])

    def test_brief_passerby_handbag_is_filtered_out(self):
        det = BelongingsDetector(confirm_seconds=3.0, smoothing_window=3, smoothing_min_hits=2)
        zones = _zones()
        bag_box = np.array([[500.0, 490.0, 540.0, 530.0]], dtype=np.float32)
        bag_cls = np.array([26], dtype=np.int32)
        bag_conf = np.array([0.55], dtype=np.float32)

        res1 = det.evaluate_detections(
            bag_box, bag_cls, bag_conf, zones, people_present_by_table={"T-05": False}, video_time=10.0
        )
        res2 = det.evaluate_detections(
            bag_box, bag_cls, bag_conf, zones, people_present_by_table={"T-05": False}, video_time=11.0
        )
        self.assertFalse(res1["T-05"])
        self.assertFalse(res2["T-05"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
