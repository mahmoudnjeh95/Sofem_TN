"""End-to-end role checks on a THROWAWAY embedded PostgreSQL (pgserver): real accounts, real logins,
real data. Complements tests/test_access_policy.py (which probes every endpoint without a database)
by proving the DATA each role gets back:

  - two operators: each sees only the work orders he works on, never prices or customers, and
    cannot open the other's screens or messages;
  - an operator account not linked to an operator sees no work order at all;
  - a workshop chief sees and changes only the OFs he leads;
  - notifications are filtered per role; the audit trail cannot be forged;
  - deactivating or demoting an account takes effect on the next request;
  - every office role gets 200 on the main list of each page in its menu, 403 elsewhere.

Never touches Neon/production.  Run:  python backend/tests/rbac_e2e_check.py   (pip install pgserver)
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import date, timedelta

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BACKEND = os.path.join(ROOT, "backend")
sys.path.insert(0, BACKEND)
sys.path.insert(0, os.path.join(BACKEND, "tests"))
os.chdir(BACKEND)

import pgserver  # noqa: E402

tmp = tempfile.mkdtemp(prefix="sofem_rbac_")
srv = pgserver.get_server(tmp, cleanup_mode="delete")
uri = srv.get_uri()
os.environ["DATABASE_URL"] = uri
os.environ.setdefault("SECRET_KEY", "rbac-e2e-secret")
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"
os.environ["AUTH_LIVE_CHECK_TTL"] = "0"          # see role / status changes immediately
import logging  # noqa: E402
logging.disable(logging.WARNING)

import psycopg2  # noqa: E402

PASS, FAIL = [], []
PASSWORD = "Rbac-Check-2026!"


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  PASS " if cond else "  FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


def sql(statement, params=None, one=False):
    c = psycopg2.connect(uri)
    c.autocommit = True
    try:
        cur = c.cursor()
        cur.execute(statement, params)
        if cur.description is None:
            return None
        rows = cur.fetchall()
        return (rows[0][0] if rows and len(rows[0]) == 1 else (rows[0] if rows else None)) if one else rows
    finally:
        c.close()


def seed():
    from password_policy import hash_password
    pw = hash_password(PASSWORD)
    sql("UPDATE users SET actif=FALSE")
    users = {}
    for username, role in [("r.admin", "ADMIN"), ("r.manager", "MANAGER"), ("r.super", "SUPERVISOR"),
                           ("r.chef", "CHEF_ATELIER"), ("r.chef2", "CHEF_ATELIER"), ("r.magasin", "WAREHOUSE_MANAGER"),
                           ("r.qualite", "QUALITY_MANAGER"), ("r.finance", "FINANCE"),
                           ("r.op1", "OPERATOR"), ("r.op2", "OPERATOR"), ("r.op3", "OPERATOR")]:
        users[username] = sql("""INSERT INTO users (username, nom, prenom, role, password_hash, actif, must_change_password)
                                 VALUES (%s, %s, 'Test', %s, %s, TRUE, FALSE) RETURNING id""",
                              (username, username.split(".")[1].capitalize(), role, pw), one=True)
    op1 = sql("INSERT INTO operateurs (nom, prenom, actif) VALUES ('Un', 'Operateur', TRUE) RETURNING id", one=True)
    op2 = sql("INSERT INTO operateurs (nom, prenom, actif) VALUES ('Deux', 'Operateur', TRUE) RETURNING id", one=True)
    sql("UPDATE users SET operateur_id=%s WHERE id=%s", (op1, users["r.op1"]))
    sql("UPDATE users SET operateur_id=%s WHERE id=%s", (op2, users["r.op2"]))
    # r.op3: OPERATOR account with no operator link
    prod = sql("INSERT INTO produits (code, nom, prix_vente_ht) VALUES ('RB-1', 'Vérin RBAC', 777.5) RETURNING id", one=True)
    client = sql("INSERT INTO clients (nom, matricule_fiscal) VALUES ('Client Secret', '7654321/Z') RETURNING id", one=True)
    due = date.today() + timedelta(days=10)
    ofs = {}
    for numero, chef, op in [("OF-RB-1", "r.chef", op1), ("OF-RB-2", "r.chef2", op2), ("OF-RB-3", "r.chef", None)]:
        of_id = sql("""INSERT INTO ordres_fabrication (numero, produit_id, quantite, date_echeance, statut,
                                                      chef_projet_id, client_id, produit_prix_snapshot)
                       VALUES (%s, %s, 2, %s, 'APPROVED', %s, %s, 777.5) RETURNING id""",
                    (numero, prod, due, users[chef], client), one=True)
        oper = sql("INSERT INTO of_operations (of_id, ordre, nom, statut) VALUES (%s, 1, 'Soudure', 'PENDING') RETURNING id",
                   (of_id,), one=True)
        if op:
            sql("INSERT INTO op_operateurs (of_operation_id, operateur_id) VALUES (%s, %s)", (oper, op))
        ofs[numero] = (of_id, oper)
    return users, {"op1": op1, "op2": op2}, ofs


def run():
    from fastapi.testclient import TestClient
    import main
    from access_tools import ROLES
    import test_access_policy as tap

    with TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost") as c:
        users, ops, ofs = seed()

        def login(username):
            r = c.post("/api/auth/login", json={"username": username, "password": PASSWORD})
            assert r.status_code == 200, (username, r.status_code, r.text[:200])
            return {"Authorization": f"Bearer {r.json()['token']}"}

        H = {u: login(u) for u in users}

        print("== operators: own work only, no prices, no customers")
        lst = c.get("/api/of", headers=H["r.op1"]).json()
        nums = sorted(o["numero"] for o in lst)
        check("operator 1 sees only the OF he works on", nums == ["OF-RB-1"], str(nums))
        leaked = sorted({k for o in lst for k in o} & {"produit_prix_actuel", "produit_prix_snapshot",
                                                         "invoice_snapshot_prix", "client_nom", "client_mf", "client_id"})
        check("operator list carries no price / customer field", not leaked, str(leaked))
        check("operator list still carries his operations", lst and lst[0].get("operations"), str(lst)[:200])
        body = c.get(f"/api/of/{ofs['OF-RB-1'][0]}", headers=H["r.op1"])
        check("operator opens his own OF (200) without prices",
              body.status_code == 200 and "produit_prix_snapshot" not in body.json() and "client_nom" not in body.json(),
              f"{body.status_code} {sorted(body.json())[:12] if body.status_code == 200 else body.text[:80]}")
        r = c.get(f"/api/of/{ofs['OF-RB-2'][0]}", headers=H["r.op1"])
        check("operator 1 cannot open operator 2's OF (403)", r.status_code == 403, str(r.status_code))
        r = c.get("/api/of", headers=H["r.op3"])
        check("unlinked operator account sees no work order", r.status_code == 200 and r.json() == [], r.text[:200])

        r = c.put(f"/api/of/{ofs['OF-RB-2'][0]}/operations/{ofs['OF-RB-2'][1]}", headers=H["r.op1"],
                  json={"statut": "IN_PROGRESS"})
        check("operator 1 cannot start operator 2's operation (403)", r.status_code == 403, f"{r.status_code} {r.text[:100]}")
        r = c.put(f"/api/of/{ofs['OF-RB-1'][0]}/operations/{ofs['OF-RB-1'][1]}", headers=H["r.op1"],
                  json={"statut": "IN_PROGRESS"})
        check("operator 1 starts his own operation", r.status_code == 200, f"{r.status_code} {r.text[:150]}")

        for suffix in ["", "/alerts", "/tasks-timeline", "/material-status", "/messages"]:
            mine = c.get(f"/api/dashboard/operator/{ops['op1']}{suffix}", headers=H["r.op1"]).status_code
            other = c.get(f"/api/dashboard/operator/{ops['op2']}{suffix}", headers=H["r.op1"]).status_code
            check(f"operator screen '{suffix or '/'}': own 200, other's 403", mine == 200 and other == 403, f"{mine}/{other}")
        r = c.get(f"/api/dashboard/operator/{ops['op2']}/alerts", headers=H["r.chef"])
        check("workshop chief may look at any operator's screen", r.status_code == 200, str(r.status_code))

        # messages: an operator never reads the managers' audit trail
        sql("""INSERT INTO audit_log (user_id, user_nom, user_role, action_type, entity_type, changes_summary)
               VALUES (%s, 'Manager', 'MANAGER', 'UPDATE', 'SALAIRE', 'Salaire de Ali modifié : 3200 TND')""",
            (users["r.manager"],))
        r = c.post(f"/api/dashboard/operator/{ops['op1']}/message", headers=H["r.op1"],
                   json={"type": "HELP", "message": "Besoin d'aide poste 3"})
        check("operator sends a message", r.status_code == 200, r.text[:120])
        who = sql("SELECT user_id FROM audit_log WHERE application_module='OPERATOR_MESSAGE' ORDER BY id DESC LIMIT 1", one=True)
        check("message is stored with the operator's real user id (was 0)", who == users["r.op1"], str(who))
        msgs = c.get(f"/api/dashboard/operator/{ops['op1']}/messages", headers=H["r.op1"]).json()["messages"]
        texts = " | ".join(m["message"] or "" for m in msgs)
        check("operator messages show his own message", "Besoin d'aide" in texts, texts[:200])
        check("operator messages never show the managers' audit trail (salaries…)", "Salaire" not in texts, texts[:200])
        msgs2 = c.get(f"/api/dashboard/operator/{ops['op2']}/messages", headers=H["r.op2"]).json()["messages"]
        check("operator 2 does not see operator 1's messages", not msgs2, str(msgs2)[:200])

        print("== workshop chief: only the OFs he leads")
        nums = sorted(o["numero"] for o in c.get("/api/of", headers=H["r.chef"]).json())
        check("chef sees his OFs only", nums == ["OF-RB-1", "OF-RB-3"], str(nums))
        r = c.put(f"/api/of/{ofs['OF-RB-2'][0]}/cancel", headers=H["r.chef"], json={"reason": "annulation non autorisée"})
        check("chef cannot cancel another chef's OF (403)", r.status_code == 403, f"{r.status_code} {r.text[:100]}")
        r = c.put(f"/api/of/{ofs['OF-RB-2'][0]}", headers=H["r.chef"], json={"priorite": "HAUTE"})
        check("chef cannot change another chef's OF (403)", r.status_code == 403, f"{r.status_code} {r.text[:100]}")
        check("...and the other chef's OF is untouched",
              sql("SELECT statut FROM ordres_fabrication WHERE id=%s", (ofs["OF-RB-2"][0],), one=True) == "APPROVED")
        r = c.put(f"/api/of/{ofs['OF-RB-3'][0]}/cancel", headers=H["r.chef"], json={"reason": "erreur de saisie"})
        check("chef cancels his own OF", r.status_code == 200, f"{r.status_code} {r.text[:150]}")
        r = c.put(f"/api/of/{ofs['OF-RB-1'][0]}/cancel", headers=H["r.op1"], json={"reason": "annulation non autorisée"})
        check("operator cannot cancel a work order (403)", r.status_code == 403, str(r.status_code))
        r = c.put(f"/api/of/{ofs['OF-RB-1'][0]}/cancel", headers=H["r.finance"], json={"reason": "annulation non autorisée"})
        check("finance cannot cancel a work order (403)", r.status_code == 403, str(r.status_code))

        print("== notifications and audit trail")
        sql("UPDATE materiaux SET stock_minimum=0")
        sql("INSERT INTO materiaux (code, nom, stock_actuel, stock_minimum, unite) VALUES ('RB-M', 'Tôle', 1, 10, 'kg')")
        types = {u: {n["type"] for n in c.get("/api/notifications", headers=H[u]).json()["items"]}
                 for u in ["r.manager", "r.magasin", "r.finance", "r.qualite"]}
        check("stock alert reaches manager and warehouse", "stock" in types["r.manager"] and "stock" in types["r.magasin"],
              str(types))
        check("finance and quality do not get stock alerts", "stock" not in types["r.finance"] | types["r.qualite"], str(types))
        r = c.post("/api/notifications/activity", headers=H["r.finance"], json={"action": "DELETE", "entity_type": "FACTURE"})
        check("a client cannot write a DELETE line into the audit trail", r.status_code == 400, str(r.status_code))
        r = c.post("/api/notifications/activity", headers=H["r.finance"], json={"action": "PRINT", "entity_type": "FACTURE"})
        check("a client can record a PRINT", r.status_code == 200, r.text[:100])

        print("== account changes apply at once")
        r = c.get("/api/auth/users", headers=H["r.admin"])
        check("admin lists users", r.status_code == 200 and len(r.json()) >= 11, str(r.status_code))
        r = c.put(f"/api/auth/users/{users['r.manager']}", headers=H["r.admin"], json={"role": "OPERATOR"})
        check("admin demotes the manager", r.status_code == 200, r.text[:120])
        r = c.get("/api/factures", headers=H["r.manager"])
        check("the demoted manager's open session loses finance access at once (403)", r.status_code == 403, str(r.status_code))
        r = c.put(f"/api/auth/users/{users['r.finance']}", headers=H["r.admin"], json={"actif": False})
        r = c.get("/api/auth/me", headers=H["r.finance"])
        check("a deactivated account is signed out at once (401)", r.status_code == 401, str(r.status_code))
        sql("UPDATE users SET actif=TRUE, role='MANAGER' WHERE id IN (%s, %s)", (users["r.finance"], users["r.manager"]))
        sql("UPDATE users SET role='FINANCE' WHERE id=%s", (users["r.finance"],))
        r = c.put(f"/api/auth/users/{users['r.op3']}", headers=H["r.admin"], json={"operateur_id": ops["op1"]})
        check("an operator cannot be linked to a second active account (409)", r.status_code == 409, f"{r.status_code} {r.text[:120]}")
        r = c.put(f"/api/auth/users/{users['r.op3']}", headers=H["r.admin"], json={"mfa_enabled": True})
        check("MFA cannot be switched on without its secret (400)", r.status_code == 400, f"{r.status_code} {r.text[:120]}")
        r = c.post("/api/auth/users", headers=H["r.manager"], json={"nom": "X", "prenom": "Y", "role": "ADMIN", "password": PASSWORD})
        check("a manager cannot create users (403)", r.status_code == 403, str(r.status_code))
        r = c.post(f"/api/operateurs/{ops['op2']}/create-user", headers=H["r.manager"], json={"role": "ADMIN"})
        check("a manager cannot hand out the ADMIN role through operators", r.status_code in (400, 403), f"{r.status_code} {r.text[:100]}")

        print("== every role on the main list of each page")
        H_role = {"ADMIN": H["r.admin"], "MANAGER": H["r.manager"], "SUPERVISOR": H["r.super"],
                  "CHEF_ATELIER": H["r.chef"], "WAREHOUSE_MANAGER": H["r.magasin"], "QUALITY_MANAGER": H["r.qualite"],
                  "FINANCE": H["r.finance"], "OPERATOR": H["r.op1"]}
        broken, open_doors = [], []
        for role in ROLES:
            for page, keys in tap.PAGE_PRIMARY.items():
                for key in keys:
                    method, path = key.split(" ", 1)
                    if "{" in path:
                        continue          # detail routes need a real id: covered by the probe
                    st = c.get(path, headers=H_role[role]).status_code
                    if tap.can_open(page, role):
                        if st in (401, 403) or st >= 500:
                            broken.append(f"{role} {page} {path} -> {st}")
                    elif key not in tap.LOOKUPS and st not in (401, 403):
                        open_doors.append(f"{role} {page} {path} -> {st}")
        check("every page in each role's menu answers its main list (no 403 / 5xx)", not broken, "; ".join(broken[:8]))
        check("no page outside a role's menu answers it", not open_doors, "; ".join(open_doors[:8]))


try:
    print("== schema")
    r = subprocess.run([sys.executable, os.path.join(BACKEND, "migrate.py")], capture_output=True, text=True,
                       env=dict(os.environ, DATABASE_URL=uri))
    check("migrations applied", r.returncode == 0, r.stderr[-300:])
    run()
finally:
    srv.cleanup()
    shutil.rmtree(tmp, ignore_errors=True)

print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
for f in FAIL:
    print("  FAILED:", f)
sys.exit(1 if FAIL else 0)
