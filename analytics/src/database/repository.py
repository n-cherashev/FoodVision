"""Database operations for tables, occupancy sessions, and live state."""

import json
import logging
import os
from typing import Any

import httpx

from config import PROJECT_ROOT, REGIONS_CONFIG_PATH, settings
from counting.load_regions import load_zones
from database.connection import get_connection

logger = logging.getLogger(__name__)

_backend_http_client: httpx.Client | None = None


def _get_backend_client() -> httpx.Client:
    global _backend_http_client
    if _backend_http_client is None:
        _backend_http_client = httpx.Client(timeout=2.5)
    return _backend_http_client


def load_active_zones(
    restaurant_id: str | None = None,
    fallback_to_file: bool = True,
    camera_id: str | None = None,
) -> list[dict]:
    """Load active zones from PostgreSQL table_zones with optional fallback to regions.json."""
    try:
        with get_connection() as db:
            table_name = "tables.table_zones" if db.is_pg else "table_zones"
            condition = "is_active = true" if db.is_pg else "is_active = 1"
            if restaurant_id:
                db.execute(
                    f"SELECT id, name, capacity, geometry, COALESCE(zone_type, 'table'), role, camera_id FROM {table_name} WHERE {condition} AND restaurant_id = %s ORDER BY id",
                    (restaurant_id,),
                )
            else:
                db.execute(
                    f"SELECT id, name, capacity, geometry, COALESCE(zone_type, 'table'), role, camera_id FROM {table_name} WHERE {condition} ORDER BY id"
                )
            rows = db.fetchall()
            if rows:
                zones = []
                for r in rows:
                    row_cam = r[6] if len(r) > 6 else None
                    if camera_id and row_cam and row_cam != camera_id:
                        continue
                    geo = r[3]
                    if isinstance(geo, str):
                        try:
                            geo = json.loads(geo)
                        except Exception:
                            geo = {}
                    zones.append({
                        "id": r[0],
                        "name": r[1] or r[0],
                        "max": int(r[2]),
                        "zone_type": (r[4] or "table") if len(r) > 4 else "table",
                        "role": r[5] if len(r) > 5 else None,
                        "camera_id": row_cam,
                        "counting_polygon": geo.get("counting_polygon", []),
                        "display_polygon": geo.get("display_polygon", []),
                        **(
                            {"service_polygon": geo["service_polygon"]}
                            if geo.get("service_polygon")
                            else {}
                        ),
                    })
                if zones:
                    return zones
            if restaurant_id and not fallback_to_file:
                return []
    except Exception as e:
        logger.warning("Could not load zones from DB (%s); fallback=%s", e, fallback_to_file)

    if not fallback_to_file:
        return []
    return load_zones(REGIONS_CONFIG_PATH)


def save_active_zones(zones: list[dict], restaurant_id: str = "default") -> None:
    """Save/update table and hall/staff zones in the database for a restaurant."""
    with get_connection() as db:
        table_name = "tables.table_zones" if db.is_pg else "table_zones"
        keep_ids: list[str] = []
        for z in zones:
            name = z.get("name") or z.get("id", "T-01")
            raw_id = z.get("id") or name
            zid = raw_id if ":" in raw_id or restaurant_id == "default" else f"{restaurant_id}:{raw_id}"
            keep_ids.append(zid)
            cap = int(z.get("max") or z.get("capacity", 4))
            zone_type = str(z.get("zone_type") or z.get("zoneType") or "table").strip().lower()
            role = z.get("role")
            cam_id = z.get("camera_id") or z.get("cameraId")
            geo_dict = {
                "display_polygon": z.get("display_polygon", []),
                "counting_polygon": z.get("counting_polygon", []),
            }
            if z.get("service_polygon"):
                geo_dict["service_polygon"] = z["service_polygon"]
            geo_json = json.dumps(geo_dict)

            if db.is_pg:
                db.execute(
                    f"""
                    INSERT INTO {table_name} (id, restaurant_id, name, capacity, geometry, zone_type, role, camera_id, is_active, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s::jsonb, %s, %s, %s, true, NOW(), NOW())
                    ON CONFLICT (id) DO UPDATE SET
                        restaurant_id = EXCLUDED.restaurant_id,
                        name = EXCLUDED.name,
                        capacity = EXCLUDED.capacity,
                        geometry = EXCLUDED.geometry,
                        zone_type = EXCLUDED.zone_type,
                        role = EXCLUDED.role,
                        camera_id = EXCLUDED.camera_id,
                        is_active = true,
                        updated_at = NOW()
                    """,
                    (zid, restaurant_id, name, cap, geo_json, zone_type, role, cam_id),
                )
            else:
                db.execute(
                    f"""
                    INSERT INTO {table_name} (id, restaurant_id, name, capacity, geometry, zone_type, role, camera_id, is_active, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT (id) DO UPDATE SET
                        restaurant_id = excluded.restaurant_id,
                        name = excluded.name,
                        capacity = excluded.capacity,
                        geometry = excluded.geometry,
                        zone_type = excluded.zone_type,
                        role = excluded.role,
                        camera_id = excluded.camera_id,
                        is_active = 1,
                        updated_at = CURRENT_TIMESTAMP
                    """,
                    (zid, restaurant_id, name, cap, geo_json, zone_type, role, cam_id),
                )

        if keep_ids:
            placeholders = ", ".join(["%s"] * len(keep_ids))
            db.execute(
                f"DELETE FROM {table_name} WHERE restaurant_id = %s AND id NOT IN ({placeholders})",
                (restaurant_id, *keep_ids),
            )
        else:
            db.execute(f"DELETE FROM {table_name} WHERE restaurant_id = %s", (restaurant_id,))


