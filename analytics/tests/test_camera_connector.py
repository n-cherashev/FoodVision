"""Tests for CPU/GPU device helpers and async mock camera connector."""

import asyncio
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from services.camera_connector import AsyncMockCameraConnectorManager
from utils.device import resolve_device, resolve_half, select_predict_device


class DeviceHelpersTests(unittest.TestCase):
    def test_explicit_cpu_and_half_disabled(self):
        self.assertEqual(resolve_device("cpu"), "cpu")
        self.assertFalse(resolve_half("cpu", None))
        self.assertFalse(resolve_half("cpu", True))

    def test_cuda_enables_half_by_default(self):
        self.assertEqual(resolve_device("cuda:0"), "cuda:0")
        self.assertTrue(resolve_half("cuda:0", None))
        self.assertFalse(resolve_half("cuda:0", False))

    def test_onnx_falls_back_to_cpu_without_cuda_provider(self):
        with patch("onnxruntime.get_available_providers", return_value=["CPUExecutionProvider"]):
            self.assertEqual(select_predict_device("models/yolo11x.onnx", "cuda:0"), "cpu")
        self.assertEqual(select_predict_device("models/yolo11x-pose.pt", "cuda:0"), "cuda:0")


class AsyncMockCameraConnectorTests(unittest.IsolatedAsyncioTestCase):
    def test_lists_both_default_demo_cameras(self):
        mgr = AsyncMockCameraConnectorManager()
        with patch("services.camera_connector.load_active_zones", return_value=[]):
            cameras = mgr.list_cameras()

        self.assertEqual(len(cameras), 2)
        by_venue = {c["venueId"]: c for c in cameras}
        self.assertEqual(by_venue["pat"]["videoFilename"], "waiter_table_lifecycle_1080p.mp4")
        self.assertEqual(by_venue["pok"]["videoFilename"], "cctv_restaurant_demo.mp4")
        self.assertTrue(by_venue["pat"]["videoAvailable"])
        self.assertTrue(by_venue["pok"]["videoAvailable"])
        self.assertEqual(by_venue["pat"]["status"], "idle")

    async def test_extracts_frame_from_each_mock_camera(self):
        mgr = AsyncMockCameraConnectorManager()
        frame_pat, ts_pat = await mgr.get_frame_at("pat", "hall-01", 1.0)
        frame_pok, ts_pok = await mgr.get_frame_at("pok", "hall-01", 1.0)
        self.assertIsNotNone(frame_pat)
        self.assertIsNotNone(frame_pok)
        self.assertAlmostEqual(ts_pat, 1.0, places=2)
        self.assertAlmostEqual(ts_pok, 1.0, places=2)

    async def test_start_requires_zones_in_db(self):
        mgr = AsyncMockCameraConnectorManager()
        with patch("services.camera_connector.load_active_zones", return_value=[]):
            with self.assertRaises(ValueError):
                await mgr.start_camera("pok", "hall-01")


if __name__ == "__main__":
    unittest.main(verbosity=2)
