"""The customer's own order number: kept on the order, printed on what they receive, and found by search."""
import io

from pypdf import PdfReader

from test_production_purchasing_fixes import Shop, ok, refused


def text(resp):
    assert resp.status_code == 200, resp.text[:300]
    return " ".join(" ".join(p.extract_text() for p in PdfReader(io.BytesIO(resp.content)).pages).split())


def test_number_follows_the_documents(pg_app):
    a, s = pg_app, Shop(pg_app)
    client = ok(a.post("/api/clients", {"nom": "Client PO", "code": "CPO1"}))["id"]
    prod = s.prod()
    a.sql("UPDATE produits SET materiau_id=%s WHERE id=%s RETURNING id", (s.mat(stock=50), prod), one=True)   # sold from stock
    c = ok(a.post("/api/commandes-client", {"client_id": client, "reference_client": "  PO-77  / A ",
                                             "lignes": [{"produit_id": prod, "designation": "Axe", "quantite": 2, "prix_unitaire_ht": 100}]}))["id"]
    url = f"/api/commandes-client/{c}"
    assert ok(a.get(url))["reference_client"] == "PO-77 / A"
    refused(a.put(f"{url}/reference-client", {"reference_client": "x" * 81}), 400)
    ok(a.put(f"{url}/reference-client", {"reference_client": "PO-4500123"}))
    assert [x["id"] for x in ok(a.get("/api/commandes-client?search=4500123"))] == [c]
    assert "PO-4500123" in text(a.get(f"{url}/pdf"))
    # Delivered from stock, then invoiced from that delivery note
    bl = ok(a.post(f"/api/bl/from-commande/{c}", {}))["id"]
    assert "Votre commande: PO-4500123" in text(a.get(f"/api/bl/{bl}/pdf"))
    ok(a.post(f"/api/bl/{bl}/valider", {}))
    f = ok(a.post("/api/factures/from-bls", {"bl_ids": [bl]}))["id"]
    assert "Votre commande : PO-4500123" in text(a.get(f"/api/factures/{f}/pdf"))
    assert [x["id"] for x in ok(a.get("/api/factures?search=4500123"))] == [f]


def test_delivery_note_of_a_work_order(pg_app):
    a, s = pg_app, Shop(pg_app)
    client = ok(a.post("/api/clients", {"nom": "Client PO2", "code": "CPO2"}))["id"]
    c = ok(a.post("/api/commandes-client", {"client_id": client, "reference_client": "BC-88/26",
                                             "lignes": [{"produit_id": s.prod(), "designation": "Axe", "quantite": 2, "prix_unitaire_ht": 100}]}))["id"]
    ok(a.post(f"/api/commandes-client/{c}/create-ofs", {}))
    # Launching the order prepares the delivery note of each work order
    bl = a.sql("SELECT bl.id FROM bons_livraison bl JOIN ordres_fabrication o ON o.id=bl.of_id WHERE o.commande_id=%s", (c,), one=True)["id"]
    assert "Votre commande: BC-88/26" in text(a.get(f"/api/bl/{bl}/pdf"))