def load_cameras_from_db() -> list[dict]:
    """Load active cameras from PostgreSQL/SQLite tables.cameras."""
    try:
        with get_connection() as db:
            table_name = "tables.cameras" if db.is_pg else "cameras"
            cond = "is_active = true" if db.is_pg else "is_active = 1"
            db.execute(
                f"""
                SELECT id, venue_id, camera_id, code, name, venue_name, source_type, stream_url, video_filename
                FROM {table_name}
                WHERE {cond}
                ORDER BY venue_id, camera_id
                """
            )
            rows = db.fetchall()
            return [
                {
                    "id": r[0],
                    "venue_id": r[1],
                    "camera_id": r[2],
                    "code": r[3],
                    "name": r[4],
                    "venue_name": r[5] or r[1],
                    "source_type": r[6] or "mp4",
                    "stream_url": r[7] or "",
                    "video_filename": r[8] or "",
                }
                for r in rows
            ]
    except Exception as e:
        logger.debug("load_cameras_from_db note: %s", e)
        return []


def upsert_camera_in_db(cam: dict) -> None:
    """Insert or update a camera definition in PostgreSQL/SQLite."""
    try:
        with get_connection() as db:
            table_name = "tables.cameras" if db.is_pg else "cameras"
            venue_id = str(cam["venue_id"]).strip()
            camera_id = str(cam["camera_id"]).strip()
            cid = str(cam.get("id") or f"{venue_id}:{camera_id}")
            params = (
                cid,
                venue_id,
                camera_id,
                str(cam.get("code") or camera_id.upper()),
                str(cam.get("name") or camera_id),
                str(cam.get("venue_name") or venue_id),
                str(cam.get("source_type") or "mp4"),
                str(cam.get("stream_url") or ""),
                str(cam.get("video_filename") or ""),
            )
            if db.is_pg:
                db.execute(
                    f"""
                    INSERT INTO {table_name} (id, venue_id, camera_id, code, name, venue_name, source_type, stream_url, video_filename, is_active, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, true, NOW(), NOW())
                    ON CONFLICT (id) DO UPDATE SET
                        code = EXCLUDED.code,
                        name = EXCLUDED.name,
                        venue_name = EXCLUDED.venue_name,
                        source_type = EXCLUDED.source_type,
                        stream_url = EXCLUDED.stream_url,
                        video_filename = EXCLUDED.video_filename,
                        is_active = true,
                        updated_at = NOW()
                    """,
                    params,
                )
            else:
                db.execute(
                    f"""
                    INSERT INTO {table_name} (id, venue_id, camera_id, code, name, venue_name, source_type, stream_url, video_filename, is_active, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT (id) DO UPDATE SET
                        code = excluded.code,
                        name = excluded.name,
                        venue_name = excluded.venue_name,
                        source_type = excluded.source_type,
                        stream_url = excluded.stream_url,
                        video_filename = excluded.video_filename,
                        is_active = 1,
                        updated_at = CURRENT_TIMESTAMP
                    """,
                    params,
                )
    except Exception as e:
        logger.debug("upsert_camera_in_db note: %s", e)


