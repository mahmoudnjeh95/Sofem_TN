"""Cookie sessions (session_cookie.py): opt-in httpOnly session, CSRF double submit, bearer clients untouched."""
import pytest

from password_policy import hash_password

PASSWORD = "Cookie-Test-Pass-2026!"
_n = [0]


def new_user(app, role="MANAGER"):
    _n[0] += 1
    name = f"cookie_user_{_n[0]}_{role.lower()}"
    uid = app.sql("""INSERT INTO users (username, nom, prenom, role, actif, password_hash, must_change_password)
                     VALUES (%s, 'Cookie', 'Tester', %s, TRUE, %s, FALSE) ON CONFLICT (username) DO UPDATE SET actif=TRUE
                     RETURNING id""", (name, role, hash_password(PASSWORD)), one=True)["id"]
    return {"id": uid, "username": name, "role": role}

COOKIE = {"X-Session-Mode": "cookie"}


@pytest.fixture(autouse=True)
def clean(pg_app):
    pg_app.sql("DELETE FROM login_failures")
    pg_app.client.cookies.clear()
    yield
    pg_app.client.cookies.clear()


def sign_in(app, u, headers=None):
    return app.client.post("/api/auth/login", json={"username": u["username"], "password": PASSWORD}, headers=headers or {})


def set_cookies(r):
    return [h for h in r.headers.get_list("set-cookie")]


def test_cookie_mode_sets_httponly_session_and_returns_no_token(pg_app):
    r = sign_in(pg_app, new_user(pg_app), COOKIE)
    assert r.status_code == 200 and "token" not in r.json() and r.json()["role"] == "MANAGER"
    c = {h.split("=", 1)[0]: h for h in set_cookies(r)}
    assert "HttpOnly" in c["sofem_session"] and "SameSite=Strict" in c["sofem_session"]
    assert "HttpOnly" not in c["sofem_csrf"]               # the page must read this one
    assert r.headers["cache-control"] == "no-store"


def test_default_clients_keep_the_bearer_token_and_get_no_cookie(pg_app):
    r = sign_in(pg_app, new_user(pg_app))
    assert r.json()["token"] and not set_cookies(r)


def test_cookie_authenticates_reads_and_writes_need_the_csrf_header(pg_app):
    u = new_user(pg_app)
    sign_in(pg_app, u, COOKIE)
    csrf = pg_app.client.cookies.get("sofem_csrf")
    assert pg_app.client.get("/api/auth/mfa/status").status_code == 200           # GET: cookie alone
    no = pg_app.client.post("/api/auth/mfa/enroll")                                 # POST without the header
    assert no.status_code == 403 and no.json()["code"] == "CSRF"
    bad = pg_app.client.post("/api/auth/mfa/enroll", headers={"X-CSRF-Token": "0" * 32})
    assert bad.status_code == 403
    ok = pg_app.client.post("/api/auth/mfa/enroll", headers={"X-CSRF-Token": csrf})
    assert ok.status_code == 200 and ok.json()["mfa_secret"]


def test_a_token_from_another_session_is_not_a_valid_csrf_token(pg_app):
    a, b = new_user(pg_app), new_user(pg_app)
    sign_in(pg_app, a, COOKIE)
    csrf_a = pg_app.client.cookies.get("sofem_csrf")
    pg_app.client.cookies.clear()
    sign_in(pg_app, b, COOKIE)
    assert pg_app.client.post("/api/auth/mfa/enroll", headers={"X-CSRF-Token": csrf_a}).status_code == 403


def test_an_explicit_authorization_header_wins_and_needs_no_csrf(pg_app):
    u = new_user(pg_app)
    tok = sign_in(pg_app, u).json()["token"]
    pg_app.client.cookies.set("sofem_session", "garbage")
    r = pg_app.client.post("/api/auth/mfa/enroll", headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 200


def test_logout_clears_both_cookies(pg_app):
    sign_in(pg_app, new_user(pg_app), COOKIE)
    r = pg_app.client.post("/api/auth/logout")
    assert r.status_code == 200
    assert all("Max-Age=0" in h for h in set_cookies(r)) and len(set_cookies(r)) == 2
    assert pg_app.client.get("/api/auth/mfa/status").status_code in (401, 403)


def test_a_forged_or_expired_cookie_is_just_an_invalid_token(pg_app):
    pg_app.client.cookies.set("sofem_session", "not.a.jwt")
    assert pg_app.client.get("/api/auth/mfa/status").status_code in (401, 403)


def test_cors_allows_the_new_headers(pg_app):
    r = pg_app.client.options("/api/auth/login", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
                                                          "Access-Control-Request-Headers": "x-csrf-token,x-session-mode"})
    assert r.status_code == 200
