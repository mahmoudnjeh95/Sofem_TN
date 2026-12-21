"""Background jobs on PostgreSQL: enqueue inside the business transaction, run in a worker thread.

* ``enqueue(db, type, payload)`` inserts a row with the CALLER's connection, so inside ``@atomic`` /
  ``transaction()`` the job exists if and only if the business change was committed (a transactional
  outbox: nothing is lost between "saved" and "queued", and nothing is sent for a rolled-back change).
* A worker thread in every web process (``start_worker``) claims one job at a time with
  ``FOR UPDATE SKIP LOCKED``, so any number of workers / instances share the queue safely.
* A claimed job holds a lease (LEASE_SECONDS). A process that dies mid-job simply lets the lease
  expire and another worker takes the job over (at-least-once: handlers must be safe to repeat).
* A failure is retried with exponential backoff (30 s, 1 min, 2 min, ...) up to ``max_attempts``,
  then the job is ``failed`` and waits for an administrator (``/api/admin/jobs``).
  ``PermanentJobError`` fails at once (wrong address, missing configuration, ...).
* ``JOBS_WORKER=off`` stops the thread (tests, one-off scripts); ``run_pending()`` runs the queue by hand.
"""
import json
import logging
import os
import random
import socket
import threading
import time
from typing import Callable, Dict, Optional, Tuple

from db_short import with_conn
from request_context import current_request_id, request_id_var

logger = logging.getLogger("sofem-jobs")

LEASE_SECONDS = 300
POLL_SECONDS = 2.0
DEFAULT_MAX_ATTEMPTS = 5
KEEP_DONE_DAYS = 14
KEEP_FAILED_DAYS = 90
PRUNE_EVERY_SECONDS = 600

STATUSES = ("queued", "running", "done", "failed", "cancelled")


class PermanentJobError(Exception):
    """Do not retry: the same job would fail the same way."""


class RetryLater(Exception):
    """The outside service is known to be down (circuit open): try again in ``seconds`` WITHOUT using up an attempt."""

    def __init__(self, seconds: float, reason: str = "service temporarily unavailable"):
        super().__init__(reason)
        self.seconds = max(5, int(seconds))


# type -> (handler, payload keys removed once the job is done)
_HANDLERS: Dict[str, Tuple[Callable, Tuple[str, ...]]] = {}


def handler(job_type: str, scrub: Tuple[str, ...] = ()):
    def deco(fn):
        _HANDLERS[job_type] = (fn, tuple(scrub))
        return fn
    return deco


def _load_handlers():
    import job_handlers  # noqa: F401  (registers the handlers)


# ── enqueue ─────────────────────────────────────────────────────────────────────────────────

def enqueue(db, job_type: str, payload: Optional[dict] = None, *, user_id: Optional[int] = None,
            max_attempts: int = DEFAULT_MAX_ATTEMPTS, delay_seconds: float = 0) -> int:
    """Insert a job using ``db`` (the caller's connection / transaction). Returns its id."""
    from database_postgres import exe_id
    _load_handlers()
    if job_type not in _HANDLERS:
        raise ValueError(f"unknown job type {job_type!r}")
    return exe_id(
        db,
        """INSERT INTO jobs (type, payload, max_attempts, run_at, created_by, request_id)
           VALUES (%s, %s::jsonb, %s, NOW() + make_interval(secs => %s), %s, %s)""",
        (job_type, json.dumps(payload or {}), max_attempts, delay_seconds, user_id, current_request_id()))


# ── claim / finish (each in its own short transaction) ──────────────────────────────────────

def claim(worker_id: str, lease_seconds: int = LEASE_SECONDS) -> Optional[dict]:
    def run(cur):
        # a job whose lease expired on its LAST attempt is given up, not run again
        cur.execute("""UPDATE jobs SET status = 'failed', finished_at = NOW(), updated_at = NOW(), locked_until = NULL,
                              last_error = COALESCE(last_error, '') || ' [worker stopped, no attempts left]'
                       WHERE status = 'running' AND locked_until < NOW() AND attempts >= max_attempts""")
        cur.execute(
            """UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_by = %s, updated_at = NOW(),
                      locked_until = NOW() + make_interval(secs => %s)
               WHERE id = (SELECT id FROM jobs
                           WHERE (status = 'queued' AND run_at <= NOW())
                              OR (status = 'running' AND locked_until < NOW() AND attempts < max_attempts)
                           ORDER BY run_at, id FOR UPDATE SKIP LOCKED LIMIT 1)
               RETURNING id, type, payload, attempts, max_attempts, request_id, created_by""",
            (worker_id, lease_seconds))
        row = cur.fetchone()
        return dict(row) if row else None
    return with_conn(run)