def delete_camera_in_db(venue_id: str, camera_id: str) -> None:
    try:
        with get_connection() as db:
            table_name = "tables.cameras" if db.is_pg else "cameras"
            db.execute(
                f"DELETE FROM {table_name} WHERE venue_id = %s AND camera_id = %s",
                (venue_id, camera_id),
            )
    except Exception as e:
        logger.debug("delete_camera_in_db note: %s", e)


def load_platform_rules() -> dict:
    """Load configured platform rules from PostgreSQL, falling back to empty dict."""
    try:
        with get_connection() as db:
            if not db.is_pg:
                return {}
            db.execute("SELECT rules::text FROM tables.platform_rules WHERE id = 'default' LIMIT 1")
            row = db.fetchone()
            if row and row[0]:
                parsed = json.loads(row[0]) if isinstance(row[0], str) else row[0]
                if isinstance(parsed, dict):
                    return parsed
    except Exception as e:
        logger.debug("load_platform_rules note: %s", e)
    return {}


def insert_occupancy_snapshot(
    restaurant_id: str,
    session_id: str,
    video_time: float,
    seated_guests: int,
    occupied_tables: int,
    total_tables: int,
    total_capacity: int,
    standing_guests: int = 0,
    total_guests: int | None = None,
) -> None:
    """Record a time-stamped occupancy snapshot for hourly and daily analytics."""
    resolved_total = int(total_guests) if total_guests is not None else int(seated_guests) + int(standing_guests)
    try:
        with get_connection() as db:
            if db.is_pg:
                db.execute(
                    """
                    INSERT INTO tables.occupancy_snapshots (
                        restaurant_id, session_id, recorded_at, video_position_seconds,
                        seated_guests, standing_guests, total_guests,
                        occupied_tables, total_tables, total_capacity
                    ) VALUES (%s, %s, NOW(), %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        restaurant_id,
                        session_id,
                        float(video_time),
                        int(seated_guests),
                        int(standing_guests),
                        resolved_total,
                        int(occupied_tables),
                        int(total_tables),
                        int(total_capacity),
                    ),
                )
            else:
                db.execute(
                    """
                    INSERT INTO occupancy_snapshots (
                        restaurant_id, session_id, recorded_at, video_position_seconds,
                        seated_guests, standing_guests, total_guests,
                        occupied_tables, total_tables, total_capacity
                    ) VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        restaurant_id,
                        session_id,
                        float(video_time),
                        int(seated_guests),
                        int(standing_guests),
                        resolved_total,
                        int(occupied_tables),
                        int(total_tables),
                        int(total_capacity),
                    ),
                )
    except Exception as e:
        logger.debug("insert_occupancy_snapshot note: %s", e)


def sync_tables(tables: list[tuple[str, int]]) -> None:
    """Ensure table definitions exist."""
    try:
        with get_connection() as db:
            if not db.is_pg:
                for name, capacity in tables:
                    db.execute(
                        """
                        INSERT INTO tables (name, capacity) VALUES (%s, %s)
                        ON CONFLICT (name) DO UPDATE SET capacity = excluded.capacity
                        """,
                        (name, capacity),
                    )
    except Exception as e:
        logger.debug("sync_tables note: %s", e)


def resolve_cleaning_status(service_state: str | None) -> str:
    """Map state machine service_state to TableCleaningStatus enum string."""
    if service_state == "available":
        return "Ready"
    if service_state in ("needs_cleaning", "cleaning"):
        return "NeedsCleaning"
    return "Unknown"


def _insert_table_event(
    db,
    session_id: str,
    table_id: str,
    event_type: str,
    video_time: float,
    description: str,
    clip_url: str | None = None,
) -> None:
    db.execute(
        """
        INSERT INTO tables.table_events (
            id, session_id, table_id, event_type, source, video_position_seconds,
            timestamp, description, clip_url, version, created_at
        ) VALUES (
            gen_random_uuid(), %s, %s, %s, 'VideoAnalytics', %s,
            NOW(), %s, %s, 1, NOW()
        )
        """,
        (session_id, table_id, event_type, video_time, description, clip_url),
    )


