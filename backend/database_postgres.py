"""
SOFEM MES v9.0 — PostgreSQL 14 Database Driver (Neon Compatible)
Complete replacement for MySQL database.py
Uses psycopg2 for PostgreSQL connection pooling

Features:
- Connection pooling for Neon serverless
- All helper functions (get_db, q, exe, serialize, etc.)
- Activity logging & soft deletes
- Fully compatible with existing routes
"""

import os
import json
import tn_time  # noqa: F401  (sets the process time zone to Tunisia before any date is taken)
import math
import logging
from collections.abc import Mapping
from typing import List, Dict, Optional, Any, Tuple
from datetime import date, datetime, timedelta
import psycopg2
from fastapi import HTTPException
from psycopg2 import pool, extras, Error
from decimal import Decimal
from contextlib import contextmanager
import functools
import inspect
from dotenv import load_dotenv

logger = logging.getLogger("sofem-postgres")
load_dotenv()

# ════════════════════════════════════════════════════════════
# CONNECTION POOL INITIALIZATION
# ════════════════════════════════════════════════════════════

connection_pool = None

# Maximum connections per process (DB_POOL_MAX, default 20). With WEB_CONCURRENCY workers the
# total is workers x POOL_MAX plus one short-lived connection per worker for migrations/locks.
POOL_MAX = max(2, int(os.environ.get("DB_POOL_MAX", "20")))

def init_postgres():
    """Initialize PostgreSQL connection pool from Neon with timeout handling"""
    global connection_pool
    
    database_url = os.environ.get("DATABASE_URL")
    
    if not database_url:
        error_msg = (
            "❌ DATABASE_URL environment variable not set.\n"
            "Set it in Render dashboard:\n"
            "DATABASE_URL = postgresql://user:pass@host/database"
        )
        logger.error(error_msg)
        raise ValueError(error_msg)
    
    try:
        # Add connection options for Neon serverless stability
        # Only use valid psycopg2 URI parameters (statement_timeout is a server setting, not URI param)
        # Check if URL already has query parameters to use & instead of ?
        separator = "&" if "?" in database_url else "?"
        database_url_with_options = (
            f"{database_url}{separator}"
            f"connect_timeout=10&"
            f"keepalives=1&"
            f"keepalives_idle=5"
        )

        
        # ThreadedConnectionPool: FastAPI runs the sync routes in a threadpool, and
        # SimpleConnectionPool is documented as NOT thread-safe (two threads can be handed
        # the same connection, interleaving their transactions).
        connection_pool = psycopg2.pool.ThreadedConnectionPool(
            1,  # Minimum connections
            POOL_MAX,  # per process: workers x POOL_MAX must stay under the database limit
            database_url_with_options,
        )
        logger.info("✅ PostgreSQL connection pool initialized with timeout handling")
    except Error as e:
        error_msg = f"❌ Database error: {e}"
        logger.error(error_msg)
        raise ValueError(error_msg)

# ════════════════════════════════════════════════════════════
# CONNECTION CONTEXT MANAGER
# ════════════════════════════════════════════════════════════

POOL_WAIT_SECONDS = float(os.environ.get("DB_POOL_WAIT_SECONDS", "15"))

# Neon suspends an idle database after a few minutes and drops its connections, but the pool
# still holds them and psycopg2 cannot tell (conn.closed stays 0). The first query on such a
# connection used to fail: /api/health answered "database unreachable" and the first user
# after a quiet spell could get an error. A connection idle longer than this is checked with
# SELECT 1 before it is handed out; a dead one is discarded and another is taken.
IDLE_PING_SECONDS = float(os.environ.get("DB_IDLE_PING_SECONDS", "30"))
_MAX_DEAD_CONNECTIONS = 5          # dead connections discarded per checkout before giving up
_returned_at: dict = {}            # id(conn) -> monotonic time it went back to the pool


def _alive(conn) -> bool:
    """True if the pooled connection can be used. Pings only connections idle for a while."""
    import time as _time
    if conn.closed:
        return False
    if conn.info.transaction_status == psycopg2.extensions.TRANSACTION_STATUS_UNKNOWN:
        return False
    last = _returned_at.get(id(conn))
    if last is not None and _time.monotonic() - last < IDLE_PING_SECONDS:
        return True
    try:
        cur = conn.cursor()
        cur.execute("SELECT 1")
        cur.fetchone()
        cur.close()
        conn.rollback()
        return True
    except (psycopg2.OperationalError, psycopg2.InterfaceError) as e:
        logger.warning(f"Discarding a dead pooled connection: {str(e).strip()[:120]}")
        return False


def release(conn, discard: bool = False) -> None:
    """Give a connection back to the pool. A closed or broken one is discarded, but it is ALWAYS
    handed back: psycopg2 counts a connection as in use until putconn, so skipping it for a dead
    connection used to leak one of the 20 slots for good (and end in "server busy" 503s)."""
    import time as _time
    if conn is None or connection_pool is None:
        return
    discard = discard or bool(conn.closed)
    _returned_at.pop(id(conn), None)
    try:
        connection_pool.putconn(conn, close=discard)
    except pool.PoolError as e:
        logger.warning(f"putconn refused: {e}")
        return
    if not discard:
        _returned_at[id(conn)] = _time.monotonic()


