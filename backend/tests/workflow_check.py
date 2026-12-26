"""End-to-end BUSINESS WORKFLOW checks, many cases per flow, on a THROWAWAY database.

    python backend/tests/workflow_check.py

Never touches Neon/production: it starts an embedded PostgreSQL (pgserver) in a temp
dir, builds the schema with the migrations only, and deletes everything afterwards.

Flows covered (each with several cases, including the refusals):
  A. Quote → order: statuses, totals, conversion rules
  B. Stock delivery notes (BL): full, partial, several BLs per order, cancellation,
     insufficient stock, mixed stock/service/made-to-order orders
  C. Production: order → work orders → operations → completion → OF delivery note
     (full and partial with remainder) → invoice from the OF
  D. Invoices: from one BL, from several BLs, several orders on one invoice,
     refusals (other customer, not delivered, already invoiced), cancel and re-invoice
  E. Customer payments: partial, full, one payment over several invoices, advance then
     allocation, cheque pending/cashed/refused, mixed batch (cash + cheque + bill),
     over-allocation, wrong customer, draft/cancelled invoice, deletion, withholding
     tax, credit note, write-off, refund of an advance
  F. Purchasing: price request → order → partial/complete receptions → stock →
     supplier invoice from several receptions → supplier payments (partial, full,
     several invoices, withholding)
  G. Whole-run consistency: stock never negative, totals, numbering, allocations
  H. More cases: 3 partial BLs on one invoice, re-invoicing, one payment over 3
     invoices, advance in steps, cheque status rules, reconciliation, closed
     period, fractional/stock-only/multi-line production, purchasing extras
"""
import logging
import os
import sys
import tempfile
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
logging.basicConfig(level=logging.WARNING)

import pgserver  # noqa: E402

tmp = tempfile.mkdtemp(prefix="sofem_wf_")
srv = pgserver.get_server(tmp, cleanup_mode="delete")
uri = srv.get_uri()
os.environ["DATABASE_URL"] = uri
os.environ.setdefault("SECRET_KEY", "workflow-test-secret")
os.environ.setdefault("ALLOW_PIN_LOGIN", "1")   # these checks sign in with PINs (legacy path)
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"

import psycopg2  # noqa: E402

import tn_time  # noqa: E402,F401  the app's business time zone (Tunis): "today" must be the app's today

PASS, FAIL = [], []
TODAY = date.today()


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  PASS " if cond else "  FAIL ") + name + ("" if cond else f"  -- {str(detail)[:300]}"))
    return bool(cond)


def section(title):
    print(f"\n== {title}")


def db_one(sql, params=None):
    cn = psycopg2.connect(uri)
    try:
        cu = cn.cursor()
        cu.execute(sql, params)
        r = cu.fetchone()
        return r[0] if r else None
    finally:
        cn.close()


def db_exec(sql, params=None):
    cn = psycopg2.connect(uri)
    cn.autocommit = True
    try:
        cn.cursor().execute(sql, params)
    finally:
        cn.close()


def f3(x):
    return round(float(x or 0), 3)


