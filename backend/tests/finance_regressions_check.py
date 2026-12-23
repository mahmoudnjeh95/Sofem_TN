"""Regression checks for the sales and finance bugs of the December 2026 review, on a THROWAWAY database.

    python backend/tests/finance_regressions_check.py [block name…]

Never touches Neon/production: an embedded PostgreSQL (pgserver) in a temp dir, schema built by the
migrations only, deleted afterwards. The number at the start of each check is the bug of the review
it guards (A, B, D: found by the second reviewer).
"""
import logging
import os
import sys
import tempfile
import threading
import traceback
from datetime import date, timedelta

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BACKEND = os.path.join(ROOT, "backend")
sys.path.insert(0, BACKEND)
os.chdir(BACKEND)
logging.basicConfig(level=logging.ERROR)

import pgserver  # noqa: E402

tmp = tempfile.mkdtemp(prefix="sofem_fin_")
srv = pgserver.get_server(tmp, cleanup_mode="delete")
uri = srv.get_uri()
os.environ["DATABASE_URL"] = uri
os.environ.setdefault("SECRET_KEY", "finance-regressions-secret")
os.environ.setdefault("ALLOW_PIN_LOGIN", "1")
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"

import psycopg2  # noqa: E402

import tn_time  # noqa: E402,F401

PASS, FAIL = [], []
TODAY = date.today()
YESTERDAY = TODAY - timedelta(days=1)
iso = lambda d: d.isoformat()  # noqa: E731


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  PASS " if cond else "  FAIL ") + name + ("" if cond else f"  -- {str(detail)[:300]}"))
    return bool(cond)


def rows(sql, params=None):
    cn = psycopg2.connect(uri)
    cn.autocommit = True
    try:
        cu = cn.cursor()
        cu.execute(sql, params)
        return cu.fetchall() if cu.description else None
    finally:
        cn.close()


def one(sql, params=None):
    r = rows(sql, params)
    return r[0][0] if r else None


def f3(x):
    return round(float(x or 0), 3)


class App:
    """The signed-in client plus the few business steps every block starts with."""

    def __init__(self, c):
        self.c, self.H, self.n = c, {}, 0

    def login(self, username, role, pin):
        import auth
        import rate_limit as rl
        rows("INSERT INTO users (username,nom,prenom,role,pin_hash,actif) VALUES (%s,%s,'x',%s,%s,TRUE)",
             (username, username, role, auth.hash_pin(pin)))
        rl.clear_all_for_tests()
        tok = self.c.post("/api/auth/login", json={"pin": pin, "username": username}).json()["token"]
        return {"Authorization": "Bearer " + tok}

    def req(self, method, path, body=None, h=None):
        return self.c.request(method, path, headers=h or self.H, json=body)

    def post(self, path, body=None, **k):
        return self.req("POST", path, body or {}, **k)

    def put(self, path, body=None, **k):
        return self.req("PUT", path, body or {}, **k)

    def delete(self, path, **k):
        return self.req("DELETE", path, **k)

    def get(self, path, **k):
        return self.req("GET", path, **k)

    def client(self, **k):
        self.n += 1
        return self.post("/api/clients", {"nom": f"Client {self.n:03d}", **k}).json()["id"]

    def order(self, cl, prices):
        """Order of service lines (quantity 1), one per price."""
        d = self.post("/api/devis", {"client_id": cl, "lignes": [
            {"designation": f"Prestation {i}", "quantite": 1, "prix_unitaire_ht": p} for i, p in enumerate(prices, 1)]}).json()["id"]
        for s in ("ENVOYE", "ACCEPTE"):
            self.put(f"/api/devis/{d}/statut", {"statut": s})
        return self.post(f"/api/devis/{d}/convert").json()["id"]

    def issue(self, f, **k):
        return self.put(f"/api/factures/{f}/statut", {"statut": "ENVOYEE", **k})

    def invoice(self, prices=(1000,), issue=True, cl=None, **k):
        """(client, invoice): 1000 HT gives 1191.000 TTC (VAT 19 %, stamp 1.000)."""
        cl = cl or self.client()
        f = self.post(f"/api/factures/from-commande/{self.order(cl, prices)}", k).json()["id"]
        if issue:
            assert self.issue(f).status_code == 200
        return cl, f

    def pay(self, cl, f, montant=1191, methode="CHEQUE", recu=None, **k):
        self.n += 1
        r = self.post("/api/encaissements", {
            "methode": methode, "montant": recu or montant, "client_id": cl, "date_paiement": iso(TODAY),
            **({"reference": f"REF{self.n}", "banque": "BIAT"} if methode in ("CHEQUE", "TRAITE") else {}),
            "affectations": [{"facture_id": f, "montant_affecte": montant}] if f else [], **k})
        assert r.status_code == 201, r.text
        return r.json()["id"]

    def plan(self, cl, parts, inst="CHEQUE", **k):
        self.n += 1
        return self.post("/api/echeanciers", {"client_id": cl, "montant_total": round(sum(parts), 3), "lignes": [
            {"rang": i, "date_echeance": iso(TODAY + timedelta(days=30 * i)), "montant": m, "instrument": inst,
             "reference": f"P{self.n}-{i}"} for i, m in enumerate(parts, 1)], **k})


def inv(f):
    s, p, t = rows("SELECT statut, montant_paye, montant_ttc FROM factures WHERE id=%s", (f,))[0]
    return s, f3(p), f3(t)


def enc_statut(e):
    return one("SELECT statut FROM encaissements WHERE id=%s", (e,))


def cheque_of(e):
    return one("SELECT id FROM cheques WHERE encaissement_id=%s", (e,))


def ledger(stype, sid):
    return [(s, f3(m), n) for s, m, n in rows(
        "SELECT sens, montant, nature FROM mouvements_tresorerie WHERE source_type=%s AND source_id=%s ORDER BY id", (stype, sid))]


BLOCKS = []


