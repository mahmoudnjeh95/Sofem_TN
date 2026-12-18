"""Payment promises on receivables (migration 0039)."""
import pytest

pytestmark = pytest.mark.usefixtures("pg_app")


def _client_with_open_invoice(pg_app, nom):
    cid = pg_app.sql("INSERT INTO clients (nom) VALUES (%s) RETURNING id", (nom,), one=True)["id"]
    pg_app.sql("""INSERT INTO factures (numero, client_id, date_facture, date_echeance, statut, montant_ht, montant_ttc, montant_paye)
                  VALUES (%s,%s,CURRENT_DATE-40,CURRENT_DATE-10,'ENVOYEE',100,119,0)""", (f"T-{cid}", cid))
    return cid


def test_promise_is_recorded_and_shown(pg_app):
    cid = _client_with_open_invoice(pg_app, "Promesse SARL")
    r = pg_app.post("/api/creances/promesse", {"client_id": cid, "date_promesse": "2027-01-15", "montant": 50, "note": "Appel du comptable"}, role="FINANCE")
    assert r.status_code == 201, r.text
    summary = pg_app.get("/api/creances/summary", role="FINANCE").json()
    row = next(c for c in summary["clients"] if c["client_id"] == cid)
    assert row["promesse_date"] == "2027-01-15" and row["promesse_note"] == "Appel du comptable"
    # the newest promise wins
    pg_app.post("/api/creances/promesse", {"client_id": cid, "date_promesse": "2027-02-01"}, role="FINANCE")
    row = next(c for c in pg_app.get("/api/creances/summary", role="FINANCE").json()["clients"] if c["client_id"] == cid)
    assert row["promesse_date"] == "2027-02-01"
    detail = pg_app.get(f"/api/creances/client/{cid}", role="FINANCE").json()
    assert len(detail["promesses"]) == 2


def test_promise_validation_and_roles(pg_app):
    cid = _client_with_open_invoice(pg_app, "Promesse bis")
    assert pg_app.post("/api/creances/promesse", {"client_id": cid, "date_promesse": "demain"}, role="FINANCE").status_code == 400
    assert pg_app.post("/api/creances/promesse", {"date_promesse": "2027-01-01"}, role="FINANCE").status_code == 400
    assert pg_app.post("/api/creances/promesse", {"client_id": 999999, "date_promesse": "2027-01-01"}, role="FINANCE").status_code == 404
    assert pg_app.post("/api/creances/promesse", {"client_id": cid, "date_promesse": "2027-01-01", "montant": -3}, role="FINANCE").status_code == 400
    assert pg_app.post("/api/creances/promesse", {"client_id": cid, "date_promesse": "2027-01-01"}, role="MANAGER").status_code == 201
