"""A product sold without a work order: put in stock from the sale, delivered from it, never below zero."""
from datetime import date

from test_production_purchasing_fixes import Shop, ok, refused


def _client(a):
    return ok(a.post("/api/clients", {"nom": f"VSO client {a.sql('SELECT COUNT(*) AS n FROM clients', one=True)['n']}"}))["id"]


def _dispo(a, p):
    return ok(a.get(f"/api/bl/stock/disponible?produit_id={p}"))


def _bl(a, cl, p, qte):
    return a.post("/api/bl/stock", {"client_id": cl, "lignes": [{"produit_id": p, "quantite": qte, "prix_unitaire_ht": 100}]})


def _order(a, cl, p, qte=4):
    return ok(a.post("/api/commandes-client", {"client_id": cl, "date_commande": date.today().isoformat(),
                                               "lignes": [{"produit_id": p, "designation": "P", "quantite": qte, "prix_unitaire_ht": 100}]}))["id"]


def test_direct_sale_without_of(pg_app):
    a, s = pg_app, Shop(pg_app)
    cl, p = _client(a), s.prod()
    refused(_bl(a, cl, p, 2), 400)                       # made to order until it is put in stock
    r = ok(a.post(f"/api/produits/{p}/stock-direct", {"quantite": 5, "cout_unitaire": 60}, role="MANAGER"))
    assert r["stock_actuel"] == 5
    d = _dispo(a, p)
    assert d["stocke"] and d["disponible"] == 5
    bl = ok(_bl(a, cl, p, 2))["id"]
    ok(a.post(f"/api/bl/{bl}/valider", {}))
    assert _dispo(a, p)["disponible"] == 3
    assert ok(a.get(f"/api/bl/{bl}/detail"))["marge"] == 80   # 2 x (100 - 60)
    ok(a.post("/api/factures/from-bls", {"bl_ids": [bl], "client_id": cl}))
    assert a.sql("SELECT COUNT(*) AS n FROM ordres_fabrication WHERE produit_id=%s", (p,), one=True)["n"] == 0
    # more than the stock: the delivery is refused and nothing moves
    over = ok(_bl(a, cl, p, 4))["id"]
    refused(a.post(f"/api/bl/{over}/valider", {}), 409)
    assert _dispo(a, p)["disponible"] == 3
    # restocked: same stock article, average cost
    r2 = ok(a.post(f"/api/produits/{p}/stock-direct", {"quantite": 3, "cout_unitaire": 80}))
    assert (r2["materiau_id"], r2["stock_actuel"]) == (r["materiau_id"], 6)
    assert float(a.sql("SELECT prix_wac FROM materiaux WHERE id=%s", (r["materiau_id"],), one=True)["prix_wac"]) == 70
    ok(a.post(f"/api/bl/{over}/valider", {}))
    assert _dispo(a, p)["disponible"] == 2


def test_new_product_with_its_stock_in_one_go(pg_app):
    p = ok(pg_app.post("/api/produits", {"nom": "VSO neuf", "unite": "pcs", "prix_vente_ht": 10, "stock_initial": 7}))["id"]
    assert _dispo(pg_app, p)["disponible"] == 7
    refused(pg_app.post("/api/produits", {"nom": "VSO service", "est_service": True, "stock_initial": 1}), 400)
    assert not pg_app.sql("SELECT 1 FROM produits WHERE nom='VSO service'")     # all or nothing


def test_refusals(pg_app):
    p = Shop(pg_app).prod()
    refused(pg_app.post(f"/api/produits/{p}/stock-direct", {"quantite": 0}), 422)
    refused(pg_app.post(f"/api/produits/{p}/stock-direct", {"quantite": 1}, role="FINANCE"), 403)
    refused(pg_app.post("/api/produits/99999999/stock-direct", {"quantite": 1}), 404)


def test_a_line_already_in_production_is_not_delivered_twice(pg_app):
    a, s = pg_app, Shop(pg_app)
    cl, p = _client(a), s.prod()
    launched, waiting = _order(a, cl, p), _order(a, cl, p)
    ok(a.post(f"/api/commandes-client/{launched}/create-ofs"))
    ok(a.post(f"/api/produits/{p}/stock-direct", {"quantite": 20}))
    assert "ordre de fabrication" in refused(a.post(f"/api/bl/from-commande/{launched}"), 400)["detail"]
    assert ok(a.get(f"/api/bl/commande/{launched}/restes"))[0]["avec_of"] is True
    ok(a.post(f"/api/bl/from-commande/{waiting}"))          # not launched: delivered from stock