def block(fn):
    BLOCKS.append(fn)
    return fn


# ── Payment plans ─────────────────────────────────────────────

@block
def plan_ledger(a):
    cl, f = a.invoice()
    p = a.plan(cl, [397, 397, 397], "VIREMENT").json()
    l = p["lignes"][0]
    a.post("/api/tresorerie/sync")
    check("1 a planned transfer is not in the bank ledger before it is received", ledger("ENC", l["encaissement_id"]) == [],
          ledger("ENC", l["encaissement_id"]))
    # The plan was agreed earlier; the money arrives today
    rows("UPDATE encaissements SET date_paiement=%s WHERE id=%s", (TODAY - timedelta(days=40), l["encaissement_id"]))
    r = a.post(f"/api/echeanciers/{p['id']}/lignes/{l['id']}/encaisser")
    a.post("/api/tresorerie/sync")
    check("1 once received it is in the ledger, at the date it was received", r.status_code == 200
          and ledger("ENC", l["encaissement_id"]) == [("ENTREE", 397.0, "ORIG")]
          and one("SELECT date_mvt FROM mouvements_tresorerie WHERE source_type='ENC' AND source_id=%s", (l["encaissement_id"],)) == TODAY,
          (r.text[:200], ledger("ENC", l["encaissement_id"])))
    l2 = p["lignes"][1]
    due2 = one("SELECT numero FROM encaissements WHERE id=%s", (l2["encaissement_id"],))
    prevu = lambda: [x for x in a.get("/api/tresorerie/echeancier?jours=400").json()["entrees"] if x["ref"] == due2]
    check("1 the cash forecast still expects it, at its due date", len(prevu()) == 1 and f3(prevu()[0]["montant"]) == 397.0, prevu())
    # What an older version left: the planned transfer already in the ledger
    rows("""INSERT INTO mouvements_tresorerie (compte_id, date_mvt, sens, montant, libelle, categorie, source_type, source_id, nature)
            SELECT compte_id, date_mvt, sens, montant, libelle, categorie, 'ENC', %s, 'ORIG' FROM mouvements_tresorerie
            WHERE source_type='ENC' AND source_id=%s""", (l2["encaissement_id"], l["encaissement_id"]))
    early = a.get("/api/admin/data-health").json()["echeances_deja_en_banque"]
    check("1 one posted too early is reported, and not counted twice in the forecast", early["total"] == 1
          and early["lignes"][0]["id"] == l2["encaissement_id"] and prevu() == [], (early, prevu()))
    rows("DELETE FROM mouvements_tresorerie WHERE source_type='ENC' AND source_id=%s", (l2["encaissement_id"],))
    r = a.post(f"/api/echeanciers/{p['id']}/lignes/{l2['id']}/encaisser", {"date_paiement": iso(YESTERDAY)})
    check("1 the receipt date can be given", r.status_code == 200
          and one("SELECT date_paiement FROM encaissements WHERE id=%s", (l2["encaissement_id"],)) == YESTERDAY, r.text[:200])
    l3 = p["lignes"][2]
    r = a.post(f"/api/echeanciers/{p['id']}/lignes/{l3['id']}/encaisser", {"date_paiement": iso(TODAY + timedelta(days=1))})
    check("1 a receipt in the future is refused", r.status_code == 400, r.status_code)
    rows("UPDATE encaissements SET date_paiement=%s WHERE id=%s", (TODAY - timedelta(days=40), l3["encaissement_id"]))
    r = a.put(f"/api/encaissements/{l3['encaissement_id']}/statut", {"statut": "RECU"})
    check("1 the same from the payments page: dated the day it is confirmed", r.status_code == 200
          and one("SELECT date_paiement FROM encaissements WHERE id=%s", (l3["encaissement_id"],)) == TODAY, r.text[:200])
    a.post("/api/tresorerie/sync")
    check("1 invoice paid and ledger complete", inv(f)[0] == "PAYEE" and ledger("ENC", l3["encaissement_id"]) != [], inv(f))


@block
def plan_drafts(a):
    cl, f = a.invoice(issue=False)
    r = a.plan(cl, [1191])
    check("2 a plan leaves a draft invoice alone", inv(f)[0] == "BROUILLON"
          and one("SELECT count(*) FROM echeancier_factures WHERE facture_id=%s", (f,)) == 0, (r.text[:200], inv(f)))
    r = a.plan(cl, [1191], facture_ids=[f])
    check("2 a plan asked on a draft is refused (409)", r.status_code == 409 and inv(f)[0] == "BROUILLON", (r.status_code, r.text[:200]))
    r = a.get(f"/api/echeanciers/open-invoices?client_id={cl}").json()
    check("2 a draft is not offered to a plan", r["factures"] == [] and r["total_du"] == 0, r)
    r = a.issue(f)
    check("2 the draft can still be issued, with its number", r.status_code == 200
          and str(one("SELECT numero FROM factures WHERE id=%s", (f,))).startswith("FAC-"), r.text[:200])


@block
def plan_cancel(a):
    cl, f = a.invoice()
    p = a.plan(cl, [500, 391, 300]).json()
    e1, e2, e3 = (l["encaissement_id"] for l in p["lignes"])
    a.put(f"/api/tresorerie/cheques/{cheque_of(e1)}", {"statut": "ENCAISSE", "date_encaisse": iso(TODAY)})
    a.put(f"/api/tresorerie/cheques/{cheque_of(e2)}", {"statut": "REFUSE"})
    a.post("/api/tresorerie/sync")
    r = a.req("DELETE", f"/api/echeanciers/{p['id']}")
    a.post("/api/tresorerie/sync")
    check("3 cancelling a plan keeps the cheque already cashed", r.status_code == 200 and enc_statut(e1) == "ENCAISSE"
          and inv(f)[:2] == ("PARTIELLE", 500.0) and ledger("CHQ", cheque_of(e1)) == [("ENTREE", 500.0, "ORIG")],
          (r.text[:200], enc_statut(e1), inv(f), ledger("CHQ", cheque_of(e1))))
    check("3 a bounced cheque stays bounced, the pending one is cancelled", (enc_statut(e2), enc_statut(e3)) == ("REFUSE", "ANNULE"),
          (enc_statut(e2), enc_statut(e3)))
    st = [x[0] for x in rows("SELECT statut FROM echeancier_lignes WHERE echeancier_id=%s ORDER BY rang", (p["id"],))]
    check("3 the lines say the same", st == ["ENCAISSE", "ANNULE", "ANNULE"], st)


