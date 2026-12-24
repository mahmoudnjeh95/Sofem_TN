"""One selling price for a sale: changed on one document, it changes on every document carrying it, with the totals."""
import itertools

import pytest

from test_production_purchasing_fixes import Shop, ok

_c = itertools.count(1)


@pytest.fixture(scope="module")
def s(pg_app):
    return Shop(pg_app)


def client(a, **kw):
    return ok(a.post("/api/clients", {"nom": f"PX client {next(_c)}", **kw}))["id"]


def order(a, cl, *lines):
    return ok(a.post("/api/commandes-client", {"client_id": cl, "lignes": [
        {"produit_id": p, "designation": f"L{i}", "quantite": n, "prix_unitaire_ht": pu} for i, (p, n, pu) in enumerate(lines)]}))["id"]


def lines(a, cmd):
    return ok(a.get(f"/api/commandes-client/{cmd}"))["lignes"]


def no(r, text, code=409):
    assert r.status_code == code and text in r.text, r.text


def f1(a, sql, *p):
    return float(list(a.sql(sql, p, one=True).values())[0] or 0)


def made(s, qty=10, pu=100, cl=None, n=1):
    """An order in production: (order, order lines, OFs)."""
    a, p = s.a, s.prod(pu)
    c = order(a, cl or client(a), *[(p, qty + i, pu) for i in range(n)])
    ok(a.post(f"/api/commandes-client/{c}/create-ofs", {}))
    return c, lines(a, c), [o["id"] for o in a.sql("SELECT id FROM ordres_fabrication WHERE commande_id=%s ORDER BY id", (c,))]


def consistent(a, cmd=None, fac=None):
    """A document's header is the sum of its lines."""
    if cmd:
        d = ok(a.get(f"/api/commandes-client/{cmd}"))
    else:
        d = ok(a.get(f"/api/factures/{fac}"))
    assert abs(d["montant_ht"] - sum(l["montant_ht"] for l in d["lignes"])) < 0.0011
    assert abs(d["montant_ttc"] - d["montant_ht"] - d["montant_fodec"] - d["montant_tva"] - d["timbre"]) < 0.0011
    return d


def test_from_the_order_to_the_draft_invoice_and_back(s):
    a = s.a
    c, ls, (o,) = made(s)
    before = consistent(a, cmd=c)
    r = ok(a.put(f"/api/commandes-client/{c}/lignes/{ls[0]['id']}/prix", {"prix": "120,5"}))
    assert {d["type"] for d in r["documents"]} == {"COMMANDE_CLIENT", "OF"} and r["non_modifies"] == []
    d = consistent(a, cmd=c)
    assert d["montant_ht"] == 1205 and d["montant_tva"] == pytest.approx(before["montant_tva"] * 1.205, abs=0.002)
    assert f1(a, "SELECT produit_prix_snapshot FROM ordres_fabrication WHERE id=%s", o) == 120.5
    assert f1(a, "SELECT montant_vente_ht FROM of_invoice_snapshot WHERE of_id=%s", o) == 1205
    a.sql("UPDATE ordres_fabrication SET statut='COMPLETED' WHERE id=%s", (o,))
    f = ok(a.post(f"/api/factures/from-commande/{c}", {}))
    # back from the draft invoice: order and work order follow
    r = ok(a.put(f"/api/factures/{f['id']}/lignes/{f['lignes'][0]['id']}/prix", {"prix": 90}))
    assert {d["type"] for d in r["documents"]} == {"COMMANDE_CLIENT", "OF", "FACTURE"}
    assert consistent(a, fac=f["id"])["montant_ht"] == 900 == consistent(a, cmd=c)["montant_ht"]
    # and from the work order
    ok(a.put(f"/api/of/{o}/prix", {"prix": 95}, "FINANCE"))
    assert consistent(a, fac=f["id"])["montant_ht"] == 950 == consistent(a, cmd=c)["montant_ht"]
    # issued: nothing moves any more, from anywhere
    ok(a.put(f"/api/factures/{f['id']}/statut", {"statut": "ENVOYEE"}))
    for path in (f"commandes-client/{c}/lignes/{ls[0]['id']}", f"of/{o}", f"factures/{f['id']}/lignes/{f['lignes'][0]['id']}"):
        no(a.put(f"/api/{path}/prix", {"prix": 50}), "avoir")
    assert consistent(a, fac=f["id"])["montant_ht"] == 950 == consistent(a, cmd=c)["montant_ht"]