def getconn_waiting(timeout: float = None):
    """Take a pooled connection, waiting for one to be released instead of failing at once.

    psycopg2's pool raises PoolError the instant all connections are busy; the web server
    runs more request threads than the pool holds, so a burst of requests used to end in
    random HTTP 500s. Now a request waits (short back-off) and, if the database stays
    saturated, gets a clear 503 asking to retry."""
    import time as _time
    deadline = _time.monotonic() + (POOL_WAIT_SECONDS if timeout is None else timeout)
    pause = 0.02
    dead = 0
    while True:
        try:
            conn = connection_pool.getconn()
        except pool.PoolError:
            conn = None
        if conn is not None:
            if _alive(conn):
                return conn
            release(conn, discard=True)
            dead += 1
            if dead >= _MAX_DEAD_CONNECTIONS:
                raise HTTPException(503, "Base de données indisponible : réessayez dans quelques secondes",
                                    headers={"Retry-After": "5"})
            continue        # take (or open) another connection right away
        else:
            if _time.monotonic() >= deadline:
                logger.warning("Connection pool exhausted for %.0fs: answering 503", POOL_WAIT_SECONDS)
                raise HTTPException(503, "Serveur très sollicité : réessayez dans quelques secondes",
                                    headers={"Retry-After": "5"})
            _time.sleep(pause)
            pause = min(pause * 2, 0.25)


def get_db():
    """
    FastAPI dependency — yields a database connection
    Handles connection pooling and cleanup automatically
    Gracefully handles SSL timeouts and closed connections
    """
    if connection_pool is None:
        init_postgres()
    
    conn = getconn_waiting()
    timeout_ms = _set_statement_timeout(conn)
    try:
        yield conn
        # Try to commit if connection is still alive
        if conn and not conn.closed:
            conn.commit()
    except Exception as e:
        if isinstance(e, HTTPException) and e.status_code < 500:
            # A 4xx raised by a route (wrong PIN, not found, rate limit) is a client error, not a DB fault.
            logger.info(f"Request ended with HTTP {e.status_code}: {e.detail}")
        else:
            logger.error(f"❌ Database error: {e}")
        # Only try to rollback if connection is still open
        if conn and not conn.closed:
            try:
                conn.rollback()
            except (psycopg2.InterfaceError, psycopg2.OperationalError) as rollback_err:
                logger.error(f"❌ Rollback error (connection already closed): {rollback_err}")
        raise
    finally:
        if conn is not None and conn.closed:
            logger.warning("⚠️ Connection closed unexpectedly, discarding from pool")
        if timeout_ms:
            _reset_statement_timeout(conn)
        release(conn)


def _statement_timeout_ms() -> int:
    try:
        from request_context import statement_timeout_var
        return int(statement_timeout_var.get() or 0)
    except Exception:
        return 0


def _session_set(conn, sql: str) -> bool:
    """Run one SET/RESET outside any transaction (autocommit), so a later rollback cannot undo it."""
    try:
        conn.rollback()
        conn.autocommit = True
        try:
            cur = conn.cursor()
            cur.execute(sql)
            cur.close()
        finally:
            conn.autocommit = False
        return True
    except Exception as e:
        logger.warning("could not run %r: %s", sql, e)
        return False


def _set_statement_timeout(conn) -> int:
    """Heavy read-only endpoints (analytics) cut their SQL after N ms. Returns the value applied, or 0."""
    ms = _statement_timeout_ms()
    if ms and _session_set(conn, f"SET statement_timeout = {ms}"):
        return ms
    return 0


def _reset_statement_timeout(conn) -> None:
    """A pooled connection must never keep a per-request timeout; one that cannot be reset is dropped."""
    if conn is None or conn.closed:
        return
    if not _session_set(conn, "RESET statement_timeout"):
        try:
            conn.close()
        except Exception:
            pass

# ════════════════════════════════════════════════════════════
# QUERY HELPERS (Named as used in routes)
# ════════════════════════════════════════════════════════════

def q(db, query: str, params: Tuple = None, fetch_one: bool = False):
    """
    Execute SELECT query (named 'q' to match routes)
    
    Args:
        db: Database connection
        query: SQL query with %s placeholders
        params: Query parameters (tuple)
        fetch_one: Return one row or all rows
    
    Returns:
        Dict or List[Dict]
    """
    def _run(conn):
        cursor = conn.cursor(cursor_factory=extras.RealDictCursor)
        if params:
            cursor.execute(query, params)
        else:
            cursor.execute(query)
        return cursor.fetchone() if fetch_one else cursor.fetchall()

    if id(db) in _TX_CONNECTIONS:
        return _in_savepoint(db, _run)

    try:
        return _run(db)
    except Error as e:
        msg = str(e).lower()
        is_transient_ssl = 'ssl connection has been closed unexpectedly' in msg or 'connection already closed' in msg
        logger.error(f"❌ Query error: {e}")
        if not is_transient_ssl or connection_pool is None:
            # A failed SELECT aborts the transaction in PostgreSQL. Roll it back so
            # this connection isn't returned to the pool poisoned (otherwise the
            # NEXT request fails with InFailedSqlTransaction). Mirrors exe().
            if db and not db.closed:
                try:
                    db.rollback()
                except (psycopg2.InterfaceError, psycopg2.OperationalError):
                    pass
            raise

        logger.warning("⚠️ Retrying query once with a fresh pooled connection")
        retry_conn = None
        try:
            retry_conn = getconn_waiting(5)
            result = _run(retry_conn)
            if retry_conn and not retry_conn.closed:
                retry_conn.commit()
            return result
        finally:
            release(retry_conn)

_TX_CONNECTIONS: set = set()


def in_transaction(db) -> bool:
    """True while ``db`` is inside a ``transaction()`` block."""
    return id(db) in _TX_CONNECTIONS