@block
def plan_bounced(a):
    cl, f = a.invoice()
    p = a.plan(cl, [1191]).json()
    l = p["lignes"][0]
    a.put(f"/api/tresorerie/cheques/{cheque_of(l['encaissement_id'])}", {"statut": "REFUSE"})
    r = a.post(f"/api/echeanciers/{p['id']}/lignes/{l['id']}/encaisser")
    check("4 a line whose cheque bounced cannot be cashed (409)", r.status_code == 409
          and one("SELECT statut FROM echeancier_lignes WHERE id=%s", (l["id"],)) == "PLACE", (r.status_code, r.text[:200]))
    a.req("DELETE", f"/api/echeanciers/{p['id']}")
    r = a.post(f"/api/echeanciers/{p['id']}/lignes/{l['id']}/encaisser")
    check("4 nor a line of a cancelled plan (409)", r.status_code == 409, (r.status_code, r.text[:200]))


@block
def plan_twice(a):
    cl, f = a.invoice()
    a.plan(cl, [600])
    r = a.get(f"/api/echeanciers/open-invoices?client_id={cl}").json()
    check("16 what a plan already covers is not offered again", f3(r["total_du"]) == 591.0, r)
    a.plan(cl, [591])
    r = a.plan(cl, [1191])
    n = f3(one("SELECT sum(a.montant_affecte) FROM encaissement_affectations a WHERE facture_id=%s", (f,)))
    check("16 an invoice is never covered beyond its amount", n == 1191.0, (n, r.text[:200]))
    r = a.plan(cl, [1191], facture_ids=[f])
    check("16 a plan asked on an invoice already covered is refused (409)", r.status_code == 409, (r.status_code, r.text[:200]))


# ── Down payments, credit notes ───────────────────────────────

def _acompte(a, o, pct):
    r = a.post("/api/factures/acompte", {"commande_id": o, "pourcentage": pct})
    if r.status_code == 201:
        a.issue(r.json()["id"])
    return r


def _credit(a, f, qte=None, **k):
    """Credit every line still creditable, as the « total credit » of the page does."""
    pr = a.get(f"/api/avoirs/preparation/{f}").json()
    return a.post("/api/avoirs", {"facture_id": f, "motif": "annulation", **k, "lignes": [
        {"facture_ligne_id": l["id"], "quantite": qte or l["qte_max"]} for l in pr["lignes"] if l["qte_max"] > 0]})


@block
def acompte_credited(a):
    cl = a.client()
    o = a.order(cl, [1000])
    ac = _acompte(a, o, 50).json()["id"]
    r = _credit(a, ac)
    assert r.status_code == 201, r.text
    r = a.post("/api/factures/acompte", {"commande_id": o, "pourcentage": 60})
    check("5 a credited down payment no longer counts against the order", r.status_code == 201, r.text[:200])
    if r.status_code == 201:
        a.req("DELETE", f"/api/factures/{r.json()['id']}")
        a.put(f"/api/factures/{r.json()['id']}/statut", {"statut": "ANNULEE"})
    r = a.get(f"/api/factures/acomptes?commande_id={o}").json()
    x = next((i for i in r if i["id"] == ac), {})
    check("5 the order's list says it was credited", f3(x.get("montant_avoir_ht")) == 500.0, x)
    f = a.post(f"/api/factures/from-commande/{o}").json()
    check("5 a credited down payment is not deducted on the final invoice", f3(f.get("montant_ht")) == 1000.0, f.get("lignes"))


@block
def acompte_partly_credited(a):
    cl = a.client()
    o = a.order(cl, [1000])
    ac = _acompte(a, o, 50).json()["id"]
    assert _credit(a, ac, qte=0.4).status_code == 201
    f = a.post(f"/api/factures/from-commande/{o}").json()
    check("5 only what is left of a partly credited down payment is deducted", f3(f.get("montant_ht")) == 700.0, f.get("lignes"))


@block
def acompte_deducted_then_credited(a):
    cl = a.client()
    o = a.order(cl, [1000])
    ac = _acompte(a, o, 50).json()["id"]
    f = a.post(f"/api/factures/from-commande/{o}").json()["id"]
    a.issue(f)
    r = _credit(a, ac)
    check("5 a down payment deducted on a live invoice cannot be credited (409)", r.status_code == 409, (r.status_code, r.text[:200]))
    r = _credit(a, f)
    check("10 the final invoice can be credited in full, deduction included", r.status_code == 201
          and f3(r.json().get("montant_ttc")) == 595.0, (r.status_code, r.text[:300]))
    check("10 only its stamp is left", inv(f)[1:] == (595.0, 596.0), inv(f))
    av = r.json().get("id")
    r = _credit(a, ac)
    check("5 then the down payment can be credited too", r.status_code == 201 and f3(r.json()["montant_ttc"]) == 595.0, r.text[:200])
    r = a.post(f"/api/avoirs/{av}/annuler", {"motif": "erreur de saisie"})
    check("5 and the first credit note can no longer be cancelled (409)", r.status_code == 409, (r.status_code, r.text[:200]))