def test_invoice_of_one_work_order(s):
    a = s.a
    o = s.of(s.prod(100), 4, client_id=client(a))
    a.sql("UPDATE ordres_fabrication SET statut='COMPLETED' WHERE id=%s", (o,))
    f = ok(a.post(f"/api/factures/from-of/{o}", {}))["id"]
    l = ok(a.get(f"/api/factures/{f}"))["lignes"][0]
    ok(a.put(f"/api/factures/{f}/lignes/{l['id']}/prix", {"prix": 70}))
    d = consistent(a, fac=f)
    assert d["montant_ht"] == 280 and f1(a, "SELECT produit_prix_snapshot FROM ordres_fabrication WHERE id=%s", o) == 70
    assert consistent(a, cmd=a.sql("SELECT commande_id c FROM ordres_fabrication WHERE id=%s", (o,), one=True)["c"])["montant_ht"] == 280


def test_same_product_on_two_lines_changes_only_its_own(s):
    a = s.a
    c, ls, ofs = made(s, n=2)
    ok(a.put(f"/api/commandes-client/{c}/lignes/{ls[1]['id']}/prix", {"prix": 130}))
    assert [f1(a, "SELECT produit_prix_snapshot FROM ordres_fabrication WHERE id=%s", o) for o in ofs] == [100, 130]
    ok(a.put(f"/api/of/{ofs[0]}/prix", {"prix": 80}))
    assert [l["prix_unitaire_ht"] for l in lines(a, c)] == [80, 130]


def stock_order(s, qty=10, remise=0):
    a, m, cl = s.a, s.mat(stock=100), client(s.a)
    p = s.prod(100)
    a.sql("UPDATE produits SET materiau_id=%s WHERE id=%s", (m, p))
    c = order(a, cl, (p, qty, 100))
    b = ok(a.post(f"/api/bl/from-commande/{c}", {}))["id"]
    return c, p, b, ok(a.get(f"/api/bl/{b}/detail"))["lignes"]


def test_delivery_note_delivered_then_invoiced(s):
    a = s.a
    c, p, b, bl = stock_order(s)
    a.sql("UPDATE bl_lignes SET remise_pct=10 WHERE bl_id=%s", (b,))
    ok(a.post(f"/api/bl/{b}/valider", {"lignes": [{"id": bl[0]["id"], "quantite_livree": 6}]}))
    f = ok(a.post("/api/factures/from-bls", {"bl_ids": [b]}))["id"]
    ok(a.put(f"/api/bl/{b}/lignes/{bl[0]['id']}/prix", {"prix": 110}, "FINANCE"))
    assert ok(a.get(f"/api/bl/{b}/detail"))["montant_ht"] == 594            # 6 delivered x 110 - 10 %
    assert consistent(a, fac=f)["montant_ht"] == 594
    assert consistent(a, cmd=c)["montant_ht"] == 1100
    ok(a.put(f"/api/factures/{f}/statut", {"statut": "ENVOYEE"}))
    # the rest of the order can still be sold at another price; the order keeps the invoiced one
    b2 = ok(a.post(f"/api/bl/from-commande/{c}", {}))["id"]
    l2 = ok(a.get(f"/api/bl/{b2}/detail"))["lignes"][0]["id"]
    no(a.put(f"/api/commandes-client/{c}/lignes/{lines(a, c)[0]['id']}/prix", {"prix": 50}), "avoir")
    r = ok(a.put(f"/api/bl/{b2}/lignes/{l2}/prix", {"prix": 105}))
    assert [d["type"] for d in r["documents"]] == ["BL"] and len(r["non_modifies"]) == 1
    assert consistent(a, cmd=c)["montant_ht"] == 1100 and consistent(a, fac=f)["montant_ht"] == 594


def test_price_typed_in_the_delivery_form_reaches_the_order(s):
    a = s.a
    c, p, b, bl = stock_order(s)
    ok(a.put(f"/api/bl/{b}/lignes", {"lignes": [{"produit_id": p, "designation": "x", "quantite": 10, "prix_unitaire_ht": 88,
                                                 "commande_ligne_id": bl[0]["commande_ligne_id"]}]}))
    assert consistent(a, cmd=c)["montant_ht"] == 880


