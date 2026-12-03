"""Unit tests for TableServiceStateMachine and bootstrap / service-zone logic."""

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from services.table_state_machine import ServiceState, TableServiceStateMachine
from services.video_processor import expand_polygon


class BootstrapStateTests(unittest.TestCase):
    def _make_sm(self, **kwargs):
        defaults = dict(
            bootstrap_window_seconds=2.0,
            seat_confirm_seconds=2.0,
            approach_min_seconds=4.0,
            approach_leave_grace_seconds=2.0,
            sla_wait_seconds=10.0,
            departure_confirm_seconds=3.0,
            cleaning_min_seconds=6.0,
        )
        defaults.update(kwargs)
        return TableServiceStateMachine("T-01", **defaults)

    def test_bootstrap_guests_with_dishes_starts_in_dining_without_sla(self):
        sm = self._make_sm()
        # Sample_Video_1 scenario: guests + dishes present from t=0
        for t in (0.0, 0.5, 1.0, 1.5):
            snap = sm.update(seated_count=2, staff_count=0, dishes_detected=True, video_time=t)
            self.assertEqual(snap.service_state, ServiceState.AVAILABLE.value)

        snap = sm.update(seated_count=2, staff_count=0, dishes_detected=True, video_time=2.0)
        self.assertEqual(snap.service_state, ServiceState.DINING.value)
        self.assertTrue(snap.pre_existing_service)
        self.assertFalse(snap.sla_violated)
        self.assertIsNone(snap.first_contact_seconds)
        self.assertEqual(snap.waiting_seconds, 0.0)

        # Even long after SLA threshold, pre-existing DINING must never fire SLA overdue
        snap_later = sm.update(seated_count=2, staff_count=0, dishes_detected=True, video_time=25.0)
        self.assertEqual(snap_later.service_state, ServiceState.DINING.value)
        self.assertFalse(snap_later.sla_violated)

    def test_bootstrap_guests_without_dishes_starts_in_waiting_service(self):
        sm = self._make_sm()
        for t in (0.0, 1.0):
            sm.update(seated_count=1, staff_count=0, dishes_detected=False, video_time=t)
        snap = sm.update(seated_count=1, staff_count=0, dishes_detected=False, video_time=2.0)
        self.assertEqual(snap.service_state, ServiceState.WAITING_SERVICE.value)
        self.assertFalse(snap.pre_existing_service)
        self.assertAlmostEqual(snap.waiting_seconds, 2.0)

    def test_bootstrap_empty_with_dishes_starts_in_needs_cleaning(self):
        sm = self._make_sm()
        for t in (0.0, 1.0):
            sm.update(seated_count=0, staff_count=0, dishes_detected=True, video_time=t)
        snap = sm.update(seated_count=0, staff_count=0, dishes_detected=True, video_time=2.0)
        self.assertEqual(snap.service_state, ServiceState.NEEDS_CLEANING.value)
        self.assertEqual([e.event_type for e in snap.events], ["CleaningRequired"])

    def test_bootstrap_empty_without_dishes_starts_available(self):
        sm = self._make_sm()
        for t in (0.0, 1.0, 2.0):
            snap = sm.update(seated_count=0, staff_count=0, dishes_detected=False, video_time=t)
        self.assertEqual(snap.service_state, ServiceState.AVAILABLE.value)


