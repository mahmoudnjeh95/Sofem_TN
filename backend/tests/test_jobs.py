"""Background job queue: outbox, retries, leases, parallel workers, e-mail jobs, admin API."""
import smtplib
import threading

import pytest

import jobs
import job_handlers
from utils import email_utils


@pytest.fixture(autouse=True)
def clean(pg_app, monkeypatch):
    pg_app.sql("DELETE FROM jobs")
    monkeypatch.setenv("SMTP_USER", "sender@example.com")
    monkeypatch.setenv("SMTP_PASS", "secret")
    yield


@pytest.fixture()
def sent(monkeypatch):
    box = []
    monkeypatch.setattr(job_handlers, "send_document_email", lambda **kw: box.append(kw))
    return box


def db_conn():
    import database_postgres as dbp
    gen = dbp.get_db()
    return gen, next(gen)


def queue_email(pg_app, to="client@example.com", pdf=b"%PDF-1.4 fake"):
    gen, db = db_conn()
    try:
        return email_utils.enqueue_email(db, to=to, subject="Devis 1", body="Bonjour", pdf_bytes=pdf,
                                         filename="D1.pdf", from_name="SOFEM", user_id=pg_app.user_ids["ADMIN"])
    finally:
        gen.close()


def row(pg_app, job_id):
    return pg_app.sql("SELECT * FROM jobs WHERE id = %s", (job_id,), one=True)


def due_now(pg_app, job_id):
    pg_app.sql("UPDATE jobs SET run_at = NOW() WHERE id = %s", (job_id,))


# ── success ──────────────────────────────────────────────────────────────────────────────────

def test_email_job_is_sent_once_and_the_attachment_is_dropped_afterwards(pg_app, sent):
    jid = queue_email(pg_app)
    assert row(pg_app, jid)["status"] == "queued" and "pdf_b64" in row(pg_app, jid)["payload"]
    assert jobs.run_pending() == 1
    assert [m["to"] for m in sent] == ["client@example.com"]
    assert sent[0]["pdf_bytes"] == b"%PDF-1.4 fake" and sent[0]["filename"] == "D1.pdf"
    r = row(pg_app, jid)
    assert r["status"] == "done" and r["attempts"] == 1 and r["finished_at"] is not None
    assert "pdf_b64" not in r["payload"] and r["payload"]["to"] == "client@example.com"
    assert jobs.run_pending() == 0 and len(sent) == 1                      # never sent twice


def test_job_remembers_the_request_that_queued_it(pg_app):
    import request_context as rc
    token = rc.request_id_var.set("req-abc-123456")
    try:
        jid = queue_email(pg_app)
    finally:
        rc.request_id_var.reset(token)
    assert row(pg_app, jid)["request_id"] == "req-abc-123456"


# ── retries ──────────────────────────────────────────────────────────────────────────────────

def test_a_failing_job_is_retried_with_backoff_then_given_up(pg_app, monkeypatch):
    calls = []

    def down(**kw):
        calls.append(1)
        raise RuntimeError("temporary glitch")
    monkeypatch.setattr(job_handlers, "send_document_email", down)
    jid = queue_email(pg_app)
    for attempt in range(1, 6):
        assert jobs.run_pending() == 1
        r = row(pg_app, jid)
        assert r["attempts"] == attempt and "temporary glitch" in r["last_error"]
        if attempt < 5:
            assert r["status"] == "queued"
            wait = pg_app.sql("SELECT EXTRACT(EPOCH FROM run_at - NOW()) AS s FROM jobs WHERE id = %s", (jid,), one=True)["s"]
            base = 30 * 2 ** (attempt - 1)
            assert 0.75 * base < float(wait) <= 1.2 * base              # exponential, with +-20 % jitter
            assert jobs.run_pending() == 0                              # not due yet
            due_now(pg_app, jid)
    assert row(pg_app, jid)["status"] == "failed" and row(pg_app, jid)["finished_at"] is not None
    assert len(calls) == 5
    due_now(pg_app, jid)
    assert jobs.run_pending() == 0                                      # failed jobs wait for an administrator


