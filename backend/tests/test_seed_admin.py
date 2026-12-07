"""seed_admin: the admin account comes from a secret, never from the repository."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SECRET_KEY", "test")

import password_policy as pp  # noqa: E402


class FakeDB:
    def __init__(self, row):
        self.row, self.calls = row, []

    def q(self, db, sql, params=None, fetch_one=False):
        return self.row

    def exe(self, db, sql, params=None):
        self.calls.append((sql, params))
        return 1


def run(monkeypatch, row, secret="Initial#Pass42"):
    if secret is None:
        monkeypatch.delenv("ADMIN_INITIAL_PASSWORD", raising=False)
    else:
        monkeypatch.setenv("ADMIN_INITIAL_PASSWORD", secret)
    f = FakeDB(row)
    return pp.seed_admin(None, f.q, f.exe), f.calls


def test_without_the_secret_nothing_is_written(monkeypatch):
    assert run(monkeypatch, None, secret=None) == ("no-secret", [])


def test_creates_admin_that_must_change_its_password(monkeypatch):
    outcome, calls = run(monkeypatch, None)
    assert outcome == "created" and len(calls) == 1
    sql, params = calls[0]
    assert "INSERT INTO users" in sql and "TRUE, TRUE" in sql      # must_change_password, actif
    assert pp.verify_password("Initial#Pass42", params[0])           # stored hashed, never in clear


def test_existing_admin_without_password_gets_it(monkeypatch):
    outcome, calls = run(monkeypatch, {"id": 7, "password_changed_at": None})
    assert outcome == "updated" and "must_change_password=TRUE" in calls[0][0] and calls[0][1][1] == 7


def test_admin_who_already_chose_a_password_is_left_alone(monkeypatch):
    assert run(monkeypatch, {"id": 7, "password_changed_at": "2026-12-01"}) == ("kept", [])
