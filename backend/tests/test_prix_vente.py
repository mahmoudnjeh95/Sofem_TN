"""Selling price changed at each stage: order, work order, delivery note, draft invoice, issued invoice."""
import itertools
from datetime import date

import pytest

_n = itertools.count(1)
WHY = "Accord commercial du client"


def ok(r):
    assert r.status_code < 300, f"{r.status_code} {r.text[:500]}"
    return r.json()


class Shop:
    def __init__(self, a):
        self.a = a
        self.client = a.sql("INSERT INTO clients (code, nom, pays, adresse, ville) VALUES (%s,%s,'Tunisie','Rue 1','Sfax') RETURNING id",
                            (f"PV{next(_n)}", f"Client PV {next(_n)}"), one=True)["id"]

    def prod(self, prix=100, stock=None):
        i = next(_n)
        p = ok(self.a.post("/api/produits", {"nom": f"PV produit {i}", "prix_vente_ht": prix}))["id"]
        if stock:
            m = ok(self.a.post("/api/materiaux", {"code": f"PV-M{i}", "nom": f"PV article {i}", "unite": "u", "stock_actuel": stock, "prix_unitaire": 10}))["id"]
            self.a.sql("UPDATE produits SET materiau_id=%s WHERE id=%s", (m, p))
        return p

    def order(self, *lignes):
        return ok(self.a.post("/api/commandes-client", {"client_id": self.client, "lignes": [
            {"produit_id": p, "designation": f"Article {p}" if p else "Transport", "quantite": q, "prix_unitaire_ht": pu} for p, q, pu in lignes]}))["id"]

    def lines(self, cmd):
        return self.a.sql("SELECT id, quantite::float q, prix_unitaire_ht::float pu, montant_ht::float ht FROM commande_client_lignes WHERE commande_id=%s ORDER BY id", (cmd,))

    def launch(self, cmd, done=True):
        ok(self.a.post(f"/api/commandes-client/{cmd}/create-ofs"))
        ofs = [r["id"] for r in self.a.sql("SELECT id FROM ordres_fabrication WHERE commande_id=%s ORDER BY id", (cmd,))]
        for o in ofs if done else []:
            for st in ("APPROVED", "IN_PROGRESS", "COMPLETED"):
                ok(self.a.put(f"/api/of/{o}", {"statut": st}))
        return ofs

    def change(self, source, line, prix, role="ADMIN", apercu=False, **kw):
        return self.a.post(f"/api/prix-vente/{source}/{line}" + ("/apercu" if apercu else ""), {"prix_unitaire_ht": prix, "motif": WHY, **kw}, role=role)

    def deliver(self, cmd, qty=None):
        bl = ok(self.a.post(f"/api/bl/from-commande/{cmd}"))["id"]
        line = self.a.sql("SELECT id FROM bl_lignes WHERE bl_id=%s", (bl,), one=True)["id"]
        ok(self.a.post(f"/api/bl/{bl}/valider", {"lignes": [{"id": line, "quantite_livree": qty}]} if qty else {}))
        return bl, line

    def issue(self, f):
        ok(self.a.put(f"/api/factures/{f}/statut", {"statut": "ENVOYEE"}))

    def inv(self, f):
        """Header, checked against its lines."""
        h = self.a.sql("SELECT montant_ht::float ht, montant_fodec::float fodec, montant_tva::float tva, timbre::float timbre, montant_ttc::float ttc, statut, source FROM factures WHERE id=%s", (f,), one=True)
        s = self.a.sql("SELECT SUM(montant_ht)::float ht, SUM(montant_fodec)::float fodec, SUM(montant_tva)::float tva, SUM(montant_ttc)::float ttc FROM facture_lignes WHERE facture_id=%s", (f,), one=True)
        assert (s["ht"], s["fodec"], s["tva"]) == (h["ht"], h["fodec"], h["tva"])
        assert s["ttc"] + h["timbre"] == pytest.approx(h["ttc"])
        return h

    def fline(self, f):
        return self.a.sql("SELECT id FROM facture_lignes WHERE facture_id=%s ORDER BY id", (f,), one=True)["id"]


@pytest.fixture()
def s(pg_app):
    return Shop(pg_app)


