"""A person leaves: last payslip pro rata, none after, accesses closed. A finished service restarts the machine's hours."""
from datetime import date, timedelta

import pytest

from paie_helpers import new_employee, only_active
from test_production_purchasing_fixes import ok, refused


@pytest.fixture(autouse=True)
def _no_slip_left(pg_app):
    """The database is shared: slips left here would count in the monthly recaps other files check."""
    yield
    pg_app.sql("DELETE FROM salaires WHERE statut='BROUILLON' AND periode IN ('2026-11','2026-12') RETURNING id")


def _slips(app, eid, periode):
    ok(app.post("/api/paie/salaires/preparer", {"periode": periode}))
    return app.sql("SELECT salaire_base, notes FROM salaires WHERE employe_id=%s AND periode=%s AND statut<>'ANNULE'", (eid, periode))


@pytest.mark.parametrize("actif", [True, False])
def test_last_payslip_pro_rata_then_none(pg_app, actif):
    e = new_employee(pg_app, base=1500)
    only_active(pg_app, e)
    pg_app.sql("UPDATE employes SET date_sortie='2026-11-10', actif=%s WHERE id=%s RETURNING id", (actif, e), one=True)
    s = _slips(pg_app, e, "2026-11")
    assert len(s) == 1 and float(s[0]["salaire_base"]) == 500 and "10/30" in s[0]["notes"]
    assert _slips(pg_app, e, "2026-12") == []
    assert e not in [m["id"] for m in ok(pg_app.get("/api/paie/salaires?periode=2026-12"))["employes_sans_fiche"]]


def test_full_month_when_leaving_on_the_last_day(pg_app):
    e = new_employee(pg_app, base=1500)
    only_active(pg_app, e)
    pg_app.sql("UPDATE employes SET date_sortie='2026-11-30' WHERE id=%s RETURNING id", (e,), one=True)
    assert float(_slips(pg_app, e, "2026-11")[0]["salaire_base"]) == 1500


def test_departure_closes_everything(pg_app):
    a = pg_app
    op = ok(a.post("/api/operateurs", {"nom": "Sortant", "prenom": "Ali", "specialite": "Tournage"}))["id"]
    a.sql("INSERT INTO users (username, nom, prenom, role, actif, operateur_id) VALUES ('asortant','Sortant','Ali','OPERATOR',TRUE,%s) RETURNING id", (op,), one=True)
    e = new_employee(a, operateur_id=op)
    url = f"/api/paie/employes/{e}/depart"
    today = date.today()
    refused(a.post(url, {"date_sortie": "2019-01-01", "motif_sortie": "DEMISSION"}), 400)
    refused(a.post(url, {"date_sortie": str(today), "motif_sortie": "X"}), 400)
    refused(a.post(url, {"date_sortie": str(today), "motif_sortie": "DEMISSION"}, role="FINANCE"), 403)
    state = lambda: a.sql("""SELECT e.actif e, o.actif o, u.actif u FROM employes e JOIN operateurs o ON o.id=e.operateur_id
                             JOIN users u ON u.operateur_id=o.id WHERE e.id=%s""", (e,), one=True)
    assert ok(a.post(url, {"date_sortie": str(today + timedelta(days=9)), "motif_sortie": "DEMISSION"}))["cloture"] is False
    assert dict(state()) == {"e": True, "o": True, "u": True}
    r = ok(a.post(url, {"date_sortie": str(today), "motif_sortie": "DEMISSION"}))
    assert r["cloture"] and r["comptes_fermes"] == ["asortant"]
    assert dict(state()) == {"e": False, "o": False, "u": False}


@pytest.mark.parametrize("genre,attendu", [("PREVENTIVE", 520), ("CORRECTIVE", 0)])
def test_finished_service_restarts_the_hours(pg_app, genre, attendu):
    a = pg_app
    m = ok(a.post("/api/machines", {"code": f"SVC-{genre}", "nom": "Tour"}))["id"]
    ok(a.put(f"/api/machines/{m}/heures", {"compteur_heures": 520, "intervalle_heures": 500}))
    o = ok(a.post("/api/maintenance", {"machine_id": m, "type_maintenance": genre, "titre": "Vidange"}))["id"]
    ok(a.put(f"/api/maintenance/{o}", {"statut": "TERMINE"}))
    assert float(ok(a.get(f"/api/machines/{m}"))["dernier_entretien_heures"]) == attendu