def complete(job_id: int, worker_id: str, result: Optional[dict], scrub: Tuple[str, ...]) -> bool:
    def run(cur):
        cur.execute(
            """UPDATE jobs SET status = 'done', result = %s::jsonb, payload = payload - %s::text[],
                      finished_at = NOW(), updated_at = NOW(), locked_until = NULL, locked_by = NULL, last_error = NULL
               WHERE id = %s AND status = 'running' AND locked_by = %s""",
            (json.dumps(result) if result is not None else None, list(scrub), job_id, worker_id))
        return cur.rowcount == 1
    return with_conn(run)


def fail(job_id: int, worker_id: str, error: str, permanent: bool = False) -> Optional[str]:
    """Record a failure. Returns the new status ('queued' = will retry, 'failed' = gave up), None if the lease was lost."""
    def run(cur):
        cur.execute(
            """UPDATE jobs SET
                      status = CASE WHEN %s OR attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
                      run_at = CASE WHEN %s OR attempts >= max_attempts THEN run_at
                                    ELSE NOW() + make_interval(secs => LEAST(3600, 30 * power(2, attempts - 1))
                                                                       * (0.8 + random() * 0.4)) END,
                      finished_at = CASE WHEN %s OR attempts >= max_attempts THEN NOW() END,
                      last_error = %s, locked_until = NULL, locked_by = NULL, updated_at = NOW()
               WHERE id = %s AND status = 'running' AND locked_by = %s
               RETURNING status""",
            (permanent, permanent, permanent, error[:2000], job_id, worker_id))
        row = cur.fetchone()
        return row["status"] if row else None
    return with_conn(run)


def defer(job_id: int, worker_id: str, seconds: int, reason: str) -> bool:
    """Put a running job back in the queue for later; the attempt it started does not count."""
    def run(cur):
        cur.execute(
            """UPDATE jobs SET status = 'queued', attempts = GREATEST(attempts - 1, 0), last_error = %s,
                      run_at = NOW() + make_interval(secs => %s), locked_until = NULL, locked_by = NULL, updated_at = NOW()
               WHERE id = %s AND status = 'running' AND locked_by = %s""",
            (reason[:2000], seconds, job_id, worker_id))
        return cur.rowcount == 1
    return with_conn(run)


def prune() -> int:
    def run(cur):
        cur.execute("""DELETE FROM jobs WHERE (status IN ('done', 'cancelled') AND finished_at < NOW() - make_interval(days => %s))
                          OR (status = 'failed' AND finished_at < NOW() - make_interval(days => %s))""",
                    (KEEP_DONE_DAYS, KEEP_FAILED_DAYS))
        return cur.rowcount
    return with_conn(run)


# ── running ─────────────────────────────────────────────────────────────────────────────────

_WORKER_ID = f"{socket.gethostname()}:{os.getpid()}"


def run_one(worker_id: str = _WORKER_ID) -> bool:
    """Claim and run one job. True if a job was run (successfully or not)."""
    _load_handlers()
    job = claim(worker_id)
    if job is None:
        return False
    entry = _HANDLERS.get(job["type"])
    token = request_id_var.set(job.get("request_id") or "-")     # job log lines carry the originating request id
    try:
        if entry is None:
            fail(job["id"], worker_id, f"no handler for job type {job['type']!r}", permanent=True)
            return True
        fn, scrub = entry
        payload = job["payload"] if isinstance(job["payload"], dict) else json.loads(job["payload"] or "{}")
        try:
            result = fn(payload, job)
        except RetryLater as e:
            defer(job["id"], worker_id, e.seconds, str(e))
            logger.warning("job %s (%s) deferred %ss: %s", job["id"], job["type"], e.seconds, e)
        except PermanentJobError as e:
            logger.error("job %s (%s) failed for good: %s", job["id"], job["type"], e)
            fail(job["id"], worker_id, str(e), permanent=True)
        except Exception as e:  # noqa: BLE001  (any handler error is a retry, never a crash of the worker)
            status = fail(job["id"], worker_id, f"{e.__class__.__name__}: {e}")
            logger.warning("job %s (%s) attempt %s/%s failed (%s): %s", job["id"], job["type"], job["attempts"],
                           job["max_attempts"], "will retry" if status == "queued" else status, e)
        else:
            if not complete(job["id"], worker_id, result if isinstance(result, dict) else None, scrub):
                logger.warning("job %s (%s) finished after its lease expired; another worker may repeat it",
                               job["id"], job["type"])
            else:
                logger.info("job %s (%s) done", job["id"], job["type"])
        return True
    finally:
        request_id_var.reset(token)


