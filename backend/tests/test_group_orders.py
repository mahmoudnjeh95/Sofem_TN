"""Several approved requests: one order per supplier, every request followed on its own line."""
from test_production_purchasing_fixes import Shop, ok, refused


def _da(s, mat, qty, sup):
    d = s.da(mat, qty)
    s.a.sql("UPDATE demandes_achat SET fournisseur_id=%s WHERE id=%s RETURNING id", (sup, d), one=True)
    return d


def test_one_order_per_supplier(pg_app):
    s = Shop(pg_app)
    a, b = s.sup()[0], s.sup()[0]
    m = [s.mat() for _ in range(4)]
    d1, d2 = _da(s, m[0], 5, a), _da(s, m[1], 7, a)
    d3, d4 = _da(s, m[2], 3, b), s.da(m[3], 2)            # d4: no supplier known
    r = {x["id"]: x for x in ok(pg_app.post("/api/achats/da/bulk-approve", {"ids": [d1, d2, d3, d4], "grouper": True}))["results"]}
    assert r[d1]["bc_id"] == r[d2]["bc_id"] != r[d3]["bc_id"]
    assert not r[d4]["ok"] and "fournisseur" in r[d4]["error"]
    bc = r[d1]["bc_id"]
    assert sorted((l["da_id"], float(l["quantite"])) for l in ok(pg_app.get(f"/api/achats/bc/{bc}"))["lignes"]) == [(d1, 5.0), (d2, 7.0)]
    assert [s.one("demandes_achat", d) for d in (d1, d2, d3)] == ["ORDERED"] * 3
    # received: both requests follow, stock goes up line by line
    ok(pg_app.put(f"/api/achats/bc/{bc}/statut?statut=ENVOYE"))
    brs = s.brs(bc)
    assert len(brs) == 1
    ok(s.confirm(brs[0]["id"], 5, 7))
    assert (float(s.stock(m[0])), float(s.stock(m[1]))) == (5, 7)
    assert [s.one("demandes_achat", d) for d in (d1, d2)] == ["RECEIVED"] * 2


def test_amount_limit_holds_for_several_at_once(pg_app):
    s = Shop(pg_app)
    f = s.sup()[0]
    big, small = _da(s, s.mat(prix=100), 50, f), _da(s, s.mat(prix=1), 5, f)
    ok(pg_app.put("/api/settings/bulk", {"settings": {"da_approval_threshold": 1000}}))
    try:
        r = {x["id"]: x for x in ok(pg_app.post("/api/achats/da/bulk-approve", {"ids": [big, small], "grouper": True}, role="MANAGER"))["results"]}
        assert r[small]["ok"] and not r[big]["ok"] and "seuil" in r[big]["error"]
        refused(pg_app.put(f"/api/achats/da/{big}", {"statut": "APPROVED"}, role="MANAGER"), 403)
    finally:
        ok(pg_app.put("/api/settings/bulk", {"settings": {"da_approval_threshold": 0}}))