def sync_session_service_metrics(
    table_id: str,
    first_contact_at: float | None = None,
    staff_visits_count: int = 0,
    sla_violated: bool = False,
    cleaning_duration_seconds: float | None = None,
    session_id: str | None = None,
) -> None:
    """Persist waiter-service and cleaning metrics onto occupancy_sessions."""
    try:
        with get_connection() as db:
            if db.is_pg:
                session_clause = "AND session_id = %s" if session_id else ""
                base_params = (
                    (first_contact_at, staff_visits_count, bool(sla_violated), table_id, session_id)
                    if session_id
                    else (first_contact_at, staff_visits_count, bool(sla_violated), table_id)
                )
                db.execute(
                    f"""
                    UPDATE tables.occupancy_sessions
                    SET first_contact_at = COALESCE(%s, first_contact_at),
                        staff_visits_count = GREATEST(staff_visits_count, %s),
                        sla_violated = sla_violated OR %s
                    WHERE id = (
                        SELECT id FROM tables.occupancy_sessions
                        WHERE table_id = %s {session_clause}
                        ORDER BY id DESC
                        LIMIT 1
                    )
                    """,
                    base_params,
                )
                if cleaning_duration_seconds is not None:
                    clean_params = (
                        (cleaning_duration_seconds, table_id, session_id)
                        if session_id
                        else (cleaning_duration_seconds, table_id)
                    )
                    db.execute(
                        f"""
                        UPDATE tables.occupancy_sessions
                        SET cleaning_duration_seconds = %s
                        WHERE id = (
                            SELECT id FROM tables.occupancy_sessions
                            WHERE table_id = %s {session_clause}
                            ORDER BY id DESC
                            LIMIT 1
                        )
                        """,
                        clean_params,
                    )
            else:
                db.execute(
                    """
                    UPDATE occupancy_sessions
                    SET first_contact_at = COALESCE(?, first_contact_at),
                        staff_visits_count = MAX(staff_visits_count, ?),
                        sla_violated = MAX(sla_violated, ?)
                    WHERE id = (
                        SELECT s.id FROM occupancy_sessions AS s
                        JOIN tables AS t ON t.id = s.table_id
                        WHERE t.name = ?
                        ORDER BY s.id DESC
                        LIMIT 1
                    )
                    """,
                    (first_contact_at, staff_visits_count, int(bool(sla_violated)), table_id),
                )
                if cleaning_duration_seconds is not None:
                    db.execute(
                        """
                        UPDATE occupancy_sessions
                        SET cleaning_duration_seconds = ?
                        WHERE id = (
                            SELECT s.id FROM occupancy_sessions AS s
                            JOIN tables AS t ON t.id = s.table_id
                            WHERE t.name = ?
                            ORDER BY s.id DESC
                            LIMIT 1
                        )
                        """,
                        (cleaning_duration_seconds, table_id),
                    )
    except Exception as e:
        logger.debug("sync_session_service_metrics note: %s", e)


def _serialize_service_events(service_events: list | None) -> list[dict[str, Any]]:
    if not service_events:
        return []
    out: list[dict[str, Any]] = []
    for evt in service_events:
        evt_type = evt.event_type if hasattr(evt, "event_type") else evt["event_type"]
        evt_time = evt.video_time if hasattr(evt, "video_time") else evt["video_time"]
        evt_desc = evt.description if hasattr(evt, "description") else evt["description"]
        evt_clip = getattr(evt, "clip_url", None) if hasattr(evt, "event_type") else evt.get("clip_url")
        out.append({
            "eventType": evt_type,
            "videoPositionSeconds": float(evt_time),
            "description": evt_desc,
            "clipUrl": evt_clip,
        })
    return out


