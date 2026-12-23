"""Home page counts cover every work order, and a workshop chief is only told about the orders he can open."""
import auth


def user(app, name, role):
    uid = app.sql("INSERT INTO users (username, nom, prenom, role, actif) VALUES (%s,%s,'T',%s,TRUE) RETURNING id", (name, name, role), one=True)["id"]
    app.tokens[name] = auth.create_token(uid, role, name, "T", mfa_verified=True)
    return uid


def product(app):
    return app.sql("INSERT INTO produits (code, nom) VALUES ('DSH-'||floor(random()*1e9)::text, 'Bague') RETURNING id", one=True)["id"]


def order(app, prod, numero, statut="APPROVED", due=30, chef=None, prio="NORMAL", age="0 days"):
    return app.sql("""INSERT INTO ordres_fabrication (numero, produit_id, quantite, priorite, statut, date_echeance, chef_projet_id, created_at)
                      VALUES (%s,%s,1,%s,%s, CURRENT_DATE + %s::int, %s, now() - %s::interval) RETURNING id""",
                   (numero, prod, prio, statut, due, chef, age), one=True)["id"]


def test_old_drafts_and_late_orders_are_not_missed(pg_app):
    p = product(pg_app)
    before = pg_app.get("/api/dashboard").json()["a_approuver"]
    old_draft = order(pg_app, p, "OF-DSH-OLD", "DRAFT", age="400 days")
    late = order(pg_app, p, "OF-DSH-LATE", "IN_PROGRESS", due=-3000, age="399 days")
    done = order(pg_app, p, "OF-DSH-DONE", "COMPLETED", due=-4000)
    recent = [order(pg_app, p, f"OF-DSH-{i}") for i in range(105)]
    try:
        d = pg_app.get("/api/dashboard").json()
        assert d["a_approuver"] == before + 1
        first = d["a_surveiller"][0]
        assert first["numero"] == "OF-DSH-LATE" and first["retard"] is True and first["produit_nom"] == "Bague"
        assert len(d["a_surveiller"]) <= 8 and "OF-DSH-DONE" not in [o["numero"] for o in d["a_surveiller"]]
    finally:
        pg_app.sql("DELETE FROM ordres_fabrication WHERE id = ANY(%s)", ([old_draft, late, done, *recent],))


def test_a_chief_sees_neither_the_count_nor_the_alerts_of_another_chief(pg_app):
    me, other, p = user(pg_app, "dsh_chef_a", "CHEF_ATELIER"), user(pg_app, "dsh_chef_b", "CHEF_ATELIER"), product(pg_app)
    made = [order(pg_app, p, "OF-MINE", due=-3500, chef=me), order(pg_app, p, "OF-THEIRS", due=-3600, chef=other),
            order(pg_app, p, "OF-FREE", due=-3400), order(pg_app, p, "OF-THEIRS-SOON", due=0, chef=other),
            order(pg_app, p, "OF-THEIRS-URG", due=-3700, chef=other, prio="URGENT"), order(pg_app, p, "OF-DRAFT-B", "DRAFT", chef=other)]
    try:
        assert "OF-THEIRS-URG" in str(pg_app.get("/api/notifications").json())
        items = str(pg_app.get("/api/notifications", role="dsh_chef_a").json()["items"])
        assert "OF-MINE" in items and "OF-FREE" in items
        assert "OF-THEIRS" not in items
        d = pg_app.get("/api/dashboard", role="dsh_chef_a").json()
        assert "OF-THEIRS" not in str(d["a_surveiller"]) and "OF-MINE" in str(d["a_surveiller"])
        assert d["a_approuver"] < pg_app.get("/api/dashboard").json()["a_approuver"]
    finally:
        pg_app.sql("DELETE FROM ordres_fabrication WHERE id = ANY(%s)", (made,))


def test_a_supervisor_reads_the_operation_types_for_the_work_order_form(pg_app):
    user(pg_app, "dsh_sup", "SUPERVISOR")
    assert pg_app.get("/api/operation-types", role="dsh_sup").status_code == 200
    assert pg_app.get("/api/operation-types/all", role="dsh_sup").status_code == 403