@block
def full_credit_millimes(a):
    for p in (10.003, 10.002):
        cl, f = a.invoice([p, p, p])
        r = _credit(a, f)
        s, paye, ttc = inv(f)
        check(f"10 3 x {p}: credited to the millime (all but the stamp)", r.status_code == 201 and f3(ttc - paye) == 1.0,
              (r.status_code, r.text[:200], s, paye, ttc))
    cl, f = a.invoice([10.003, 10.003, 10.003])
    ids = [x[0] for x in rows("SELECT id FROM facture_lignes WHERE facture_id=%s ORDER BY id", (f,))]
    codes = [a.post("/api/avoirs", {"facture_id": f, "motif": "retour", "lignes": [{"facture_ligne_id": i, "quantite": q_}]}).status_code
             for i in ids for q_ in (0.4, 0.6)]
    s, paye, ttc = inv(f)
    check("10 the same in several credit notes", codes == [201] * 6 and f3(ttc - paye) == 1.0, (codes, paye, ttc))


# ── Cheques, bills, bank deposits ─────────────────────────────

@block
def deposit_batch(a):
    cl, f = a.invoice()
    due = TODAY + timedelta(days=20)
    e = a.pay(cl, f, date_echeance=iso(due))
    ch = cheque_of(e)
    check("B the due date of a cheque is stored with the payment and its cheque",
          one("SELECT date_echeance FROM encaissements WHERE id=%s", (e,)) == due
          and one("SELECT date_echeance FROM cheques WHERE id=%s", (ch,)) == due, one("SELECT date_echeance FROM cheques WHERE id=%s", (ch,)))
    item = next(x for x in a.get("/api/tresorerie/cheques").json() if x["id"] == ch)
    check("A a pending cheque is free for a deposit", item["statut"] == "A_SOUMETTRE" and item.get("remise_en_cours", "?") is None, item)
    compte = one("SELECT id FROM comptes_tresorerie WHERE type='BANQUE' ORDER BY id LIMIT 1") or a.post(
        "/api/tresorerie/comptes", {"code": "BQ1", "nom": "Banque 1", "type": "BANQUE"}).json().get("id")
    r = a.post("/api/tresorerie/batches", {"date_soumis": iso(TODAY), "montant_total": 1, "cheque_ids": [ch], "compte_id": compte})
    b = r.json().get("id")
    check("6 the server adds up the deposit itself", r.status_code == 201
          and f3(one("SELECT montant_total FROM batch_soumissions WHERE id=%s", (b,))) == 1191.0, r.text[:200])
    item = next(x for x in a.get("/api/tresorerie/cheques").json() if x["id"] == ch)
    check("A once in an open deposit it is no longer free", bool(item.get("remise_en_cours")), item)
    r = a.post("/api/tresorerie/batches", {"date_soumis": iso(TODAY), "cheque_ids": [ch]})
    check("6 a cheque cannot be in two open deposits (409)", r.status_code == 409, (r.status_code, r.text[:200]))
    r = a.delete(f"/api/tresorerie/batches/{b}")
    item = next(x for x in a.get("/api/tresorerie/cheques").json() if x["id"] == ch)
    check("6 a deposit made by mistake is cancelled and frees its cheque", r.status_code == 200 and item["remise_en_cours"] is None
          and item["statut"] == "A_SOUMETTRE", (r.status_code, r.text[:200], item))
    b = a.post("/api/tresorerie/batches", {"date_soumis": iso(TODAY), "cheque_ids": [ch], "compte_id": compte}).json().get("id")
    r = a.put(f"/api/tresorerie/batches/{b}", {"statut": "ENCAISSE"})
    check("6 a deposit cannot be cashed before it is submitted (409)", r.status_code == 409, (r.status_code, r.text[:200]))
    r = a.put(f"/api/tresorerie/batches/{b}/submit", {"reference_banque": "B1"})
    check("6 submitting carries over to the payment and the invoice", r.status_code == 200 and enc_statut(e) == "RECU"
          and inv(f)[0] == "PAYEE", (r.text[:200], enc_statut(e), inv(f)))
    r = a.delete(f"/api/tresorerie/batches/{b}")
    check("6 a deposit already at the bank is not cancelled (409)", r.status_code == 409, r.status_code)
    r = a.put(f"/api/tresorerie/batches/{b}", {"statut": "ENCAISSE"})
    a.post("/api/tresorerie/sync")
    check("6 cashing too, on the chosen account", r.status_code == 200 and enc_statut(e) == "ENCAISSE" and inv(f)[0] == "PAYEE"
          and rows("SELECT compte_id FROM mouvements_tresorerie WHERE source_type='CHQ' AND source_id=%s", (ch,)) == [(compte,)],
          (r.text[:200], enc_statut(e), inv(f)))
    r = a.put(f"/api/tresorerie/batches/{b}/submit", {"reference_banque": "B1"})
    check("6 a cashed deposit is not submitted again (409)", r.status_code == 409 and enc_statut(e) == "ENCAISSE", (r.status_code, enc_statut(e)))
    r = a.post("/api/tresorerie/batches", {"date_soumis": iso(TODAY), "cheque_ids": [ch]})
    check("6 a cashed cheque is not deposited again (409)", r.status_code == 409, (r.status_code, r.text[:200]))
    r = a.post("/api/tresorerie/batches", {"date_soumis": iso(TODAY), "cheque_ids": []})
    check("6 an empty deposit is refused (400)", r.status_code == 400, (r.status_code, r.text[:200]))


