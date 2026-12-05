"""Database connection: PostgreSQL (primary) with fallback to SQLite."""

import json
import logging
import os
import sqlite3
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
SQLITE_PATH = PROJECT_ROOT / "data" / "restaurant.db"

try:
    import psycopg
    HAS_PSYCOPG = True
except ImportError:
    HAS_PSYCOPG = False


def get_db_url() -> str | None:
    from config import settings
    return os.environ.get("DATABASE_URL", getattr(settings, "DATABASE_URL", None))


class DbCursorContext:
    def __init__(self, conn: Any, is_pg: bool):
        self.conn = conn
        self.is_pg = is_pg
        self.cursor: Any = None

    def __enter__(self):
        self.cursor = self.conn.cursor()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            if exc_type is not None:
                self.conn.rollback()
            else:
                self.conn.commit()
        finally:
            if self.cursor is not None:
                try:
                    self.cursor.close()
                except Exception:
                    pass
            try:
                self.conn.close()
            except Exception:
                pass

    def execute(self, query: str, params=()):
        assert self.cursor is not None
        if not self.is_pg:
            # Convert %s to ? for SQLite
            query = query.replace("%s", "?")
            query = query.replace("::jsonb", "")
            query = query.replace("gen_random_uuid()", "lower(hex(randomblob(16)))")
            query = query.replace("NOW()", "CURRENT_TIMESTAMP")
        return self.cursor.execute(query, params)

    def fetchall(self):
        assert self.cursor is not None
        return self.cursor.fetchall()

    def fetchone(self):
        assert self.cursor is not None
        return self.cursor.fetchone()


def get_connection():
    """Returns a context manager wrapping a connection and active cursor."""
    url = get_db_url()
    if HAS_PSYCOPG and url and ("postgres" in url):
        try:
            pg_conn = psycopg.connect(url, autocommit=False)
            return DbCursorContext(pg_conn, is_pg=True)
        except Exception as e:
            logger.warning("Could not connect to PostgreSQL (%s), using SQLite.", e)

    SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)
    sqlite_conn = sqlite3.connect(SQLITE_PATH)
    sqlite_conn.execute("PRAGMA foreign_keys = ON")
    return DbCursorContext(sqlite_conn, is_pg=False)


