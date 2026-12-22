"""Regression checks for the bugs found by the role-based user tests (production manager,
CFO, sales manager, HR manager), on a THROWAWAY database.

    python backend/tests/usertest_regressions_check.py

Never touches Neon/production: an embedded PostgreSQL (pgserver) in a temp dir, schema
built by the migrations only, deleted afterwards. Each check names the report bug it
guards (P = production, S = sales, F = finance, H = HR).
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

tmp = tempfile.mkdtemp(prefix="sofem_ut_")
srv = pgserver.get_server(tmp, cleanup_mode="delete")
uri = srv.get_uri()
os.environ["DATABASE_URL"] = uri
os.environ.setdefault("SECRET_KEY", "usertest-secret")
os.environ.setdefault("ALLOW_PIN_LOGIN", "1")
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"

import psycopg2  # noqa: E402

import tn_time  # noqa: E402,F401

PASS, FAIL = [], []
TODAY = date.today()


EXTRA_SECTIONS = []   # later sections (sales, finance, HR) register here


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


class Client:
    """A signed-in user: get/post/put/delete with its own token."""

    def __init__(self, c, token):
        self.c, self.h = c, {"Authorization": "Bearer " + token}

    def get(self, path, **kw):
        return self.c.get(path, headers=self.h, **kw)

    def post(self, path, body=None, **kw):
        return self.c.post(path, headers=self.h, json=body if body is not None else {}, **kw)

    def put(self, path, body=None, **kw):
        return self.c.put(path, headers=self.h, json=body if body is not None else {}, **kw)

    def delete(self, path, body=None, **kw):
        return self.c.request("DELETE", path, headers=self.h, json=body, **kw)


def js(r):
    try:
        return r.json()
    except Exception:
        return {}


def run():
    from fastapi.testclient import TestClient
    import auth
    import main
    import rate_limit as rl

    with TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost") as c:
        pins = iter(range(4100, 4999, 7))

        def user(username, role, nom="Test", prenom=None):
            pin = str(next(pins))
            db_exec("""INSERT INTO users (username,nom,prenom,role,pin_hash,actif) VALUES (%s,%s,%s,%s,%s,TRUE)""",
                    (username, nom, prenom or username, role, auth.hash_pin(pin)))
            rl.clear_all_for_tests()
            r = c.post("/api/auth/login", json={"pin": pin, "username": username})
            return Client(c, r.json()["token"]), db_one("select id from users where username=%s", (username,))

        A, _ = user("ut_admin", "ADMIN")
        chef, chef_id = user("ut_chef", "CHEF_ATELIER", "Chef", "Karim")
        chef2, chef2_id = user("ut_chef2", "CHEF_ATELIER", "Autre", "Chef")
        qual, _ = user("ut_qual", "QUALITY_MANAGER")

        for k, v in (("tva_rate", "19"), ("fodec_rate", "1"), ("timbre_montant", "1"), ("delai_paiement_jours", "30")):
            db_exec("""INSERT INTO settings (cle, valeur, type, groupe) VALUES (%s,%s,'number','Finance')
                       ON CONFLICT (cle) DO UPDATE SET valeur=EXCLUDED.valeur""", (k, v))

        # ── master data ──────────────────────────────────────────────────
        cl = js(A.post("/api/clients", {"nom": "Client UT", "matricule_fiscal": "1234567A/A/M/000",
                                         "ville": "Sfax"})).get("id")
        mat = js(A.post("/api/materiaux", {"nom": "Tôle UT", "unite": "kg", "stock_actuel": 100, "prix_unitaire": 5})).get("id")
        prod = js(A.post("/api/produits", {"nom": "Armoire UT", "prix_vente_ht": 1000})).get("id")
        A.put(f"/api/produits/{prod}/bom", [{"materiau_id": mat, "quantite_par_unite": 2}])
        op1 = js(A.post("/api/operateurs", {"nom": "Ben Salah", "prenom": "Mohamed", "specialite": "Soudeur",
                                             "taux_horaire": 10, "type_taux": "HORAIRE"})).get("id")
        mach = js(A.post("/api/machines", {"code": "SOU-UT", "nom": "Poste soudure UT", "type": "Soudure"})).get("id")
        mach2 = js(A.post("/api/machines", {"code": "LAS-UT", "nom": "Laser UT", "type": "Découpe"})).get("id")
        check("master data created", all([cl, mat, prod, op1, mach, mach2]), (cl, mat, prod, op1, mach, mach2))
        due = (TODAY + timedelta(days=10)).isoformat()

        # ═════════════════════════════════════════════════════════════════
        section("P. Production (chef d'atelier)")
        r = chef.post("/api/of", {"produit_id": prod, "quantite": 2, "date_echeance": due, "client_id": cl,
                                  "operations": [{"operation_nom": "Soudage", "machine_id": mach, "operateur_ids": [op1]},
                                                 {"operation_nom": "Peinture"}]})
        of1 = js(r).get("id")
        check("P1 the workshop chief creates an OF", r.status_code == 201 and of1, f"{r.status_code} {r.text[:200]}")
        check("P1 he leads the OF he created", db_one("select chef_projet_id from ordres_fabrication where id=%s", (of1,)) == chef_id)
        r = chef.post("/api/of", {"produit_id": prod, "quantite": 1, "date_echeance": due, "chef_projet_id": chef2_id})
        check("P1 a chief cannot hand an OF to another chief", r.status_code == 403, r.status_code)
        r = chef.get("/api/of/chefs")
        check("P4 the OF form lists the workshop chiefs without the admin-only user list",
              r.status_code == 200 and {x["id"] for x in js(r)} >= {chef_id, chef2_id}, f"{r.status_code} {r.text[:150]}")

        ops = js(chef.get(f"/api/of/{of1}/operations"))
        check("P2 the operation list carries the operation name (edit form)", ops and ops[0].get("nom") == "Soudage", ops)
        r = chef.post(f"/api/of/{of1}/operations", {"operation_nom": "Contrôle", "operateur_ids": []})
        new_op = js(r).get("id")
        check("P3 the chief adds an operation", r.status_code == 201, f"{r.status_code} {r.text[:150]}")
        r = chef.put(f"/api/of/{of1}/operations/{ops[1]['id']}/operateurs", [op1])
        check("P3 the chief assigns operators", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
        r = chef.delete(f"/api/of/{of1}/operations/{new_op}")
        check("P3 the chief deletes a pending operation", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
        r = chef.put(f"/api/of/{of1}/bom", [{"materiau_id": mat, "quantite_requise": 5}])
        check("P3 the chief edits the OF materials", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
        r = chef.post(f"/api/of/{of1}/duplicate", {"quantite": 1})
        dup = js(r).get("id")
        check("P3 the chief duplicates an OF", r.status_code in (200, 201) and dup, f"{r.status_code} {r.text[:150]}")
        r = chef.put(f"/api/of/{of1}/full", {"produit_id": prod, "quantite": 3, "date_echeance": due, "client_id": cl,
                                             "operations": [{"operation_nom": "Soudage", "machine_id": mach, "operateur_ids": [op1]},
                                                            {"operation_nom": "Peinture"}],
                                             "bom_overrides": [{"materiau_id": mat, "quantite_requise": 2}]})
        check("P2 a full edit of an OF with operations is saved", r.status_code == 200, f"{r.status_code} {r.text[:150]}")

        # Scope: an unassigned OF is visible to the chief; another chief's OF is not
        of_free = js(A.post("/api/of", {"produit_id": prod, "quantite": 1, "date_echeance": due})).get("id")
        of_other = js(A.post("/api/of", {"produit_id": prod, "quantite": 1, "date_echeance": due,
                                         "chef_projet_id": chef2_id})).get("id")
        ids = {o["id"] for o in js(chef.get("/api/of"))}
        check("P4 the chief's list holds his OFs and the unassigned ones, not another chief's",
              of1 in ids and of_free in ids and of_other not in ids, ids)
        dash = js(chef.get("/api/dashboard"))
        mine_active = db_one("""select count(*) from ordres_fabrication where statut in ('DRAFT','APPROVED','IN_PROGRESS')
                                and (chef_projet_id=%s or chef_projet_id is null)""", (chef_id,))
        check("P4 the chief's dashboard counts the same OFs as his list", dash.get("ordres_actifs") == mine_active,
              (dash.get("ordres_actifs"), mine_active))
        r = chef.get(f"/api/of/{of_other}/operations")
        check("P7 another chief's OF operations are refused (403)", r.status_code == 403, r.status_code)
        r = chef.get(f"/api/of/{of_other}/bom")
        check("P7 another chief's OF materials are refused (403)", r.status_code == 403, r.status_code)
        o_ops = js(A.get(f"/api/of/{of_other}/operations"))
        A.post(f"/api/of/{of_other}/operations", {"operation_nom": "Découpe"})
        A.put(f"/api/of/{of_other}", {"statut": "APPROVED"})
        o_op = js(A.get(f"/api/of/{of_other}/operations"))[0]["id"]
        r = chef.put(f"/api/of/{of_other}/operations/{o_op}", {"statut": "IN_PROGRESS"})
        check("P7 the chief cannot start an operation of another chief's OF", r.status_code == 403, r.status_code)
        r = qual.post("/api/of", {"produit_id": prod, "quantite": 1, "date_echeance": due})
        check("P3 a read-only role still cannot create an OF", r.status_code == 403, r.status_code)

        # Status machine
        A.put(f"/api/of/{of1}", {"statut": "APPROVED"})
        ops = js(A.get(f"/api/of/{of1}/operations"))
        r = A.put(f"/api/of/{of1}/operations/{ops[0]['id']}", {"statut": "IN_PROGRESS"})
        check("P5 an operation starts (OF in progress)", r.status_code == 200 and
              db_one("select statut from ordres_fabrication where id=%s", (of1,)) == "IN_PROGRESS", r.text[:150])
        r = A.put(f"/api/of/{of1}", {"statut": "COMPLETED"})
        check("P5 an OF cannot be completed while operations are open (names them)",
              r.status_code == 409 and "Soudage" in r.text, f"{r.status_code} {r.text[:200]}")
        r = A.put(f"/api/of/{of1}", {"statut": "EN_VACANCES"})
        check("P6 an invented status is refused", r.status_code == 400, r.status_code)
        r = A.put(f"/api/of/{of1}", {"statut": "DRAFT"})
        check("P6 an OF in progress cannot go back to draft", r.status_code == 409, r.status_code)
        r = A.put(f"/api/of/{of1}", {"statut": "CANCELLED"})
        check("P6 cancelling goes through the cancel route (stock is put back there)", r.status_code == 409, r.status_code)
        r = A.put(f"/api/of/{dup}/cancel", {"reason": "Erreur de saisie"})
        check("P6 the duplicate is cancelled", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
        r = A.put(f"/api/of/{dup}", {"statut": "IN_PROGRESS"})
        check("P6 a cancelled OF cannot restart", r.status_code == 409, r.status_code)
        r = A.put(f"/api/of/{of1}/full", {"produit_id": prod, "quantite": 9, "date_echeance": due,
                                          "operations": [], "bom_overrides": []})
        check("P2 an OF in progress keeps its quantity, operations and materials", r.status_code == 409 and
              db_one("select count(*) from of_operations where of_id=%s", (of1,)) == 2, f"{r.status_code} {r.text[:150]}")

        # Pause (operator screen) is stored on the server and left out of the duration
        r = A.put(f"/api/of/{of1}/operations/{ops[0]['id']}", {"pause": True})
        check("P13 a pause is recorded on the server",
              r.status_code == 200 and db_one("select pause_debut is not null from of_operations where id=%s", (ops[0]["id"],)),
              r.text[:150])
        db_exec("update of_operations set debut = now() - interval '30 minutes', pause_debut = now() - interval '20 minutes' where id=%s",
                (ops[0]["id"],))
        A.put(f"/api/of/{of1}/operations/{ops[0]['id']}", {"pause": False})
        A.put(f"/api/of/{of1}/operations/{ops[0]['id']}", {"statut": "COMPLETED"})
        dur = db_one("select duree_reelle from of_operations where id=%s", (ops[0]["id"],))
        check("P13 the pause time is left out of the operation's duration (30 min − 20 min pause)", dur in (9, 10, 11), dur)

        # Machines out of service and planning conflicts
        A.put(f"/api/machines/{mach2}", {"statut": "EN_PANNE"})
        if db_one("select statut from machines where id=%s", (mach2,)) != "EN_PANNE":
            db_exec("update machines set statut='EN_PANNE' where id=%s", (mach2,))
        A.put(f"/api/of/{of1}/operations/{ops[1]['id']}", {"machine_id": mach2})
        r = A.put(f"/api/of/{of1}/operations/{ops[1]['id']}", {"statut": "IN_PROGRESS"})
        check("P9 an operation cannot start on a broken-down machine", r.status_code == 409, f"{r.status_code} {r.text[:150]}")
        d = (TODAY + timedelta(days=3)).isoformat()
        r = chef.post("/api/planning", {"of_id": of1, "machine_id": mach2, "date_debut": f"{d}T08:00", "date_fin": f"{d}T10:00"})
        check("P9 a broken-down machine takes no production slot", r.status_code == 409, f"{r.status_code} {r.text[:150]}")
        s1 = js(chef.post("/api/planning", {"of_id": of1, "machine_id": mach, "operateur_id": op1,
                                            "date_debut": f"{d}T08:00", "date_fin": f"{d}T12:00"})).get("id")
        r = chef.post("/api/planning", {"of_id": of_free, "operateur_id": op1, "date_debut": f"{d}T09:00", "date_fin": f"{d}T11:00"})
        check("P8 the same operator cannot be planned twice at once", r.status_code == 409, f"{r.status_code} {r.text[:150]}")
        s2 = js(chef.post("/api/planning", {"of_id": of_free, "date_debut": f"{d}T09:00", "date_fin": f"{d}T11:00"})).get("id")
        r = chef.put(f"/api/planning/{s2}", {"machine_id": mach})
        check("P8 editing a slot onto a busy machine is refused like a new slot", s1 and s2 and r.status_code == 409,
              f"{s1} {s2} {r.status_code} {r.text[:150]}")
        r = chef.put(f"/api/planning/{s2}", {"date_fin": f"{d}T07:00"})
        check("P8 a slot ending before it starts is refused on edit too", r.status_code == 400, r.status_code)

        # MRP counts the open purchase requests
        db_exec("update materiaux set reorder_point=500, reorder_qty=0 where id=%s", (mat,))
        before = next((x for x in js(A.get("/api/mrp/run"))["rows"] if x["id"] == mat), {})
        A.post("/api/mrp/create-da", {"materiau_id": mat, "quantite": before.get("suggested_qty")})
        after = next((x for x in js(A.get("/api/mrp/run", params={"include_ok": True}))["rows"] if x["id"] == mat), {})
        check("P10 after creating the suggested requests, MRP suggests nothing more for that item",
              before.get("suggested_qty", 0) > 0 and after.get("suggested_qty") == 0 and after.get("requested", 0) > 0,
              (before, after))

        # Operator messages reach the chief
        opu, _ = user("ut_oper", "OPERATOR", "Ben Salah", "Mohamed")
        db_exec("update users set operateur_id=%s where username='ut_oper'", (op1,))
        rl.clear_all_for_tests()
        r = opu.post(f"/api/dashboard/operator/{op1}/message", {"type": "ISSUE", "message": "Buse laser encrassée"})
        items = js(chef.get("/api/notifications")).get("items", [])
        check("P11 an operator's problem report shows in the chief's notifications",
              r.status_code == 200 and any(i.get("type") == "atelier" and "Buse laser" in (i.get("detail") or "") for i in items),
              (r.status_code, items[:3]))

        # Operator screen materials: from the OF's own list
        of3 = js(A.post("/api/of", {"produit_id": prod, "quantite": 4, "date_echeance": due,
                                    "operations": [{"operation_nom": "Découpe", "operateur_ids": [op1]}]})).get("id")
        A.put(f"/api/of/{of3}", {"statut": "APPROVED"})
        mats = js(opu.get(f"/api/dashboard/operator/{op1}/material-status"))
        check("P14 the operator screen lists the current OF's materials",
              mats.get("materials") and mats["materials"][0]["name"] == "Tôle UT", mats)

        # Maintenance numbering never repeats after a delete
        mk = lambda t: js(A.post("/api/maintenance", {"machine_id": mach, "type_maintenance": "PREVENTIVE", "titre": t,
                                                      "priorite": "NORMALE", "statut": "PLANIFIE"}))
        m1, m2, m3 = mk("a"), mk("b"), mk("c")
        A.delete(f"/api/maintenance/{m2.get('id')}")
        m4 = mk("Contrôle jeu broche")
        nums = [m1.get("om_numero"), m3.get("om_numero"), m4.get("om_numero")]
        check("P16 a new maintenance order after a delete gets a fresh number and keeps its title",
              len(set(nums)) == 3 and None not in nums and
              db_one("select titre from ordres_maintenance where id=%s", (m4.get("id"),)) == "Contrôle jeu broche", (nums, m4))

        # OF delivery note: customer's address (city), never a hard-coded one; shown on the OF
        bl_addr = db_one("select adresse from bons_livraison where of_id=%s", (of1,))
        check("P20/S10 the OF's delivery note is addressed to the customer's city",
              bl_addr is not None and "Sfax" in bl_addr and "Sidi Salem" not in bl_addr, bl_addr)
        check("P20 the OF detail names its delivery note", js(A.get(f"/api/of/{of1}")).get("bl_numero"),
              js(A.get(f"/api/of/{of1}")).get("bl_numero"))

        # Sales numbering: a deleted quote's number is never handed out again
        d1 = js(A.post("/api/devis", {"client_id": cl, "lignes": [{"designation": "x", "quantite": 1, "prix_unitaire_ht": 10}]}))
        A.delete(f"/api/devis/{d1.get('id')}")
        d2 = js(A.post("/api/devis", {"client_id": cl, "lignes": [{"designation": "y", "quantite": 1, "prix_unitaire_ht": 10}]}))
        check("S15 a deleted quote's number is not reused", d1.get("numero") and d2.get("numero") and d1["numero"] != d2["numero"],
              (d1.get("numero"), d2.get("numero")))

        globals()["CTX"] = dict(A=A, chef=chef, qual=qual, user=user, cl=cl, mat=mat, prod=prod, op1=op1, mach=mach, due=due)
        for fn in EXTRA_SECTIONS:
            fn(CTX)




def sales_section(X):
    """S = sales manager report, plus the finance tax bugs F3, F4, F10, F12 (one tax engine)."""
    section("S. Sales (quotes, orders, deliveries, tax engine)")
    A, user, cl = X["A"], X["user"], X["cl"]
    due = X["due"]

    def prod(nom, prix, **kw):
        r = A.post("/api/produits", dict({"nom": nom, "prix_vente_ht": prix}, **kw))
        return js(r).get("id") or db_one("select max(id) from produits where nom=%s", (nom,))

    def quote(client_id, lignes):
        return A.post("/api/devis", {"client_id": client_id, "lignes": lignes})

    def order_from(lignes, client_id=cl):
        d = js(quote(client_id, lignes)).get("id")
        A.put(f"/api/devis/{d}/statut", {"statut": "ENVOYE"})
        A.put(f"/api/devis/{d}/statut", {"statut": "ACCEPTE"})
        return js(A.post(f"/api/devis/{d}/convert")).get("id")

    p19 = prod("Moule UT", 1234.567)
    p7 = prod("Pièce UT 7%", 99.999, taux_tva=7)
    p13 = prod("Maintenance UT", 50, taux_tva=13, soumis_fodec=False)
    portail = prod("Portail UT", 2450.5)

    # F3/S5 one VAT rate and FODEC flag per line; F10 no FODEC on a service line
    r = quote(cl, [{"produit_id": p19, "designation": "Moule", "quantite": 3, "prix_unitaire_ht": 1234.567},
                   {"produit_id": p7, "designation": "Pièce", "quantite": 7, "prix_unitaire_ht": 99.999},
                   {"produit_id": p13, "designation": "Maintenance", "quantite": 2.5, "prix_unitaire_ht": 333.335},
                   {"designation": "Transport Sfax", "quantite": 1, "prix_unitaire_ht": 120}])
    d = js(r)
    # 19 %: 3703.701 + transport 120 (service: no FODEC); 7 %: 699.993; 13 % (no FODEC): 833.338
    fodec = round(3703.701 * 0.01, 3) + round(699.993 * 0.01, 3)
    tva = round((3703.701 + 120 + 37.037) * 0.19, 3) + round((699.993 + 7.0) * 0.07, 3) + round(833.338 * 0.13, 3)
    check("F12/S12 a line is rounded half-up to the millime (2.5 × 333.335 = 833.338)",
          db_one("select montant_ht from devis_lignes where devis_id=%s and designation='Maintenance'", (d.get("id"),)) is not None
          and f3(db_one("select montant_ht from devis_lignes where devis_id=%s and designation='Maintenance'", (d.get("id"),))) == 833.338)
    check("F3/S5 each line keeps its product's VAT rate and FODEC flag; F10 no FODEC on transport",
          f3(d.get("montant_fodec")) == f3(fodec) and f3(d.get("montant_tva")) == f3(tva),
          (d.get("montant_fodec"), fodec, d.get("montant_tva"), tva))
    r = A.get(f"/api/devis/{d.get('id')}/proforma/pdf")
    check("F3 the pro-forma prints", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)

    # F4/S4 export customer: no VAT, no FODEC, no stamp, on the quote and the order
    exp = js(A.post("/api/clients", {"nom": "Bâtiment Lyon UT", "pays": "France", "regime_tva": "EXPORT"})).get("id")
    r = quote(exp, [{"produit_id": portail, "designation": "Portail", "quantite": 1, "prix_unitaire_ht": 1000}])
    dx = js(r)
    check("F4/S4 an export quote is 1 000 HT = 1 000 TTC (no FODEC, no stamp)",
          f3(dx.get("montant_ttc")) == 1000.0 and f3(dx.get("montant_fodec")) == 0 and f3(dx.get("timbre")) == 0, dx)
    # the printed quote shows each line's VAT rate next to its price, and the VAT and TTC totals
    txt = _pdf_text(A.get(f"/api/devis/{d.get('id')}/pdf").content)
    check("Q1 the quote PDF has a VAT column with the line rates, the VAT total and the TTC",
          "TVA" in txt and "19 %" in txt and "TTC" in txt, txt[:300])
    txt = _pdf_text(A.get(f"/api/devis/{dx.get('id')}/pdf").content)
    check("Q1 an export quote prints its lines at 0 % VAT", "0 %" in txt and "19 %" not in txt, txt[:300])

    # S1 the OF bills the order's price, not the catalogue price; 12.5 ordered → 13 made, same total
    cmd = order_from([{"produit_id": portail, "designation": "Portail", "quantite": 2, "prix_unitaire_ht": 2300},
                      {"produit_id": p19, "designation": "Garde-corps", "quantite": 12.5, "prix_unitaire_ht": 176.463}])
    r = A.post(f"/api/commandes-client/{cmd}/create-ofs")
    check("S1 production launched from the order", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    snap = db_one("select produit_prix_snapshot from ordres_fabrication where commande_id=%s and produit_id=%s", (cmd, portail))
    check("S1 the OF keeps the negotiated price (2 300, not 2 450.5)", f3(snap) == 2300.0, snap)
    q13, pu13 = (db_one("select quantite from ordres_fabrication where commande_id=%s and produit_id=%s", (cmd, p19)),
                 db_one("select produit_prix_snapshot from ordres_fabrication where commande_id=%s and produit_id=%s", (cmd, p19)))
    check("S1 12.5 ordered → 13 made, at the order's unit price", q13 == 13 and f3(pu13) == 176.463, (q13, pu13))
    blq = db_one("select bl.quantite from bons_livraison bl join ordres_fabrication o on o.id = bl.of_id "
                 "where o.commande_id=%s and o.produit_id=%s", (cmd, p19))
    check("S1 its delivery note delivers the 12,5 ordered", blq is None or f3(blq) == 12.5, blq)

    # S9 the OF invoice is due on the customer's own term
    db_exec("update clients set delai_paiement_jours=60 where id=%s", (cl,))
    of_p = db_one("select id from ordres_fabrication where commande_id=%s and produit_id=%s", (cmd, portail))
    db_exec("update ordres_fabrication set statut='COMPLETED' where id=%s", (of_p,))
    r = A.post(f"/api/factures/from-of/{of_p}", {"date_facture": TODAY.isoformat()})
    f = js(r)
    check("S1 the OF invoice is 2 × 2 300 = 4 600 HT", f3(f.get("montant_ht")) == 4600.0, f"{r.status_code} {r.text[:200]}")
    check("S9 the OF invoice is due at the customer's 60 days, not the company's 30",
          str(f.get("date_echeance"))[:10] == (TODAY + timedelta(days=60)).isoformat(), f.get("date_echeance"))
    db_exec("update clients set delai_paiement_jours=NULL where id=%s", (cl,))
    # retest B1: the 13 made are invoiced as ordered, 12,5 × 176,463 = 2 205,788 (not 13 × 169,676)
    of_g = db_one("select id from ordres_fabrication where commande_id=%s and produit_id=%s", (cmd, p19))
    db_exec("update ordres_fabrication set statut='COMPLETED' where id=%s", (of_g,))
    r = A.post(f"/api/factures/from-of/{of_g}", {"date_facture": TODAY.isoformat()})
    fg = js(r)
    ln = db_one("select quantite::text || ' x ' || prix_unitaire_ht::text from facture_lignes where facture_id=%s", (fg.get("id"),))
    check("S1 a 12,5 m order line is invoiced 12,5 × 176,463 = 2 205,788",
          f3(fg.get("montant_ht")) == 2205.788 and ln and ln.startswith("12.5") and "176.463" in ln, (r.status_code, fg.get("montant_ht"), ln))

    # S2 order status machine and cancellation cascade
    db_exec("update ordres_fabrication set statut='IN_PROGRESS' where commande_id=%s and produit_id=%s", (cmd, p19))
    r = A.put(f"/api/commandes-client/{cmd}/statut", {"statut": "ANNULEE", "reason": "Client a annulé"})
    check("S2 an order with an OF running (or invoiced) cannot be cancelled", r.status_code == 409, f"{r.status_code} {r.text[:150]}")
    cmd2 = order_from([{"produit_id": portail, "designation": "Portail", "quantite": 1, "prix_unitaire_ht": 2300}])
    A.post(f"/api/commandes-client/{cmd2}/create-ofs")
    r = A.put(f"/api/commandes-client/{cmd2}/statut", {"statut": "ANNULEE"})
    check("S2 cancelling needs a reason", r.status_code == 400, r.status_code)
    r = A.put(f"/api/commandes-client/{cmd2}/statut", {"statut": "ANNULEE", "reason": "Chantier reporté"})
    check("S2 cancelling the order cancels its OFs not started and their BL",
          r.status_code == 200 and db_one("select count(*) from ordres_fabrication where commande_id=%s and statut<>'CANCELLED'", (cmd2,)) == 0
          and db_one("select count(*) from bons_livraison where commande_id=%s and statut not in ('ANNULE','CANCELLED')", (cmd2,)) == 0,
          f"{r.status_code} {r.text[:150]}")
    r = A.put(f"/api/commandes-client/{cmd2}/statut", {"statut": "FACTUREE"})
    check("S2 a cancelled order cannot be marked invoiced", r.status_code == 409, r.status_code)

    # S3 no delivery above the BL / the order; S14 partly delivered stock order
    m = js(A.post("/api/materiaux", {"nom": "Grille UT", "unite": "pcs", "stock_actuel": 100, "prix_unitaire": 20})).get("id")
    grille = prod("Grille vendue UT", 55, materiau_id=m)
    cmd3 = order_from([{"produit_id": grille, "designation": "Grille", "quantite": 25, "prix_unitaire_ht": 55},
                       {"designation": "Transport Tunis", "quantite": 1, "prix_unitaire_ht": 120}])
    bl = js(A.post(f"/api/bl/from-commande/{cmd3}")).get("id")
    lines = js(A.get(f"/api/bl/{bl}/detail")).get("lignes", [])
    g = next((l for l in lines if l.get("produit_id") == grille), {})
    t = next((l for l in lines if l.get("produit_id") != grille), {})
    r = A.post(f"/api/bl/{bl}/valider", {"lignes": [{"id": g.get("id"), "quantite_livree": 15},
                                                   {"id": t.get("id"), "quantite_livree": 3}]})
    check("S3 delivering 3 transports for 1 planned is refused", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.put(f"/api/bl/{bl}/lignes", {"lignes": [{"produit_id": grille, "commande_ligne_id": g.get("commande_ligne_id"),
                                                    "designation": "Grille", "quantite": 40, "prix_unitaire_ht": 55}]})
    check("S3 a BL line cannot carry more than is left on the order", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.post(f"/api/bl/{bl}/valider", {"lignes": [{"id": g.get("id"), "quantite_livree": 15},
                                                   {"id": t.get("id"), "quantite_livree": 1}]})
    check("S3 a partial delivery within the BL goes through", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
    check("F10 the transport line of the BL is not subject to FODEC (goods only)",
          db_one("select soumis_fodec from bl_lignes where bl_id=%s and produit_id is null", (bl,)) is False
          and db_one("select soumis_fodec from bl_lignes where bl_id=%s and produit_id=%s", (bl, grille)) is not None,
          db_one("select soumis_fodec from bl_lignes where bl_id=%s and produit_id is null", (bl,)))
    cm = js(A.get(f"/api/commandes-client/{cmd3}"))
    cm = cm.get("commande", cm)
    check("S14 a partly delivered stock order reads 'partly delivered', not 'in production'",
          cm.get("statut_global") == "PARTIELLEMENT_LIVREE", cm.get("statut_global"))

    # S6 pricing bounds
    r = A.post("/api/pricing/conditions", {"condition_type": "REMISE_CLIENT", "client_id": cl, "produit_id": portail,
                                           "value_type": "PERCENT", "value": 150})
    check("S6 a discount of 150 % is refused", r.status_code == 400, r.status_code)
    r = A.post("/api/pricing/conditions", {"condition_type": "REMISE_CLIENT", "client_id": cl, "value": -20})
    check("S6 a negative discount is refused", r.status_code == 400, r.status_code)
    r = A.post("/api/pricing/conditions", {"condition_type": "REMISE_CLIENT", "client_id": cl, "value": 5,
                                           "valid_from": "2027-01-01", "valid_to": "2026-01-01"})
    check("S6 an end date before the start date is refused", r.status_code == 400, r.status_code)

    # S7 a quote with a line at price 0 cannot be sent
    dz = js(quote(cl, [{"designation": "Escalier sur mesure", "quantite": 1, "prix_unitaire_ht": 0},
                       {"designation": "Pose", "quantite": 1, "prix_unitaire_ht": 100}])).get("id")
    r = A.put(f"/api/devis/{dz}/statut", {"statut": "ENVOYE"})
    check("S7 a quote with a missing price cannot be sent", r.status_code == 409 and "Escalier" in r.text, f"{r.status_code} {r.text[:150]}")

    # S8 duplicate customers
    r = A.post("/api/clients", {"nom": "Autre nom UT", "matricule_fiscal": "1234567 a/a/m/000"})
    check("S8 a second customer with the same tax id is refused, naming the first", r.status_code == 409 and "Client UT" in r.text,
          f"{r.status_code} {r.text[:150]}")
    r = A.post("/api/clients", {"nom": "client  ut"})
    check("S8 a second customer with the same name (case, spaces) is refused", r.status_code == 409, r.status_code)

    # S15 a sent quote cannot be deleted
    ds = js(quote(cl, [{"designation": "Pose", "quantite": 1, "prix_unitaire_ht": 100}])).get("id")
    A.put(f"/api/devis/{ds}/statut", {"statut": "ENVOYE"})
    r = A.delete(f"/api/devis/{ds}")
    check("S15 a sent quote cannot be deleted (its number is known to the customer)", r.status_code == 409, r.status_code)
    r = A.get(f"/api/devis/{ds}/pdf")
    check("S11 the quote PDF prints", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)


EXTRA_SECTIONS.append(sales_section)


def _find(obj, key):
    """First value of `key` anywhere in a JSON tree."""
    if isinstance(obj, dict):
        if key in obj:
            return obj[key]
        obj = list(obj.values())
    if isinstance(obj, list):
        for v in obj:
            r = _find(v, key)
            if r is not None:
                return r
    return None


def finance_section(X):
    """F = finance report: payments, credit notes, withholding, closing, settings."""
    section("F. Finance (payments, credit notes, RS, closing, settings)")
    A, cl = X["A"], X["cl"]
    today, tomorrow = TODAY.isoformat(), (TODAY + timedelta(days=1)).isoformat()

    def invoice(ttc, statut="ENVOYEE", day=TODAY, client_id=cl, **kw):
        n = db_one("select count(*) from factures") + 1
        cols = dict(numero=f"FAC-UT-{n:04d}", client_id=client_id, date_facture=day, montant_ht=round(ttc / 1.19, 3),
                    taux_tva=19, montant_tva=round(ttc - ttc / 1.19, 3), montant_ttc=ttc, statut=statut, **kw)
        db_exec(f"insert into factures ({','.join(cols)}) values ({','.join(['%s'] * len(cols))})", tuple(cols.values()))
        return db_one("select id from factures where numero=%s", (cols["numero"],))

    # F1 a cheque payment marked cashed: its cheque in the register is cashed too
    f1 = invoice(1190.0)
    r = A.post("/api/encaissements", {"methode": "CHEQUE", "montant": 500, "client_id": cl, "date_paiement": today,
                                      "reference": "CHQ-UT-1", "banque": "BIAT", "affectations": [{"facture_id": f1, "montant_affecte": 500}]})
    enc = js(r).get("id")
    check("F1 cheque payment recorded", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    r = A.put(f"/api/encaissements/{enc}/statut", {"statut": "ENCAISSE"})
    chq = db_one("select statut from cheques where encaissement_id=%s", (enc,))
    check("F1 cashing the payment cashes its cheque in Trésorerie", r.status_code == 200 and chq == "ENCAISSE",
          f"{r.status_code} cheque={chq}")

    # F22 no future-dated payment
    r = A.post("/api/encaissements", {"methode": "VIREMENT", "montant": 10, "client_id": cl, "date_paiement": tomorrow})
    check("F22 a payment dated tomorrow is refused", r.status_code == 400, f"{r.status_code} {r.text[:150]}")

    # F5 credit note: not before its invoice, not in the future
    f5 = invoice(238.0, day=TODAY - timedelta(days=3))
    body = {"facture_id": f5, "motif": "Remise commerciale", "montant_ht": 50, "taux_tva": 19}
    r = A.post("/api/avoirs", dict(body, date_avoir=(TODAY - timedelta(days=10)).isoformat()))
    check("F5 a credit note dated before its invoice is refused", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.post("/api/avoirs", dict(body, date_avoir=tomorrow))
    check("F5 a future-dated credit note is refused", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.post("/api/avoirs", dict(body, date_avoir=today))
    av = js(r).get("id")
    check("F5 a credit note dated today goes through", r.status_code == 201, f"{r.status_code} {r.text[:150]}")
    if av:
        r = A.get(f"/api/avoirs/{av}/pdf")
        check("F24 the credit note prints", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)

    # F14 cancelling a draft invoice cancels its expected withholding
    f14 = invoice(2380.0, statut="BROUILLON")
    db_exec("""insert into retenues_clients (facture_id, client_id, taux, base, montant, statut)
               values (%s,%s,1,2380,23.8,'ATTENDU')""", (f14, cl))
    r = A.put(f"/api/factures/{f14}/statut", {"statut": "ANNULEE", "motif": "Erreur de saisie"})
    check("F14 the draft's withholding is cancelled with it",
          r.status_code == 200 and db_one("select statut from retenues_clients where facture_id=%s", (f14,)) == "ANNULE",
          f"{r.status_code} {r.text[:150]}")

    # F25 a down-payment invoice shows its order in the document chain
    cmd = db_one("select max(id) from commandes_client")
    f25 = invoice(119.0, commande_id=cmd)
    ch = js(A.get(f"/api/document-chain/facture/{f25}"))
    check("F25 the down-payment invoice's chain names its order", (ch.get("commande") or {}).get("id") == cmd, ch.get("commande"))

    # F2/F6 RS proposed on a supplier invoice, base = TTC without the stamp
    db_exec("""insert into fournisseurs (code, nom, soumis_retenue, matricule_fiscal)
               values ('FRS-UT-RS','Acier UT',TRUE,'7654321B/A/M/000')""")
    frs = db_one("select id from fournisseurs where code='FRS-UT-RS'")
    db_exec("""insert into factures_achat (numero, source, fournisseur_id, fournisseur, date_facture, montant_ht, tva, montant_tva,
                                         timbre, montant_ttc, statut)
               values ('FA-UT-RS','BR',%s,'Acier UT',%s,1680.672,19,319.328,1,2001,'NEW')""", (frs, TODAY))
    fa = next((x for x in (js(A.get("/api/achats/fa")) or []) if x.get("numero") == "FA-UT-RS"), {})
    sug = fa.get("retenue_suggeree") or {}
    check("F2 the open supplier invoice proposes its withholding, pre-ticked",
          sug.get("coche") is True and sug.get("nature") == "ACHATS", sug)
    check("F6 the withholding base is TTC without the stamp (2 000), 1 % = 20",
          f3(sug.get("base")) == 2000.0 and f3(sug.get("montant")) == 20.0, sug)

    # F9 the supplier's printed HT / VAT replace ours when they only differ by rounding
    db_exec("""insert into bons_commande (numero, fournisseur_id, fournisseur, statut, montant_total)
               values ('BC-UT-P',%s,'Acier UT','RECU',1234.57)""", (frs,))
    bc = db_one("select id from bons_commande where numero='BC-UT-P'")
    db_exec("""insert into bons_reception (numero, bc_id, statut, date_reception, posted_to_stock) values ('BR-UT-P',%s,'COMPLET',%s,TRUE)""", (bc, TODAY))
    br = db_one("select id from bons_reception where numero='BR-UT-P'")
    db_exec("""insert into br_lignes (br_id, quantite_commandee, quantite_recue, prix_unitaire) values (%s,10,10,123.457)""", (br,))
    r = A.post("/api/achats/fa/from-brs", {"br_ids": [br], "date_facture": today, "taux_tva": 19,
                                           "ht_papier": 1234.57, "tva_papier": 234.568, "montant_papier": 1470.138})
    fp = js(r)
    check("F9 the paper HT / VAT are kept (deductible VAT = the supplier's)",
          r.status_code == 201 and f3(fp.get("montant_ht")) == 1234.57 and f3(fp.get("montant_tva")) == 234.568
          and not fp.get("ecart_papier"), f"{r.status_code} {r.text[:200]}")
    if fp.get("id"):
        check("F9 the invoice lines add up to the paper HT",
              f3(db_one("select sum(montant) from fa_lignes where fa_id=%s", (fp["id"],))) == 1234.57)
    db_exec("update bons_reception set fa_id=NULL where id=%s", (br,))
    db_exec("update factures_achat set statut='ANNULEE' where id=%s", (fp.get("id"),))
    r = A.post("/api/achats/fa/from-brs", {"br_ids": [br], "date_facture": today, "taux_tva": 19, "ht_papier": 1500})
    check("F9 a paper HT far from the reception is refused (fix the prices instead)", r.status_code == 400,
          f"{r.status_code} {r.text[:150]}")

    # F19 analytics counts a receipt priced at confirmation (no snapshot)
    r = A.get("/api/analytics/business")
    check("F19 the year's material purchases include the receipt priced at confirmation",
          (_find(js(r), "depenses_ytd") or 0) >= 1234.57, f"{r.status_code} {_find(js(r), 'depenses_ytd')}")

    # F20 closing: receivables as at the month end, not today's
    prev = (TODAY.replace(day=1) - timedelta(days=1))
    r = A.get(f"/api/cloture/{prev:%Y-%m}")
    cr = _find(js(r), "creances_clients")
    if cr is None:
        cr = _find(js(r), "creances")
    # every payment of this run is dated this month: as at last month's end, nothing was settled yet
    due_then = db_one("""select coalesce(sum(montant_ttc),0) from factures
                         where statut not in ('ANNULEE','BROUILLON') and date_facture <= %s""", (prev,))
    now_all = db_one("""select coalesce(sum(montant_ttc - montant_paye),0) from factures
                        where statut not in ('ANNULEE','BROUILLON')""")
    check("F20 last month's closing shows receivables as at its last day, not today's",
          r.status_code == 200 and cr is not None and abs(float(cr) - float(due_then)) < 0.001
          and abs(float(now_all) - float(due_then)) > 0.001, f"{r.status_code} creances={cr} then={due_then} now={now_all}")

    # F21 fiscal settings are validated
    r = A.put("/api/settings/societe_mf", {"valeur": "ABC garbage"})
    check("F21 an invalid company tax id is refused", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.put("/api/settings/fodec_rate", {"valeur": "abc"})
    check("F21 a non-numeric FODEC rate is refused", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.put("/api/settings/bulk", {"settings": {"tva_rate": "190"}})
    check("F21 a VAT rate above 100 % is refused", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.put("/api/settings/societe_mf", {"valeur": "1234567a / a / m / 000"})
    check("F21 a valid tax id is stored normalised",
          r.status_code == 200 and db_one("select valeur from settings where cle='societe_mf'") == "1234567A/A/M/000",
          f"{r.status_code} {r.text[:150]}")


EXTRA_SECTIONS.append(finance_section)


def _pdf_text(content: bytes) -> str:
    """Raw text operators of a ReportLab PDF (ASCII85 + Flate streams inflated), enough to look for a value."""
    import base64, re as _re, zlib
    out = []
    for m in _re.finditer(rb"stream\s*\n(.*?)endstream", content, _re.S):
        raw = m.group(1).strip()
        for dec in (lambda b: zlib.decompress(base64.a85decode(b[:-2] if b.endswith(b"~>") else b)), zlib.decompress):
            try:
                out.append(dec(raw).decode("latin-1"))
                break
            except Exception:
                continue
    return "\n".join(out)


def hr_section(X):
    """B = HR report: payslips, employee records, audit, IRPP on bonuses, operator accounts."""
    section("B. HR (employees, payroll, audit)")
    A, user = X["A"], X["user"]
    fin, _ = user("ut_fin", "FINANCE")
    per_prev = (TODAY.replace(day=1) - timedelta(days=1))
    P = f"{per_prev:%Y-%m}"

    def emp(**kw):
        body = dict({"nom": "RH", "salaire_base": 1200, "mode_paiement": "ESPECES"}, **kw)
        r = A.post("/api/paie/employes", body)
        return r, js(r).get("id")

    # B4 identity checks
    r, _ = emp(nom="   ")
    check("B4 an employee needs a name", r.status_code in (400, 422), r.status_code)
    r, _ = emp(nom="Cin", cin="0123")
    check("B4 a CIN must be 8 digits", r.status_code == 400, f"{r.status_code} {r.text[:120]}")
    r, _ = emp(nom="Cnss", cnss="abc")
    check("B4 a CNSS number must be digits", r.status_code == 400, r.status_code)
    r, _ = emp(nom="Rib", rib="123")
    check("B4 a RIB must be 20 digits", r.status_code == 400, r.status_code)
    r, mans = emp(nom="Mansouri", cin="01234567", cnss="12345678-90", rib="08 007 0002001234567 27",
                  date_embauche="2020-01-01")
    check("B4 a valid employee is saved", r.status_code == 201, f"{r.status_code} {r.text[:150]}")
    r, _ = emp(nom="Doublon", cin="01234567")
    check("B4 the same CIN twice is refused", r.status_code == 409, r.status_code)
    r, low = emp(nom="Temps partiel", salaire_base=350, date_embauche="2020-01-01")
    check("B4 a salary under the SMIG gives a warning", r.status_code == 201 and js(r).get("warnings"), js(r))

    # B2 automatic matricule skips a hand-typed one; an update keeps the matricule
    n = db_one("select count(*) from employes")
    r, _ = emp(nom="Manuel", matricule=f"EMP-{n + 2:03d}", date_embauche="2020-01-01")
    r1, a1 = emp(nom="Auto1", date_embauche="2020-01-01")
    r2, a2 = emp(nom="Auto2", date_embauche="2020-01-01")
    check("B2 automatic numbers never collide with a typed one", r1.status_code == 201 and r2.status_code == 201,
          f"{r1.status_code} {r1.text[:100]} / {r2.status_code} {r2.text[:100]}")
    m_before = db_one("select matricule from employes where id=%s", (mans,))
    r = A.put(f"/api/paie/employes/{mans}", {"nom": "Mansouri", "salaire_base": 1200, "mode_paiement": "ESPECES",
                                              "cin": "01234567", "date_embauche": "2020-01-01"})
    check("B2 saving an employee without a matricule keeps it",
          r.status_code == 200 and db_one("select matricule from employes where id=%s", (mans,)) == m_before,
          f"{r.status_code} {r.text[:120]}")

    # B3 nobody paid before being hired; hired mid-month = pro rata
    first = per_prev.replace(day=1)
    days = per_prev.day
    r, fut = emp(nom="Futur", date_embauche=(TODAY + timedelta(days=40)).isoformat())
    r, mid = emp(nom="Milieu", salaire_base=1500, date_embauche=first.replace(day=16).isoformat())
    r = A.post("/api/paie/salaires/preparer", {"periode": P})
    check("B3 prepare the month", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
    check("B3 no slip for someone hired after the month",
          db_one("select count(*) from salaires where employe_id=%s", (fut,)) == 0)
    base_mid = db_one("select salaire_base from salaires where employe_id=%s and periode=%s", (mid, P))
    check("B3 hired on the 16th: base pro rata of the days", base_mid is not None
          and abs(float(base_mid) - round(1500 * (days - 15) / days, 3)) < 0.002, (base_mid, days))

    # B5 FINANCE cannot inflate a base salary; each change is in the log with old -> new
    sid = db_one("select id from salaires where employe_id=%s and periode=%s", (mans, P))
    r = fin.put(f"/api/paie/salaires/{sid}", {"salaire_base": 9999, "primes": 0})
    check("B5 FINANCE cannot change the base salary on a slip", r.status_code == 403, r.status_code)
    r = fin.put(f"/api/paie/salaires/{sid}", {"heures_sup": 150, "primes": 1000, "absences": 50})
    check("B5 FINANCE can enter the month's variables", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
    log = db_one("""select changes_summary from audit_log where entity_type='PAIE' and action_type='SALAIRE_UPDATE'
                    and entity_id=%s order by id desc limit 1""", (sid,))
    check("B5 the slip change is logged with old and new values", log and "primes 0.000 → 1000.000" in log, log)

    # B7 the bonus is not multiplied by 12 (expected 321.573 for this slip: CNSS 9.18 % + job-loss insurance
    # 0.50 % deducted from the taxable income, spec P0.2; it was 324.160 with CNSS 9.18 % alone)
    irpp = db_one("select irpp from salaires where id=%s", (sid,))
    check("B7 IRPP on a one-off bonus by annual regularisation (321.573)", f3(irpp) == 321.573, irpp)

    r = A.put(f"/api/paie/employes/{mans}", {"nom": "Mansouri", "salaire_base": 1400, "mode_paiement": "VIREMENT",
                                              "cin": "01234567", "date_embauche": "2020-01-01"})
    log = db_one("""select changes_summary from audit_log where entity_type='PAIE' and action_type='EMPLOYE_UPDATE'
                    and entity_id=%s order by id desc limit 1""", (mans,))
    check("B5 an employee change is logged with the old and new salary", log and "1200.000 → 1400.000" in log, log)

    # B1 the payslip keeps the slip's own base and payment mode (a validated slip prints only once the
    # employer's CNSS number is set — spec P1.2)
    A.post("/api/parametres-financiers", {"cle": "employeur_cnss_numero", "valeur": "12345678-12", "source": "Test"})
    A.post("/api/paie/salaires/valider", {"ids": [sid]})
    caisse = db_one("select id from comptes_tresorerie where type='CAISSE' and actif limit 1")
    r = A.post("/api/paie/salaires/payer", {"ids": [sid], "mode": "ESPECES", "compte_id": caisse,
                                            "date_paiement": per_prev.isoformat(), "reference": "PAIE-UT"})
    check("B1 slip validated and paid", db_one("select statut from salaires where id=%s", (sid,)) == "PAYE",
          f"{r.status_code} {r.text[:150]}")
    r = A.get(f"/api/paie/salaires/{sid}/fiche")
    txt = _pdf_text(r.content) if r.status_code == 200 else ""
    check("B1 the payslip shows the slip's base 1 200, not the employee's new 1 400",
          "1 200,000" in txt and "1 400,000" not in txt, r.status_code)
    check("B1 the payslip names the slip's payment mode", "Esp" in txt and "virement" not in txt.lower(), r.status_code)
    # N2 the paid slip keeps the employee's name and CIN as they were
    A.put(f"/api/paie/employes/{mans}", {"nom": "Mansouri-Renamed", "salaire_base": 1400, "mode_paiement": "VIREMENT",
                                          "cin": "07654321", "date_embauche": "2020-01-01"})
    txt = _pdf_text(A.get(f"/api/paie/salaires/{sid}/fiche").content)
    check("N2 a paid payslip keeps the name and CIN of the day it was validated",
          "01234567" in txt and "07654321" not in txt and "Renamed" not in txt)
    # N4 the CNSS key stays separated; N1 matricules are case-insensitive
    r, ec = emp(nom="Cnss key", cnss="12345678 90", date_embauche="2020-01-01")
    check("N4 a CNSS number keeps its key: 12345678-90",
          db_one("select cnss from employes where id=%s", (ec,)) == "12345678-90", js(r))
    r, e1 = emp(nom="Casse1", matricule="emp-777", date_embauche="2020-01-01")
    r2, _ = emp(nom="Casse2", matricule="EMP-777", date_embauche="2020-01-01")
    check("N1 matricules differing only by case are refused", r.status_code == 201 and r2.status_code == 409,
          f"{r.status_code} {r2.status_code}")

    # B6 MFA changes are logged. An admin can no longer switch MFA on for someone (the user enrols themselves, tests/test_mfa.py
    # covers that and its log entry); the admin reset is still logged, and the old admin "setup" route is gone.
    _, uid = user("ut_mfa", "SUPERVISOR")
    r_old = A.post(f"/api/auth/users/{uid}/mfa/setup")
    check("B6 the admin 'create someone's MFA secret' route is gone", r_old.status_code in (404, 405), r_old.status_code)
    A.post(f"/api/auth/users/{uid}/mfa/disable")
    n = db_one("select count(*) from audit_log where entity_type='USER' and entity_id=%s and changes_summary like 'MFA%%'", (uid,))
    check("B6 an admin MFA reset is in the activity log", n == 1, n)

    # B9 an operator with an Arabic name gets a Latin login
    op = js(A.post("/api/operateurs", {"nom": "بن عمار", "prenom": "هشام", "specialite": "Soudeur"})).get("id")
    r = A.post(f"/api/operateurs/{op}/create-user", {"role": "OPERATOR"})
    un = js(r).get("username") or ""
    check("B9 the operator account's login is typable (a-z)", r.status_code == 200 and un.isascii() and un.isalnum(),
          f"{r.status_code} {un!r}")


EXTRA_SECTIONS.append(hr_section)


def production_retest_section(X):
    """Findings of the production manager's browser retest (N = new, after the first fixes)."""
    section("PR. Production retest findings")
    A, chef, user, cl, prod, op1, due = X["A"], X["chef"], X["user"], X["cl"], X["prod"], X["op1"], X["due"]
    _chef3, chef3_id = user("ut_chef3", "CHEF_ATELIER", "Troisième", "Chef")

    # Bug 1: the chief's OF form can list the customers (names only)
    r = chef.get("/api/clients/choix")
    check("PR1 the workshop chief can pick a customer on his OF", r.status_code == 200 and any(c["id"] == cl for c in js(r)),
          f"{r.status_code} {r.text[:120]}")
    check("PR1 the picker carries no money or contact data", r.status_code == 200 and
          all(set(c) <= {"id", "code", "nom", "alerte_paiement", "alerte_paiement_motif"} for c in js(r)))

    # N4: another chief's OF documents are off limits
    other = js(A.post("/api/of", {"produit_id": prod, "quantite": 1, "date_echeance": due, "chef_projet_id": chef3_id})).get("id")
    doc = js(A.post(f"/api/of/{other}/documents", {"filename": "plan.pdf", "content_type": "application/pdf",
                                                    "file_data": "JVBERi0xLjQKJSVFT0YK"})).get("id")
    check("N4 another chief's OF documents: list refused", chef.get(f"/api/of/{other}/documents").status_code == 403)
    check("N4 another chief's OF documents: download refused",
          chef.get(f"/api/of/{other}/documents/{doc}/download").status_code == 403)
    check("N4 another chief's OF documents: upload refused",
          chef.post(f"/api/of/{other}/documents", {"filename": "x.pdf", "content_type": "application/pdf",
                                                   "file_data": "JVBERi0xLjQKJSVFT0YK"}).status_code == 403)

    # N1: material taken out of stock at start is not reserved a second time
    m = js(A.post("/api/materiaux", {"nom": "Tôle MRP UT", "unite": "kg", "stock_actuel": 1000, "prix_unitaire": 3})).get("id")
    p2 = js(A.post("/api/produits", {"nom": "Caisson MRP UT", "prix_vente_ht": 500})).get("id")
    A.put(f"/api/produits/{p2}/bom", [{"materiau_id": m, "quantite_par_unite": 540}])
    o = js(A.post("/api/of", {"produit_id": p2, "quantite": 1, "date_echeance": due,
                              "operations": [{"operation_nom": "Pliage", "operateur_ids": [op1]}]})).get("id")
    r = A.put(f"/api/of/{o}", {"statut": "IN_PROGRESS"})
    row = next((x for x in js(A.get("/api/mrp/run", params={"include_ok": True}))["rows"] if x["id"] == m), {})
    check("N1 a started OF's material (already out of stock) is not reserved again",
          r.status_code == 200 and f3(row.get("on_hand")) == 460.0 and f3(row.get("reserved")) == 0.0, (r.status_code, row))

    # N3: the purchase request shows who really asked for it
    da = js(A.post("/api/mrp/create-da", {"materiau_id": m, "quantite": 10})).get("id")
    lst = js(A.get("/api/achats/da"))
    lst = lst if isinstance(lst, list) else lst.get("items", [])
    d = next((x for x in lst if x.get("id") == da), {})
    me = db_one("select id from users where username='ut_admin'")
    check("N3 the purchase request's requester is the signed-in user",
          db_one("select demandeur_id from demandes_achat where id=%s", (da,)) == me and (d.get("demandeur_nom") or "").strip() != "",
          (d.get("demandeur_nom"), me))

    # N6: cancelling the OF stops its running operation
    db_exec("update of_operations set statut='IN_PROGRESS', debut=now() where of_id=%s", (o,))
    r = A.put(f"/api/of/{o}/cancel", {"reason": "Commande annulée"})
    check("N6 a cancelled OF leaves no operation 'en cours'", r.status_code == 200 and
          db_one("select count(*) from of_operations where of_id=%s and statut not in ('COMPLETED','CANCELLED')", (o,)) == 0,
          f"{r.status_code} {r.text[:120]}")

    # N7: the operator card lists his recent operations
    ops = js(A.get(f"/api/operateurs/{op1}")).get("operations_recentes") or []
    check("N7 the operator card shows his recent operations", len(ops) >= 1, ops)