@block
def deposit_counted_and_bounced(a):
    cl, f = a.invoice()
    e = a.pay(cl, f, 1000)
    ch = cheque_of(e)
    e2 = a.pay(cl, f, 191, "TRAITE", date_echeance=iso(TODAY + timedelta(days=5)))
    lc = one("SELECT id FROM lettres_change WHERE encaissement_id=%s", (e2,))
    a.put(f"/api/tresorerie/cheques/{ch}", {"statut": "RECU"})
    b = a.post("/api/tresorerie/batches", {"date_soumis": iso(TODAY), "cheque_ids": [ch], "lettre_ids": [lc]}).json().get("id")
    a.post("/api/encaissements", {"methode": "ESPECES", "montant": 5, "client_id": cl, "date_paiement": iso(TODAY)})
    check("A a payment already counted still counts once in a deposit", enc_statut(e) == "RECU" and inv(f)[1] == 1000.0
          and one("SELECT statut FROM cheques WHERE id=%s", (ch,)) == "RECU", (enc_statut(e), inv(f)))
    a.put(f"/api/tresorerie/batches/{b}/submit", {"reference_banque": "B2"})
    a.put(f"/api/tresorerie/cheques/{ch}", {"statut": "REFUSE"})
    r = a.put(f"/api/tresorerie/batches/{b}", {"statut": "ENCAISSE"})
    a.post("/api/tresorerie/sync")
    check("6 cashing a deposit leaves its bounced cheque bounced", r.status_code == 200 and enc_statut(e) == "REFUSE"
          and one("SELECT statut FROM cheques WHERE id=%s", (ch,)) == "REFUSE" and ledger("CHQ", ch) == [], (r.text[:200], enc_statut(e)))
    check("6 and cashes the others", enc_statut(e2) == "ENCAISSE" and inv(f)[:2] == ("PARTIELLE", 191.0)
          and ledger("LC", lc) == [("ENTREE", 191.0, "ORIG")], (enc_statut(e2), inv(f), ledger("LC", lc)))
    # A cheque typed on the invoice itself (older way) keeps counting too
    cl, f = a.invoice()
    ch = a.post("/api/tresorerie/cheques", {"numero": "D100", "montant": 1000, "client_id": cl, "facture_id": f, "date_recu": iso(TODAY),
                                            "banque": "BIAT", "statut": "RECU"}).json()["id"]
    a.post("/api/tresorerie/batches", {"date_soumis": iso(TODAY), "cheque_ids": [ch]})
    a.pay(cl, f, 50, "VIREMENT")
    check("A nor does a cheque recorded on the invoice stop counting", inv(f)[1] == 1050.0, inv(f))


@block
def bounced_is_final(a):
    cl, f = a.invoice()
    e = a.pay(cl, f, reference="CHQ9")
    ch = cheque_of(e)
    a.put(f"/api/tresorerie/cheques/{ch}", {"statut": "ENCAISSE", "date_encaisse": iso(TODAY)})
    a.post("/api/tresorerie/sync")
    a.put(f"/api/tresorerie/cheques/{ch}", {"statut": "REFUSE", "date_encaisse": iso(TODAY)})
    r = a.put(f"/api/tresorerie/cheques/{ch}", {"statut": "ENCAISSE", "date_encaisse": iso(TODAY)})
    check("13 a bounced cheque cannot be cashed again on the same line (409)", r.status_code == 409 and enc_statut(e) == "REFUSE",
          (r.status_code, r.text[:200], enc_statut(e)))
    r = a.put(f"/api/tresorerie/cheques/{ch}", {"statut": "REFUSE", "notes": "provision insuffisante"})
    check("13 its notes can still be edited", r.status_code == 200, r.text[:200])
    r = a.post("/api/encaissements", {"methode": "CHEQUE", "montant": 1191, "client_id": cl, "date_paiement": iso(TODAY), "banque": "BIAT",
                                      "reference": "CHQ9", "affectations": [{"facture_id": f, "montant_affecte": 1191}]})
    check("13 presented again, it is a new payment with the same number", r.status_code == 201, r.text[:200])
    if r.status_code == 201:
        ch2 = cheque_of(r.json()["id"])
        a.put(f"/api/tresorerie/cheques/{ch2}", {"statut": "ENCAISSE", "date_encaisse": iso(TODAY)})
        a.post("/api/tresorerie/sync")
        check("13 and it reaches the ledger", inv(f)[0] == "PAYEE" and ledger("CHQ", ch2) == [("ENTREE", 1191.0, "ORIG")], ledger("CHQ", ch2))
    e = a.pay(cl, None, 100, "TRAITE")
    lc = one("SELECT id FROM lettres_change WHERE encaissement_id=%s", (e,))
    a.put(f"/api/tresorerie/lettres-change/{lc}", {"statut": "ANNULE"})
    r = a.put(f"/api/tresorerie/lettres-change/{lc}", {"statut": "ENCAISSE", "date_encaisse": iso(TODAY)})
    check("13 the same for a cancelled bill (409)", r.status_code == 409 and enc_statut(e) == "ANNULE", (r.status_code, r.text[:200]))


@block
def delete_instrument(a):
    cl, f = a.invoice()
    e = a.pay(cl, f)
    ch = cheque_of(e)
    a.put(f"/api/tresorerie/cheques/{ch}", {"statut": "ENCAISSE", "date_encaisse": iso(TODAY)})
    r = a.req("DELETE", f"/api/tresorerie/cheques/{ch}")
    check("14 the cheque of a payment is not deleted on its own (409)", r.status_code == 409 and cheque_of(e) == ch, (r.status_code, r.text[:200]))
    e2 = a.pay(cl, None, 80, "TRAITE")
    lc = one("SELECT id FROM lettres_change WHERE encaissement_id=%s", (e2,))
    r = a.req("DELETE", f"/api/tresorerie/lettres-change/{lc}")
    check("14 nor its bill (409)", r.status_code == 409, (r.status_code, r.text[:200]))
    ch = a.post("/api/tresorerie/cheques", {"numero": "D200", "montant": 10, "client_id": cl, "date_recu": iso(TODAY - timedelta(days=40)),
                                            "statut": "RECU"}).json()["id"]
    a.put("/api/tresorerie/periode", {"jusqu_au": iso(TODAY - timedelta(days=30))})
    r = a.req("DELETE", f"/api/tresorerie/cheques/{ch}")
    check("14 a cheque of a closed period is not deleted (409)", r.status_code == 409, (r.status_code, r.text[:200]))
    a.put("/api/tresorerie/periode", {"jusqu_au": None})
    r = a.req("DELETE", f"/api/tresorerie/cheques/{ch}")
    check("14 a cheque recorded alone can be deleted", r.status_code == 200, (r.status_code, r.text[:200]))


