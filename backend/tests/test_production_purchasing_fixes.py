"""Work orders, stock and purchasing: wrong quantities, lost data and dead ends found by the bug review.

Each test drives the real app on the throwaway PostgreSQL of ``pg_app`` and reads the result back from the tables.
"""
import itertools
import threading
import time
from datetime import datetime, timedelta

import pytest

_n = itertools.count(1)
DUE = "2030-01-31"


def ok(r):
    assert r.status_code < 300, f"{r.status_code} {r.text[:400]}"
    return r.json()


def refused(r, code=409):
    assert r.status_code == code, f"{r.status_code} {r.text[:400]}"
    return r.json()


class Shop:
    """Short ways to create what a test needs."""

    def __init__(self, app):
        self.a = app

    def mat(self, stock=0.0, prix=10):
        i = next(_n)
        return ok(self.a.post("/api/materiaux", {"code": f"PF-M{i}", "nom": f"PF matière {i}", "unite": "kg",
                                                 "stock_actuel": stock, "prix_unitaire": prix}))["id"]

    def prod(self, prix=100):
        return ok(self.a.post("/api/produits", {"nom": f"PF produit {next(_n)}", "prix_vente_ht": prix}))["id"]

    def sup(self):
        nom = f"PF fournisseur {next(_n)}"
        return ok(self.a.post("/api/fournisseurs", {"nom": nom}))["id"], nom

    def of(self, prod, qty=10, mats=(), **kw):
        return ok(self.a.post("/api/of", {"produit_id": prod, "quantite": qty, "date_echeance": DUE,
                                          "bom_overrides": [{"materiau_id": m, "quantite_requise": n} for m, n in mats], **kw}))["id"]

    def of_op(self, statut="APPROVED", **kw):
        """An OF with one operation; returns (of, operation)."""
        o = self.of(self.prod(), operations=[{"operation_nom": "Coupe"}], **kw)
        if statut:
            ok(self.a.put(f"/api/of/{o}", {"statut": statut}))
        return o, self.a.sql("SELECT id FROM of_operations WHERE of_id=%s", (o,), one=True)["id"]

    def bc(self, lignes, nom=None, send=True):
        nom = nom or self.sup()[1]
        b = ok(self.a.post("/api/achats/bc", {"fournisseur": nom, "lignes": [
            {"materiau_id": m, "description": "x", "quantite": n, "unite": "kg"} for m, n in lignes]}))["id"]
        if send:
            ok(self.a.put(f"/api/achats/bc/{b}/statut?statut=ENVOYE"))
        return b

    def brs(self, bc):
        return self.a.sql("SELECT id, statut FROM bons_reception WHERE bc_id=%s ORDER BY id", (bc,))

    def confirm(self, br, *qtes, prix=10, **kw):
        ls = self.a.sql("SELECT id FROM br_lignes WHERE br_id=%s ORDER BY id", (br,))
        return self.a.put(f"/api/achats/br/{br}/confirmer", {"lignes": [
            {"br_ligne_id": l["id"], "quantite_recue": n, "prix_unitaire": prix} for l, n in zip(ls, qtes)], **kw})

    def da(self, mat, qty=10, **kw):
        return ok(self.a.post("/api/achats/da", {"materiau_id": mat, "description": "besoin", "quantite": qty,
                                                 "unite": "kg", **kw}))["id"]

    def ordered_da(self, mat, qty=10, sup=None, **kw):
        d = self.da(mat, qty, **kw)
        r = ok(self.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED", "fournisseur_id": sup or self.sup()[0]}))
        return d, r["bc_id"], r["br_id"]

    def one(self, table, id_, col="statut"):
        return self.a.sql(f"SELECT {col} AS v FROM {table} WHERE id=%s", (id_,), one=True)["v"]

    def stock(self, m):
        return float(self.one("materiaux", m, "stock_actuel"))

    def incoming(self, m):
        mrp = next(r for r in ok(self.a.get("/api/mrp/run?include_ok=true"))["rows"] if r["id"] == m)["incoming"]
        atp = ok(self.a.get(f"/api/atp/check?materiau_id={m}&quantity=1"))["incoming"]
        assert mrp == atp
        return mrp


@pytest.fixture
def s(pg_app):
    return Shop(pg_app)


@pytest.fixture
def no_negative_stock(pg_app):
    ok(pg_app.put("/api/settings/bulk", {"settings": {"stock_negatif_autorise": "false"}}))
    yield
    ok(pg_app.put("/api/settings/bulk", {"settings": {"stock_negatif_autorise": "true"}}))


def together(*fns):
    """Run the calls at the same moment; their results in order."""
    gate, out = threading.Barrier(len(fns)), [None] * len(fns)

    def run(i, f):
        gate.wait()
        out[i] = f()
    ts = [threading.Thread(target=run, args=(i, f)) for i, f in enumerate(fns)]
    [t.start() for t in ts]
    [t.join(60) for t in ts]
    return out


# ── 2. Editing an OF not started yet ─────────────────────────────────────────

def _snap(a, o):
    return a.sql("SELECT produit_id, quantite_of::float q, produit_prix_unitaire::float pu, montant_vente_ht::float ht, "
                 "cost_materiel_estime::float mat, cost_sous_traitance::float st, marge_brute_estime::float marge "
                 "FROM of_invoice_snapshot WHERE of_id=%s", (o,), one=True)


def _bl(a, o):
    return a.sql("SELECT id, numero, statut, quantite::float q FROM bons_livraison WHERE of_id=%s ORDER BY id", (o,))


def test_editing_product_and_quantity_carries_price_amount_margin_and_delivery_note(s):
    p1, p2, m = s.prod(100), s.prod(300), s.mat(1000, 10)
    o = s.of(p1, 10, [(m, 10)])
    ok(s.a.put(f"/api/of/{o}/full", {"produit_id": p2, "quantite": 50, "date_echeance": DUE, "sous_traitant_cout": 500,
                                     "bom_overrides": [{"materiau_id": m, "quantite_requise": 1}]}))
    assert _snap(s.a, o) == {"produit_id": p2, "q": 50, "pu": 300, "ht": 15000, "mat": 500, "st": 500, "marge": 14000}
    assert [b["q"] for b in _bl(s.a, o)] == [50]
    cmd = s.a.sql("""SELECT c.montant_ht::float ht, l.quantite::float q, l.produit_id FROM ordres_fabrication o
                     JOIN commandes_client c ON c.id=o.commande_id JOIN commande_client_lignes l ON l.commande_id=c.id
                     WHERE o.id=%s""", (o,), one=True)
    assert cmd == {"ht": 15000, "q": 50, "produit_id": p2}
    for st in ("APPROVED", "IN_PROGRESS", "COMPLETED"):
        ok(s.a.put(f"/api/of/{o}", {"statut": st}))
    f = ok(s.a.post(f"/api/factures/from-of/{o}"))
    line = s.a.sql("SELECT produit_id, quantite::float q, montant_ht::float ht FROM facture_lignes WHERE facture_id=%s", (f["id"],), one=True)
    assert line == {"produit_id": p2, "q": 50, "ht": 15000}


def test_editing_the_quantity_keeps_the_negotiated_price(s):
    p = s.prod(100)
    o = s.of(p, 10)
    s.a.sql("UPDATE ordres_fabrication SET produit_prix_snapshot=80, quantite_facturee=9.5 WHERE id=%s", (o,))
    ok(s.a.put(f"/api/of/{o}/full", {"produit_id": p, "quantite": 20, "date_echeance": DUE}))
    assert float(s.one("ordres_fabrication", o, "produit_prix_snapshot")) == 80
    assert (_snap(s.a, o)["pu"], _snap(s.a, o)["ht"]) == (80, 1600)
    assert s.one("ordres_fabrication", o, "quantite_facturee") is None
    # a header-only edit leaves an ordered decimal quantity alone
    s.a.sql("UPDATE ordres_fabrication SET quantite_facturee=19.5 WHERE id=%s", (o,))
    ok(s.a.put(f"/api/of/{o}/full", {"produit_id": p, "quantite": 20, "date_echeance": DUE, "notes": "urgent"}))
    assert float(s.one("ordres_fabrication", o, "quantite_facturee")) == 19.5


def test_a_delivered_or_invoiced_of_keeps_its_product_and_quantity(s):
    p = s.prod()
    o = s.of(p, 10)
    b = _bl(s.a, o)[0]["id"]
    s.a.sql("UPDATE bons_livraison SET statut='LIVRE', quantite_livree=10 WHERE id=%s", (b,))
    refused(s.a.put(f"/api/of/{o}/full", {"produit_id": p, "quantite": 20, "date_echeance": DUE}))
    assert _bl(s.a, o)[0]["q"] == 10
    o = s.of(p, 10)
    s.a.sql("INSERT INTO factures (numero, of_id, statut, date_facture, montant_ttc) VALUES (%s,%s,'EMISE',CURRENT_DATE,1)", (f"PF-{o}", o))
    refused(s.a.put(f"/api/of/{o}/full", {"produit_id": p, "quantite": 20, "date_echeance": DUE}))
    ok(s.a.put(f"/api/of/{o}/full", {"produit_id": p, "quantite": 10, "date_echeance": DUE, "notes": "x"}))


def test_subcontract_cost_corrected_during_production_reaches_the_costs(s):
    p = s.prod(100)
    o = s.of(p, 10)
    for st in ("APPROVED", "IN_PROGRESS"):
        ok(s.a.put(f"/api/of/{o}", {"statut": st}))
    ok(s.a.put(f"/api/of/{o}/full", {"produit_id": p, "quantite": 10, "date_echeance": DUE, "sous_traitant_cout": 250}))
    assert (_snap(s.a, o)["st"], _snap(s.a, o)["marge"]) == (250, 750)
    ok(s.a.put(f"/api/of/{o}", {"statut": "COMPLETED"}))
    assert float(s.a.sql("SELECT cost_total_reel v FROM of_invoice_snapshot WHERE of_id=%s", (o,), one=True)["v"]) == 250


# ── 3, 4, 22. Receiving ──────────────────────────────────────────────────────

def test_the_same_material_on_two_lines_enters_stock_twice(s):
    m = s.mat(5, 10)
    br = s.brs(s.bc([(m, 100), (m, 50)]))[0]["id"]
    ok(s.confirm(br, 100, 50))
    assert s.stock(m) == 155
    assert [float(x["quantite"]) for x in s.a.sql("SELECT quantite FROM mouvements_stock WHERE document_type='BR' AND document_id=%s ORDER BY id", (br,))] == [100, 50]


def test_lines_left_out_of_a_confirmation_are_not_received_with_another_lines_quantity(s):
    m1, m2 = s.mat(), s.mat()
    br = s.brs(s.bc([(m1, 10), (m2, 10)]))[0]["id"]
    first = s.a.sql("SELECT id FROM br_lignes WHERE br_id=%s ORDER BY id LIMIT 1", (br,), one=True)["id"]
    ok(s.a.put(f"/api/achats/br/{br}/confirmer", {"lignes": [{"br_ligne_id": first, "quantite_recue": 10, "prix_unitaire": 5}]}))
    assert (s.stock(m1), s.stock(m2)) == (10, 0)


def test_two_people_confirming_the_same_receipt_book_it_once(s):
    m = s.mat()
    bc = s.bc([(m, 100)])
    br = s.brs(bc)[0]["id"]
    codes = sorted(r.status_code for r in together(lambda: s.confirm(br, 40), lambda: s.confirm(br, 40)))
    assert codes == [200, 409]
    assert s.stock(m) == 40
    assert [b["statut"] for b in s.brs(bc)] == ["PARTIEL", "EN_ATTENTE"]


def test_a_stock_issue_during_a_receipt_is_not_lost(s):
    m = s.mat(50)
    br = s.brs(s.bc([(m, 100)]))[0]["id"]
    out = []
    with s.a.conn() as c:
        c.autocommit = False
        cur = c.cursor()
        cur.execute("UPDATE materiaux SET stock_actuel = stock_actuel - 30 WHERE id=%s", (m,))
        t = threading.Thread(target=lambda: out.append(s.confirm(br, 100)))
        t.start()
        time.sleep(1)
        c.commit()
        t.join(60)
    ok(out[0])
    assert s.stock(m) == 120


def test_notes_typed_at_reception_are_kept(s):
    br = s.brs(s.bc([(s.mat(), 10)]))[0]["id"]
    before = s.one("bons_reception", br, "notes")
    ok(s.confirm(br, 10, notes="2 barres rouillées"))
    assert s.one("bons_reception", br, "notes") == f"{before}\n2 barres rouillées"


# ── 5, 21. Cancelling a purchase request ─────────────────────────────────────

def test_an_ordered_request_can_be_cancelled_with_its_order_and_receipt(s):
    d, bc, br = s.ordered_da(s.mat(), notes="Nuance S235")
    ok(s.a.put(f"/api/achats/da/{d}/cancel", {"reason": "plus besoin"}))
    assert (s.one("demandes_achat", d), s.one("bons_commande", bc), s.one("bons_reception", br)) == ("CANCELLED", "ANNULE", "ANNULE")
    assert s.one("demandes_achat", d, "notes") == "Nuance S235\nMotif d'annulation : plus besoin"
    assert s.one("demandes_achat", d, "cancel_reason") == "plus besoin"
    refused(s.a.put(f"/api/achats/da/{d}/cancel", {"reason": "encore une fois"}), 400)


def test_a_request_with_goods_in_stock_cannot_be_cancelled(s):
    m = s.mat()
    d, bc, br = s.ordered_da(m)
    ok(s.confirm(br, 4))
    refused(s.a.put(f"/api/achats/da/{d}/cancel", {"reason": "plus besoin"}))
    assert (s.one("demandes_achat", d), s.one("bons_commande", bc), s.one("bons_reception", br), s.stock(m)) == ("ORDERED", "RECU_PARTIEL", "PARTIEL", 4)
    refused(s.a.put(f"/api/achats/bc/{bc}/cancel", {"reason": "plus besoin"}), 400)


def test_cancelling_an_order_an_of_or_a_maintenance_keeps_their_notes(s):
    bc = s.bc([(s.mat(), 5)])
    s.a.sql("UPDATE bons_commande SET notes='Livrer atelier 2' WHERE id=%s", (bc,))
    ok(s.a.put(f"/api/achats/bc/{bc}/cancel", {"reason": "rupture chez eux"}))
    assert s.one("bons_commande", bc, "notes") == "Livrer atelier 2\nMotif d'annulation : rupture chez eux"
    o = s.of(s.prod(), notes="Peinture RAL 7016")
    ok(s.a.put(f"/api/of/{o}/cancel", {"reason": "client annule"}))
    assert s.one("ordres_fabrication", o, "notes") == "Peinture RAL 7016\nMotif d'annulation : client annule"
    mach = ok(s.a.post("/api/machines", {"nom": f"PF mach {next(_n)}"}))["id"]
    om = ok(s.a.post("/api/maintenance", {"machine_id": mach, "titre": "Graissage"}))["id"]
    ok(s.a.put(f"/api/maintenance/{om}/cancel", {"reason": "erreur de saisie"}))
    assert s.one("ordres_maintenance", om, "notes") == "erreur de saisie"      # no notes: the reason alone, as before


# ── 6. Cancelling an OF ──────────────────────────────────────────────────────

def test_cancelling_an_of_keeps_the_receipts_already_in_stock(s):
    m = s.mat()
    o = s.of(s.prod(), 10, [(m, 10)])
    d = s.a.sql("SELECT id FROM demandes_achat WHERE of_id=%s", (o,), one=True)["id"]
    r = ok(s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED", "fournisseur_id": s.sup()[0]}))
    ok(s.confirm(r["br_id"], 6))
    rest = s.brs(r["bc_id"])[1]["id"]
    ok(s.a.put(f"/api/of/{o}/cancel", {"reason": "client annule"}))
    assert (s.one("bons_reception", r["br_id"]), s.one("bons_reception", rest), s.one("bons_commande", r["bc_id"])) == ("PARTIEL", "ANNULE", "RECU")
    assert s.stock(m) == 6
    assert r["br_numero"] in s.a.get("/api/achats/br-a-facturer").text


# ── 9. Expected quantities ───────────────────────────────────────────────────

def test_the_rest_of_a_partly_received_order_is_still_expected(s):
    m = s.mat()
    bc = s.bc([(m, 100)])
    assert s.incoming(m) == 100
    ok(s.confirm(s.brs(bc)[0]["id"], 40))
    assert s.incoming(m) == 60
    ok(s.confirm(s.brs(bc)[1]["id"], 60))
    assert s.incoming(m) == 0


# ── 10, 11. No dead end after a cancellation ─────────────────────────────────

def test_a_request_whose_order_was_cancelled_can_be_ordered_again(s):
    sup = s.sup()[0]
    d, bc, _ = s.ordered_da(s.mat(), sup=sup)
    ok(s.a.put(f"/api/achats/bc/{bc}/cancel", {"reason": "fournisseur en rupture"}))
    assert s.one("demandes_achat", d) == "PENDING"
    assert next(x for x in ok(s.a.get("/api/achats/da")) if x["id"] == d)["bc"] is None
    r = ok(s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED", "fournisseur_id": sup}))
    assert r["bc_id"] != bc and s.one("demandes_achat", d) == "ORDERED"


def test_a_request_left_approved_by_an_old_cancellation_can_be_ordered(s):
    sup = s.sup()[0]
    d, bc, br = s.ordered_da(s.mat(), sup=sup)
    s.a.sql("UPDATE bons_commande SET statut='ANNULE' WHERE id=%s", (bc,))
    s.a.sql("UPDATE bons_reception SET statut='ANNULE' WHERE id=%s", (br,))
    s.a.sql("UPDATE demandes_achat SET statut='APPROVED', fournisseur_id=%s WHERE id=%s", (sup, d))
    r = ok(s.a.post("/api/achats/da/bulk-approve", {"ids": [d]}))
    assert r["results"][0]["ok"] and r["results"][0]["bc_id"] != bc


def test_cancelling_the_only_receipt_returns_the_order_to_draft(s):
    m = s.mat()
    d, bc, br = s.ordered_da(m)
    ok(s.a.put(f"/api/achats/bc/{bc}/statut?statut=ENVOYE"))
    s.a.sql("UPDATE br_lignes SET quantite_recue=10 WHERE br_id=%s", (br,))     # typed, never confirmed
    ok(s.a.put(f"/api/achats/br/{br}/cancel", {"reason": "erreur"}))
    assert s.stock(m) == 0, "nothing had entered stock, nothing may leave it"
    assert (s.one("bons_commande", bc), s.one("demandes_achat", d)) == ("DRAFT", "ORDERED")
    ok(s.a.put(f"/api/achats/bc/{bc}/statut?statut=ENVOYE"))
    assert [b["statut"] for b in s.brs(bc)] == ["ANNULE", "EN_ATTENTE"]


def test_cancelling_the_remainder_closes_the_order_with_what_came(s):
    m = s.mat()
    d, bc, br = s.ordered_da(m)
    ok(s.confirm(br, 4))
    ok(s.a.put(f"/api/achats/br/{s.brs(bc)[1]['id']}/cancel", {"reason": "solde abandonné"}))
    assert (s.one("bons_commande", bc), s.one("demandes_achat", d), s.stock(m), s.incoming(m)) == ("RECU", "RECEIVED", 4, 0)


def test_cancelling_a_booked_receipt_makes_its_quantity_due_again(s):
    m = s.mat()
    d, bc, br = s.ordered_da(m)
    ok(s.confirm(br, 4))
    ok(s.a.put(f"/api/achats/br/{br}/cancel", {"reason": "mauvaise nuance"}))
    assert (s.stock(m), s.one("bons_commande", bc), s.one("demandes_achat", d)) == (0, "ENVOYE", "ORDERED")
    due = s.a.sql("""SELECT SUM(l.quantite_commandee)::float v FROM br_lignes l JOIN bons_reception b ON b.id=l.br_id
                     WHERE b.bc_id=%s AND b.statut='EN_ATTENTE'""", (bc,), one=True)["v"]
    assert due == 10


# ── 12, 13. Deciding on a request ────────────────────────────────────────────

def test_an_ordered_request_cannot_be_rejected(s):
    d, bc, _ = s.ordered_da(s.mat())
    refused(s.a.put(f"/api/achats/da/{d}", {"statut": "REJECTED", "motif_refus": "trop cher"}))
    refused(s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED"}))
    assert (s.one("demandes_achat", d), s.one("demandes_achat", d, "motif_refus"), s.one("bons_commande", bc)) == ("ORDERED", None, "DRAFT")
    d = s.da(s.mat())
    refused(s.a.put(f"/api/achats/da/{d}", {"statut": "RECEIVED"}), 400)
    ok(s.a.put(f"/api/achats/da/{d}", {"statut": "REJECTED", "motif_refus": "trop cher"}))
    refused(s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED"}))
    assert (s.one("demandes_achat", d), s.one("demandes_achat", d, "motif_refus")) == ("REJECTED", "trop cher")


def test_two_approvals_at_once_order_once(s):
    d, sup = s.da(s.mat()), s.sup()[0]
    go = lambda: s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED", "fournisseur_id": sup})
    assert sorted(r.status_code for r in together(go, go)) == [200, 409]
    assert s.a.sql("SELECT COUNT(*) n FROM bons_commande WHERE da_id=%s", (d,), one=True)["n"] == 1


def test_approval_orders_from_the_supplier_of_the_request_then_the_main_one(s):
    (f1, _), (f2, n2), (f3, n3) = s.sup(), s.sup(), s.sup()
    m = s.mat()
    s.a.sql("INSERT INTO materiau_fournisseurs (materiau_id, fournisseur_id, principal) VALUES (%s,%s,FALSE),(%s,%s,TRUE)", (m, f1, m, f2))
    d = s.da(m)
    assert next(x for x in ok(s.a.get("/api/achats/da")) if x["id"] == d)["fournisseur_nom"] == n2
    assert ok(s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED"}))["fournisseur"] == n2
    d = ok(s.a.post("/api/mrp/create-da", {"materiau_id": m, "quantite": 5, "fournisseur_id": f3}))["id"]
    assert ok(s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED"}))["fournisseur"] == n3
    d = ok(s.a.post("/api/mrp/create-da", {"materiau_id": s.mat(), "quantite": 5, "fournisseur_id": f3}))["id"]
    assert ok(s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED"}))["fournisseur"] == n3


# ── 14. From a request to a price request ────────────────────────────────────

def _rfq(s, das_mats, sup):
    dp = ok(s.a.post("/api/achats/demandes-prix", {"fournisseur_ids": [sup], "lignes": [
        {"materiau_id": m, "quantite": 10, "da_id": d} for d, m in das_mats]}))
    ok(s.a.put(f"/api/achats/demandes-prix/{dp['id']}/offres", {"fournisseur_id": sup, "offres": [
        {"ligne_id": l["id"], "prix_unitaire": 7} for l in dp["lignes"]]}))
    return dp["id"]


def test_ordering_from_a_price_request_orders_its_purchase_requests(s):
    sup, m1, m2 = s.sup()[0], s.mat(), s.mat()
    d1, d2 = s.da(m1), s.da(m2)
    dp = _rfq(s, [(d1, m1), (d2, m2)], sup)
    assert s.one("demandes_achat", d1) in ("DRAFT", "PENDING"), "asking prices is not ordering"
    assert {x["id"] for x in ok(s.a.get(f"/api/document-chain/achat/dp/{dp}"))["das"]} == {d1, d2}
    assert [x["id"] for x in ok(s.a.get(f"/api/document-chain/achat/da/{d1}"))["dps"]] == [dp]
    go = lambda: s.a.post(f"/api/achats/demandes-prix/{dp}/commander", {})
    rs = together(go, go)
    assert sorted(r.status_code for r in rs) == [201, 409]
    bc = next(r for r in rs if r.status_code == 201).json()["bcs"][0]["id"]
    assert (s.one("demandes_achat", d1), s.one("demandes_achat", d2)) == ("ORDERED", "ORDERED")
    refused(s.a.put(f"/api/achats/da/{d1}", {"statut": "APPROVED", "fournisseur_id": sup}))
    assert next(x for x in ok(s.a.get("/api/achats/da")) if x["id"] == d2)["bc"]["id"] == bc
    # the document chain shows both, from the request and from the order
    assert [b["id"] for b in ok(s.a.get(f"/api/document-chain/achat/da/{d2}"))["bcs"]] == [bc]
    assert {x["id"] for x in ok(s.a.get(f"/api/document-chain/achat/bc/{bc}"))["das"]} == {d1, d2}
    # the order also answers d2: cancelling d1 alone may not cancel it
    refused(s.a.put(f"/api/achats/da/{d1}/cancel", {"reason": "plus besoin"}))
    ok(s.a.put(f"/api/achats/bc/{bc}/statut?statut=ENVOYE"))
    ok(s.confirm(s.brs(bc)[0]["id"], 10, 0))
    assert (s.one("demandes_achat", d1), s.one("demandes_achat", d2)) == ("RECEIVED", "ORDERED")
    # the second need is given up by the supplier: it is open again
    ok(s.a.put(f"/api/achats/br/{s.brs(bc)[1]['id']}/cancel", {"reason": "rupture"}))
    assert (s.one("demandes_achat", d1), s.one("demandes_achat", d2), s.one("bons_commande", bc)) == ("RECEIVED", "PENDING", "RECU")


def test_a_need_already_ordered_is_not_ordered_from_a_price_request(s):
    sup, m = s.sup()[0], s.mat()
    d = s.da(m)
    dp = _rfq(s, [(d, m)], sup)
    ok(s.a.put(f"/api/achats/da/{d}", {"statut": "APPROVED", "fournisseur_id": sup}))
    refused(s.a.post(f"/api/achats/demandes-prix/{dp}/commander", {}))
    assert s.one("demandes_prix", dp) == "OUVERTE"
    refused(s.a.post("/api/achats/demandes-prix", {"fournisseur_ids": [sup], "lignes": [{"materiau_id": m, "quantite": 1, "da_id": d}]}))


def test_cancelling_the_order_of_a_price_request_reopens_its_requests(s):
    sup, m = s.sup()[0], s.mat()
    d = s.da(m)
    bc = ok(s.a.post(f"/api/achats/demandes-prix/{_rfq(s, [(d, m)], sup)}/commander", {}))["bcs"][0]["id"]
    ok(s.a.put(f"/api/achats/bc/{bc}/cancel", {"reason": "trop long"}))
    assert s.one("demandes_achat", d) == "PENDING"


# ── 15. Duplicating ──────────────────────────────────────────────────────────

def test_a_duplicated_of_has_its_own_costs_materials_and_options(s):
    m = s.mat(1000, 10)
    o = s.of(s.prod(100), 10, [(m, 20)])
    s.a.sql("""UPDATE ordres_fabrication SET variant_key='c=rouge', variant_selections='{"c":"rouge"}', variant_price_delta=15 WHERE id=%s""", (o,))
    n = ok(s.a.post(f"/api/of/{o}/duplicate", {"quantite": 30}))["id"]
    row = s.a.sql("SELECT variant_key, variant_selections::text sel, produit_prix_snapshot::float pu FROM ordres_fabrication WHERE id=%s", (n,), one=True)
    assert row["variant_key"] == "c=rouge" and "rouge" in row["sel"] and row["pu"] == 115
    assert (_snap(s.a, n)["ht"], _snap(s.a, n)["mat"]) == (3450, 600)
    for st in ("APPROVED", "IN_PROGRESS", "COMPLETED"):
        ok(s.a.put(f"/api/of/{n}", {"statut": st}))
    assert s.stock(m) == 940, "30 pieces take 60 kg, not the 20 kg of the 10 pieces copied"
    assert float(s.a.sql("SELECT cost_total_reel v FROM of_invoice_snapshot WHERE of_id=%s", (n,), one=True)["v"]) == 600


# ── 16. Negative stock not allowed ───────────────────────────────────────────

def test_the_first_operation_waits_for_the_purchase_like_the_of(s, no_negative_stock):
    m = s.mat(5)
    o, op = s.of_op(None, mats=[(m, 10)])
    s.a.put(f"/api/of/{o}", {"statut": "APPROVED"})     # 409: approved, purchase request created
    assert s.one("ordres_fabrication", o) == "APPROVED"
    refused(s.a.put(f"/api/of/{o}/operations/{op}", {"statut": "IN_PROGRESS"}))
    assert (s.one("of_operations", op), s.one("ordres_fabrication", o), s.stock(m)) == ("PENDING", "APPROVED", 5)


def test_cancelling_puts_back_only_what_was_taken(s, no_negative_stock):
    m = s.mat(5)
    o, op = s.of_op(None, mats=[(m, 10)])
    s.a.put(f"/api/of/{o}", {"statut": "APPROVED"})
    s.a.sql("UPDATE demandes_achat SET statut='REJECTED' WHERE of_id=%s", (o,))
    ok(s.a.put(f"/api/of/{o}/operations/{op}", {"statut": "IN_PROGRESS"}))
    assert s.stock(m) == 0
    assert float(s.a.sql("SELECT quantite v FROM mouvements_stock WHERE of_id=%s AND type='SORTIE'", (o,), one=True)["v"]) == 5
    ok(s.a.put(f"/api/of/{o}/cancel", {"reason": "erreur de saisie"}))
    assert s.stock(m) == 5


# ── 8. Times of actions typed offline ────────────────────────────────────────

def _ago(t):
    return (datetime.now() - t).total_seconds()


def test_an_action_sent_later_is_recorded_when_it_was_done(s):
    o, op = s.of_op()
    url = f"/api/of/{o}/operations/{op}"
    ok(s.a.put(url, {"statut": "IN_PROGRESS", "differe_secondes": 3 * 3600}))
    ok(s.a.put(url, {"pause": True, "differe_secondes": 2 * 3600}))
    ok(s.a.put(url, {"pause": False, "differe_secondes": 1.5 * 3600}))
    assert s.one("of_operations", op, "pause_secondes") == pytest.approx(1800, abs=5)
    # an hour that would come before the last event is not believed
    ok(s.a.put(url, {"pause": True, "differe_secondes": 1.75 * 3600}))
    assert _ago(s.one("of_operations", op, "pause_debut")) < 30
    ok(s.a.put(url, {"pause": False}))
    ok(s.a.put(url, {"statut": "COMPLETED", "differe_secondes": 0}))
    assert float(s.one("of_operations", op, "duree_reelle")) == pytest.approx(150, abs=1)


@pytest.mark.parametrize("age", [-3600, 25 * 3600, 1e12])
def test_a_time_in_the_future_or_too_old_is_replaced_by_the_servers(s, age):
    o, op = s.of_op()
    ok(s.a.put(f"/api/of/{o}/operations/{op}", {"statut": "IN_PROGRESS", "differe_secondes": age}))
    assert abs(_ago(s.one("of_operations", op, "debut"))) < 30


def test_the_same_action_received_twice_counts_once(s):
    o, op = s.of_op()
    url = f"/api/of/{o}/operations/{op}"
    ok(s.a.put(url, {"statut": "IN_PROGRESS"}))
    s.a.sql("UPDATE of_operations SET debut = debut - interval '3 hours', dernier_evenement=NULL WHERE id=%s", (op,))
    ok(s.a.put(url, {"statut": "IN_PROGRESS"}))
    assert _ago(s.one("of_operations", op, "debut")) > 3 * 3600 - 30
    ok(s.a.put(url, {"statut": "COMPLETED"}))
    s.a.sql("UPDATE of_operations SET fin = fin - interval '1 hour', duree_reelle=120 WHERE id=%s", (op,))
    ok(s.a.put(url, {"statut": "COMPLETED"}))
    assert float(s.one("of_operations", op, "duree_reelle")) == 120
    assert _ago(s.one("of_operations", op, "fin")) > 3000


def test_a_retried_action_never_undoes_what_came_after(s):
    o, op = s.of_op()
    url = f"/api/of/{o}/operations/{op}"
    ok(s.a.put(f"{url}?action=a-1", {"statut": "IN_PROGRESS"}))
    ok(s.a.put(url, {"statut": "COMPLETED"}))                          # the chief finishes it
    ok(s.a.put(f"{url}?action=a-1", {"statut": "IN_PROGRESS", "differe_secondes": 60}))
    assert s.one("of_operations", op) == "COMPLETED"
    # a refused action is not remembered: it may be sent again
    refused(s.a.put(f"{url}?action=a-2", {"pause": True}), 400)
    ok(s.a.put(url, {"statut": "IN_PROGRESS"}))
    ok(s.a.put(f"{url}?action=a-2", {"pause": True}))
    assert s.one("of_operations", op, "pause_debut") is not None


# ── 17, 20. Maintenance and planning ─────────────────────────────────────────

def test_saving_an_old_maintenance_order_does_not_return_the_machine_to_service(s):
    mach = ok(s.a.post("/api/machines", {"nom": f"PF mach {next(_n)}"}))["id"]
    new = lambda: ok(s.a.post("/api/maintenance", {"machine_id": mach, "titre": "Broche", "statut": "EN_COURS"}))["id"]
    a, b = new(), new()
    ok(s.a.put(f"/api/maintenance/{a}", {"statut": "TERMINE"}))
    assert s.one("machines", mach) == "EN_MAINTENANCE", "the second order is still running"
    ok(s.a.put(f"/api/maintenance/{b}", {"statut": "TERMINE"}))
    assert s.one("machines", mach) == "OPERATIONNELLE"
    s.a.sql("UPDATE machines SET statut='EN_PANNE' WHERE id=%s", (mach,))
    ok(s.a.put(f"/api/maintenance/{a}", {"statut": "TERMINE", "cout_reel": 120}))
    assert s.one("machines", mach) == "EN_PANNE"


def test_emptied_fields_of_a_maintenance_order_and_a_planning_slot_are_saved(s):
    mach = ok(s.a.post("/api/machines", {"nom": f"PF mach {next(_n)}"}))["id"]
    om = ok(s.a.post("/api/maintenance", {"machine_id": mach, "titre": "Graissage", "date_planifiee": "2030-02-01", "notes": "x"}))["id"]
    ok(s.a.put(f"/api/maintenance/{om}", {"date_planifiee": None, "notes": None, "titre": None, "priorite": "HAUTE"}))
    row = s.a.sql("SELECT date_planifiee, notes, titre, priorite FROM ordres_maintenance WHERE id=%s", (om,), one=True)
    assert row == {"date_planifiee": None, "notes": None, "titre": "Graissage", "priorite": "HAUTE"}
    slot = ok(s.a.post("/api/planning", {"type": "AUTRE", "titre": "Inventaire", "machine_id": mach, "notes": "x",
                                         "date_debut": "2030-02-01T08:00", "date_fin": "2030-02-01T10:00"}))["id"]
    ok(s.a.put(f"/api/planning/{slot}", {"machine_id": None, "notes": None, "date_debut": None, "progression": 20}))
    row = s.a.sql("SELECT machine_id, notes, titre, date_debut IS NOT NULL d FROM planning_production WHERE id=%s", (slot,), one=True)
    assert row == {"machine_id": None, "notes": None, "titre": "Inventaire", "d": True}


# ── 18, 19. Lists and costs ──────────────────────────────────────────────────

def test_an_of_with_several_delivery_notes_is_listed_once(s):
    o = s.of(s.prod())
    s.a.sql("INSERT INTO bons_livraison (numero, of_id, statut) VALUES (%s,%s,'DRAFT'),(%s,%s,'DRAFT')", (f"PFA{o}", o, f"PFB{o}", o))
    rows = [x for x in ok(s.a.get("/api/of?limit=500")) if x["id"] == o]
    assert [x["bl_numero"] for x in rows] == [f"PFB{o}"]


def test_actual_costs_are_saved_whatever_the_loss(s):
    m = s.mat(100000, 1000)
    o = s.of(s.prod(1), 1, [(m, 50)])
    for st in ("APPROVED", "IN_PROGRESS", "COMPLETED"):
        ok(s.a.put(f"/api/of/{o}", {"statut": st}))
    row = s.a.sql("SELECT cost_total_reel::float c, marge_brute_reel::float m, marge_pourcentage_reel::float p FROM of_invoice_snapshot WHERE of_id=%s", (o,), one=True)
    assert row == {"c": 50000, "m": -49999, "p": -999.99}


# ── Busy operators ───────────────────────────────────────────────────────────

def test_busy_operators_name_every_other_running_of(s):
    w = ok(s.a.post("/api/operateurs", {"nom": f"PF{next(_n)}", "prenom": "Test", "specialite": "Soudage"}))["id"]
    ofs = []
    for _ in range(3):
        o, op = s.of_op()
        s.a.sql("INSERT INTO op_operateurs (of_operation_id, operateur_id) VALUES (%s,%s)", (op, w))
        ok(s.a.put(f"/api/of/{o}/operations/{op}", {"statut": "IN_PROGRESS"}))
        ofs.append((o, s.one("ordres_fabrication", o, "numero")))
    rows = ok(s.a.get(f"/api/of/operateurs-occupes?hors_of={ofs[0][0]}"))
    assert next(r["ofs"] for r in rows if r["operateur_id"] == w) == sorted(n for _, n in ofs[1:])


# ── Supplier codes ───────────────────────────────────────────────────────────

def test_a_supplier_code_typed_by_hand_does_not_block_the_next_automatic_ones(s):
    s.sup()
    ok(s.a.post("/api/fournisseurs", {"nom": f"PF {next(_n)}", "code": f"FOURN-ACIER{next(_n)}"}))
    s.sup()