EXTRA_SECTIONS.append(production_retest_section)


def sales_finance_retest_section(X):
    """Findings of the sales and finance managers' retest."""
    section("SR. Sales and finance retest findings")
    A, cl, prod = X["A"], X["cl"], X["prod"]

    # N3 sales: Arabic customer names
    r1 = A.post("/api/clients", {"nom": "شركة النور للبناء"})
    r2 = A.post("/api/clients", {"nom": "شركة الأمل للتجارة"})
    check("SR3 two different Arabic companies are both accepted", r1.status_code == 201 and r2.status_code == 201,
          f"{r1.status_code} {r2.status_code} {r2.text[:150]}")
    r3 = A.post("/api/clients", {"nom": "شركة الأمل للتجارة"})
    check("SR3 the same Arabic name twice is refused as a duplicate", r3.status_code == 409, f"{r3.status_code} {r3.text[:150]}")

    # N2 sales: a direct order with a 0-price line
    r = A.post("/api/commandes-client", {"client_id": cl, "lignes": [
        {"produit_id": prod, "designation": "Armoire UT", "quantite": 1, "prix_unitaire_ht": 0}]})
    check("SR2 a direct order with a 0-price line is refused", r.status_code == 400 and "Prix manquant" in r.text,
          f"{r.status_code} {r.text[:150]}")

    # N8 sales: a fixed discount above the product's price
    r = A.post("/api/pricing/conditions", {"condition_type": "REMISE_CLIENT", "client_id": cl, "produit_id": prod,
                                           "value_type": "AMOUNT", "value": 5000})
    check("SR8 a fixed discount above the price is refused", r.status_code == 400, f"{r.status_code} {r.text[:150]}")

    # N10 finance: the same cheque twice
    body = {"client_id": cl, "methode": "CHEQUE", "montant": 50, "reference": "CHQ 4455667", "banque": "BIAT"}
    r1 = A.post("/api/encaissements", body)
    r2 = A.post("/api/encaissements", dict(body, reference="chq4455667"))
    r3 = A.post("/api/encaissements", dict(body, confirmer_doublon=True))
    check("SR10 the same cheque number and bank is flagged as a double entry", r1.status_code == 201 and r2.status_code == 409,
          f"{r1.status_code} {r2.status_code} {r2.text[:150]}")
    check("SR10 ... and recorded when the user confirms it is another cheque", r3.status_code == 201, r3.status_code)


