"""Two-factor authentication: sealed secrets, replay-proof codes, confirmed self-service enrolment, policy, recovery."""
import json
import re
import time
from datetime import date, timedelta

import pyotp
import pytest

import auth
import mfa
from password_policy import hash_password

PASSWORD = "Mfa-Test-Pass-2026!"


@pytest.fixture(autouse=True)
def clean(pg_app, monkeypatch):
    pg_app.sql("DELETE FROM login_failures")
    monkeypatch.delenv("MFA_REQUIRED_ROLES", raising=False)
    monkeypatch.delenv("MFA_GRACE_UNTIL", raising=False)
    yield


_n = [0]


def new_user(app, role="MANAGER"):
    """A throwaway account with a password (the shared test users must survive)."""
    _n[0] += 1
    name = f"mfa_user_{_n[0]}_{role.lower()}"
    uid = app.sql("""INSERT INTO users (username, nom, prenom, role, actif, password_hash, must_change_password)
                     VALUES (%s, 'Mfa', 'Tester', %s, TRUE, %s, FALSE) RETURNING id""", (name, role, hash_password(PASSWORD)), one=True)["id"]
    return {"id": uid, "username": name, "role": role}


def login(app, u, code=None):
    body = {"username": u["username"], "password": PASSWORD}
    if code is not None:
        body["mfa_code"] = code
    return app.client.post("/api/auth/login", json=body)


def bearer(app, u):
    r = login(app, u)
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["token"]}


def enrol(app, u, step_offset=0):
    """Whole self-service enrolment; returns (secret, backup codes). The confirming code is for the current step + offset."""
    h = bearer(app, u)
    start = app.client.post("/api/auth/mfa/enroll", headers=h)
    assert start.status_code == 200, start.text
    secret = start.json()["mfa_secret"]
    code = pyotp.TOTP(secret).at(time.time() + 30 * step_offset)
    done = app.client.post("/api/auth/mfa/confirm", headers=h, json={"code": code})
    assert done.status_code == 200, done.text
    return secret, done.json()["backup_codes"]


def row(app, u):
    return app.sql("SELECT * FROM users WHERE id=%s", (u["id"],), one=True)


def code_at(secret, k):
    return pyotp.TOTP(secret).at(time.time() + 30 * k)


def fresh_window(app, u):
    """Pretend time has moved on: the last accepted step is forgotten (a real code is good once per 30 s)."""
    app.sql("UPDATE users SET mfa_last_step = mfa_last_step - 10 WHERE id=%s", (u["id"],))


# ── secrets at rest ──────────────────────────────────────────────────────────────────────────

def test_the_secret_and_the_backup_codes_are_never_stored_in_clear(pg_app):
    u = new_user(pg_app)
    secret, codes = enrol(pg_app, u)
    r = row(pg_app, u)
    assert r["mfa_secret"].startswith("enc1:") and secret not in r["mfa_secret"]
    assert mfa.unseal(r["mfa_secret"]) == secret
    stored = json.loads(r["mfa_backup_codes"])
    assert len(stored) == len(codes) == 8 and all(c.startswith("bc1:") for c in stored)
    flat = r["mfa_backup_codes"]
    assert not any(c.replace("-", "") in flat for c in codes)              # no clear code anywhere in the column
    assert r["mfa_pending_secret"] is None and r["mfa_enrolled_at"] is not None


def test_a_sealed_secret_is_unreadable_with_another_key(monkeypatch):
    sealed = mfa.seal("JBSWY3DPEHPK3PXP")
    assert mfa.unseal(sealed) == "JBSWY3DPEHPK3PXP"
    monkeypatch.setattr(mfa, "SECRET_KEY", "a-different-key")
    assert mfa.unseal(sealed) is None                                       # the user must re-enrol, nobody is let in
    assert mfa.unseal(None) is None and mfa.unseal("") is None


def test_no_response_ever_carries_a_secret(pg_app):
    u = new_user(pg_app, "FINANCE")
    enrol(pg_app, u)
    leak = ("mfa_secret", "mfa_pending_secret", "mfa_backup_codes", "password_hash", "pin_hash", "mfa_last_step")
    for path in ("/api/auth/users", "/api/auth/me", "/api/auth/mfa/status"):
        body = pg_app.get(path, role="ADMIN").text
        assert not [k for k in leak if k in body], (path, [k for k in leak if k in body])
    assert row(pg_app, u)["mfa_secret"] not in pg_app.get("/api/auth/users", role="ADMIN").text


