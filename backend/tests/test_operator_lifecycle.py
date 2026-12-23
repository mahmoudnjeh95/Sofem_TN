"""Operators who are away or gone stay visible on their page, and leaving closes the linked shop-floor login."""
import pytest

_n = [0]


def operator(app, **over):
    _n[0] += 1
    body = {"nom": f"Cycle{_n[0]}", "prenom": "Op", "specialite": "Soudure", "taux_horaire": 7.5, **over}
    r = app.post("/api/operateurs", body)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def login(app, op_id, role="OPERATOR"):
    return app.sql("INSERT INTO users (username, nom, prenom, role, actif, operateur_id) VALUES (%s,'C','O',%s,TRUE,%s) RETURNING id",
                   (f"cycle_{op_id}_{role.lower()}", role, op_id), one=True)["id"]


def is_open(app, uid):
    return app.sql("SELECT actif FROM users WHERE id=%s", (uid,), one=True)["actif"]


def ids(app, query=""):
    return {o["id"]: o for o in app.get(f"/api/operateurs{query}").json()}


def test_the_page_lists_everyone_and_the_pickers_only_the_active_ones(pg_app):
    op = operator(pg_app)
    assert pg_app.put(f"/api/operateurs/{op}", {"statut": "CONGE"}).status_code == 200
    assert op not in ids(pg_app)
    assert ids(pg_app, "?tous=true")[op]["statut"] == "CONGE"
    pg_app.put(f"/api/operateurs/{op}", {"statut": "ACTIF"})
    assert op in ids(pg_app)


def test_leave_keeps_the_login(pg_app):
    op = operator(pg_app); uid = login(pg_app, op)
    r = pg_app.put(f"/api/operateurs/{op}", {"statut": "CONGE"}).json()
    assert is_open(pg_app, uid) and not r["comptes_fermes"]


@pytest.mark.parametrize("statut", ["INACTIF", "RETRAITE", "SUSPENDU"])
def test_leaving_closes_the_shop_floor_login(pg_app, statut):
    op = operator(pg_app); uid = login(pg_app, op)
    r = pg_app.put(f"/api/operateurs/{op}", {"statut": statut}).json()
    assert not is_open(pg_app, uid)
    assert r["comptes_fermes"] == [f"cycle_{op}_operator"] and "fermé" in r["message"]


def test_deactivating_closes_the_login_and_its_session(pg_app):
    import auth
    op = operator(pg_app); uid = login(pg_app, op)
    h = {"Authorization": "Bearer " + auth.create_token(uid, "OPERATOR", "C", "O", operateur_id=op)}
    assert pg_app.client.get("/api/auth/me", headers=h).status_code == 200
    r = pg_app.client.delete(f"/api/operateurs/{op}", headers=pg_app.h())
    assert r.status_code == 200 and r.json()["comptes_fermes"]
    assert pg_app.client.get("/api/auth/me", headers=h).status_code == 401
    assert ids(pg_app, "?tous=true")[op]["compte_ferme"] == f"cycle_{op}_operator"


@pytest.mark.parametrize("role", ["ADMIN", "CHEF_ATELIER"])
def test_an_office_login_stays_open_and_the_reply_says_so(pg_app, role):
    op = operator(pg_app); uid = login(pg_app, op, role)
    r = pg_app.client.delete(f"/api/operateurs/{op}", headers=pg_app.h()).json()
    assert is_open(pg_app, uid) and not r["comptes_fermes"]
    assert r["comptes_ouverts"] == [f"cycle_{op}_{role.lower()}"] and "reste ouvert" in r["message"]
    pg_app.sql("UPDATE users SET actif=FALSE WHERE id=%s", (uid,))


def test_coming_back_does_not_reopen_the_login_silently(pg_app):
    op = operator(pg_app); uid = login(pg_app, op)
    pg_app.put(f"/api/operateurs/{op}", {"statut": "INACTIF"})
    r = pg_app.put(f"/api/operateurs/{op}", {"statut": "ACTIF"}).json()
    assert not is_open(pg_app, uid) and "reste fermé" in r["message"] and r["compte_ferme"]


def test_a_login_reopened_on_purpose_is_not_closed_by_an_unrelated_edit(pg_app):
    op = operator(pg_app); uid = login(pg_app, op)
    pg_app.put(f"/api/operateurs/{op}", {"statut": "INACTIF"})
    pg_app.sql("UPDATE users SET actif=TRUE WHERE id=%s", (uid,))
    pg_app.put(f"/api/operateurs/{op}", {"statut": "INACTIF", "telephone": "20 000 000"})
    assert is_open(pg_app, uid)


def test_no_new_login_for_someone_who_left(pg_app):
    op = operator(pg_app, statut="RETRAITE")
    r = pg_app.post(f"/api/operateurs/{op}/create-user", {"role": "OPERATOR"}, role="MANAGER")
    assert r.status_code == 400 and "plus en activité" in r.json()["detail"]


def test_phone_and_email_can_be_cleared(pg_app):
    op = operator(pg_app, telephone="20 111 222", email="a@b.tn")
    assert pg_app.put(f"/api/operateurs/{op}", {"telephone": "", "email": ""}).status_code == 200
    row = pg_app.sql("SELECT telephone, email FROM operateurs WHERE id=%s", (op,), one=True)
    assert not row["telephone"] and not row["email"]


def test_unknown_operator_is_404(pg_app):
    assert pg_app.client.delete("/api/operateurs/999999", headers=pg_app.h()).status_code == 404


def test_data_health_reports_open_logins_and_missing_rates(pg_app):
    gone, unpaid, piece = operator(pg_app), operator(pg_app), operator(pg_app, type_taux="PIECE")
    uid = login(pg_app, gone)
    pg_app.sql("UPDATE operateurs SET actif=FALSE, statut='INACTIF' WHERE id=%s", (gone,))
    pg_app.sql("UPDATE operateurs SET taux_horaire=0 WHERE id IN (%s,%s)", (unpaid, piece))
    r = pg_app.get("/api/admin/data-health").json()
    assert uid in [x["id"] for x in r["operateurs_partis_compte_ouvert"]["lignes"]]
    rates = [x["id"] for x in r["operateurs_sans_taux"]["lignes"]]
    assert unpaid in rates and piece not in rates and gone not in rates
    assert not r["erreurs"]
    away = operator(pg_app); away_uid = login(pg_app, away)
    pg_app.put(f"/api/operateurs/{away}", {"statut": "CONGE"})             # on leave: the login is meant to stay open
    r = pg_app.get("/api/admin/data-health").json()
    assert away_uid not in [x["id"] for x in r["operateurs_partis_compte_ouvert"]["lignes"]]
    pg_app.sql("UPDATE users SET actif=FALSE WHERE id IN (%s,%s)", (uid, away_uid))
