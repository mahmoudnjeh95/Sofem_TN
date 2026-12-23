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


def test_a_count_alert_changes_identity_when_its_items_change(pg_app):
    """Three requests read, all replaced by three others: same count, but a new alert (the read key uses `ref`)."""
    def ref():
        return next(n for n in pg_app.get("/api/notifications").json()["items"] if n["type"] == "da")

    def add(n):
        return [pg_app.sql("""INSERT INTO demandes_achat (numero, description, quantite, unite, statut)
                              VALUES (%s,'x',1,'u','EN_ATTENTE') RETURNING id""", (f"DA-LU-{n}-{i}",), one=True)["id"] for i in range(3)]
    a = add(1)
    try:
        first = ref()
        assert ref()["ref"] == first["ref"]                       # stable while nothing changes
        pg_app.sql("UPDATE demandes_achat SET statut='APPROUVEE' WHERE id = ANY(%s)", (a,))
        a += add(2)
        second = ref()
        assert second["title"] == first["title"] and second["ref"] != first["ref"]
    finally:
        pg_app.sql("DELETE FROM demandes_achat WHERE id = ANY(%s)", (a,))


def test_a_new_purchase_request_is_announced(pg_app):
    """Requests are created DRAFT (page, MRP) or PENDING (work order): the alert used to look for EN_ATTENTE only."""
    def n():
        return next((x["params"]["n"] for x in pg_app.get("/api/notifications").json()["items"] if x["type"] == "da"), 0)
    before, made = n(), []
    try:
        for statut in ("DRAFT", "PENDING", "ORDERED"):
            made.append(pg_app.sql("""INSERT INTO demandes_achat (numero, description, quantite, unite, statut)
                                      VALUES (%s,'x',1,'u',%s) RETURNING id""", (f"DA-NEW-{statut}", statut), one=True)["id"])
        assert n() == before + 2
    finally:
        pg_app.sql("DELETE FROM demandes_achat WHERE id = ANY(%s)", (made,))