# ── self-service enrolment, confirmed ────────────────────────────────────────────────────────

def test_enrolment_is_confirmed_with_a_real_code_before_mfa_turns_on(pg_app):
    u = new_user(pg_app)
    h = bearer(pg_app, u)
    start = pg_app.client.post("/api/auth/mfa/enroll", headers=h).json()
    assert start["otpauth_uri"].startswith("otpauth://totp/") and "SOFEM" in start["otpauth_uri"]
    assert start["qr_svg"].startswith("<svg") and "<path" in start["qr_svg"] and "<script" not in start["qr_svg"]
    assert pg_app.get("/api/auth/mfa/status", role="ADMIN").status_code == 200
    me = pg_app.client.get("/api/auth/mfa/status", headers=h).json()
    assert me["enabled"] is False and row(pg_app, u)["mfa_enabled"] is False        # scanned, not confirmed: nothing changes
    assert login(pg_app, u).status_code == 200                                      # and nobody is locked out meanwhile
    bad = pg_app.client.post("/api/auth/mfa/confirm", headers=h, json={"code": "000000"})
    assert bad.status_code == 401 and row(pg_app, u)["mfa_enabled"] is False
    ok = pg_app.client.post("/api/auth/mfa/confirm", headers=h, json={"code": code_at(start["mfa_secret"], 0)})
    assert ok.status_code == 200 and len(ok.json()["backup_codes"]) == 8
    assert all(re.fullmatch(r"[A-Z2-9]{5}-[A-Z2-9]{5}", c) for c in ok.json()["backup_codes"])
    status = pg_app.client.post("/api/auth/mfa/enroll", headers=h)
    assert status.status_code == 409                                                 # already on: no silent re-keying
    me = pg_app.client.get("/api/auth/mfa/status", headers=h).json()
    assert me["enabled"] is True and me["backup_codes_left"] == 8 and me["enrolled_at"]


def test_an_unconfirmed_enrolment_expires(pg_app):
    u = new_user(pg_app)
    h = bearer(pg_app, u)
    secret = pg_app.client.post("/api/auth/mfa/enroll", headers=h).json()["mfa_secret"]
    pg_app.sql("UPDATE users SET mfa_pending_at = now() - interval '1 hour' WHERE id=%s", (u["id"],))
    assert pg_app.client.post("/api/auth/mfa/confirm", headers=h, json={"code": code_at(secret, 0)}).status_code == 401


def test_each_user_only_ever_touches_their_own_account(pg_app):
    a, b = new_user(pg_app), new_user(pg_app, "FINANCE")
    secret_a, _ = enrol(pg_app, a)
    hb = bearer(pg_app, b)
    assert pg_app.client.get("/api/auth/mfa/status", headers=hb).json()["enabled"] is False
    # B cannot disable A's MFA, and B's own code does not work against A
    assert pg_app.client.post("/api/auth/mfa/disable", headers=hb, json={"code": code_at(secret_a, 1)}).status_code == 409
    assert row(pg_app, a)["mfa_enabled"] is True


def test_the_enrolment_routes_need_a_session(pg_app):
    for method, path in (("GET", "/api/auth/mfa/status"), ("POST", "/api/auth/mfa/enroll"), ("POST", "/api/auth/mfa/confirm"),
                         ("POST", "/api/auth/mfa/disable"), ("POST", "/api/auth/mfa/backup-codes")):
        r = pg_app.client.request(method, path, json={"code": "123456"} if method == "POST" else None)
        assert r.status_code in (401, 403), (path, r.status_code)


# ── signing in with MFA: replay, backup codes ────────────────────────────────────────────────

def test_login_asks_for_the_code_and_accepts_a_good_one(pg_app):
    u = new_user(pg_app)
    secret, _ = enrol(pg_app, u)
    challenge = login(pg_app, u)
    assert challenge.status_code == 401 and challenge.json()["error"]["mfa_required"] is True
    assert login(pg_app, u, "123456").status_code == 401
    ok = login(pg_app, u, code_at(secret, 1))
    assert ok.status_code == 200 and ok.json()["mfa_enabled"] is True