def _publish_observation_to_backend(
    *,
    base_url: str,
    session_id: str,
    table_id: str,
    people_count: int,
    is_occupied: bool,
    has_belongings: bool,
    freshness: str,
    video_time: float,
    restaurant_id: str,
    service_state: str | None,
    service_events: list | None,
) -> bool:
    payload = {
        "sessionId": session_id,
        "tableId": table_id,
        "isOccupied": bool(is_occupied),
        "hasPeople": people_count > 0,
        "occupantsCount": int(people_count),
        "hasItemsOnTable": bool(has_belongings),
        "freshness": freshness,
        "videoPositionSeconds": float(video_time),
        "restaurantId": restaurant_id,
        "serviceState": service_state,
        "serviceEvents": _serialize_service_events(service_events),
    }
    try:
        resp = _get_backend_client().post(
            f"{base_url.rstrip('/')}/api/tables/observation",
            json=payload,
        )
        if 200 <= resp.status_code < 300:
            return True
        logger.warning(
            "Backend observation endpoint returned %s for %s/%s: %s",
            resp.status_code,
            session_id,
            table_id,
            resp.text[:200],
        )
    except Exception as exc:
        logger.debug("Backend observation HTTP fallback (%s): %s", base_url, exc)
    return False


def sync_table_state(
    session_id: str,
    table_id: str,
    people_count: int,
    is_occupied: bool,
    video_time: float,
    restaurant_id: str = "default",
    service_state: str | None = None,
    cleaning_status: str | None = None,
    service_events: list | None = None,
    has_belongings: bool = False,
    freshness: str = "Fresh",
    backend_url: str | None = None,
) -> None:
    """Publish table observation via backend domain API or fall back to direct PostgreSQL upsert."""
    has_people = people_count > 0
    effective_occupied = bool(is_occupied or has_people or has_belongings)
    resolved_backend = (
        backend_url
        if backend_url is not None
        else (os.environ.get("BACKEND_BASE_URL") or getattr(settings, "BACKEND_BASE_URL", ""))
    )
    if resolved_backend:
        published = _publish_observation_to_backend(
            base_url=resolved_backend,
            session_id=session_id,
            table_id=table_id,
            people_count=people_count,
            is_occupied=effective_occupied,
            has_belongings=has_belongings,
            freshness=freshness,
            video_time=video_time,
            restaurant_id=restaurant_id,
            service_state=service_state,
            service_events=service_events,
        )
        if published:
            return

    try:
        with get_connection() as db:
            if not db.is_pg:
                return  # State sync is primary for PostgreSQL

            # Check previous state to record transition events
            db.execute(
                """
                SELECT people_count, is_occupied, has_belongings FROM tables.table_session_states
                WHERE session_id = %s AND table_id = %s
                """,
                (session_id, table_id),
            )
            row = db.fetchone()
            prev_count = row[0] if row else 0
            prev_occ = row[1] if row else False
            prev_belongings = bool(row[2]) if row and len(row) > 2 else False

            resolved_cleaning = cleaning_status or resolve_cleaning_status(service_state)

            # Upsert state
            db.execute(
                """
                INSERT INTO tables.table_session_states (
                    session_id, table_id, restaurant_id, has_people, people_count,
                    has_belongings, has_open_orders, is_occupied, cleaning_status,
                    video_freshness, orders_freshness, last_video_position_seconds,
                    last_video_observation_time, was_used_in_session, version, updated_at
                ) VALUES (
                    %s, %s, %s, %s, %s,
                    %s, false, %s, %s,
                    %s, 'NoData', %s,
                    NOW(), %s, 1, NOW()
                )
                ON CONFLICT (session_id, table_id) DO UPDATE SET
                    has_people = EXCLUDED.has_people,
                    people_count = EXCLUDED.people_count,
                    has_belongings = EXCLUDED.has_belongings,
                    is_occupied = EXCLUDED.is_occupied OR tables.table_session_states.has_open_orders,
                    cleaning_status = EXCLUDED.cleaning_status,
                    video_freshness = EXCLUDED.video_freshness,
                    last_video_position_seconds = EXCLUDED.last_video_position_seconds,
                    last_video_observation_time = NOW(),
                    was_used_in_session = tables.table_session_states.was_used_in_session OR EXCLUDED.was_used_in_session,
                    updated_at = NOW(),
                    version = tables.table_session_states.version + 1
                """,
                (
                    session_id,
                    table_id,
                    restaurant_id,
                    has_people,
                    people_count,
                    bool(has_belongings),
                    effective_occupied,
                    resolved_cleaning,
                    freshness,
                    video_time,
                    effective_occupied,
                ),
            )

            # Insert transition events if changed
            if row is not None:
                if prev_count == 0 and people_count > 0:
                    _insert_table_event(
                        db,
                        session_id,
                        table_id,
                        "PeopleArrived",
                        video_time,
                        f"Гости сели за стол (человек: {people_count})",
                    )
                elif prev_count > 0 and people_count == 0:
                    _insert_table_event(
                        db,
                        session_id,
                        table_id,
                        "PeopleLeft",
                        video_time,
                        "Гости покинули стол",
                    )
                if prev_belongings != bool(has_belongings):
                    _insert_table_event(
                        db,
                        session_id,
                        table_id,
                        "ItemsPlaced" if has_belongings else "ItemsRemoved",
                        video_time,
                        "На столе оставлены вещи" if has_belongings else "Вещи со стола убраны",
                    )
                if not prev_occ and effective_occupied:
                    _insert_table_event(
                        db,
                        session_id,
                        table_id,
                        "OccupancyChanged",
                        video_time,
                        "Стол занят (люди или оставленные вещи)",
                    )
                elif prev_occ and not effective_occupied:
                    _insert_table_event(
                        db,
                        session_id,
                        table_id,
                        "OccupancyChanged",
                        video_time,
                        "Стол освободился",
                    )

            if service_events:
                for evt in service_events:
                    evt_type = evt.event_type if hasattr(evt, "event_type") else evt["event_type"]
                    evt_time = evt.video_time if hasattr(evt, "video_time") else evt["video_time"]
                    evt_desc = evt.description if hasattr(evt, "description") else evt["description"]
                    evt_clip = (
                        getattr(evt, "clip_url", None)
                        if hasattr(evt, "event_type")
                        else evt.get("clip_url")
                    )
                    _insert_table_event(
                        db, session_id, table_id, evt_type, evt_time, evt_desc, evt_clip
                    )
    except Exception as e:
        logger.error("Failed to sync table state to PostgreSQL: %s", e)


