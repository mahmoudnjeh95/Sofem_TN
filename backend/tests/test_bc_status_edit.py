"""PUT /api/achats/bc/{id} with a status follows the same rules as the status button."""
from test_production_purchasing_fixes import Shop, ok


def test_status_through_the_edit(pg_app):
    s = Shop(pg_app)
    b = s.bc([(s.mat(), 5)], send=False)
    ok(pg_app.put(f"/api/achats/bc/{b}", {"statut": "ENVOYE", "notes": "urgent"}))
    assert s.one("bons_commande", b) == "ENVOYE" and s.one("bons_commande", b, "notes") == "urgent"
    assert len(s.brs(b)) == 1                                                   # the receipt is prepared, once
    assert pg_app.put(f"/api/achats/bc/{b}", {"statut": "DRAFT"}).status_code == 400
    ok(pg_app.put(f"/api/achats/bc/{b}", {"statut": "ENVOYE", "notes": "plus tard"}))  # unchanged status: only the note
    assert s.one("bons_commande", b, "notes") == "plus tard"