def _in_savepoint(db, fn):
    """Run fn(db) inside a SAVEPOINT. If it fails only that statement is undone
    (so a caller that catches the error can carry on) and the error is re-raised.
    Never retries on another connection, which would break atomicity."""
    cur = db.cursor()
    cur.execute("SAVEPOINT sofem_sp")
    try:
        result = fn(db)
        cur.execute("RELEASE SAVEPOINT sofem_sp")
        return result
    except Error as e:
        logger.error(f"❌ SQL error (in transaction): {e}")
        try:
            cur.execute("ROLLBACK TO SAVEPOINT sofem_sp")
        except Error:
            pass
        raise


@contextmanager
def transaction(db):
    """Run several q()/exe() calls atomically.

    exe() normally commits after every statement. Inside ``with transaction(db):``
    commits are deferred; everything is committed on success and rolled back if
    any exception escapes the block.

        with transaction(db):
            exe(db, "UPDATE stock ...")
            exe(db, "INSERT INTO mouvements ...")
    """
    key = id(db)
    if key in _TX_CONNECTIONS:
        # Nested: join the outer transaction inside a savepoint, so a failure here
        # undoes only this block and the caller may catch it and carry on.
        cur = db.cursor()
        cur.execute("SAVEPOINT sofem_tx_sp")
        try:
            yield db
        except BaseException:
            try:
                cur.execute("ROLLBACK TO SAVEPOINT sofem_tx_sp")
            except Exception:
                pass
            raise
        cur.execute("RELEASE SAVEPOINT sofem_tx_sp")
        return
    _TX_CONNECTIONS.add(key)
    try:
        yield db
        db.commit()
    except BaseException:
        if db and not db.closed:
            try:
                db.rollback()
            except (psycopg2.InterfaceError, psycopg2.OperationalError):
                pass
        raise
    finally:
        _TX_CONNECTIONS.discard(key)


class _PreviewDone(Exception):
    def __init__(self, value):
        super().__init__("preview")
        self.value = value


def preview_rollback(db, fn):
    """Run ``fn()`` in a transaction that is ALWAYS rolled back and return its result.

    Used for "Aperçu PDF" of a document that is not saved yet: the normal create
    code inserts the rows, the normal PDF code renders them, and nothing is kept
    (numbers, stock, audit rows are all undone)."""
    if id(db) in _TX_CONNECTIONS:
        raise RuntimeError("preview_rollback cannot run inside another transaction")
    try:
        with transaction(db):
            raise _PreviewDone(fn())
    except _PreviewDone as done:
        value = done.value
        headers = getattr(value, "headers", None)
        if headers is not None and "content-disposition" in headers:
            # The generated filename carries the preview number ("APERÇU"): keep headers ASCII.
            headers["content-disposition"] = 'inline; filename="apercu.pdf"'
        return value


def atomic(fn):
    """Decorator: run a whole route function in transaction(). Place it directly
    above ``def`` (under @router/log decorators). Needs a ``db`` or ``conn`` param,
    passed either by keyword (FastAPI) or positionally (direct Python calls)."""
    sig = inspect.signature(fn)

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        bound = sig.bind_partial(*args, **kwargs).arguments
        conn = bound.get("db")
        if conn is None:
            conn = bound.get("conn")
        if conn is None:
            raise RuntimeError(f"@atomic on {fn.__name__}: no db/conn argument")
        with transaction(conn):
            return fn(*args, **kwargs)
    return wrapper


def exe(db, query: str, params: Tuple = None):
    """
    Execute INSERT/UPDATE/DELETE query (named 'exe' to match routes)
    Returns number of affected rows
    Handles closed connections gracefully
    """
    def _run(conn):
        cursor = conn.cursor()
        if params:
            cursor.execute(query, params)
        else:
            cursor.execute(query)
        affected = cursor.rowcount
        if conn and not conn.closed and id(conn) not in _TX_CONNECTIONS:
            conn.commit()
        return affected

    if id(db) in _TX_CONNECTIONS:
        return _in_savepoint(db, _run)

    try:
        return _run(db)
    except Error as e:
        if db and not db.closed:
            try:
                db.rollback()
            except (psycopg2.InterfaceError, psycopg2.OperationalError):
                pass  # Connection already closed

        msg = str(e).lower()
        is_transient_ssl = 'ssl connection has been closed unexpectedly' in msg or 'connection already closed' in msg
        logger.error(f"❌ Execute error: {e}")
        if not is_transient_ssl or connection_pool is None:
            raise

        logger.warning("⚠️ Retrying execute once with a fresh pooled connection")
        retry_conn = None
        try:
            retry_conn = getconn_waiting(5)
            return _run(retry_conn)
        finally:
            release(retry_conn)

def exe_id(db, query: str, params: Tuple = None) -> int:
    """INSERT and return the NEW ROW'S id (exe() returns the affected-row count,
    which is always 1 for a single insert, never the id). Appends RETURNING id."""
    sql = query.rstrip().rstrip(";")
    if "returning" not in sql.lower():
        sql += " RETURNING id"
    row = q(db, sql, params, fetch_one=True)
    if id(db) not in _TX_CONNECTIONS and db and not db.closed:
        db.commit()
    return row["id"] if row else None


def exe_raw(db, query: str, params: Tuple = None):
    """
    Execute INSERT/UPDATE/DELETE WITHOUT committing
    Use inside an explicit transaction (begin/commit/rollback)
    Returns lastrowid
    """
    try:
        cursor = db.cursor()
        if params:
            cursor.execute(query, params)
        else:
            cursor.execute(query)
        return cursor.lastrowid
    except Error as e:
        logger.error(f"❌ Execute error: {e}")
        raise

