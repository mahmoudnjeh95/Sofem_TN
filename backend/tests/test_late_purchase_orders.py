"""A late purchase order: move its date, even once partly received, and chase the supplier for what is missing."""
import routes.achats.bc as bc_routes
from test_production_purchasing_fixes import Shop, ok, refused


def test_date_and_reminder(pg_app, monkeypatch):
    s, mails = Shop(pg_app), []
    monkeypatch.setattr(bc_routes, "enqueue_email", lambda db, **k: mails.append(k))
    m1, m2 = s.mat(), s.mat()
    bc = s.bc([(m1, 10), (m2, 4)])
    planned = "2020-03-15"
    refused(pg_app.put(f"/api/achats/bc/{bc}/livraison", {"date_livraison_prevue": planned}), 400)   # before the order
    pg_app.sql("UPDATE bons_commande SET date_livraison_prevue=%s WHERE id=%s RETURNING id", (planned, bc), one=True)
    br = s.brs(bc)[0]["id"]
    ok(s.confirm(br, 6, 4))                                                                          # 4 kg of the first still missing
    assert s.one("bons_commande", bc) == "RECU_PARTIEL"

    ok(pg_app.post(f"/api/achats/bc/{bc}/email", {"to": "ventes@example.com", "relance": True}))
    body = mails[-1]["body"]
    assert "15/03/2020" in body and "- x : 4 kg" in body and body.count("- x :") == 1, body
    assert mails[-1]["subject"].startswith("Relance")

    ok(pg_app.put(f"/api/achats/bc/{bc}/livraison", {"date_livraison_prevue": "2031-01-10"}))
    assert ok(pg_app.get(f"/api/achats/bc/{bc}"))["date_livraison_prevue"][:10] == "2031-01-10"
    pg_app.sql("UPDATE bons_commande SET statut='RECU' WHERE id=%s RETURNING id", (bc,), one=True)
    refused(pg_app.put(f"/api/achats/bc/{bc}/livraison", {"date_livraison_prevue": "2031-02-10"}))
    refused(pg_app.post(f"/api/achats/bc/{bc}/email", {"to": "ventes@example.com", "relance": True}))
