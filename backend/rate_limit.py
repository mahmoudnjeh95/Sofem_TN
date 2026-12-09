"""Login brute-force limiter, shared by every worker through PostgreSQL.

Failures live in the `login_failures` table, so all uvicorn workers and all instances
count against the same budget. (The previous in-memory counters were per process:
N workers weakened the lockout N times.)

Fallback: if a database call fails, or no connection pool exists (unit tests), the same
logic runs on in-process counters (`_failures`). A DB hiccup therefore never locks
everybody out and never crashes login; it only weakens the limit for that call.

Design notes
- Hard lockouts (HTTP 429) apply per client IP and per account only.
- A *global* failure counter never blocks anyone: it only adds a small delay to every
  login attempt while a distributed guessing attack is in progress. A shared hard
  limit would let anyone lock every real user out with a few dozen bad requests.
- A successful login clears only that account's counter and forgives a single IP
  failure, so holding one valid account does not reset the IP counter between guesses.
- Login is currently PIN-only (no username) on the shop-floor UI, so the per-IP bucket
  is the only key there. Many operators can share one IP (factory NAT): keep
  LIMITS["ip"] comfortably above normal typo rates.
"""
import logging
import os
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request

import database_postgres as _dbp

logger = logging.getLogger("sofem-rate-limit")

# "postgres": counters shared by all workers (production default).
# "memory":   counters private to this process (unit tests may force it).
BACKEND = "postgres"

WINDOW_SECONDS = 600
TRUSTED_PROXY_COUNT = int(os.environ.get("TRUSTED_PROXY_COUNT", "1"))  # 0 = ignore X-Forwarded-For
LIMITS = {"ip": 12, "user": 8}
GLOBAL_SLOWDOWN_AFTER = 100      # failures in the window before every login gets delayed
GLOBAL_SLOWDOWN_SECONDS = 1.0

# In-process store: used for BACKEND == "memory" and as the fallback when the DB fails.
_lock = threading.Lock()
_failures: dict[str, deque] = defaultdict(deque)

# Shared store. Buckets use the same key strings as the in-process store
# ("ip:<ip>", "user:<name>", "global").
TABLE_DDL = (
    """CREATE TABLE IF NOT EXISTS login_failures (
           id         bigserial PRIMARY KEY,
           bucket     text NOT NULL,
           created_at timestamptz NOT NULL DEFAULT now()
       )""",
    """CREATE INDEX IF NOT EXISTS login_failures_bucket_created_idx
           ON login_failures (bucket, created_at)""",
)
PRUNE_EVERY_SECONDS = 60         # opportunistic pruning, at most once a minute per process

_schema_lock = threading.Lock()
_schema_ready = False            # DDL ran successfully in this process
_last_prune = 0.0


class _NoPool(Exception):
    """No database pool in this process (unit tests, or before the app started)."""


def client_ip(request: Request | None) -> str:
    if request is None:
        return "unknown"
    # X-Forwarded-For is client-controlled except for the entries appended by OUR
    # proxies. With N trusted proxies (Render = 1) the real client is the N-th
    # entry from the right; anything to its left may be spoofed and is ignored.
    fwd = request.headers.get("x-forwarded-for")
    if fwd and TRUSTED_PROXY_COUNT > 0:
        hops = [h.strip() for h in fwd.split(",") if h.strip()]
        if len(hops) >= TRUSTED_PROXY_COUNT:
            return hops[-TRUSTED_PROXY_COUNT]
    return request.client.host if request.client else "unknown"


def _blocking_keys(ip: str, username: str | None):
    keys = [("ip", f"ip:{ip}")]
    if username:
        keys.append(("user", f"user:{username.lower()}"))
    return keys


def _prune(dq: deque, now: float) -> None:
    while dq and now - dq[0] > WINDOW_SECONDS:
        dq.popleft()


# ════════════════════════════════════════════════════════════
# SHARED STORE (PostgreSQL)
# ════════════════════════════════════════════════════════════

def _ensure_schema(conn) -> None:
    """Create the table and index once per process. Runs in autocommit, outside any transaction."""
    global _schema_ready
    if _schema_ready:
        return
    with _schema_lock:
        if _schema_ready:
            return
        conn.rollback()
        conn.autocommit = True
        try:
            with conn.cursor() as cur:
                for stmt in TABLE_DDL:
                    cur.execute(stmt)
        finally:
            conn.autocommit = False
        _schema_ready = True


def _run(fn):
    """Run fn(cursor) in one short transaction on a pooled connection.

    The connection is always returned to the pool (discarded if it is broken).
    Raises _NoPool when this process has no pool; any other error propagates.
    """
    global _schema_ready, _last_prune
    pool = _dbp.connection_pool
    if pool is None:
        raise _NoPool()
    conn = _dbp.getconn_waiting(5)   # waits for a free connection (503 if the pool stays full)
    discard = False
    try:
        _ensure_schema(conn)
        with conn.cursor() as cur:
            now = time.time()
            if now - _last_prune >= PRUNE_EVERY_SECONDS:
                cur.execute("DELETE FROM login_failures WHERE created_at < now() - make_interval(secs => %s)",
                            (WINDOW_SECONDS,))
                _last_prune = now
            result = fn(cur)
        conn.commit()
        return result
    except Exception as e:
        if getattr(e, "pgcode", None) == "42P01":   # table gone (dropped behind our back): recreate
            _schema_ready = False
        try:
            conn.rollback()
        except Exception:
            discard = True
        raise
    finally:
        _dbp.release(conn, discard=discard)