def begin(db):
    """Start transaction"""
    db.autocommit = False

def commit(db):
    """Commit transaction"""
    db.commit()

def rollback(db):
    """Rollback transaction"""
    db.rollback()

# ════════════════════════════════════════════════════════════
# UTILITY FUNCTIONS
# ════════════════════════════════════════════════════════════

def serialize(row_list: List[Dict]) -> List[Dict]:
    """
    Convert psycopg2 query results to JSON-serializable format
    Handles datetime, date, and Decimal types
    """
    def _normalize(value):
        if value is None:
            return None
        if isinstance(value, (datetime, date)):
            return value.isoformat()
        if isinstance(value, (Decimal, float)) and not math.isfinite(value):
            # NaN/Infinity cannot be encoded as JSON: one such row used to make the
            # whole list endpoint return 500. Show it as empty instead.
            return None
        if isinstance(value, Mapping):
            return {key: _normalize(item) for key, item in value.items()}
        if isinstance(value, (list, tuple, set)):
            return [_normalize(item) for item in value]
        if hasattr(value, '__dict__'):
            return str(value)
        return value

    if row_list is None:
        return None

    if isinstance(row_list, Mapping):
        return _normalize(row_list)

    if isinstance(row_list, (list, tuple, set)):
        return [_normalize(row) for row in row_list]

    return _normalize(row_list)

def _next_in_series(cursor, prefix: str, year: int, floor: int) -> int:
    """Never hand out a number twice, even after the last document was deleted:
    max(floor, last given + 1), recorded in doc_sequences. Caller holds the series lock."""
    cursor.execute("SAVEPOINT doc_seq")
    try:
        cursor.execute("""
            INSERT INTO doc_sequences (prefix, annee, dernier) VALUES (%s, %s, %s)
            ON CONFLICT (prefix, annee) DO UPDATE
              SET dernier = GREATEST(doc_sequences.dernier + 1, EXCLUDED.dernier)
            RETURNING dernier
        """, (prefix, year, int(floor)))
        seq = cursor.fetchone()[0]
        cursor.execute("RELEASE SAVEPOINT doc_seq")
        return int(seq)
    except Exception as e:   # table not migrated yet: keep the previous behaviour
        cursor.execute("ROLLBACK TO SAVEPOINT doc_seq")
        logger.warning(f"doc_sequences unavailable ({e}); using MAX+1")
        return int(floor)


def _lock_series(cursor, prefix: str, year: int) -> None:
    """Serialise the numbering of one series (prefix + year) until the caller's transaction ends.

    The wait is BOUNDED (NUMBERING_LOCK_TIMEOUT, default 10 s): if another transaction sits on the lock, or two
    transactions take two series in opposite orders, the caller gets a clear error (503 / 409) instead of
    hanging for ever. lock_timeout is raised only for this wait and put back right after."""
    cursor.execute("SELECT current_setting('lock_timeout')")
    row = cursor.fetchone()
    previous = row[0] if isinstance(row, (tuple, list)) else list(row.values())[0]
    cursor.execute("SELECT set_config('lock_timeout', %s, true)", (os.environ.get("NUMBERING_LOCK_TIMEOUT", "10s"),))
    cursor.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"numero:{prefix}:{year}",))
    cursor.execute("SELECT set_config('lock_timeout', %s, true)", (previous,))


def temp_numero(prefix: str, db) -> str:
    """
    Generate atomic temporary document number.
    Format: PREFIX-YYYY-NNN
    Uses a lock to ensure no race conditions.
    """
    cursor = db.cursor()
    year = datetime.now().year
    pattern = f"{prefix}-{year}-%"
    
    try:
        # Transaction-scoped advisory lock keyed on a *stable* server-side hash
        # (Python's hash() is randomized per process). Released automatically at
        # the caller's next commit/rollback, so it is never leaked into the pool.
        _lock_series(cursor, prefix, year)

        # Last numeric part (NNN of PREFIX-YYYY-NNN) across every numbered document table
        query = """
        SELECT COALESCE(MAX(CAST(SPLIT_PART(numero, '-', 3) AS INTEGER)), 0) + 1 as next_num
        FROM (
            SELECT numero FROM demandes_achat WHERE numero LIKE %s
            UNION ALL SELECT numero FROM bons_commande WHERE numero LIKE %s
            UNION ALL SELECT numero FROM bons_reception WHERE numero LIKE %s
            UNION ALL SELECT numero FROM factures_achat WHERE numero LIKE %s
            UNION ALL SELECT numero FROM bons_livraison WHERE numero LIKE %s
            UNION ALL SELECT numero FROM ordres_fabrication WHERE numero LIKE %s
            UNION ALL SELECT numero FROM devis WHERE numero LIKE %s
            UNION ALL SELECT numero FROM commandes_client WHERE numero LIKE %s
            UNION ALL SELECT numero FROM factures WHERE numero LIKE %s
        ) combined_docs
        """
        cursor.execute(query, (pattern,) * 9)
        result = cursor.fetchone()
        seq = result[0] if result else 1
        seq = _next_in_series(cursor, prefix, year, seq)
        return f"{prefix}-{year}-{seq:03d}"
    except Exception as e:
        logger.error(f"Error generating temp_numero for {prefix}: {e}")
        # Never invent a colliding number: surface the failure instead.
        if id(db) not in _TX_CONNECTIONS:
            try:
                db.rollback()
            except Exception:
                pass
        raise

