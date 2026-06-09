"""
SOFEM MES Desktop — Local PostgreSQL driver
Drop-in replacement for database_postgres.py when SOFEM_LOCAL=1.
Connects to the local PostgreSQL instance; no Neon-specific keepalive options.
"""

import os
import logging
import psycopg2
from psycopg2 import pool, Error
from database_postgres import (   # re-export everything that doesn't change
    q, exe, exe_raw, begin, commit, rollback,
    serialize, temp_numero, finalize_number, cancel_document,
    log_id_allocation, soft_delete, log_activity, log_price_change,
    create_document_snapshot, get_price_at_date, lock_document,
    check_document_locked, get_margin_stats, get_material_usage,
)
import database_postgres as _pg

logger = logging.getLogger("sofem-local")


def init_postgres():
    """Initialize pool for local PostgreSQL (no Neon keepalive params)."""
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise ValueError("DATABASE_URL not set. Check your SOFEM MES configuration.")

    try:
        _pg.connection_pool = psycopg2.pool.SimpleConnectionPool(1, 10, url,
            connect_timeout=5)
        logger.info("✅ Local PostgreSQL pool ready")
    except Error as e:
        raise ValueError(f"Cannot connect to local PostgreSQL: {e}\n"
                         "Make sure PostgreSQL is running and the credentials are correct.")


def get_db():
    if _pg.connection_pool is None:
        init_postgres()
    conn = _pg.connection_pool.getconn()
    try:
        yield conn
        if conn and not conn.closed:
            conn.commit()
    except Exception:
        if conn and not conn.closed:
            conn.rollback()
        raise
    finally:
        if conn and not conn.closed:
            _pg.connection_pool.putconn(conn)
