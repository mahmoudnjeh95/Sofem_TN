"""The "materials ready" badge: the stock is shared between the orders waiting, urgent and earliest first."""
from test_production_purchasing_fixes import Shop, ok


def test_shared_stock(pg_app):
    s = Shop(pg_app)
    m = s.mat(stock=100)
    p = s.prod()
    late = s.of(p, 1, [(m, 60)], date_echeance="2031-06-01")
    soon = s.of(p, 1, [(m, 60)], date_echeance="2031-05-01")
    state = lambda: {x["of_id"]: x for x in ok(pg_app.get("/api/of/matieres-pretes"))}
    st = state()
    assert (st[soon]["etat"], st[late]["etat"]) == ("PRET", "MANQUE")
    assert (st[late]["manques"][0]["manque"], st[late]["manques"][0]["attendu"]) == (20, False)
    ok(pg_app.put(f"/api/of/{late}", {"priorite": "URGENT"}))
    st = state()
    assert (st[late]["etat"], st[soon]["etat"]) == ("PRET", "MANQUE")          # urgent first
    s.bc([(m, 20)])
    assert state()[soon]["etat"] == "ATTENDU"                                    # the order on the way covers it
    pg_app.sql("UPDATE ordres_fabrication SET statut='CANCELLED' WHERE id=%s", (late,))
    st = state()
    assert late not in st and st[soon]["etat"] == "PRET"
    empty = s.of(p, 1)
    assert empty not in state()                                                  # no material listed: nothing to say
