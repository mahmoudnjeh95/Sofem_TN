"""A quote saved without a customer can be given one later, even once accepted, then converted."""
LINES = [{"designation": "Axe chromé", "quantite": 1, "prix_unitaire_ht": 500, "nouveau_produit": True}]


def accepted(app, **head):
    did = app.post("/api/devis", {**head, "lignes": LINES}).json()["id"]
    for st in ("ENVOYE", "ACCEPTE"):
        assert app.put(f"/api/devis/{did}/statut", {"statut": st}).status_code == 200
    return did


def test_customer_added_after_acceptance(pg_app):
    a = pg_app
    client = a.post("/api/clients", {"nom": "Client Tardif"}).json()["id"]
    did = accepted(a)
    assert a.post(f"/api/devis/{did}/convert", {}).status_code == 400
    before = a.get(f"/api/devis/{did}").json()
    assert a.put(f"/api/devis/{did}/client", {}).status_code == 400
    assert a.put(f"/api/devis/{did}/client", {"client_id": 99999999}).status_code == 400
    r = a.put(f"/api/devis/{did}/client", {"client_id": client})
    assert r.status_code == 200, r.text
    after = a.get(f"/api/devis/{did}").json()
    assert (after["client_id"], after["client_name"], after["statut"]) == (client, "Client Tardif", "ACCEPTE")
    assert after["montant_ttc"] == before["montant_ttc"]
    # An agreed customer is never swapped for another one
    assert a.put(f"/api/devis/{did}/client", {"client_id": client}).status_code == 409
    order = a.post(f"/api/devis/{did}/convert", {})
    assert order.status_code == 201 and order.json()["client_id"] == client


def test_totals_follow_the_customer_tax_regime(pg_app):
    a = pg_app
    client = a.post("/api/clients", {"nom": "Client Export"}).json()["id"]
    a.sql("UPDATE clients SET regime_tva='EXPORT' WHERE id=%s", (client,))
    did = accepted(a)
    assert a.put(f"/api/devis/{did}/client", {"client_id": client}).status_code == 200
    late = a.get(f"/api/devis/{did}").json()
    direct = a.get(f"/api/devis/{accepted(a, client_id=client)}").json()
    for k in ("montant_ht", "montant_fodec", "montant_tva", "timbre", "montant_ttc"):
        assert late[k] == direct[k], k
    assert late["montant_tva"] == 0
    assert late["lignes"][0]["montant_tva"] == direct["lignes"][0]["montant_tva"]


def test_prospect_name_then_conversion_creates_the_customer(pg_app):
    a = pg_app
    did = accepted(a)
    assert a.put(f"/api/devis/{did}/client", {"client_nom": " Prospect Tardif "}).status_code == 200
    order = a.post(f"/api/devis/{did}/convert", {}).json()
    assert a.sql("SELECT nom FROM clients WHERE id=%s", (order["client_id"],), one=True)["nom"] == "Prospect Tardif"