EXTRA_SECTIONS.append(sales_finance_retest_section)


def leftovers_section(X):
    """The last leftovers of the retest: RS-only invoices, cancelled invoices, settings, RS on expenses."""
    section("LO. Leftovers")
    A, cl = X["A"], X["cl"]

    def invoice(ttc, statut="ENVOYEE", **kw):
        n = db_one("select count(*) from factures") + 1
        cols = dict(numero=f"FAC-LO-{n:04d}", client_id=cl, date_facture=TODAY, montant_ht=round(ttc / 1.19, 3),
                    taux_tva=19, montant_tva=round(ttc - ttc / 1.19, 3), montant_ttc=ttc, statut=statut, **kw)
        db_exec(f"insert into factures ({','.join(cols)}) values ({','.join(['%s'] * len(cols))})", tuple(cols.values()))
        return db_one("select id from factures where numero=%s", (cols["numero"],))

    # an issued invoice whose only settlement is the customer's expected withholding is not "partly paid"
    f = invoice(2380.0)
    db_exec("""insert into retenues_clients (facture_id, client_id, taux, base, montant, statut)
               values (%s,%s,1,2379,23.79,'ATTENDU')""", (f, cl))
    r = A.post("/api/encaissements", {"methode": "VIREMENT", "montant": 100, "client_id": cl,
                                      "affectations": [{"facture_id": f, "montant_affecte": 100}]})
    st1 = db_one("select statut from factures where id=%s", (f,))
    enc = js(r).get("id")
    A.delete(f"/api/encaissements/{enc}", params={"reason": "Erreur de saisie"})
    st2 = db_one("select statut from factures where id=%s", (f,))
    check("LO1 money received → partly paid; only the expected RS left → issued, not partly paid",
          r.status_code == 201 and st1 == "PARTIELLE" and st2 == "ENVOYEE", (r.status_code, st1, st2))

    # a cancelled invoice owes nothing
    fx = invoice(500.0, statut="ANNULEE")
    row = next((x for x in js(A.get("/api/factures")) if x.get("id") == fx), {})
    check("LO2 a cancelled invoice shows nothing left to pay", f3(row.get("reste_a_payer")) == 0.0, row.get("reste_a_payer"))

    # settings errors name the setting, not its key; old English labels are French
    r = A.put("/api/settings/retenue_tva_taux", {"valeur": "150"})
    check("LO3 a settings error names the setting as the user sees it",
          r.status_code == 400 and "retenue_tva_taux" not in r.text and "TVA" in r.text, r.text[:150])
    check("LO3 the old English setting labels are French",
          db_one("select label from settings where cle='date_format'") in (None, "Format de date"),
          db_one("select label from settings where cle='date_format'"))

    # RS on an expense: the supplier gets TTC − RS, certificate numbered, declared with the others
    cat = (js(A.get("/api/charges/categories")) or [{}])[0].get("id")
    r = A.post("/api/charges", {"categorie_id": cat, "libelle": "Honoraires avocat UT", "fournisseur_nom": "Cabinet UT",
                                "montant_ht": 2000, "taux_tva": 19, "soumettre": True})
    ch = js(r)
    r = A.post(f"/api/charges/{ch.get('id')}/payer", {"mode": "VIREMENT", "retenue_nature": "HONORAIRES"})
    p = js(r)
    check("LO4 a paid expense withholds 10 % of fees: 238 on 2 380, 2 142 paid",
          r.status_code == 200 and f3(p.get("retenue_montant")) == 238.0 and f3(p.get("net_a_payer")) == 2142.0,
          f"{r.status_code} {r.text[:200]}")
    check("LO4 its RS certificate is numbered in the RS sequence", str(p.get("retenue_certificat") or "").startswith("RS-"),
          p.get("retenue_certificat"))
    r = A.get(f"/api/charges/{ch.get('id')}/certificat-retenue")
    check("LO4 the certificate prints", r.status_code == 200 and r.content[:4] == b"%PDF", r.status_code)
    from routes.tva import tej_rows
    import psycopg2.extras
    cn = psycopg2.connect(uri, cursor_factory=psycopg2.extras.RealDictCursor)
    try:
        rows = tej_rows(cn, TODAY.year, TODAY.month)
    finally:
        cn.close()
    check("LO4 the expense's RS is in the month's TEJ withholdings",
          any(x.get("numero_certificat") == p.get("retenue_certificat") and f3(x.get("montant")) == 238.0 for x in rows),
          [x.get("numero_certificat") for x in rows])
    r = A.post("/api/charges", {"categorie_id": cat, "libelle": "Petite fourniture UT", "montant_ht": 100, "taux_tva": 19})
    r = A.post(f"/api/charges/{js(r).get('id')}/payer", {"mode": "VIREMENT", "retenue_nature": "ACHATS"})
    check("LO4 purchases under the 1 000 TND threshold are not withheld", r.status_code == 400, f"{r.status_code} {r.text[:150]}")