def sync_staff_post_stats(
    *,
    session_id: str,
    restaurant_id: str,
    posts: list[dict],
    events: list | None = None,
) -> None:
    """Persist anonymized staff post presence, break, and phone metrics and emit events."""
    if not posts and not events:
        return
    try:
        with get_connection() as db:
            if not db.is_pg:
                return
            for p in posts:
                db.execute(
                    """
                    INSERT INTO tables.staff_post_stats (
                        session_id, zone_name, restaurant_id, zone_type, role,
                        present_now, presence_pct, present_seconds, absent_seconds,
                        phone_seconds, phone_incidents, incidents_count, updated_at
                    ) VALUES (
                        %s, %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, %s, NOW()
                    )
                    ON CONFLICT (session_id, zone_name) DO UPDATE SET
                        zone_type = EXCLUDED.zone_type,
                        role = EXCLUDED.role,
                        present_now = EXCLUDED.present_now,
                        presence_pct = EXCLUDED.presence_pct,
                        present_seconds = EXCLUDED.present_seconds,
                        absent_seconds = EXCLUDED.absent_seconds,
                        phone_seconds = EXCLUDED.phone_seconds,
                        phone_incidents = EXCLUDED.phone_incidents,
                        incidents_count = EXCLUDED.incidents_count,
                        updated_at = NOW()
                    """,
                    (
                        session_id,
                        p["zoneName"],
                        restaurant_id,
                        p["zoneType"],
                        p["role"],
                        bool(p["presentNow"]),
                        float(p["presencePct"]),
                        float(p["presentSeconds"]),
                        float(p["absentSeconds"]),
                        float(p["phoneSeconds"]),
                        int(p["phoneIncidents"]),
                        int(p["incidentsCount"]),
                    ),
                )
            if events:
                for evt in events:
                    _insert_table_event(
                        db,
                        session_id,
                        evt.table_id,
                        evt.event_type,
                        evt.video_time,
                        evt.description,
                        getattr(evt, "clip_url", None),
                    )
    except Exception as e:
        logger.debug("sync_staff_post_stats note: %s", e)


