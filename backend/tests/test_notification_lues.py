"""Server-side read state of notifications: scoped to the caller, idempotent, mark-all, pruning."""


def keys(app, role):
    r = app.get("/api/notifications/lues", role=role)
    assert r.status_code == 200, r.text
    return sorted(r.json()["keys"])


def test_scoped_to_user_and_idempotent(pg_app):
    r = pg_app.post("/api/notifications/lues", {"keys": ["retard:1:A", "stock:2:B"]}, role="MANAGER")
    assert r.status_code == 200 and r.json()["marked"] == 2
    again = pg_app.post("/api/notifications/lues", {"keys": ["retard:1:A"]}, role="MANAGER")
    assert again.status_code == 200
    assert keys(pg_app, "MANAGER") == ["retard:1:A", "stock:2:B"]
    assert keys(pg_app, "FINANCE") == []           # another user never sees / inherits it
    pg_app.post("/api/notifications/lues", {"keys": ["retard:1:A"]}, role="FINANCE")
    assert keys(pg_app, "FINANCE") == ["retard:1:A"]
    assert keys(pg_app, "MANAGER") == ["retard:1:A", "stock:2:B"]


def test_mark_all_and_dedupe(pg_app):
    ks = [f"da::{i}" for i in range(40)] + ["da::0"]
    r = pg_app.post("/api/notifications/lues", {"keys": ks}, role="ADMIN")
    assert r.status_code == 200 and r.json()["marked"] == 40
    assert len(keys(pg_app, "ADMIN")) == 40


def test_ignores_invalid_keys_and_rejects_oversize(pg_app):
    r = pg_app.post("/api/notifications/lues", {"keys": ["", "x" * 301, "ok:1:t"]}, role="FINANCE")
    assert r.status_code == 200 and r.json()["marked"] == 1
    assert pg_app.post("/api/notifications/lues", {"keys": ["k"] * 501}, role="FINANCE").status_code == 422


def test_prunes_old_rows(pg_app):
    uid = pg_app.user_ids["MANAGER"]
    pg_app.sql("INSERT INTO notification_lues (user_id, notif_key, lu_at) VALUES (%s,'old:1:x', NOW() - INTERVAL '120 days')", (uid,))
    assert "old:1:x" in keys(pg_app, "MANAGER")
    pg_app.post("/api/notifications/lues", {"keys": ["new:1:y"]}, role="MANAGER")
    assert "old:1:x" not in keys(pg_app, "MANAGER") and "new:1:y" in keys(pg_app, "MANAGER")


def test_requires_auth(pg_app):
    assert pg_app.client.get("/api/notifications/lues").status_code in (401, 403)