def test_withholding_follows_the_draft(s):
    a = s.a
    cl = client(a)
    a.sql("UPDATE clients SET soumis_retenue=TRUE WHERE id=%s", (cl,))
    c, ls, (o,) = made(s, cl=cl)
    a.sql("UPDATE ordres_fabrication SET statut='COMPLETED' WHERE id=%s", (o,))
    f = ok(a.post(f"/api/factures/from-commande/{c}", {}))["id"]
    ret = lambda: [float(r["montant"]) for r in a.sql("SELECT montant FROM retenues_clients WHERE facture_id=%s AND statut<>'ANNULE'", (f,))]
    one = ret()
    ok(a.put(f"/api/of/{o}/prix", {"prix": 200}))
    assert len(one) == 1 and ret() == [pytest.approx(one[0] * 2, abs=0.01)]
    ok(a.put(f"/api/of/{o}/prix", {"prix": 1}))
    assert ret() == []
    ok(a.put(f"/api/of/{o}/prix", {"prix": 100}))
    assert ret() == one


def test_refusals_and_roles(s):
    a = s.a
    c, ls, (o,) = made(s)
    u = f"/api/commandes-client/{c}/lignes/{ls[0]['id']}/prix"
    for bad in (0, -3, "abc", None):
        assert a.put(u, {"prix": bad}).status_code == 400
    no(a.put(u, {"prix": 60, "catalogue": True}, "FINANCE"), "catalogue", 403)
    assert lines(a, c)[0]["prix_unitaire_ht"] == 100                     # all or nothing
    ok(a.put(u, {"prix": 60, "catalogue": True}, "MANAGER"))
    assert f1(a, "SELECT prix_vente_ht FROM produits WHERE id=%s", ls[0]["produit_id"]) == 60
    ok(a.put(f"/api/commandes-client/{c}/statut", {"statut": "ANNULEE", "reason": "client parti"}))
    no(a.put(u, {"prix": 61}), "annulée")


def test_new_catalogue_price_on_open_documents(s):
    a = s.a
    p, cl = s.prod(100), client(a)
    c1, c2 = order(a, cl, (p, 2, 100)), order(a, cl, (p, 2, 90))
    quote = lambda: ok(a.post("/api/devis", {"client_id": cl, "lignes": [{"produit_id": p, "designation": "x", "quantite": 3, "prix_unitaire_ht": 100}]}))["id"]
    d1, sent = quote(), quote()
    ok(a.put(f"/api/devis/{sent}/statut", {"statut": "ENVOYE"}))
    docs = ok(a.get(f"/api/produits/{p}/prix/documents"))
    assert {(d["type"], d["id"], d["au_catalogue"]) for d in docs} == {("COMMANDE", c1, True), ("COMMANDE", c2, False), ("DEVIS", d1, True)}
    ok(a.put(f"/api/produits/{p}/prix?new_price=150"))
    pick = [{"type": d["type"], "ligne_id": d["ligne_id"]} for d in docs if d["au_catalogue"]]
    assert len(ok(a.post(f"/api/produits/{p}/prix/appliquer", pick))["documents"]) == 2
    assert consistent(a, cmd=c1)["montant_ht"] == 300 and consistent(a, cmd=c2)["montant_ht"] == 180
    dv = ok(a.get(f"/api/devis/{d1}"))
    assert dv["montant_ht"] == 450 and dv["montant_ttc"] > 450
    assert ok(a.get(f"/api/devis/{sent}"))["montant_ht"] == 300          # what the customer received does not move
    ok(a.put(f"/api/devis/{d1}/statut", {"statut": "ENVOYE"}))
    no(a.post(f"/api/produits/{p}/prix/appliquer", pick), "rechargez")


def test_first_price_of_a_product(s):
    p = s.prod(0)
    ok(s.a.put(f"/api/produits/{p}/prix?new_price=12.5"))                # was a server error (division by zero)
    assert f1(s.a, "SELECT prix_vente_ht FROM produits WHERE id=%s", p) == 12.5
    assert s.a.put(f"/api/produits/{p}/prix?new_price=-1").status_code == 400


def issued(s, qty=10, **kw):
    """An order in production, finished and billed: (order, its line, OF, invoice, invoice line)."""
    a = s.a
    c, ls, (o,) = made(s, qty, **kw)
    a.sql("UPDATE ordres_fabrication SET statut='COMPLETED' WHERE id=%s", (o,))
    f = ok(a.post(f"/api/factures/from-commande/{c}", {}))
    ok(a.put(f"/api/factures/{f['id']}/statut", {"statut": "ENVOYEE"}))
    return c, ls[0]["id"], o, f["id"], f["lignes"][0]["id"]


DEAL = {"prix": 80, "emises": True, "motif": "Geste commercial"}