def _close_session(db, name: str, ended_at: float, session_id: str | None = None) -> None:
    try:
        if db.is_pg:
            if session_id:
                db.execute(
                    """
                    UPDATE tables.occupancy_sessions
                    SET ended_at = GREATEST(started_at, %s)
                    WHERE ended_at IS NULL AND table_id = %s AND session_id = %s
                    """,
                    (ended_at, name, session_id),
                )
            else:
                db.execute(
                    """
                    UPDATE tables.occupancy_sessions
                    SET ended_at = GREATEST(started_at, %s)
                    WHERE ended_at IS NULL AND table_id = %s
                    """,
                    (ended_at, name),
                )
        else:
            db.execute(
                """
                UPDATE occupancy_sessions
                SET ended_at = MAX(started_at, ?)
                WHERE ended_at IS NULL
                  AND table_id = (SELECT id FROM tables WHERE name = ?)
                """,
                (ended_at, name),
            )
    except Exception as e:
        logger.debug("_close_session note: %s", e)


def _close_all(db, ended_at: float, session_id: str | None = None) -> None:
    try:
        if db.is_pg:
            if session_id:
                db.execute(
                    """
                    UPDATE tables.occupancy_sessions
                    SET ended_at = GREATEST(started_at, %s)
                    WHERE ended_at IS NULL AND session_id = %s
                    """,
                    (ended_at, session_id),
                )
            else:
                db.execute(
                    """
                    UPDATE tables.occupancy_sessions
                    SET ended_at = GREATEST(started_at, %s)
                    WHERE ended_at IS NULL
                    """,
                    (ended_at,),
                )
        else:
            db.execute(
                """
                UPDATE occupancy_sessions
                SET ended_at = MAX(started_at, ?)
                WHERE ended_at IS NULL
                """,
                (ended_at,),
            )
    except Exception as e:
        logger.debug("_close_all note: %s", e)


def start_session(
    name: str,
    started_at: float,
    max_people: int,
    session_id: str | None = None,
    restaurant_id: str = "default",
) -> None:
    with get_connection() as db:
        _close_session(db, name, started_at, session_id=session_id)
        if db.is_pg:
            db.execute(
                """
                INSERT INTO tables.occupancy_sessions (table_id, started_at, max_people, session_id, restaurant_id)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (name, started_at, max_people, session_id or "live-stream", restaurant_id),
            )
        else:
            db.execute(
                """
                INSERT INTO occupancy_sessions (table_id, started_at, max_people, session_id, restaurant_id)
                SELECT id, ?, ?, ?, ? FROM tables WHERE name = ?
                """,
                (started_at, max_people, session_id or "live-stream", restaurant_id, name),
            )


def update_session_max(name: str, max_people: int, session_id: str | None = None) -> None:
    with get_connection() as db:
        if db.is_pg:
            if session_id:
                db.execute(
                    """
                    UPDATE tables.occupancy_sessions
                    SET max_people = %s
                    WHERE ended_at IS NULL AND max_people < %s AND table_id = %s AND session_id = %s
                    """,
                    (max_people, max_people, name, session_id),
                )
            else:
                db.execute(
                    """
                    UPDATE tables.occupancy_sessions
                    SET max_people = %s
                    WHERE ended_at IS NULL AND max_people < %s AND table_id = %s
                    """,
                    (max_people, max_people, name),
                )
        else:
            db.execute(
                """
                UPDATE occupancy_sessions
                SET max_people = ?
                WHERE ended_at IS NULL
                  AND max_people < ?
                  AND table_id = (SELECT id FROM tables WHERE name = ?)
                """,
                (max_people, max_people, name),
            )


def close_session(name: str, ended_at: float, session_id: str | None = None) -> None:
    with get_connection() as db:
        _close_session(db, name, ended_at, session_id=session_id)


def close_all_sessions(ended_at: float, session_id: str | None = None) -> None:
    with get_connection() as db:
        _close_all(db, ended_at, session_id=session_id)


def close_leftover_sessions(session_id: str | None = None) -> None:
    with get_connection() as db:
        if db.is_pg:
            if session_id:
                db.execute(
                    """
                    UPDATE tables.occupancy_sessions
                    SET ended_at = started_at
                    WHERE ended_at IS NULL AND session_id = %s
                    """,
                    (session_id,),
                )
            else:
                db.execute(
                    """
                    UPDATE tables.occupancy_sessions
                    SET ended_at = started_at
                    WHERE ended_at IS NULL
                    """
                )
        else:
            db.execute(
                """
                UPDATE occupancy_sessions
                SET ended_at = started_at
                WHERE ended_at IS NULL
                """
            )
