"""Approval ceilings: set by the administrator, told to the approver and the requester, valid for the approved amount only."""
from test_production_purchasing_fixes import ok, refused


def test_limit_request_answer(pg_app):
    a = pg_app
    lim = lambda v: a.put("/api/authz/approval-limits", {"limits": [{"role": "FINANCE", "document_type": "FACTURE", "max_amount": v}]})
    refused(lim("abc"), 400); refused(lim(-5), 400); ok(lim(500))
    assert "FACTURE" in ok(a.get("/api/authz/approval-limits"))["enforced"]
    c = ok(a.post("/api/clients", {"nom": "Plafond SARL"}))["id"]
    o = ok(a.post("/api/commandes-client", {"client_id": c, "date_commande": "2026-12-01", "lignes": [
        {"designation": "x", "quantite": 1, "prix_unitaire_ht": 1000}]}))["id"]
    f = ok(a.post(f"/api/factures/from-commande/{o}"))["id"]
    send = lambda: a.put(f"/api/factures/{f}/statut", {"statut": "ENVOYEE"}, role="FINANCE")
    types = lambda role: [n["type"] for n in ok(a.get("/api/notifications", role=role))["items"]]
    pending = lambda: [r for r in ok(a.get("/api/approvals")) if r["document_id"] == f]

    refused(send())
    assert "approbation" in types("MANAGER") and "approbation" not in types("FINANCE")   # not their own request
    ok(a.post(f"/api/approvals/{pending()[0]['id']}/reject", {"motif": "prix"}, role="MANAGER"))
    no = [n for n in ok(a.get("/api/notifications", role="FINANCE"))["items"] if n["type"] == "approbation_non"]
    assert no[0]["doc_id"] == f and no[0]["params"]["motif"] == "prix"
    assert "approbation_non" not in types("MANAGER")

    refused(send())
    assert "approbation_non" not in types("FINANCE")                                       # asked again: old answer gone
    ok(a.post(f"/api/approvals/{pending()[0]['id']}/approve", {}, role="MANAGER"))
    assert "approbation_ok" in types("FINANCE")
    a.sql("UPDATE factures SET montant_ttc=montant_ttc*10 WHERE id=%s RETURNING id", (f,), one=True)
    refused(send())                                                                        # ten times the approved amount
    assert float(pending()[0]["amount"]) > 10000
    ok(a.post(f"/api/approvals/{pending()[0]['id']}/approve", {}, role="MANAGER"))
    ok(send())
    assert "approbation_ok" not in types("FINANCE")