def _lockout_pg(ip: str, username: str | None):
    """Seconds to answer 429 with, or None when this IP / account may try."""
    keys = _blocking_keys(ip, username)
    buckets = [key for _, key in keys]

    def fn(cur):
        cur.execute(
            "SELECT bucket, count(*), EXTRACT(EPOCH FROM (now() - min(created_at))) "
            "FROM login_failures "
            "WHERE bucket = ANY(%s::text[]) AND created_at > now() - make_interval(secs => %s) "
            "GROUP BY bucket",
            (buckets, WINDOW_SECONDS))
        return {b: (n, float(age)) for b, n, age in cur.fetchall()}

    seen = _run(fn)
    for kind, key in keys:
        if key in seen:
            count, age = seen[key]
            if count >= LIMITS[kind]:
                return int(WINDOW_SECONDS - age) + 1
    return None


def _global_count_pg() -> int:
    def fn(cur):
        cur.execute("SELECT count(*) FROM login_failures "
                    "WHERE bucket = 'global' AND created_at > now() - make_interval(secs => %s)",
                    (WINDOW_SECONDS,))
        return cur.fetchone()[0]
    return _run(fn)


def _record_pg(ip: str, username: str | None) -> None:
    buckets = [key for _, key in _blocking_keys(ip, username)] + ["global"]

    def fn(cur):
        cur.execute("INSERT INTO login_failures (bucket) SELECT unnest(%s::text[])", (buckets,))
    _run(fn)


def _reset_pg(ip: str, username: str | None) -> None:
    def fn(cur):
        if username:
            cur.execute("DELETE FROM login_failures WHERE bucket = %s", (f"user:{username.lower()}",))
        # Forgive exactly ONE IP failure: the oldest one still inside the window.
        cur.execute(
            "DELETE FROM login_failures WHERE id = ("
            "  SELECT id FROM login_failures"
            "  WHERE bucket = %s AND created_at > now() - make_interval(secs => %s)"
            "  ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)",
            (f"ip:{ip}", WINDOW_SECONDS))
    _run(fn)


# ════════════════════════════════════════════════════════════
# IN-PROCESS STORE (fallback / BACKEND == "memory")
# ════════════════════════════════════════════════════════════

def _lockout_mem(ip: str, username: str | None):
    now = time.time()
    with _lock:
        for kind, key in _blocking_keys(ip, username):
            dq = _failures[key]
            _prune(dq, now)
            if len(dq) >= LIMITS[kind]:
                return int(WINDOW_SECONDS - (now - dq[0])) + 1
    return None


def _global_count_mem() -> int:
    now = time.time()
    with _lock:
        dq = _failures["global"]
        _prune(dq, now)
        return len(dq)


def _record_mem(ip: str, username: str | None) -> None:
    now = time.time()
    with _lock:
        for _, key in _blocking_keys(ip, username):
            _failures[key].append(now)
        _failures["global"].append(now)


def _reset_mem(ip: str, username: str | None) -> None:
    with _lock:
        if username:
            _failures.pop(f"user:{username.lower()}", None)
        key = f"ip:{ip}"
        dq = _failures.get(key)
        if dq:
            _prune(dq, time.time())
            if dq:
                dq.popleft()
            if not dq:
                _failures.pop(key, None)


# ════════════════════════════════════════════════════════════
# PUBLIC API (signatures unchanged; routes/auth_routes.py depends on them)
# ════════════════════════════════════════════════════════════

def _call(pg_fn, mem_fn):
    """Use PostgreSQL when BACKEND == "postgres"; otherwise (or on any DB error) use memory."""
    if BACKEND == "postgres":
        try:
            return pg_fn()
        except _NoPool:
            logger.debug("login limiter: no database pool, using in-process counters")
        except Exception as e:
            logger.warning("login limiter: database unavailable (%s: %s); "
                           "using in-process counters for this call", type(e).__name__, e)
    return mem_fn()


def check_login_allowed(ip: str, username: str | None = None) -> None:
    """Raise 429 if this IP or this account has too many recent failures."""
    retry = _call(lambda: _lockout_pg(ip, username), lambda: _lockout_mem(ip, username))
    if retry is not None:
        raise HTTPException(
            429, f"Trop de tentatives. Réessayez dans {max(retry // 60, 1)} min.",
            headers={"Retry-After": str(retry)},
        )


def global_delay_seconds() -> float:
    """Delay to apply to every login while many failures are happening app-wide."""
    count = _call(_global_count_pg, _global_count_mem)
    return GLOBAL_SLOWDOWN_SECONDS if count >= GLOBAL_SLOWDOWN_AFTER else 0.0


def record_login_failure(ip: str, username: str | None = None) -> None:
    _call(lambda: _record_pg(ip, username), lambda: _record_mem(ip, username))


def reset_login_failures(ip: str, username: str | None = None) -> None:
    """After a successful login: clear that account's counter, forgive ONE IP failure."""
    _call(lambda: _reset_pg(ip, username), lambda: _reset_mem(ip, username))


def clear_all_for_tests() -> None:
    """Forget every recorded failure, in this process and in the shared table. Tests only."""
    with _lock:
        _failures.clear()
    if BACKEND == "postgres":
        try:
            _run(lambda cur: cur.execute("DELETE FROM login_failures"))
        except _NoPool:
            pass
