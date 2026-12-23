"""Changing or resetting a password ends the sessions opened before it; the person who did it stays signed in."""
from datetime import datetime, timedelta, timezone

import jwt
import pytest

import auth
from password_policy import hash_password

OLD, NEW, NEWER = "Old-Password-2026!", "New-Password-2026!", "Newer-Password-2026!"
COOKIE = {"X-Session-Mode": "cookie"}
_n = [0]


@pytest.fixture(autouse=True)
def clean(pg_app):
    pg_app.sql("DELETE FROM login_failures")
    pg_app.client.cookies.clear()
    yield
    pg_app.client.cookies.clear()


def new_user(app, role="MANAGER"):
    _n[0] += 1
    name = f"pwd_user_{_n[0]}"
    uid = app.sql("""INSERT INTO users (username, nom, prenom, role, actif, password_hash, must_change_password)
                     VALUES (%s, 'Pwd', 'Tester', %s, TRUE, %s, FALSE) RETURNING id""", (name, role, hash_password(OLD)), one=True)["id"]
    return {"id": uid, "username": name}


def sign_in(app, u, password=OLD, headers=None):
    r = app.client.post("/api/auth/login", json={"username": u["username"], "password": password}, headers=headers or {})
    assert r.status_code == 200, r.text
    return r.json().get("token")


def status(app, token):
    return app.client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code


def change(app, token, current=OLD, new=NEW):
    return app.client.post("/api/auth/password/change", json={"current_password": current, "new_password": new},
                           headers={"Authorization": f"Bearer {token}"})


def legacy_token(uid, issued):
    """A session opened before this rule existed: no password mark, only its expiry tells when it was issued."""
    return jwt.encode({"sub": str(uid), "role": "MANAGER", "nom": "Pwd", "prenom": "T", "operateur_id": None,
                       "exp": issued + timedelta(hours=auth.TOKEN_EXPIRE_HOURS)}, auth.SECRET_KEY, algorithm=auth.ALGORITHM)


def test_own_change_ends_the_other_devices_and_keeps_this_one(pg_app):
    u = new_user(pg_app)
    here, elsewhere = sign_in(pg_app, u), sign_in(pg_app, u)
    assert status(pg_app, here) == status(pg_app, elsewhere) == 200
    r = change(pg_app, here)
    assert r.status_code == 200, r.text
    assert status(pg_app, elsewhere) == 401
    assert status(pg_app, r.json()["token"]) == 200


def test_own_change_in_a_cookie_session_renews_the_cookie(pg_app):
    u = new_user(pg_app)
    sign_in(pg_app, u, headers=COOKIE)
    c = pg_app.client
    before = c.cookies.get("sofem_session")
    r = c.post("/api/auth/password/change", json={"current_password": OLD, "new_password": NEW},
               headers={"X-CSRF-Token": c.cookies.get("sofem_csrf")})
    assert r.status_code == 200 and "token" not in r.json()                  # never readable by the page
    assert c.cookies.get("sofem_session") != before
    assert c.get("/api/auth/me").status_code == 200
    assert c.post("/api/auth/mfa/enroll", headers={"X-CSRF-Token": c.cookies.get("sofem_csrf")}).status_code == 200
    assert status(pg_app, before) == 401


def test_reset_by_an_administrator_ends_the_sessions(pg_app):
    u = new_user(pg_app)
    tok = sign_in(pg_app, u)
    assert status(pg_app, tok) == 200
    assert pg_app.put(f"/api/auth/users/{u['id']}", {"password": NEW}).status_code == 200
    assert status(pg_app, tok) == 401


def test_an_administrator_resetting_their_own_password_stays_signed_in(pg_app):
    u = new_user(pg_app, "ADMIN")
    tok, elsewhere = sign_in(pg_app, u), sign_in(pg_app, u)
    try:
        r = pg_app.client.put(f"/api/auth/users/{u['id']}", json={"password": NEW}, headers={"Authorization": f"Bearer {tok}"})
        assert r.status_code == 200, r.text
        assert status(pg_app, r.json()["token"]) == 200 and status(pg_app, elsewhere) == 401
    finally:
        pg_app.sql("UPDATE users SET actif=FALSE WHERE id=%s", (u["id"],))


def test_other_account_changes_do_not_sign_out(pg_app):
    u = new_user(pg_app)
    tok = sign_in(pg_app, u)
    assert pg_app.put(f"/api/auth/users/{u['id']}", {"nom": "Renamed"}).status_code == 200
    assert status(pg_app, tok) == 200


def test_sign_in_right_after_a_change_works_every_time(pg_app):
    """No clock is compared: a session opened in the same instant as the change is accepted."""
    u = new_user(pg_app)
    tok, cur = sign_in(pg_app, u), OLD
    for nxt in (NEW, NEWER, "Third-Password-2026!"):
        tok = change(pg_app, tok, cur, nxt).json()["token"]
        assert status(pg_app, tok) == 200 and status(pg_app, sign_in(pg_app, u, nxt)) == 200
        cur = nxt


def test_a_worker_with_an_old_cache_accepts_the_new_session(pg_app, monkeypatch):
    """Another worker may still hold the state from before the change: it must look again, not sign the person out."""
    monkeypatch.setattr(auth, "EPOCH_POLL", 3600)
    u = new_user(pg_app)
    tok = sign_in(pg_app, u)
    status(pg_app, tok)
    stale = dict(auth._live_cache)
    new = change(pg_app, tok).json()["token"]
    auth._live_cache.update(stale)
    assert status(pg_app, new) == 200


def test_sessions_open_during_the_deployment(pg_app):
    now = datetime.now(timezone.utc)
    u = new_user(pg_app)
    assert status(pg_app, legacy_token(u["id"], now - timedelta(hours=3))) == 200      # never changed: not signed out
    pg_app.sql("UPDATE users SET password_changed_at = now() - interval '5 hours' WHERE id=%s", (u["id"],))
    auth.forget_user(u["id"])
    assert status(pg_app, legacy_token(u["id"], now - timedelta(hours=3))) == 200      # changed before that sign-in
    assert status(pg_app, legacy_token(u["id"], now - timedelta(hours=5, seconds=1))) == 200   # same moment: rounding
    assert status(pg_app, legacy_token(u["id"], now - timedelta(hours=7))) == 401      # opened with the old password
