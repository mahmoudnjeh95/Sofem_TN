"""The invoice of a direct sale (no work order) follows the same payment rules as the invoice of a work order."""
from datetime import date, timedelta

import pytest
from test_production_purchasing_fixes import Shop, ok, refused

TODAY = date.today()


def _client(a, **kw):
    n = a.sql("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM clients", one=True)["n"]
    return ok(a.post("/api/clients", {"nom": f"VDP client {n}", **kw}))["id"]


def _bl(a, s, cl, prix=1000):
    p = s.prod(prix)
    ok(a.post(f"/api/produits/{p}/stock-direct", {"quantite": 10, "cout_unitaire": 1}))
    return ok(a.post("/api/bl/stock", {"client_id": cl, "lignes": [{"produit_id": p, "quantite": 2}]}))["id"]


def _direct(a, s, cl):
    bl = _bl(a, s, cl)
    ok(a.post(f"/api/bl/{bl}/valider", {}))
    return ok(a.post("/api/factures/from-bls", {"bl_ids": [bl]}))["id"]


def _of(a, s, cl):
    o = s.of(s.prod(1000), 2, client_id=cl)
    a.sql("UPDATE ordres_fabrication SET statut='COMPLETED' WHERE id=%s", (o,))
    return ok(a.post(f"/api/factures/from-of/{o}"))["id"]


def _row(a, f):
    r = a.sql("""SELECT statut, date_facture, date_echeance, montant_ht, montant_fodec, montant_tva, timbre, montant_ttc, montant_paye,
                        regime_tva FROM factures WHERE id=%s""", (f,), one=True)
    ret = a.sql("SELECT montant, taux, base FROM retenues_clients WHERE facture_id=%s AND statut<>'ANNULE'", (f,))
    return dict(r), [dict(x) for x in ret]


@pytest.mark.parametrize("client", [{}, {"delai_paiement_jours": 60}, {"soumis_retenue": True, "taux_retenue": 1.0}])
def test_same_terms_taxes_withholding_and_payments(pg_app, client):
    a, s = pg_app, Shop(pg_app)
    seen = []
    for make in (_direct, _of):
        cl = _client(a, **client)
        f = make(a, s, cl)
        steps = [_row(a, f)]
        pay = {"client_id": cl, "methode": "VIREMENT", "date_paiement": TODAY.isoformat()}
        refused(a.put(f"/api/factures/{f}/statut", {"statut": "PAYEE"}), 400)         # paid only by recorded payments
        ok(a.put(f"/api/factures/{f}/statut", {"statut": "ENVOYEE"}))
        ok(a.post("/api/encaissements", {**pay, "montant": 500, "affectations": [{"facture_id": f, "montant_affecte": 500}]}))
        steps.append(_row(a, f))
        assert steps[-1][0]["statut"] == "PARTIELLE"
        assert a.post("/api/encaissements", {**pay, "montant": 99999, "affectations": [{"facture_id": f, "montant_affecte": 99999}]}).status_code >= 400
        left = float(next(x for x in ok(a.get(f"/api/encaissements/open-invoices?client_id={cl}")) if x["id"] == f)["reste"])
        ok(a.post("/api/encaissements", {**pay, "montant": left, "affectations": [{"facture_id": f, "montant_affecte": left}]}))
        steps.append(_row(a, f))
        assert steps[-1][0]["statut"] == "PAYEE"
        seen.append((steps, left))
    assert seen[0] == seen[1]
    first = seen[0][0][0]
    assert first[0]["date_echeance"] == TODAY + timedelta(days=client.get("delai_paiement_jours", 30))
    assert bool(first[1]) == bool(client.get("soumis_retenue"))


def test_credit_limit_stops_the_delivery(pg_app):
    a, s = pg_app, Shop(pg_app)
    bl = _bl(a, s, _client(a, plafond_credit=100))
    assert "Plafond" in refused(a.post(f"/api/bl/{bl}/valider", {}), 409)["detail"]


def test_a_sale_without_a_price_is_not_invoiced(pg_app):
    a, s = pg_app, Shop(pg_app)
    bl = _bl(a, s, _client(a), prix=0)
    ok(a.post(f"/api/bl/{bl}/valider", {}))
    assert "prix" in refused(a.post("/api/factures/from-bls", {"bl_ids": [bl]}), 409)["detail"]
    l = ok(a.get(f"/api/bl/{bl}/detail"))["lignes"][0]["id"]
    ok(a.put(f"/api/bl/{bl}/lignes/{l}/prix", {"prix": 50}))      # priced on the delivery note, then invoiced
    assert float(ok(a.post("/api/factures/from-bls", {"bl_ids": [bl]}))["montant_ht"]) == 100