@block
def refunded_payment(a):
    cl, f = a.invoice()
    for methode in ("VIREMENT", "CHEQUE"):
        e = a.pay(cl, None, 500, methode)
        if methode == "CHEQUE":
            a.put(f"/api/tresorerie/cheques/{cheque_of(e)}", {"statut": "ENCAISSE", "date_encaisse": iso(TODAY)})
        r = a.post("/api/remboursements", {"client_id": cl, "encaissement_id": e, "montant": 200, "methode": "VIREMENT",
                                           "date_remboursement": iso(TODAY)})
        assert r.status_code == 201, r.text
        avant = enc_statut(e)
        r = a.put(f"/api/encaissements/{e}/statut", {"statut": "REFUSE" if methode == "CHEQUE" else "ANNULE"})
        check(f"11 a payment partly refunded is not cancelled or refused ({methode}, 409)", r.status_code == 409 and enc_statut(e) == avant,
              (r.status_code, r.text[:200], enc_statut(e)))
        if methode == "CHEQUE":
            r = a.put(f"/api/tresorerie/cheques/{cheque_of(e)}", {"statut": "REFUSE"})
            check("11 nor from the treasury page (409)", r.status_code == 409 and enc_statut(e) == avant, (r.status_code, r.text[:200]))


# ── Closed periods ────────────────────────────────────────────

@block
def cancel_in_closed_period(a):
    old = TODAY - timedelta(days=35)
    cl, f = a.invoice()
    rows("UPDATE factures SET date_facture=%s WHERE id=%s", (TODAY - timedelta(days=40), f))
    av = a.post("/api/avoirs", {"facture_id": f, "motif": "remise", "lignes": [
        {"facture_ligne_id": one("SELECT id FROM facture_lignes WHERE facture_id=%s", (f,)), "quantite": 0.1}]}).json()["id"]
    ab = a.post(f"/api/factures/{f}/abandon", {"montant": 1, "motif": "petit écart"}).json()["id"]
    rt = a.post("/api/retenues", {"facture_id": f, "montant": 5, "numero_certificat": "C1", "date_certificat": iso(old)}).json()["id"]
    rb = a.post("/api/remboursements", {"client_id": cl, "encaissement_id": a.pay(cl, None, 50, "VIREMENT"), "montant": 20}).json()["id"]
    rows("UPDATE avoirs SET date_avoir=%s WHERE id=%s", (old, av))
    rows("UPDATE abandons_creances SET created_at=%s WHERE id=%s", (old, ab))
    rows("UPDATE remboursements_clients SET date_remboursement=%s WHERE id=%s", (old, rb))
    a.put("/api/tresorerie/periode", {"jusqu_au": iso(TODAY - timedelta(days=30))})
    for quoi, chemin, table, i in (("credit note", "avoirs", "avoirs", av), ("write-off", "abandons", "abandons_creances", ab),
                                   ("withholding certificate", "retenues", "retenues_clients", rt), ("refund", "remboursements", "remboursements_clients", rb)):
        r = a.post(f"/api/{chemin}/{i}/annuler", {"motif": "erreur de saisie"})
        check(f"12 a {quoi} of a closed period is not cancelled (409)", r.status_code == 409
              and one(f"SELECT statut FROM {table} WHERE id=%s", (i,)) != "ANNULE", (r.status_code, r.text[:200]))
    a.put("/api/tresorerie/periode", {"jusqu_au": None})
    r = a.post(f"/api/avoirs/{av}/annuler", {"motif": "erreur de saisie"})
    check("12 once reopened it is", r.status_code == 200, r.text[:200])


@block
def closing(a):
    y = TODAY.year - 1
    lock = lambda: a.get("/api/tresorerie/periode").json()["cloturee_au"]  # noqa: E731
    rows("DELETE FROM clotures_mensuelles")
    a.put("/api/tresorerie/periode", {"jusqu_au": f"{y}-01-31"})
    cl, f = a.invoice(issue=False, date_facture=f"{y}-02-10", date_echeance=f"{y}-03-10")
    r = a.post(f"/api/cloture/{y}-03", h=a.manager)
    check("15 a month is not closed over an earlier one with a draft left (409)", r.status_code == 409 and lock() == f"{y}-01-31",
          (r.status_code, r.text[:200], lock()))
    r = a.post(f"/api/cloture/{y}-03", {"forcer": True})
    check("15 an administrator can still force it", r.status_code == 200 and lock() == f"{y}-03-31", (r.status_code, r.text[:200]))
    r = a.post(f"/api/cloture/{y}-03/rouvrir", {"motif": "correction"})
    check("15 reopening puts back the lock in force before", r.status_code == 200 and lock() == f"{y}-01-31", (r.text[:200], lock()))
    a.req("DELETE", f"/api/factures/{f}")
    a.put(f"/api/factures/{f}/statut", {"statut": "ANNULEE"})
    r = a.post(f"/api/cloture/{y}-02", h=a.manager)
    check("15 with nothing left the month closes", r.status_code == 200 and lock() == f"{y}-02-28", (r.status_code, r.text[:200]))
    a.post(f"/api/cloture/{y}-03", {"forcer": True})
    a.post(f"/api/cloture/{y}-03/rouvrir", {"motif": "correction"})
    check("15 reopening goes back to the previous closed month", lock() == f"{y}-02-28", lock())
    # A month closed before the previous lock was recorded: everything before it stays locked
    rows("UPDATE clotures_mensuelles SET chiffres = chiffres - 'verrou_avant' WHERE periode=%s", (f"{y}-02",))
    a.post(f"/api/cloture/{y}-02/rouvrir", {"motif": "correction"})
    check("15 an older closing reopens its own month only", lock() == f"{y}-01-31", lock())
    a.put("/api/tresorerie/periode", {"jusqu_au": None})
    a.post(f"/api/cloture/{y}-03", {"forcer": True})
    a.post(f"/api/cloture/{y}-03/rouvrir", {"motif": "correction"})
    check("15 no lock before: none after", lock() is None, lock())