def test_manager_changes_an_issued_invoice(s):
    a = s.a
    c, l, o, f, fl = issued(s)
    before = consistent(a, fac=f)
    u = f"/api/factures/{f}/lignes/{fl}/prix"
    assert a.put(u, {"prix": 80}).json()["error"]
    no(a.put(u, {"prix": 80}), "FACTURE_EMISE")
    no(a.put(u, DEAL, "FINANCE"), "responsables", 403)
    no(a.put(u, {**DEAL, "motif": ""}), "Motif", 400)
    ok(a.put(u, DEAL, "MANAGER"))
    d = consistent(a, fac=f)
    assert (d["numero"], d["date_facture"], d["statut"], d["montant_ht"]) == (before["numero"], before["date_facture"], "ENVOYEE", 800)
    assert consistent(a, cmd=c)["montant_ht"] == 800
    (v,) = ok(a.get(f"/api/factures/{f}/versions"))
    assert v["motif"] == "Geste commercial" and float(v["montant_ttc"]) == before["montant_ttc"]
    for path in (f"/api/factures/{f}/pdf", f"/api/factures/{f}/versions/{v['id']}/pdf"):
        r = a.pdf_get(path)
        assert r.status_code == 200 and r.content[:4] == b"%PDF"
    assert "MODIFICATION" in [e["type"] for e in ok(a.get(f"/api/factures/{f}/historique"))]


def test_issued_invoice_reached_from_the_order_and_the_work_order(s):
    a = s.a
    c, l, o, f, fl = issued(s)
    ok(a.put(f"/api/commandes-client/{c}/lignes/{l}/prix", DEAL))
    assert consistent(a, fac=f)["montant_ht"] == 800
    ok(a.put(f"/api/of/{o}/prix", {**DEAL, "prix": 85}))
    assert consistent(a, fac=f)["montant_ht"] == 850 and len(ok(a.get(f"/api/factures/{f}/versions"))) == 2


def pay(a, f, montant):
    d = ok(a.get(f"/api/factures/{f}"))
    ok(a.post("/api/encaissements", {"client_id": d["client_id"], "methode": "ESPECES", "montant": montant, "date_paiement": d["date_facture"],
                                     "affectations": [{"facture_id": f, "montant_affecte": montant}]}))


def test_payments_on_an_issued_invoice_that_changes(s):
    a = s.a
    c, l, o, f, fl = issued(s)
    u = f"/api/factures/{f}/lignes/{fl}/prix"
    pay(a, f, 700)
    no(a.put(u, {**DEAL, "prix": 50}), "déjà réglés")
    assert consistent(a, fac=f)["montant_ht"] == 1000 and ok(a.get(f"/api/factures/{f}/versions")) == []      # nothing half done
    ok(a.put(u, DEAL))
    d = consistent(a, fac=f)
    assert (d["statut"], d["montant_paye"]) == ("PARTIELLE", 700) and d["reste_a_payer"] == pytest.approx(d["montant_ttc"] - 700)
    pay(a, f, d["reste_a_payer"])
    assert ok(a.get(f"/api/factures/{f}"))["statut"] == "PAYEE"
    ok(a.put(u, {**DEAL, "prix": 90}))
    assert ok(a.get(f"/api/factures/{f}"))["statut"] == "PARTIELLE"


@pytest.mark.parametrize("why, sql", [
    ("TTN", "UPDATE factures SET efacture_soumise=TRUE WHERE id=%(f)s"),
    ("TTN", "UPDATE factures SET efacture_ttn_statut='DEPOSEE' WHERE id=%(f)s"),
    ("avoir", """INSERT INTO avoirs (numero, facture_id, motif, montant_ht, montant_ttc, statut) VALUES ('AVX-%(f)s', %(f)s, 'x', 1, 1, 'VALIDE')"""),
    ("certificat", """INSERT INTO retenues_clients (facture_id, client_id, taux, base, montant, numero_certificat)
                      SELECT id, client_id, 1, 1, 1, 'C1' FROM factures WHERE id=%(f)s"""),
])
def test_issued_invoice_that_can_no_longer_change(s, why, sql):
    c, l, o, f, fl = issued(s)
    s.a.sql(sql, {"f": f})
    no(s.a.put(f"/api/factures/{f}/lignes/{fl}/prix", DEAL), why)


def test_filed_vat_month_blocks_the_change(s):
    a = s.a
    c, l, o, f, fl = issued(s)
    per = ok(a.get(f"/api/factures/{f}"))["date_facture"][:7]
    a.sql("INSERT INTO declarations_mensuelles (periode, statut, date_depot) VALUES (%s, 'DEPOSEE', CURRENT_DATE)", (per,))
    try:
        no(a.put(f"/api/factures/{f}/lignes/{fl}/prix", DEAL), "TVA")
    finally:
        a.sql("DELETE FROM declarations_mensuelles WHERE periode=%s", (per,))
