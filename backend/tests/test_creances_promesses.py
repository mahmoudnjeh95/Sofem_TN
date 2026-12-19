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


def _invoice_with_line(pg_app, nom, lines=True):
    cid = pg_app.sql("INSERT INTO clients (nom) VALUES (%s) RETURNING id", (nom,), one=True)["id"]
    fid = pg_app.sql("""INSERT INTO factures (numero, client_id, date_facture, date_echeance, statut, montant_ht, taux_tva, timbre, montant_ttc, montant_paye)
                        VALUES (%s,%s,CURRENT_DATE,CURRENT_DATE+30,'ENVOYEE',100,0,0,100,0) RETURNING id""", (f"P-{cid}", cid), one=True)["id"]
    lid = None
    if lines:
        lid = pg_app.sql("""INSERT INTO facture_lignes (facture_id, designation, quantite, prix_unitaire_ht, montant_ht, soumis_fodec, taux_tva, montant_tva, montant_ttc)
                            VALUES (%s,'Axe',4,25,100,false,0,0,100) RETURNING id""", (fid,), one=True)["id"]
    return fid, lid


def test_avoir_preparation_exposes_what_is_left(pg_app):
    fid, lid = _invoice_with_line(pg_app, "Prep SARL")
    p = pg_app.get(f"/api/avoirs/preparation/{fid}", role="FINANCE").json()
    assert p["sans_lignes"] is False and p["ht_max"] == 100 and p["lignes"][0]["qte_max"] == 4
    r = pg_app.post("/api/avoirs", {"facture_id": fid, "motif": "Partiel", "lignes": [{"facture_ligne_id": lid, "quantite": 1}]}, role="FINANCE")
    assert r.status_code == 201, r.text
    p = pg_app.get(f"/api/avoirs/preparation/{fid}", role="FINANCE").json()
    assert p["lignes"][0]["qte_max"] == 3 and p["ht_max"] == 75 and p["ttc_max"] == 75
    # crediting exactly what is left is accepted by the server
    r = pg_app.post("/api/avoirs", {"facture_id": fid, "motif": "Reste", "lignes": [{"facture_ligne_id": lid, "quantite": 3}]}, role="FINANCE")
    assert r.status_code == 201, r.text
    assert pg_app.get(f"/api/avoirs/preparation/{fid}", role="FINANCE").json()["lignes"][0]["qte_max"] == 0


def test_avoir_preparation_header_only_invoice(pg_app):
    fid, _ = _invoice_with_line(pg_app, "Entete SARL", lines=False)
    p = pg_app.get(f"/api/avoirs/preparation/{fid}", role="FINANCE").json()
    assert p["sans_lignes"] is True and p["ht_max"] == 100
    r = pg_app.post("/api/avoirs", {"facture_id": fid, "motif": "Tout", "montant_ht": p["ht_max"]}, role="FINANCE")
    assert r.status_code == 201, r.text
    assert pg_app.get(f"/api/avoirs/preparation/{fid}", role="FINANCE").json()["ht_max"] == 0