def test_only_admin_and_manager(s):
    line = s.lines(s.order((s.prod(), 2, 100)))[0]["id"]
    assert s.change("commande", line, 90, role="FINANCE").status_code == 403
    assert s.change("commande", line, 90, role="FINANCE", apercu=True).status_code == 403
    ok(s.change("commande", line, 90, role="MANAGER"))


@pytest.mark.parametrize("role", ["SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"])
def test_policy_shuts_every_other_role_out(role):
    from access_policy import rule_for
    roles = rule_for("POST", "/api/prix-vente/{source}/{ligne_id}")[1]
    assert role not in roles and "MANAGER" in roles


@pytest.mark.parametrize("prix", [80, 130.5])
def test_order_price_goes_down_or_up_with_its_work_order_and_margin(s, prix):
    cmd = s.order((s.prod(), 10, 100), (None, 1, 50))
    of, = s.launch(cmd)
    line = s.lines(cmd)[0]["id"]
    ok(s.change("commande", line, prix))
    assert s.lines(cmd)[0]["ht"] == 10 * prix
    # same totals as an order typed at that price from the start
    p = s.a.sql("SELECT produit_id FROM commande_client_lignes WHERE id=%s", (line,), one=True)["produit_id"]
    sql = "SELECT montant_ht, montant_fodec, montant_tva, timbre, montant_ttc FROM commandes_client WHERE id=%s"
    assert s.a.sql(sql, (cmd,), one=True) == s.a.sql(sql, (s.order((p, 10, prix), (None, 1, 50)),), one=True)
    assert float(s.a.sql("SELECT produit_prix_snapshot p FROM ordres_fabrication WHERE id=%s", (of,), one=True)["p"]) == prix
    snap = s.a.sql("SELECT montant_vente_ht v, cost_total_estime c, marge_brute_estime m FROM of_invoice_snapshot WHERE of_id=%s", (of,), one=True)
    assert float(snap["v"]) == 10 * prix and snap["m"] == snap["v"] - snap["c"]
    f = ok(s.a.post(f"/api/factures/from-commande/{cmd}"))["id"]
    assert s.inv(f)["ht"] == 10 * prix + 50
    log = s.a.sql("SELECT * FROM audit_log WHERE action_type='PRICE_UPDATE' AND entity_type='COMMANDE_CLIENT' AND entity_id=%s", (cmd,), one=True)
    assert log and WHY in str(log)


def test_preview_changes_nothing_and_tells_what_would(s):
    cmd = s.order((s.prod(), 10, 100))
    s.launch(cmd, done=False)
    line = s.lines(cmd)[0]["id"]
    r = ok(s.change("commande", line, 70, apercu=True, motif=None))
    assert (r["mode"], r["ancien_prix"], r["nouveau_prix"]) == ("DIRECT", 100, 70)
    assert [d["type"] for d in r["documents"]] == ["COMMANDE", "OF"]
    assert s.lines(cmd)[0]["pu"] == 100


def test_refusals(s):
    cmd = s.order((s.prod(), 10, 100))
    line = s.lines(cmd)[0]["id"]
    assert s.change("commande", line, 70, motif="  ").status_code == 400
    assert s.change("commande", line, 100).status_code == 400
    assert s.change("commande", line, 0).status_code == 422
    assert s.change("commande", line, 70, ancien_prix=90).status_code == 409        # someone changed it meanwhile
    assert s.change("commande", 99999999, 70).status_code == 404
    ok(s.a.put(f"/api/commandes-client/{cmd}/statut", {"statut": "ANNULEE", "reason": "test annulation"}))
    assert s.change("commande", line, 70).status_code == 409


def test_standalone_work_order_carries_its_automatic_order(s):
    of = ok(s.a.post("/api/of", {"produit_id": s.prod(100), "quantite": 4, "date_echeance": "2030-01-31", "client_id": s.client}))["id"]
    ok(s.change("of", of, 60))
    cmd = s.a.sql("SELECT c.montant_ht::float ht FROM ordres_fabrication o JOIN commandes_client c ON c.id=o.commande_id WHERE o.id=%s", (of,), one=True)
    assert cmd["ht"] == 240