class LifecycleTransitionsTests(unittest.TestCase):
    def _make_bootstrapped_sm(self, **kwargs):
        defaults = dict(
            bootstrap_window_seconds=2.0,
            seat_confirm_seconds=2.0,
            approach_min_seconds=4.0,
            approach_leave_grace_seconds=2.0,
            sla_wait_seconds=10.0,
            departure_confirm_seconds=3.0,
            cleaning_min_seconds=6.0,
        )
        defaults.update(kwargs)
        sm = TableServiceStateMachine("T-01", **defaults)
        sm.update(0, 0, False, 0.0)
        sm.update(0, 0, False, 2.0)
        return sm

    def test_full_waiter_lifecycle_with_multiple_visits_and_cleaning(self):
        sm = self._make_bootstrapped_sm()

        # Guest sits at t=5.0 -> confirmed at t=7.0
        sm.update(1, 0, False, 5.0)
        snap = sm.update(1, 0, False, 6.5)
        self.assertEqual(snap.service_state, ServiceState.AVAILABLE.value)
        snap = sm.update(1, 0, False, 7.0)
        self.assertEqual(snap.service_state, ServiceState.WAITING_SERVICE.value)
        self.assertEqual([e.event_type for e in snap.events], ["ServiceStarted"])

        # Waiter approach #1: t=10.0 .. t=14.0 -> SERVICED (first contact 5.0s from seat t=5.0)
        sm.update(1, 1, False, 10.0)
        snap = sm.update(1, 1, False, 13.0)
        self.assertEqual(snap.service_state, ServiceState.WAITING_SERVICE.value)
        snap = sm.update(1, 1, False, 14.0)
        self.assertEqual(snap.service_state, ServiceState.SERVICED.value)
        self.assertEqual(snap.staff_visits_count, 1)
        self.assertAlmostEqual(snap.first_contact_seconds, 5.0)
        self.assertFalse(snap.sla_violated)
        self.assertEqual([e.event_type for e in snap.events], ["StaffApproached"])

        # Waiter leaves at t=15.0 -> grace 2.0s -> DINING at t=17.0
        snap = sm.update(1, 0, False, 15.0)
        self.assertEqual(snap.service_state, ServiceState.SERVICED.value)
        snap = sm.update(1, 0, False, 17.0)
        self.assertEqual(snap.service_state, ServiceState.DINING.value)

        # Waiter approach #2: t=25.0 .. t=29.0 -> visits = 2
        sm.update(1, 1, False, 25.0)
        snap = sm.update(1, 1, False, 29.0)
        self.assertEqual(snap.service_state, ServiceState.DINING.value)
        self.assertEqual(snap.staff_visits_count, 2)
        self.assertEqual([e.event_type for e in snap.events], ["StaffApproached"])

        # Waiter leaves t=30..32
        sm.update(1, 0, False, 30.0)
        sm.update(1, 0, False, 32.0)

        # Guest leaves at t=50.0 -> NEEDS_CLEANING at t=53.0
        sm.update(0, 0, True, 50.0)
        snap = sm.update(0, 0, True, 52.0)
        self.assertEqual(snap.service_state, ServiceState.DINING.value)
        snap = sm.update(0, 0, True, 53.0)
        self.assertEqual(snap.service_state, ServiceState.NEEDS_CLEANING.value)
        self.assertEqual([e.event_type for e in snap.events], ["CleaningRequired"])

        # Cleaner approaches empty table at t=60.0 .. t=66.0 -> CLEANING
        sm.update(0, 1, True, 60.0)
        snap = sm.update(0, 1, True, 65.0)
        self.assertEqual(snap.service_state, ServiceState.NEEDS_CLEANING.value)
        snap = sm.update(0, 1, True, 66.0)
        self.assertEqual(snap.service_state, ServiceState.CLEANING.value)
        self.assertEqual([e.event_type for e in snap.events], ["CleaningStarted"])

        # Cleaner stays until t=70.0, then leaves -> AVAILABLE at t=72.0
        sm.update(0, 1, True, 70.0)
        sm.update(0, 0, False, 70.01)
        snap = sm.update(0, 0, False, 72.1)
        self.assertEqual(snap.service_state, ServiceState.AVAILABLE.value)
        self.assertEqual(snap.staff_visits_count, 0)
        self.assertIsNone(snap.first_contact_seconds)
        self.assertEqual([e.event_type for e in snap.events], ["CleaningCompleted"])
        self.assertAlmostEqual(snap.last_cleaning_duration_seconds, 12.1)

    def test_sla_overdue_fires_and_can_still_be_serviced(self):
        sm = self._make_bootstrapped_sm(sla_wait_seconds=10.0)
        sm.update(1, 0, False, 5.0)
        sm.update(1, 0, False, 7.0)  # waiting_started_at = 5.0

        snap = sm.update(1, 0, False, 15.0)
        self.assertEqual(snap.service_state, ServiceState.ALERT_OVERDUE.value)
        self.assertTrue(snap.sla_violated)
        self.assertEqual([e.event_type for e in snap.events], ["SlaOverdue"])

        # Late waiter arrival still records first contact & keeps sla_violated=True
        sm.update(1, 1, False, 18.0)
        snap = sm.update(1, 1, False, 22.0)
        self.assertEqual(snap.service_state, ServiceState.SERVICED.value)
        self.assertTrue(snap.sla_violated)
        self.assertAlmostEqual(snap.first_contact_seconds, 13.0)

    def test_passerby_below_approach_min_seconds_is_ignored(self):
        sm = self._make_bootstrapped_sm(approach_min_seconds=4.0)
        sm.update(1, 0, False, 5.0)
        sm.update(1, 0, False, 7.0)
        # Passerby walks through service zone for 2.5s
        sm.update(1, 1, False, 10.0)
        sm.update(1, 1, False, 12.5)
        snap = sm.update(1, 0, False, 14.5)
        self.assertEqual(snap.service_state, ServiceState.WAITING_SERVICE.value)
        self.assertEqual(snap.staff_visits_count, 0)

    def test_reset_restores_initial_bootstrap_state(self):
        sm = self._make_bootstrapped_sm()
        sm.update(1, 0, False, 5.0)
        sm.update(1, 0, False, 7.0)
        sm.reset()
        snap = sm.update(2, 0, True, 0.0)
        self.assertEqual(snap.service_state, ServiceState.AVAILABLE.value)
        snap = sm.update(2, 0, True, 2.0)
        self.assertEqual(snap.service_state, ServiceState.DINING.value)
        self.assertTrue(snap.pre_existing_service)


class ServiceZoneGeometryTests(unittest.TestCase):
    def test_expand_polygon_expands_outward(self):
        poly = [[100, 100], [200, 100], [200, 200], [100, 200]]
        expanded = expand_polygon(poly, 70.0)
        self.assertLess(expanded[0][0], 100)
        self.assertLess(expanded[0][1], 100)
        self.assertGreater(expanded[2][0], 200)
        self.assertGreater(expanded[2][1], 200)


if __name__ == "__main__":
    unittest.main(verbosity=2)
