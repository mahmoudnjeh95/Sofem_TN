"""Money and access defects found by the full review: each test is the scenario that went wrong."""
import re
from datetime import date

import pytest
from test_production_purchasing_fixes import Shop, ok, refused, together

TODAY = date.today().isoformat()


def _delete(a, path):
    return a.client.delete(path, headers=a.h("ADMIN"))


@pytest.fixture
def s(pg_app):
    import auth
    for role in ("CHEF_ATELIER", "WAREHOUSE_MANAGER"):
        if role not in pg_app.tokens:
            u = pg_app.sql("INSERT INTO users (username, nom, prenom, role, actif) VALUES (%s, %s, 'Test', %s, TRUE) RETURNING id",
                           (f"rev_{role.lower()}", role.title(), role), one=True)["id"]
            pg_app.user_ids[role], pg_app.tokens[role] = u, auth.create_token(u, role, role.title(), "Test", mfa_verified=True)
    return Shop(pg_app)


def _client(a, **kw):
    n = a.sql("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM clients", one=True)["n"]
    return ok(a.post("/api/clients", {"nom": f"REV client {n}", **kw}))["id"]


def _stocked(s, prix=100, qty=50):
    p = s.prod(prix)
    ok(s.a.post(f"/api/produits/{p}/stock-direct", {"quantite": qty, "cout_unitaire": 1}))
    return p