def test_two_lines_of_one_article_only_the_clicked_one_changes(s):
    p = s.prod()
    cmd = s.order((p, 5, 100), (p, 5, 100), (p, 8, 90))
    ofs = s.launch(cmd, done=False)
    ok(s.change("commande", s.lines(cmd)[1]["id"], 77))
    prix = [float(s.a.sql("SELECT produit_prix_snapshot p FROM ordres_fabrication WHERE id=%s", (o,), one=True)["p"]) for o in ofs]
    assert prix == [100, 77, 90] == [l["pu"] for l in s.lines(cmd)]
    ok(s.change("of", ofs[2], 95))
    assert [l["pu"] for l in s.lines(cmd)] == [100, 77, 95]


def test_draft_invoice_of_a_work_order_is_recomputed(s):
    cmd = s.order((s.prod(), 3, 100))
    of, = s.launch(cmd)
    f = ok(s.a.post(f"/api/factures/from-of/{of}"))["id"]
    before = s.inv(f)
    r = ok(s.change("facture", s.fline(f), 33.333))
    assert {d["type"] for d in r["documents"]} == {"COMMANDE", "OF", "FACTURE"}
    after = s.inv(f)
    assert after["ht"] == 99.999 and after["timbre"] == before["timbre"]
    assert s.lines(cmd)[0]["pu"] == 33.333


def test_delivered_note_price_only_and_its_draft_invoice(s):
    p = s.prod(100, stock=50)
    cmd = s.order((p, 10, 100))
    bl, line = s.deliver(cmd)
    stock = lambda: s.a.sql("SELECT m.stock_actuel::float x FROM materiaux m JOIN produits p ON p.materiau_id=m.id WHERE p.id=%s", (p,), one=True)["x"]  # noqa: E731
    assert stock() == 40
    ok(s.change("bl", line, 110))
    assert float(s.a.sql("SELECT montant_ht h FROM bons_livraison WHERE id=%s", (bl,), one=True)["h"]) == 1100
    f = ok(s.a.post("/api/factures/from-bls", {"bl_ids": [bl]}))["id"]
    ok(s.change("commande", s.lines(cmd)[0]["id"], 95))
    assert s.inv(f)["ht"] == 950 and stock() == 40


def test_direct_sale_delivery_note(s):
    p = s.prod(100, stock=50)
    bl = ok(s.a.post("/api/bl/stock", {"client_id": s.client, "lignes": [{"produit_id": p, "quantite": 4, "prix_unitaire_ht": 100, "remise_pct": 10}]}))["id"]
    ok(s.a.post(f"/api/bl/{bl}/valider"))
    line = s.a.sql("SELECT id FROM bl_lignes WHERE bl_id=%s", (bl,), one=True)["id"]
    ok(s.change("bl", line, 50))
    assert float(s.a.sql("SELECT montant_ht h FROM bons_livraison WHERE id=%s", (bl,), one=True)["h"]) == 180


def test_partly_invoiced_line_is_split(s):
    p = s.prod(100, stock=50)
    cmd = s.order((p, 10, 100))
    bl, bline = s.deliver(cmd, 4)
    f = ok(s.a.post("/api/factures/from-bls", {"bl_ids": [bl]}))["id"]
    s.issue(f)
    issued = s.inv(f)
    line = s.lines(cmd)[0]["id"]
    assert s.change("bl", bline, 120).status_code == 409                    # that part is invoiced
    r = ok(s.change("commande", line, 120))
    assert len(r["factures_conservees"]) == 1
    assert [(l["q"], l["pu"]) for l in s.lines(cmd)] == [(4, 100), (6, 120)]
    assert s.inv(f) == issued
    assert float(s.a.sql("SELECT montant_ht h FROM commandes_client WHERE id=%s", (cmd,), one=True)["h"]) == 1120
    bl2, _ = s.deliver(cmd)
    f2 = ok(s.a.post("/api/factures/from-bls", {"bl_ids": [bl2]}))["id"]
    assert s.inv(f2)["ht"] == 720
    s.issue(f2)
    assert s.change("commande", s.lines(cmd)[1]["id"], 130).status_code == 409
    assert ok(s.a.get(f"/api/commandes-client/{cmd}"))["statut_facturation"] == "FACTURE"


def _issued(s, qty=10, pu=100):
    cmd = s.order((s.prod(), qty, pu))
    of, = s.launch(cmd)
    f = ok(s.a.post(f"/api/factures/from-of/{of}"))["id"]
    s.issue(f)
    return cmd, f, s.fline(f)