# ── Delivery notes and invoices of a work order ───────────────

def _of(a, qte=10):
    a.n += 1
    p = one("SELECT id FROM produits WHERE nom='Bride FR'") or (a.post("/api/produits", {"nom": "Bride FR", "prix_vente_ht": 100}),
                                                                one("SELECT id FROM produits WHERE nom='Bride FR'"))[1]
    return one("""INSERT INTO ordres_fabrication (numero,produit_id,quantite,client_id,statut,date_echeance,atelier,produit_prix_snapshot)
                  VALUES (%s,%s,%s,%s,'COMPLETED',%s,'A',100) RETURNING id""", (f"OF-FR{a.n}", p, qte, a.client(), TODAY))


def _livrer(a, bl, q_=None):
    return a.post(f"/api/bl/{bl}/livrer", {"destinataire": "x", "adresse": "y", "date_livraison": iso(TODAY), "quantite_livree": q_})


@block
def bl_delivery(a):
    of = _of(a)
    bl = a.post("/api/bl", {"of_id": of}).json()["id"]
    st = lambda b: one("SELECT statut FROM bons_livraison WHERE id=%s", (b,))  # noqa: E731
    avant = st(bl)
    r = _livrer(a, bl, 0)
    check("7 delivering nothing is refused (400)", r.status_code == 400 and st(bl) == avant, (r.status_code, r.text[:200]))
    check("7 a partial delivery leaves a remainder", _livrer(a, bl, 6).status_code == 200
          and one("SELECT count(*) FROM bons_livraison WHERE of_id=%s", (of,)) == 2)
    r = _livrer(a, bl, 4)
    check("7 a delivered note is not delivered twice (409)", r.status_code == 409
          and one("SELECT count(*) FROM bons_livraison WHERE of_id=%s", (of,)) == 2, (r.status_code, r.text[:200]))
    bl = a.post("/api/bl", {"of_id": _of(a)}).json()["id"]
    a.put(f"/api/bl/{bl}/cancel?reason=erreur", {"reason": "erreur"})
    r = _livrer(a, bl)
    check("7 a cancelled note is not delivered (409)", r.status_code == 409 and st(bl) == "CANCELLED", (r.status_code, r.text[:200]))
    a.put(f"/api/bl/{bl}", {"statut": "LIVRE", "notes": "corrigé"})
    check("7 the status is not a field one can edit", rows("SELECT statut, notes FROM bons_livraison WHERE id=%s", (bl,)) == [("CANCELLED", "corrigé")],
          rows("SELECT statut, notes FROM bons_livraison WHERE id=%s", (bl,)))


def _parallel(fns):
    res = []
    th = [threading.Thread(target=lambda f=f: res.append(f().status_code)) for f in fns]
    [t.start() for t in th]
    [t.join() for t in th]
    return sorted(res)


@block
def concurrent_invoices(a):
    of = _of(a)
    res = _parallel([lambda: a.post(f"/api/factures/from-of/{of}")] * 6)
    n = one("SELECT count(*) FROM factures WHERE of_id=%s AND statut<>'ANNULEE'", (of,))
    check("8 six clicks at once give one invoice", n == 1 and res.count(201) == 1, (res, n))
    cl = a.client()
    o1, o2 = a.order(cl, [1000]), a.order(cl, [1000])
    ac = _acompte(a, o1, 50).json()["id"]
    res = _parallel([lambda o=o: a.post(f"/api/factures/from-commande/{o}", {"acompte_ids": [ac]}) for o in (o1, o2)])
    n = one("SELECT count(*) FROM facture_lignes fl JOIN factures g ON g.id=fl.facture_id WHERE fl.acompte_facture_id=%s AND g.statut<>'ANNULEE'", (ac,))
    check("8 a down payment is deducted once even from two orders at the same time", n == 1 and res == [201, 409], (res, n))


@block
def to_invoice(a):
    lst = lambda: {x["cle"]: x for x in a.get("/api/factures/a-facturer").json()}  # noqa: E731
    of = _of(a)
    r = lst().get(f"OF-{of}")
    check("11 a finished work order waits for its invoice", r and r["montant_ht"] == 1000 and not r["blocage"], r)
    f = a.post(f"/api/factures/from-of/{of}").json()["id"]
    check("11 it leaves the list with its draft", f"OF-{of}" not in lst())
    a.delete(f"/api/factures/{f}")
    check("11 and comes back when the draft is deleted", f"OF-{of}" in lst())
    # finished order: its work order and its service line on one draft
    cl = a.client()
    cmd, of2 = a.order(cl, [50]), _of(a)
    check("11 an order of services alone is not announced", f"COMMANDE-{cmd}" not in lst())
    rows("UPDATE ordres_fabrication SET commande_id=%s, client_id=%s WHERE id=%s", (cmd, cl, of2))
    r = lst().get(f"COMMANDE-{cmd}")
    check("11 an order is one row, services included", r and r["montant_ht"] == 1050 and r["client_id"] == cl and f"OF-{of2}" not in lst(), r)
    rows("UPDATE ordres_fabrication SET produit_prix_snapshot=NULL WHERE id=%s", (of2,))
    r = lst().get(f"COMMANDE-{cmd}")
    check("11 without a price, the row says why", r and "prix de vente" in (r["blocage"] or ""), r)
    rows("UPDATE ordres_fabrication SET produit_prix_snapshot=100 WHERE id=%s", (of2,))
    f = a.post(f"/api/factures/from-commande/{cmd}", {}).json()
    check("11 the draft carries the announced amount", f3(f["montant_ht"]) == 1050 and f"COMMANDE-{cmd}" not in lst(), f.get("montant_ht"))
    b = one("""INSERT INTO bons_livraison (numero,type_bl,client_id,statut,date_livraison,montant_ht)
               VALUES ('BL-FR-S1','STOCK',%s,'LIVRE',%s,80) RETURNING id""", (cl, TODAY))
    r = lst().get(f"BL-{cl}")
    check("11 delivered stock notes are grouped by customer", r and r["bl_ids"] == [b] and r["montant_ht"] == 80, r)


