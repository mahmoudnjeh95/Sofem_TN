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


PUBLIC = {("POST", "/login"), ("GET", "/sso/config"), ("GET", "/sso/login"),
          ("GET", "/sso/callback"), ("GET", "/roles")}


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
            if os.path.basename(f) == "auth_routes.py" and key in PUBLIC:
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
