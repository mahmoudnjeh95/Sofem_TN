"""A stock count (AJUSTEMENT) stores the counted stock in `quantite`; the KPIs must use its change (stock_apres - stock_avant).

Both the inventory page and the Pilotage stock tab sum movements; the timeline sub-query of the latter once failed (500)
because it did not select the stock columns, so every endpoint is exercised, not just the summary."""


def _mat(db, code):
    return db("INSERT INTO materiaux (code, nom, unite, stock_actuel) VALUES (%s,'Count test','kg',118) RETURNING id",
              (code,), one=True)["id"]


def _mv(db, mid, type_, qty, avant, apres):
    db("INSERT INTO mouvements_stock (materiau_id, type, quantite, stock_avant, stock_apres, motif) "
       "VALUES (%s,%s,%s,%s,%s,'t')", (mid, type_, qty, avant, apres))


def _snapshot(pg_app):
    inv = pg_app.get("/api/inventory/dashboard")
    assert inv.status_code == 200, inv.text
    ana = pg_app.get("/api/analytics/inventory")
    assert ana.status_code == 200, ana.text
    return inv.json(), ana.json()


def test_count_adjustments_use_their_delta_and_stay_out_of_sorties(pg_app):
    db = pg_app.sql
    inv0, ana0 = _snapshot(pg_app)
    mid = _mat(db, "KPI-ADJ-1")
    _mv(db, mid, "ENTREE", 100, 20, 120)        # +100
    _mv(db, mid, "AJUSTEMENT", 118, 120, 118)   # count lowered stock by 2 (quantite holds the counted stock)
    inv1, ana1 = _snapshot(pg_app)

    def d(a, b, key):
        return round(float(b["summary"][key] or 0) - float(a["summary"][key] or 0), 2)

    assert d(inv0, inv1, "net_qty") == 98
    assert d(inv0, inv1, "ajustement_qty") == -2
    assert d(inv0, inv1, "entree_qty") == 100
    assert d(inv0, inv1, "sortie_qty") == 0

    assert d(ana0, ana1, "net_qty") == 98
    assert d(ana0, ana1, "sortie_qty") == 0
    tl = lambda a: sum(float(r["net_qty"]) for r in a["timeline"])  # noqa: E731
    assert round(tl(ana1) - tl(ana0), 2) == 98
