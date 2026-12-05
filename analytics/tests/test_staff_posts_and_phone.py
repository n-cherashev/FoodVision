"""Unit tests for PostPresenceMonitor and PostPhoneDetector."""

import sys
import unittest
from pathlib import Path

import numpy as np
import supervision as sv

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from services.phone_detector import PostPhoneDetector
from services.post_monitor import PostPresenceMonitor


def _staff_zones():
    return [
        {
            "name": "POST-BAR",
            "zone_type": "staff_post",
            "role": "Бармен",
            "counting_zone": sv.PolygonZone(
                polygon=np.array([[100, 100], [300, 100], [300, 300], [100, 300]], dtype=np.int32),
                triggering_anchors=(sv.Position.CENTER,),
            ),
        },
        {
            "name": "REST-01",
            "zone_type": "rest_zone",
            "role": "Персонал",
            "counting_zone": sv.PolygonZone(
                polygon=np.array([[400, 100], [600, 100], [600, 300], [400, 300]], dtype=np.int32),
                triggering_anchors=(sv.Position.CENTER,),
            ),
        },
    ]


class PostPresenceMonitorTests(unittest.TestCase):
    def test_post_unattended_and_break_exceeded_fire_once_per_episode(self):
        mon = PostPresenceMonitor(off_limit_seconds=5.0, break_limit_seconds=6.0)
        zones = _staff_zones()
        mon.configure_zones(zones)

        bar_person = sv.Detections(xyxy=np.array([[150.0, 120.0, 220.0, 260.0]], dtype=np.float32))
        rest_person = sv.Detections(xyxy=np.array([[450.0, 120.0, 520.0, 260.0]], dtype=np.float32))
        empty = sv.Detections.empty()

        # Staff present at bar at t=0..2
        summaries, evts = mon.update(zones, bar_person, video_time=0.0)
        self.assertEqual(evts, [])
        summaries, evts = mon.update(zones, bar_person, video_time=2.0)
        self.assertEqual(evts, [])
        bar_summary = [s for s in summaries if s["zoneName"] == "POST-BAR"][0]
        self.assertTrue(bar_summary["presentNow"])
        self.assertAlmostEqual(bar_summary["presentSeconds"], 2.0)

        # Staff leaves bar at t=3.0 -> unattended alert at t=8.0 (>=5s)
        _, evts = mon.update(zones, empty, video_time=3.0)
        self.assertEqual(evts, [])
        _, evts = mon.update(zones, empty, video_time=7.5)
        self.assertEqual(evts, [])
        summaries, evts = mon.update(zones, empty, video_time=8.0)
        self.assertEqual([e.event_type for e in evts], ["PostUnattended"])

        # Does not re-fire continuously while still absent
        _, evts = mon.update(zones, empty, video_time=10.0)
        self.assertEqual(evts, [])

        # Rest zone occupied from t=12.0 .. t=18.5 (>=6s) -> BreakExceeded
        _, evts = mon.update(zones, rest_person, video_time=12.0)
        self.assertEqual(evts, [])
        _, evts = mon.update(zones, rest_person, video_time=18.5)
        self.assertEqual([e.event_type for e in evts], ["BreakExceeded"])


class PostPhoneDetectorTests(unittest.TestCase):
    def test_phone_detected_only_on_staff_post_not_dining_tables(self):
        det = PostPhoneDetector(phone_hold_seconds=4.0, phone_conf=0.30)
        table_only = [
            {
                "name": "T-01",
                "zone_type": "table",
                "role": None,
                "counting_zone": sv.PolygonZone(
                    polygon=np.array([[100, 100], [300, 100], [300, 300], [100, 300]], dtype=np.int32),
                    triggering_anchors=(sv.Position.CENTER,),
                ),
            }
        ]
        person = sv.Detections(xyxy=np.array([[150.0, 120.0, 230.0, 260.0]], dtype=np.float32))
        kp_xy = np.zeros((1, 17, 2), dtype=np.float32)
        kp_xy[0, 9] = [190.0, 160.0]  # raised wrist
        kp_conf = np.ones((1, 17), dtype=np.float32)
        phone_box = np.array([[180.0, 150.0, 200.0, 175.0]], dtype=np.float32)

        # Must NEVER fire on dining table zones
        _, evts = det.evaluate(
            None, table_only, person, kp_xy, kp_conf, video_time=10.0, precomputed_phone_boxes=phone_box
        )
        self.assertEqual(evts, [])

        # On staff_post zone, sustained phone usage >= 4.0s fires PhoneUsageDetected
        staff_post = [
            {
                "name": "POST-BAR",
                "zone_type": "staff_post",
                "role": "Бармен",
                "counting_zone": sv.PolygonZone(
                    polygon=np.array([[100, 100], [300, 100], [300, 300], [100, 300]], dtype=np.int32),
                    triggering_anchors=(sv.Position.CENTER,),
                ),
            }
        ]
        res, evts = det.evaluate(
            None, staff_post, person, kp_xy, kp_conf, video_time=1.0, precomputed_phone_boxes=phone_box
        )
        self.assertEqual(evts, [])
        res, evts = det.evaluate(
            None, staff_post, person, kp_xy, kp_conf, video_time=3.0, precomputed_phone_boxes=phone_box
        )
        self.assertEqual(evts, [])
        res, evts = det.evaluate(
            None, staff_post, person, kp_xy, kp_conf, video_time=5.0, precomputed_phone_boxes=phone_box
        )
        self.assertEqual([e.event_type for e in evts], ["PhoneUsageDetected"])
        self.assertTrue(res["POST-BAR"][1])


if __name__ == "__main__":
    unittest.main(verbosity=2)
