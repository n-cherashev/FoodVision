"""Unit tests for WaiterApproachFilter (ByteTrack disambiguation) and ClipRecorder."""

import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import supervision as sv

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from services.clip_recorder import ClipRecorder
from services.waiter_tracker import PersonByteTracker, WaiterApproachFilter


def _make_zones():
    return [
        {
            "name": "T-01",
            "zone_type": "table",
            "counting_polygon": [[100, 100], [200, 100], [200, 200], [100, 200]],
            "counting_zone": sv.PolygonZone(
                polygon=np.array([[100, 100], [200, 100], [200, 200], [100, 200]], dtype=np.int32),
                triggering_anchors=(sv.Position.CENTER,),
            ),
            "service_polygon": np.array([[50, 50], [250, 50], [250, 250], [50, 250]], dtype=np.int32),
            "centroid": (150.0, 150.0),
        }
    ]


class WaiterApproachFilterTests(unittest.TestCase):
    def test_recently_stood_guest_is_excluded_from_staff_counts(self):
        filt = WaiterApproachFilter(guest_stand_cooldown_seconds=25.0)
        zones = _make_zones()

        # Track 7 is seated at T-01 at t=10.0
        seated = sv.Detections(
            xyxy=np.array([[120.0, 110.0, 180.0, 190.0]], dtype=np.float32),
            tracker_id=np.array([7], dtype=np.int32),
        )
        filt.record_seated(seated, zones, video_time=10.0)

        # At t=14.0, Track 7 stands up inside T-01's service zone -> must NOT count as staff!
        standing_guest = sv.Detections(
            xyxy=np.array([[120.0, 100.0, 180.0, 220.0]], dtype=np.float32),
            tracker_id=np.array([7], dtype=np.int32),
        )
        staff_counts, assigned, filtered_guests = filt.filter_standing_approaches(
            standing_guest, zones, video_time=14.0
        )
        self.assertEqual(staff_counts["T-01"], 0)
        self.assertEqual(assigned, {})
        self.assertEqual(filtered_guests, {0})

    def test_waiter_walking_from_hall_counts_as_staff(self):
        filt = WaiterApproachFilter(guest_stand_cooldown_seconds=25.0)
        zones = _make_zones()

        # Track 99 starts outside the table at (300, 300) and walks into T-01's service zone
        outside = sv.Detections(
            xyxy=np.array([[280.0, 220.0, 330.0, 320.0]], dtype=np.float32),
            tracker_id=np.array([99], dtype=np.int32),
        )
        filt.filter_standing_approaches(outside, zones, video_time=5.0)

        at_table = sv.Detections(
            xyxy=np.array([[205.0, 100.0, 245.0, 210.0]], dtype=np.float32),
            tracker_id=np.array([99], dtype=np.int32),
        )
        staff_counts, assigned, filtered_guests = filt.filter_standing_approaches(
            at_table, zones, video_time=8.0
        )
        self.assertEqual(staff_counts["T-01"], 1)
        self.assertEqual(assigned, {0: "T-01"})
        self.assertEqual(filtered_guests, set())


class PersonByteTrackerTests(unittest.TestCase):
    def test_preserves_track_id_across_movement_and_low_conf_dip(self):
        tracker = PersonByteTracker(track_activation_threshold=0.30)
        d1 = sv.Detections(
            xyxy=np.array([[100.0, 100.0, 150.0, 220.0]], dtype=np.float32),
            confidence=np.array([0.80], dtype=np.float32),
        )
        ids1 = tracker.update(d1)
        self.assertEqual(ids1.tolist(), [1])

        # Moves slightly and confidence temporarily dips below threshold
        d2 = sv.Detections(
            xyxy=np.array([[110.0, 102.0, 160.0, 222.0]], dtype=np.float32),
            confidence=np.array([0.20], dtype=np.float32),
        )
        ids2 = tracker.update(d2)
        self.assertEqual(ids2.tolist(), [1])


class ClipRecorderTests(unittest.TestCase):
    def test_ring_buffer_writes_mp4_clip(self):
        with tempfile.TemporaryDirectory() as tmp:
            rec = ClipRecorder(clips_dir=tmp, pre_seconds=2.0, post_seconds=0.5, target_fps=10.0)
            try:
                frame = np.zeros((120, 160, 3), dtype=np.uint8)
                for i in range(10):
                    rec.push_frame(frame, i * 0.1)
                clip_url = rec.trigger_clip(
                    venue_id="pat", camera_id="hall-01", event_type="SlaOverdue", video_time=1.0
                )
                self.assertTrue(clip_url.startswith("/api/clips/clip_pat_hall-01_SlaOverdue_"))
                for i in range(10, 20):
                    rec.push_frame(frame, i * 0.1)
                rec.flush_pending()
                filename = Path(clip_url).name
                out_file = Path(tmp) / filename
                self.assertTrue(out_file.exists())
                self.assertGreater(out_file.stat().st_size, 0)
            finally:
                rec.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
