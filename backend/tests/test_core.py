"""Core safety-net tests. Run:  cd backend && SECRET_KEY=test DATABASE_URL=x pytest -q"""
import os, re, glob, time
os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("DATABASE_URL", "postgresql://u:p@localhost/db")

import pytest
from fastapi import HTTPException


@pytest.fixture(autouse=True)
def _limiter_in_memory(monkeypatch):
    # These unit tests inspect the in-process counters directly and need no database.
    import rate_limit as rl
    monkeypatch.setattr(rl, "BACKEND", "memory")


def test_pin_never_logged(caplog):
    import logging
    from auth import verify_pin, hash_pin
    caplog.set_level(logging.DEBUG)
    h = hash_pin("4821")
    assert verify_pin("4821", h) == (True, False)
    assert verify_pin("0000", h)[0] is False
    assert "4821" not in caplog.text and h not in caplog.text


def test_legacy_sha256_upgrade_flag():
    import hashlib
    from auth import verify_pin
    legacy = hashlib.sha256(b"1234").hexdigest()
    assert verify_pin("1234", legacy) == (True, True)


def test_login_rate_limit_locks_after_failures():
    import rate_limit as rl
    rl._failures.clear()
    for _ in range(rl.LIMITS["ip"]):
        rl.check_login_allowed("1.2.3.4")
        rl.record_login_failure("1.2.3.4")
    with pytest.raises(HTTPException) as e:
        rl.check_login_allowed("1.2.3.4")
    assert e.value.status_code == 429
    rl.check_login_allowed("5.6.7.8")          # other IPs unaffected


def test_global_failures_never_block_valid_users_only_slow_them():
    import rate_limit as rl
    rl._failures.clear()
    for i in range(rl.GLOBAL_SLOWDOWN_AFTER + 5):          # many different IPs, none over its own limit
        rl.record_login_failure(f"10.0.{i // 250}.{i % 250}")
    rl.check_login_allowed("203.0.113.9")                  # a fresh IP is NOT rejected
    assert rl.global_delay_seconds() > 0                   # ...but logins are slowed down


def test_successful_login_does_not_reset_ip_counter():
    import rate_limit as rl
    rl._failures.clear()
    for _ in range(rl.LIMITS["ip"] - 1):
        rl.record_login_failure("9.9.9.9", "attacker")
    rl.reset_login_failures("9.9.9.9", "attacker")         # attacker logs into their OWN account
    assert len(rl._failures["ip:9.9.9.9"]) == rl.LIMITS["ip"] - 2   # only ONE failure forgiven
    assert "user:attacker" not in rl._failures                       # that account's counter cleared
    rl.record_login_failure("9.9.9.9"); rl.record_login_failure("9.9.9.9")
    with pytest.raises(HTTPException):
        rl.check_login_allowed("9.9.9.9")                  # still locked despite the "reset"


PUBLIC = {("POST", "/login"), ("POST", "/password/setup"), ("GET", "/sso/config"), ("GET", "/sso/login"),
          ("GET", "/sso/callback"), ("GET", "/roles"),
          ("POST", "/setup/start"), ("POST", "/setup/finish"), ("POST", "/logout")}       # mfa_routes.py: a signed single-use setup token instead of a session


def test_every_api_route_requires_auth():
    """Default-deny guard: any new endpoint without an auth dependency fails CI."""
    src_files = glob.glob(os.path.join(os.path.dirname(__file__), "..", "routes", "**", "*.py"), recursive=True)
    offenders = []
    for f in src_files:
        s = open(f, encoding="utf-8").read()
        parts = re.split(r"(?=^@router\w*\.(?:get|post|put|delete|patch))", s, flags=re.M)
        for p in parts[1:]:
            m = re.match(r"@\w+\.(\w+)\(\s*\"([^\"]*)\"", p)
            d = re.search(r"def \w+\((.*?)\)\s*(->[^:]*)?:\n", p, re.S)
            if not m or not d:
                continue
            blob = p.split("def ")[0] + d.group(1)
            if re.search(r"get_current_user|require_|get_pdf_user|current_user|authz|_DEPS", blob):
                continue
            key = (m.group(1).upper(), m.group(2))
            if os.path.basename(f) in ("auth_routes.py", "mfa_routes.py") and key in PUBLIC:
                continue
            offenders.append((os.path.basename(f), *key))
    assert not offenders, f"Unauthenticated endpoints: {offenders}"