def test_a_permanent_error_fails_at_once(pg_app, monkeypatch):
    def refused(**kw):
        raise smtplib.SMTPRecipientsRefused({"x@y.z": (550, b"no such user")})
    monkeypatch.setattr(job_handlers, "send_document_email", refused)
    jid = queue_email(pg_app)
    jobs.run_pending()
    r = row(pg_app, jid)
    assert r["status"] == "failed" and r["attempts"] == 1 and "SMTPRecipientsRefused" in r["last_error"]


def test_unknown_job_type_fails_for_good(pg_app):
    pg_app.sql("INSERT INTO jobs (type, payload) VALUES ('nope', '{}')")
    jobs.run_pending()
    r = pg_app.sql("SELECT * FROM jobs WHERE type = 'nope'", one=True)
    assert r["status"] == "failed" and "no handler" in r["last_error"]


# ── leases ───────────────────────────────────────────────────────────────────────────────────

def test_a_job_whose_worker_died_is_taken_over(pg_app, sent):
    jid = queue_email(pg_app)
    pg_app.sql("""UPDATE jobs SET status = 'running', attempts = 1, locked_by = 'dead-worker',
                         locked_until = NOW() - INTERVAL '1 minute' WHERE id = %s""", (jid,))
    assert jobs.run_pending() == 1
    r = row(pg_app, jid)
    assert r["status"] == "done" and r["attempts"] == 2 and len(sent) == 1


def test_a_job_still_under_lease_is_left_alone(pg_app, sent):
    jid = queue_email(pg_app)
    pg_app.sql("""UPDATE jobs SET status = 'running', attempts = 1, locked_by = 'busy-worker',
                         locked_until = NOW() + INTERVAL '5 minutes' WHERE id = %s""", (jid,))
    assert jobs.run_pending() == 0 and not sent and row(pg_app, jid)["status"] == "running"


def test_lease_expiry_on_the_last_attempt_gives_up(pg_app, sent):
    jid = queue_email(pg_app)
    pg_app.sql("""UPDATE jobs SET status = 'running', attempts = max_attempts, locked_by = 'dead-worker',
                         locked_until = NOW() - INTERVAL '1 minute' WHERE id = %s""", (jid,))
    assert jobs.run_pending() == 0 and not sent
    assert row(pg_app, jid)["status"] == "failed"


def test_a_worker_that_lost_its_lease_cannot_overwrite_the_result(pg_app):
    jid = queue_email(pg_app)
    job = jobs.claim("worker-a")
    assert job["id"] == jid
    pg_app.sql("UPDATE jobs SET locked_by = 'worker-b' WHERE id = %s", (jid,))     # taken over meanwhile
    assert jobs.complete(jid, "worker-a", None, ()) is False
    assert jobs.fail(jid, "worker-a", "late") is None
    assert row(pg_app, jid)["status"] == "running"


# ── outbox ───────────────────────────────────────────────────────────────────────────────────

def test_job_exists_only_if_the_business_transaction_committed(pg_app):
    from database_postgres import transaction
    gen, db = db_conn()
    try:
        with pytest.raises(RuntimeError):
            with transaction(db):
                email_utils.enqueue_email(db, to="a@example.com", subject="s", body="b")
                raise RuntimeError("business step failed")
        assert pg_app.sql("SELECT COUNT(*) AS n FROM jobs", one=True)["n"] == 0
        with transaction(db):
            email_utils.enqueue_email(db, to="a@example.com", subject="s", body="b")
        assert pg_app.sql("SELECT COUNT(*) AS n FROM jobs", one=True)["n"] == 1
    finally:
        gen.close()


# ── parallel workers ─────────────────────────────────────────────────────────────────────────