def init_database() -> None:
    """Ensure basic tables exist for standalone or fallback operation."""
    with get_connection() as db:
        if not db.is_pg:
            db.execute("""
            CREATE TABLE IF NOT EXISTS tables (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                capacity INTEGER NOT NULL
            );
            """)
            db.execute("""
            CREATE TABLE IF NOT EXISTS occupancy_sessions (
                id INTEGER PRIMARY KEY,
                table_id INTEGER NOT NULL REFERENCES tables (id),
                started_at REAL NOT NULL,
                ended_at REAL,
                max_people INTEGER NOT NULL,
                first_contact_at REAL,
                staff_visits_count INTEGER NOT NULL DEFAULT 0,
                sla_violated INTEGER NOT NULL DEFAULT 0,
                cleaning_duration_seconds REAL
            );
            """)
            existing_cols = {
                row[1]
                for row in db.execute("PRAGMA table_info(occupancy_sessions)").fetchall()
            }
            for col_name, col_def in (
                ("first_contact_at", "REAL"),
                ("staff_visits_count", "INTEGER NOT NULL DEFAULT 0"),
                ("sla_violated", "INTEGER NOT NULL DEFAULT 0"),
                ("cleaning_duration_seconds", "REAL"),
                ("restaurant_id", "TEXT NOT NULL DEFAULT 'default'"),
                ("session_id", "TEXT NOT NULL DEFAULT 'live-stream'"),
            ):
                if col_name not in existing_cols:
                    db.execute(f"ALTER TABLE occupancy_sessions ADD COLUMN {col_name} {col_def}")
            db.execute("""
            CREATE TABLE IF NOT EXISTS table_zones (
                id TEXT PRIMARY KEY,
                restaurant_id TEXT NOT NULL DEFAULT 'default',
                name TEXT NOT NULL,
                capacity INTEGER NOT NULL DEFAULT 4,
                geometry TEXT NOT NULL,
                zone_type TEXT NOT NULL DEFAULT 'table',
                role TEXT,
                camera_id TEXT,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            """)
            zone_cols = {
                row[1]
                for row in db.execute("PRAGMA table_info(table_zones)").fetchall()
            }
            for col_name, col_def in (
                ("zone_type", "TEXT NOT NULL DEFAULT 'table'"),
                ("role", "TEXT"),
                ("camera_id", "TEXT"),
            ):
                if col_name not in zone_cols:
                    db.execute(f"ALTER TABLE table_zones ADD COLUMN {col_name} {col_def}")
            db.execute("""
            CREATE TABLE IF NOT EXISTS occupancy_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                restaurant_id TEXT NOT NULL DEFAULT 'default',
                session_id TEXT NOT NULL DEFAULT 'live-stream',
                recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                video_position_seconds REAL NOT NULL DEFAULT 0,
                seated_guests INTEGER NOT NULL DEFAULT 0,
                standing_guests INTEGER NOT NULL DEFAULT 0,
                total_guests INTEGER NOT NULL DEFAULT 0,
                occupied_tables INTEGER NOT NULL DEFAULT 0,
                total_tables INTEGER NOT NULL DEFAULT 0,
                total_capacity INTEGER NOT NULL DEFAULT 0
            );
            """)
            snap_cols = {
                row[1]
                for row in db.execute("PRAGMA table_info(occupancy_snapshots)").fetchall()
            }
            for col_name, col_def in (
                ("standing_guests", "INTEGER NOT NULL DEFAULT 0"),
                ("total_guests", "INTEGER NOT NULL DEFAULT 0"),
            ):
                if col_name not in snap_cols:
                    db.execute(f"ALTER TABLE occupancy_snapshots ADD COLUMN {col_name} {col_def}")
            db.execute("""
            CREATE TABLE IF NOT EXISTS cameras (
                id TEXT PRIMARY KEY,
                venue_id TEXT NOT NULL,
                camera_id TEXT NOT NULL,
                code TEXT NOT NULL,
                name TEXT NOT NULL,
                venue_name TEXT NOT NULL DEFAULT '',
                source_type TEXT NOT NULL DEFAULT 'mp4',
                stream_url TEXT NOT NULL DEFAULT '',
                video_filename TEXT NOT NULL DEFAULT '',
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (venue_id, camera_id)
            );
            """)
        else:
            db.execute("""
            CREATE SCHEMA IF NOT EXISTS tables;
            """)
            db.execute("""
            CREATE TABLE IF NOT EXISTS tables.occupancy_sessions (
                id SERIAL PRIMARY KEY,
                table_id VARCHAR(100) NOT NULL,
                started_at REAL NOT NULL,
                ended_at REAL,
                max_people INTEGER NOT NULL,
                first_contact_at REAL,
                staff_visits_count INTEGER NOT NULL DEFAULT 0,
                sla_violated BOOLEAN NOT NULL DEFAULT FALSE,
                cleaning_duration_seconds REAL
            );
            """)
            for col_def in (
                "first_contact_at REAL",
                "staff_visits_count INTEGER NOT NULL DEFAULT 0",
                "sla_violated BOOLEAN NOT NULL DEFAULT FALSE",
                "cleaning_duration_seconds REAL",
                "restaurant_id VARCHAR(100) NOT NULL DEFAULT 'default'",
                "session_id VARCHAR(100) NOT NULL DEFAULT 'live-stream'",
            ):
                db.execute(f"ALTER TABLE tables.occupancy_sessions ADD COLUMN IF NOT EXISTS {col_def}")
            db.execute("""
            CREATE TABLE IF NOT EXISTS tables.occupancy_snapshots (
                id BIGSERIAL PRIMARY KEY,
                restaurant_id VARCHAR(100) NOT NULL DEFAULT 'default',
                session_id VARCHAR(100) NOT NULL DEFAULT 'live-stream',
                recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                video_position_seconds REAL NOT NULL DEFAULT 0,
                seated_guests INT NOT NULL DEFAULT 0,
                standing_guests INT NOT NULL DEFAULT 0,
                total_guests INT NOT NULL DEFAULT 0,
                occupied_tables INT NOT NULL DEFAULT 0,
                total_tables INT NOT NULL DEFAULT 0,
                total_capacity INT NOT NULL DEFAULT 0
            );
            """)
            for col_def in ("standing_guests INT NOT NULL DEFAULT 0", "total_guests INT NOT NULL DEFAULT 0"):
                db.execute(f"ALTER TABLE tables.occupancy_snapshots ADD COLUMN IF NOT EXISTS {col_def}")
            db.execute("""
            CREATE TABLE IF NOT EXISTS tables.cameras (
                id VARCHAR(150) PRIMARY KEY,
                venue_id VARCHAR(100) NOT NULL,
                camera_id VARCHAR(100) NOT NULL,
                code VARCHAR(50) NOT NULL,
                name VARCHAR(150) NOT NULL,
                venue_name VARCHAR(150) NOT NULL DEFAULT '',
                source_type VARCHAR(30) NOT NULL DEFAULT 'mp4',
                stream_url TEXT NOT NULL DEFAULT '',
                video_filename VARCHAR(255) NOT NULL DEFAULT '',
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                UNIQUE (venue_id, camera_id)
            );
            """)
            db.execute("""
            CREATE INDEX IF NOT EXISTS ix_occupancy_snapshots_rest_time
            ON tables.occupancy_snapshots (restaurant_id, recorded_at DESC);
            """)
            db.execute("""
            CREATE TABLE IF NOT EXISTS tables.staff_post_stats (
                session_id VARCHAR(100) NOT NULL,
                zone_name VARCHAR(100) NOT NULL,
                restaurant_id VARCHAR(100) NOT NULL DEFAULT 'default',
                zone_type VARCHAR(50) NOT NULL DEFAULT 'staff_post',
                role VARCHAR(100) NOT NULL DEFAULT 'Персонал',
                present_now BOOLEAN NOT NULL DEFAULT FALSE,
                presence_pct REAL NOT NULL DEFAULT 0,
                present_seconds REAL NOT NULL DEFAULT 0,
                absent_seconds REAL NOT NULL DEFAULT 0,
                phone_seconds REAL NOT NULL DEFAULT 0,
                phone_incidents INT NOT NULL DEFAULT 0,
                incidents_count INT NOT NULL DEFAULT 0,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                PRIMARY KEY (session_id, zone_name)
            );
            """)