def invoice_numero(db, day, prefix: str = "FAC") -> str:
    """Number for a sales invoice dated ``day``: PREFIX-YYYY-NNN where YYYY is the
    year of the INVOICE DATE (not of today), so an invoice dated 31/12/2026 but typed
    on 02/01/2027 is numbered in the 2026 series.

    Tunisian rules (and any tax audit) expect one continuous, chronological series per
    year: a number never dated before the previous one. A date earlier than the latest
    invoice of the same series is refused (HTTP 409) instead of breaking the order.
    Serialised with a transaction-scoped advisory lock (same key as temp_numero)."""
    from fastapi import HTTPException as _HTTPException
    if day is None:
        day = date.today()
    if isinstance(day, str):
        day = date.fromisoformat(day[:10])
    if isinstance(day, datetime):
        day = day.date()
    year = day.year
    cursor = db.cursor()
    _lock_series(cursor, prefix, year)
    cursor.execute(
        """SELECT numero, date_facture FROM factures
           WHERE numero ~ %s ORDER BY date_facture DESC, id DESC LIMIT 1""",
        (f"^{prefix}-{year}-[0-9]+$",))
    last = cursor.fetchone()
    if last:
        last_num, last_day = (last[0], last[1]) if isinstance(last, (tuple, list)) else (last["numero"], last["date_facture"])
        if last_day and day < last_day:
            raise _HTTPException(409, (
                f"Date de facture {day.strftime('%d/%m/%Y')} antérieure à la dernière facture "
                f"{last_num} du {last_day.strftime('%d/%m/%Y')} : la numérotation doit rester "
                f"chronologique. Choisissez une date au {last_day.strftime('%d/%m/%Y')} ou après."))
    cursor.execute(
        """SELECT COALESCE(MAX(CAST(SPLIT_PART(numero, '-', 3) AS INTEGER)), 0) + 1
           FROM factures WHERE numero ~ %s""", (f"^{prefix}-{year}-[0-9]+$",))
    row = cursor.fetchone()
    seq = (row[0] if isinstance(row, (tuple, list)) else list(row.values())[0]) or 1
    return f"{prefix}-{year}-{int(seq):03d}"


def get_next_id(db, table: str) -> int:
    """
    Get the NEXT expected ID for a table.
    Finds MAX(id) and returns max + 1.
    
    This is what the database WILL assign to the next INSERT.
    Use for validation, logging, or pre-allocation checks.
    
    Args:
        db: Database connection
        table: Table name
    
    Returns:
        Next expected ID (MAX(id) + 1)
    """
    try:
        result = q(db, f"SELECT COALESCE(MAX(id), 0) + 1 as next_id FROM {table}", fetch_one=True)
        next_id = result.get("next_id", 1) if result else 1
        logger.debug(f"Next ID for {table}: {next_id} (current max+1)")
        return next_id
    except Exception as e:
        logger.warning(f"Could not get next ID for {table}: {e}")
        return 1

def validate_and_get_id(db, table: str, expected_id: int) -> int:
    """
    Validate that a newly inserted ID matches the expected sequential value.
    Ensures IDs are always sequential (no gaps) by checking MAX(id) before and after.
    
    Args:
        db: Database connection
        table: Table name
        expected_id: The ID returned from RETURNING id (SHOULD be max+1)
    
    Returns:
        The validated ID, or raises exception if validation fails
    
    Pattern:
    1. Before insert: max_id_before = MAX(id)
    2. After insert: expected = max_id_before + 1
    3. Verify: actual_id == expected
    """
    try:
        # Get current max ID to verify sequencing
        max_result = q(db, f"SELECT MAX(id) as max_id FROM {table}", fetch_one=True)
        max_id = max_result.get("max_id", 0) if max_result else 0
        
        # The newly inserted ID should be exactly max_id + 1
        expected_next = max_id + 1 if max_id > 0 else 1
        
        if expected_id != expected_next and expected_id is not None:
            logger.warning(f"⚠️  ID sequence gap in {table}: expected {expected_next}, got {expected_id}")
        elif expected_id is None:
            raise ValueError(f"Invalid ID retrieved from {table} insert: None")
        else:
            logger.info(f"✓ ID {expected_id} sequentially allocated to {table}")
        
        return expected_id
    except Exception as e:
        logger.error(f"Error validating ID for {table}: {e}")
        raise

def finalize_number(db, table: str, column: str, doc_id: int, prefix: str, year: int) -> str:
    """
    Finalize document number (update from temp to final).
    Temp numbers are already formatted by temp_numero() as PREFIX-YYYY-NNN.
    This just returns the numero already stored in the table.
    Also validates the ID is sequential.
    """
    # Validate ID sequencing
    validate_and_get_id(db, table, doc_id)
    
    # Fetch the number that was inserted with temp_numero()
    result = q(db, f"SELECT {column} FROM {table} WHERE id=%s", (doc_id,), fetch_one=True)
    if result and result.get(column):
        return result[column]
    return f"{prefix}-{year}-001"  # Fallback

