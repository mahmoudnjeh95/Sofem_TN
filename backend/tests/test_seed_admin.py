"""seed_admin: the admin account comes from a secret, never from the repository."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SECRET_KEY", "test")

import password_policy as pp  # noqa: E402

SECRET = "Initial#Pass42"


class FakeDB:
    def __init__(self, rows):
        self.rows, self.calls = rows, []

    def q(self, db, sql, params=None, fetch_one=False):
        return self.rows

    def exe(self, db, sql, params=None):
        self.calls.append((sql, params))
        return 1


def run(monkeypatch, rows, secret=SECRET, reset=False):
    for k, v in (("ADMIN_INITIAL_PASSWORD", secret), ("ADMIN_RESET_PASSWORD", "1" if reset else None)):
        if v is None:
            monkeypatch.delenv(k, raising=False)
        else:
            monkeypatch.setenv(k, v)
    f = FakeDB(rows)
    return pp.seed_admin(None, f.q, f.exe), f.calls


def admin(**kw):
    row = {"id": 7, "username": "admin", "actif": True, "password_hash": None,
           "password_changed_at": None, "must_change_password": False}
    row.update(kw)
    return row


def test_without_the_secret_nothing_is_written(monkeypatch):
    assert run(monkeypatch, [], secret=None) == ("no-secret", [])


def test_creates_admin_that_must_change_its_password(monkeypatch):
    outcome, calls = run(monkeypatch, [])
    assert outcome == "created" and len(calls) == 1
    sql, params = calls[0]
    assert "INSERT INTO users" in sql and "TRUE, TRUE" in sql      # must_change_password, actif
    assert pp.verify_password(SECRET, params[0])                     # stored hashed, never in clear


def test_existing_admin_without_password_gets_it(monkeypatch):
    outcome, calls = run(monkeypatch, [admin()])
    assert outcome == "updated" and "must_change_password=TRUE" in calls[0][0] and calls[0][1][1] == 7


def test_a_changed_secret_applies_until_the_first_sign_in(monkeypatch):
    seeded = admin(password_hash=pp.hash_password("Old#Secret11"), password_changed_at="2026-12-07", must_change_password=True)
    outcome, calls = run(monkeypatch, [seeded])
    assert outcome == "updated" and pp.verify_password(SECRET, calls[0][1][0])


def test_same_secret_on_restart_writes_nothing(monkeypatch):
    seeded = admin(password_hash=pp.hash_password(SECRET), password_changed_at="2026-12-07", must_change_password=True)
    assert run(monkeypatch, [seeded]) == ("unchanged", [])


def test_admin_who_chose_a_password_is_left_alone(monkeypatch):
    own = admin(password_hash=pp.hash_password("Mine#Own2026"), password_changed_at="2026-12-07")
    assert run(monkeypatch, [own]) == ("kept", [])


def test_break_glass_reset_forces_the_secret_and_clears_mfa_and_lockout(monkeypatch):
    own = admin(password_hash=pp.hash_password("Mine#Own2026"), password_changed_at="2026-12-07")
    outcome, calls = run(monkeypatch, [own], reset=True)
    assert outcome == "reset"
    assert "mfa_enabled=FALSE" in calls[0][0] and pp.verify_password(SECRET, calls[0][1][0])
    assert "login_failures" in calls[1][0]


def test_with_duplicates_the_row_sign_in_uses_is_seeded(monkeypatch):
    outcome, calls = run(monkeypatch, [admin(id=3), admin(id=9, actif=False)])
    assert outcome == "updated" and calls[0][1][1] == 3