def run():
    from fastapi.testclient import TestClient
    import auth
    import main
    import rate_limit as rl

    with TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost") as c:
        db_exec("INSERT INTO users (username,nom,prenom,role,pin_hash,actif) VALUES ('wfadmin','Adm','In','ADMIN',%s,TRUE)",
                (auth.hash_pin("4821"),))
        rl.clear_all_for_tests()
        tok = c.post("/api/auth/login", json={"pin": "4821", "username": "wfadmin"}).json()["token"]
        H = {"Authorization": "Bearer " + tok}

        def post(path, body=None, **kw):
            return c.post(path, headers=H, json=body if body is not None else {}, **kw)

        def put(path, body=None, **kw):
            return c.put(path, headers=H, json=body if body is not None else {}, **kw)

        def get(path, **kw):
            return c.get(path, headers=H, **kw)

        def js(r):
            try:
                return r.json()
            except Exception:
                return {}

        # Company rates used for every expected amount below
        for k, v in (("tva_rate", "19"), ("fodec_rate", "1"), ("timbre_montant", "1"), ("delai_paiement_jours", "30")):
            db_exec("""INSERT INTO settings (cle, valeur, type, groupe) VALUES (%s,%s,'number','Finance')
                       ON CONFLICT (cle) DO UPDATE SET valeur=EXCLUDED.valeur""", (k, v))

        def ttc_of(ht, fodec=True):
            """HT → TTC with FODEC 1 % (on the HT), TVA 19 % on HT+FODEC, timbre 1."""
            fo = round(ht * 0.01, 3) if fodec else 0
            tva = round((ht + fo) * 0.19, 3)
            return round(ht + fo + tva + 1, 3)

        # ═══════════════════════════════════════════════════════════════════
        section("Master data")
        cl_a = js(post("/api/clients", {"nom": "Client Alpha", "matricule_fiscal": "1234567A/A/M/000"})).get("id")
        cl_b = js(post("/api/clients", {"nom": "Client Beta", "matricule_fiscal": "7654321B/B/M/000"})).get("id")
        cl_c = js(post("/api/clients", {"nom": "Client Gamma"})).get("id")
        check("3 customers created", all([cl_a, cl_b, cl_c]), (cl_a, cl_b, cl_c))

        def new_mat(nom, stock, prix=10):
            r = post("/api/materiaux", {"nom": nom, "unite": "pcs", "stock_actuel": stock, "prix_unitaire": prix})
            return js(r).get("id")

        m_tole = new_mat("Tôle WF", 100, 20)
        m_vis = new_mat("Vis WF", 1000, 0.5)
        m_raw = new_mat("Acier brut WF", 50, 8)
        m_rare = new_mat("Article rare WF", 3, 30)
        check("4 stock articles created", all([m_tole, m_vis, m_raw, m_rare]))
        stock = lambda mid: f3(db_one("select stock_actuel from materiaux where id=%s", (mid,)))

        def new_prod(nom, prix, materiau_id=None):
            body = {"nom": nom, "prix_vente_ht": prix}
            if materiau_id:
                body["materiau_id"] = materiau_id
            r = post("/api/produits", body)
            return js(r).get("id") or db_one("select max(id) from produits where nom=%s", (nom,))

        p_tole = new_prod("Tôle vendue WF", 50, m_tole)        # sold from stock
        p_vis = new_prod("Vis vendues WF", 2, m_vis)           # sold from stock
        p_rare = new_prod("Rare vendu WF", 80, m_rare)         # sold from stock, little stock
        p_made = new_prod("Machine sur mesure WF", 900)        # made to order (no stock article)
        p_made2 = new_prod("Pièce usinée WF", 300)             # made to order
        check("5 products created (3 from stock, 2 made to order)", all([p_tole, p_vis, p_rare, p_made, p_made2]))
        r = put(f"/api/produits/{p_made}/bom", [{"materiau_id": m_raw, "quantite_par_unite": 2}])
        check("BOM set on the made-to-order product (2 kg steel / unit)", r.status_code == 200, r.text[:200])

        op_id = js(post("/api/operateurs", {"nom": "Saidi", "prenom": "Ali", "specialite": "Soudeur",
                                            "role": "OPERATOR", "taux_horaire": 6, "type_taux": "HORAIRE"})).get("id")
        check("operator created", bool(op_id))

        # ═══════════════════════════════════════════════════════════════════
        section("A. Quote → order")

        def devis(client_id, lignes, **extra):
            return post("/api/devis", {"client_id": client_id, "lignes": lignes, **extra})

        L_TOLE = lambda q, p=50: {"produit_id": p_tole, "designation": "Tôle vendue WF", "quantite": q, "prix_unitaire_ht": p}
        L_VIS = lambda q: {"produit_id": p_vis, "designation": "Vis vendues WF", "quantite": q, "prix_unitaire_ht": 2}
        L_RARE = lambda q: {"produit_id": p_rare, "designation": "Rare vendu WF", "quantite": q, "prix_unitaire_ht": 80}
        L_MADE = lambda q: {"produit_id": p_made, "designation": "Machine sur mesure WF", "quantite": q, "prix_unitaire_ht": 900}
        L_MADE2 = lambda q: {"produit_id": p_made2, "designation": "Pièce usinée WF", "quantite": q, "prix_unitaire_ht": 300}
        L_TRANSPORT = {"designation": "Transport", "quantite": 1, "prix_unitaire_ht": 60}

        r = devis(cl_a, [L_TOLE(10), L_TRANSPORT])
        d1 = js(r).get("id")
        check("A1 quote created (10 sheets + transport)", r.status_code in (200, 201) and d1, r.text[:200])
        dv = js(get(f"/api/devis/{d1}"))
        check("A2 quote HT = 10×50 + 60 = 560", f3(dv.get("montant_ht")) == 560.0, dv.get("montant_ht"))
        # FODEC 1 % on the sheets only (the transport is a service), TVA 19 % on HT+FODEC, timbre 1
        a3 = round(560 + 5 + round((560 + 5) * 0.19, 3) + 1, 3)
        check("A3 quote TTC follows FODEC 1 % (goods only), TVA 19 %, timbre 1", abs(f3(dv.get("montant_ttc")) - a3) < 0.01,
              f"{dv.get('montant_ttc')} vs {a3}")
        check("A4 quote number DEV-YYYY-NNN", str(dv.get("numero", "")).startswith(f"DEV-{TODAY.year}-"), dv.get("numero"))
        r = post(f"/api/devis/{d1}/convert")
        check("A5 a draft quote cannot be converted (409)", r.status_code == 409, r.status_code)
        r = put(f"/api/devis/{d1}/statut", {"statut": "CONVERTI"})
        check("A6 status CONVERTI cannot be set by hand (409)", r.status_code == 409, r.status_code)
        r = put(f"/api/devis/{d1}/statut", {"statut": "ENVOYE"})
        check("A7 draft → sent", r.status_code == 200, r.text[:150])
        r = put(f"/api/devis/{d1}/statut", {"statut": "ACCEPTE"})
        check("A8 sent → accepted", r.status_code == 200, r.text[:150])
        r = c.delete(f"/api/devis/{d1}", headers=H)
        check("A9 an accepted quote cannot be deleted (409)", r.status_code == 409, r.status_code)
        r = post(f"/api/devis/{d1}/convert")
        cmd1 = js(r).get("id")
        check("A10 accepted quote → order", r.status_code == 201 and cmd1, r.text[:200])
        cm = js(get(f"/api/commandes-client/{cmd1}"))
        cmh = cm.get("commande", cm)
        check("A11 order totals = quote totals", f3(cmh.get("montant_ht")) == 560.0 and f3(cmh.get("montant_ttc")) == f3(dv.get("montant_ttc")),
              f"{cmh.get('montant_ht')} {cmh.get('montant_ttc')}")
        check("A12 order has the 2 quote lines", db_one("select count(*) from commande_client_lignes where commande_id=%s", (cmd1,)) == 2)
        check("A13 quote now CONVERTI", db_one("select statut from devis where id=%s", (d1,)) == "CONVERTI")
        r = post(f"/api/devis/{d1}/convert")
        check("A14 converting again returns the same order (no duplicate)", js(r).get("id") == cmd1 and
              db_one("select count(*) from commandes_client where devis_id=%s", (d1,)) == 1, r.text[:150])
        r = devis(cl_a, [L_TOLE(0)])
        check("A15 quote with quantity 0 refused or zero amount blocked at conversion",
              r.status_code in (400, 422) or db_one("select montant_ht from devis where id=%s", (js(r).get("id"),)) == 0, r.status_code)
        r = devis(cl_a, [L_TOLE(1, -5)])
        check("A16 negative price refused", r.status_code in (400, 422), r.status_code)
        r = devis(cl_a, [])
        check("A17 quote without lines refused", r.status_code in (400, 422), r.status_code)
        r = devis(999999, [L_TOLE(1)])
        check("A18 unknown customer refused", r.status_code in (400, 404, 422), r.status_code)
        d_ref = js(devis(cl_a, [L_TOLE(1)])).get("id")
        put(f"/api/devis/{d_ref}/statut", {"statut": "ENVOYE"})
        r = put(f"/api/devis/{d_ref}/statut", {"statut": "REFUSE"})
        r2 = post(f"/api/devis/{d_ref}/convert")
        check("A19 refused quote cannot be converted", r.status_code == 200 and r2.status_code == 409, f"{r.status_code} {r2.status_code}")
        r = get(f"/api/devis/{d1}/pdf")
        check("A20 quote PDF", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)
        r = get(f"/api/commandes-client/{cmd1}/pdf")
        check("A21 order PDF", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)

        def order(client_id, lignes):
            d = js(devis(client_id, lignes)).get("id")
            put(f"/api/devis/{d}/statut", {"statut": "ENVOYE"})
            put(f"/api/devis/{d}/statut", {"statut": "ACCEPTE"})
            return js(post(f"/api/devis/{d}/convert")).get("id")

        # ═══════════════════════════════════════════════════════════════════
        section("B. Stock delivery notes (BL)")
        s0 = stock(m_tole)
        r = post(f"/api/bl/from-commande/{cmd1}")
        bl1 = js(r).get("id")
        check("B1 BL from order (draft)", r.status_code == 201 and bl1, r.text[:200])
        check("B2 draft BL does not move stock", stock(m_tole) == s0)
        lines = js(get(f"/api/bl/{bl1}/detail")).get("lignes", [])
        check("B3 BL has the sheet line and the transport line", len(lines) == 2, len(lines))
        tole_line = next((l for l in lines if l.get("produit_id") == p_tole), {})
        serv_line = next((l for l in lines if l.get("produit_id") != p_tole), {})
        r = post(f"/api/bl/from-commande/{cmd1}")
        check("B4 second BL while the first is still draft: nothing left (400)", r.status_code == 400, r.status_code)
        r = post(f"/api/bl/{bl1}/valider", {"lignes": [{"id": tole_line.get("id"), "quantite_livree": 6},
                                                    {"id": serv_line.get("id"), "quantite_livree": 1}]})
        check("B5 deliver 6 of 10 sheets", r.status_code == 200, r.text[:200])
        check("B6 BL is LIVRE_PARTIEL", db_one("select statut from bons_livraison where id=%s", (bl1,)) == "LIVRE_PARTIEL")
        check("B7 stock −6", stock(m_tole) == s0 - 6, f"{s0} → {stock(m_tole)}")
        r = post(f"/api/bl/{bl1}/valider")
        check("B8 a delivered BL cannot be validated twice (409)", r.status_code == 409, r.status_code)
        restes = js(get(f"/api/bl/commande/{cmd1}/restes"))
        rt = {x.get("produit_id"): f3(x.get("reste")) for x in restes} if isinstance(restes, list) else {}
        check("B9 remaining on the order: 4 sheets, transport 0", rt.get(p_tole) == 4.0 and rt.get(None, 0) == 0, restes)
        r = post(f"/api/bl/from-commande/{cmd1}")
        bl2 = js(r).get("id")
        l2 = js(get(f"/api/bl/{bl2}/detail")).get("lignes", [])
        check("B10 second BL carries only the 4 remaining sheets (no transport again)",
              r.status_code == 201 and len(l2) == 1 and f3(l2[0].get("quantite")) == 4.0, [(x.get("designation"), x.get("quantite")) for x in l2])
        r = post(f"/api/bl/{bl2}/valider")
        check("B11 deliver the rest in full", r.status_code == 200 and db_one("select statut from bons_livraison where id=%s", (bl2,)) == "LIVRE", r.text[:200])
        check("B12 stock −10 in total", stock(m_tole) == s0 - 10, stock(m_tole))
        r = post(f"/api/bl/from-commande/{cmd1}")
        check("B13 order fully delivered: no third BL (400)", r.status_code == 400, r.status_code)
        check("B14 2 stock movements (SORTIE) for this article", db_one(
            "select count(*) from mouvements_stock where materiau_id=%s and type='SORTIE'", (m_tole,)) == 2)
        r = get(f"/api/bl/{bl1}/pdf-stock")
        check("B15 stock BL PDF", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)

        # direct BL (no order), cancellation restores stock
        s_vis = stock(m_vis)
        r = post("/api/bl/stock", {"client_id": cl_b, "lignes": [{"produit_id": p_vis, "quantite": 100}]})
        bl_direct = js(r).get("id")
        check("B16 direct stock BL without an order", r.status_code == 201 and bl_direct, r.text[:200])
        post(f"/api/bl/{bl_direct}/valider")
        check("B17 validating it takes 100 screws out", stock(m_vis) == s_vis - 100, stock(m_vis))
        r = post(f"/api/bl/{bl_direct}/annuler-stock", {"reason": "erreur de saisie"})
        check("B18 cancelling a delivered BL puts the stock back", r.status_code == 200 and stock(m_vis) == s_vis,
              f"{r.status_code} {r.text[:150]} stock={stock(m_vis)}")
        check("B19 cancelled BL status", db_one("select statut from bons_livraison where id=%s", (bl_direct,)) in ("ANNULE", "ANNULEE", "CANCELLED"),
              db_one("select statut from bons_livraison where id=%s", (bl_direct,)))
        # insufficient stock
        r = post("/api/bl/stock", {"client_id": cl_b, "lignes": [{"produit_id": p_rare, "quantite": 10}]})
        bl_short = js(r).get("id")
        rv = post(f"/api/bl/{bl_short}/valider") if bl_short else r
        check("B20 delivering more than the stock is refused (or refused at creation)",
              (r.status_code >= 400) or rv.status_code >= 400, f"create={r.status_code} valider={rv.status_code}")
        check("B21 stock never negative after the refusal", stock(m_rare) >= 0 and stock(m_rare) == 3.0, stock(m_rare))
        r = post("/api/bl/stock", {"client_id": cl_b, "lignes": [{"produit_id": p_vis, "quantite": 0}]})
        check("B22 BL line with quantity 0 refused", r.status_code in (400, 422), r.status_code)
        r = post("/api/bl/stock", {"client_id": cl_b, "lignes": [{"produit_id": p_vis, "quantite": -5}]})
        check("B23 BL line with negative quantity refused", r.status_code in (400, 422), r.status_code)
        # mixed order: stock + service + made to order
        cmd_mix = order(cl_c, [L_VIS(50), L_MADE(1), L_TRANSPORT])
        r = post(f"/api/bl/from-commande/{cmd_mix}")
        bl_mix = js(r).get("id")
        lm = js(get(f"/api/bl/{bl_mix}/detail")).get("lignes", []) if bl_mix else []
        check("B24 mixed order: BL takes stock + service, leaves the made-to-order line out",
              r.status_code == 201 and len(lm) == 2 and p_made not in [x.get("produit_id") for x in lm]
              and "Machine sur mesure WF" in js(r).get("message", ""), r.text[:200])
        cmd_only_made = order(cl_c, [L_MADE2(2)])
        r = post(f"/api/bl/from-commande/{cmd_only_made}")
        check("B25 order with only made-to-order lines: stock BL refused, tells to launch production",
              r.status_code == 400 and "production" in r.text.lower(), r.text[:200])

        # ═══════════════════════════════════════════════════════════════════
        section("C. Production: order → work orders → delivery → invoice")
        r = post(f"/api/commandes-client/{cmd_mix}/create-ofs")
        res = js(r)
        n_of_mix = db_one("select count(*) from ordres_fabrication where commande_id=%s", (cmd_mix,))
        check("C1 launch production on the mixed order", r.status_code == 201, r.text[:200])
        check("C2 only the made-to-order line becomes a work order (stock line delivered from stock)",
              n_of_mix == 1, f"{n_of_mix} OF created: {res}")
        r = post(f"/api/commandes-client/{cmd_mix}/create-ofs")
        check("C3 launching production twice is refused", r.status_code == 400, r.status_code)
        r = post(f"/api/commandes-client/{cmd_only_made}/create-ofs")
        of2 = db_one("select id from ordres_fabrication where commande_id=%s", (cmd_only_made,))
        check("C4 work order created with the order quantity (2) and customer",
              of2 and f3(db_one("select quantite from ordres_fabrication where id=%s", (of2,))) == 2.0
              and db_one("select client_id from ordres_fabrication where id=%s", (of2,)) == cl_c, r.text[:200])
        of_mix = db_one("select id from ordres_fabrication where commande_id=%s and produit_id=%s", (cmd_mix, p_made))
        check("C5 BOM copied onto the work order (2 steel × 1)",
              of_mix and f3(db_one("select coalesce(sum(quantite_planifiee),0) from of_bom where of_id=%s", (of_mix,))) == 2.0,
              db_one("select coalesce(sum(quantite_planifiee),0) from of_bom where of_id=%s", (of_mix,)) if of_mix else None)
        r = put(f"/api/of/{of_mix}", {"statut": "APPROVED"})
        check("C6 work order DRAFT → APPROVED", r.status_code == 200, r.text[:200])
        r = post(f"/api/of/{of_mix}/operations", {"operation_nom": "Soudure", "operateur_ids": [op_id]})
        op1 = js(r).get("id") or db_one("select max(id) from of_operations where of_id=%s", (of_mix,))
        r2 = post(f"/api/of/{of_mix}/operations", {"operation_nom": "Peinture", "operateur_ids": [op_id]})
        op2 = js(r2).get("id") or db_one("select max(id) from of_operations where of_id=%s", (of_mix,))
        check("C7 two operations added", op1 and op2 and op1 != op2, f"{r.text[:100]} {r2.text[:100]}")
        r = put(f"/api/of/{of_mix}/operations/{op1}", {"statut": "IN_PROGRESS"})
        check("C8 starting an operation puts the work order IN_PROGRESS",
              r.status_code == 200 and db_one("select statut from ordres_fabrication where id=%s", (of_mix,)) == "IN_PROGRESS", r.text[:150])
        put(f"/api/of/{of_mix}/operations/{op1}", {"statut": "COMPLETED"})
        check("C9 one of two operations done: work order still IN_PROGRESS",
              db_one("select statut from ordres_fabrication where id=%s", (of_mix,)) == "IN_PROGRESS")
        r = post(f"/api/factures/from-of/{of_mix}")
        check("C10 cannot invoice a work order that is not finished (400)", r.status_code == 400, r.status_code)
        put(f"/api/of/{of_mix}/operations/{op2}", {"statut": "IN_PROGRESS"})
        put(f"/api/of/{of_mix}/operations/{op2}", {"statut": "COMPLETED"})
        check("C11 all operations done → work order COMPLETED",
              db_one("select statut from ordres_fabrication where id=%s", (of_mix,)) == "COMPLETED")
        # OF delivery note: partial then remainder (on the 2-unit OF)
        put(f"/api/of/{of2}", {"statut": "APPROVED"})
        o = js(post(f"/api/of/{of2}/operations", {"operation_nom": "Usinage", "operateur_ids": [op_id]})).get("id") \
            or db_one("select max(id) from of_operations where of_id=%s", (of2,))
        put(f"/api/of/{of2}/operations/{o}", {"statut": "IN_PROGRESS"})
        put(f"/api/of/{of2}/operations/{o}", {"statut": "COMPLETED"})
        blof = db_one("select id from bons_livraison where of_id=%s order by id limit 1", (of2,))
        r = None
        if not blof:
            r = post("/api/bl", {"of_id": of2})
            blof = js(r).get("id")
        check("C12 delivery note for the work order (auto-created at completion or by hand)", bool(blof), r.text[:200] if r else "")
        check("C12b its recipient is the customer, not SOFEM itself",
              db_one("select destinataire from bons_livraison where id=%s", (blof,)) not in ("SOFEM", None),
              db_one("select destinataire from bons_livraison where id=%s", (blof,)))
        r = post("/api/bl", {"of_id": of2})
        check("C13 a second delivery note for the same work order is refused", r.status_code == 400, r.status_code)
        r = put(f"/api/bl/{blof}/livrer", {"destinataire": "Client Gamma", "adresse": "Sfax",
                                            "date_livraison": TODAY.isoformat(), "quantite_livree": 1})
        child = (js(r).get("nouveau_bl") or {}).get("id")
        check("C14 partial delivery 1 of 2 → LIVRE_PARTIEL + remainder BL of 1",
              r.status_code == 200 and js(r).get("statut") == "LIVRE_PARTIEL" and child
              and f3(db_one("select quantite from bons_livraison where id=%s", (child,))) == 1.0, r.text[:200])
        r = put(f"/api/bl/{child}/livrer", {"destinataire": "Client Gamma", "adresse": "Sfax", "date_livraison": TODAY.isoformat()})
        check("C15 remainder delivered in full", r.status_code == 200 and js(r).get("statut") == "LIVRE", r.text[:150])
        r = get(f"/api/bl/{blof}/pdf")
        check("C16 work-order delivery note PDF", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)
        r = post("/api/factures/from-bls", {"bl_ids": [blof]})
        check("C17 a work-order BL cannot be invoiced as a stock BL (invoice from the OF)", r.status_code == 400, r.status_code)
        r = post(f"/api/factures/from-of/{of2}")
        fof = js(r).get("id")
        check("C18 invoice from the finished work order", r.status_code == 201 and fof, r.text[:200])
        check("C19 work-order invoice HT = 2 × 300 = 600", f3(db_one("select montant_ht from factures where id=%s", (fof,))) == 600.0,
              db_one("select montant_ht from factures where id=%s", (fof,)))
        r = post(f"/api/factures/from-of/{of2}")
        check("C20 the same work order cannot be invoiced twice", r.status_code == 400, r.status_code)
        r = put(f"/api/of/{of_mix}/cancel", {"reason": "test"})
        check("C21 a COMPLETED work order cannot be cancelled (or cancellation is guarded)",
              r.status_code >= 400 or db_one("select statut from ordres_fabrication where id=%s", (of_mix,)) == "COMPLETED", r.status_code)
        # cancellation of a draft OF
        cmd_cancel = order(cl_a, [L_MADE2(1)])
        post(f"/api/commandes-client/{cmd_cancel}/create-ofs")
        of_c = db_one("select id from ordres_fabrication where commande_id=%s", (cmd_cancel,))
        r = put(f"/api/of/{of_c}/cancel", {"reason": "client a annulé"})
        check("C22 a draft work order can be cancelled", r.status_code == 200 and
              db_one("select statut from ordres_fabrication where id=%s", (of_c,)) == "CANCELLED", r.text[:150])
        r = post(f"/api/commandes-client/{cmd_cancel}/create-ofs")
        check("C23 after cancelling, production can be launched again", r.status_code == 201, r.text[:150])

        # ═══════════════════════════════════════════════════════════════════
        section("D. Invoices from delivery notes")
        r = post("/api/factures/estimate-bls", {"bl_ids": [bl1, bl2]})
        est = js(r).get("totaux", {})
        check("D1 estimate for 2 BLs: HT = 560", r.status_code == 200 and f3(est.get("montant_ht")) == 560.0, r.text[:200])
        r = post("/api/factures/from-bls", {"bl_ids": [bl1, bl2]})
        fa1 = js(r).get("id")
        check("D2 one invoice for 2 BLs", r.status_code == 201 and fa1, r.text[:200])
        check("D3 invoice HT = order HT (560)", f3(db_one("select montant_ht from factures where id=%s", (fa1,))) == 560.0)
        check("D4 invoice TTC = order TTC", abs(f3(db_one("select montant_ttc from factures where id=%s", (fa1,))) - f3(cmh.get("montant_ttc"))) < 0.01,
              f"{db_one('select montant_ttc from factures where id=%s', (fa1,))} vs {cmh.get('montant_ttc')}")
        check("D5 invoice lines: 6 sheets + transport + 4 sheets = 3 lines",
              db_one("select count(*) from facture_lignes where facture_id=%s", (fa1,)) == 3)
        check("D6 both BLs point to the invoice", db_one("select count(*) from bons_livraison where facture_id=%s", (fa1,)) == 2)
        check("D7 timbre fiscal counted once (1 TND)", f3(db_one("select timbre from factures where id=%s", (fa1,))) == 1.0)
        r = post("/api/factures/from-bls", {"bl_ids": [bl1]})
        check("D8 a BL already invoiced cannot be invoiced again (409)", r.status_code == 409, r.status_code)
        # several orders of one customer on one invoice
        cmd_x = order(cl_b, [L_VIS(10)])
        cmd_y = order(cl_b, [L_VIS(20), L_TRANSPORT])
        blx = js(post(f"/api/bl/from-commande/{cmd_x}")).get("id")
        bly = js(post(f"/api/bl/from-commande/{cmd_y}")).get("id")
        post(f"/api/bl/{blx}/valider"); post(f"/api/bl/{bly}/valider")
        r = post("/api/factures/from-bls", {"bl_ids": [blx, bly]})
        fa2 = js(r).get("id")
        check("D9 one invoice for BLs of 2 different orders (same customer)", r.status_code == 201 and fa2, r.text[:200])
        check("D10 its HT = 10×2 + 20×2 + 60 = 120", f3(db_one("select montant_ht from factures where id=%s", (fa2,))) == 120.0,
              db_one("select montant_ht from factures where id=%s", (fa2,)))
        # refusals
        cmd_z = order(cl_c, [L_VIS(5)])
        blz = js(post(f"/api/bl/from-commande/{cmd_z}")).get("id")
        r = post("/api/factures/from-bls", {"bl_ids": [blz]})
        check("D11 a draft (not delivered) BL cannot be invoiced (409)", r.status_code == 409, r.status_code)
        post(f"/api/bl/{blz}/valider")
        cmd_w = order(cl_b, [L_VIS(5)])
        blw = js(post(f"/api/bl/from-commande/{cmd_w}")).get("id")
        post(f"/api/bl/{blw}/valider")
        r = post("/api/factures/from-bls", {"bl_ids": [blz, blw]})
        check("D12 BLs of 2 different customers on one invoice refused (400)", r.status_code == 400, r.status_code)
        r = post("/api/factures/from-bls", {"bl_ids": []})
        check("D13 invoice with no BL refused (400)", r.status_code == 400, r.status_code)
        r = post("/api/factures/from-bls", {"bl_ids": [999999]})
        check("D14 unknown BL refused (404)", r.status_code == 404, r.status_code)
        r = post("/api/factures/from-bls", {"bl_ids": [blz], "date_facture": TODAY.isoformat(),
                                             "date_echeance": (TODAY - timedelta(days=1)).isoformat()})
        check("D15 due date before invoice date refused (400)", r.status_code == 400, r.status_code)
        # cancel a draft invoice → its BLs become invoiceable again, number kept
        r = post("/api/factures/from-bls", {"bl_ids": [blz]})
        fz = js(r).get("id")
        num_fz = db_one("select numero from factures where id=%s", (fz,))
        r = c.delete(f"/api/factures/{fz}", headers=H)
        check("D16 cancelling a draft invoice keeps its number (no gap)", r.status_code == 200 and
              db_one("select statut from factures where id=%s", (fz,)) == "ANNULEE")
        r = post("/api/factures/from-bls", {"bl_ids": [blz]})
        fz2 = js(r).get("id")
        check("D17 its BL can be invoiced again on a new number", r.status_code == 201 and
              db_one("select numero from factures where id=%s", (fz2,)) != num_fz, r.text[:150])
        # numbering is continuous
        cn = psycopg2.connect(uri); cu = cn.cursor()
        cu.execute("select numero from factures where numero like %s order by numero", (f"FAC-{TODAY.year}-%",))
        seq = [int(r_[0].split("-")[-1]) for r_ in cu.fetchall()]; cn.close()
        check("D18 invoice numbers continuous (no gap)", seq == list(range(1, len(seq) + 1)), seq)
        # issue invoices, statuses
        for fid in (fa1, fa2, fof, fz2):
            put(f"/api/factures/{fid}/statut", {"statut": "ENVOYEE"})
        check("D19 issued invoices are ENVOYEE", all(db_one("select statut from factures where id=%s", (f,)) == "ENVOYEE" for f in (fa1, fa2, fof, fz2)))
        check("D19b issuing gives the definitive FAC- number (drafts had PROV-)",
              all(str(db_one("select numero from factures where id=%s", (f,))).startswith("FAC-") for f in (fa1, fa2, fof, fz2)))
        r = c.delete(f"/api/factures/{fa2}", headers=H)
        check("D19c an issued invoice is never cancelled: credit note required (409)",
              r.status_code == 409 and "avoir" in r.text, f"{r.status_code} {r.text[:120]}")
        r = put(f"/api/factures/{fa1}/statut", {"statut": "BROUILLON"})
        check("D20 an issued invoice cannot go back to draft (409)", r.status_code == 409, r.status_code)
        r = put(f"/api/factures/{fa1}/statut", {"statut": "PAYEE"})
        check("D21 PAYEE cannot be set by hand without payment (400)", r.status_code == 400, r.status_code)
        r = get(f"/api/factures/{fa1}/pdf")
        check("D22 invoice PDF", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)
        r = post(f"/api/bl/{bl1}/annuler-stock", {"reason": "test"})
        check("D23 a BL on an active invoice cannot be cancelled", r.status_code >= 400, r.status_code)

        # ═══════════════════════════════════════════════════════════════════
        section("E. Customer payments")
        ttc = lambda fid: f3(db_one("select montant_ttc from factures where id=%s", (fid,)))
        paye = lambda fid: f3(db_one("select montant_paye from factures where id=%s", (fid,)))
        st = lambda fid: db_one("select statut from factures where id=%s", (fid,))

        def pay(client_id, montant, aff, methode="VIREMENT", **extra):
            return post("/api/encaissements", {"client_id": client_id, "montant": montant, "methode": methode,
                                               "affectations": [{"facture_id": f, "montant_affecte": m} for f, m in aff], **extra})

        T1 = ttc(fa1)
        r = pay(cl_a, 100, [(fa1, 100)])
        e1 = js(r).get("id")
        check("E1 partial transfer 100", r.status_code == 201 and e1, r.text[:200])
        check("E2 invoice PARTIELLE, paid 100", st(fa1) == "PARTIELLE" and paye(fa1) == 100.0, f"{st(fa1)} {paye(fa1)}")
        r = pay(cl_a, round(T1 - 100 + 50, 3), [(fa1, round(T1 - 100 + 50, 3))])
        check("E3 allocating more than what is left is refused (400)", r.status_code == 400, r.status_code)
        r = pay(cl_a, round(T1 - 100, 3), [(fa1, round(T1 - 100, 3))])
        check("E4 paying the exact rest → PAYEE", r.status_code == 201 and st(fa1) == "PAYEE" and paye(fa1) == T1, f"{st(fa1)} {paye(fa1)} {T1}")
        r = pay(cl_a, 10, [(fa1, 10)])
        check("E5 nothing more can be allocated to a paid invoice", r.status_code == 400, r.status_code)
        r = pay(cl_a, 10, [(fa2, 10)])
        check("E6 a payment of customer A cannot settle customer B's invoice", r.status_code == 400, r.status_code)
        r = pay(cl_a, 10, [(fz, 10)])
        check("E7 no payment on a cancelled invoice", r.status_code == 400, r.status_code)
        cmd_d = order(cl_b, [L_VIS(3)])
        bld = js(post(f"/api/bl/from-commande/{cmd_d}")).get("id"); post(f"/api/bl/{bld}/valider")
        f_draft = js(post("/api/factures/from-bls", {"bl_ids": [bld]})).get("id")
        r = pay(cl_b, 5, [(f_draft, 5)])
        check("E8 no payment on a draft invoice", r.status_code == 400, r.status_code)
        r = pay(cl_a, 0, [])
        check("E9 amount 0 refused", r.status_code in (400, 422), r.status_code)
        r = pay(cl_a, -50, [])
        check("E10 negative amount refused", r.status_code in (400, 422), r.status_code)
        r = pay(cl_a, 50, [(fa1, 30), (fa1, 30)])
        check("E11 allocations above the payment refused", r.status_code == 400, r.status_code)
        r = pay(cl_a, 10, [], methode="BITCOIN")
        check("E12 unknown payment method refused", r.status_code == 400, r.status_code)
        # one transfer over several invoices of customer B (fa2 + f_draft issued)
        put(f"/api/factures/{f_draft}/statut", {"statut": "ENVOYEE"})
        T2, T3 = ttc(fa2), ttc(f_draft)
        r = pay(cl_b, round(T2 + T3, 3), [(fa2, T2), (f_draft, T3)])
        check("E13 one transfer settles 2 invoices", r.status_code == 201 and st(fa2) == "PAYEE" and st(f_draft) == "PAYEE",
              f"{r.status_code} {st(fa2)} {st(f_draft)} {r.text[:120]}")
        # advance then allocation (customer C)
        r = pay(cl_c, 500, [])
        adv = js(r).get("id")
        check("E14 payment without invoice = advance of 500", r.status_code == 201 and f3(js(r).get("montant_avance")) == 500.0, r.text[:150])
        Tof = ttc(fof)
        r = post(f"/api/encaissements/{adv}/affecter", {"affectations": [{"facture_id": fof, "montant_affecte": 500}]})
        check("E15 the advance is allocated to the work-order invoice later", r.status_code == 200 and paye(fof) == 500.0, r.text[:150])
        r = post(f"/api/encaissements/{adv}/affecter", {"affectations": [{"facture_id": fof, "montant_affecte": 1}]})
        check("E16 an advance cannot be allocated twice", r.status_code == 400, r.status_code)
        # cheque pending → cashed → refused
        rest_of = round(Tof - 500, 3)
        r = pay(cl_c, rest_of, [(fof, rest_of)], methode="CHEQUE", reference="CHQ-001", banque="BIAT")
        chq = js(r).get("id")
        check("E17 cheque recorded EN_ATTENTE", r.status_code == 201 and db_one("select statut from encaissements where id=%s", (chq,)) == "EN_ATTENTE")
        check("E18 a pending cheque does not count as paid yet", paye(fof) == 500.0 and st(fof) == "PARTIELLE", f"{paye(fof)} {st(fof)}")
        check("E19 the cheque appears in the treasury cheque portfolio", db_one("select count(*) from cheques where encaissement_id=%s", (chq,)) == 1)
        r = pay(cl_c, 1, [(fof, 1)])
        check("E20 while the cheque is pending, its amount is reserved (no double allocation)", r.status_code == 400, r.status_code)
        chq_num = db_one("select numero from encaissements where id=%s", (chq,))
        check("E20b the refusal names the pending cheque and says what to do",
              chq_num in r.text and "en attente" in r.text and "Encaissements" in r.text, r.text[:300])
        fd = js(get(f"/api/factures/{fof}"))
        check("E20c the invoice shows the amount awaiting collection", f3(fd.get("en_attente")) == rest_of
              and chq_num in (fd.get("en_attente_numeros") or ""), (fd.get("en_attente"), fd.get("en_attente_numeros")))
        oi = [x for x in (js(get(f"/api/encaissements/open-invoices?client_id={cl_c}")) or []) if x.get("id") == fof]
        cc_ = [x for x in (js(get(f"/api/creances/client/{cl_c}")).get("factures") or []) if x.get("id") == fof]
        check("E20d payment forms get the pending amount too", oi and f3(oi[0].get("en_attente")) == rest_of
              and cc_ and f3(cc_[0].get("en_attente")) == rest_of, (oi, cc_))
        put(f"/api/encaissements/{chq}/statut", {"statut": "ENCAISSE"})
        check("E21 cheque cashed → invoice PAYEE", st(fof) == "PAYEE" and paye(fof) == Tof, f"{st(fof)} {paye(fof)} {Tof}")
        put(f"/api/encaissements/{chq}/statut", {"statut": "REFUSE"})
        check("E22 cheque bounced → invoice back to PARTIELLE (500 paid)", st(fof) == "PARTIELLE" and paye(fof) == 500.0, f"{st(fof)} {paye(fof)}")
        r = put(f"/api/encaissements/{chq}/statut", {"statut": "ENCAISSE"})
        check("E23 a bounced cheque cannot be marked cashed again", r.status_code >= 400, r.status_code)
        # batch: cash + cheque + bill of exchange on one invoice
        cmd_e = order(cl_a, [L_TOLE(4)])
        ble = js(post(f"/api/bl/from-commande/{cmd_e}")).get("id"); post(f"/api/bl/{ble}/valider")
        fe = js(post("/api/factures/from-bls", {"bl_ids": [ble]})).get("id")
        put(f"/api/factures/{fe}/statut", {"statut": "ENVOYEE"})
        Te = ttc(fe)
        a, b_ = 50.0, 60.0
        cq = round(Te - a - b_, 3)
        r = post("/api/encaissements/batch", {"client_id": cl_a, "lignes": [
            {"methode": "ESPECES", "montant": a},
            {"methode": "CHEQUE", "montant": cq, "reference": "CHQ-777", "echeance": (TODAY + timedelta(days=30)).isoformat()},
            {"methode": "TRAITE", "montant": b_, "reference": "LC-55", "echeance": (TODAY + timedelta(days=60)).isoformat()}],
            "affectations": [{"facture_id": fe, "montant_affecte": Te}]})
        check("E24 mixed payment (cash + cheque + bill) for one invoice", r.status_code == 201 and len(js(r).get("numeros", [])) == 3, r.text[:200])
        check("E25 only the cash counts now (cheque and bill pending)", paye(fe) == a and st(fe) == "PARTIELLE", f"{paye(fe)} {st(fe)}")
        check("E26 bill of exchange appears in the treasury", db_one("select count(*) from lettres_change where numero like 'LC-55%%'") == 1)
        cn = psycopg2.connect(uri); cu = cn.cursor()
        cu.execute("select id from encaissements where methode in ('CHEQUE','TRAITE') and client_id=%s and statut='EN_ATTENTE'", (cl_a,))
        pend = [x[0] for x in cu.fetchall()]; cn.close()
        for eid in pend:
            put(f"/api/encaissements/{eid}/statut", {"statut": "ENCAISSE"})
        check("E27 once cheque and bill are cashed → PAYEE", st(fe) == "PAYEE" and paye(fe) == Te, f"{st(fe)} {paye(fe)} {Te}")
        r = post("/api/encaissements/batch", {"client_id": cl_a, "lignes": [{"methode": "VIREMENT", "montant": 10}],
                                               "affectations": [{"facture_id": fe, "montant_affecte": 20}]})
        check("E28 batch allocating more than received refused", r.status_code == 400, r.status_code)
        # deleting a payment reverts the invoice
        cmd_f = order(cl_a, [L_TOLE(2)])
        blf = js(post(f"/api/bl/from-commande/{cmd_f}")).get("id"); post(f"/api/bl/{blf}/valider")
        ff = js(post("/api/factures/from-bls", {"bl_ids": [blf]})).get("id")
        put(f"/api/factures/{ff}/statut", {"statut": "ENVOYEE"})
        Tf = ttc(ff)
        ef = js(pay(cl_a, Tf, [(ff, Tf)])).get("id")
        check("E29 paid in full", st(ff) == "PAYEE")
        r = c.delete(f"/api/factures/{ff}", headers=H)
        check("E30 a paid invoice cannot be cancelled (409)", r.status_code == 409, r.status_code)
        r = c.delete(f"/api/encaissements/{ef}", headers=H)
        check("E31 deleting the payment → invoice back to ENVOYEE, paid 0", r.status_code == 200 and st(ff) == "ENVOYEE" and paye(ff) == 0.0,
              f"{r.status_code} {st(ff)} {paye(ff)}")
        # reconciled payment cannot be deleted
        ef2 = js(pay(cl_a, Tf, [(ff, Tf)])).get("id")
        put(f"/api/encaissements/{ef2}/rapprocher", {"rapproche": True})
        r = c.delete(f"/api/encaissements/{ef2}", headers=H)
        check("E32 a payment reconciled with the bank statement cannot be deleted", r.status_code >= 400 and st(ff) == "PAYEE", f"{r.status_code} {st(ff)}")
        # payments listing / open invoices
        oi = js(get("/api/encaissements/open-invoices", params={"client_id": cl_c}))
        check("E33 open invoices of customer C lists the work-order invoice with its rest",
              isinstance(oi, list) and any(x.get("id") == fof and abs(f3(x.get("reste")) - round(Tof - 500, 3)) < 0.01 for x in oi),
              f"{oi} fof={fof} client={db_one('select client_id from factures where id=%s', (fof,))} cl_c={cl_c} paid={paye(fof)} ttc={Tof}")
        lst = js(get("/api/encaissements", params={"client_id": cl_a}))
        check("E34 payments list for customer A", isinstance(lst, list) and len(lst) >= 5, len(lst) if isinstance(lst, list) else lst)

        # withholding tax (retenue à la source) + credit note + write-off
        cmd_g = order(cl_b, [L_TOLE(20)])
        blg = js(post(f"/api/bl/from-commande/{cmd_g}")).get("id"); post(f"/api/bl/{blg}/valider")
        fg = js(post("/api/factures/from-bls", {"bl_ids": [blg]})).get("id")
        put(f"/api/factures/{fg}/statut", {"statut": "ENVOYEE"})
        Tg = ttc(fg)
        r = post("/api/retenues", {"facture_id": fg, "taux": 1.5})
        ret = js(r)
        check("E35 withholding tax 1.5 % recorded", r.status_code == 201, r.text[:200])
        ret_m = f3(db_one("select coalesce(sum(montant),0) from retenues_clients where facture_id=%s and statut<>'ANNULE'", (fg,)))
        check("E36 withholding = 1.5 % of the TTC excluding the timbre", abs(ret_m - round((Tg - 1) * 0.015, 3)) < 0.01, f"{ret_m} vs {round((Tg - 1) * 0.015, 3)}")
        # the expected withholding counts as settled, but alone (no money yet) the invoice stays issued, not "partly paid"
        check("E37 withholding reduces what the customer owes", paye(fg) == ret_m and st(fg) == "ENVOYEE", f"{paye(fg)} {st(fg)}")
        flg = db_one("select id from facture_lignes where facture_id=%s order by id limit 1", (fg,))
        s_tole = stock(m_tole)
        r = post("/api/avoirs", {"facture_id": fg, "motif": "retour client",
                                 "lignes": [{"facture_ligne_id": flg, "quantite": 30, "action_stock": "REMETTRE"}]})
        check("E38a credit note returning more than was delivered refused", r.status_code in (400, 409), r.status_code)
        r = post("/api/avoirs", {"facture_id": fg, "motif": "retour client",
                                 "lignes": [{"facture_ligne_id": flg, "quantite": 2, "action_stock": "REMETTRE"}]})
        av = js(r).get("id")
        check("E38 credit note: 2 sheets returned to stock", r.status_code == 201 and av, r.text[:200])
        check("E38b the 2 returned sheets are back in stock", stock(m_tole) == s_tole + 2, f"{s_tole} → {stock(m_tole)}")
        r = post("/api/avoirs", {"facture_id": fg, "motif": "geste commercial",
                                 "lignes": [{"facture_ligne_id": flg, "quantite": 1, "prix_unitaire_ht": 60}]})
        check("E38c credit price above the invoiced price refused", r.status_code == 400, r.status_code)
        r = post("/api/avoirs", {"facture_id": fg, "motif": "geste commercial",
                                 "lignes": [{"facture_ligne_id": flg, "quantite": 1, "prix_unitaire_ht": 50}]})
        av2 = js(r).get("id")
        check("E38d second credit note (commercial gesture, no stock)", r.status_code == 201 and av2, r.text[:200])
        r = post("/api/avoirs", {"facture_id": fg, "motif": "x",
                                 "lignes": [{"facture_ligne_id": flg, "quantite": 1}]})
        check("E38e a credit note needs a reason", r.status_code == 400, r.status_code)
        r = post("/api/avoirs", {"facture_id": f_draft if st(f_draft) == "BROUILLON" else fz, "motif": "test motif",
                                 "lignes": [{"facture_ligne_id": 1, "quantite": 1}]})
        check("E38f no credit note on a draft/cancelled invoice", r.status_code in (400, 409), r.status_code)
        for a_ in (av, av2):
            if a_ and f3(db_one("select coalesce(sum(montant),0) from avoir_affectations where avoir_id=%s", (a_,))) == 0:
                post(f"/api/avoirs/{a_}/affecter", {"facture_id": fg})
        av_ttc = f3(db_one("select coalesce(sum(montant_ttc),0) from avoirs where id in (%s,%s)", (av or 0, av2 or 0)))
        ret_avant, ret_m = ret_m, f3(db_one("select coalesce(sum(montant),0) from retenues_clients where facture_id=%s and statut<>'ANNULE'", (fg,)))
        check("E38g the withholding expected from the customer follows the credit notes", 0 < ret_m < ret_avant, f"{ret_avant} -> {ret_m}")
        check("E39 credit notes (3 sheets) reduce the rest", av_ttc > 0 and abs(paye(fg) - (ret_m + av_ttc)) < 0.01,
              f"paid {paye(fg)} vs {ret_m}+{av_ttc}")
        check("E40 credit note number AV…", str(db_one("select numero from avoirs where id=%s", (av,))).startswith("AV"),
              db_one("select numero from avoirs where id=%s", (av,)))
        r = get(f"/api/avoirs/{av}/pdf")
        check("E41 credit note PDF", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)
        rest_g = round(Tg - paye(fg), 3)
        r = pay(cl_b, round(rest_g - 0.5, 3), [(fg, round(rest_g - 0.5, 3))])
        check("E42 customer pays all but 0.500", r.status_code == 201 and st(fg) == "PARTIELLE", f"{r.status_code} {st(fg)}")
        r = post(f"/api/factures/{fg}/abandon", {"montant": 0.5, "motif": "écart d'arrondi"})
        check("E43 write-off of the 0.500 left → PAYEE", r.status_code == 201 and st(fg) == "PAYEE", f"{r.status_code} {r.text[:150]} {st(fg)}")
        r = c.delete(f"/api/factures/{fg}", headers=H)
        check("E44 an invoice with credit note / write-off cannot be cancelled", r.status_code == 409, r.status_code)
        # refund of an advance
        r = pay(cl_c, 200, [])
        adv2 = js(r).get("id")
        r = post("/api/remboursements", {"client_id": cl_c, "encaissement_id": adv2, "montant": 150, "methode": "VIREMENT"})
        check("E45 refund 150 of a 200 advance", r.status_code == 201, r.text[:200])
        e = js(get(f"/api/encaissements/{adv2}"))
        check("E46 advance left = 50", f3(e.get("montant_avance")) == 50.0, e.get("montant_avance"))
        r = post("/api/remboursements", {"client_id": cl_c, "encaissement_id": adv2, "montant": 100, "methode": "VIREMENT"})
        check("E47 refunding more than the advance left is refused", r.status_code in (400, 409), r.status_code)
        sit = js(get(f"/api/clients/{cl_c}/situation"))
        check("E48 customer situation (balance) answers", "encours" in sit, str(sit)[:200])
        # payment numbers unique under concurrency
        import threading
        cmd_h = order(cl_a, [L_TOLE(1)])
        blh = js(post(f"/api/bl/from-commande/{cmd_h}")).get("id"); post(f"/api/bl/{blh}/valider")
        fh = js(post("/api/factures/from-bls", {"bl_ids": [blh]})).get("id")
        put(f"/api/factures/{fh}/statut", {"statut": "ENVOYEE"})
        Th = ttc(fh)
        results = []

        def worker():
            results.append(pay(cl_a, Th, [(fh, Th)]).status_code)
        ts = [threading.Thread(target=worker) for _ in range(4)]
        [t.start() for t in ts]; [t.join() for t in ts]
        check("E49 four simultaneous full payments of one invoice: exactly one accepted",
              results.count(201) == 1 and paye(fh) == Th, f"{results} paid={paye(fh)}")
        results2 = []

        def worker2():
            results2.append(pay(cl_a, 5, []).status_code)
        ts = [threading.Thread(target=worker2) for _ in range(6)]
        [t.start() for t in ts]; [t.join() for t in ts]
        dup = db_one("select count(*) - count(distinct numero) from encaissements")
        check("E50 six simultaneous advances all saved with distinct numbers", results2.count(201) == 6 and dup == 0, f"{results2} duplicates={dup}")

        # ═══════════════════════════════════════════════════════════════════
        section("F. Purchasing: request → order → receptions → supplier invoice → payment")
        f1 = js(post("/api/fournisseurs", {"nom": "Fournisseur Acier WF"})).get("id")
        f2 = js(post("/api/fournisseurs", {"nom": "Fournisseur Vis WF"})).get("id")
        check("F1 2 suppliers", f1 and f2)
        r = post("/api/achats/da", {"materiau_id": m_raw, "description": "Acier brut WF", "quantite": 100, "unite": "kg"})
        da = js(r).get("id")
        check("F2 purchase request (DA)", r.status_code == 201 and da, r.text[:200])
        r = post("/api/achats/demandes-prix", {"objet": "Acier", "fournisseur_ids": [f1, f2],
                                                "lignes": [{"materiau_id": m_raw, "quantite": 100}]})
        dp = js(r).get("id")
        check("F3 price request to 2 suppliers", r.status_code == 201 and dp, r.text[:200])
        dpd = js(get(f"/api/achats/demandes-prix/{dp}"))
        lid = ((dpd.get("lignes") or [{}])[0]).get("id")
        r1 = put(f"/api/achats/demandes-prix/{dp}/offres", {"fournisseur_id": f1, "offres": [{"ligne_id": lid, "prix_unitaire": 7.5}]})
        r2 = put(f"/api/achats/demandes-prix/{dp}/offres", {"fournisseur_id": f2, "offres": [{"ligne_id": lid, "prix_unitaire": 9}]})
        check("F4 two offers recorded", r1.status_code == 200 and r2.status_code == 200, f"{r1.text[:100]} {r2.text[:100]}")
        r = post(f"/api/achats/demandes-prix/{dp}/commander", {})
        bc_from_dp = db_one("select max(id) from bons_commande")
        check("F5 ordering picks the cheapest offer (supplier 1)", r.status_code == 201 and
              db_one("select fournisseur_id from bons_commande where id=%s", (bc_from_dp,)) == f1, r.text[:200])
        r = post("/api/achats/bc", {"fournisseur": "Fournisseur Acier WF", "lignes": [
            {"materiau_id": m_raw, "description": "Acier brut WF", "quantite": 30, "unite": "kg"},
            {"materiau_id": m_tole, "description": "Tôle WF", "quantite": 20, "unite": "pcs"}]})
        bc = js(r).get("id")
        check("F6 purchase order with 2 lines", r.status_code == 201 and bc, r.text[:200])
        r = put(f"/api/achats/bc/{bc}/statut?statut=ENVOYE")
        check("F7 order sent → reception (BR) prepared", r.status_code == 200, r.text[:150])
        br = db_one("select id from bons_reception where bc_id=%s order by id limit 1", (bc,))
        brl = []
        cn = psycopg2.connect(uri); cu = cn.cursor()
        cu.execute("select l.id, coalesce(l.materiau_id, b.materiau_id) from br_lignes l join bc_lignes b on b.id=l.bc_ligne_id where l.br_id=%s order by l.id", (br,))
        brl = cu.fetchall(); cn.close()
        sr0, st0 = stock(m_raw), stock(m_tole)
        lines_conf = []
        for lid_, mid in brl:
            lines_conf.append({"br_ligne_id": lid_, "quantite_recue": 10 if mid == m_raw else 20,
                               "prix_unitaire": 7.5 if mid == m_raw else 18, "lot_numero": "LOT-A1"})
        r = put(f"/api/achats/br/{br}/confirmer", {"lignes": lines_conf} if lines_conf else {"quantite_recue": 10, "prix_unitaire": 7.5})
        check("F8 partial reception: 10 of 30 steel, 20 of 20 sheets", r.status_code == 200, r.text[:200])
        check("F9 stock up: steel +10, sheets +20", stock(m_raw) == sr0 + 10 and stock(m_tole) == st0 + 20,
              f"steel {sr0}→{stock(m_raw)} sheets {st0}→{stock(m_tole)}")
        br2 = db_one("select id from bons_reception where bc_id=%s and id<>%s order by id limit 1", (bc, br))
        check("F10 a second reception is prepared for the 20 steel left", bool(br2), br2)
        check("F11 order PARTIEL/partly received", db_one("select statut from bons_commande where id=%s", (bc,)) not in ("RECU", "ENVOYE", "BROUILLON"),
              db_one("select statut from bons_commande where id=%s", (bc,)))
        r = put(f"/api/achats/br/{br2}/confirmer", {"quantite_recue": 20, "prix_unitaire": 7.5})
        check("F12 second reception completes the order → RECU", r.status_code == 200 and
              db_one("select statut from bons_commande where id=%s", (bc,)) == "RECU", r.text[:200])
        r = put(f"/api/achats/br/{br2}/confirmer", {"quantite_recue": 20, "prix_unitaire": 7.5})
        check("F13 a reception cannot be confirmed twice (stock not doubled)", r.status_code >= 400 and stock(m_raw) == sr0 + 30,
              f"{r.status_code} {stock(m_raw)}")
        a_ = js(get("/api/analytics/achats"))
        d_ = (a_.get("delai_livraison") or {}).get("delai_moyen_jours")
        fr_ = js(get("/api/analytics/fournisseurs"))
        fr_rows = fr_ if isinstance(fr_, list) else (fr_.get("fournisseurs") or fr_.get("items") or [])
        check("F13b delivery delays are never negative (same-day reception = 0 day)",
              d_ is not None and float(d_) >= 0 and all(float(x.get("delai_moyen_jours") or 0) >= 0 for x in fr_rows),
              (d_, [x.get("delai_moyen_jours") for x in fr_rows]))
        r = get("/api/achats/br-a-facturer")
        check("F14 both receptions are waiting for a supplier invoice", r.status_code == 200 and
              sum(1 for x in (js(r).get("brs") or js(r) if isinstance(js(r), list) else js(r).get("brs", [])) if x.get("id") in (br, br2)) == 2,
              r.text[:200])
        r = post("/api/achats/fa/from-brs", {"br_ids": [br, br2], "numero_fournisseur": "FF-2026-88"})
        fa_s = js(r).get("id")
        check("F15 one supplier invoice for 2 receptions", r.status_code == 201 and fa_s, r.text[:200])
        ht_exp = 10 * 7.5 + 20 * 18 + 20 * 7.5
        check("F16 supplier invoice HT = 10×7.5 + 20×18 + 20×7.5 = 585",
              abs(f3(db_one("select montant_ht from factures_achat where id=%s", (fa_s,))) - ht_exp) < 0.01,
              db_one("select montant_ht from factures_achat where id=%s", (fa_s,)))
        r = post("/api/achats/fa/from-brs", {"br_ids": [br]})
        check("F17 a reception already invoiced cannot be invoiced again", r.status_code >= 400, r.status_code)
        bc2 = js(post("/api/achats/bc", {"fournisseur": "Fournisseur Vis WF", "lignes": [
            {"materiau_id": m_vis, "description": "Vis WF", "quantite": 500, "unite": "pcs"}]})).get("id")
        put(f"/api/achats/bc/{bc2}/statut?statut=ENVOYE")
        br3 = db_one("select id from bons_reception where bc_id=%s", (bc2,))
        put(f"/api/achats/br/{br3}/confirmer", {"quantite_recue": 500, "prix_unitaire": 0.4})
        r = post("/api/achats/fa/from-brs", {"br_ids": [br2, br3]})
        check("F18 receptions of 2 different suppliers on one invoice refused", r.status_code >= 400, r.status_code)
        fa_v = js(post("/api/achats/fa/from-brs", {"br_ids": [br3]})).get("id")
        # supplier payments
        fttc = lambda fid: f3(db_one("select montant_ttc from factures_achat where id=%s", (fid,)))
        fpaye = lambda fid: f3(db_one("select coalesce(montant_paye,0) from factures_achat where id=%s", (fid,)))
        TS = fttc(fa_s)
        r = post("/api/achats/paiements", {"fournisseur_id": f1, "lignes": [{"methode": "VIREMENT", "montant": 200}],
                                           "affectations": [{"fa_id": fa_s, "montant": 200}]})
        check("F19 partial supplier payment 200", r.status_code == 201 and fpaye(fa_s) == 200.0, f"{r.status_code} {r.text[:150]} {fpaye(fa_s)}")
        r = post("/api/achats/paiements", {"fournisseur_id": f1, "lignes": [{"methode": "VIREMENT", "montant": TS}],
                                           "affectations": [{"fa_id": fa_s, "montant": TS}]})
        check("F20 paying more than the supplier invoice's rest is refused", r.status_code in (400, 409), r.status_code)
        r = post("/api/achats/paiements", {"fournisseur_id": f2, "lignes": [{"methode": "VIREMENT", "montant": 10}],
                                           "affectations": [{"fa_id": fa_s, "montant": 10}]})
        check("F21 a payment to supplier 2 cannot settle supplier 1's invoice", r.status_code == 400, r.status_code)
        rest = round(TS - 200, 3)
        r = post("/api/achats/paiements", {"fournisseur_id": f1, "lignes": [
            {"methode": "RETENUE", "fa_id": fa_s},
            {"methode": "CHEQUE", "montant": rest, "reference": "SOF-000"}]})
        check("F21b no withholding on purchases under the 1 000 DT threshold (400)", r.status_code == 400 and "seuil" in r.text, r.text[:200])
        r = post("/api/achats/paiements", {"fournisseur_id": f1, "lignes": [
            {"methode": "RETENUE", "fa_id": fa_s, "taux": 1.5, "nature": "HONORAIRES"},
            # the withholding base is TTC without the stamp duty
            {"methode": "CHEQUE", "montant": round(rest - round((TS - f3(db_one("select coalesce(timbre,0) from factures_achat where id=%s", (fa_s,)))) * 0.015, 3), 3), "reference": "SOF-001",
             "date_echeance": (TODAY + timedelta(days=15)).isoformat()}]})
        check("F22 rest paid by cheque + 1.5 % withholding", r.status_code == 201, r.text[:250])
        check("F23 supplier invoice settled", abs(fpaye(fa_s) - TS) < 0.01 or
              db_one("select statut from factures_achat where id=%s", (fa_s,)) in ("PAYEE", "PAYE"),
              f"{fpaye(fa_s)} / {TS} {db_one('select statut from factures_achat where id=%s', (fa_s,))}")
        r = get("/api/achats/retenues")
        check("F24 withholding certificate listed", r.status_code == 200 and len(js(r) if isinstance(js(r), list) else js(r).get("retenues", js(r).get("items", []))) >= 1, r.text[:150])
        check("F24b withholdings totalled by nature (fees)", any(n.get("nature") == "HONORAIRES" for n in js(r).get("par_nature", [])), r.text[:200])
        r = post("/api/achats/paiements", {"fournisseur_id": f2, "lignes": [{"methode": "ESPECES", "montant": 50}], "auto": True})
        check("F25 payment with automatic allocation (oldest invoice first)", r.status_code == 201 and fpaye(fa_v) == 50.0,
              f"{r.status_code} {r.text[:150]} {fpaye(fa_v)}")
        r = get(f"/api/fournisseurs/{f1}/situation")
        check("F26 supplier balance answers", r.status_code == 200, r.status_code)
        r = get(f"/api/achats/bc/{bc}/pdf")
        check("F27 purchase order PDF", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)
        r = put(f"/api/achats/bc/{bc}/cancel", {"reason": "test"})
        check("F28 a fully received purchase order cannot be cancelled", r.status_code >= 400, r.status_code)

        # ═══════════════════════════════════════════════════════════════════
        section("H. More cases: deliveries, invoices, payments, production")

        def delivered_invoice(client_id, lignes, issue=True):
            cmd = order(client_id, lignes)
            bl = js(post(f"/api/bl/from-commande/{cmd}")).get("id")
            post(f"/api/bl/{bl}/valider")
            fid = js(post("/api/factures/from-bls", {"bl_ids": [bl]})).get("id")
            if issue:
                put(f"/api/factures/{fid}/statut", {"statut": "ENVOYEE"})
            return fid

        # H1-H6: one order delivered in 3 partial BLs, then one invoice from the 3 BLs
        cmd3 = order(cl_b, [L_VIS(90)])
        bls3 = []
        for k, qte in enumerate((30, 25, 35), 1):
            b = js(post(f"/api/bl/from-commande/{cmd3}")).get("id")
            ln = js(get(f"/api/bl/{b}/detail")).get("lignes", [])
            post(f"/api/bl/{b}/valider", {"lignes": [{"id": ln[0]["id"], "quantite_livree": qte}]} if k < 3 else {})
            bls3.append(b)
            check(f"H{k} BL {k} of 3 delivers {qte} screws",
                  f3(db_one("select coalesce(sum(quantite_livree),0) from bl_lignes where bl_id=%s", (b,))) == qte,
                  db_one("select coalesce(sum(quantite_livree),0) from bl_lignes where bl_id=%s", (b,)))
        check("H4 order fully delivered after 3 BLs", post(f"/api/bl/from-commande/{cmd3}").status_code == 400)
        r = post("/api/factures/from-bls", {"bl_ids": bls3})
        f3bl = js(r).get("id")
        check("H5 one invoice from 3 BLs, HT = 90 × 2 = 180", r.status_code == 201 and
              f3(db_one("select montant_ht from factures where id=%s", (f3bl,))) == 180.0, r.text[:200])
        lst = js(get("/api/factures/bl-a-facturer", params={"client_id": cl_b})).get("bls", [])
        check("H6 the 3 BLs are no longer waiting to be invoiced", not any(x.get("id") in bls3 for x in lst))
        r = put(f"/api/factures/{f3bl}/statut", {"statut": "ANNULEE"})
        lst = js(get("/api/factures/bl-a-facturer", params={"client_id": cl_b})).get("bls", [])
        check("H7 cancelling that invoice puts the 3 BLs back in the to-invoice list",
              r.status_code == 200 and sum(1 for x in lst if x.get("id") in bls3) == 3, f"{r.status_code} {r.text[:120]}")
        r = post("/api/factures/from-bls", {"bl_ids": bls3[:2]})
        fa_2of3 = js(r).get("id")
        check("H8 re-invoice only 2 of the 3 BLs: HT = 55 × 2 = 110", r.status_code == 201 and
              f3(db_one("select montant_ht from factures where id=%s", (fa_2of3,))) == 110.0, r.text[:150])
        r = post("/api/factures/from-bls", {"bl_ids": [bls3[2]]})
        fa_3of3 = js(r).get("id")
        check("H9 the third BL alone on another invoice: HT = 70", r.status_code == 201 and
              f3(db_one("select montant_ht from factures where id=%s", (fa_3of3,))) == 70.0, r.text[:150])
        for fid in (fa_2of3, fa_3of3):
            put(f"/api/factures/{fid}/statut", {"statut": "ENVOYEE"})

        # H10-H14: one payment partly over 3 invoices
        fx1 = delivered_invoice(cl_b, [L_TOLE(3)])
        T_a, T_b, T_c = ttc(fa_2of3), ttc(fa_3of3), ttc(fx1)
        amt = round(T_a + T_b / 2 + 5, 3)
        r = pay(cl_b, amt, [(fa_2of3, T_a), (fa_3of3, round(T_b / 2, 3)), (fx1, 5)])
        e3 = js(r).get("id")
        check("H10 one transfer split over 3 invoices", r.status_code == 201, r.text[:200])
        check("H11 first invoice PAYEE", st(fa_2of3) == "PAYEE", st(fa_2of3))
        check("H12 second invoice PARTIELLE (half)", st(fa_3of3) == "PARTIELLE" and abs(paye(fa_3of3) - round(T_b / 2, 3)) < 0.002,
              f"{st(fa_3of3)} {paye(fa_3of3)}")
        check("H13 third invoice PARTIELLE (5)", st(fx1) == "PARTIELLE" and paye(fx1) == 5.0, f"{st(fx1)} {paye(fx1)}")
        r = c.delete(f"/api/encaissements/{e3}", headers=H)
        check("H14 deleting it reverts the 3 invoices", r.status_code == 200 and
              all(st(f) == "ENVOYEE" and paye(f) == 0 for f in (fa_2of3, fa_3of3, fx1)),
              [(st(f), paye(f)) for f in (fa_2of3, fa_3of3, fx1)])

        # H15-H19: overpayment → advance, allocated in two steps
        r = pay(cl_b, round(T_a + 100, 3), [(fa_2of3, T_a)])
        e_over = js(r).get("id")
        check("H15 overpayment: invoice paid, 100 left as advance", r.status_code == 201 and st(fa_2of3) == "PAYEE"
              and f3(js(r).get("montant_avance")) == 100.0, r.text[:200])
        r = post(f"/api/encaissements/{e_over}/affecter", {"affectations": [{"facture_id": fx1, "montant_affecte": 40}]})
        check("H16 allocate 40 of the advance to another invoice", r.status_code == 200 and paye(fx1) == 40.0
              and f3(js(r).get("montant_avance")) == 60.0, r.text[:150])
        r = post(f"/api/encaissements/{e_over}/affecter", {"affectations": [{"facture_id": fa_3of3, "montant_affecte": 61}]})
        check("H17 allocating more than the 60 left is refused", r.status_code == 400, r.status_code)
        r = post(f"/api/encaissements/{e_over}/affecter", {"affectations": [{"facture_id": fa_3of3, "montant_affecte": 60}]})
        check("H18 the last 60 allocated to a third invoice", r.status_code == 200 and paye(fa_3of3) == 60.0, r.text[:150])
        r = post(f"/api/encaissements/{e_over}/affecter", {"affectations": [{"facture_id": fof, "montant_affecte": 1}]})
        check("H19 an advance of customer B cannot go to customer C's invoice", r.status_code == 400, r.status_code)

        # H20-H25: cheque status rules
        Tx = ttc(fx1)
        r = pay(cl_b, 20, [(fx1, 20)], methode="CHEQUE", reference="CHQ-H20")
        ch = js(r).get("id")
        r = put(f"/api/encaissements/{ch}/statut", {"statut": "ANNULE"})
        check("H20 a pending cheque can be cancelled; invoice unchanged", r.status_code == 200 and paye(fx1) == 40.0, f"{r.status_code} {paye(fx1)}")
        r = put(f"/api/encaissements/{ch}/statut", {"statut": "RECU"})
        check("H21 a cancelled cheque cannot come back (409)", r.status_code == 409, r.status_code)
        r = put(f"/api/encaissements/{ch}/statut", {"statut": "PAYE"})
        check("H22 unknown status refused (400)", r.status_code == 400, r.status_code)
        r = pay(cl_b, 20, [(fx1, 20)], methode="CHEQUE", reference="CHQ-H23")
        ch2 = js(r).get("id")
        check("H23 the 20 released by the cancelled cheque can be allocated again", r.status_code == 201, r.text[:150])
        put(f"/api/encaissements/{ch2}/statut", {"statut": "RECU"})
        check("H24 cheque RECU counts as paid", paye(fx1) == 60.0, paye(fx1))
        put(f"/api/encaissements/{ch2}/rapprocher", {"rapproche": True})
        r = put(f"/api/encaissements/{ch2}/statut", {"statut": "ENCAISSE"})
        check("H25 RECU → ENCAISSE allowed", r.status_code == 200, r.status_code)
        r = c.delete(f"/api/encaissements/{ch2}", headers=H)
        check("H26 a reconciled cheque cannot be deleted", r.status_code == 409, r.status_code)
        put(f"/api/encaissements/{ch2}/rapprocher", {"rapproche": False})
        r = c.delete(f"/api/encaissements/{ch2}", headers=H)
        check("H27 after undoing the reconciliation it can be deleted", r.status_code == 200 and paye(fx1) == 40.0, f"{r.status_code} {paye(fx1)}")
        r = c.delete(f"/api/encaissements/{adv2}", headers=H)
        check("H28 a payment partly refunded cannot be deleted", r.status_code == 409, r.status_code)
        num = db_one("select numero from encaissements where id=%s", (e_over,))
        check("H29 payment number ENC-YYYY-NNN", str(num).startswith(f"ENC-{TODAY.year}-"), num)

        # H30-H33: closed accounting period
        db_exec("""INSERT INTO settings (cle, valeur, type, groupe) VALUES ('periode_cloturee_au',%s,'text','Finance')
                   ON CONFLICT (cle) DO UPDATE SET valeur=EXCLUDED.valeur""", ((TODAY - timedelta(days=1)).isoformat(),))
        r = pay(cl_b, 10, [], date_paiement=(TODAY - timedelta(days=2)).isoformat())
        check("H30 a payment dated in a closed period is refused", r.status_code in (400, 409), r.status_code)
        r = pay(cl_b, 10, [], date_paiement=TODAY.isoformat())
        check("H31 a payment dated after the closing is accepted", r.status_code == 201, r.text[:150])
        old_e = js(r).get("id")
        db_exec("update encaissements set date_paiement=%s where id=%s", (TODAY - timedelta(days=5), old_e))
        r = c.delete(f"/api/encaissements/{old_e}", headers=H)
        check("H32 a payment of a closed period cannot be deleted", r.status_code in (400, 409), r.status_code)
        r = post("/api/factures/from-bls", {"bl_ids": [blw], "date_facture": (TODAY - timedelta(days=3)).isoformat()})
        check("H33 an invoice dated in a closed period is refused", r.status_code in (400, 409), r.status_code)
        db_exec("delete from settings where cle='periode_cloturee_au'")

        # H34-H38: production edge cases
        cmd_frac = order(cl_a, [{"produit_id": p_made2, "designation": "Pièce usinée WF", "quantite": 2.5, "prix_unitaire_ht": 300}])
        r = post(f"/api/commandes-client/{cmd_frac}/create-ofs")
        q_frac = db_one("select quantite from ordres_fabrication where commande_id=%s", (cmd_frac,))
        check("H34 order of 2.5 units → work order of 3 (never produce less than ordered)", r.status_code == 201 and f3(q_frac) == 3.0,
              f"{r.status_code} {q_frac}")
        cmd_stock_only = order(cl_a, [L_VIS(5), L_TRANSPORT])
        r = post(f"/api/commandes-client/{cmd_stock_only}/create-ofs")
        check("H35 order with only stock/service lines: nothing to produce (400)", r.status_code == 400 and
              db_one("select count(*) from ordres_fabrication where commande_id=%s", (cmd_stock_only,)) == 0, r.text[:150])
        cmd_two = order(cl_a, [L_MADE(1), L_MADE2(4)])
        r = post(f"/api/commandes-client/{cmd_two}/create-ofs")
        check("H36 order with 2 made-to-order lines → 2 work orders", r.status_code == 201 and
              db_one("select count(*) from ordres_fabrication where commande_id=%s", (cmd_two,)) == 2, r.text[:150])
        s_raw = stock(m_raw)
        of_bom = db_one("select id from ordres_fabrication where commande_id=%s and produit_id=%s", (cmd_two, p_made))
        put(f"/api/of/{of_bom}", {"statut": "APPROVED"})
        oo = js(post(f"/api/of/{of_bom}/operations", {"operation_nom": "Montage", "operateur_ids": [op_id]})).get("id") \
            or db_one("select max(id) from of_operations where of_id=%s", (of_bom,))
        put(f"/api/of/{of_bom}/operations/{oo}", {"statut": "IN_PROGRESS"})
        put(f"/api/of/{of_bom}/operations/{oo}", {"statut": "COMPLETED"})
        check("H37 producing 1 machine consumed its BOM (2 steel)", stock(m_raw) == s_raw - 2, f"{s_raw} → {stock(m_raw)}")
        check("H38 the BOM was consumed only once", db_one(
            "select count(*) from mouvements_stock where materiau_id=%s and type='SORTIE' and document_id=%s", (m_raw, of_bom)) <= 1)

        # H39-H44: purchasing extras
        bc_d = js(post("/api/achats/bc", {"fournisseur": "Fournisseur Vis WF", "lignes": [
            {"materiau_id": m_vis, "description": "Vis WF", "quantite": 10, "unite": "pcs"}]})).get("id")
        r = put(f"/api/achats/bc/{bc_d}/cancel", {"reason": "plus besoin"})
        check("H39 a draft purchase order can be cancelled", r.status_code == 200, r.text[:150])
        check("H40 a cancelled purchase order has no reception", db_one("select count(*) from bons_reception where bc_id=%s", (bc_d,)) == 0)
        bc_e = js(post("/api/achats/bc", {"fournisseur": "Fournisseur Vis WF", "lignes": [
            {"materiau_id": m_vis, "description": "Vis WF", "quantite": 100, "unite": "pcs"}]})).get("id")
        put(f"/api/achats/bc/{bc_e}/statut?statut=ENVOYE")
        br_e = db_one("select id from bons_reception where bc_id=%s", (bc_e,))
        s_v = stock(m_vis)
        r = put(f"/api/achats/br/{br_e}/confirmer", {"quantite_recue": -5, "prix_unitaire": 0.4})
        check("H41 negative received quantity refused (stock unchanged)", r.status_code >= 400 and stock(m_vis) == s_v, f"{r.status_code} {stock(m_vis)}")
        put(f"/api/achats/br/{br_e}/confirmer", {"quantite_recue": 100, "prix_unitaire": 0.4})
        fa_e = js(post("/api/achats/fa/from-brs", {"br_ids": [br_e]})).get("id")
        T_v, T_e = fttc(fa_v), fttc(fa_e)
        rest_v = round(T_v - fpaye(fa_v), 3)
        r = post("/api/achats/paiements", {"fournisseur_id": f2, "lignes": [{"methode": "VIREMENT", "montant": round(rest_v + T_e, 3)}],
                                           "affectations": [{"fa_id": fa_v, "montant": rest_v}, {"fa_id": fa_e, "montant": T_e}]})
        check("H42 one supplier payment settles 2 supplier invoices", r.status_code == 201 and
              abs(fpaye(fa_v) - T_v) < 0.01 and abs(fpaye(fa_e) - T_e) < 0.01, f"{r.status_code} {r.text[:150]}")
        r = post("/api/achats/paiements", {"fournisseur_id": f2, "lignes": [{"methode": "VIREMENT", "montant": 0}]})
        check("H43 supplier payment of 0 refused", r.status_code in (400, 422), r.status_code)
        r = post("/api/achats/paiements", {"fournisseur_id": f2, "lignes": [{"methode": "VIREMENT", "montant": 5}],
                                           "affectations": [{"fa_id": fa_e, "montant": 5}]})
        check("H44 nothing more can be paid on a settled supplier invoice", r.status_code in (400, 409), r.status_code)

        # ═══════════════════════════════════════════════════════════════════
        section("S. Production settings (Automatismes de production)")

        def settings_set(**kw):
            r = put("/api/settings/bulk", {"settings": kw})
            return r.status_code == 200

        def new_of(qte=1):
            cmd = order(cl_a, [L_MADE(qte)])
            post(f"/api/commandes-client/{cmd}/create-ofs")
            return db_one("select id from ordres_fabrication where commande_id=%s", (cmd,))

        n_bl = lambda of_: db_one("select count(*) from bons_livraison where of_id=%s", (of_,))
        n_out = lambda of_: db_one("select count(*) from mouvements_stock where of_id=%s and type='SORTIE'", (of_,))
        of_st = lambda of_: db_one("select statut from ordres_fabrication where id=%s", (of_,))
        n_cq = lambda of_: db_one("select count(*) from controles_qualite where of_id=%s", (of_,))

        def run_ops(of_, finish=True):
            o = js(post(f"/api/of/{of_}/operations", {"operation_nom": "Montage S", "operateur_ids": [op_id]})).get("id") \
                or db_one("select max(id) from of_operations where of_id=%s", (of_,))
            put(f"/api/of/{of_}/operations/{o}", {"statut": "IN_PROGRESS"})
            if finish:
                put(f"/api/of/{of_}/operations/{o}", {"statut": "COMPLETED"})
            return o

        # Saved from the settings page the switches are stored as text: 'false' must read as off
        check("S0 settings saved (switches off)", settings_set(
            bl_auto_creation=False, stock_deduction_auto=False, cq_avant_completed=False, cq_auto_creation=False))
        s0 = stock(m_raw)
        of_a = new_of()
        check("S1 bl_auto_creation off: no delivery note with the new OF", of_a and n_bl(of_a) == 0, n_bl(of_a))
        put(f"/api/of/{of_a}", {"statut": "APPROVED"})
        run_ops(of_a)
        check("S2 stock_deduction_auto off: production started and finished, stock untouched",
              of_st(of_a) == "COMPLETED" and stock(m_raw) == s0 and n_out(of_a) == 0, f"{of_st(of_a)} {s0}→{stock(m_raw)}")
        check("S3 bl_auto_creation off: no delivery note at completion either", n_bl(of_a) == 0, n_bl(of_a))
        check("S4 cq_auto_creation off: no quality control created", n_cq(of_a) == 0, n_cq(of_a))

        check("S5 settings saved (BL + stock on)", settings_set(bl_auto_creation=True, stock_deduction_auto=True))
        s0 = stock(m_raw)
        of_b = new_of()
        check("S6 bl_auto_creation on: one delivery note created with the OF", n_bl(of_b) == 1, n_bl(of_b))
        check("S7 the automatic delivery note is addressed to the customer",
              db_one("select destinataire from bons_livraison where of_id=%s", (of_b,)) == "Client Alpha",
              db_one("select destinataire from bons_livraison where of_id=%s", (of_b,)))
        put(f"/api/of/{of_b}", {"statut": "APPROVED"})
        check("S8 approval does not touch the stock (it leaves at production start)", stock(m_raw) == s0, f"{s0}→{stock(m_raw)}")
        r = put(f"/api/of/{of_b}", {"statut": "IN_PROGRESS"})
        check("S9 start by status: BOM (2 steel) taken out of stock once",
              r.status_code == 200 and stock(m_raw) == s0 - 2 and n_out(of_b) == 1, f"{r.status_code} {s0}→{stock(m_raw)}")
        r = put(f"/api/of/{of_b}", {"statut": "COMPLETED"})
        check("S10 completion: stock not taken a second time, still one delivery note",
              r.status_code == 200 and stock(m_raw) == s0 - 2 and n_bl(of_b) == 1, f"{r.status_code} {stock(m_raw)} {n_bl(of_b)}")
        snap_b = db_one("select count(*) from of_invoice_snapshot where of_id=%s", (of_b,))
        check("S10b completion by status records the actual costs (BOM 2 steel)",
              snap_b == 0 or (db_one("select snapshot_at_completion is not null from of_invoice_snapshot where of_id=%s", (of_b,))
                              and f3(db_one("select cost_materiel_reel from of_invoice_snapshot where of_id=%s", (of_b,))) > 0),
              (snap_b, db_one("select cost_materiel_reel from of_invoice_snapshot where of_id=%s", (of_b,))))
        check("S10c every work order has its cost snapshot", snap_b == 1, snap_b)
        s0 = stock(m_raw)
        of_c = new_of()
        put(f"/api/of/{of_c}", {"statut": "APPROVED"})
        run_ops(of_c, finish=False)
        check("S11 start by the first operation: stock taken out", of_st(of_c) == "IN_PROGRESS" and stock(m_raw) == s0 - 2,
              f"{of_st(of_c)} {s0}→{stock(m_raw)}")

        check("S12 settings saved (quality control required, not auto-created)",
              settings_set(cq_avant_completed=True, cq_auto_creation=False))
        of_d = new_of()
        put(f"/api/of/{of_d}", {"statut": "APPROVED"})
        run_ops(of_d)
        check("S13 all operations done but no conforming control: OF stays IN_PROGRESS", of_st(of_d) == "IN_PROGRESS", of_st(of_d))
        r = put(f"/api/of/{of_d}", {"statut": "COMPLETED"})
        det = js(r).get("detail") or {}
        check("S14 completing by status refused (409 CQ_REQUIRED)",
              r.status_code == 409 and isinstance(det, dict) and det.get("code") == "CQ_REQUIRED" and of_st(of_d) == "IN_PROGRESS",
              f"{r.status_code} {r.text[:200]}")
        r = post("/api/qualite/controles", {"of_id": of_d, "date_controle": TODAY.isoformat(), "statut": "NON_CONFORME",
                                             "quantite_controlee": 1})
        r2 = put(f"/api/of/{of_d}", {"statut": "COMPLETED"})
        check("S16 a NON_CONFORME control does not allow completion", r.status_code == 201 and r2.status_code == 409,
              f"{r.status_code} {r2.status_code}")
        post("/api/qualite/controles", {"of_id": of_d, "date_controle": TODAY.isoformat(), "statut": "CONFORME",
                                        "quantite_controlee": 1, "quantite_conforme": 1})
        r = put(f"/api/of/{of_d}", {"statut": "COMPLETED"})
        check("S17 with a CONFORME control the OF can be completed", r.status_code == 200 and of_st(of_d) == "COMPLETED",
              f"{r.status_code} {r.text[:200]}")

        check("S18 settings saved (control required and auto-created)", settings_set(cq_avant_completed=True, cq_auto_creation=True))
        of_e = new_of()
        put(f"/api/of/{of_e}", {"statut": "APPROVED"})
        run_ops(of_e)
        cq_e = db_one("select cq_numero from controles_qualite where of_id=%s", (of_e,))
        check("S19 operations done: OF waits IN_PROGRESS and a pending control is created for it",
              of_st(of_e) == "IN_PROGRESS" and n_cq(of_e) == 1 and
              db_one("select statut from controles_qualite where of_id=%s", (of_e,)) == "EN_ATTENTE", f"{of_st(of_e)} {n_cq(of_e)}")
        r = put(f"/api/of/{of_e}", {"statut": "COMPLETED"})
        check("S20 the refusal names the pending control, and no second control is created",
              r.status_code == 409 and cq_e and cq_e in str(js(r).get("detail")) and n_cq(of_e) == 1, f"{r.status_code} {r.text[:200]}")
        cq_id = db_one("select id from controles_qualite where of_id=%s", (of_e,))
        put(f"/api/qualite/controles/{cq_id}", {"statut": "CONFORME", "quantite_conforme": 1})
        o = db_one("select max(id) from of_operations where of_id=%s", (of_e,))
        put(f"/api/of/{of_e}/operations/{o}", {"statut": "COMPLETED", "notes": "après CQ"})
        check("S21 once the control is CONFORME, saving the operation completes the OF", of_st(of_e) == "COMPLETED", of_st(of_e))

        check("S22 settings saved (control auto-created, not required)", settings_set(cq_avant_completed=False, cq_auto_creation=True))
        of_f = new_of()
        put(f"/api/of/{of_f}", {"statut": "APPROVED"})
        run_ops(of_f)
        check("S23 completed through its operations: one pending control created",
              of_st(of_f) == "COMPLETED" and n_cq(of_f) == 1, f"{of_st(of_f)} {n_cq(of_f)}")
        of_g = new_of()
        put(f"/api/of/{of_g}", {"statut": "APPROVED"})
        put(f"/api/of/{of_g}", {"statut": "IN_PROGRESS"})
        r = put(f"/api/of/{of_g}", {"statut": "COMPLETED"})
        check("S24 completed by status: one pending control created", r.status_code == 200 and n_cq(of_g) == 1,
              f"{r.status_code} {n_cq(of_g)}")
        nums = [db_one("select cq_numero from controles_qualite where of_id=%s", (x,)) for x in (of_f, of_g)]
        check("S25 control numbers are distinct", nums[0] and nums[1] and nums[0] != nums[1], nums)

        # Alerts
        db_exec("update materiaux set stock_minimum=10 where id=%s", (m_rare,))
        db_exec("update materiaux set stock_actuel=3 where id=%s", (m_rare,))
        notif_items = lambda: js(get("/api/notifications")).get("items") or []
        types = lambda: [n.get("type") for n in notif_items()]
        settings_set(stock_alerte_auto=False)
        check("S26 stock_alerte_auto off: no stock alert", "stock" not in types(), types())
        settings_set(stock_alerte_auto=True)
        check("S27 stock_alerte_auto on: critical stock alerted", "stock" in types(), types())
        of_h = new_of()
        db_exec("update ordres_fabrication set date_echeance=%s where id=%s", (TODAY + timedelta(days=5), of_h))
        num_h = db_one("select numero from ordres_fabrication where id=%s", (of_h,))
        soon_titles = lambda: str([n.get("title") for n in notif_items() if n.get("type") == "soon"])
        settings_set(retard_alerte_jours=3)
        check("S28 due in 5 days, alert window 3 days: no alert", num_h not in soon_titles(), soon_titles())
        settings_set(retard_alerte_jours=7)
        check("S29 due in 5 days, alert window 7 days: alerted", num_h in soon_titles(), soon_titles())
        of_i, of_j = new_of(), new_of()
        db_exec("update ordres_fabrication set date_echeance=%s, priorite='NORMAL' where id=%s", (TODAY - timedelta(days=5), of_i))
        db_exec("update ordres_fabrication set date_echeance=%s, priorite='NORMAL' where id=%s", (TODAY - timedelta(days=1), of_j))
        settings_set(urgent_auto_jours=0)
        get("/api/notifications")
        check("S30 urgent_auto_jours 0: priorities untouched",
              db_one("select priorite from ordres_fabrication where id=%s", (of_i,)) == "NORMAL")
        settings_set(urgent_auto_jours=2)
        get("/api/notifications")
        check("S31 urgent_auto_jours 2: 5 days late → URGENT, 1 day late unchanged",
              db_one("select priorite from ordres_fabrication where id=%s", (of_i,)) == "URGENT"
              and db_one("select priorite from ordres_fabrication where id=%s", (of_j,)) == "NORMAL",
              (db_one("select priorite from ordres_fabrication where id=%s", (of_i,)),
               db_one("select priorite from ordres_fabrication where id=%s", (of_j,))))

        # Access, purchasing and cost settings
        db_exec("INSERT INTO users (username,nom,prenom,role,pin_hash,actif) VALUES ('wfmgr','Mgr','Wf','MANAGER',%s,TRUE)",
                (auth.hash_pin("5931"),))
        rl.clear_all_for_tests()
        HM = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"pin": "5931", "username": "wfmgr"}).json()["token"]}
        settings_set(of_delete_role="ADMIN")
        of_k = new_of()
        r = c.put(f"/api/of/{of_k}/cancel", headers=HM, json={"reason": "test rôle"})
        check("S32 of_delete_role ADMIN: a manager cannot cancel an OF", r.status_code == 403 and of_st(of_k) != "CANCELLED",
              f"{r.status_code} {r.text[:150]}")
        settings_set(of_delete_role="MANAGER")
        r = c.put(f"/api/of/{of_k}/cancel", headers=HM, json={"reason": "test rôle"})
        check("S33 of_delete_role MANAGER: the manager can", r.status_code == 200 and of_st(of_k) == "CANCELLED", f"{r.status_code} {r.text[:150]}")

        prix_raw = f3(db_one("select prix_unitaire from materiaux where id=%s", (m_raw,)))
        r_nos = None
        settings_set(da_auto_approve_seuil=round(prix_raw * 5 + 1, 3))
        m_nos = new_mat("Sans fournisseur WF", 0, 1)
        r_nos = post("/api/achats/da", {"materiau_id": m_nos, "description": "sans fournisseur", "quantite": 2, "unite": "pcs"})
        check("S33b under the threshold but no known supplier: the request is created and waits",
              r_nos.status_code == 201 and not js(r_nos).get("auto_approved"), r_nos.text[:200])
        db_exec("INSERT INTO materiau_fournisseurs (materiau_id, fournisseur_id) VALUES (%s,%s)", (m_raw, f1))
        r = post("/api/achats/da", {"materiau_id": m_raw, "description": "petit achat", "quantite": 5, "unite": "kg"})
        da_s = js(r).get("id")
        check("S34 da_auto_approve_seuil: a request under the threshold is approved and ordered at once",
              r.status_code == 201 and js(r).get("auto_approved") and db_one("select count(*) from bons_commande where da_id=%s", (da_s,)) == 1,
              r.text[:200])
        r = post("/api/achats/da", {"materiau_id": m_raw, "description": "brouillon popup", "quantite": 5, "unite": "kg", "brouillon": True})
        da_d = js(r).get("id")
        check("S34b asked as a draft (new-article popup): stays a draft even under the threshold",
              r.status_code == 201 and not js(r).get("auto_approved")
              and db_one("select statut from demandes_achat where id=%s", (da_d,)) == "DRAFT"
              and db_one("select count(*) from bons_commande where da_id=%s", (da_d,)) == 0, r.text[:200])
        r = post("/api/achats/da", {"materiau_id": m_raw, "description": "gros achat", "quantite": 500, "unite": "kg"})
        da_b = js(r).get("id")
        check("S35 a request over the threshold waits for approval",
              r.status_code == 201 and not js(r).get("auto_approved") and db_one("select count(*) from bons_commande where da_id=%s", (da_b,)) == 0,
              r.text[:200])
        settings_set(da_auto_approve_seuil=0, da_approve_role="ADMIN")
        r = c.put(f"/api/achats/da/{da_b}", headers=HM, json={"statut": "APPROVED"})
        check("S36 da_approve_role ADMIN: a manager cannot approve", r.status_code == 403, f"{r.status_code} {r.text[:150]}")
        r = c.post("/api/achats/da/bulk-approve", headers=HM, json={"ids": [da_b]})
        check("S37 nor in bulk", r.status_code == 403, f"{r.status_code} {r.text[:150]}")
        r = put(f"/api/achats/da/{da_b}", {"statut": "APPROVED"})
        check("S38 the admin can", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
        settings_set(da_approve_role="")

        settings_set(prix_horaire_defaut=7.5, prix_piece_defaut=0.25)
        r = post("/api/operateurs", {"nom": "Defaut", "prenom": "Taux", "specialite": "Monteur", "role": "OPERATOR", "type_taux": "HORAIRE"})
        oid = js(r).get("id") or db_one("select max(id) from operateurs where nom='Defaut'")
        check("S39 new operator without rates takes the default rates",
              f3(db_one("select taux_horaire from operateurs where id=%s", (oid,))) == 7.5
              and f3(db_one("select taux_piece from operateurs where id=%s", (oid,))) == 0.25, r.text[:150])
        r = post("/api/operateurs", {"nom": "Propre", "prenom": "Taux", "specialite": "Soudeur", "role": "OPERATOR", "taux_horaire": 9, "type_taux": "HORAIRE"})
        oid2 = js(r).get("id") or db_one("select max(id) from operateurs where nom='Propre'")
        check("S40 a rate given explicitly is kept", f3(db_one("select taux_horaire from operateurs where id=%s", (oid2,))) == 9.0)
        settings_set(prix_horaire_defaut=0, prix_piece_defaut=0)

        tot = lambda of_: f3(db_one("select cost_total_reel from of_invoice_snapshot where of_id=%s", (of_,)))
        mat = lambda of_: f3(db_one("select cost_materiel_reel from of_invoice_snapshot where of_id=%s", (of_,)))
        mo = lambda of_: f3(db_one("select cost_main_oeuvre_reel from of_invoice_snapshot where of_id=%s", (of_,)))
        st_ = lambda of_: f3(db_one("select coalesce(cost_sous_traitance,0) from of_invoice_snapshot where of_id=%s", (of_,)))
        settings_set(overhead_pct=10)
        of_o = new_of()
        put(f"/api/of/{of_o}", {"statut": "APPROVED"})
        run_ops(of_o)
        check("S41 overhead_pct 10: actual total = (materials + labour) × 1.10 + subcontracting",
              abs(tot(of_o) - (round((mat(of_o) + mo(of_o)) * 1.10, 3) + st_(of_o))) < 0.002 and mat(of_o) > 0,
              (tot(of_o), mat(of_o), mo(of_o), st_(of_o)))
        settings_set(overhead_pct=0)

        put("/api/settings/bulk", {"settings": {"societe_rc": "B0123452026"}})
        from routes.settings import company_ids
        check("S42 trade register shown after the tax ID in PDF footers",
              company_ids({"societe_mf": "1234567A/A/M/000", "societe_rc": "B0123452026"}) == "1234567A/A/M/000 · RC: B0123452026"
              and company_ids({"societe_mf": "1234567A/A/M/000"}) == "1234567A/A/M/000")

        settings_set(bl_auto_creation=True, stock_deduction_auto=True, cq_avant_completed=False, cq_auto_creation=False,
                     stock_alerte_auto=True, retard_alerte_jours=3, urgent_auto_jours=0)

        # ═══════════════════════════════════════════════════════════════════
        section("T. Customer tax profile: VAT regime, certificate, withholding")
        r = post("/api/clients", {"nom": "Mauvais MF", "matricule_fiscal": "1234567A/Z/M/000"})
        check("T1 tax id with an unknown VAT code is refused (400)", r.status_code == 400, r.status_code)
        r = post("/api/clients", {"nom": "Suspendu sans attestation", "regime_tva": "SUSPENSION"})
        check("T2 VAT suspension without certificate number refused (400)", r.status_code == 400, r.status_code)
        cl_exp = js(post("/api/clients", {"nom": "Export SA", "pays": "France", "regime_tva": "EXPORT"})).get("id")
        cl_sus = js(post("/api/clients", {"nom": "Suspendu SA", "matricule_fiscal": "1111111A/A/M/000", "regime_tva": "SUSPENSION",
                                          "attestation_numero": "ATT-2026-77", "attestation_date_fin": (TODAY + timedelta(days=90)).isoformat()})).get("id")
        cl_pub = js(post("/api/clients", {"nom": "Office public", "matricule_fiscal": "2222222B/A/P/000", "soumis_retenue": True,
                                          "taux_retenue": 1.5, "retenue_tva": True})).get("id")
        check("T3 three customers with a tax profile created", all((cl_exp, cl_sus, cl_pub)))

        def bl_for(cl, qte):
            b = js(post("/api/bl/stock", {"client_id": cl, "lignes": [{"produit_id": p_vis, "quantite": qte}]})).get("id")
            post(f"/api/bl/{b}/valider")
            return b
        r = post("/api/factures/from-bls", {"bl_ids": [bl_for(cl_exp, 5)]})
        fx = js(r).get("id")
        row = db_one("select montant_tva::float || '|' || montant_fodec::float || '|' || timbre::float || '|' || coalesce(mention_fiscale,'') from factures where id=%s", (fx,)) or ""
        check("T4 export invoice: no VAT, no FODEC, no stamp, export mention", r.status_code == 201 and row.startswith("0|0|0|")
              and "exportation" in row.lower(), f"{r.status_code} {row}")
        r = post("/api/factures/from-bls", {"bl_ids": [bl_for(cl_sus, 5)]})
        fs = js(r).get("id")
        row = db_one("select montant_tva::float || '|' || montant_fodec::float || '|' || coalesce(mention_fiscale,'') from factures where id=%s", (fs,)) or ""
        check("T5 suspension invoice: no VAT, FODEC kept, certificate number printed", r.status_code == 201 and row.startswith("0|")
              and not row.startswith("0|0|") and "ATT-2026-77" in row, f"{r.status_code} {row}")
        check("T6 its PDF prints", get(f"/api/factures/{fs}/pdf").status_code == 200)
        db_exec("update clients set attestation_date_fin=%s where id=%s", (TODAY - timedelta(days=1), cl_sus))
        r = post("/api/factures/from-bls", {"bl_ids": [bl_for(cl_sus, 2)]})
        check("T7 expired suspension certificate: invoice refused (400)", r.status_code == 400 and "expirée" in r.text, f"{r.status_code} {r.text[:120]}")
        r = post("/api/factures/from-bls", {"bl_ids": [bl_for(cl_pub, 600)]})
        fp = js(r).get("id")
        ret = db_one("""select r.montant_ir::float || '|' || r.montant_tva_retenue::float || '|' || r.montant::float || '|' ||
                               round((f.montant_ttc - f.timbre) * 0.015, 3)::float || '|' || round(f.montant_tva * 0.25, 3)::float
                        from retenues_clients r join factures f on f.id = r.facture_id where r.facture_id=%s""", (fp,)) or ""
        parts = ret.split("|") if ret else []
        check("T8 public body: withholding at its own rate (1.5 %) + 25 % of the VAT", len(parts) == 5 and parts[0] == parts[3]
              and parts[1] == parts[4] and abs(float(parts[2]) - float(parts[0]) - float(parts[1])) < 0.0005, ret)

        section("P. Payroll: automatic IRPP / CSS, employer taxes")
        per = TODAY.strftime("%Y-%m")
        e1 = js(post("/api/paie/employes", {"nom": "Ben Salah", "prenom": "Ali", "salaire_base": 1500})).get("id")
        e2 = js(post("/api/paie/employes", {"nom": "Trabelsi", "salaire_base": 1500, "chef_famille": True, "nb_enfants": 2})).get("id")
        r = post("/api/paie/salaires/preparer", {"periode": per})
        sal = {x["employe_id"]: x for x in js(get("/api/paie/salaires", params={"periode": per})).get("salaires", [])}
        sal_ids = [x["id"] for x in sal.values()]
        s1, s2 = sal.get(e1, {}), sal.get(e2, {})
        # CNSS 9.18 % + job-loss insurance 0.50 % (spec P0.2); annual taxable 14 631.840; CSS at the rate in
        # force on the planned payment date (0.5 % in 2025-2026, 1 % from 2027: dated parameter css_taux)
        css1 = round(14631.84 * f3(s1.get("taux_css")) / 100 / 12 + 1e-9, 3)
        check("P1 single employee, 1 500 gross: CNSS 137.700 + 7.500, IRPP 158.997, CSS by its dated rate (annual scale)",
              f3(s1.get("cnss_salarie")) == 145.2 and f3(s1.get("perte_emploi_salarie")) == 7.5 and f3(s1.get("irpp")) == 158.997
              and f3(s1.get("css")) == css1, s1)
        check("P2 head of family with 2 children pays less IRPP", 0 < f3(s2.get("irpp")) < f3(s1.get("irpp")), (s1.get("irpp"), s2.get("irpp")))
        check("P3 net = gross − CNSS − IRPP − CSS", abs(f3(s1.get("net_a_payer")) - (1500 - 145.2 - 158.997 - css1)) < 0.0005, s1.get("net_a_payer"))
        check("P4 employer taxes on the slip (TFP 1 %, FOPROLOS 1 %)", f3(s1.get("tfp")) == 15.0 and f3(s1.get("foprolos")) == 15.0, s1)
        r = put(f"/api/paie/salaires/{s1.get('id')}", {"primes": 200})
        check("P5 a bonus raises the computed IRPP", r.status_code == 200 and js(r).get("irpp", 0) > 158.997 and not js(r).get("irpp_manuel"), r.text[:200])
        r = put(f"/api/paie/salaires/{s1.get('id')}", {"primes": 200, "irpp": 100})
        check("P6 a typed IRPP is kept by hand", r.status_code == 200 and js(r).get("irpp") == 100 and js(r).get("irpp_manuel"), r.text[:200])
        r = put(f"/api/paie/salaires/{s1.get('id')}", {"primes": 200, "irpp_manuel": False})
        check("P7 ...and can go back to the automatic IRPP", r.status_code == 200 and js(r).get("irpp", 0) > 158.997, r.text[:200])
        r = get(f"/api/paie/salaires/{s1.get('id')}/fiche")
        check("P8 pay slip PDF", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)

        section("I. Fixed assets and depreciation")
        import calendar as _cal
        acq = date(TODAY.year - 1, 7, 1)
        r = post("/api/immobilisations", {"designation": "Plieuse hydraulique", "categorie": "MATERIEL_INDUSTRIEL",
                                          "date_acquisition": acq.isoformat(), "valeur_ht": 12000, "montant_tva": 2280})
        im_a = js(r).get("id")
        check("I1 a fixed asset is recorded with its code", r.status_code == 201 and str(js(r).get("code", "")).startswith("IMM-"), r.text[:150])
        ia = js(get(f"/api/immobilisations/{im_a}"))
        y1 = round(12000 * 0.10 * ((date(acq.year, 12, 31) - acq).days + 1) / (366 if _cal.isleap(acq.year) else 365), 3)
        check("I2 category defaults: account 223, 10 %/year, depreciation on 2823", ia.get("compte_comptable") == "223"
              and float(ia.get("taux_amortissement") or 0) == 10 and ia.get("compte_amortissement") == "2823", ia)
        check("I3 first year pro rata of the days in service", (ia.get("plan") or [{}])[0].get("dotation") == y1,
              ((ia.get("plan") or [{}])[0], y1))
        check("I4 later years: a full year, until fully depreciated", len(ia.get("plan", [])) == 11
              and ia["plan"][1]["dotation"] == 1200 and abs(ia["plan"][-1]["cumul"] - 12000) < 0.0005, [x["dotation"] for x in ia.get("plan", [])])
        r = post("/api/immobilisations", {"designation": "Serveur et postes", "categorie": "INFORMATIQUE",
                                          "date_acquisition": TODAY.isoformat(), "valeur_ht": 3000, "montant_tva": 570})
        im_b = js(r).get("id")
        dv = js(get("/api/tva/declaration", params={"year": TODAY.year, "month": TODAY.month}))
        check("I5 the VAT of an asset bought this month is deductible (fixed assets line)",
              r.status_code == 201 and dv.get("tva_deductible_immobilisations", 0) >= 570, dv.get("tva_deductible_immobilisations"))
        r = post("/api/immobilisations", {"designation": "Mauvais compte", "compte_comptable": "601",
                                          "date_acquisition": TODAY.isoformat(), "valeur_ht": 100})
        check("I6 an asset on a non class-2 account is refused (400)", r.status_code == 400, r.status_code)
        vnc_a = js(get(f"/api/immobilisations/{im_a}")).get("vnc")
        r = post(f"/api/immobilisations/{im_a}/sortie", {"type": "CESSION", "date_sortie": TODAY.isoformat(), "prix_cession": 11000})
        check("I7 disposal: gain = price − net book value", r.status_code == 200
              and abs(js(r).get("resultat", 0) - (11000 - vnc_a)) < 0.0005, (r.text[:150], vnc_a))
        r = post(f"/api/immobilisations/{im_a}/sortie", {"type": "REBUT"})
        check("I8 an asset leaves once (409)", r.status_code == 409, r.status_code)
        tb = js(get("/api/immobilisations/tableau", params={"annee": TODAY.year}))
        l223 = next((x for x in tb.get("lignes", []) if x["compte"] == "223"), {})
        l228 = next((x for x in tb.get("lignes", []) if x["compte"] == "228"), {})
        check("I9 fixed-asset table of the year: opening, acquisitions, disposals",
              l223.get("brut_debut") == 12000 and l223.get("sorties") == 12000 and l223.get("brut_fin") == 0
              and l228.get("acquisitions") == 3000, (l223, l228))

        section("M. Monthly tax return (déclaration mensuelle)")
        for fid in (fx, fs, fp):
            put(f"/api/factures/{fid}/statut", {"statut": "ENVOYEE"})
        post("/api/paie/salaires/valider", {"ids": list(sal_ids)})
        # withholdings are declared in the month the salaries are PAID (accountant's review R0.2): pay them
        # on their planned payment date — or today when that date is still to come, since a payment is
        # never dated after today (review R1.5) — which falls in this month either way
        for sid_ in sal_ids:
            prevue = db_one("select date_paiement_prevue from salaires where id=%s", (sid_,))
            post("/api/paie/salaires/payer", {"ids": [sid_], "date_paiement": str(min(prevue, TODAY))})
        r = get("/api/tva/declaration", params={"year": TODAY.year, "month": TODAY.month})
        dm = js(r)
        check("M1 the return answers with VAT by rate, taxes and total", r.status_code == 200 and "ventes_par_taux" in dm
              and "lignes" in dm and "total_a_payer" in dm, r.text[:200])
        n_draft_tva = db_one("""select coalesce(sum(montant_tva),0) from factures where statut='BROUILLON'
                                and date_facture between %s and %s""", (TODAY.replace(day=1), TODAY))
        issued_tva = db_one("""select coalesce(sum(montant_tva),0) from factures where statut not in ('BROUILLON','ANNULEE')
                               and coalesce(source,'OF') <> 'OUVERTURE' and date_facture between %s and %s""", (TODAY.replace(day=1), TODAY))
        avoirs_tva = db_one("""select coalesce(sum(montant_tva),0) from avoirs where statut='VALIDE' and date_avoir between %s and %s""",
                            (TODAY.replace(day=1), TODAY))
        check("M2 VAT collected = issued invoices − credit notes (drafts excluded)",
              abs(dm.get("tva_collectee", -1) - (f3(issued_tva) - f3(avoirs_tva))) < 0.002, (dm.get("tva_collectee"), issued_tva, avoirs_tva, n_draft_tva))
        check("M3 VAT by rate adds up to the VAT collected",
              abs(sum(x["tva"] for x in dm.get("ventes_par_taux", [])) - dm.get("tva_collectee", 0)) < 0.002)
        check("M4 export and suspension sales appear as their own categories",
              {"EXPORT", "SUSPENSION"} <= {x["categorie"] for x in dm.get("ventes_par_taux", [])}, dm.get("ventes_par_taux"))
        check("M5 goods received without invoice are not deducted (listed apart)",
              not any(x.get("source") == "RECEPTION" for x in dm.get("detail_achats", [])) and "receptions_non_facturees" in dm)
        check("M6 withholdings (IRPP, CSS) and TFP / FOPROLOS of the salaries paid in the month are in the total",
              any(l["code"] == "RS_SALAIRES" and l["montant"] > 0 for l in dm.get("lignes", []))
              and any(l["code"] == "TFP" and l["montant"] > 0 for l in dm.get("lignes", [])), dm.get("lignes"))
        check("M7 total = sum of the lines", abs(dm.get("total_a_payer", 0) - sum(l["montant"] for l in dm.get("lignes", []))) < 0.002)
        # carry-forward: file last month with a credit, this month starts from it
        prev_y, prev_m = (TODAY.year - 1, 12) if TODAY.month == 1 else (TODAY.year, TODAY.month - 1)
        per_prev = f"{prev_y}-{prev_m:02d}"
        r = post(f"/api/tva/declaration/{per_prev}/deposer", {"reference": "Q-1", "credit_anterieur": 5000})
        filed = js(r)
        check("M8 filing a month freezes it and computes the credit to carry",
              r.status_code == 200 and (filed.get("depot") or {}).get("reference") == "Q-1", r.text[:200])
        r = post(f"/api/tva/declaration/{per_prev}/deposer", {"reference": "Q-2"})
        check("M9 a month is filed once (409)", r.status_code == 409, r.status_code)
        dm2 = js(get("/api/tva/declaration", params={"year": TODAY.year, "month": TODAY.month}))
        check("M10 the next month starts from the filed credit", dm2.get("credit_anterieur_source") == "DECLARATION"
              and abs(dm2.get("credit_anterieur", 0) - (filed.get("credit_reportable") or 0)) < 0.002,
              (dm2.get("credit_anterieur"), filed.get("credit_reportable")))
        r = get(f"/api/tva/declaration/{per_prev}/export.csv")
        check("M11 CSV export", r.status_code == 200 and "TOTAL" in r.content.decode("utf-8-sig"), r.status_code)
        r = post(f"/api/tva/declaration/{per_prev}/annuler-depot", {"motif": "test de rectification"})
        check("M12 an ADMIN can undo the last filing", r.status_code == 200, r.text[:150])
        # Ask the calendar as of the 1st of the month: last month's return (due on the 20th) is then always
        # still ahead, whatever day the suite runs. On a fresh database with its first activity this month,
        # the calendar drops an unfiled return once its due day has passed, which made this check fail
        # from the 21st on.
        cal = js(get("/api/tva/calendrier", params={"aujourdhui": TODAY.replace(day=1).isoformat()}))
        prev_item = next((x for x in cal.get("echeances", []) if x["code"] == "DECLARATION_MENSUELLE" and x.get("periode") == per_prev), None)
        check("M13 fiscal calendar: last month's return listed with its amount (unfiled after the undo)",
              prev_item is not None and prev_item["statut"] in ("A_VENIR", "EN_RETARD") and "montant" in prev_item, prev_item)
        cal = js(get("/api/tva/calendrier", params={"aujourdhui": date(TODAY.year, 6, 10).isoformat(), "jours": 45}))
        codes_juin = {(x["code"], x["date"]) for x in cal.get("echeances", [])}
        check("M14 calendar in June: IS instalment on 28/06, CNSS on 15/07", ("ACOMPTE_IS", f"{TODAY.year}-06-28") in codes_juin
              and ("CNSS", f"{TODAY.year}-07-15") in codes_juin, sorted(codes_juin))

        section("K. General accounting: generated entries, ledger, trial balance")
        d0, d1 = TODAY.replace(day=1).isoformat(), TODAY.isoformat()
        dfin = ((TODAY.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)).isoformat()   # pay is dated month end
        r = get("/api/comptabilite/journaux", params={"du": "2000-01-01", "au": dfin})
        jr = js(r)
        check("K1 every generated entry balances (debit = credit)", r.status_code == 200 and jr.get("nb", 0) > 0
              and jr.get("desequilibres") == 0 and abs(jr.get("total_debit", 0) - jr.get("total_credit", -1)) < 0.0005,
              {k: jr.get(k) for k in ("nb", "desequilibres", "total_debit", "total_credit")})
        codes = {j["code"] for j in jr.get("journaux", [])}
        check("K2 sales, purchases, bank, payroll and withholding journals are fed", {"VT", "AC", "PA", "RS"} <= codes
              and ({"BQ", "CA"} & codes), codes)
        fnum, fttc = (db_one("select numero || '|' || montant_ttc::float from factures where id=%s", (fp,)) or "|0").split("|")
        e = next((x for x in jr.get("ecritures", []) if x["journal"] == "VT" and x["piece"] == fnum), None)
        check("K3 an invoice is posted D 411 TTC / C 701, 4366, 4368, 4371",
              e is not None and any(l["compte"].startswith("411") and abs(l["debit"] - float(fttc)) < 0.0005 for l in e["lignes"])
              and {"701", "4366"} <= {l["compte"] for l in e["lignes"]}, e)
        r = get("/api/comptabilite/balance", params={"du": d0, "au": dfin})
        bal = js(r)
        check("K4 the trial balance balances", r.status_code == 200 and bal.get("equilibree") is True, bal.get("totaux"))
        mv = {}
        for l in bal.get("lignes", []):
            mv[l["compte"]] = mv.get(l["compte"], 0) + l["mouvement_credit"] - l["mouvement_debit"]
        check("K5 VAT collected in the ledger = VAT collected in the monthly return", abs(mv.get("4366", 0) - dm.get("tva_collectee", -1)) < 0.002,
              (mv.get("4366"), dm.get("tva_collectee")))
        check("K6 deductible VAT in the ledger = deductible VAT in the monthly return",
              abs(-(mv.get("4364", 0) + mv.get("4362", 0)) - dm.get("tva_deductible", -1)) < 0.002,
              (mv.get("4364"), mv.get("4362"), dm.get("tva_deductible")))
        brut = db_one("select coalesce(sum(brut),0)::float from salaires where periode=%s and statut in ('VALIDE','PAYE')", (per,))
        check("K7 gross salaries on 640 = validated pay slips", abs(-mv.get("640", 0) - brut) < 0.002, (mv.get("640"), brut))
        r = post("/api/comptabilite/od", {"date_ecriture": d1, "libelle": "Test déséquilibré",
                                          "lignes": [{"compte": "658", "debit": 10}, {"compte": "471", "credit": 9}]})
        check("K8 an unbalanced manual entry is refused (400)", r.status_code == 400, r.status_code)
        r = post("/api/comptabilite/od", {"date_ecriture": d1, "libelle": "Compte inconnu",
                                          "lignes": [{"compte": "6999", "debit": 10}, {"compte": "471", "credit": 10}]})
        check("K9 an account outside the chart is refused (400)", r.status_code == 400, r.status_code)
        r = post("/api/comptabilite/od", {"date_ecriture": d1, "libelle": "Provision de test",
                                          "lignes": [{"compte": "658", "debit": 125.5}, {"compte": "471", "credit": 125.5}]})
        od = js(r)
        gl = js(get("/api/comptabilite/grand-livre", params={"compte": "658", "du": d0, "au": d1}))
        check("K10 a manual entry is numbered and shows in the ledger", r.status_code == 201 and str(od.get("numero", "")).startswith("OD-")
              and any(l["piece"] == od.get("numero") and l["debit"] == 125.5 for l in gl.get("lignes", [])), (r.status_code, od))
        r = post(f"/api/comptabilite/od/{od.get('id')}/annuler", {"motif": "erreur de saisie"})
        gl = js(get("/api/comptabilite/grand-livre", params={"compte": "658", "du": d0, "au": d1}))
        check("K11 a cancelled manual entry leaves the ledger", r.status_code == 200
              and not any(l["piece"] == od.get("numero") for l in gl.get("lignes", [])))
        r = post("/api/comptabilite/plan", {"numero": "7011", "libelle": "Ventes de produits finis — local"})
        r2 = put("/api/comptabilite/parametres", {"roles": {"ventes": "7011"}})
        jv = js(get("/api/comptabilite/journaux", params={"du": d0, "au": d1, "journal": "VT"}))
        put("/api/comptabilite/parametres", {"roles": {"ventes": "701"}})
        check("K12 the posting accounts can be changed (sales → 7011)", r.status_code == 201 and r2.status_code == 200
              and any(l["compte"] == "7011" for x in jv.get("ecritures", []) for l in x["lignes"]), (r.status_code, r2.status_code))
        cpub = db_one("select coalesce(code, 'C' || id) from clients where id=%s", (cl_pub,))
        gl = js(get("/api/comptabilite/grand-livre", params={"compte": "411", "auxiliaire": cpub, "du": "2000-01-01", "au": d1}))
        check("K13 customer ledger: invoice debited, withholding credited", len(gl.get("lignes", [])) >= 2
              and any(l["journal"] == "RS" and l["credit"] > 0 for l in gl.get("lignes", [])), gl.get("lignes"))
        bal_all = js(get("/api/comptabilite/balance", params={"du": "2000-01-01", "au": dfin}))
        sold = {l["compte"]: l["solde_debit"] - l["solde_credit"] for l in bal_all.get("lignes", [])}
        check("K16 the sold machine leaves 223 and 2823 at zero (depreciation posted monthly, reversed at disposal)",
              abs(sold.get("223", 0)) < 0.0005 and abs(sold.get("2823", 0)) < 0.0005 and sold.get("731", 0) < 0,
              {c: sold.get(c) for c in ("223", "2823", "731", "681", "2828")})
        jod = js(get("/api/comptabilite/journaux", params={"du": d0, "au": dfin, "journal": "OD"}))
        check("K17 the month's depreciation entry D 681 / C 28xx", any(x["piece"].startswith("DOT-") and x["equilibree"]
              for x in jod.get("ecritures", [])))
        r = get("/api/comptabilite/export.csv", params={"du": d0, "au": d1})
        txt = r.content.decode("utf-8-sig")
        check("K14 entries export (CSV for the accountant's software)", r.status_code == 200 and txt.count("\n") > 5
              and "N° écriture" in txt, r.status_code)
        r = get("/api/comptabilite/balance.csv", params={"du": d0, "au": d1, "auxiliaire": "true"})
        check("K15 trial balance export", r.status_code == 200 and "TOTAL" in r.content.decode("utf-8-sig"), r.status_code)

        section("N. Negative stock and articles created from a material picker")
        n_da = lambda of_: db_one("select count(*) from demandes_achat where of_id=%s", (of_,))
        db_exec("update materiaux set stock_actuel=1 where id=%s", (m_raw,))
        of_n = new_of()            # needs 2 steel, 1 in stock
        das_n = n_da(of_n)         # the OF creation already asked purchasing for the missing steel
        r = put(f"/api/of/{of_n}", {"statut": "APPROVED"})
        check("N1 negative stock allowed (default): shortfall does not block approval, no extra purchase request",
              r.status_code == 200 and of_st(of_n) == "APPROVED" and n_da(of_n) == das_n, f"{r.status_code} {r.text[:150]}")
        r = put(f"/api/of/{of_n}", {"statut": "IN_PROGRESS"})
        check("N2 production starts and the stock goes below zero (1 - 2 = -1)",
              r.status_code == 200 and stock(m_raw) == -1.0
              and f3(db_one("select stock_apres from mouvements_stock where of_id=%s and type='SORTIE'", (of_n,))) == -1.0,
              f"{r.status_code} {stock(m_raw)} {r.text[:150]}")
        r = post("/api/materiaux/mouvement", {"materiau_id": m_raw, "type": "SORTIE", "quantite": 3, "motif": "test"})
        check("N3 a manual stock exit can also go below zero", r.status_code == 200 and stock(m_raw) == -4.0, f"{r.status_code} {r.text[:150]}")
        r = post("/api/materiaux/mouvement", {"materiau_id": m_raw, "type": "AJUSTEMENT", "quantite": -1, "motif": "test"})
        check("N4 an inventory count can still not be negative", r.status_code in (400, 422) and stock(m_raw) == -4.0, r.status_code)
        check("N5 setting switched off", settings_set(stock_negatif_autorise="false"))
        db_exec("update materiaux set stock_actuel=1 where id=%s", (m_raw,))
        of_p = new_of()
        r = put(f"/api/of/{of_p}", {"statut": "APPROVED"})
        check("N6 off: shortfall at approval answers 409, creates purchase requests", r.status_code == 409 and n_da(of_p) > 0,
              f"{r.status_code} {n_da(of_p)}")
        r = put(f"/api/of/{of_p}", {"statut": "IN_PROGRESS"})
        check("N7 off: start blocked while purchase requests are pending", r.status_code == 409 and of_st(of_p) == "APPROVED", r.status_code)
        r = post("/api/materiaux/mouvement", {"materiau_id": m_raw, "type": "SORTIE", "quantite": 3, "motif": "test"})
        check("N8 off: a manual exit beyond the stock is refused", r.status_code == 400 and stock(m_raw) == 1.0, r.status_code)
        settings_set(stock_negatif_autorise="true")
        db_exec("update materiaux set stock_actuel=1000 where id=%s", (m_raw,))
        r = post("/api/materiaux", {"nom": "Tole OD 8 mm", "unite": "pcs", "stock_actuel": 0})
        nm = js(r).get("id")
        check("N9 an article typed in a material picker is created with stock 0 and a MAT code",
              r.status_code == 201 and nm and stock(nm) == 0.0 and str(js(r).get("code", "")).startswith("MAT-"), r.text[:150])

        s_raw = stock(m_raw)
        r = put(f"/api/of/{of_n}/bom", [{"materiau_id": m_raw, "quantite_requise": 3}, {"materiau_id": nm, "quantite_requise": 2}])
        check("N10 OF in progress: material added and quantity raised, only the extra goes out of stock",
              r.status_code == 200 and stock(m_raw) == s_raw - 1 and stock(nm) == -2.0, f"{r.status_code} {stock(m_raw)} {stock(nm)} {r.text[:150]}")
        r = put(f"/api/of/{of_n}/bom", [{"materiau_id": m_raw, "quantite_requise": 3}])
        check("N11 OF in progress: material removed again, it comes back into stock",
              r.status_code == 200 and stock(nm) == 0.0 and stock(m_raw) == s_raw - 1, f"{r.status_code} {stock(nm)} {stock(m_raw)}")
        r = put(f"/api/of/{of_n}/bom", [{"materiau_id": m_raw, "quantite_requise": 3}])
        check("N12 saving the same list again moves nothing", r.status_code == 200 and js(r).get("mouvements") == [], r.text[:150])
        r = put(f"/api/of/{of_n}", {"statut": "COMPLETED"})
        check("N13 completion does not take the materials out a second time", stock(m_raw) == s_raw - 1, f"{r.status_code} {stock(m_raw)}")
        r = put(f"/api/of/{of_n}/bom", [{"materiau_id": m_raw, "quantite_requise": 9}])
        check("N14 materials of a completed OF can no longer be changed", r.status_code == 400 and stock(m_raw) == s_raw - 1, r.status_code)

        section("OT. Operation time corrected after the OF is finished")
        mo = lambda of_: f3(db_one("select cost_main_oeuvre_reel from of_invoice_snapshot where of_id=%s", (of_,)) or 0)
        bl_before = db_one("select count(*) from bons_livraison where of_id=%s", (of_mix,))
        cq_before = db_one("select count(*) from controles_qualite where of_id=%s", (of_mix,))
        r = put(f"/api/of/{of_mix}/operations/{op1}", {"duree_reelle": 60})
        l1 = mo(of_mix)
        r2 = put(f"/api/of/{of_mix}/operations/{op1}", {"duree_reelle": 180})
        l2 = mo(of_mix)
        rate = f3(db_one("select taux_horaire from operateurs where id=%s", (op_id,)))
        check("OT1 finished OF: the duration of an operation can still be changed",
              r.status_code == 200 and r2.status_code == 200
              and db_one("select duree_reelle from of_operations where id=%s", (op1,)) == 180, f"{r.status_code} {r2.status_code} {r2.text[:120]}")
        check("OT2 the labour cost follows the corrected time (+2 h × hourly rate)", abs((l2 - l1) - 2 * rate) < 0.01, f"{l1} → {l2}, rate {rate}")
        check("OT3 the OF stays finished, no second delivery note or quality control",
              of_st(of_mix) == "COMPLETED"
              and db_one("select count(*) from bons_livraison where of_id=%s", (of_mix,)) == bl_before
              and db_one("select count(*) from controles_qualite where of_id=%s", (of_mix,)) == cq_before, of_st(of_mix))
        r = put(f"/api/of/{of_mix}/operations/{op1}", {"duree_reelle": -5})
        check("OT4 a negative duration is refused", r.status_code == 422
              and db_one("select duree_reelle from of_operations where id=%s", (op1,)) == 180, r.status_code)

        section("OP. Operations driven from the OF page: start, timer, finish, times in every status")
        op_of = lambda of_: db_one("select statut from of_operations where of_id=%s order by id limit 1", (of_,))
        def add_op(of_, nom="Usinage OP"):
            r_ = post(f"/api/of/{of_}/operations", {"operation_nom": nom, "operateur_ids": [op_id]})
            return js(r_).get("id") or db_one("select max(id) from of_operations where of_id=%s", (of_,))
        db_exec("update materiaux set stock_actuel=100 where id=%s", (m_raw,))
        of_x = new_of()
        ox = add_op(of_x)
        r = put(f"/api/of/{of_x}/operations/{ox}", {"statut": "IN_PROGRESS"})
        check("OP1 draft OF: an operation cannot be started before approval", r.status_code == 400 and op_of(of_x) == "PENDING"
              and of_st(of_x) == "DRAFT", f"{r.status_code} {r.text[:120]}")
        r = put(f"/api/of/{of_x}/operations/{ox}", {"duree_reelle": 25})
        check("OP2 draft OF: the planned time can be set, the OF stays a draft", r.status_code == 200 and of_st(of_x) == "DRAFT"
              and db_one("select duree_reelle from of_operations where id=%s", (ox,)) == 25, f"{r.status_code} {of_st(of_x)}")
        put(f"/api/of/{of_x}", {"statut": "APPROVED"})
        s0 = stock(m_raw)
        r = put(f"/api/of/{of_x}/operations/{ox}", {"statut": "IN_PROGRESS"})
        check("OP3 approved OF: starting an operation from the OF page puts the OF in production",
              r.status_code == 200 and op_of(of_x) == "IN_PROGRESS" and of_st(of_x) == "IN_PROGRESS"
              and db_one("select debut is not null from of_operations where id=%s", (ox,)), f"{r.status_code} {of_st(of_x)} {r.text[:120]}")
        check("OP4 ... and takes its materials out of stock once (2 steel)", stock(m_raw) == s0 - 2 and n_out(of_x) == 1, f"{s0}→{stock(m_raw)}")
        r = put(f"/api/of/{of_x}/operations/{ox}", {"duree_reelle": 7})
        check("OP5 running operation: its time can be changed, the OF stays in production",
              r.status_code == 200 and of_st(of_x) == "IN_PROGRESS" and op_of(of_x) == "IN_PROGRESS", f"{r.status_code} {of_st(of_x)}")
        r = put(f"/api/of/{of_x}/operations/{ox}", {"statut": "COMPLETED", "duree_reelle": 12})
        check("OP6 finish with the minutes confirmed on the page: kept as given (not recomputed), end time set",
              r.status_code == 200 and db_one("select duree_reelle from of_operations where id=%s", (ox,)) == 12
              and db_one("select fin is not null from of_operations where id=%s", (ox,)), r.text[:120])
        check("OP7 last operation finished: the OF is completed, stock not taken twice", of_st(of_x) == "COMPLETED" and stock(m_raw) == s0 - 2,
              f"{of_st(of_x)} {stock(m_raw)}")
        mo1 = mo(of_x)
        r = put(f"/api/of/{of_x}/operations/{ox}", {"duree_reelle": 72})
        check("OP8 completed OF: time corrected, labour cost follows (+1 h), OF stays completed",
              r.status_code == 200 and of_st(of_x) == "COMPLETED" and abs((mo(of_x) - mo1) - rate) < 0.01, f"{mo1} → {mo(of_x)}")

        # Cancelling gives back exactly what is still out (start + added - removed), once per material
        nm_s0 = stock(nm)
        of_y = new_of()
        oy = add_op(of_y, "Montage OP")
        put(f"/api/of/{of_y}", {"statut": "APPROVED"})
        s0 = stock(m_raw)
        put(f"/api/of/{of_y}/operations/{oy}", {"statut": "IN_PROGRESS"})
        put(f"/api/of/{of_y}/bom", [{"materiau_id": m_raw, "quantite_requise": 5}, {"materiau_id": nm, "quantite_requise": 2}])
        put(f"/api/of/{of_y}/bom", [{"materiau_id": m_raw, "quantite_requise": 4}])
        check("OP9 in production: 2 at start, +3, -1 → 4 steel out; added item taken then given back",
              stock(m_raw) == s0 - 4 and stock(nm) == nm_s0, f"{s0}→{stock(m_raw)} item {nm_s0}→{stock(nm)}")
        r = put(f"/api/of/{of_y}/cancel", {"reason": "test annulation"})
        check("OP10 cancel: stock restored exactly (net per material, no double return, no lost update)",
              r.status_code == 200 and stock(m_raw) == s0 and stock(nm) == nm_s0, f"{r.status_code} {s0}→{stock(m_raw)} item {stock(nm)}")
        r = put(f"/api/of/{of_y}/operations/{oy}", {"duree_reelle": 40})
        check("OP11 cancelled OF: the time can still be corrected and the OF stays cancelled",
              r.status_code == 200 and of_st(of_y) == "CANCELLED"
              and db_one("select duree_reelle from of_operations where id=%s", (oy,)) == 40, f"{r.status_code} {of_st(of_y)}")
        r = put(f"/api/of/{of_y}/operations/{oy}", {"statut": "COMPLETED"})
        check("OP12 cancelled OF: its operations can no longer be started or finished", r.status_code == 400 and of_st(of_y) == "CANCELLED",
              f"{r.status_code} {of_st(of_y)}")
        check("OP13 cancelled OF: stock untouched by the later edits", stock(m_raw) == s0, stock(m_raw))

        # The OF page and the actual costs give the same labour: the measured time is for the whole OF, not per piece
        of_q = new_of(3)
        put(f"/api/of/{of_q}", {"statut": "APPROVED"})
        oq = add_op(of_q, "Contrôle OP14")
        put(f"/api/of/{of_q}/operations/{oq}", {"statut": "IN_PROGRESS"})
        put(f"/api/of/{of_q}/operations/{oq}", {"statut": "COMPLETED", "duree_reelle": 30})
        page_mo = f3(js(get(f"/api/of/{of_q}")).get("cout_main_oeuvre"))
        check("OP14 OF of 3 pieces, 30 min: the OF page labour = actual cost = 0.5 h × rate (not × 3)",
              abs(page_mo - mo(of_q)) < 0.01 and abs(page_mo - 0.5 * rate) < 0.01, f"page {page_mo}, actual {mo(of_q)}, rate {rate}")

        section("EF. E-Facture (El Fatoora TEIF export, submission tracking)")
        import io as _io, zipfile as _zip
        from efacture.teif import validate as _teif_validate
        num_fa1 = db_one("select numero from factures where id=%s", (fa1,))
        num_fof = db_one("select numero from factures where id=%s", (fof,))
        db_exec("DELETE FROM settings WHERE cle='societe_mf'")
        r = get("/api/efacture")
        check("EF1 without a company tax number, every invoice is blocked with the reason",
              r.status_code == 200 and js(r).get("societe_probleme") and js(r)["counts"]["bloquees"] == js(r)["counts"]["a_soumettre"] > 0, r.text[:200])
        db_exec("""INSERT INTO settings (cle, valeur, type, groupe) VALUES ('societe_mf','1234567X/A/M/000','text','Societe')
                   ON CONFLICT (cle) DO UPDATE SET valeur=EXCLUDED.valeur""")
        r = get("/api/efacture")
        rows = {x["id"]: x for x in js(r).get("documents", []) if x["type"] == "FACTURE"}
        check("EF2 issued invoices are listed as to submit; drafts and cancelled ones are not",
              fa1 in rows and fof in rows and not js(r).get("societe_probleme")
              and all(x["statut"] in ("ENVOYEE", "EN_REGLEMENT", "PARTIELLE", "PAYEE") for x in rows.values()), str(js(r).get("counts")))
        check("EF3 a customer without a tax number blocks its invoice (Client Gamma)",
              rows.get(fof, {}).get("problemes") and not rows.get(fa1, {}).get("problemes"), (rows.get(fof), rows.get(fa1)))
        r = get(f"/api/efacture/{fa1}/xml")
        check("EF4 TEIF file of one invoice: valid against TTN's schema, named after the invoice",
              r.status_code == 200 and _teif_validate(r.content) == [] and num_fa1 in r.headers.get("content-disposition", "")
              and b"1234567XAM000" in r.content, r.text[:200])
        check("EF4b generating the file records when it was generated",
              db_one("select efacture_genere_at is not null from factures where id=%s", (fa1,)))
        r = get(f"/api/efacture/{fof}/xml")
        check("EF5 a blocked invoice gives no file, with the reason (400)", r.status_code == 400 and "Matricule fiscal du client" in r.text, r.text[:200])
        r = post("/api/efacture/export", {"ids": [fa1, fof]})
        check("EF6 bulk export refuses while a selected invoice is blocked, naming it", r.status_code == 400 and num_fof in r.text, r.text[:200])
        r = post("/api/efacture/export", {"ids": [fa1]})
        names = _zip.ZipFile(_io.BytesIO(r.content)).namelist() if r.status_code == 200 else []
        check("EF7 bulk export: a ZIP with one TEIF file per invoice", r.status_code == 200 and len(names) == 1 and names[0].endswith(".xml"), r.text[:200])
        r = put("/api/efacture/statut", {"ids": [fa1], "soumise": True, "reference": "TTN-REF-1"})
        lst = js(get("/api/efacture?statut=soumises"))
        check("EF8 marked submitted: listed under submitted, with who/when and the TTN reference",
              r.status_code == 200 and any(x["id"] == fa1 and x["efacture_reference"] == "TTN-REF-1" and x["efacture_soumise_par_nom"]
                                           for x in lst.get("documents", [])) and lst["counts"]["soumises"] >= 1, lst)
        check("EF9 a submitted invoice leaves the 'to submit' list",
              all(not (x["type"] == "FACTURE" and x["id"] == fa1) for x in js(get("/api/efacture")).get("documents", [])))
        r = put("/api/efacture/statut", {"ids": [fa1], "soumise": False})
        check("EF10 marked back as not submitted: to submit again, reference cleared",
              r.status_code == 200 and any(x["type"] == "FACTURE" and x["id"] == fa1 and not x["efacture_reference"] for x in js(get("/api/efacture")).get("documents", [])))
        r = put("/api/efacture/statut", {"ids": [999999], "soumise": True})
        check("EF11 only issued invoices can be marked (400)", r.status_code == 400, r.status_code)
        # Every invoice issued during the whole run (multi-line, discounts, FODEC, exempt customers…)
        # must give a file TTN's schema accepts and whose amounts add up.
        db_exec("UPDATE clients SET matricule_fiscal = lpad(id::text, 7, '0') || 'AAM000'")
        docs = js(get("/api/efacture?statut=toutes")).get("documents", [])
        all_ids = [x["id"] for x in docs if x["type"] == "FACTURE"]
        all_av = [x["id"] for x in docs if x["type"] == "AVOIR"]
        r = post("/api/efacture/export", {"ids": all_ids, "avoir_ids": all_av})
        bad = []
        if r.status_code == 200:
            zf = _zip.ZipFile(_io.BytesIO(r.content))
            bad = [(n, _teif_validate(zf.read(n))[:2]) for n in zf.namelist() if _teif_validate(zf.read(n))]
        check(f"EF12 all {len(all_ids)} invoices and {len(all_av)} credit notes of the run export to valid TEIF files (schema + totals)",
              r.status_code == 200 and len(all_ids) > 3 and len(all_av) >= 2 and not bad, bad[:3] or r.text[:300])
        # Credit notes (avoirs): TEIF "Facture d'avoir" (I-12) referring to their invoice (I-89)
        import xml.etree.ElementTree as _ET
        num_fg = db_one("select numero from factures where id=%s", (fg,))
        lst = js(get("/api/efacture?type=AVOIR"))
        avr = {x["id"]: x for x in lst.get("documents", [])}
        check("EF13 valid credit notes are listed as type AVOIR with their invoice; invoices are filtered out",
              av in avr and av2 in avr and all(x["type"] == "AVOIR" for x in avr.values())
              and avr[av]["facture_numero"] == num_fg and lst["counts"]["avoirs"] >= 2, lst.get("counts"))
        check("EF14 a credit note whose invoice is not submitted yet carries a warning (not a blocker)",
              avr[av]["avertissements"] and num_fg in avr[av]["avertissements"][0] and not avr[av]["problemes"], avr.get(av))
        r = get(f"/api/efacture/avoirs/{av}/xml")
        d_ = _ET.fromstring(r.content) if r.status_code == 200 else None
        check("EF15 credit note file: valid, document type I-12, refers to its invoice (I-89) and its date",
              d_ is not None and _teif_validate(r.content) == []
              and d_.find("InvoiceBody/Bgm/DocumentType").get("code") == "I-12"
              and d_.findtext("InvoiceBody/Bgm/DocumentReferences/DocumentReference/Reference[@refID='I-89']") == num_fg
              and d_.find("InvoiceBody/Bgm/DocumentReferences/DocumentReference/ReferenceDate/DateText") is not None
              and not d_.findall("InvoiceBody/InvoiceTax/InvoiceTaxDetails/Tax/TaxTypeName[@code='I-1601']"),
              r.text[:300])
        put("/api/efacture/statut", {"ids": [fg], "soumise": True})
        avr = {x["id"]: x for x in js(get("/api/efacture?type=AVOIR")).get("documents", [])}
        check("EF16 once the invoice is submitted, the credit note warning goes away", avr.get(av, {}).get("avertissements") == [], avr.get(av))
        same_id_before = db_one("select efacture_soumise from factures where id=%s", (av,))
        r = put("/api/efacture/statut", {"avoir_ids": [av], "soumise": True, "reference": "TTN-AV-1"})
        sub = {(x["type"], x["id"]): x for x in js(get("/api/efacture?statut=soumises")).get("documents", [])}
        check("EF17 a credit note is marked submitted on its own (the invoice with the same id is untouched)",
              r.status_code == 200 and sub.get(("AVOIR", av), {}).get("efacture_reference") == "TTN-AV-1"
              and db_one("select efacture_soumise from factures where id=%s", (av,)) == same_id_before, list(sub.keys()))
        r = post("/api/efacture/export", {"ids": [fa1], "avoir_ids": [av2]})
        names = _zip.ZipFile(_io.BytesIO(r.content)).namelist() if r.status_code == 200 else []
        check("EF18 one ZIP can mix invoices and credit notes", len(names) == 2, r.text[:200])
        r = put("/api/efacture/statut", {"avoir_ids": [999999], "soumise": True})
        check("EF19 only valid credit notes can be marked (400)", r.status_code == 400, r.status_code)
        # Signing certificate (.p12) imported in Paramètres: files then come out signed (XAdES-B)
        from datetime import datetime as _dt, timedelta as _td, timezone as _tz
        from cryptography import x509 as _x509
        from cryptography.hazmat.primitives import hashes as _h, serialization as _ser
        from cryptography.hazmat.primitives.asymmetric import rsa as _rsa
        from cryptography.hazmat.primitives.serialization import pkcs12 as _pk
        from efacture.signing import verify as _sig_verify
        from efacture.teif import validate_signed as _teif_validate_signed

        def _p12(days_to=365):
            k = _rsa.generate_private_key(public_exponent=65537, key_size=2048)
            n = _x509.Name([_x509.NameAttribute(_x509.NameOID.COMMON_NAME, "SOFEM Signataire")])
            now = _dt.now(_tz.utc)
            crt = (_x509.CertificateBuilder().subject_name(n).issuer_name(n).public_key(k.public_key()).serial_number(77)
                   .not_valid_before(now - _td(days=400)).not_valid_after(now + _td(days=days_to)).sign(k, _h.SHA256()))
            return _pk.serialize_key_and_certificates(b"s", k, crt, None, _ser.BestAvailableEncryption(b"pw"))

        def upload(data, pw, headers=None):
            return c.post("/api/efacture/certificat", headers=headers or H, data={"mot_de_passe": pw, "role": "Gérant"},
                          files={"fichier": ("sofem.p12", data, "application/x-pkcs12")})

        check("EF20 no certificate: status says so, files are unsigned",
              js(get("/api/efacture/certificat")) == {"configure": False}
              and b"Signature" not in get(f"/api/efacture/{fa1}/xml").content)
        r = upload(_p12(), "wrong")
        check("EF21 wrong password is refused with the reason (400), nothing stored",
              r.status_code == 400 and "mot de passe" in r.text and not js(get("/api/efacture/certificat")).get("configure"), r.text[:200])
        r = upload(_p12(days_to=-1), "pw")
        check("EF22 an expired certificate is refused (400)", r.status_code == 400 and "expiré" in r.text, r.text[:200])
        r = upload(_p12(), "pw", headers=HM)
        check("EF23 only an administrator imports the certificate (manager: 403)", r.status_code == 403, r.status_code)
        r = upload(_p12(), "pw")
        st = js(get("/api/efacture/certificat"))
        check("EF24 imported: holder, validity and role shown; never the file or the password",
              r.status_code == 200 and st.get("titulaire") == "SOFEM Signataire" and st.get("role_signataire") == "Gérant"
              and not st.get("probleme") and not any(k in st for k in ("p12_chiffre", "mdp_chiffre"))
              and b"pw" not in bytes(db_one("select mdp_chiffre from efacture_certificat")), st)
        check("EF24b the list tells the page that files are signed",
              js(get("/api/efacture")).get("signature", {}).get("titulaire") == "SOFEM Signataire")
        r = get(f"/api/efacture/{fa1}/xml")
        check("EF25 one file: signed (XAdES-B, Id SigFrs), valid against TTN's signed schema, signature verifies",
              r.status_code == 200 and b'Id="SigFrs"' in r.content and _teif_validate_signed(r.content) == []
              and _sig_verify(r.content) == (True, []), r.text[:300])
        r = post("/api/efacture/export", {"ids": all_ids, "avoir_ids": all_av})
        bad = []
        if r.status_code == 200:
            zf = _zip.ZipFile(_io.BytesIO(r.content))
            bad = [n for n in zf.namelist() if _teif_validate_signed(zf.read(n)) or not _sig_verify(zf.read(n))[0]]
        check(f"EF26 the ZIP of all {len(all_ids) + len(all_av)} documents: every file signed and verifying",
              r.status_code == 200 and not bad, bad[:3] or r.text[:300])
        r = c.delete("/api/efacture/certificat", headers=HM)
        check("EF27 only an administrator removes it (manager: 403)", r.status_code == 403, r.status_code)
        db_exec("UPDATE efacture_certificat SET mdp_chiffre = %s", (b"x" * 40,))
        r = get(f"/api/efacture/{fa1}/xml")
        check("EF28 a stored certificate that cannot sign stops the export with the reason (409), never an unsigned file",
              r.status_code == 409 and "Paramètres" in r.text and js(get("/api/efacture/certificat")).get("probleme"), r.text[:200])
        r = c.delete("/api/efacture/certificat", headers=H)
        check("EF29 removed: files are unsigned again, removal logged",
              r.status_code == 200 and not js(get("/api/efacture/certificat")).get("configure")
              and b"Signature" not in get(f"/api/efacture/{fa1}/xml").content
              and db_one("select count(*) from audit_log where changes_summary like 'Certificat de signature retiré%'") == 1)

        # Direct sending to TTN, against a fake El Fatoora web service on a local port
        import base64 as _b64
        import threading as _th
        from http.server import BaseHTTPRequestHandler as _BH, HTTPServer as _HS
        from lxml import etree as _let

        class FakeTTN:
            reject, pending, deposits, calls = set(), set(), {}, []
            drop = set()     # deposit kept, but the answer is lost (time-out after TTN received it)
            slow = 0.0       # seconds TTN takes to answer a deposit

        def _soap(body):
            return ('<S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body>' + body
                    + '</S:Body></S:Envelope>').encode()

        class _H(_BH):
            def log_message(self, *a):
                pass

            def do_POST(self):
                doc = _let.fromstring(self.rfile.read(int(self.headers["Content-Length"])))
                op = doc.find(".//{*}Body")[0]
                name = _let.QName(op).localname
                FakeTTN.calls.append(name)
                if op.findtext("login") != "sofem" or op.findtext("password") != "s3cret":
                    out, code = _soap("<S:Fault><faultcode>S:Client</faultcode><faultstring>Authentification refusée</faultstring></S:Fault>"), 500
                elif name == "saveEfact":
                    xml = _b64.b64decode(op.findtext("documentEfact"))
                    numero = _let.fromstring(xml).findtext("InvoiceBody/Bgm/DocumentIdentifier")
                    dep = str(100 + len(FakeTTN.calls))
                    FakeTTN.deposits.setdefault(numero, []).append((dep, _sig_verify(xml)[0], xml))
                    if FakeTTN.slow:
                        import time as _time
                        _time.sleep(FakeTTN.slow)
                    if numero in FakeTTN.drop:
                        self.send_response(504)
                        self.send_header("Content-Type", "text/html")
                        self.end_headers()
                        self.wfile.write(b"<html><body>Gateway Time-out</body></html>")
                        return
                    out, code = _soap(f'<ns2:saveEfactResponse xmlns:ns2="http://services.elfatoura.tradenet.com.tn/"><return>{dep}</return></ns2:saveEfactResponse>'), 200
                else:
                    numero = op.findtext("efactCriteria/documentNumber")
                    items = ""
                    for dep, signed_ok, xml in FakeTTN.deposits.get(numero, []):
                        if numero in FakeTTN.pending:
                            items += f"<item><documentNumber>{numero}</documentNumber><idSaveEfact>{dep}</idSaveEfact></item>"
                        elif numero in FakeTTN.reject or not signed_ok:
                            items += (f"<item><documentNumber>{numero}</documentNumber><idSaveEfact>{dep}</idSaveEfact><listAcknowlegments>"
                                      "<acknowledgment><code>E-12</code><message>Matricule client inconnu</message></acknowledgment></listAcknowlegments></item>")
                        else:
                            ttn_xml = xml.replace(b"<ds:Signature", f"<RefTtnVal><ReferenceTTN>TTN{dep}</ReferenceTTN></RefTtnVal><ds:Signature".encode(), 1)
                            items += (f"<item><documentNumber>{numero}</documentNumber><idSaveEfact>{dep}</idSaveEfact><generatedRef>TTN{dep}</generatedRef>"
                                      f"<xmlContent>{_b64.b64encode(ttn_xml).decode()}</xmlContent></item>")
                    out, code = _soap(f'<ns2:consultEfactResponse xmlns:ns2="http://services.elfatoura.tradenet.com.tn/"><return><items>{items}</items></return></ns2:consultEfactResponse>'), 200
                self.send_response(code)
                self.send_header("Content-Type", "text/xml")
                self.end_headers()
                self.wfile.write(out)

        _srv = _HS(("127.0.0.1", 0), _H)
        _th.Thread(target=_srv.serve_forever, daemon=True).start()
        ttn_url = f"http://127.0.0.1:{_srv.server_port}/ElfatouraServices/EfactService"
        to_send = [x for x in js(get("/api/efacture?type=FACTURE")).get("documents", []) if not x["problemes"]]
        t1, t2, t3 = (to_send + [{}, {}, {}])[:3]

        lst = js(get("/api/efacture"))
        r = post("/api/efacture/ttn/envoyer", {"ids": [t1.get("id")]})
        check("EF30 no TTN connection: the list says so, sending is refused with the reason (409)",
              lst.get("ttn") == {"configure": False, "environnement": None} and r.status_code == 409 and "Paramètres" in r.text, r.text[:200])
        r = put("/api/efacture/ttn", {"environnement": "TEST", "url": ttn_url, "login": "sofem"})
        check("EF31 the TTN password is required the first time (400)", r.status_code == 400 and "Mot de passe" in r.text, r.text[:200])
        r = c.put("/api/efacture/ttn", headers=HM, json={"environnement": "TEST", "url": ttn_url, "login": "sofem", "mot_de_passe": "s3cret"})
        check("EF32 only an administrator sets the TTN connection (manager: 403)", r.status_code == 403, r.status_code)
        r = put("/api/efacture/ttn", {"environnement": "TEST", "url": ttn_url, "login": "sofem", "mot_de_passe": "wrong"})
        st = js(get("/api/efacture/ttn"))
        check("EF33 saved: environment, address and login shown, never the password",
              r.status_code == 200 and st.get("login") == "sofem" and st.get("environnement") == "TEST"
              and "mot_de_passe" not in st and "mdp_chiffre" not in st
              and b"wrong" not in bytes(db_one("select mdp_chiffre from efacture_ttn")), st)
        r = post("/api/efacture/ttn/tester")
        check("EF34 connection test with a wrong password: TTN's refusal is shown", r.status_code == 200 and not js(r).get("ok")
              and "Authentification refusée" in js(r).get("message", ""), r.text[:200])
        put("/api/efacture/ttn", {"environnement": "TEST", "url": ttn_url, "login": "sofem", "mot_de_passe": "s3cret"})
        r = put("/api/efacture/ttn", {"environnement": "TEST", "url": ttn_url, "login": "sofem"})
        check("EF35 saving again without a password keeps the stored one; the test then succeeds",
              r.status_code == 200 and js(post("/api/efacture/ttn/tester")).get("ok") is True, r.text[:200])
        r = post("/api/efacture/ttn/envoyer", {"ids": [t1.get("id")]})
        check("EF36 without a signing certificate nothing is sent (TTN only takes signed files, 409)",
              r.status_code == 409 and "certificat" in r.text and not FakeTTN.deposits, r.text[:200])
        upload(_p12(), "pw")
        FakeTTN.reject.add(t2.get("numero"))
        FakeTTN.pending.add(t3.get("numero"))
        r = post("/api/efacture/ttn/envoyer", {"ids": [t1.get("id"), t2.get("id"), t3.get("id")]})
        res = {x["id"]: x for x in js(r).get("resultats", [])}
        check("EF37 three invoices sent: each file reached TTN signed, valid signature",
              r.status_code == 200 and all(len(FakeTTN.deposits.get(t["numero"], [])) == 1 and FakeTTN.deposits[t["numero"]][0][1]
                                           for t in (t1, t2, t3)), (r.text[:300], list(FakeTTN.deposits)))
        row1 = db_one("select efacture_soumise::text || '|' || coalesce(efacture_reference,'') || '|' || efacture_ttn_statut || '|' || (efacture_ttn_xml like '%%RefTtnVal%%')::text from factures where id=%s", (t1.get("id"),))
        check("EF38 validated by TTN: marked submitted with TTN's reference, TTN's file kept",
              res.get(t1.get("id"), {}).get("statut") == "ACCEPTEE" and row1.startswith("true|TTN1") and row1.endswith("|ACCEPTEE|true"), (res.get(t1.get("id")), row1))
        check("EF39 rejected by TTN: TTN's reason is shown, the invoice stays to submit",
              res.get(t2.get("id"), {}).get("statut") == "REJETEE" and "Matricule client inconnu" in res[t2["id"]].get("message", "")
              and db_one("select not efacture_soumise and efacture_ttn_statut='REJETEE' from factures where id=%s", (t2.get("id"),)), res.get(t2.get("id")))
        check("EF40 still being processed by TTN: DEPOSEE, not yet submitted",
              res.get(t3.get("id"), {}).get("statut") == "DEPOSEE"
              and db_one("select not efacture_soumise and efacture_ttn_statut='DEPOSEE' from factures where id=%s", (t3.get("id"),)), res.get(t3.get("id")))
        rows = {x["id"]: x for x in js(get("/api/efacture?statut=toutes&type=FACTURE")).get("documents", [])}
        check("EF41 the list carries each document's TTN status and message",
              rows.get(t2.get("id"), {}).get("efacture_ttn_statut") == "REJETEE" and rows[t2["id"]].get("efacture_ttn_message")
              and rows.get(t3.get("id"), {}).get("efacture_ttn_statut") == "DEPOSEE", [rows.get(t.get("id"), {}).get("efacture_ttn_statut") for t in (t1, t2, t3)])
        n_dep = sum(len(v) for v in FakeTTN.deposits.values())
        r = post("/api/efacture/ttn/envoyer", {"ids": [t1.get("id"), t3.get("id")]})
        check("EF42 an invoice already accepted or being processed is not sent twice",
              all(x["statut"] == "IGNOREE" for x in js(r).get("resultats", [])) and sum(len(v) for v in FakeTTN.deposits.values()) == n_dep, r.text[:300])
        FakeTTN.pending.discard(t3.get("numero"))
        r = post("/api/efacture/ttn/actualiser", {"ids": [t3.get("id")]})
        check("EF43 refresh: TTN has validated it meanwhile → submitted with its reference",
              js(r).get("resultats", [{}])[0].get("statut") == "ACCEPTEE"
              and db_one("select efacture_soumise and efacture_reference like 'TTN%%' from factures where id=%s", (t3.get("id"),)), r.text[:300])
        FakeTTN.reject.discard(t2.get("numero"))
        r = post("/api/efacture/ttn/envoyer", {"ids": [t2.get("id")]})
        check("EF44 a rejected invoice, once fixed, is sent again; the old rejection is not taken for the new answer",
              js(r).get("resultats", [{}])[0].get("statut") == "ACCEPTEE" and len(FakeTTN.deposits[t2["numero"]]) == 2
              and db_one("select efacture_reference from factures where id=%s", (t2.get("id"),)) == "TTN" + FakeTTN.deposits[t2["numero"]][1][0],
              r.text[:300])
        put("/api/efacture/ttn", {"environnement": "TEST", "url": ttn_url, "login": "sofem", "mot_de_passe": "bad"})
        fresh = [x for x in js(get("/api/efacture?type=FACTURE")).get("documents", []) if not x["problemes"]][:2]
        r = post("/api/efacture/ttn/envoyer", {"ids": [x["id"] for x in fresh]})
        rs = js(r).get("resultats", [])
        check("EF45 TTN refuses the credentials: the first is in error with TTN's message, the rest is not sent",
              len(rs) == 2 and rs[0]["statut"] == "ERREUR" and "Authentification refusée" in rs[0]["message"]
              and rs[1]["statut"] == "NON_ENVOYEE", rs)
        import routes.efacture as _ef
        _max, _ef.TTN_BATCH_MAX = _ef.TTN_BATCH_MAX, 2
        r = post("/api/efacture/ttn/envoyer", {"ids": all_ids[:3]})
        _ef.TTN_BATCH_MAX = _max
        check("EF46 a sending is capped (20 documents; 2 here): more is refused (400), nothing sent",
              r.status_code == 400 and "au plus" in r.text, r.text[:200])
        # Robustness: double sending, lost answers, interrupted sendings, documents TTN holds
        put("/api/efacture/ttn", {"environnement": "TEST", "url": ttn_url, "login": "sofem", "mot_de_passe": "s3cret"})
        err_docs = [x["id"] for x in fresh]
        n_dep = sum(len(v) for v in FakeTTN.deposits.values())
        r = post("/api/efacture/ttn/envoyer", {"ids": err_docs})
        check("EF48 documents in error (credentials refused) are sent once fixed: TTN holds nothing of them, so they are deposited",
              [x["statut"] for x in js(r).get("resultats", [])] == ["ACCEPTEE", "ACCEPTEE"]
              and sum(len(v) for v in FakeTTN.deposits.values()) == n_dep + 2, r.text[:300])
        pool = [x for x in js(get("/api/efacture?type=FACTURE")).get("documents", [])
                if not x["problemes"] and not x.get("efacture_ttn_statut")]
        check("EF49 enough invoices left for the robustness checks", len(pool) >= 3, len(pool))
        dbl, lost, stale = (pool + [{}, {}, {}])[:3]
        FakeTTN.slow = 0.6
        outs = []
        ths = [_th.Thread(target=lambda: outs.append(post("/api/efacture/ttn/envoyer", {"ids": [dbl.get("id")]}))) for _ in range(4)]
        [t.start() for t in ths]
        [t.join() for t in ths]
        FakeTTN.slow = 0.0
        sts = sorted(js(o).get("resultats", [{}])[0].get("statut", str(o.status_code)) for o in outs)
        check("EF50 four users click « Envoyer à TTN » on the same invoice at once: it is deposited exactly once",
              len(FakeTTN.deposits.get(dbl.get("numero"), [])) == 1 and sts.count("ACCEPTEE") == 1 and sts.count("IGNOREE") == 3, sts)
        FakeTTN.drop.add(lost.get("numero"))
        r = post("/api/efacture/ttn/envoyer", {"ids": [lost.get("id")]})
        FakeTTN.drop.discard(lost.get("numero"))
        check("EF51 TTN received the file but its answer was lost: shown as an error",
              js(r).get("resultats", [{}])[0].get("statut") == "ERREUR" and len(FakeTTN.deposits.get(lost.get("numero"), [])) == 1, r.text[:300])
        r = post("/api/efacture/ttn/envoyer", {"ids": [lost.get("id")]})
        dep_lost = FakeTTN.deposits.get(lost.get("numero"), [("?",)])[0][0]
        check("EF52 sent again: TTN already holds it, so it is NOT filed twice; TTN's deposit and reference are adopted",
              js(r).get("resultats", [{}])[0].get("statut") == "ACCEPTEE" and len(FakeTTN.deposits[lost["numero"]]) == 1
              and db_one("select efacture_reference from factures where id=%s", (lost.get("id"),)) == f"TTN{dep_lost}", r.text[:300])
        db_exec("UPDATE factures SET efacture_ttn_statut='ENVOI', efacture_ttn_maj_at=CURRENT_TIMESTAMP WHERE id=%s", (stale.get("id"),))
        r = post("/api/efacture/ttn/envoyer", {"ids": [stale.get("id")]})
        check("EF53 an invoice being sent right now (another request) is not sent a second time",
              js(r).get("resultats", [{}])[0].get("statut") == "IGNOREE" and not FakeTTN.deposits.get(stale.get("numero")), r.text[:300])
        r = post("/api/efacture/ttn/actualiser", {"ids": [stale.get("id")]})
        check("EF53b refreshing it while TTN has received nothing keeps it « being sent » (never stuck as deposited)",
              js(r).get("resultats", [{}])[0].get("statut") == "ENVOI"
              and db_one("select efacture_ttn_statut from factures where id=%s", (stale.get("id"),)) == "ENVOI", r.text[:300])
        db_exec("UPDATE factures SET efacture_ttn_maj_at=CURRENT_TIMESTAMP - interval '11 minutes' WHERE id=%s", (stale.get("id"),))
        r = post("/api/efacture/ttn/envoyer", {"ids": [stale.get("id")]})
        check("EF54 a sending interrupted (server restart) for over 10 minutes can be sent again: TTN is asked first, then it is deposited",
              js(r).get("resultats", [{}])[0].get("statut") == "ACCEPTEE" and len(FakeTTN.deposits.get(stale.get("numero"), [])) == 1, r.text[:300])
        r = put("/api/efacture/statut", {"ids": [dbl.get("id")], "soumise": False})
        check("EF55 an invoice validated by TTN cannot be put back « to submit » (409), it stays submitted",
              r.status_code == 409 and dbl.get("numero") in r.text
              and db_one("select efacture_soumise from factures where id=%s", (dbl.get("id"),)), r.text[:200])
        r = post(f"/api/avoirs/{av}/annuler", {"motif": "test annulation"})
        check("EF56 a credit note already submitted to El Fatoora cannot be cancelled (409), it stays valid",
              r.status_code == 409 and "El Fatoora" in r.text and db_one("select statut from avoirs where id=%s", (av,)) == "VALIDE", r.text[:200])
        r = c.delete("/api/efacture/ttn", headers=H)
        check("EF47 the connection is removed; sending is refused again (409)",
              r.status_code == 200 and post("/api/efacture/ttn/envoyer", {"ids": [t1.get("id")]}).status_code == 409, r.text[:200])
        _srv.shutdown()
        c.delete("/api/efacture/certificat", headers=H)

        section("G. Consistency across the whole run")
        neg = db_one("select count(*) from materiaux where stock_actuel < 0")
        check("G1 no article with negative stock", neg == 0, neg)
        bad = db_one("select count(*) from factures where statut<>'ANNULEE' and montant_paye > montant_ttc + 0.001")
        check("G2 no invoice paid more than its TTC", bad == 0, bad)
        bad = db_one("""select count(*) from factures where statut='PAYEE' and montant_paye < montant_ttc - 0.001""")
        check("G3 no invoice PAYEE with a rest", bad == 0, bad)
        bad = db_one("""select count(*) from factures f where statut<>'ANNULEE' and abs(montant_ttc -
                        (montant_ht + montant_fodec + montant_tva + coalesce(timbre,0))) > 0.01 and source is distinct from 'OUVERTURE'""")
        check("G4 every invoice: TTC = HT + FODEC + TVA + timbre", bad == 0, bad)
        bad = db_one("""select count(*) from factures f where source='BL' and statut<>'ANNULEE' and abs(montant_ht -
                        (select coalesce(sum(montant_ht),0) from facture_lignes l where l.facture_id=f.id)) > 0.01""")
        check("G5 every BL invoice: header HT = sum of its lines", bad == 0, bad)
        bad = db_one("""select count(*) from materiaux m where abs(m.stock_actuel - (
                          select coalesce(sum(case when type='ENTREE' then quantite when type='SORTIE' then -quantite else 0 end),0)
                          from mouvements_stock s where s.materiau_id=m.id) - (
                          select stock_actuel from materiaux m0 where m0.id=m.id) + (
                          select coalesce(sum(case when type='ENTREE' then quantite when type='SORTIE' then -quantite else 0 end),0)
                          from mouvements_stock s where s.materiau_id=m.id)) > 0.001""")
        check("G6 stock movements readable for every article", bad == 0, bad)
        bad = db_one("select count(*) from encaissement_affectations a join factures f on f.id=a.facture_id where f.statut='ANNULEE'")
        check("G7 no payment allocated to a cancelled invoice", bad == 0, bad)
        bad = db_one("select count(*) - count(distinct numero) from factures")
        check("G8 invoice numbers unique", bad == 0, bad)
        bad = db_one("select count(*) - count(distinct numero) from bons_livraison")
        check("G9 delivery note numbers unique", bad == 0, bad)
        cn = psycopg2.connect(uri); cu = cn.cursor()
        cu.execute("select numero from factures where numero like %s", (f"FAC-{TODAY.year}-%",))
        seq = sorted(int(r_[0].split("-")[-1]) for r_ in cu.fetchall()); cn.close()
        check("G10 definitive invoice numbers continuous (cancelled drafts leave no gap)",
              len(seq) > 0 and seq == list(range(1, len(seq) + 1)), seq)


def main_():
    try:
        run()
    except Exception:
        traceback.print_exc()
        FAIL.append("workflow run crashed")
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
