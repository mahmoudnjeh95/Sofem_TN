"""Account changes reach every web worker within about a second (shared epoch), not after the cache lifetime."""
import pytest

import auth
import database_postgres as dbp


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    auth._live_cache.clear()
    auth._epoch.update(seen=None, checked=float("-inf"))
    monkeypatch.setattr(auth, "EPOCH_POLL", 0)          # look at the shared counter on every request
    yield
    auth._live_cache.clear()
    auth._epoch.update(seen=None, checked=float("-inf"))


def epoch(app):
    return app.sql("SELECT epoch FROM auth_state WHERE id = 1", one=True)["epoch"]


def me(app, role="MANAGER"):
    r = app.get("/api/auth/me", role=role)
    assert r.status_code == 200, r.text
    return r.json()


def other_worker_changes(app, role, new_role, bump=True):
    """What ANOTHER web process does when an admin changes an account: the row, and the shared counter."""
    app.sql("UPDATE users SET role = %s WHERE id = %s", (new_role, app.user_ids[role]))
    if bump:
        app.sql("UPDATE auth_state SET epoch = epoch + 1 WHERE id = 1")


def test_a_change_made_by_another_worker_is_seen_at_once(pg_app):
    assert me(pg_app)["role"] == "MANAGER"                                   # this worker now caches the account
    other_worker_changes(pg_app, "MANAGER", "FINANCE", bump=False)
    assert me(pg_app)["role"] == "MANAGER"                                   # without the counter: stale until the TTL, as before
    other_worker_changes(pg_app, "MANAGER", "FINANCE", bump=True)
    try:
        assert me(pg_app)["role"] == "FINANCE"                               # the counter moved: cache dropped, fresh read
    finally:
        pg_app.sql("UPDATE users SET role = 'MANAGER' WHERE id = %s", (pg_app.user_ids["MANAGER"],))
        pg_app.sql("UPDATE auth_state SET epoch = epoch + 1 WHERE id = 1")


def test_the_counter_is_only_read_once_per_poll_interval(pg_app, monkeypatch):
    monkeypatch.setattr(auth, "EPOCH_POLL", 3600)
    me(pg_app)                                                               # the first read sets the baseline
    other_worker_changes(pg_app, "MANAGER", "FINANCE", bump=True)
    try:
        assert me(pg_app)["role"] == "MANAGER"                               # not looked at again yet: no extra query per request
        auth._epoch["checked"] = -1e12                                       # the interval has passed
        assert me(pg_app)["role"] == "FINANCE"
    finally:
        pg_app.sql("UPDATE users SET role = 'MANAGER' WHERE id = %s", (pg_app.user_ids["MANAGER"],))
        pg_app.sql("UPDATE auth_state SET epoch = epoch + 1 WHERE id = 1")


def test_forgetting_a_user_raises_the_counter_for_everyone(pg_app):
    before = epoch(pg_app)
    auth.forget_user(pg_app.user_ids["MANAGER"])
    assert epoch(pg_app) == before + 1


def test_the_bump_belongs_to_the_callers_transaction(pg_app):
    """Raised together with the change, never before it: another worker must not re-read the old row."""
    before = epoch(pg_app)
    gen = dbp.get_db(); db = next(gen)
    try:
        auth.forget_user(pg_app.user_ids["MANAGER"], db)
        assert epoch(pg_app) == before                                       # not visible to others yet
        db.rollback()
        assert epoch(pg_app) == before                                       # change rolled back: nothing to announce
        auth.forget_user(pg_app.user_ids["MANAGER"], db)
        db.commit()
        assert epoch(pg_app) == before + 1                                   # visible exactly when the change is
    finally:
        gen.close()


def test_a_deactivated_account_is_refused_by_a_worker_that_still_cached_it(pg_app):
    # a throwaway account: the shared test users must survive
    uid = pg_app.sql("INSERT INTO users (username, nom, prenom, role, actif) VALUES ('epoch_tmp', 'Epoch', 'Tmp', 'MANAGER', TRUE) RETURNING id", one=True)["id"]
    headers = {"Authorization": "Bearer " + auth.create_token(uid, "MANAGER", "Epoch", "Tmp", mfa_verified=True)}
    assert pg_app.client.get("/api/auth/me", headers=headers).status_code == 200
    stale = dict(auth._live_cache)                                           # what the OTHER worker holds
    before = epoch(pg_app)
    assert pg_app.client.delete(f"/api/auth/users/{uid}", headers=pg_app.h("ADMIN")).status_code == 200
    assert epoch(pg_app) > before
    auth._live_cache.update(stale)                                           # the other worker never heard of it
    r = pg_app.client.get("/api/auth/me", headers=headers)
    assert r.status_code == 401                                              # it learns from the shared counter


def test_changing_a_role_through_the_api_raises_the_counter(pg_app):
    before = epoch(pg_app)
    uid = pg_app.user_ids["MANAGER"]
    r = pg_app.client.put(f"/api/auth/users/{uid}", headers=pg_app.h("ADMIN"), json={"role": "FINANCE"})
    try:
        assert r.status_code == 200, r.text
        assert epoch(pg_app) > before
    finally:
        pg_app.sql("UPDATE users SET role = 'MANAGER' WHERE id = %s", (uid,))
        pg_app.sql("UPDATE auth_state SET epoch = epoch + 1 WHERE id = 1")


def test_a_database_hiccup_never_breaks_authentication(pg_app, monkeypatch):
    import db_short

    def boom(fn):
        raise RuntimeError("database down")
    me(pg_app)
    monkeypatch.setattr(db_short, "with_conn", boom)
    auth._epoch["checked"] = 0.0
    assert me(pg_app)["role"] == "MANAGER"                                   # the counter cannot be read: the cache is kept
    auth.forget_user(pg_app.user_ids["MANAGER"])                             # and announcing a change cannot fail the caller


def test_a_missing_counter_table_does_not_break_the_callers_transaction(pg_app):
    pg_app.sql("ALTER TABLE auth_state RENAME TO auth_state_gone")
    gen = dbp.get_db(); db = next(gen)
    try:
        auth.forget_user(pg_app.user_ids["MANAGER"], db)                     # logs a warning, the transaction goes on
        cur = db.cursor(); cur.execute("SELECT 1"); assert cur.fetchone()[0] == 1
        db.rollback()
    finally:
        gen.close()
        pg_app.sql("ALTER TABLE auth_state_gone RENAME TO auth_state")