def cancel_document(db, table: str, doc_id: int, reason: str = "") -> str:
    """
    Soft-delete document (mark as CANCELLED).
    Returns the document number for reference.
    """
    # Map table names to their numero column names
    numero_columns = {
        "ordres_fabrication": "numero",
        "ordres_marche": "numero",
        "notes_credit": "numero",
        "bons_reception": "numero",
        "ordres_maintenance": "om_numero",  # Maintenance uses om_numero
        "non_conformites": "numero",
        "fiches_controle": "numero"
    }
    
    numero_col = numero_columns.get(table, "numero")  # Default to "numero" if table not in map
    
    try:
        doc = q(db, f"SELECT id, {numero_col} FROM {table} WHERE id=%s", (doc_id,), fetch_one=True)
        numero = doc.get(numero_col, f"{table}#{doc_id}") if doc else f"{table}#{doc_id}"
    except Exception as e:
        # If column doesn't exist, use fallback
        logger.warning(f"[cancel_document] column {numero_col} not found in {table}: {e}")
        numero = f"{table}#{doc_id}"
    
    # Mark as cancelled
    query = f"UPDATE {table} SET statut = %s, notes = %s WHERE id = %s"
    exe(db, query, ("CANCELLED", reason, doc_id))
    # (the old call put this whole sentence into the 50-char action_type column, so the
    # insert failed silently and cancellations were never audited)
    log_activity(db, action="CANCEL", entity_type=table[:50], entity_id=doc_id,
                 entity_numero=str(numero)[:100] if numero else None, reason=reason,
                 changes_summary=f"Document {table} #{doc_id} cancelled: {reason}")

    return numero