def test_issued_invoice_raise_makes_a_complementary_invoice(s):
    cmd, f, line = _issued(s)
    before = s.inv(f)
    r = ok(s.change("facture", line, 112))
    assert r["mode"] == "COMPLEMENT"
    c = r["documents"][0]["id"]
    h = s.inv(c)
    assert (h["ht"], h["statut"], h["source"]) == (120, "BROUILLON", "COMPLEMENT")
    assert h["fodec"] == 1.2 and h["tva"] == pytest.approx(121.2 * .19, abs=.001) and h["timbre"] == before["timbre"]
    assert s.inv(f) == before
    assert s.change("facture", line, 115).status_code == 409                # one draft complement at a time
    assert s.change("facture", s.fline(c), 5).status_code == 409
    s.issue(c)
    d = ok(s.a.get(f"/api/factures/{c}"))
    assert d["facture_origine_numero"] and d["numero"].startswith("FAC-")
    assert s.a.pdf_get(f"/api/factures/{c}/pdf").content.startswith(b"%PDF")
    assert ok(s.a.get(f"/api/commandes-client/{cmd}"))["montant_facture"] == pytest.approx(before["ttc"] + h["ttc"])
    # the next change starts from 112, whichever way it goes
    assert ok(s.change("facture", line, 115, apercu=True))["ancien_prix"] == 112
    down = ok(s.change("facture", line, 105))
    assert down["mode"] == "AVOIR" and down["ancien_prix"] == 112
    assert ok(s.change("facture", line, 110, apercu=True))["ancien_prix"] == 105


def test_issued_invoice_lower_makes_a_credit_note(s):
    _, f, line = _issued(s)
    before = s.inv(f)
    n = s.a.sql("SELECT COUNT(*) n FROM avoirs", one=True)["n"]
    ok(s.change("facture", line, 90, apercu=True))
    assert s.a.sql("SELECT COUNT(*) n FROM avoirs", one=True)["n"] == n
    r = ok(s.change("facture", line, 90))
    av = s.a.sql("SELECT montant_ht::float ht, motif, date_avoir FROM avoirs WHERE id=%s", (r["documents"][0]["id"],), one=True)
    assert av == {"ht": 100, "motif": WHY, "date_avoir": date.today()}
    after = s.inv(f)
    assert after["ttc"] == before["ttc"]


def test_price_cannot_fall_below_the_down_payment(s):
    cmd = s.order((s.prod(), 10, 100))
    a = ok(s.a.post("/api/factures/acompte", {"commande_id": cmd, "montant_ht": 500}))["id"]
    s.issue(a)
    line = s.lines(cmd)[0]["id"]
    assert s.change("commande", line, 40).status_code == 409
    s.launch(cmd)
    f = ok(s.a.post(f"/api/factures/from-commande/{cmd}"))["id"]
    assert s.inv(f)["ht"] == 500
    ok(s.change("commande", line, 80))
    assert s.inv(f)["ht"] == 300                                            # 800 less the 500 already invoiced
    assert s.change("facture", s.a.sql("SELECT id FROM facture_lignes WHERE facture_id=%s AND acompte_facture_id IS NOT NULL", (f,), one=True)["id"], 9).status_code == 409


def test_other_roles_keep_the_agreed_price_on_an_order_delivery_note(s):
    p = s.prod(100, stock=50)
    cmd = s.order((p, 10, 100))
    bl = ok(s.a.post(f"/api/bl/from-commande/{cmd}"))["id"]
    cl = s.lines(cmd)[0]["id"]

    def edit(role, **kw):
        return s.a.put(f"/api/bl/{bl}/lignes", {"lignes": [{"produit_id": p, "commande_ligne_id": cl, "quantite": 5, "prix_unitaire_ht": 100, **kw}]}, role=role)
    ok(edit("FINANCE"))
    assert edit("FINANCE", prix_unitaire_ht=80).status_code == 403
    assert edit("FINANCE", remise_pct=20).status_code == 403
    ok(edit("MANAGER", prix_unitaire_ht=80))
    ok(edit("FINANCE", prix_unitaire_ht=80))                                # the price a manager put stays
