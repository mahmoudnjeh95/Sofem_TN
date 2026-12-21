"""Circuit breaker, retries, JSON fetch with stale-if-error, and their use for TTN, SMTP and SSO."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from fastapi import HTTPException

import auth
import job_handlers
import jobs
import resilience as rs
from efacture import ttn


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


# ── circuit breaker ──────────────────────────────────────────────────────────────────────────

def boom():
    raise OSError("down")


def test_breaker_opens_after_n_failures_then_probes_once():
    clock = Clock()
    b = rs.CircuitBreaker("svc", threshold=3, reset_seconds=30, clock=clock)
    for _ in range(3):
        with pytest.raises(OSError):
            b.call(boom)
    assert b.state == "open"
    calls = []
    with pytest.raises(rs.CircuitOpenError) as e:
        b.call(lambda: calls.append(1))
    assert not calls and 1 <= e.value.retry_after <= 30                      # fails at once, nothing is called
    clock.t += 31
    assert b.state == "half_open"
    started, release = threading.Event(), threading.Event()

    def probe():
        started.set()
        release.wait(5)
        return "ok"
    t = threading.Thread(target=lambda: b.call(probe))
    t.start()
    started.wait(5)
    with pytest.raises(rs.CircuitOpenError):                                  # the probe is in flight: others wait
        b.call(lambda: "second")
    release.set()
    t.join()
    assert b.state == "closed"


def test_a_failed_probe_reopens_and_success_resets_the_count():
    clock = Clock()
    b = rs.CircuitBreaker("svc", threshold=2, reset_seconds=10, clock=clock)
    for _ in range(2):
        with pytest.raises(OSError):
            b.call(boom)
    clock.t += 11
    with pytest.raises(OSError):
        b.call(boom)                                                          # probe fails
    assert b.state == "open"
    clock.t += 11
    assert b.call(lambda: 1) == 1 and b.state == "closed"
    with pytest.raises(OSError):
        b.call(boom)
    b.call(lambda: 1)                                                         # a success clears the streak
    with pytest.raises(OSError):
        b.call(boom)
    assert b.state == "closed"


def test_refusals_do_not_count_as_service_failures():
    b = rs.CircuitBreaker("svc", threshold=2, reset_seconds=10, clock=Clock())
    for _ in range(5):
        with pytest.raises(ValueError):
            b.call(lambda: (_ for _ in ()).throw(ValueError("wrong password")), counts_as_failure=lambda e: isinstance(e, OSError))
    assert b.state == "closed"


def test_retry_waits_between_attempts_and_respects_should_retry():
    waits, n = [], []

    def flaky():
        n.append(1)
        if len(n) < 3:
            raise OSError("glitch")
        return "ok"
    assert rs.retry(flaky, delays=(1, 2), sleep=waits.append, jitter=0) == "ok" and waits == [1, 2]
    n.clear()
    with pytest.raises(OSError):
        rs.retry(lambda: (n.append(1), boom())[1], delays=(1, 2), sleep=lambda s: None, should_retry=lambda e: False)
    assert len(n) == 1


# ── fetch_json against a real local server ───────────────────────────────────────────────────

class Scripted(BaseHTTPRequestHandler):
    script = []          # list of (status, body) consumed in order; the last one repeats
    hits = []

    def do_GET(self):
        self._answer()

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self._answer()

    def _answer(self):
        Scripted.hits.append(self.path)
        status, body = Scripted.script[min(len(Scripted.hits), len(Scripted.script)) - 1]
        raw = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def log_message(self, *a):
        pass


@pytest.fixture()
def server():
    Scripted.script, Scripted.hits = [], []
    srv = ThreadingHTTPServer(("127.0.0.1", 0), Scripted)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


FAST = dict(delays=(0, 0))


def test_a_transient_error_is_retried(server):
    Scripted.script = [(503, {}), (503, {}), (200, {"ok": 1})]
    assert rs.fetch_json(server + "/a", name="t1", **FAST) == {"ok": 1} and len(Scripted.hits) == 3


def test_a_client_error_is_not_retried(server):
    Scripted.script = [(404, {})]
    with pytest.raises(rs.ExternalServiceError) as e:
        rs.fetch_json(server + "/a", name="t2", **FAST)
    assert not e.value.transient and e.value.status == 404 and len(Scripted.hits) == 1


def test_a_one_time_post_is_not_repeated_after_the_server_answered_badly(server):
    Scripted.script = [(503, {}), (200, {"id_token": "x"})]
    with pytest.raises(rs.ExternalServiceError):
        rs.fetch_json(server + "/token", name="t3", data=b"code=1", repeatable=False, **FAST)
    assert len(Scripted.hits) == 1                                            # the code may have been consumed


def test_a_one_time_post_is_repeated_when_it_never_left():
    # nothing listens on this port: the connection is refused before anything is sent
    with pytest.raises(rs.ExternalServiceError) as e:
        rs.fetch_json("http://127.0.0.1:9/token", name="t4", data=b"code=1", repeatable=False, timeout=2, **FAST)
    assert e.value.maybe_sent is False and e.value.transient


def test_stale_answer_is_served_when_the_service_is_down(server):
    Scripted.script = [(200, {"keys": [1]}), (503, {})]
    assert rs.fetch_json(server + "/k", name="t5", cache_ttl=0, stale_ttl=3600, **FAST) == {"keys": [1]}
    assert rs.fetch_json(server + "/k", name="t5", cache_ttl=0, stale_ttl=3600, **FAST) == {"keys": [1]}   # stale-if-error
    with pytest.raises(rs.ExternalServiceError):
        rs.fetch_json(server + "/k", name="t5", cache_ttl=0, stale_ttl=0, **FAST)                          # no stale allowed


def test_a_fresh_answer_is_reused_without_calling_the_server(server):
    Scripted.script = [(200, {"v": 1})]
    for _ in range(3):
        assert rs.fetch_json(server + "/d", name="t6", cache_ttl=600, **FAST) == {"v": 1}
    assert len(Scripted.hits) == 1
    rs.fetch_json(server + "/d", name="t6", cache_ttl=600, bypass_cache=True, **FAST)
    assert len(Scripted.hits) == 2


def test_open_circuit_fails_without_touching_the_network():
    for _ in range(3):
        with pytest.raises(rs.ExternalServiceError):
            rs.fetch_json("http://127.0.0.1:9/x", name="t7", timeout=1, breaker_threshold=3, delays=())
    with pytest.raises(rs.ExternalServiceError, match="indisponible") as e:
        rs.fetch_json("http://127.0.0.1:9/x", name="t7", timeout=1, breaker_threshold=3, delays=())
    assert e.value.maybe_sent is False


# ── SSO ──────────────────────────────────────────────────────────────────────────────────────

def test_sso_discovery_survives_a_provider_outage(server):
    Scripted.script = [(200, {"issuer": server, "jwks_uri": server + "/jwks"}), (503, {})]
    first = auth.discover_oidc_configuration(server)
    assert first["jwks_uri"].endswith("/jwks")
    rs._cache[server + "/.well-known/openid-configuration"] = (rs._cache[server + "/.well-known/openid-configuration"][0] - 700,
                                                                first)             # older than the fresh window
    assert auth.discover_oidc_configuration(server) == first                       # provider down: cached copy serves


def test_sso_outage_is_a_clear_503_not_a_crash():
    with pytest.raises(HTTPException) as e:
        auth.discover_oidc_configuration("http://127.0.0.1:9")
    assert e.value.status_code == 503 and "SSO" in e.value.detail


# ── TTN ──────────────────────────────────────────────────────────────────────────────────────

CFG = ttn.TtnConfig(url="http://ttn.example/EfactService", login="l", password="p", matricule="1234567AAM000")
OK = '<S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body>{}</S:Body></S:Envelope>'
CONSULT_OK = OK.format("<consultEfactResponse><return/></consultEfactResponse>")
SAVE_OK = OK.format("<saveEfactResponse><return>1234</return></saveEfactResponse>")


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(ttn, "RETRY_DELAYS", (0, 0))


def script_post(monkeypatch, steps):
    """Each step: an exception to raise, or (status, body) to return. The last one repeats."""
    calls = []

    def _post(url, data):
        step = steps[min(len(calls), len(steps) - 1)]
        calls.append(1)
        if isinstance(step, Exception):
            raise step
        return step[0], step[1].encode()
    monkeypatch.setattr(ttn, "_post", _post)
    return calls


def test_a_read_only_ttn_call_is_retried_after_a_timeout(monkeypatch):
    calls = script_post(monkeypatch, [ttn.TtnUnavailable("TTN injoignable (TimeoutError)"), (200, CONSULT_OK)])
    assert ttn.consult_efact(CFG, "FAC-1") == [] and len(calls) == 2


def test_a_deposit_is_not_repeated_after_a_timeout(monkeypatch):
    calls = script_post(monkeypatch, [ttn.TtnUnavailable("TTN injoignable (TimeoutError)", maybe_sent=True), (200, SAVE_OK)])
    with pytest.raises(ttn.TtnUnavailable):
        ttn.save_efact(CFG, b"<xml/>")
    assert len(calls) == 1                                    # TTN may already hold it: never file the invoice twice


def test_a_deposit_is_repeated_when_the_request_never_left(monkeypatch):
    calls = script_post(monkeypatch, [ttn.TtnUnavailable("TTN injoignable (URLError)", maybe_sent=False), (200, SAVE_OK)])
    assert ttn.save_efact(CFG, b"<xml/>") == "1234" and len(calls) == 2


def test_gateway_errors_are_a_service_failure_but_soap_faults_are_not(monkeypatch):
    fault = OK.format("<Fault><faultstring>Login incorrect</faultstring></Fault>")
    calls = script_post(monkeypatch, [(500, fault)])
    for _ in range(8):                                        # TTN answers, it just refuses: the circuit stays closed
        with pytest.raises(ttn.TtnError, match="Login incorrect"):
            ttn.consult_efact(CFG, "FAC-1")
    assert len(calls) == 8
    script_post(monkeypatch, [(503, OK.format(""))])
    with pytest.raises(ttn.TtnUnavailable, match="HTTP 503"):
        ttn.consult_efact(CFG, "FAC-1")


def test_ttn_circuit_opens_and_then_fails_without_calling(monkeypatch):
    calls = script_post(monkeypatch, [ttn.TtnUnavailable("TTN injoignable (TimeoutError)")])
    for _ in range(2):                                        # 3 attempts each: the 5th consecutive failure opens it
        with pytest.raises(ttn.TtnUnavailable):
            ttn.consult_efact(CFG, "FAC-1")
    seen = len(calls)
    with pytest.raises(ttn.TtnUnavailable, match="trop d'échecs récents") as e:
        ttn.save_efact(CFG, b"<xml/>")
    assert len(calls) == seen and e.value.maybe_sent is False
    assert [s for s in rs.snapshot() if s["name"] == "ttn:ttn.example"][0]["state"] == "open"


# ── SMTP and the job queue ───────────────────────────────────────────────────────────────────

@pytest.fixture()
def mail(pg_app, monkeypatch):
    pg_app.sql("DELETE FROM jobs")
    monkeypatch.setenv("SMTP_USER", "sender@example.com")
    monkeypatch.setenv("SMTP_PASS", "secret")


def queue(pg_app, to):
    import database_postgres as dbp
    from utils import email_utils
    gen = dbp.get_db()
    try:
        return email_utils.enqueue_email(next(gen), to=to, subject="s", body="b")
    finally:
        gen.close()


def test_smtp_outage_defers_jobs_without_using_attempts_and_without_waiting(pg_app, mail, monkeypatch):
    calls = []

    def down(**kw):
        calls.append(kw["to"])
        raise ConnectionRefusedError("mail server down")
    monkeypatch.setattr(job_handlers, "send_document_email", down)
    ids = [queue(pg_app, f"c{i}@example.com") for i in range(8)]
    jobs.run_pending()
    assert len(calls) == 3                                                     # 3 real attempts opened the circuit
    rows = {i: pg_app.sql("SELECT status, attempts, last_error FROM jobs WHERE id = %s", (i,), one=True) for i in ids}
    assert all(r["status"] == "queued" for r in rows.values())
    deferred = [r for r in rows.values() if "indisponible" in (r["last_error"] or "")]
    assert len(deferred) == 5 and all(r["attempts"] == 0 for r in deferred)   # not charged for the outage
    assert jobs.run_pending() == 0                                             # nothing due until the circuit allows a probe


def test_smtp_recovers_through_a_single_probe(pg_app, mail, monkeypatch):
    sent = []
    monkeypatch.setattr(job_handlers, "send_document_email",
                        lambda **kw: (_ for _ in ()).throw(TimeoutError("slow")))
    ids = [queue(pg_app, f"d{i}@example.com") for i in range(4)]
    jobs.run_pending()
    breaker = rs.get_breaker(*job_handlers.SMTP_BREAKER)
    assert breaker.state == "open"
    monkeypatch.setattr(job_handlers, "send_document_email", lambda **kw: sent.append(kw["to"]))
    breaker._opened_at -= 200                                                  # the reset time has passed
    pg_app.sql("UPDATE jobs SET run_at = NOW()")
    jobs.run_pending()
    assert breaker.state == "closed" and len(sent) == 4
    assert {pg_app.sql("SELECT status FROM jobs WHERE id = %s", (i,), one=True)["status"] for i in ids} == {"done"}


def test_admin_sees_the_state_of_the_services(pg_app):
    rs.get_breaker("ttn:ttn.example", 1, 60).record_failure()
    body = pg_app.get("/api/admin/jobs", role="ADMIN").json()
    assert {"name": "ttn:ttn.example", "state": "open"}.items() <= [s for s in body["services"] if s["name"] == "ttn:ttn.example"][0].items()