def log_id_allocation(db, doc_type: str, doc_id: int, doc_numero: str, action: str = "ALLOCATED", user_id: int = None, reason: str = None):
    """
    Log all ID allocations for audit trail & traceability.
    Ensures no ID is ever reused and all allocations are tracked.
    
    Args:
        db: Database connection
        doc_type: Document type (OF, DA, BC, BR, FA, BL)
        doc_id: The allocated ID
        doc_numero: Document number (e.g., OF-2026-001)
        action: ALLOCATED, CANCELED, COMPLETED
        user_id: User who allocated the ID
        reason: Reason for allocation/cancellation
    """
    try:
        exe(db, """
            INSERT INTO id_allocation_audit 
              (document_type, document_id, document_numero, action, user_id, reason)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (doc_type, doc_id, doc_numero, action, user_id, reason))
    except Exception as e:
        logger.warning(f"Could not log ID allocation: {e}")

def soft_delete(db, table: str, record_id: int, reason: str = "", **kwargs):
    """
    Soft delete: mark as inactive/deleted instead of removing
    Never physically deletes for audit trail

    Accepts extra keyword args for richer audit logging (user_id, user_nom,
    entity_type, entity_numero, etc.) and will include them in the
    structured `log_activity` call when provided.
    """
    # Try 'actif', 'statut', or 'is_deleted' columns
    columns_to_try = ['actif', 'statut', 'is_deleted']

    for col in columns_to_try:
        try:
            if col == 'is_deleted':
                query = f"UPDATE {table} SET {col} = TRUE WHERE id = %s"
            elif col == 'actif':
                query = f"UPDATE {table} SET {col} = FALSE WHERE id = %s"
            elif col == 'statut':
                query = f"UPDATE {table} SET {col} = 'DELETED' WHERE id = %s"

            exe(db, query, (record_id,))

            # Build structured audit log parameters
            log_kwargs = {
                'action': kwargs.get('action', 'DELETE'),
                'entity_type': kwargs.get('entity_type', table.upper()),
                'entity_id': record_id,
                'entity_numero': kwargs.get('entity_numero'),
                'user_id': kwargs.get('user_id'),
                'user_nom': kwargs.get('user_nom'),
                'user_email': kwargs.get('user_email'),
                'user_role': kwargs.get('user_role'),
                'ip_address': kwargs.get('ip_address'),
                'old_value': kwargs.get('old_value'),
                'new_value': kwargs.get('new_value'),
                'changes_summary': kwargs.get('changes_summary', f"{table} #{record_id} soft-deleted"),
                'reason': reason or kwargs.get('reason')
            }

            # Call log_activity with structured args
            try:
                log_activity(db, **log_kwargs)
            except Exception:
                # Fallback to simple legacy logging so soft_delete is resilient
                try:
                    log_activity(db, f"Soft deleted {table} #{record_id}: {reason}", record_id)
                except Exception:
                    logger.exception("Failed to write soft_delete audit log")

            return True
        except Exception:
            continue

    logger.warning(f"Could not soft-delete {table} #{record_id} - no deletion column found")
    return False

def log_activity(db, action: str = None, entity_type: str = None, entity_id: int = None,
                 entity_numero: str = None, user_id: int = None, user_nom: str = None,
                 user_role: str = None, user_email: str = None, ip_address: str = None,
                 old_value: Dict = None, new_value: Dict = None, changes_summary: str = None,
                 reason: str = None, application_module: str = None, user_agent: str = None,
                 detail: Any = None):
    """
    ISO 9001 Compliant Activity Logging
    Records: WHO, WHEN, WHAT, WHERE, WHY
    
    Supports both legacy and new signature for backward compatibility
    Legacy: log_activity(db, action, entity_id, entity_type)
    ISO 9001: log_activity(db, action=..., entity_type=..., user_id=..., old_value=..., etc.)
    """
    try:
        # Backward compatibility: some routes pass `detail=` instead of `changes_summary=`.
        if not changes_summary and detail is not None:
            if isinstance(detail, (dict, list)):
                changes_summary = json.dumps(detail, ensure_ascii=False)
            else:
                changes_summary = str(detail)

        # Generate meaningful summary if not provided
        if not changes_summary:
            if action in ('UPDATE', 'MODIFY'):
                # Analyze what changed for UPDATE operations
                changes = []
                if old_value and new_value:
                    for key in new_value:
                        old_val = old_value.get(key)
                        new_val = new_value.get(key)
                        if old_val != new_val:
                            changes.append(f"{key}: {old_val} → {new_val}")
                if changes:
                    changes_summary = '; '.join(changes[:3])  # First 3 changes
                    if len(changes) > 3:
                        changes_summary += f" (+{len(changes)-3} more)"
                else:
                    changes_summary = f"{entity_type} modified"
            elif action in ('CREATE', 'INSERT'):
                changes_summary = f"{entity_type} created"
            elif action in ('DELETE', 'REMOVE'):
                changes_summary = f"{entity_type} deleted"
            elif action == 'APPROVED':
                changes_summary = f"{entity_type} approved"
            elif action == 'REJECTED':
                changes_summary = f"{entity_type} rejected"
            elif action == 'STATUS_CHANGED':
                if old_value and new_value:
                    old_status = old_value.get('statut') or old_value.get('status') or '?'
                    new_status = new_value.get('statut') or new_value.get('status') or '?'
                    changes_summary = f"Status: {old_status} → {new_status}"
                else:
                    changes_summary = "Status changed"
            elif action == 'STOCK_MOVEMENT':
                changes_summary = "Stock adjustment"
            else:
                changes_summary = f"{action} on {entity_type}"
        
        # Insert into ISO 9001 audit_log table
        query = """
        INSERT INTO audit_log 
        (action_type, entity_type, entity_id, entity_numero, 
         user_id, user_nom, user_email, user_role,
         ip_address, application_module, user_agent,
         old_value, new_value, changes_summary, reason,
         timestamp_utc, date_local)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), CURRENT_DATE)
        """
        
        # Convert dicts to JSON strings
        old_val_json = json.dumps(old_value, default=str) if old_value else None
        new_val_json = json.dumps(new_value, default=str) if new_value else None
        
        exe(db, query, (
            action or 'UNKNOWN',
            entity_type or 'DOCUMENT',
            entity_id,
            entity_numero,
            user_id,
            user_nom,
            user_email,
            user_role,
            ip_address,
            application_module,
            user_agent,
            old_val_json,
            new_val_json,
            changes_summary,
            reason
        ))
        
        logger.info(f"✅ Audit log: {action} on {entity_type}#{entity_id} by {user_nom} — {changes_summary}")
        
    except Exception as e:
        logger.warning(f"⚠️ Could not log activity: {e}")
        # Always fall back to application log so audit is not lost
        logger.info(f"Activity: {action} | Entity: {entity_type}#{entity_id} | User: {user_nom}")


def log_change(db, user: Dict, entity_type: str, entity_id: int, entity_numero: str = None,
               before: Dict = None, after: Dict = None, action: str = "UPDATE",
               module: str = None, request=None, reason: str = None):
    """Change-document helper: record a field-level before/after on an UPDATE.

    Thin convenience wrapper over log_activity that pulls the user identity from
    a user dict and only keeps fields that actually changed, so the audit trail
    captures real deltas (old → new) viewable per entity. Use from any update
    endpoint: read the row before, mutate, then call this with both snapshots.
    """
    user = user or {}
    before = before or {}
    after = after or {}
    # Restrict to keys present in `after` whose value actually differs.
    changed = {k: after[k] for k in after if before.get(k) != after[k]}
    if not changed and action == "UPDATE":
        return  # nothing meaningful changed — don't spam the audit log
    old_subset = {k: before.get(k) for k in changed}
    ip = None
    try:
        ip = request.client.host if request and request.client else None
    except Exception:
        ip = None
    log_activity(
        db, action=action, entity_type=entity_type, entity_id=entity_id,
        entity_numero=entity_numero, user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip() or user.get("nom"),
        user_role=user.get("role"), user_email=user.get("email"),
        old_value=old_subset or None, new_value=changed or None,
        application_module=module, reason=reason, ip_address=ip,
    )


def log_price_change(db, entity_type: str, entity_id: int, entity_code: str, entity_nom: str,
                    price_ancien: float, price_nouveau: float, 
                    user_id: int, user_nom: str, reason: str = None):
    """
    Log a price change with full traceability for cost integrity
    
    Args:
        entity_type: 'MATERIAU' or 'PRODUIT'
        entity_id: Product/Material ID
        price_ancien: Old price
        price_nouveau: New price
        user_id: User making the change
        reason: Why the price changed
    """
    try:
        # Calculate impact
        difference = price_nouveau - price_ancien
        percentage = (difference / price_ancien * 100) if price_ancien > 0 else 0
        
        query = """
        INSERT INTO price_history
        (entity_type, entity_id, entity_code, entity_nom,
         price_ancien, price_nouveau, 
         changed_by_user_id, changed_by_nom, reason_change,
         date_changement, timestamp_changement)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, CURRENT_DATE, NOW())
        """
        
        exe(db, query, (
            entity_type, entity_id, entity_code, entity_nom,
            price_ancien, price_nouveau,
            user_id, user_nom, reason
        ))
        
        logger.info(f"✅ Price change logged: {entity_type} {entity_code} {price_ancien}→{price_nouveau} ({percentage:+.1f}%) by {user_nom}")
        
    except Exception as e:
        logger.error(f"❌ Price history logging failed: {e}")
        raise

def create_document_snapshot(db, document_type: str, document_id: int, document_numero: str,
                            user_id: int, user_nom: str, 
                            products_snapshot: Dict = None,
                            materials_snapshot: Dict = None,
                            labor_rates_snapshot: Dict = None,
                            snapshot_json: Dict = None) -> int:
    """
    Create an immutable snapshot of prices and rates at document creation time
    Returns snapshot_id for reference
    
    This prevents price changes from affecting historical documents
    """
    try:
        query = """
        INSERT INTO document_snapshot_registry
        (document_type, document_id, document_numero,
         snapshot_created_at, snapshot_created_by_id, snapshot_created_by_nom,
         products_snapshot, materials_snapshot, labor_rates_snapshot,
         snapshot_json, is_locked)
        VALUES (%s, %s, %s, NOW(), %s, %s, %s, %s, %s, %s, TRUE)
        RETURNING id
        """
        
        products_json = json.dumps(products_snapshot) if products_snapshot else None
        materials_json = json.dumps(materials_snapshot) if materials_snapshot else None
        labor_json = json.dumps(labor_rates_snapshot) if labor_rates_snapshot else None
        snapshot_json_str = json.dumps(snapshot_json) if snapshot_json else None
        
        cursor = db.cursor()
        cursor.execute(query, (
            document_type, document_id, document_numero,
            user_id, user_nom,
            products_json, materials_json, labor_json,
            snapshot_json_str
        ))
        
        result = cursor.fetchone()
        snapshot_id = result[0] if result else None
        if id(db) not in _TX_CONNECTIONS:
            db.commit()
        
        logger.info(f"✅ Document snapshot created: {document_type}#{document_id} (snapshot_id={snapshot_id})")
        return snapshot_id
        
    except Exception as e:
        logger.error(f"❌ Snapshot creation failed: {e}")
        raise

def get_price_at_date(db, entity_type: str, entity_id: int, reference_date: date) -> float:
    """
    Get the price of a product/material as it was on a specific date
    Used to ensure old documents reference correct historical prices
    """
    try:
        query = """
        SELECT price_ancien
        FROM price_history
        WHERE entity_type = %s 
        AND entity_id = %s
        AND date_changement >= %s
        ORDER BY date_changement ASC
        LIMIT 1
        """
        
        result = q(db, query, (entity_type, entity_id, reference_date), fetch_one=True)
        if result:
            return float(result['price_ancien'])
        
        # Fallback: get current price
        if entity_type == 'PRODUIT':
            prod = q(db, "SELECT prix_vente_ht FROM produits WHERE id=%s", (entity_id,), fetch_one=True)
            return float(prod['prix_vente_ht']) if prod else 0
        elif entity_type == 'MATERIAU':
            mat = q(db, "SELECT prix_unitaire FROM materiaux WHERE id=%s", (entity_id,), fetch_one=True)
            return float(mat['prix_unitaire']) if mat else 0
            
    except Exception as e:
        logger.warning(f"⚠️ Could not get price at date: {e}")
        return 0

def lock_document(db, document_type: str, document_id: int, 
                 user_id: int, user_nom: str):
    """
    Lock a document to prevent price changes from affecting it
    Once locked, prices cannot be changed retroactively
    """
    try:
        table_map = {
            'FACTURE': 'factures_achat',
            'OF': 'ordres_fabrication',
            'FICHE': 'ordres_fabrication'
        }
        
        table = table_map.get(document_type, None)
        if not table:
            raise ValueError(f"Unknown document type: {document_type}")
        
        query = f"""
        UPDATE {table}
        SET is_locked = TRUE, locked_at = NOW(), locked_by_user_id = %s
        WHERE id = %s
        """
        
        exe(db, query, (user_id, document_id))
        
        log_activity(
            db,
            action='DOCUMENT_LOCKED',
            entity_type=document_type,
            entity_id=document_id,
            user_id=user_id,
            user_nom=user_nom,
            reason='Price immutability lock'
        )
        
        logger.info(f"✅ Document locked: {document_type}#{document_id}")
        
    except Exception as e:
        logger.error(f"❌ Document lock failed: {e}")
        raise

def check_document_locked(db, document_type: str, document_id: int) -> bool:
    """
    Check if a document is locked (immutable)
    Returns True if locked
    """
    try:
        table_map = {
            'FACTURE': 'factures_achat',
            'OF': 'ordres_fabrication'
        }
        
        table = table_map.get(document_type)
        if not table:
            return False
        
        query = f"SELECT is_locked FROM {table} WHERE id = %s"
        result = q(db, query, (document_id,), fetch_one=True)
        
        return result['is_locked'] if result else False
        
    except Exception as e:
        logger.warning(f"⚠️ Could not check lock status: {e}")
        return False

# ════════════════════════════════════════════════════════════
# ANALYTICS QUERIES
# ════════════════════════════════════════════════════════════

def get_margin_stats(db) -> Dict:
    """Get profitability analysis"""
    query = """
    SELECT 
        COUNT(*) as total_ofs,
        ROUND(AVG(marge_brute_pourcentage)::numeric, 2) as avg_margin_pct,
        ROUND(SUM(montant_vente_ttc)::numeric, 2) as total_revenue,
        ROUND(SUM(cost_production_total)::numeric, 2) as total_costs
    FROM of_completed
    WHERE completed_at >= NOW() - INTERVAL '30 days'
    """
    return q(db, query, fetch_one=True)

def get_material_usage(db, material_id: int) -> List[Dict]:
    """Get which products use a material"""
    query = """
    SELECT 
        p.id, p.code, p.nom,
        b.quantite_par_unite,
        COUNT(DISTINCT of.id) as usage_count
    FROM bom b
    JOIN produits p ON b.produit_id = p.id
    LEFT JOIN of_bom ofb ON b.produit_id = ofb.produit_id
    LEFT JOIN ordres_fabrication of ON ofb.of_id = of.id
    WHERE b.materiau_id = %s
    GROUP BY p.id, p.code, p.nom, b.quantite_par_unite
    """
    return serialize(q(db, query, (material_id,)))

# ════════════════════════════════════════════════════════════
# INITIALIZATION
# ════════════════════════════════════════════════════════════

if __name__ == "__main__":
    init_postgres()
    logger.info("✅ PostgreSQL driver ready")
