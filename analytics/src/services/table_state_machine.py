"""Per-table service lifecycle state machine (bootstrap + waiter visits + cleaning)."""

from dataclasses import dataclass, field
from enum import Enum


class ServiceState(str, Enum):
    AVAILABLE = "available"
    WAITING_SERVICE = "waiting_service"
    ALERT_OVERDUE = "alert_overdue"
    SERVICED = "serviced"
    DINING = "dining"
    NEEDS_CLEANING = "needs_cleaning"
    CLEANING = "cleaning"


@dataclass(frozen=True)
class ServiceTransitionEvent:
    table_id: str
    event_type: str
    video_time: float
    description: str
    clip_url: str | None = None


@dataclass
class TableServiceSnapshot:
    table_id: str
    service_state: str
    waiting_seconds: float
    first_contact_seconds: float | None
    sla_violated: bool
    staff_visits_count: int
    staff_at_table: bool
    dishes_detected: bool
    pre_existing_service: bool
    needs_cleaning_seconds: float
    cleaning_seconds: float
    last_cleaning_duration_seconds: float | None
    has_belongings: bool = False
    events: list[ServiceTransitionEvent] = field(default_factory=list)


class TableServiceStateMachine:
    """Tracks the full service lifecycle of a single restaurant table."""

    def __init__(
        self,
        table_id: str,
        *,
        bootstrap_window_seconds: float = 2.5,
        seat_confirm_seconds: float = 2.0,
        approach_min_seconds: float = 4.0,
        approach_leave_grace_seconds: float = 2.0,
        sla_wait_seconds: float = 300.0,
        departure_confirm_seconds: float = 4.0,
        cleaning_min_seconds: float = 6.0,
        clean_confirm_seconds: float = 5.0,
        min_used_visit_seconds: float = 120.0,
    ):
        self.table_id = table_id
        self.bootstrap_window_seconds = bootstrap_window_seconds
        self.seat_confirm_seconds = seat_confirm_seconds
        self.approach_min_seconds = approach_min_seconds
        self.approach_leave_grace_seconds = approach_leave_grace_seconds
        self.sla_wait_seconds = sla_wait_seconds
        self.departure_confirm_seconds = departure_confirm_seconds
        self.cleaning_min_seconds = cleaning_min_seconds
        self.clean_confirm_seconds = clean_confirm_seconds
        self.min_used_visit_seconds = min_used_visit_seconds
        self.reset()

    def reset(self) -> None:
        """Reset all runtime state for a new video run or replay."""
        self.state = ServiceState.AVAILABLE
        self._bootstrapped = False
        self._bootstrap_start_time: float | None = None
        self._bootstrap_seated_samples: list[bool] = []
        self._bootstrap_dish_samples: list[bool] = []
        self._bootstrap_first_seated_time: float | None = None

        self._seat_since: float | None = None
        self._seat_last_seen: float | None = None
        self._departure_since: float | None = None

        self._waiting_started_at: float | None = None
        self._visit_started_at: float | None = None
        self.first_contact_seconds: float | None = None
        self.sla_violated: bool = False
        self.staff_visits_count: int = 0
        self.pre_existing_service: bool = False
        self._dishes_detected: bool = False
        self._had_dishes_in_visit: bool = False
        self._has_belongings: bool = False

        self._needs_cleaning_started_at: float | None = None
        self._cleaning_started_at: float | None = None
        self._clean_since: float | None = None
        self._last_cleaning_duration_seconds: float | None = None

        self._staff_present_since: float | None = None
        self._staff_last_seen: float | None = None
        self._current_visit_counted: bool = False

    def _reset_staff_tracker(self) -> None:
        self._staff_present_since = None
        self._staff_last_seen = None
        self._current_visit_counted = False

    def _reset_session_metrics(self) -> None:
        self._waiting_started_at = None
        self._visit_started_at = None
        self.first_contact_seconds = None
        self.sla_violated = False
        self.staff_visits_count = 0
        self.pre_existing_service = False
        self._had_dishes_in_visit = False
        self._needs_cleaning_started_at = None
        self._cleaning_started_at = None
        self._clean_since = None
        self._departure_since = None
        self._reset_staff_tracker()

    def _update_staff_presence(self, has_staff: bool, video_time: float) -> float:
        """Return confirmed staff presence duration (tolerating brief occlusions)."""
        if has_staff:
            if self._staff_present_since is None:
                self._staff_present_since = video_time
                self._current_visit_counted = False
            self._staff_last_seen = video_time
            return max(0.0, video_time - self._staff_present_since)

        if self._staff_last_seen is not None and self._staff_present_since is not None:
            absence = video_time - self._staff_last_seen
            if absence + 1e-9 >= self.approach_leave_grace_seconds:
                self._reset_staff_tracker()
                return 0.0
            return max(0.0, self._staff_last_seen - self._staff_present_since)

        return 0.0

    def _update_seated_hold(self, has_seated: bool, video_time: float) -> float:
        if has_seated:
            if self._seat_since is None:
                self._seat_since = video_time
            self._seat_last_seen = video_time
            return max(0.0, video_time - self._seat_since)

        if self._seat_last_seen is not None and self._seat_since is not None:
            if (video_time - self._seat_last_seen) <= 0.5:
                return max(0.0, self._seat_last_seen - self._seat_since)
        self._seat_since = None
        self._seat_last_seen = None
        return 0.0

    def _update_departure_hold(self, has_seated: bool, video_time: float) -> float:
        if not has_seated:
            if self._departure_since is None:
                self._departure_since = video_time
            return max(0.0, video_time - self._departure_since)
        self._departure_since = None
        return 0.0

    def _enter_waiting_service(
        self,
        started_at: float,
        events: list[ServiceTransitionEvent],
        video_time: float,
        description: str,
    ) -> None:
        self._reset_session_metrics()
        self.state = ServiceState.WAITING_SERVICE
        self._waiting_started_at = started_at
        self._visit_started_at = started_at
        events.append(
            ServiceTransitionEvent(
                table_id=self.table_id,
                event_type="ServiceStarted",
                video_time=video_time,
                description=description,
            )
        )

    def _enter_needs_cleaning(
        self,
        events: list[ServiceTransitionEvent],
        video_time: float,
        description: str,
    ) -> None:
        self.state = ServiceState.NEEDS_CLEANING
        self._needs_cleaning_started_at = video_time
        self._cleaning_started_at = None
        self._clean_since = None
        self._departure_since = None
        self._reset_staff_tracker()
        events.append(
            ServiceTransitionEvent(
                table_id=self.table_id,
                event_type="CleaningRequired",
                video_time=video_time,
                description=description,
            )
        )

    def _has_usage_evidence(self, video_time: float) -> bool:
        visit_duration = max(0.0, video_time - (self._visit_started_at or video_time))
        return (
            self._dishes_detected
            or self._had_dishes_in_visit
            or self.staff_visits_count > 0
            or visit_duration + 1e-9 >= self.min_used_visit_seconds
        )

    def update(
        self,
        seated_count: int,
        staff_count: int,
        dishes_detected: bool,
        video_time: float,
        has_belongings: bool = False,
    ) -> TableServiceSnapshot:
        """Advance state machine by one frame at ``video_time``."""
        has_seated = seated_count > 0
        has_staff = staff_count > 0
        self._dishes_detected = bool(dishes_detected)
        self._has_belongings = bool(has_belongings)
        if self._dishes_detected and self.state in (
            ServiceState.WAITING_SERVICE,
            ServiceState.ALERT_OVERDUE,
            ServiceState.SERVICED,
            ServiceState.DINING,
        ):
            self._had_dishes_in_visit = True
        events: list[ServiceTransitionEvent] = []

        seated_held = self._update_seated_hold(has_seated, video_time)
        departure_held = self._update_departure_hold(has_seated or self._has_belongings, video_time)

        # 1. Bootstrap window at video start: classify initial state (guests + dishes)
        if not self._bootstrapped:
            if self._bootstrap_start_time is None:
                self._bootstrap_start_time = video_time
            self._bootstrap_seated_samples.append(has_seated)
            self._bootstrap_dish_samples.append(self._dishes_detected)
            if has_seated and self._bootstrap_first_seated_time is None:
                self._bootstrap_first_seated_time = video_time

            elapsed = video_time - self._bootstrap_start_time
            if elapsed + 1e-9 >= self.bootstrap_window_seconds:
                self._bootstrapped = True
                n_samples = len(self._bootstrap_seated_samples)
                boot_seated = (sum(self._bootstrap_seated_samples) / n_samples) >= 0.5
                dish_hits = sum(self._bootstrap_dish_samples)
                dish_ratio = dish_hits / n_samples
                boot_dishes = dish_hits > 0 and dish_ratio >= (0.4 if boot_seated else 0.6)

                if boot_seated and boot_dishes:
                    self.state = ServiceState.DINING
                    self.pre_existing_service = True
                    self._had_dishes_in_visit = True
                    self._visit_started_at = (
                        self._bootstrap_first_seated_time
                        if self._bootstrap_first_seated_time is not None
                        else video_time
                    )
                    self._waiting_started_at = None
                    self.first_contact_seconds = None
                    self.sla_violated = False
                    events.append(
                        ServiceTransitionEvent(
                            table_id=self.table_id,
                            event_type="ServiceStarted",
                            video_time=video_time,
                            description="Гости уже за столом с едой со старта видео (DINING)",
                        )
                    )
                elif boot_seated and not boot_dishes:
                    started_at = (
                        self._bootstrap_first_seated_time
                        if self._bootstrap_first_seated_time is not None
                        else video_time
                    )
                    self._enter_waiting_service(
                        started_at,
                        events,
                        video_time,
                        "Гости за столом со старта видео — ожидание официанта",
                    )
                elif not boot_seated and boot_dishes:
                    self._enter_needs_cleaning(
                        events,
                        video_time,
                        "Обнаружена посуда на пустом столе со старта видео — требуется уборка",
                    )
                else:
                    self.state = ServiceState.AVAILABLE
            return self._snapshot(has_staff, video_time, events)

        # 2. Normal state transitions after bootstrap
        if self.state == ServiceState.AVAILABLE:
            self._reset_staff_tracker()
            if seated_held + 1e-9 >= self.seat_confirm_seconds:
                started_at = self._seat_since if self._seat_since is not None else video_time
                self._enter_waiting_service(
                    started_at,
                    events,
                    video_time,
                    "Гости сели за стол — запущен таймер ожидания официанта",
                )

        elif self.state in (ServiceState.WAITING_SERVICE, ServiceState.ALERT_OVERDUE):
            waiting_sec = max(0.0, video_time - (self._waiting_started_at or video_time))

            if departure_held + 1e-9 >= self.departure_confirm_seconds:
                if self._dishes_detected or self._had_dishes_in_visit:
                    self._enter_needs_cleaning(
                        events,
                        video_time,
                        "Гости покинули стол, осталась посуда — требуется уборка",
                    )
                else:
                    self._reset_session_metrics()
                    self.state = ServiceState.AVAILABLE
            else:
                staff_dur = self._update_staff_presence(has_staff, video_time)
                if staff_dur + 1e-9 >= self.approach_min_seconds:
                    contact_at = (
                        self._staff_present_since
                        if self._staff_present_since is not None
                        else video_time
                    )
                    wait_start = (
                        self._waiting_started_at
                        if self._waiting_started_at is not None
                        else contact_at
                    )
                    self.first_contact_seconds = max(0.0, contact_at - wait_start)
                    self.staff_visits_count = 1
                    self._current_visit_counted = True
                    self.state = ServiceState.SERVICED
                    events.append(
                        ServiceTransitionEvent(
                            table_id=self.table_id,
                            event_type="StaffApproached",
                            video_time=video_time,
                            description=(
                                f"Первый контакт официанта через {self.first_contact_seconds:.1f} с"
                            ),
                        )
                    )
                elif self._dishes_detected:
                    self.state = ServiceState.DINING
                    self._reset_staff_tracker()
                elif (
                    self.state == ServiceState.WAITING_SERVICE
                    and waiting_sec + 1e-9 >= self.sla_wait_seconds
                ):
                    self.sla_violated = True
                    self.state = ServiceState.ALERT_OVERDUE
                    events.append(
                        ServiceTransitionEvent(
                            table_id=self.table_id,
                            event_type="SlaOverdue",
                            video_time=video_time,
                            description=(
                                f"Превышен норматив ожидания первого контакта ({waiting_sec:.0f} с)"
                            ),
                        )
                    )

        elif self.state == ServiceState.SERVICED:
            self._update_staff_presence(has_staff, video_time)
            if departure_held + 1e-9 >= self.departure_confirm_seconds:
                if self._has_usage_evidence(video_time):
                    self._enter_needs_cleaning(
                        events,
                        video_time,
                        "Гости покинули стол — требуется уборка",
                    )
                else:
                    self._reset_session_metrics()
                    self.state = ServiceState.AVAILABLE
            elif self._staff_present_since is None:
                self.state = ServiceState.DINING

        elif self.state == ServiceState.DINING:
            if departure_held + 1e-9 >= self.departure_confirm_seconds:
                if self._has_usage_evidence(video_time):
                    self._enter_needs_cleaning(
                        events,
                        video_time,
                        "Гости покинули стол — требуется уборка",
                    )
                else:
                    self._reset_session_metrics()
                    self.state = ServiceState.AVAILABLE
            else:
                staff_dur = self._update_staff_presence(has_staff, video_time)
                if (
                    staff_dur + 1e-9 >= self.approach_min_seconds
                    and not self._current_visit_counted
                ):
                    self.staff_visits_count += 1
                    self._current_visit_counted = True
                    events.append(
                        ServiceTransitionEvent(
                            table_id=self.table_id,
                            event_type="StaffApproached",
                            video_time=video_time,
                            description=f"Подход официанта к столу #{self.staff_visits_count}",
                        )
                    )

        elif self.state == ServiceState.NEEDS_CLEANING:
            if seated_held + 1e-9 >= self.seat_confirm_seconds:
                started_at = self._seat_since if self._seat_since is not None else video_time
                self._enter_waiting_service(
                    started_at,
                    events,
                    video_time,
                    "Новые гости сели за стол — запущено обслуживание",
                )
            else:
                staff_dur = self._update_staff_presence(has_staff, video_time)
                if staff_dur + 1e-9 >= self.cleaning_min_seconds:
                    self.state = ServiceState.CLEANING
                    self._clean_since = None
                    self._cleaning_started_at = (
                        self._staff_present_since
                        if self._staff_present_since is not None
                        else video_time
                    )
                    events.append(
                        ServiceTransitionEvent(
                            table_id=self.table_id,
                            event_type="CleaningStarted",
                            video_time=video_time,
                            description="Сотрудник начал уборку стола",
                        )
                    )
                elif not self._dishes_detected and not self._has_belongings and not has_staff:
                    if self._clean_since is None:
                        self._clean_since = video_time
                    if (video_time - self._clean_since) + 1e-9 >= self.clean_confirm_seconds:
                        self._reset_session_metrics()
                        self.state = ServiceState.AVAILABLE
                        events.append(
                            ServiceTransitionEvent(
                                table_id=self.table_id,
                                event_type="CleaningCompleted",
                                video_time=video_time,
                                description="Посуда на столе не обнаружена — стол готов к посадке",
                            )
                        )
                else:
                    self._clean_since = None

        elif self.state == ServiceState.CLEANING:
            if seated_held + 1e-9 >= self.seat_confirm_seconds:
                started_at = self._seat_since if self._seat_since is not None else video_time
                self._enter_waiting_service(
                    started_at,
                    events,
                    video_time,
                    "Новые гости сели за стол — запущено обслуживание",
                )
            else:
                self._update_staff_presence(has_staff, video_time)
                if self._staff_present_since is None:
                    if self._dishes_detected or self._has_belongings:
                        self._enter_needs_cleaning(
                            events,
                            video_time,
                            "Сотрудник отошёл, но на столе осталась посуда или вещи — требуется уборка",
                        )
                    else:
                        clean_dur = max(
                            0.0, video_time - (self._cleaning_started_at or video_time)
                        )
                        self._last_cleaning_duration_seconds = clean_dur
                        self._reset_session_metrics()
                        self.state = ServiceState.AVAILABLE
                        events.append(
                            ServiceTransitionEvent(
                                table_id=self.table_id,
                                event_type="CleaningCompleted",
                                video_time=video_time,
                                description=f"Уборка стола завершена ({clean_dur:.1f} с)",
                            )
                        )

        return self._snapshot(has_staff, video_time, events)

    def _snapshot(
        self,
        has_staff: bool,
        video_time: float,
        events: list[ServiceTransitionEvent],
    ) -> TableServiceSnapshot:
        waiting_seconds = 0.0
        if (
            self.state in (ServiceState.WAITING_SERVICE, ServiceState.ALERT_OVERDUE)
            and self._waiting_started_at is not None
        ):
            waiting_seconds = max(0.0, video_time - self._waiting_started_at)

        needs_cleaning_seconds = 0.0
        if (
            self.state == ServiceState.NEEDS_CLEANING
            and self._needs_cleaning_started_at is not None
        ):
            needs_cleaning_seconds = max(0.0, video_time - self._needs_cleaning_started_at)

        cleaning_seconds = 0.0
        if self.state == ServiceState.CLEANING and self._cleaning_started_at is not None:
            cleaning_seconds = max(0.0, video_time - self._cleaning_started_at)

        return TableServiceSnapshot(
            table_id=self.table_id,
            service_state=self.state.value,
            waiting_seconds=waiting_seconds,
            first_contact_seconds=self.first_contact_seconds,
            sla_violated=self.sla_violated,
            staff_visits_count=self.staff_visits_count,
            staff_at_table=has_staff,
            dishes_detected=self._dishes_detected,
            pre_existing_service=self.pre_existing_service,
            needs_cleaning_seconds=needs_cleaning_seconds,
            cleaning_seconds=cleaning_seconds,
            last_cleaning_duration_seconds=self._last_cleaning_duration_seconds,
            has_belongings=self._has_belongings,
            events=events,
        )