def test_parallel_workers_never_run_a_job_twice(pg_app, monkeypatch):
    lock, seen = threading.Lock(), []

    def record(**kw):
        with lock:
            seen.append(kw["to"])
    monkeypatch.setattr(job_handlers, "send_document_email", record)
    for i in range(24):
        queue_email(pg_app, to=f"c{i}@example.com", pdf=None)
    threads = [threading.Thread(target=jobs.run_pending) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(seen) == sorted(f"c{i}@example.com" for i in range(24))
    assert pg_app.sql("SELECT COUNT(*) AS n FROM jobs WHERE status = 'done'", one=True)["n"] == 24


# ── e-mail checks made before queueing ───────────────────────────────────────────────────────

def test_what_is_known_at_once_is_refused_at_once(pg_app, monkeypatch):
    gen, db = db_conn()
    try:
        for bad in ("nobody", "a@b.c\nBcc: x@y.z", "a@b.c, d@e.f", ""):
            with pytest.raises(ValueError, match="invalide"):
                email_utils.enqueue_email(db, to=bad, subject="s", body="b")
        monkeypatch.delenv("SMTP_PASS")
        with pytest.raises(ValueError, match="non configure"):
            email_utils.enqueue_email(db, to="a@example.com", subject="s", body="b")
    finally:
        gen.close()
    assert pg_app.sql("SELECT COUNT(*) AS n FROM jobs", one=True)["n"] == 0


# ── admin API ────────────────────────────────────────────────────────────────────────────────

def test_admin_lists_retries_and_cancels(pg_app, monkeypatch):
    monkeypatch.setattr(job_handlers, "send_document_email",
                        lambda **kw: (_ for _ in ()).throw(smtplib.SMTPAuthenticationError(535, b"bad credentials")))
    failed = queue_email(pg_app, to="f@example.com")
    jobs.run_pending()
    waiting = queue_email(pg_app, to="w@example.com")

    r = pg_app.get("/api/admin/jobs?status=failed", role="ADMIN")
    assert r.status_code == 200, r.text
    body = r.json()
    assert [j["id"] for j in body["jobs"]] == [failed]
    assert body["stats"]["counts"]["failed"] == 1 and body["stats"]["counts"]["queued"] == 1
    assert "SMTPAuthenticationError" in body["jobs"][0]["last_error"]
    assert body["jobs"][0]["payload"]["pdf_b64"].startswith("<")           # the attachment itself is never shown
    assert pg_app.get("/api/admin/jobs?status=bogus", role="ADMIN").status_code == 400

    assert pg_app.post(f"/api/admin/jobs/{waiting}/retry", role="ADMIN").status_code == 409      # not failed
    assert pg_app.post(f"/api/admin/jobs/{failed}/retry", role="ADMIN").status_code == 200
    assert row(pg_app, failed)["status"] == "queued" and row(pg_app, failed)["attempts"] == 0
    assert pg_app.post(f"/api/admin/jobs/{waiting}/cancel", role="ADMIN").status_code == 200
    assert row(pg_app, waiting)["status"] == "cancelled"
    assert pg_app.post(f"/api/admin/jobs/{waiting}/cancel", role="ADMIN").status_code == 409


def test_only_an_administrator_sees_the_jobs(pg_app):
    for role in ("MANAGER", "FINANCE"):
        assert pg_app.get("/api/admin/jobs", role=role).status_code == 403
        assert pg_app.post("/api/admin/jobs/1/retry", role=role).status_code == 403
    assert pg_app.client.get("/api/admin/jobs").status_code in (401, 403)


def test_old_finished_jobs_are_pruned(pg_app):
    pg_app.sql("""INSERT INTO jobs (type, status, finished_at) VALUES
                  ('email', 'done', NOW() - INTERVAL '30 days'), ('email', 'done', NOW() - INTERVAL '1 day'),
                  ('email', 'failed', NOW() - INTERVAL '30 days'), ('email', 'failed', NOW() - INTERVAL '120 days')""")
    assert jobs.prune() == 2
    assert pg_app.sql("SELECT COUNT(*) AS n FROM jobs", one=True)["n"] == 2


# ── the real worker thread ───────────────────────────────────────────────────────────────────

def test_the_worker_thread_picks_jobs_up_by_itself_and_stops_cleanly(pg_app, sent):
    import time
    worker = jobs.Worker(poll=0.05)
    worker.start()
    try:
        jid = queue_email(pg_app)
        deadline = time.time() + 10
        while time.time() < deadline and row(pg_app, jid)["status"] != "done":
            time.sleep(0.05)
        assert row(pg_app, jid)["status"] == "done" and len(sent) == 1
    finally:
        worker.stop_event.set()
        worker.join(5)
    assert not worker.is_alive()


def test_worker_switch_is_respected(monkeypatch):
    monkeypatch.setenv("JOBS_WORKER", "off")
    monkeypatch.setattr(jobs, "_worker", None)
    assert jobs.start_worker() is None
