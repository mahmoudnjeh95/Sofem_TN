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


# Later sections (sales, finance, HR) register here.
EXTRA_SECTIONS = []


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