def run_pending(limit: int = 100) -> int:
    """Run due jobs until none is left (tests, scripts). Returns how many ran."""
    n = 0
    while n < limit and run_one():
        n += 1
    return n


class Worker(threading.Thread):
    def __init__(self, poll: float = POLL_SECONDS):
        super().__init__(name="jobs-worker", daemon=True)
        self.poll = poll
        self.stop_event = threading.Event()

    def run(self):
        last_prune = 0.0
        logger.info("job worker started (%s)", _WORKER_ID)
        while not self.stop_event.is_set():
            try:
                did = run_one()
                if time.monotonic() - last_prune > PRUNE_EVERY_SECONDS:
                    last_prune = time.monotonic()
                    prune()
            except Exception as e:  # noqa: BLE001  (database down: wait and try again)
                logger.warning("job worker: %s", e)
                did = False
            if not did:
                self.stop_event.wait(self.poll * (0.8 + random.random() * 0.4))
        logger.info("job worker stopped")


_worker: Optional[Worker] = None


def start_worker() -> Optional[Worker]:
    global _worker
    if os.environ.get("JOBS_WORKER", "on").lower() == "off" or (_worker and _worker.is_alive()):
        return _worker
    _worker = Worker()
    _worker.start()
    return _worker


def stop_worker(timeout: float = 5.0):
    global _worker
    if _worker:
        _worker.stop_event.set()
        _worker.join(timeout)
        _worker = None


# ── administration ──────────────────────────────────────────────────────────────────────────

def stats() -> dict:
    def run(cur):
        cur.execute("SELECT status, COUNT(*) AS n FROM jobs GROUP BY status")
        counts = {r["status"]: int(r["n"]) for r in cur.fetchall()}
        cur.execute("SELECT EXTRACT(EPOCH FROM NOW() - MIN(run_at)) AS age FROM jobs WHERE status = 'queued' AND run_at <= NOW()")
        age = cur.fetchone()["age"]
        return {"counts": {s: counts.get(s, 0) for s in STATUSES},
                "oldest_waiting_seconds": int(age) if age is not None else None}
    return with_conn(run)


def list_jobs(status: Optional[str] = None, job_type: Optional[str] = None, limit: int = 50) -> list:
    def run(cur):
        cur.execute(
            """SELECT id, type, status, attempts, max_attempts, run_at, last_error, created_at, finished_at,
                      created_by, request_id, payload
               FROM jobs WHERE (%s::text IS NULL OR status = %s) AND (%s::text IS NULL OR type = %s)
               ORDER BY id DESC LIMIT %s""",
            (status, status, job_type, job_type, limit))
        return [dict(r) for r in cur.fetchall()]
    rows = with_conn(run)
    for r in rows:
        r["payload"] = _safe_payload(r["payload"])
    return rows


def _safe_payload(payload) -> dict:
    """What an administrator may see: no attachments, no long text."""
    if not isinstance(payload, dict):
        return {}
    out = {}
    for k, v in payload.items():
        if k.endswith("_b64"):
            out[k] = f"<{len(v or '')} chars>"
        elif isinstance(v, str) and len(v) > 200:
            out[k] = v[:200] + "…"
        else:
            out[k] = v
    return out


def retry_job(job_id: int) -> bool:
    """failed / cancelled -> queued, with a fresh set of attempts."""
    def run(cur):
        cur.execute("""UPDATE jobs SET status = 'queued', attempts = 0, run_at = NOW(), finished_at = NULL,
                              locked_until = NULL, locked_by = NULL, updated_at = NOW()
                       WHERE id = %s AND status IN ('failed', 'cancelled')""", (job_id,))
        return cur.rowcount == 1
    return with_conn(run)


def cancel_job(job_id: int) -> bool:
    def run(cur):
        cur.execute("""UPDATE jobs SET status = 'cancelled', finished_at = NOW(), locked_until = NULL, locked_by = NULL,
                              updated_at = NOW() WHERE id = %s AND status IN ('queued', 'failed')""", (job_id,))
        return cur.rowcount == 1
    return with_conn(run)