def _order(a, cl, *lignes):
    c = ok(a.post("/api/commandes-client", {"client_id": cl, "lignes": [
        {"produit_id": p, "designation": d, "quantite": n, "prix_unitaire_ht": pu} for p, d, n, pu in lignes]}))["id"]
    return c, [r["id"] for r in a.sql("SELECT id FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (c,))]


def _bl(a, cl, cmd, *lignes):
    return a.post("/api/bl/stock", {"client_id": cl, "commande_id": cmd, "lignes": list(lignes)})


def _invoice(s, cl, ht=1000, issue=True):
    """Issued invoice of a direct sale: 1 × ht."""
    p = _stocked(s, ht)
    b = ok(_bl(s.a, cl, None, {"produit_id": p, "quantite": 1}))["id"]
    ok(s.a.post(f"/api/bl/{b}/valider", {}))
    f = ok(s.a.post("/api/factures/from-bls", {"bl_ids": [b]}))["id"]
    if issue:
        ok(s.a.put(f"/api/factures/{f}/statut", {"statut": "ENVOYEE"}))
    return f


def _credit(a, f, part=1.0):
    l = a.sql("SELECT id, quantite, prix_unitaire_ht pu FROM facture_lignes WHERE facture_id=%s", (f,), one=True)
    return ok(a.post("/api/avoirs", {"facture_id": f, "motif": "erreur de prix", "lignes": [
        {"facture_ligne_id": l["id"], "quantite": float(l["quantite"]), "prix_unitaire_ht": float(l["pu"]) * part, "action_stock": "AUCUN"}]}))


def _fac(a, f):
    return a.sql("SELECT numero, statut, montant_ttc::float ttc, montant_paye::float paye FROM factures WHERE id=%s", (f,), one=True)


def _ret(a, f):
    return a.sql("SELECT statut, montant::float m, base::float b FROM retenues_clients WHERE facture_id=%s ORDER BY id DESC LIMIT 1", (f,), one=True)


# ── An order is delivered once ───────────────────────────────────────────────

def test_two_delivery_notes_never_exceed_the_order(s):
    a, cl, p = s.a, _client(s.a), _stocked(s)
    cmd, (l,) = _order(a, cl, (p, "x", 4, 100))
    line = {"produit_id": p, "quantite": 4, "commande_ligne_id": l}
    codes = sorted(r.status_code for r in together(*[lambda: _bl(a, cl, cmd, line)] * 2))
    assert codes == [201, 400]
    # typed by hand, without the link to the order's line: counted all the same
    refused(_bl(a, cl, cmd, {"produit_id": p, "quantite": 1}), 400)
    # a direct sale of the same article is free
    ok(_bl(a, cl, None, {"produit_id": p, "quantite": 1}))


def test_drafts_made_before_the_rule_are_stopped_at_delivery(s):
    a, cl, p = s.a, _client(s.a), _stocked(s)
    cmd, (l,) = _order(a, cl, (p, "x", 4, 100))
    b1 = ok(_bl(a, cl, cmd, {"produit_id": p, "quantite": 4, "commande_ligne_id": l}))["id"]
    b2 = ok(_bl(a, cl, None, {"produit_id": p, "quantite": 4}))["id"]
    a.sql("UPDATE bons_livraison SET commande_id=%s WHERE id=%s", (cmd, b2))
    a.sql("UPDATE bl_lignes SET commande_ligne_id=%s WHERE bl_id=%s", (l, b2))
    ok(a.post(f"/api/bl/{b1}/valider", {}))
    refused(a.post(f"/api/bl/{b2}/valider", {}), 409)


def test_partial_deliveries_and_two_lines_of_the_same_article_still_work(s):
    a, cl, p = s.a, _client(s.a), _stocked(s)
    cmd, _ = _order(a, cl, (p, "x", 2, 100), (p, "x", 5, 90))
    b = ok(_bl(a, cl, cmd, {"produit_id": p, "quantite": 5}, {"produit_id": p, "quantite": 1}))["id"]
    ok(a.post(f"/api/bl/{b}/valider", {}))
    refused(_bl(a, cl, cmd, {"produit_id": p, "quantite": 2}), 400)
    b = ok(_bl(a, cl, cmd, {"produit_id": p, "quantite": 1}))["id"]
    ok(a.post(f"/api/bl/{b}/valider", {}))


def test_a_line_in_production_is_not_sold_from_stock(s):
    a, cl, p = s.a, _client(s.a), s.prod(100)
    cmd, (l,) = _order(a, cl, (p, "x", 4, 100))
    ok(a.post(f"/api/commandes-client/{cmd}/create-ofs"))
    ok(a.post(f"/api/produits/{p}/stock-direct", {"quantite": 10, "cout_unitaire": 1}))
    refused(_bl(a, cl, cmd, {"produit_id": p, "quantite": 4, "commande_ligne_id": l}), 409)


def test_production_makes_only_what_the_stock_has_not_delivered(s):
    a, cl, p = s.a, _client(s.a), _stocked(s)
    cmd, (l,) = _order(a, cl, (p, "x", 4, 100))
    b = ok(_bl(a, cl, cmd, {"produit_id": p, "quantite": 1, "commande_ligne_id": l}))["id"]
    ok(a.post(f"/api/bl/{b}/valider", {}))
    a.sql("UPDATE produits SET materiau_id=NULL WHERE id=%s", (p,))
    ok(a.post(f"/api/commandes-client/{cmd}/create-ofs"))
    assert [float(r["quantite"]) for r in a.sql("SELECT quantite FROM ordres_fabrication WHERE commande_id=%s", (cmd,))] == [3]


def test_an_order_with_transport_can_be_delivered_from_the_form(s):
    a, cl, p = s.a, _client(s.a), _stocked(s)
    cmd, (l, t) = _order(a, cl, (p, "x", 4, 100), (None, "Transport", 1, 60))
    b = ok(_bl(a, cl, cmd, {"produit_id": p, "quantite": 4, "commande_ligne_id": l},
               {"designation": "Transport", "quantite": 1, "commande_ligne_id": t}))["id"]
    ok(a.post(f"/api/bl/{b}/valider", {}))
    refused(_bl(a, cl, cmd, {"designation": "Transport", "quantite": 1, "commande_ligne_id": t}), 400)


# ── Deleting what was sold ───────────────────────────────────────────────────

def test_an_invoiced_order_is_not_deleted(s):
    a, cl = s.a, _client(s.a)
    cmd, _ = _order(a, cl, (None, "Installation", 1, 500))
    f = ok(a.post(f"/api/factures/from-commande/{cmd}"))
    f = f.get("id") or f["facture_id"]
    refused(_delete(a, f"/api/commandes-client/{cmd}"), 409)
    ok(a.put(f"/api/factures/{f}/statut", {"statut": "ANNULEE"}))   # a cancelled draft no longer holds it
    ok(_delete(a, f"/api/commandes-client/{cmd}"))


def test_a_product_on_a_sales_document_is_not_deleted_even_forced(s):
    a, cl, p, free = s.a, _client(s.a), s.prod(100), s.prod(100)
    cmd, (l,) = _order(a, cl, (p, "x", 4, 100))
    for url in (f"/api/produits/{p}", f"/api/produits/{p}?force=true"):
        assert "PRODUIT_UTILISE" in str(refused(_delete(a, url), 409))
    assert a.sql("SELECT produit_id FROM commande_client_lignes WHERE id=%s", (l,), one=True)["produit_id"] == p
    ok(_delete(a, f"/api/produits/{free}"))


# ── Credit notes ─────────────────────────────────────────────────────────────

RS = {"soumis_retenue": True, "taux_retenue": 5.0, "retenue_tva": True}


def test_a_full_credit_note_leaves_no_credit_nobody_paid(s):
    a, cl = s.a, _client(s.a, **RS)
    f = _invoice(s, cl, 10000)
    avant = _ret(a, f)
    assert avant["statut"] == "ATTENDU" and avant["m"] > 0
    av = _credit(a, f)
    assert av["disponible"] == 0
    assert _ret(a, f)["statut"] == "ANNULE"
    x = _fac(a, f)
    assert x["ttc"] - x["paye"] == pytest.approx(1)     # the stamp duty is never credited
    refused(a.post("/api/remboursements", {"client_id": cl, "avoir_id": av["id"], "montant": 1}), 409)
    ok(a.post(f"/api/avoirs/{av['id']}/annuler", {"motif": "erreur"}))
    assert _ret(a, f) == avant                          # given back as it was
    assert _fac(a, f)["paye"] == pytest.approx(avant["m"])


def test_partial_credit_notes_lower_the_expected_withholding_and_give_it_back(s):
    a, cl = s.a, _client(s.a, **RS)
    f = _invoice(s, cl, 10000)
    avant = _ret(a, f)
    a1, a2 = _credit(a, f, 0.25), _credit(a, f, 0.75)
    assert _ret(a, f)["statut"] == "ANNULE" and a1["disponible"] == a2["disponible"] == 0
    ok(a.post(f"/api/avoirs/{a1['id']}/annuler", {"motif": "erreur"}))
    r = _ret(a, f)
    assert r["statut"] == "ATTENDU" and r["m"] == pytest.approx(avant["m"] * 0.25, abs=0.2)
    ok(a.post(f"/api/avoirs/{a2['id']}/annuler", {"motif": "erreur"}))
    assert _ret(a, f) == avant


def test_a_certified_withholding_is_not_touched_by_a_credit_note(s):
    a, cl = s.a, _client(s.a, **RS)
    f = _invoice(s, cl, 10000)
    rid = a.sql("SELECT id FROM retenues_clients WHERE facture_id=%s", (f,), one=True)["id"]
    ok(a.put(f"/api/retenues/{rid}", {"numero_certificat": "C-1"}))
    avant = _ret(a, f)
    _credit(a, f, 0.5)
    assert _ret(a, f) == avant


def test_a_credit_note_beside_a_pending_cheque_stays_the_customers(s):
    a, cl = s.a, _client(s.a)
    f = _invoice(s, cl, 1000)
    ttc = _fac(a, f)["ttc"]
    e = ok(a.post("/api/encaissements", {"client_id": cl, "methode": "CHEQUE", "montant": ttc, "date_paiement": TODAY, "statut": "EN_ATTENTE",
                                         "reference": "CH-1", "date_echeance": "2030-01-31",
                                         "affectations": [{"facture_id": f, "montant_affecte": ttc}]}))
    eid = e.get("id") or e["encaissement"]["id"]
    assert a.sql("SELECT statut FROM encaissements WHERE id=%s", (eid,), one=True)["statut"] == "EN_ATTENTE"
    av = _credit(a, f, 0.3)
    credit = float(av["montant_ttc"])
    assert av["disponible"] == pytest.approx(credit)
    pay = {"client_id": cl, "avoir_id": av["id"], "montant": credit}
    refused(a.post("/api/remboursements", pay), 409)    # the cheque may still bounce
    ok(a.put(f"/api/encaissements/{eid}/statut", {"statut": "RECU"}))
    assert _fac(a, f)["paye"] == pytest.approx(ttc) and _fac(a, f)["statut"] == "PAYEE"
    ok(a.post("/api/remboursements", pay))


def test_an_error_in_the_balance_undoes_the_payment(s, monkeypatch):
    import routes.tresorerie as tr
    a, cl = s.a, _client(s.a)
    f = _invoice(s, cl, 1000)
    real = tr.exe

    def boom(db, sql, *k, **kw):
        if "UPDATE factures SET montant_paye" in sql:
            raise RuntimeError("base coupée")
        return real(db, sql, *k, **kw)
    monkeypatch.setattr(tr, "exe", boom)
    try:
        assert a.post("/api/encaissements", {"client_id": cl, "methode": "VIREMENT", "montant": 100, "date_paiement": TODAY,
                                             "affectations": [{"facture_id": f, "montant_affecte": 100}]}).status_code >= 500
    except RuntimeError:
        pass
    monkeypatch.undo()
    assert a.sql("SELECT COUNT(*) n FROM encaissement_affectations WHERE facture_id=%s", (f,), one=True)["n"] == 0


# ── Issuing an invoice ───────────────────────────────────────────────────────

def test_a_draft_is_only_issued_or_cancelled(s):
    a, f = s.a, _invoice(s, _client(s.a), issue=False)
    for st in ("EN_REGLEMENT", "PARTIELLE", "PAYEE"):
        assert a.put(f"/api/factures/{f}/statut", {"statut": st}).status_code in (400, 409)
    assert _fac(a, f)["statut"] == "BROUILLON"
    ok(a.put(f"/api/factures/{f}/statut", {"statut": "ENVOYEE"}))
    refused(a.put(f"/api/factures/{f}/statut", {"statut": "EN_REGLEMENT"}), 409)


def test_an_invoice_issued_twice_at_once_takes_one_number(s):
    a, f = s.a, _invoice(s, _client(s.a), issue=False)
    rs = together(*[lambda: a.put(f"/api/factures/{f}/statut", {"statut": "ENVOYEE"})] * 4)
    nums = {ok(r)["numero"] for r in rs}
    assert nums == {_fac(a, f)["numero"]}
    n = int(re.search(r"(\d+)$", nums.pop()).group(1))
    assert int(re.search(r"(\d+)$", _fac(a, _invoice(s, _client(a)))["numero"]).group(1)) == n + 1


# ── Supplier payments ────────────────────────────────────────────────────────

def _fa(s, sup, ht=2000):
    nom = s.a.sql("SELECT nom FROM fournisseurs WHERE id=%s", (sup,), one=True)["nom"]
    b = s.bc([(s.mat(), 10)], nom)
    br = s.brs(b)[0]["id"]
    ok(s.confirm(br, 10, prix=ht / 10))
    r = ok(s.a.post("/api/achats/fa/from-brs", {"br_ids": [br], "date_facture": TODAY, "numero_fournisseur": f"X{br}"}))
    return r.get("id") or r["fa_id"]


def _paid(a, fa):
    return a.sql("SELECT statut, montant_ttc::float ttc, montant_paye::float paye FROM factures_achat WHERE id=%s", (fa,), one=True)


def _pay(a, sup, montant, aff, rs=()):
    return a.post("/api/achats/paiements", {"fournisseur_id": sup, "date_paiement": TODAY, "auto": False,
        "lignes": [{"methode": "VIREMENT", "montant": montant}] + [{"methode": "RETENUE", "fa_id": f, "montant": m} for f, m in rs],
        "affectations": [{"fa_id": f, "montant": m} for f, m in aff]})


def test_a_supplier_invoice_paid_by_two_people_at_once_is_paid_once(s):
    a, sup = s.a, s.sup()[0]
    for _ in range(5):
        fa = _fa(s, sup, 100)
        ttc = _paid(a, fa)["ttc"]
        assert sorted(r.status_code for r in together(*[lambda: _pay(a, sup, ttc, [(fa, ttc)])] * 2)) == [201, 409]
        assert _paid(a, fa)["paye"] == pytest.approx(ttc)


def test_a_payment_whose_balance_fails_is_not_saved(s, monkeypatch):
    import routes.achats_finance as af
    a, sup = s.a, s.sup()[0]
    fa = _fa(s, sup, 100)
    ttc = _paid(a, fa)["ttc"]
    monkeypatch.setattr(af, "recompute_fa", lambda db, i: (_ for _ in ()).throw(RuntimeError("connexion perdue")))
    try:
        assert _pay(a, sup, ttc, [(fa, ttc)]).status_code >= 500
    except RuntimeError:
        pass
    monkeypatch.undo()
    assert a.sql("SELECT COUNT(*) n FROM paiement_fournisseur_affectations WHERE fa_id=%s", (fa,), one=True)["n"] == 0
    ok(_pay(a, sup, ttc, [(fa, ttc)]))


def test_paying_one_invoice_does_not_withhold_on_another(s):
    a, sup = s.a, s.sup()[0]
    f1, f2 = _fa(s, sup), _fa(s, sup)
    ttc = _paid(a, f1)["ttc"]
    refused(_pay(a, sup, ttc - 20, [(f1, ttc)], [(f1, 20), (f2, 20)]), 400)
    assert _paid(a, f2)["paye"] == 0
    ok(_pay(a, sup, ttc - 20, [(f1, ttc)], [(f1, 20)]))
    # withholding alone, on purpose
    ok(a.post("/api/achats/paiements", {"fournisseur_id": sup, "date_paiement": TODAY, "auto": False,
                                        "lignes": [{"methode": "RETENUE", "fa_id": f2, "montant": 20}]}))
    assert _paid(a, f2)["paye"] == pytest.approx(20)


# ── Purchase requests ────────────────────────────────────────────────────────

def test_the_workshop_chief_does_not_decide_on_requests(s):
    a, sup = s.a, s.sup()[0]
    d = s.da(s.mat())
    for st in ("APPROVED", "REJECTED"):
        refused(a.put(f"/api/achats/da/{d}", {"statut": st, "fournisseur_id": sup}, role="CHEF_ATELIER"), 403)
    ok(a.put(f"/api/achats/da/{d}", {"quantite": 12}, role="CHEF_ATELIER"))        # still corrects a waiting request
    ok(a.put(f"/api/achats/da/{d}", {"statut": "APPROVED", "fournisseur_id": sup}, role="WAREHOUSE_MANAGER"))
    refused(a.put(f"/api/achats/da/{d}", {"quantite": 500}, role="CHEF_ATELIER"), 403)


def test_the_amount_limit_holds_after_approval_and_for_a_typed_order(s):
    a, (sup, nom) = s.a, s.sup()
    ok(a.put("/api/settings/bulk", {"settings": {"da_approval_threshold": "1000"}}))
    try:
        m = s.mat(prix=10)
        d, _, _ = s.ordered_da(m, 10, sup)
        refused(a.put(f"/api/achats/da/{d}", {"quantite": 1000}, role="MANAGER"), 403)
        assert float(s.one("demandes_achat", d, "quantite")) == 10
        ok(a.put(f"/api/achats/da/{d}", {"quantite": 50}, role="MANAGER"))
        order = lambda da, q, role: a.post("/api/achats/bc", {"fournisseur": nom, "da_id": da, "lignes": [
            {"materiau_id": m, "description": "x", "quantite": q, "unite": "kg"}]}, role=role)
        big, small = s.da(m, 1000), s.da(m, 10)
        refused(order(big, 1000, "MANAGER"), 403)
        refused(order(small, 1000, "MANAGER"), 403)     # a small request does not cover a large order
        ok(order(small, 10, "MANAGER"))
        refused(order(small, 10, "MANAGER"), 409)       # one live order per request
        ok(order(big, 1000, "ADMIN"))
        # through a price request: the quoted price counts (catalogue 10 x 20 = 200, quoted 100 x 20 = 2000)
        d = s.da(m, 20)
        dp = ok(a.post("/api/achats/demandes-prix", {"fournisseur_ids": [sup], "lignes": [{"materiau_id": m, "quantite": 20, "da_id": d}]}))
        ligne = dp["lignes"][0]["id"]
        ok(a.put(f"/api/achats/demandes-prix/{dp['id']}/offres", {"fournisseur_id": sup, "offres": [{"ligne_id": ligne, "prix_unitaire": 100}]}))
        refused(a.post(f"/api/achats/demandes-prix/{dp['id']}/commander", {}, role="MANAGER"), 403)
        ok(a.post(f"/api/achats/demandes-prix/{dp['id']}/commander", {}))
    finally:
        ok(a.put("/api/settings/bulk", {"settings": {"da_approval_threshold": "0"}}))


# ── PINs ─────────────────────────────────────────────────────────────────────

def test_a_trivial_or_published_pin_no_longer_opens_an_account(pg_app):
    from auth import hash_pin
    from pin_policy import weak_pins
    a = pg_app
    for name, pin, code in (("rev_faible", weak_pins()[0], 401), ("rev_solide", "4829", 403)):
        a.sql("INSERT INTO users (username, nom, prenom, role, pin_hash, actif) VALUES (%s,'R','R','MANAGER',%s,TRUE)", (name, hash_pin(pin)))
        r = refused(a.post("/api/auth/login", {"username": name, "password": pin}), code)
        assert ("setup_token" in str(r)) == (code == 403)