def test_spoofed_forwarded_for_does_not_reset_limit():
    import rate_limit as rl
    from types import SimpleNamespace as NS
    def req(xff): return NS(headers={"x-forwarded-for": xff}, client=NS(host="10.0.0.1"))
    # client prepends fake IPs; the proxy appends the real one last
    assert rl.client_ip(req("1.1.1.1, 9.9.9.9")) == "9.9.9.9"
    assert rl.client_ip(req("2.2.2.2, 9.9.9.9")) == "9.9.9.9"


# ── transaction() semantics, verified against a recording fake connection ──
class _FakeCursor:
    def __init__(self, conn): self.conn, self.rowcount = conn, 1
    def execute(self, sql, params=None):
        if sql.startswith("FAIL"):
            import psycopg2
            raise psycopg2.Error("boom")
        self.conn.log.append(sql.split()[0] + (" " + sql.split()[1] if sql.startswith(("SAVEPOINT", "RELEASE", "ROLLBACK")) else ""))
    def fetchone(self): return {"x": 1}
    def fetchall(self): return [{"x": 1}]


class _FakeConn:
    closed = 0
    def __init__(self): self.log = []
    def cursor(self, cursor_factory=None): return _FakeCursor(self)
    def commit(self): self.log.append("COMMIT")
    def rollback(self): self.log.append("ROLLBACK")


def test_transaction_defers_commit_until_end():
    from database_postgres import transaction, exe
    c = _FakeConn()
    with transaction(c):
        exe(c, "UPDATE a SET x=1")
        exe(c, "UPDATE b SET x=1")
    assert c.log.count("COMMIT") == 1 and c.log[-1] == "COMMIT"


def test_transaction_rolls_back_everything_on_error():
    from database_postgres import transaction, exe
    c = _FakeConn()
    with pytest.raises(RuntimeError):
        with transaction(c):
            exe(c, "UPDATE a SET x=1")
            raise RuntimeError("business rule failed")
    assert "COMMIT" not in c.log and c.log[-1] == "ROLLBACK"


def test_swallowed_statement_error_does_not_poison_transaction():
    import psycopg2
    from database_postgres import transaction, exe, q
    c = _FakeConn()
    with transaction(c):
        exe(c, "UPDATE a SET x=1")
        with pytest.raises(psycopg2.Error):
            q(c, "FAIL select")                 # caller catches it and carries on
        exe(c, "UPDATE b SET x=1")
    assert "ROLLBACK SAVEPOINT" not in c.log[:0]  # sanity
    assert "ROLLBACK" not in c.log                # no full rollback happened
    assert c.log[-1] == "COMMIT"
    assert any(l.startswith("ROLLBACK") for l in c.log) is True  # savepoint rollback only


def test_atomic_decorator_commits_once():
    from database_postgres import atomic, exe
    @atomic
    def op(db=None):
        exe(db, "UPDATE a SET x=1"); exe(db, "UPDATE b SET x=1")
    c = _FakeConn(); op(db=c)
    assert c.log.count("COMMIT") == 1


def test_connection_pool_is_thread_safe():
    """FastAPI serves sync routes from a threadpool: the pool must be a ThreadedConnectionPool."""
    import inspect
    import database_postgres
    src = inspect.getsource(database_postgres.init_postgres)
    assert "ThreadedConnectionPool" in src and "SimpleConnectionPool(" not in src


# ── uploaded files: no stored XSS through a client-chosen content type ──
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24
PDF = b"%PDF-1.4\n" + b"x" * 20
HTML = b"<html><script>alert(1)</script></html>"
SVG = b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'