EXTRA_SECTIONS.append(leftovers_section)


def services_section(X):
    """Service products get no OF; one invoice (one stamp) for the whole order, never twice."""
    section("SV. Services and the order invoice")
    A, cl, mat = X["A"], X["cl"], X["mat"]
    r = A.post("/api/produits", {"nom": "Usinage sur plan UT", "prix_vente_ht": 300, "est_service": True, "materiau_id": mat})
    check("SV1 a service cannot be linked to a stock article", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.post("/api/produits", {"nom": "Usinage sur plan UT", "prix_vente_ht": 300, "est_service": True})
    svc = js(r).get("id")
    check("SV1 a service product is created without FODEC",
          r.status_code == 201 and db_one("select soumis_fodec from produits where id=%s", (svc,)) is False,
          f"{r.status_code} {r.text[:150]}")
    good = js(A.post("/api/produits", {"nom": "Châssis UT", "prix_vente_ht": 500})).get("id")
    r = A.post("/api/commandes-client", {"client_id": cl, "lignes": [
        {"produit_id": good, "designation": "Châssis UT", "quantite": 2, "prix_unitaire_ht": 500},
        {"produit_id": svc, "designation": "Usinage sur plan UT", "quantite": 1, "prix_unitaire_ht": 300},
        {"produit_id": None, "designation": "Transport UT", "quantite": 1, "prix_unitaire_ht": 50}]})
    cmd = js(r).get("id")
    r = A.post(f"/api/commandes-client/{cmd}/create-ofs")
    check("SV2 launching production makes an OF for the product only, none for the service",
          r.status_code == 201 and db_one("select count(*) from ordres_fabrication where commande_id=%s", (cmd,)) == 1,
          f"{r.status_code} {r.text[:200]}")
    of_ = db_one("select id from ordres_fabrication where commande_id=%s", (cmd,))
    pv = js(A.get(f"/api/factures/commande/{cmd}/a-facturer"))
    check("SV3 while the OF is in production only the services are ready, the OF is listed as waiting",
          len(pv.get("lignes") or []) == 2 and pv.get("en_production"), pv)
    db_exec("update ordres_fabrication set statut='COMPLETED' where id=%s", (of_,))
    pv = js(A.get(f"/api/factures/commande/{cmd}/a-facturer"))
    check("SV3 once finished, the preview carries the OF and both services", len(pv.get("lignes") or []) == 3, pv.get("lignes"))
    r = A.post(f"/api/factures/from-commande/{cmd}", {"date_facture": TODAY.isoformat()})
    f = js(r)
    check("SV4 one invoice for the order: 1 350 HT and a single 1 TND stamp",
          r.status_code == 201 and f3(f.get("montant_ht")) == 1350.0 and f3(f.get("timbre")) == 1.0,
          f"{r.status_code} {r.text[:200]}")
    check("SV4 FODEC only on the manufactured product (1 % of 1 000)", f3(f.get("montant_fodec")) == 10.0, f.get("montant_fodec"))
    r = A.post(f"/api/factures/from-of/{of_}", {"date_facture": TODAY.isoformat()})
    check("SV5 the OF cannot be invoiced again on its own", r.status_code in (400, 409), f"{r.status_code} {r.text[:150]}")
    r = A.post(f"/api/factures/from-commande/{cmd}", {})
    check("SV5 invoicing the order again finds nothing left", r.status_code == 400, f"{r.status_code} {r.text[:150]}")
    r = A.post(f"/api/bl/from-commande/{cmd}", {})
    check("SV5 no delivery note can re-invoice the services already on the invoice", r.status_code == 400,
          f"{r.status_code} {r.text[:150]}")
    d = js(A.get(f"/api/commandes-client/{cmd}"))
    check("SV6 the order reads as invoiced", d.get("statut_facturation") == "FACTURE", d.get("statut_facturation"))
    fo = next((o for o in d.get("ordres_fabrication") or [] if o.get("id") == of_), {})
    check("SV6 its OF shows the order invoice", fo.get("facture_numero") == f.get("numero"), (fo.get("facture_numero"), f.get("numero")))

    # an OF invoiced on its own is not put on the order invoice again
    cmd2 = js(A.post("/api/commandes-client", {"client_id": cl, "lignes": [
        {"produit_id": good, "designation": "Châssis UT", "quantite": 1, "prix_unitaire_ht": 500},
        {"produit_id": svc, "designation": "Usinage sur plan UT", "quantite": 1, "prix_unitaire_ht": 300}]})).get("id")
    A.post(f"/api/commandes-client/{cmd2}/create-ofs")
    of2 = db_one("select id from ordres_fabrication where commande_id=%s", (cmd2,))
    db_exec("update ordres_fabrication set statut='COMPLETED' where id=%s", (of2,))
    A.post(f"/api/factures/from-of/{of2}", {"date_facture": TODAY.isoformat()})
    r = A.post(f"/api/factures/from-commande/{cmd2}", {"date_facture": TODAY.isoformat()})
    check("SV7 an OF already invoiced alone is left out: the order invoice carries only the service (300 HT)",
          r.status_code == 201 and f3(js(r).get("montant_ht")) == 300.0, f"{r.status_code} {r.text[:200]}")


EXTRA_SECTIONS.append(services_section)


def maintenance_templates_section(X):
    """Maintenance technician = an operator; ready-made invoice templates."""
    section("MT. Maintenance technician and invoice templates")
    A, mach = X["A"], X["mach"]
    # an operator whose id no user has (the case that failed on the old users FK)
    tech = None
    for i in range(30):
        o = js(A.post("/api/operateurs", {"nom": f"Mallek{i}", "prenom": "Mohamed", "specialite": "Mécanicien",
                                          "taux_horaire": 8, "type_taux": "HORAIRE"})).get("id")
        if o and not db_one("select count(*) from users where id=%s", (o,)):
            tech = o
            break
    r = A.post("/api/maintenance", {"machine_id": mach, "titre": "Fuite vérin UT", "type_maintenance": "CORRECTIVE",
                                    "priorite": "URGENT", "technicien_id": tech,
                                    "date_planifiee": (TODAY + timedelta(days=5)).isoformat(),
                                    "duree_estimee": 60, "cout_estime": 1000})
    om = js(r).get("id")
    check("MT1 a maintenance order is assigned to an operator as technician", tech and r.status_code == 201,
          f"{tech} {r.status_code} {r.text[:200]}")
    row = next((x for x in js(A.get("/api/maintenance")) if x.get("id") == om), {})
    check("MT1 the list shows the technician's name", str(row.get("technicien_nom") or "").startswith("Mallek"), row)
    r = A.post("/api/maintenance", {"machine_id": mach, "titre": "Test UT", "technicien_id": 999999})
    check("MT2 an unknown technician gets a plain message, not a database error",
          r.status_code == 400 and "constraint" not in r.text and "Technicien" in r.text, f"{r.status_code} {r.text[:150]}")
    r = A.put(f"/api/maintenance/{om}", {"technicien_id": 999999})
    check("MT2 ... also when editing", r.status_code == 400, f"{r.status_code} {r.text[:150]}")

    names = {m.get("nom") for m in js(A.get("/api/modeles-document"))}
    want = {"Classique bleu", "Sobre noir et blanc", "Détaillé (HT et TTC par ligne)", "Bilingue français / arabe",
            "Export (sans TVA)", "Prestations de service"}
    check("MT3 six ready-made invoice templates are offered", want <= names, names)
    defaults = [m for m in js(A.get("/api/modeles-document")) if m.get("par_defaut")]
    check("MT3 none of them replaces the company's look by default", not defaults, defaults)
    for m in js(A.get("/api/modeles-document")):
        if m.get("nom") in want:
            r = A.post("/api/modeles-document/apercu", {"parametres": m.get("parametres"), "nb_lignes": 3})
            check(f"MT3 the template « {m['nom']} » prints", r.status_code == 200 and r.content[:4] == b"%PDF",
                  f"{r.status_code} {r.text[:150]}")


EXTRA_SECTIONS.append(maintenance_templates_section)


def import_section(X):
    """Paramètres › Import: customers, suppliers, stock articles and products from Excel or CSV."""
    section("IM. Data import (Excel / CSV)")
    import io as _io
    import openpyxl
    A, user = X["A"], X["user"]

    def up(path, name, data):
        return A.c.post(path, headers=A.h, files={"fichier": (name, data)})

    def xlsx(rows):
        wb = openpyxl.Workbook()
        for r in rows:
            wb.active.append(r)
        b = _io.BytesIO()
        wb.save(b)
        return b.getvalue()

    r = A.get("/api/import/clients/modele")
    wb = openpyxl.load_workbook(_io.BytesIO(r.content))
    check("IM1 the customer template is an Excel file with the headers and a notice",
          r.status_code == 200 and wb.worksheets[0]["A1"].value == "Nom *" and "Notice" in wb.sheetnames, r.status_code)

    existing = db_one("select nom from clients order by id limit 1")
    data = xlsx([["Raison sociale", "MF", "Tél", "Ville", "Délai de paiement (jours)", "Régime TVA", "Colonne inconnue"],
                 ["Import Alpha SARL", "1234567b/a/m/000", 71234567, "Tunis", 45, "assujetti", "x"],
                 ["Import Beta", None, None, "Sousse", "trente", None, None],
                 [existing, None, None, None, None, None, None],
                 ["import alpha sarl", None, None, None, None, None, None],
                 [None, None, None, None, None, None, None],
                 ["Import Gamma Export", None, None, "Lyon", None, "EXPORT", None]])
    r = up("/api/import/clients/analyser", "clients.xlsx", data)
    a = js(r)
    st = {l["ligne"]: l["statut"] for l in a.get("lignes", [])}
    check("IM2 the preview checks every row: new, already there, error (bad number, duplicate in the file)",
          r.status_code == 200 and st == {2: "CREER", 3: "ERREUR", 4: "EXISTE", 5: "ERREUR", 7: "CREER"},
          f"{r.status_code} {st} {r.text[:300]}")
    check("IM2 headers are recognised by their usual names; unknown columns are listed",
          a.get("colonnes_ignorees") == ["Colonne inconnue"], a.get("colonnes_ignorees"))
    check("IM2 the preview saves nothing", not db_one("select count(*) from clients where nom like 'Import %%'"), "")
    r = up("/api/import/clients/importer", "clients.xlsx", data)
    res = js(r).get("resume", {})
    check("IM3 importing creates the 2 valid new customers and reports the others",
          r.status_code == 200 and res == {"crees": 2, "ignores": 1, "erreurs": 2}, f"{r.status_code} {r.text[:300]}")
    row = db_one("select matricule_fiscal || ' ' || telephone || ' ' || delai_paiement_jours from clients where nom='Import Alpha SARL'")
    check("IM3 imported values are cleaned like a form (tax id, phone, payment term)",
          row == "1234567B/A/M/000 71234567 45", row)
    check("IM3 each imported customer gets its automatic code",
          bool(db_one("select code from clients where nom='Import Gamma Export'")), "")
    r = up("/api/import/clients/importer", "clients.xlsx", data)
    check("IM3 importing the same file again creates nothing", js(r).get("resume", {}).get("crees") == 0, r.text[:200])

    csv_data = ("Désignation;Unité;Stock initial;Prix unitaire HT;Stock minimum\n"
                "Tôle import 3 mm;kg;1 250,5;4,850;100\n"
                "Profilé import;m;abc;;\n").encode("cp1252")
    r = up("/api/import/materiaux/importer", "stock.csv", csv_data)
    res = js(r).get("resume", {})
    st = db_one("select stock_actuel::text || ' ' || prix_unitaire::text from materiaux where nom='Tôle import 3 mm'")
    check("IM4 stock articles come from a CSV (Excel French: ; and decimal comma) with their opening stock",
          res == {"crees": 1, "ignores": 0, "erreurs": 1} and st and st.startswith("1250.5") and "4.85" in st,
          f"{r.status_code} {r.text[:300]} {st}")

    data = xlsx([["Désignation", "Prix de vente HT", "TVA %", "Prestation (service)", "Article de stock"],
                 ["Produit import A", 1450, 19, "non", None],
                 ["Pose import", 200, 19, "oui", None],
                 ["Tôle revendue import", 9.5, 19, "non", "Tôle import 3 mm"],
                 ["Produit import B", 100, 19, "non", "Article qui n'existe pas"]])
    r = up("/api/import/produits/importer", "produits.xlsx", data)
    res = js(r).get("resume", {})
    check("IM5 products: goods, services and resale of a stock article; an unknown article is an error",
          res == {"crees": 3, "ignores": 0, "erreurs": 1}, f"{r.status_code} {r.text[:300]}")
    check("IM5 an imported service has no FODEC; resale is linked to its stock article",
          db_one("select soumis_fodec from produits where nom='Pose import'") is False
          and db_one("select m.nom from produits p join materiaux m on m.id=p.materiau_id where p.nom='Tôle revendue import'") == "Tôle import 3 mm",
          "")

    r = up("/api/import/fournisseurs/importer", "f.xlsx", xlsx([["Nom", "Nature de la retenue"], ["Fournisseur import", "honoraires"]]))
    check("IM6 suppliers are imported with their withholding nature",
          js(r).get("resume", {}).get("crees") == 1
          and db_one("select nature_retenue from fournisseurs where nom='Fournisseur import'") == "HONORAIRES", r.text[:200])

    r = up("/api/import/clients/analyser", "x.xlsx", xlsx([["Ville"], ["Sfax"]]))
    check("IM7 a file without the required column is refused with the column's name",
          r.status_code == 400 and "Nom" in r.text, f"{r.status_code} {r.text[:150]}")
    r = up("/api/import/clients/analyser", "old.xls", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1rest")
    check("IM7 an old .xls file gets a plain message", r.status_code == 400 and ".xlsx" in r.text, r.text[:150])
    for login, role in (("ut_imp_chef", "CHEF_ATELIER"), ("ut_imp_wh", "WAREHOUSE_MANAGER")):
        u, _ = user(login, role)
        r = u.c.post("/api/import/clients/analyser", headers=u.h, files={"fichier": ("c.xlsx", data)})
        check(f"IM8 {role}: customers cannot be imported", r.status_code == 403, r.status_code)
    r = u.c.post("/api/import/materiaux/analyser", headers=u.h, files={"fichier": ("s.csv", csv_data)})
    check("IM8 the warehouse manager imports stock articles", r.status_code == 200, f"{r.status_code} {r.text[:150]}")


EXTRA_SECTIONS.append(import_section)


def cnss_section(X):
    """The quarterly CNSS declaration from the validated pay slips."""
    section("CN. CNSS quarterly declaration")
    import io as _io
    import openpyxl
    A, user = X["A"], X["user"]
    db_exec("UPDATE parametres_financiers SET annule=TRUE WHERE cle='employeur_cnss_numero' AND NOT annule")
    A.put("/api/settings/cnss_numero_employeur", {"valeur": ""})
    r = A.post("/api/paie/employes", {"nom": "Declare", "prenom": "Cnss", "cnss": "11111111-11", "cin": "09876543",
                                       "salaire_base": 1000, "mode_paiement": "VIREMENT", "date_embauche": "2020-01-01"})
    e1 = js(r).get("id")
    check("CN0 employee with a CNSS number", r.status_code == 201, f"{r.status_code} {r.text[:200]}")
    e2 = js(A.post("/api/paie/employes", {"nom": "Sansnumero", "salaire_base": 900, "mode_paiement": "ESPECES",
                                           "date_embauche": "2020-01-01"})).get("id")
    mois = ["2025-04", "2025-05", "2025-06"]
    for m in mois:
        A.post("/api/paie/salaires/preparer", {"periode": m})
    ids = [r[0] for r in _rows_db("select id from salaires where periode = any(%s) and statut='BROUILLON' order by id", (mois,))]
    draft = db_one("select id from salaires where periode='2025-06' and employe_id=%s", (e2,))
    r = A.post("/api/paie/salaires/valider", {"ids": [i for i in ids if i != draft]})
    check("CN1 the quarter's slips are validated (one left as a draft)", r.status_code == 200, f"{r.status_code} {r.text[:200]}")

    r = A.get("/api/paie/cnss", params={"annee": 2025, "trimestre": 2})
    d = js(r)
    l1 = next((l for l in d.get("lignes", []) if l.get("cnss") == "11111111-11"), {})
    brut = [f3(db_one("select brut from salaires where employe_id=%s and periode=%s", (e1, m))) for m in mois]
    check("CN2 each employee's gross pay per month and for the quarter",
          r.status_code == 200 and [f3(x) for x in l1.get("brut_mois", [])] == brut and f3(l1.get("brut_trimestre")) == f3(sum(brut)),
          (l1, brut))
    tot = db_one("""select sum(cnss_salarie + cnss_patronal + accident_travail) from salaires
                    where periode = any(%s) and statut in ('VALIDE','PAYE')""", (mois,))
    check("CN2 contributions due = employee + employer + work accident of the validated slips only (no TFP / FOPROLOS)",
          f3(d.get("totaux", {}).get("cotisations")) == f3(tot), (d.get("totaux"), tot))
    al = " | ".join(d.get("alertes", []))
    check("CN3 it warns about a missing CNSS number, a draft slip and the missing employer number",
          "Sansnumero" in al and "brouillon" in al and "employeur" in al, al)
    check("CN3 due by the 15th of the month after the quarter", d.get("echeance") == "2025-07-15", d.get("echeance"))
    A.put("/api/settings/cnss_numero_employeur", {"valeur": "123456-78"})
    d = js(A.get("/api/paie/cnss", params={"annee": 2025, "trimestre": 2}))
    check("CN3 the employer number is printed once set", d.get("employeur", {}).get("numero_cnss") == "123456-78"
          and not any("employeur" in a for a in d.get("alertes", [])), d.get("employeur"))

    r = A.get("/api/paie/cnss/xlsx", params={"annee": 2025, "trimestre": 2})
    ws = openpyxl.load_workbook(_io.BytesIO(r.content)).active
    names = [ws.cell(row=i, column=2).value for i in range(1, ws.max_row + 1)]
    check("CN4 the Excel export lists the employees and the total", r.status_code == 200 and "TOTAL" in names
          and any("Declare" in str(n) for n in names), names[:8])
    r = A.get("/api/paie/cnss/pdf", params={"annee": 2025, "trimestre": 2})
    txt = _pdf_text(r.content) if r.status_code == 200 else ""
    check("CN4 the printable declaration", r.content[:4] == b"%PDF" and "Total des cotisations" in txt and "11111111-11" in txt,
          f"{r.status_code} {txt[:200]}")
    r = A.get("/api/paie/cnss", params={"annee": 2025, "trimestre": 5})
    check("CN5 a wrong quarter is refused", r.status_code == 400, r.status_code)
    chef, _ = user("ut_cnss_chef", "CHEF_ATELIER")
    check("CN5 payroll data stays with finance", chef.get("/api/paie/cnss", params={"annee": 2025, "trimestre": 2}).status_code == 403)


def _rows_db(sql, params=None):
    import psycopg2
    cn = psycopg2.connect(uri)
    try:
        cur = cn.cursor()
        cur.execute(sql, params)
        return cur.fetchall()
    finally:
        cn.close()


EXTRA_SECTIONS.append(cnss_section)


def main_():
    try:
        run()
    except Exception:
        traceback.print_exc()
        FAIL.append("run crashed")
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