@block
def last_prices(a):
    cl, autre, p = a.client(), a.client(), a.post("/api/produits", {"nom": "Prix FR", "prix_vente_ht": 90}).json()["id"]
    get = lambda c: a.get(f"/api/pricing/last-prices?client_id={c}&produit_ids={p}").json()  # noqa: E731

    def cmd(c, prix, jours, statut="CONFIRMEE"):
        a.n += 1
        i = one("INSERT INTO commandes_client (numero,client_id,date_commande,statut) VALUES (%s,%s,%s,%s) RETURNING id",
                (f"CMD-PX{a.n}", c, TODAY - timedelta(days=jours), statut))
        rows("INSERT INTO commande_client_lignes (commande_id,produit_id,designation,quantite,prix_unitaire_ht) VALUES (%s,%s,'x',3,%s)", (i, p, prix))
    cmd(cl, 80, 200); cmd(cl, 85, 30); cmd(cl, 70, 1, "ANNULEE"); cmd(autre, 60, 1)
    r = get(cl)
    check("12 the last price is the customer's own, cancelled orders ignored", len(r) == 1 and f3(r[0]["prix"]) == 85 and f3(r[0]["quantite"]) == 3, r)
    f = one("""INSERT INTO factures (numero,client_id,date_facture,date_echeance,statut,montant_ht,montant_ttc)
               VALUES ('FAC-PX1',%s,%s,%s,'BROUILLON',81,81) RETURNING id""", (cl, TODAY, TODAY))
    rows("INSERT INTO facture_lignes (facture_id,produit_id,designation,quantite,prix_unitaire_ht,remise_pct) VALUES (%s,%s,'x',1,90,10)", (f, p))
    check("12 a draft invoice is not a price given", f3(get(cl)[0]["prix"]) == 85)
    rows("UPDATE factures SET statut='ENVOYEE' WHERE id=%s", (f,))
    r = get(cl)
    check("12 an issued invoice is, discount deducted", f3(r[0]["prix"]) == 81 and r[0]["numero"] == "FAC-PX1", r)
    check("12 nothing for a new customer", get(a.client()) == [])


# ── Drafts and receivables, data health ───────────────────────

@block
def drafts_not_owed(a):
    avant = a.get("/api/factures/stats").json()
    cl, f = a.invoice(issue=False, date_facture=iso(TODAY - timedelta(days=60)), date_echeance=iso(TODAY - timedelta(days=50)))
    s = a.get("/api/creances/summary").json()
    check("9 a draft is not a receivable", not [x for x in s["clients"] if x["client_id"] == cl])
    check("9 nor in the customer's sheet", a.get(f"/api/creances/client/{cl}").json()["factures"] == [])
    check("9 nor offered to a payment", a.get(f"/api/encaissements/open-invoices?client_id={cl}").json() == [])
    ap = a.get("/api/factures/stats").json()
    check("9 nor in « due » and « late »", (f3(ap["total_du"]), ap["en_retard"]) == (f3(avant["total_du"]), avant["en_retard"]), (avant, ap))


@block
def data_health(a):
    r = a.get("/api/admin/data-health").json()
    n0, m0 = r.get("factures_numero_provisoire", {}).get("total"), r.get("paiements_statut_incoherent", {}).get("total")
    cl, f = a.invoice()
    e = a.pay(cl, f)
    rows("UPDATE factures SET numero='PROV-999999' WHERE id=%s", (f,))
    rows("UPDATE cheques SET statut='ENCAISSE' WHERE encaissement_id=%s", (e,))
    r = a.get("/api/admin/data-health").json()
    p, i = r.get("factures_numero_provisoire", {}), r.get("paiements_statut_incoherent", {})
    check("D an issued invoice still numbered PROV- is reported", n0 == 0 and p.get("total") == 1 and p["lignes"][0]["id"] == f, (n0, p, r.get("erreurs")))
    check("D a payment that disagrees with its cheque is reported", m0 == 0 and i.get("total") == 1 and i["lignes"][0]["id"] == e, (m0, i))
    check("D nothing was changed", one("SELECT numero FROM factures WHERE id=%s", (f,)) == "PROV-999999" and enc_statut(e) == "EN_ATTENTE")


def run():
    from fastapi.testclient import TestClient
    import main
    names = set(sys.argv[1:])
    with TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost") as c:
        a = App(c)
        a.H = a.login("finadmin", "ADMIN", "4821")
        a.manager = a.login("finmanager", "MANAGER", "6157")
        for k, v in (("tva_rate", "19"), ("fodec_rate", "1"), ("timbre_montant", "1"), ("delai_paiement_jours", "30")):
            rows("""INSERT INTO settings (cle, valeur, type, groupe) VALUES (%s,%s,'number','Finance')
                    ON CONFLICT (cle) DO UPDATE SET valeur=EXCLUDED.valeur""", (k, v))
        for fn in BLOCKS:
            if names and fn.__name__ not in names:
                continue
            print(f"\n== {fn.__name__}")
            try:
                fn(a)
            except Exception:
                traceback.print_exc()
                check(f"{fn.__name__} ran to its end", False, "crashed")


def main_():
    try:
        run()
    except Exception:
        traceback.print_exc()
        FAIL.append("finance run crashed")
    finally:
        try:
            srv.cleanup()
        except Exception:
            pass
    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    if FAIL:
        print("FAILED:\n  - " + "\n  - ".join(FAIL))
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main_()