def test_validate_upload_rejects_active_types_and_mismatched_content():
    from safe_files import validate_upload
    for bad_type in ("text/html", "image/svg+xml", "application/xhtml+xml", "application/javascript", "text/xml", ""):
        with pytest.raises(HTTPException):
            validate_upload(bad_type, PNG)
    with pytest.raises(HTTPException):          # HTML labelled as an image
        validate_upload("image/png", HTML)
    with pytest.raises(HTTPException):          # SVG labelled as an image
        validate_upload("image/jpeg", SVG)
    assert validate_upload("IMAGE/PNG; charset=x", PNG) == "image/png"
    assert validate_upload("application/pdf", PDF) == "application/pdf"


def test_download_never_trusts_stored_type_and_adds_security_headers():
    from safe_files import safe_file_response
    # a legacy row: HTML stored with a text/html type -> forced download, opaque type
    r = safe_file_response(HTML, "text/html", 'evil".html')
    assert r.media_type == "application/octet-stream"
    assert r.headers["content-disposition"].startswith("attachment")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in r.headers["content-security-policy"]
    assert 'evil"' not in r.headers["content-disposition"].split("filename*")[0].replace('filename="evil_', "")
    # SVG stored as image/svg+xml -> never inline
    assert safe_file_response(SVG, "image/svg+xml", "a.svg").headers["content-disposition"].startswith("attachment")
    # a genuine PNG labelled text/html in the DB is shown by what it IS, not what the row says
    r = safe_file_response(PNG, "text/html", "p.png")
    assert r.media_type == "image/png" and r.headers["content-disposition"].startswith("inline")
    # download=True forces attachment even for PDFs
    assert safe_file_response(PDF, "application/pdf", "d.pdf", download=True).headers["content-disposition"].startswith("attachment")


def test_filename_is_sanitized():
    from safe_files import clean_filename, safe_file_response
    assert clean_filename('..\..\etc/pass"wd;<x>.pdf') == "pass_wd__x_.pdf"
    assert clean_filename("") == "fichier" and len(clean_filename("a" * 400)) <= 150
    r = safe_file_response(PDF, "application/pdf", 'x"\r\nSet-Cookie: a=b.pdf')
    assert "\r" not in r.headers["content-disposition"] and "\n" not in r.headers["content-disposition"]


def test_mfa_pending_token_is_not_a_session():
    from auth import create_mfa_challenge_token, decode_token
    tok = create_mfa_challenge_token(1, "ADMIN", "A", "B")
    with pytest.raises(HTTPException) as e:
        decode_token(tok)
    assert e.value.status_code == 401


def test_deactivated_or_demoted_account_is_checked_live(monkeypatch):
    import auth
    tok = auth.create_token(7, "ADMIN", "A", "B")
    monkeypatch.setattr(auth, "_load_account", lambda uid: (False, "ADMIN", None))
    with pytest.raises(HTTPException) as e:
        auth.decode_token(tok)
    assert e.value.status_code == 401
    monkeypatch.setattr(auth, "_load_account", lambda uid: "missing")
    with pytest.raises(HTTPException):
        auth.decode_token(tok)
    monkeypatch.setattr(auth, "_load_account", lambda uid: (True, "OPERATOR", None))
    assert auth.decode_token(tok)["role"] == "OPERATOR"
    monkeypatch.setattr(auth, "_load_account", lambda uid: None)   # DB unavailable: token trusted
    assert auth.decode_token(tok)["role"] == "ADMIN"


def test_recurring_charge_frequency():
    from routes.charges import est_due, prochaine_periode
    q = {"periodicite": 3, "mois_debut": "2026-02", "mois_fin": None, "actif": True}
    due = [m for m in ("2026-01", "2026-02", "2026-03", "2026-05", "2026-11", "2027-02") if est_due(q, m)]
    assert due == ["2026-02", "2026-05", "2026-11", "2027-02"]
    assert prochaine_periode(q, "2026-12") == "2027-02"
    an = {"periodicite": 12, "mois_debut": "2026-03", "mois_fin": "2027-12", "actif": True}
    assert est_due(an, "2027-03") and not est_due(an, "2028-03") and not est_due(an, "2027-04")
    assert est_due({"periodicite": 1}, "2026-12")          # old rows: monthly, no start
    assert prochaine_periode({**an, "actif": False}, "2026-12") is None