def test_a_code_that_was_used_cannot_be_used_again(pg_app):
    u = new_user(pg_app)
    secret, _ = enrol(pg_app, u)
    code = code_at(secret, 1)
    assert login(pg_app, u, code).status_code == 200
    replay = login(pg_app, u, code)
    assert replay.status_code == 401                                                # seen once: never again, inside its window
    assert login(pg_app, u, code_at(secret, 0)).status_code == 401                  # an OLDER step than the one accepted: refused too


def test_the_code_used_to_confirm_enrolment_cannot_be_replayed_to_sign_in(pg_app):
    u = new_user(pg_app)
    secret, _ = enrol(pg_app, u, step_offset=0)
    assert login(pg_app, u, code_at(secret, 0)).status_code == 401


def test_two_simultaneous_requests_cannot_both_spend_one_code(pg_app):
    import threading
    u = new_user(pg_app)
    secret, _ = enrol(pg_app, u)
    code, results = code_at(secret, 1), []
    threads = [threading.Thread(target=lambda: results.append(login(pg_app, u, code).status_code)) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(results) == [200, 401, 401, 401]


def test_a_backup_code_works_once_and_is_consumed(pg_app):
    u = new_user(pg_app)
    _, codes = enrol(pg_app, u)
    assert login(pg_app, u, codes[0]).status_code == 200
    assert login(pg_app, u, codes[0]).status_code == 401                            # used up
    assert login(pg_app, u, codes[1].replace("-", "").lower()).status_code == 200   # typed without the dash, lower case
    assert mfa.codes_left(row(pg_app, u)["mfa_backup_codes"]) == 6


def test_backup_codes_can_be_renewed_with_a_current_code(pg_app):
    u = new_user(pg_app)
    secret, old = enrol(pg_app, u)
    h = {"Authorization": "Bearer " + login(pg_app, u, code_at(secret, 1)).json()["token"]}
    assert pg_app.client.post("/api/auth/mfa/backup-codes", headers=h, json={"code": "000000"}).status_code == 401
    fresh_window(pg_app, u)                                                          # a later moment: the same step is good again
    r = pg_app.client.post("/api/auth/mfa/backup-codes", headers=h, json={"code": code_at(secret, 1)})
    assert r.status_code == 200 and len(r.json()["backup_codes"]) == 8 and not set(r.json()["backup_codes"]) & set(old)
    assert login(pg_app, u, old[0]).status_code == 401                              # the old ones are dead
    assert login(pg_app, u, r.json()["backup_codes"][0]).status_code == 200


def test_guessing_codes_is_rate_limited(pg_app):
    u = new_user(pg_app)
    enrol(pg_app, u)
    codes = [login(pg_app, u, f"{i:06d}").status_code for i in range(11)]
    assert 429 in codes                                                              # locked out long before 1,000,000 guesses


# ── the totp primitive ───────────────────────────────────────────────────────────────────────

def test_totp_window_and_step_rules():
    s = pyotp.random_base32()
    t = pyotp.TOTP(s)
    now = 1_900_000_000.0
    step = int(now // 30)
    assert mfa.totp_step(s, t.at(now), None, now) == step
    assert mfa.totp_step(s, t.at(now - 30), None, now) == step - 1                    # a little clock drift is fine
    assert mfa.totp_step(s, t.at(now + 30), None, now) == step + 1
    assert mfa.totp_step(s, t.at(now - 60), None, now) is None                        # too old
    assert mfa.totp_step(s, t.at(now + 60), None, now) is None
    assert mfa.totp_step(s, t.at(now), step, now) is None                             # that step was already spent
    assert mfa.totp_step(s, t.at(now), step - 1, now) == step
    for bad in ("", "12345", "1234567", "abcdef", None):
        assert mfa.totp_step(s, bad, None, now) is None
    assert mfa.totp_step(s, " " + t.at(now)[:3] + " " + t.at(now)[3:] + " ", None, now) == step      # spaces typed by people


# ── policy: required roles, grace period, no lock-out ────────────────────────────────────────

def test_without_a_policy_nothing_changes(pg_app):
    u = new_user(pg_app, "FINANCE")
    r = login(pg_app, u)
    assert r.status_code == 200 and r.json()["mfa_setup_due"] is None


def test_during_the_grace_period_a_required_role_signs_in_and_is_told_to_enrol(pg_app, monkeypatch):
    monkeypatch.setenv("MFA_REQUIRED_ROLES", "ADMIN,FINANCE")
    monkeypatch.setenv("MFA_GRACE_UNTIL", str(date.today() + timedelta(days=10)))
    r = login(pg_app, new_user(pg_app, "FINANCE"))
    assert r.status_code == 200 and r.json()["mfa_setup_due"] == str(date.today() + timedelta(days=10))
    assert login(pg_app, new_user(pg_app, "MANAGER")).json()["mfa_setup_due"] is None          # not a required role
    other = login(pg_app, new_user(pg_app, "FINANCE"))
    assert other.status_code == 200
    monkeypatch.setenv("MFA_GRACE_UNTIL", str(date.today()))                                    # the last day still counts
    assert login(pg_app, new_user(pg_app, "ADMIN")).status_code == 200


def test_after_the_grace_period_sign_in_leads_into_enrolment_and_nobody_is_locked_out(pg_app, monkeypatch):
    monkeypatch.setenv("MFA_REQUIRED_ROLES", "FINANCE")
    monkeypatch.setenv("MFA_GRACE_UNTIL", str(date.today() - timedelta(days=1)))
    u = new_user(pg_app, "FINANCE")
    blocked = login(pg_app, u)
    assert blocked.status_code == 403
    detail = blocked.json()["error"]
    assert detail["mfa_setup_required"] is True and detail["mfa_setup_token"]
    assert "token" not in blocked.json() and "session" not in blocked.text.lower()              # no session yet
    token = detail["mfa_setup_token"]

    start = pg_app.client.post("/api/auth/mfa/setup/start", json={"setup_token": token})          # public: no Authorization header
    assert start.status_code == 200 and start.json()["qr_svg"].startswith("<svg")
    secret = start.json()["mfa_secret"]
    wrong = pg_app.client.post("/api/auth/mfa/setup/finish", json={"setup_token": token, "code": "000000"})
    assert wrong.status_code == 401 and row(pg_app, u)["mfa_enabled"] is False
    done = pg_app.client.post("/api/auth/mfa/setup/finish", json={"setup_token": token, "code": code_at(secret, 0)})
    assert done.status_code == 200
    body = done.json()
    assert body["token"] and body["role"] == "FINANCE" and len(body["backup_codes"]) == 8 and body["mfa_enabled"] is True
    assert pg_app.client.get("/api/auth/me", headers={"Authorization": "Bearer " + body["token"]}).status_code == 200

    # from now on the account signs in with its code, and the setup token is spent
    assert login(pg_app, u).status_code == 401
    assert login(pg_app, u, code_at(secret, 1)).status_code == 200
    again = pg_app.client.post("/api/auth/mfa/setup/start", json={"setup_token": token})
    assert again.status_code == 401


def test_setup_tokens_are_only_good_for_their_purpose(pg_app, monkeypatch):
    u = new_user(pg_app, "FINANCE")
    pw_token = auth.create_signed_state({"purpose": "password_setup", "sub": str(u["id"]), "fp": "x"})
    for token in ("garbage", pw_token, auth.create_signed_state({"purpose": "mfa_setup", "sub": str(u["id"]), "fp": "wrong"}),
                  auth.create_signed_state({"purpose": "mfa_setup", "sub": "999999", "fp": "x"})):
        assert pg_app.client.post("/api/auth/mfa/setup/start", json={"setup_token": token}).status_code == 401
    session = bearer(pg_app, u)["Authorization"].split(" ")[1]
    assert pg_app.client.post("/api/auth/mfa/setup/start", json={"setup_token": session}).status_code == 401     # a session is not a setup token


def test_a_setup_token_dies_when_the_password_changes(pg_app, monkeypatch):
    monkeypatch.setenv("MFA_REQUIRED_ROLES", "FINANCE")
    monkeypatch.setenv("MFA_GRACE_UNTIL", str(date.today() - timedelta(days=1)))
    u = new_user(pg_app, "FINANCE")
    token = login(pg_app, u).json()["error"]["mfa_setup_token"]
    pg_app.sql("UPDATE users SET password_hash=%s WHERE id=%s", (hash_password("Another-Pass-2026!"), u["id"]))
    assert pg_app.client.post("/api/auth/mfa/setup/start", json={"setup_token": token}).status_code == 401


def test_guessing_the_enrolment_code_is_rate_limited(pg_app, monkeypatch):
    monkeypatch.setenv("MFA_REQUIRED_ROLES", "FINANCE")
    monkeypatch.setenv("MFA_GRACE_UNTIL", str(date.today() - timedelta(days=1)))
    u = new_user(pg_app, "FINANCE")
    token = login(pg_app, u).json()["error"]["mfa_setup_token"]
    pg_app.client.post("/api/auth/mfa/setup/start", json={"setup_token": token})
    codes = [pg_app.client.post("/api/auth/mfa/setup/finish", json={"setup_token": token, "code": f"{i:06d}"}).status_code for i in range(11)]
    assert 429 in codes


# ── turning MFA off, and recovery ────────────────────────────────────────────────────────────

def test_a_user_can_turn_their_own_mfa_off_with_a_code_unless_the_role_requires_it(pg_app, monkeypatch):
    u = new_user(pg_app)
    secret, _ = enrol(pg_app, u)
    h = bearer(pg_app, u) if False else {"Authorization": "Bearer " + login(pg_app, u, code_at(secret, 1)).json()["token"]}
    assert pg_app.client.post("/api/auth/mfa/disable", headers=h, json={"code": "000000"}).status_code == 401
    monkeypatch.setenv("MFA_REQUIRED_ROLES", "MANAGER")
    assert pg_app.client.post("/api/auth/mfa/disable", headers=h, json={"code": "123456"}).status_code == 403   # required: not even asked
    monkeypatch.delenv("MFA_REQUIRED_ROLES")
    fresh_window(pg_app, u)
    off = pg_app.client.post("/api/auth/mfa/disable", headers=h, json={"code": code_at(secret, 1)})
    assert off.status_code == 200
    r = row(pg_app, u)
    assert r["mfa_enabled"] is False and r["mfa_secret"] is None and r["mfa_backup_codes"] is None
    assert login(pg_app, u).status_code == 200


def test_an_administrator_resets_but_never_enrols(pg_app):
    u = new_user(pg_app, "FINANCE")
    plain = new_user(pg_app, "FINANCE")
    secret, _ = enrol(pg_app, u)
    assert pg_app.post(f"/api/auth/users/{u['id']}/mfa/setup", role="ADMIN").status_code in (404, 405)   # the old endpoint is gone
    put = pg_app.client.put(f"/api/auth/users/{plain['id']}", headers=pg_app.h("ADMIN"), json={"mfa_enabled": True})
    assert put.status_code == 400 and "lui-même" in put.text and row(pg_app, plain)["mfa_enabled"] is False   # cannot be switched ON for somebody
    same = pg_app.client.put(f"/api/auth/users/{u['id']}", headers=pg_app.h("ADMIN"), json={"mfa_enabled": True})
    assert same.status_code == 200 and row(pg_app, u)["mfa_enabled"] is True                              # already on: a harmless no-op
    created = pg_app.post("/api/auth/users", {"nom": "N", "prenom": "P", "role": "OPERATOR", "password": "Some-Pass-2026!x", "mfa_enabled": True})
    assert created.status_code == 400
    reset = pg_app.post(f"/api/auth/users/{u['id']}/mfa/disable", role="ADMIN")
    assert reset.status_code == 200
    r = row(pg_app, u)
    assert r["mfa_enabled"] is False and r["mfa_secret"] is None and r["mfa_last_step"] is None and r["mfa_pending_secret"] is None
    assert login(pg_app, u).status_code == 200                                                            # back to a plain sign-in
    assert pg_app.post(f"/api/auth/users/{u['id']}/mfa/disable", role="MANAGER").status_code == 403       # only an administrator resets


def test_an_administrator_turning_it_off_through_the_user_form_wipes_the_secret_too(pg_app):
    u = new_user(pg_app)
    enrol(pg_app, u)
    r = pg_app.client.put(f"/api/auth/users/{u['id']}", headers=pg_app.h("ADMIN"), json={"mfa_enabled": False})
    assert r.status_code == 200
    assert row(pg_app, u)["mfa_secret"] is None and row(pg_app, u)["mfa_enabled"] is False


def test_the_users_list_says_who_has_to_enrol(pg_app, monkeypatch):
    monkeypatch.setenv("MFA_REQUIRED_ROLES", "FINANCE")
    u = new_user(pg_app, "FINANCE")
    rows = {r["id"]: r for r in pg_app.get("/api/auth/users", role="ADMIN").json()}
    assert rows[u["id"]]["mfa_required"] is True and rows[u["id"]]["mfa_enabled"] is False
    other = new_user(pg_app, "MANAGER")
    rows = {r["id"]: r for r in pg_app.get("/api/auth/users", role="ADMIN").json()}
    assert rows[other["id"]]["mfa_required"] is False


def test_every_mfa_change_is_in_the_activity_log(pg_app):
    u = new_user(pg_app)
    secret, _ = enrol(pg_app, u)
    pg_app.post(f"/api/auth/users/{u['id']}/mfa/disable", role="ADMIN")
    rows = pg_app.sql("SELECT changes_summary FROM audit_log WHERE entity_type='USER' AND changes_summary LIKE %s ORDER BY id", (f"MFA % {u['username']}",))
    text = " | ".join(r["changes_summary"] for r in rows)
    assert "activée" in text and "réinitialisée" in text
    assert secret not in text


# ── existing accounts: clear-text secrets are sealed at start-up ──────────────────────────────

def test_secrets_stored_before_this_change_are_sealed_and_still_work(pg_app):
    u = new_user(pg_app)
    secret = pyotp.random_base32()
    legacy_codes = ["ABCDEFGHJK", "LMNPQRSTUV"]
    pg_app.sql("UPDATE users SET mfa_enabled=TRUE, mfa_secret=%s, mfa_backup_codes=%s WHERE id=%s", (secret, json.dumps(legacy_codes), u["id"]))
    assert login(pg_app, u, code_at(secret, 0)).status_code == 200                  # a clear-text secret still verifies

    import database_postgres as dbp
    gen = dbp.get_db(); db = next(gen)
    try:
        assert mfa.upgrade_legacy(db) >= 1
        assert mfa.upgrade_legacy(db) == 0                                           # idempotent
    finally:
        db.commit(); gen.close()
    r = row(pg_app, u)
    assert r["mfa_secret"].startswith("enc1:") and secret not in r["mfa_secret"]
    assert all(c.startswith("bc1:") for c in json.loads(r["mfa_backup_codes"])) and "ABCDEFGHJK" not in r["mfa_backup_codes"]
    fresh_window(pg_app, u)
    pg_app.sql("UPDATE users SET mfa_last_step = NULL WHERE id=%s", (u["id"],))
    assert login(pg_app, u, code_at(secret, 0)).status_code == 200                  # the sealed secret verifies
    assert login(pg_app, u, "ABCDEFGHJK").status_code == 200                        # a legacy backup code, now hashed, still counts once
    assert login(pg_app, u, "ABCDEFGHJK").status_code == 401


def test_a_legacy_clear_text_backup_code_works_before_the_upgrade_runs(pg_app):
    u = new_user(pg_app)
    secret = pyotp.random_base32()
    pg_app.sql("UPDATE users SET mfa_enabled=TRUE, mfa_secret=%s, mfa_backup_codes=%s WHERE id=%s", (secret, json.dumps(["ABCDEFGHJK", "LMNPQRSTUV"]), u["id"]))
    assert login(pg_app, u, "LMNPQRSTUV").status_code == 200
    left = json.loads(row(pg_app, u)["mfa_backup_codes"])
    assert len(left) == 1 and left[0].startswith("bc1:")                            # the remaining one was hashed on the way out


def test_the_qr_code_encodes_the_enrolment_uri():
    uri = mfa.provisioning_uri("JBSWY3DPEHPK3PXP", "a@b.c")
    svg = mfa.qr_svg(uri)
    assert svg == mfa.qr_svg(uri) and 'viewBox="0 0 ' in svg and svg.count("<svg") == 1
    assert "JBSWY3DPEHPK3PXP" not in svg                                             # the secret is drawn, not written out as text
    assert mfa.qr_svg("a") != mfa.qr_svg("b")


def test_a_bad_grace_date_does_not_open_a_loophole(monkeypatch):
    monkeypatch.setenv("MFA_REQUIRED_ROLES", "ADMIN")
    for junk in ("soon", "2026-13-45", "31/12/2026"):
        monkeypatch.setenv("MFA_GRACE_UNTIL", junk)
        p = mfa.policy("ADMIN")
        assert p.required and not p.in_grace and p.grace_until is None             # an unreadable date means NO grace, never a free pass
