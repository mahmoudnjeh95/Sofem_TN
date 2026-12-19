"""Schema migration runner (PostgreSQL).

The schema is defined only by the numbered SQL files in ``backend/migrations/``
(``0001_baseline.sql``, ``0002_...``, ...). This module applies the ones that have
not been applied yet, in order, and records them in ``schema_migrations``.

Guarantees
- Each file runs in its own transaction: it is either fully applied and recorded,
  or not applied at all (a failed file is retried on the next run).
- A session-level ``pg_advisory_lock`` serialises concurrent runs (two app
  workers starting at once, or a deploy overlapping a manual run).
- Files must be idempotent anyway (``IF NOT EXISTS``, guarded ``DO`` blocks):
  production databases already contain these objects, so the same files are
  replayed there without changing anything.

Usage
    python backend/migrate.py            # uses DATABASE_URL (env or .env)
    python backend/migrate.py --status   # list applied / pending versions

The advisory lock is session-level, so use a direct (non-pooled) connection
string for DATABASE_URL, not a transaction-pooling proxy.

The application calls ``run_migrations(database_url)`` once at startup.
"""

from __future__ import annotations

import contextlib
import logging
import os
import re
import sys
import time
from pathlib import Path
from typing import List, Optional, Tuple

import psycopg2

logger = logging.getLogger("sofem-migrate")

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"

# Arbitrary but fixed key for pg_advisory_lock (all runners must agree on it).
ADVISORY_LOCK_KEY = 728_430_011
# Second key: one-time startup work done after the migrations (admin seed, backfills).
STARTUP_LOCK_KEY = 728_430_012

_FILE_RE = re.compile(r"^(\d{4})_([a-z0-9_]+)\.sql$")


class MigrationError(RuntimeError):
    """A migration file failed; the file was rolled back and not recorded."""

    def __init__(self, version: str, cause: Exception):
        super().__init__(f"migration {version} failed: {cause}")
        self.version = version
        self.cause = cause


def discover(directory: Path = MIGRATIONS_DIR) -> List[Tuple[str, Path]]:
    """Return [(version, path)] sorted by number. Version = file stem, e.g. '0001_baseline'."""
    found = []
    for path in sorted(directory.glob("*.sql")):
        m = _FILE_RE.match(path.name)
        if not m:
            raise ValueError(f"bad migration file name (expected NNNN_name.sql): {path.name}")
        found.append((path.stem, path))
    numbers = [v.split("_", 1)[0] for v, _ in found]
    if len(set(numbers)) != len(numbers):
        raise ValueError(f"duplicate migration numbers in {directory}: {numbers}")
    return found


def _ensure_bookkeeping(cur) -> None:
    cur.execute(
        """CREATE TABLE IF NOT EXISTS schema_migrations (
               version    text PRIMARY KEY,
               applied_at timestamptz NOT NULL DEFAULT now()
           )"""
    )


def run_migrations(database_url: str, directory: Path = MIGRATIONS_DIR) -> List[str]:
    """Apply pending migrations. Returns the versions applied in this call."""
    files = discover(directory)
    conn = psycopg2.connect(database_url, connect_timeout=10)
    applied_now: List[str] = []
    try:
        conn.autocommit = True
        cur = conn.cursor()
        cur.execute("SELECT pg_advisory_lock(%s)", (ADVISORY_LOCK_KEY,))
        try:
            _ensure_bookkeeping(cur)
            cur.execute("SELECT version FROM schema_migrations")
            done = {row[0] for row in cur.fetchall()}
            pending = [(v, p) for v, p in files if v not in done]
            if not pending:
                logger.info("schema up to date (%d migrations applied)", len(done))
                return applied_now
            logger.info("applying %d pending migration(s): %s", len(pending),
                        ", ".join(v for v, _ in pending))
            for version, path in pending:
                started = time.monotonic()
                sql = path.read_text(encoding="utf-8")
                conn.autocommit = False
                try:
                    cur.execute(sql)
                    cur.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (version,))
                    conn.commit()
                except Exception as exc:
                    conn.rollback()
                    logger.error("migration %s rolled back: %s", version, str(exc).strip().splitlines()[0])
                    raise MigrationError(version, exc) from exc
                finally:
                    conn.autocommit = True
                applied_now.append(version)
                logger.info("applied %s in %.2fs", version, time.monotonic() - started)
            return applied_now
        finally:
            cur.execute("SELECT pg_advisory_unlock(%s)", (ADVISORY_LOCK_KEY,))
    finally:
        conn.close()


def migration_status(database_url: str, directory: Path = MIGRATIONS_DIR) -> Tuple[List[str], List[str]]:
    """Return (applied, pending) version lists without changing anything."""
    files = [v for v, _ in discover(directory)]
    conn = psycopg2.connect(database_url, connect_timeout=10)
    try:
        cur = conn.cursor()
        cur.execute("SELECT to_regclass('public.schema_migrations') IS NOT NULL")
        if not cur.fetchone()[0]:
            return [], files
        cur.execute("SELECT version FROM schema_migrations")
        done = {row[0] for row in cur.fetchall()}
        return [v for v in files if v in done], [v for v in files if v not in done]
    finally:
        conn.close()


def _database_url() -> Optional[str]:
    try:
        from dotenv import load_dotenv
        load_dotenv()
    except ImportError:
        pass
    return os.environ.get("DATABASE_URL")


def main(argv: List[str]) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    url = _database_url()
    if not url:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2
    if "--status" in argv:
        applied, pending = migration_status(url)
        print("applied:", ", ".join(applied) or "(none)")
        print("pending:", ", ".join(pending) or "(none)")
        return 0
    try:
        run_migrations(url)
    except MigrationError as exc:
        print(f"FAILED: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))


@contextlib.contextmanager
def startup_lock(database_url: str, key: int = STARTUP_LOCK_KEY):
    """Hold a session-level PostgreSQL advisory lock while the body runs.

    With several workers booting at once, only one runs the guarded startup work at a
    time; the others wait here, then run it after it (the work must stay idempotent, so
    the second run is a cheap no-op). Needs a direct (non-pooled) connection string.
    """
    conn = psycopg2.connect(database_url, connect_timeout=10)
    try:
        conn.autocommit = True
        cur = conn.cursor()
        cur.execute("SELECT pg_advisory_lock(%s)", (key,))
        try:
            yield
        finally:
            try:
                cur.execute("SELECT pg_advisory_unlock(%s)", (key,))
            except Exception:
                pass  # the lock dies with the session anyway
    finally:
        conn.close()
