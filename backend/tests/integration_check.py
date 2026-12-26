"""Integration checks against a THROWAWAY embedded PostgreSQL (pgserver).

Never touches Neon/production: it starts its own server in a temp dir and
deletes it afterwards. The schema is built ONLY by backend/migrate.py from an
empty database.  Run:   python backend/tests/integration_check.py
Requires:  pip install pgserver
"""
import logging
import os
import shutil
import subprocess
import sys
import tempfile

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

class _ServerErrors(logging.Handler):
    """Collects ERROR records from every logger for the whole run (checked at the end)."""

    def __init__(self):
        super().__init__(level=logging.ERROR)
        self.messages = []

    def emit(self, record):
        try:
            msg = record.getMessage()
        except Exception:
            msg = str(record.msg)
        if "forced failure (integration check)" in msg:
            return
        self.messages.append(f"{record.name}: {msg}")


SERVER_ERRORS = _ServerErrors()
logging.getLogger().addHandler(SERVER_ERRORS)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BACKEND = os.path.join(ROOT, "backend")
sys.path.insert(0, BACKEND)
os.chdir(BACKEND)

import pgserver  # noqa: E402

tmp = tempfile.mkdtemp(prefix="sofem_pg_")
srv = pgserver.get_server(tmp, cleanup_mode="delete")
uri = srv.get_uri()
os.environ["DATABASE_URL"] = uri
os.environ.setdefault("SECRET_KEY", "integration-test-secret")
os.environ.setdefault("ALLOW_PIN_LOGIN", "1")   # these checks sign in with PINs (legacy path)
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"
print("embedded postgres:", uri.split("@")[-1])

import psycopg2  # noqa: E402

PASS, FAIL = [], []


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  PASS " if cond else "  FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""))


MIGRATE_CLI = os.path.join(BACKEND, "migrate.py")


def _run_migrate_cli():
    """Run the real runner exactly as an operator would: python backend/migrate.py"""
    return subprocess.run([sys.executable, MIGRATE_CLI], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", env=dict(os.environ, DATABASE_URL=uri))


def apply_migrations():
    """Start from an EMPTY database and rely ONLY on the migration runner (backend/migrate.py)."""
    import migrate

    c = psycopg2.connect(uri)
    n_tables = c.cursor()
    n_tables.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
    tables_before = n_tables.fetchone()[0]
    c.close()
    check("database is empty before the first migrate.py run", tables_before == 0, f"{tables_before} tables")

    expected = [v for v, _ in migrate.discover()]
    r1 = _run_migrate_cli()
    print("  migrate.py run 1:", (r1.stderr.strip().splitlines() or ["(no output)"])[-1][:110])
    applied, pending = migrate.migration_status(uri)
    check("migrate.py builds the whole schema from an empty database (exit 0)",
          r1.returncode == 0 and applied == expected and not pending,
          f"exit={r1.returncode} applied={applied} pending={pending} stderr={r1.stderr[-300:]}")

    r2 = _run_migrate_cli()
    check("second migrate.py run is a no-op (nothing re-applied)",
          r2.returncode == 0 and "applied " not in r2.stderr and "schema up to date" in r2.stderr,
          f"exit={r2.returncode} stderr={r2.stderr[-300:]}")

    # Production already has these tables but no schema_migrations rows, so the
    # first real run there replays every file against an existing schema. Simulate
    # that: run each file once more, raw, outside the runner's bookkeeping.
    failures = []
    for version, path in migrate.discover():
        c = psycopg2.connect(uri)
        c.autocommit = True
        try:
            c.cursor().execute(path.read_text(encoding="utf-8"))
        except Exception as e:
            failures.append(f"{version}: {str(e).splitlines()[0][:100]}")
        finally:
            c.close()
    check("replaying every migration file on the existing schema raises nothing (prod-like re-run)",
          not failures, "; ".join(failures))


def db_one(sql, params=None):
    c = psycopg2.connect(uri)
    try:
        cur = c.cursor()
        cur.execute(sql, params)
        r = cur.fetchone()
        return r[0] if r else None
    finally:
        c.close()


def boom(*a, **k):
    raise RuntimeError("forced failure (integration check)")


def run_checks():
    from fastapi.testclient import TestClient
    import auth
    import main

    with TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost") as c:
        # ---- bootstrap an admin -------------------------------------------------
        c0 = psycopg2.connect(uri)
        c0.autocommit = True
        cur0 = c0.cursor()
        cur0.execute("UPDATE users SET actif=FALSE")
        cur0.execute("SELECT count(*) FROM users WHERE username='admin'")
        if cur0.fetchone()[0]:
            cur0.execute("UPDATE users SET pin_hash=%s, role='ADMIN', actif=TRUE, mfa_enabled=FALSE WHERE username='admin'",
                         (auth.hash_pin("4821"),))
        else:
            cur0.execute("INSERT INTO users (username,nom,prenom,role,pin_hash,actif) VALUES ('admin','Adm','In','ADMIN',%s,TRUE)",
                         (auth.hash_pin("4821"),))
        c0.close()

        print("== auth / security")
        import rate_limit as rl
        r = c.post("/api/auth/login", json={"pin": "0000"})
        check("wrong PIN -> 401 with detail", r.status_code == 401 and "detail" in r.json(), r.text[:120])
        for _ in range(rl.LIMITS["ip"] + 1):
            r = c.post("/api/auth/login", json={"pin": "0000"})
        check("brute force -> 429 after repeated failures", r.status_code == 429, str(r.status_code))
        r = c.post("/api/auth/login", json={"pin": "4821"})
        check("locked IP cannot log in even with the right PIN", r.status_code == 429, str(r.status_code))
        rl.clear_all_for_tests()
        r = c.post("/api/auth/login", json={"pin": "4821", "username": "admin"})
        check("login with username + PIN works", r.status_code == 200 and "token" in r.json(), r.text[:120])
        rl.clear_all_for_tests()
        r = c.post("/api/auth/login", json={"pin": "4821"})
        check("legacy PIN-only login still works", r.status_code == 200, r.text[:120])
        H = {"Authorization": "Bearer " + r.json()["token"]}
        check("GET /api/operateurs without token rejected", c.get("/api/operateurs").status_code in (401, 403))
        check("GET /api/operateurs with token ok", c.get("/api/operateurs", headers=H).status_code == 200)
        check("GET /api/achats/fa without token rejected", c.get("/api/achats/fa").status_code in (401, 403))
        r = c.get("/api/achats/bc/999999", headers=H)
        check("404 body exposes detail (frontend contract)", r.status_code == 404 and r.json().get("detail"), r.text[:120])

        print("== purchasing: BC -> BR confirm (@atomic)")
        r = c.post("/api/fournisseurs", headers=H, json={"nom": "F Test"})
        check("create fournisseur", r.status_code in (200, 201), r.text[:150])
        r = c.post("/api/materiaux", headers=H, json={"nom": "Acier", "unite": "kg", "stock_actuel": 10})
        check("create materiau", r.status_code in (200, 201), r.text[:150])
        mat_id = db_one("select id from materiaux where nom='Acier'")
        r = c.post("/api/achats/bc", headers=H, json={"fournisseur": "F Test", "lignes": [
            {"materiau_id": mat_id, "description": "Acier", "quantite": 10, "unite": "kg"}]})
        check("create BC", r.status_code == 201, r.text[:150])
        bc_id = r.json().get("id")
        r = c.put(f"/api/achats/bc/{bc_id}/statut?statut=ENVOYE", headers=H)
        check("BC -> ENVOYE auto-creates BR", r.status_code == 200 and r.json().get("br_created"), r.text[:150])
        br_id = db_one("select id from bons_reception where bc_id=%s", (bc_id,))
        stock = lambda: float(db_one("select stock_actuel from materiaux where id=%s", (mat_id,)))
        movs = lambda: db_one("select count(*) from mouvements_stock where materiau_id=%s", (mat_id,))
        n_br = lambda: db_one("select count(*) from bons_reception where bc_id=%s", (bc_id,))

        import routes.achats.br as brmod
        real_log = brmod.log_activity
        before = (stock(), movs(), n_br())
        brmod.log_activity = boom
        r = c.put(f"/api/achats/br/{br_id}/confirmer", headers=H, json={"quantite_recue": 4, "prix_unitaire": 5})
        brmod.log_activity = real_log
        after = (stock(), movs(), n_br())
        st = db_one("select statut from bons_reception where id=%s", (br_id,))
        check("forced failure during confirm -> 500", r.status_code == 500, str(r.status_code))
        check("...and NOTHING was written (stock/movements/BRs/status unchanged)",
              before == after and st == "EN_ATTENTE", f"before={before} after={after} statut={st}")

        r = c.put(f"/api/achats/br/{br_id}/confirmer", headers=H, json={"quantite_recue": 4, "prix_unitaire": 5})
        check("partial confirm (4 of 10) succeeds", r.status_code == 200, r.text[:200])
        check("stock increased by 4", stock() == 14.0, str(stock()))
        check("split BR created for the remaining 6", n_br() == 2, str(n_br()))
        br2 = db_one("select id from bons_reception where bc_id=%s and id<>%s", (bc_id, br_id))
        r = c.put(f"/api/achats/br/{br2}/confirmer", headers=H, json={"quantite_recue": 6, "prix_unitaire": 5})
        check("confirm remaining 6", r.status_code == 200, r.text[:200])
        check("stock now 20 and BC RECU",
              stock() == 20.0 and db_one("select statut from bons_commande where id=%s", (bc_id,)) == "RECU",
              f"{stock()} {db_one('select statut from bons_commande where id=%s', (bc_id,))}")

        print("== purchasing: create_br (@atomic) forced failure")
        r = c.post("/api/achats/bc", headers=H, json={"fournisseur": "F Test", "lignes": [
            {"materiau_id": mat_id, "description": "Acier", "quantite": 5, "unite": "kg"}]})
        bc2 = r.json().get("id")
        lg = db_one("select id from bc_lignes where bc_id=%s", (bc2,))
        before = (stock(), movs(), db_one("select count(*) from bons_reception"))
        brmod.log_activity = boom
        r = c.post("/api/achats/br", headers=H, json={"bc_id": bc2, "date_reception": "2026-01-01", "lignes": [
            {"bc_ligne_id": lg, "quantite_recue": 5, "prix_unitaire": 2}]})
        brmod.log_activity = real_log
        after = (stock(), movs(), db_one("select count(*) from bons_reception"))
        check("forced failure in create_br -> 500, nothing written", r.status_code == 500 and before == after,
              f"{r.status_code} before={before} after={after}")
        r = c.post("/api/achats/br", headers=H, json={"bc_id": bc2, "date_reception": "2026-01-01", "lignes": [
            {"bc_ligne_id": lg, "quantite_recue": 5, "prix_unitaire": 2}]})
        check("create_br succeeds normally and updates stock", r.status_code == 201 and stock() == 25.0,
              f"{r.status_code} {r.text[:120]} stock={stock()}")

        print("== ids returned by create endpoints match the database")
        def ids_match(label, path, payload, table, where_sql, where_params, key="id"):
            r = c.post(path, headers=H, json=payload)
            real = db_one(f"select max(id) from {table}")
            got = r.json().get(key) if r.headers.get("content-type", "").startswith("application/json") else None
            check(f"{label}: response id == DB id", r.status_code in (200, 201) and got == real,
                  f"status={r.status_code} returned={got} db={real} body={r.text[:100]}")
        ids_match("create materiau", "/api/materiaux", {"nom": "Cuivre", "unite": "kg"}, "materiaux", None, None)
        ids_match("create machine", "/api/machines", {"nom": "Tour 1", "type": "TOUR"}, "machines", None, None)
        ids_match("create operation-type", "/api/operation-types", {"nom": "Op Integration", "description": "t", "ordre": 99}, "operation_types", None, None)
        ids_match("create operateur", "/api/operateurs", {"nom": "Ben", "prenom": "Ali", "specialite": "Soudeur",
                  "role": "OPERATOR", "taux_horaire": 5, "type_taux": "HORAIRE"}, "operateurs", None, None)
        ids_match("create client", "/api/clients", {"nom": "Client Z"}, "clients", None, None)

        mach = db_one("select max(id) from machines")
        # an OF of our own: a database built only from the migrations has no seed data
        c.post("/api/produits", headers=H, json={"nom": "Pièce OF-ref", "prix_vente_ht": 10})
        _pref = db_one("select id from produits where nom='Pièce OF-ref'")
        c.post("/api/of", headers=H, json={"produit_id": _pref, "quantite": 1, "date_echeance": "2026-12-31"})
        some_of = db_one("select max(id) from ordres_fabrication")
        check("fixture OF for planning / quality checks exists", some_of is not None)
        ids_match("create maintenance order", "/api/maintenance", {"machine_id": mach, "titre": "Graissage", "type_maintenance": "PREVENTIVE"}, "ordres_maintenance", None, None)
        ids_match("create planning slot", "/api/planning", {"of_id": some_of, "titre": "Slot", "date_debut": "2026-12-01", "date_fin": "2026-12-02"}, "planning_production", None, None)
        ids_match("create quality control", "/api/qualite/controles", {"of_id": some_of, "type_controle": "FINAL", "date_controle": "2026-12-01"}, "controles_qualite", None, None)
        ids_match("create non-conformity", "/api/qualite/nc", {"of_id": some_of, "type_defaut": "Rayure", "description": "t"}, "non_conformites", None, None)
        admin_id = db_one("select id from users where username='admin'")
        who = db_one("select user_id from audit_log where entity_type='OPERATEUR' order by id desc limit 1")
        check("audit log records WHO (user_id == logged-in admin, not NULL)", who == admin_id, f"audit user_id={who} admin={admin_id}")
        who_br = db_one("select received_by from bons_reception where id=(select max(id) from bons_reception where posted_to_stock)")
        check("BR received_by is the logged-in user", who_br == admin_id, f"received_by={who_br} admin={admin_id}")

        print("== production: OF create / duplicate (@atomic)")
        r = c.post("/api/produits", headers=H, json={"nom": "Pièce X", "prix_vente_ht": 100})
        check("create produit", r.status_code in (200, 201), r.text[:150])
        pid = db_one("select id from produits where nom='Pièce X'")
        import routes.of.of as ofmod
        n_of = lambda: db_one("select count(*) from ordres_fabrication")
        n_cmd = lambda: db_one("select count(*) from commandes_client")
        before = (n_of(), n_cmd())
        real_ofl = ofmod.log_activity
        ofmod.log_activity = boom
        r = c.post("/api/of", headers=H, json={"produit_id": pid, "quantite": 3, "date_echeance": "2026-12-31"})
        ofmod.log_activity = real_ofl
        after = (n_of(), n_cmd())
        check("forced failure in create_of -> 500, no orphan OF / commande", r.status_code == 500 and before == after,
              f"{r.status_code} before={before} after={after}")
        r = c.post("/api/of", headers=H, json={"produit_id": pid, "quantite": 3, "date_echeance": "2026-12-31"})
        check("create_of succeeds normally", r.status_code in (200, 201), r.text[:200])
        of_id = db_one("select max(id) from ordres_fabrication")
        check("create_of linked the OF to an auto-created commande client (traceability)",
              db_one("select commande_id from ordres_fabrication where id=%s", (of_id,)) is not None
              and n_cmd() == before[1] + 1,
              f"commande_id={db_one('select commande_id from ordres_fabrication where id=%s', (of_id,))} n_cmd={n_cmd()} before={before}")
        r = c.post(f"/api/of/{of_id}/duplicate", headers=H, json={})
        check("duplicate_of succeeds", r.status_code in (200, 201), r.text[:200])
        before = (n_of(), n_cmd())
        real_q = ofmod.q   # fail late (copying the BOM), after the new OF row + operations were inserted
        ofmod.q = lambda db, query, *a, **k: boom() if "FROM of_bom" in query else real_q(db, query, *a, **k)
        r = c.post(f"/api/of/{of_id}/duplicate", headers=H, json={})
        ofmod.q = real_q
        check("forced failure in duplicate_of -> nothing written (OF + commande)",
              r.status_code == 500 and (n_of(), n_cmd()) == before, f"{r.status_code} {before} -> {(n_of(), n_cmd())}")

        print("== forced deletes are atomic (produit / fournisseur)")
        import routes.produits.produits as prodmod
        import routes.fournisseurs as fourmod
        prod_of = db_one("select produit_id from ordres_fabrication where id=%s", (of_id,))
        r = c.delete(f"/api/produits/{prod_of}?force=true", headers=H)
        check("a product on a live sales order is not deleted, even forced", r.status_code == 409, f"{r.status_code} {r.text[:100]}")
        wc = psycopg2.connect(uri)
        with wc, wc.cursor() as wcur:   # its orders cancelled: only work orders are left on the product
            wcur.execute("""UPDATE commandes_client SET statut='ANNULEE' WHERE id IN
                            (SELECT commande_id FROM commande_client_lignes WHERE produit_id=%s)""", (prod_of,))
        wc.close()
        real_pl = prodmod.log_activity
        prodmod.log_activity = boom
        r = c.delete(f"/api/produits/{prod_of}?force=true", headers=H)
        prodmod.log_activity = real_pl
        check("forced failure in delete_produit -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...produit still exists and OF still linked (rolled back)",
              db_one("select count(*) from produits where id=%s", (prod_of,)) == 1
              and db_one("select produit_id from ordres_fabrication where id=%s", (of_id,)) == prod_of)
        r = c.delete(f"/api/produits/{prod_of}?force=true", headers=H)
        check("forced delete_produit succeeds", r.status_code in (200, 204), f"{r.status_code} {r.text[:100]}")
        check("...produit gone, OF kept with NULL produit_id",
              db_one("select count(*) from produits where id=%s", (prod_of,)) == 0
              and db_one("select produit_id from ordres_fabrication where id=%s", (of_id,)) is None)

        fid = db_one("select id from fournisseurs where nom='F Test'")
        real_fl = fourmod.log_activity
        fourmod.log_activity = boom
        r = c.delete(f"/api/fournisseurs/{fid}?force=true", headers=H)
        fourmod.log_activity = real_fl
        check("forced failure in delete_fournisseur -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...fournisseur exists and BCs still linked (rolled back)",
              db_one("select count(*) from fournisseurs where id=%s", (fid,)) == 1
              and db_one("select count(*) from bons_commande where fournisseur_id=%s", (fid,)) >= 2)
        r = c.delete(f"/api/fournisseurs/{fid}?force=true", headers=H)
        check("forced delete_fournisseur succeeds", r.status_code in (200, 204), f"{r.status_code} {r.text[:100]}")
        check("...fournisseur gone, BCs kept with NULL fournisseur_id",
              db_one("select count(*) from fournisseurs where id=%s", (fid,)) == 0
              and db_one("select count(*) from bons_commande where id=%s and fournisseur_id is null", (bc_id,)) == 1)

        print("== analytics sweep (no assertions: the server-log guard fails on any SQL error)")
        sweep = {}
        for path, params in [
            ("/api/analytics/production", None),
            ("/api/analytics/price-history", {"produit_nom": "Pièce X"}),
            ("/api/analytics/achats", None),
            ("/api/analytics/inventory", {"period": "week"}),
            ("/api/analytics/inventory", {"period": "month"}),
            ("/api/analytics/inventory", {"period": "year"}),
            ("/api/analytics/operateurs", None),
            ("/api/analytics/business", None),
            ("/api/analytics/qualite", None),
            ("/api/analytics/materiaux", None),
            (f"/api/analytics/materiaux/{mat_id}", None),
            ("/api/analytics/fournisseurs", None),
            ("/api/analytics/cashflow", None),
            ("/api/analytics/oee", None),
            ("/api/analytics/fournisseurs/F Test/bcs", None),
            (f"/api/analytics/traceabilite/OF/{of_id}", None),
            (f"/api/analytics/traceabilite/BC/{bc_id}", None),
            (f"/api/analytics/traceabilite/BR/{br_id}", None),
            ("/api/analytics/alerts", None),
            ("/api/analytics/mom", None),
            ("/api/analytics/studio/profit", None),
            ("/api/analytics/studio/operations", None),
            ("/api/analytics/studio/capacity", None),
            ("/api/analytics/studio/scrap", None),
            ("/api/dashboard", None),
            ("/api/settings/info", None),
        ]:
            sweep[path] = c.get(path, headers=H, params=params).status_code
        print("   statuses:", sweep)
        # Studio's per-client "still owed" must equal the Créances screen (every open invoice, however old)
        _cr = c.get("/api/creances/summary", headers=H).json()
        _st = c.get("/api/analytics/studio/profit", headers=H).json()
        _owed = round(sum(float(x["outstanding"]) for x in _st["clients"]), 3)
        check("Studio total owed == Créances total_du", abs(_owed - float(_cr["totals"]["total_du"])) < 0.01, f"studio={_owed} creances={_cr['totals']['total_du']}")


        print("== forced failures in more @atomic routes (all-or-nothing)")
        # 1) warehouse: un-sets the old default, then inserts the new one; a late failure must keep the old default
        import routes.warehouses as whmod
        real_whl = whmod.log_activity
        r = c.post("/api/warehouses", headers=H, json={"code": "WH1", "nom": "Principal", "is_default": True})
        check("create default warehouse WH1", r.status_code in (200, 201), r.text[:150])
        wh_state = lambda: (db_one("select count(*) from warehouses"), db_one("select code from warehouses where is_default=true"))
        before = wh_state()
        whmod.log_activity = boom
        r = c.post("/api/warehouses", headers=H, json={"code": "WH2", "nom": "Second", "is_default": True})
        whmod.log_activity = real_whl
        check("forced failure in create_warehouse -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...WH1 still the default and WH2 not created (rolled back)", wh_state() == before,
              f"before={before} after={wh_state()}")
        r = c.post("/api/warehouses", headers=H, json={"code": "WH2", "nom": "Second", "is_default": True})
        check("create_warehouse succeeds: WH2 is now the only default",
              r.status_code in (200, 201) and wh_state() == (before[0] + 1, "WH2"), f"{r.status_code} {wh_state()}")

        # 2) stock movement: updates materiaux.stock_actuel AND inserts the ledger row
        import routes.materiaux as matmod
        real_matl = matmod.log_activity
        mv_state = lambda: (float(db_one("select stock_actuel from materiaux where id=%s", (mat_id,))), movs())
        before = mv_state()
        matmod.log_activity = boom
        r = c.post("/api/materiaux/mouvement", headers=H, json={"materiau_id": mat_id, "type": "ENTREE", "quantite": 2, "motif": "test"})
        matmod.log_activity = real_matl
        check("forced failure in mouvement_stock -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...stock and ledger unchanged (rolled back)", mv_state() == before, f"before={before} after={mv_state()}")
        r = c.post("/api/materiaux/mouvement", headers=H, json={"materiau_id": mat_id, "type": "ENTREE", "quantite": 2, "motif": "test"})
        check("mouvement_stock succeeds: stock +2 and one ledger row",
              r.status_code == 200 and mv_state() == (before[0] + 2, before[1] + 1), f"{r.status_code} {mv_state()}")

        # 3) product price change: updates produits.prix_vente_ht AND writes price_history
        r = c.post("/api/produits", headers=H, json={"nom": "Pièce Y", "prix_vente_ht": 100})
        pidy = db_one("select id from produits where nom='Pièce Y'")
        real_plc = prodmod.log_price_change
        ph = lambda: db_one("select count(*) from price_history")
        price = lambda: float(db_one("select prix_vente_ht from produits where id=%s", (pidy,)))
        before = (price(), ph())
        prodmod.log_price_change = boom
        r = c.put(f"/api/produits/{pidy}/prix?new_price=150&reason=test", headers=H)
        prodmod.log_price_change = real_plc
        check("forced failure in update_produit_price -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...price unchanged and no history row (rolled back)", (price(), ph()) == before,
              f"before={before} after={(price(), ph())}")
        r = c.put(f"/api/produits/{pidy}/prix?new_price=150&reason=test", headers=H)
        check("update_produit_price succeeds", r.status_code == 200 and price() == 150.0, f"{r.status_code} {r.text[:100]}")

        # 4) product BOM replace: DELETE of the old lines, then INSERTs; a failing INSERT must restore the old BOM
        import routes.produits.bom as pbommod
        real_pbex = pbommod.exe
        r = c.put(f"/api/produits/{pidy}/bom", headers=H, json=[{"materiau_id": mat_id, "quantite_par_unite": 2}])
        check("set initial product BOM", r.status_code == 200, r.text[:120])
        bom_state = lambda: db_one("select count(*) || ':' || coalesce(sum(quantite_par_unite),0) from bom where produit_id=%s", (pidy,))
        before = bom_state()
        def _fail_bom_insert(db, query, params=None):
            if "INSERT INTO bom" in query:
                boom()
            return real_pbex(db, query, params)
        pbommod.exe = _fail_bom_insert
        r = c.put(f"/api/produits/{pidy}/bom", headers=H, json=[{"materiau_id": mat_id, "quantite_par_unite": 5}])
        pbommod.exe = real_pbex
        check("forced failure in replace_bom -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...old BOM lines restored (DELETE rolled back)", bom_state() == before, f"before={before} after={bom_state()}")

        # 5) cancel a BC that already has an auto-created BR: BC + BR cascade commit together or not at all
        r = c.post("/api/fournisseurs", headers=H, json={"nom": "F Cancel"})
        r = c.post("/api/achats/bc", headers=H, json={"fournisseur": "F Cancel", "lignes": [
            {"materiau_id": mat_id, "description": "Acier", "quantite": 1, "unite": "kg"}]})
        bcx = r.json().get("id")
        r = c.put(f"/api/achats/bc/{bcx}/statut?statut=ENVOYE", headers=H)
        check("BC -> ENVOYE (BR auto-created) for the cancel test", r.status_code == 200, r.text[:120])
        import routes.achats.bc as bcmod
        real_bcl = bcmod.log_activity
        cancel_state = lambda: (db_one("select statut from bons_commande where id=%s", (bcx,)),
                                db_one("select statut from bons_reception where bc_id=%s", (bcx,)))
        before = cancel_state()
        bcmod.log_activity = boom
        r = c.put(f"/api/achats/bc/{bcx}/cancel", headers=H, json={"reason": "test annulation"})
        bcmod.log_activity = real_bcl
        check("forced failure in cancel_bc -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...BC and its BR keep their statuses (rolled back)", cancel_state() == before,
              f"before={before} after={cancel_state()}")
        r = c.put(f"/api/achats/bc/{bcx}/cancel", headers=H, json={"reason": "test annulation"})
        check("cancel_bc succeeds: BC and BR both ANNULE", r.status_code == 200 and cancel_state() == ("ANNULE", "ANNULE"),
              f"{r.status_code} {cancel_state()}")
        # regression: cancel_document used to put a sentence into the 50-char action column, so the
        # audit insert failed silently and cancellations were never recorded
        check("cancel_bc wrote its audit row (action CANCEL on bons_commande)",
              db_one("select count(*) from audit_log where action_type='CANCEL' and entity_type='bons_commande' and entity_id=%s", (bcx,)) >= 1)
        # regression: @log_delete used to log the response dict as entity_id (psycopg2 can't adapt it)
        dcl = c.post("/api/clients", headers=H, json={"nom": "Client a supprimer"}).json().get("id")
        r = c.request("DELETE", f"/api/clients/{dcl}", headers=H, json={"reason": "test"})
        check("deleting a client is audited (@log_delete resolves the entity id)",
              r.status_code in (200, 204) and db_one("select count(*) from audit_log where action_type='DELETE' and entity_id=%s", (dcl,)) >= 1,
              f"{r.status_code} {r.text[:100]}")

        # 6) OF approval: status change + audit; a failing audit must leave the OF in DRAFT
        r = c.post("/api/of", headers=H, json={"produit_id": pidy, "quantite": 3, "date_echeance": "2026-12-31"})
        ofy = db_one("select max(id) from ordres_fabrication")
        import routes.of.of as ofmod2
        real_ofl2 = ofmod2.log_activity
        of_status = lambda: db_one("select statut from ordres_fabrication where id=%s", (ofy,))
        before = of_status()
        ofmod2.log_activity = boom
        r = c.put(f"/api/of/{ofy}", headers=H, json={"statut": "APPROVED"})
        ofmod2.log_activity = real_ofl2
        check("forced failure in update_of -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...OF status unchanged (rolled back)", of_status() == before, f"before={before} after={of_status()}")
        r = c.put(f"/api/of/{ofy}", headers=H, json={"statut": "APPROVED"})
        check("update_of succeeds: OF APPROVED", r.status_code == 200 and of_status() == "APPROVED", f"{r.status_code} {r.text[:120]} {of_status()}")

        # 7) operation + its operators: the operation row must not survive a failed operator insert
        import routes.of.operations as opsmod
        real_opsex = opsmod.exe
        op_operator = db_one("select min(id) from operateurs")
        n_ops = lambda: db_one("select count(*) from of_operations where of_id=%s", (ofy,))
        before = n_ops()
        def _fail_op_operateur(db, query, params=None):
            if "INSERT INTO op_operateurs" in query:
                boom()
            return real_opsex(db, query, params)
        opsmod.exe = _fail_op_operateur
        r = c.post(f"/api/of/{ofy}/operations", headers=H, json={"operation_nom": "Découpe", "operateur_ids": [op_operator]})
        opsmod.exe = real_opsex
        check("forced failure in add_operation -> 500", r.status_code == 500, f"{r.status_code} {r.text[:100]}")
        check("...no orphan operation row (rolled back)", n_ops() == before, f"before={before} after={n_ops()}")
        r = c.post(f"/api/of/{ofy}/operations", headers=H, json={"operation_nom": "Découpe", "operateur_ids": [op_operator]})
        check("add_operation succeeds with its operator link", r.status_code in (200, 201) and n_ops() == before + 1
              and db_one("select count(*) from op_operateurs where of_operation_id=%s", (r.json().get("id"),)) == 1,
              f"{r.status_code} {r.text[:120]}")
        # 8) full edit of an OF: every operator, the labour-cost settings and the allocations survive
        two = [op_operator, db_one("select max(id) from operateurs")]
        if two[0] == two[1]:
            c.post("/api/operateurs", headers=H, json={"nom": "Second", "prenom": "Operateur", "specialite": "Découpe"})
            two[1] = db_one("select max(id) from operateurs")
        full = {"produit_id": pidy, "quantite": 3, "date_echeance": "2026-12-31",
                "operations": [{"operation_nom": "Découpe", "operateur_ids": two, "ordre": 1}]}
        r = c.put(f"/api/of/{ofy}/full", headers=H, json=full)
        check("full edit accepts two operators", r.status_code == 200, f"{r.status_code} {r.text[:120]}")
        oid = db_one("select id from of_operations where of_id=%s", (ofy,))
        c.put(f"/api/of/{ofy}/operations/{oid}", headers=H, json={"mode_calcul_mo": "MANUEL_PCS", "montant_mo_pcs": 7.5})
        with psycopg2.connect(uri) as cx, cx.cursor() as cur:
            cur.execute("update op_operateurs set heures_allocuees=4 where of_operation_id=%s", (oid,))
        r = c.put(f"/api/of/{ofy}/full", headers=H, json=full)
        oid = db_one("select id from of_operations where of_id=%s", (ofy,))
        check("...second edit keeps operators, labour-cost mode, rate and hours",
              r.status_code == 200
              and db_one("select count(*) from op_operateurs where of_operation_id=%s and heures_allocuees=4", (oid,)) == 2
              and db_one("select count(*) from of_operations where id=%s and mode_calcul_mo='MANUEL_PCS' and montant_mo_pcs=7.5", (oid,)) == 1,
              f"{r.status_code} {r.text[:120]}")
        # 9) stock alerts: below the minimum only, an article with no minimum never counts
        r = c.get("/api/inventory/dashboard", headers=H)
        below = db_one("select count(*) from materiaux where (actif or actif is null) and stock_actuel < stock_minimum")
        check("inventory alert count = articles below their minimum",
              r.status_code == 200 and r.json()["summary"]["alerts"] == below
              and db_one("select count(*) from materiaux where coalesce(stock_minimum,0)=0") > 0,
              f"{r.status_code} below={below} got={r.json().get('summary')}")
        print("== uploaded files: allow-list, magic bytes, safe serving (no stored XSS)")
        import base64 as _b64
        _PNG = bytes([0x89]) + b"PNG" + bytes([13, 10, 26, 10]) + bytes(24)
        _HTML = b"<html><script>alert(1)</script></html>"
        _SVG = b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'
        b64 = lambda b: _b64.b64encode(b).decode()
        cid_f = c.post("/api/clients", headers=H, json={"nom": "Client fichiers"}).json().get("id")
        up = lambda body: c.post(f"/api/clients/{cid_f}/files", headers=H, json=body)
        check("upload: text/html is rejected", up({"filename": "a.html", "content_type": "text/html", "file_data": b64(_HTML)}).status_code == 400)
        check("upload: image/svg+xml is rejected", up({"filename": "a.svg", "content_type": "image/svg+xml", "file_data": b64(_SVG)}).status_code == 400)
        check("upload: HTML disguised as image/png is rejected (magic bytes)",
              up({"filename": "x.png", "content_type": "image/png", "file_data": b64(_HTML)}).status_code == 400)
        r = up({"filename": 'ok".png', "content_type": "image/png", "file_data": b64(_PNG)})
        check("upload: a real PNG is accepted", r.status_code == 201, f"{r.status_code} {r.text[:100]}")
        fid_ok = r.json().get("id")
        d = c.get(f"/api/clients/{cid_f}/files/{fid_ok}/download", headers=H)
        cd = d.headers.get("content-disposition", "")
        check("download: attachment + nosniff + sandbox CSP + sanitized filename",
              d.status_code == 200 and cd.startswith("attachment") and d.headers.get("x-content-type-options") == "nosniff"
              and "sandbox" in d.headers.get("content-security-policy", "") and 'ok"' not in cd.split("filename*")[0], cd)
        # a row stored BEFORE this fix: HTML with a text/html type, planted directly in the database
        _c2 = psycopg2.connect(uri)
        _c2.autocommit = True
        _c2.cursor().execute("insert into client_files (client_id, filename, content_type, file_data, file_size) values (%s,%s,%s,%s,%s)",
                             (cid_f, "evil.html", "text/html", b64(_HTML), len(_HTML)))
        _c2.close()
        evil_id = db_one("select max(id) from client_files where content_type='text/html'")
        d = c.get(f"/api/clients/{cid_f}/files/{evil_id}/download", headers=H)
        check("download: a legacy text/html row is served as an opaque attachment, never as html",
              d.status_code == 200 and d.headers["content-type"].startswith("application/octet-stream")
              and d.headers["content-disposition"].startswith("attachment") and d.headers.get("x-content-type-options") == "nosniff",
              f"{d.headers.get('content-type')} {d.headers.get('content-disposition')}")
        ofx = db_one("select max(id) from ordres_fabrication")
        r = c.post(f"/api/of/{ofx}/documents", headers=H, json={"filename": "p.png", "content_type": "image/png", "file_data": b64(_PNG)})
        check("OF document: a real PNG is accepted", r.status_code == 201, f"{r.status_code} {r.text[:100]}")
        r = c.post(f"/api/of/{ofx}/documents", headers=H, json={"filename": "p.png", "content_type": "image/png", "file_data": b64(_HTML)})
        check("OF document: HTML disguised as an image is rejected", r.status_code == 400, f"{r.status_code}")
        r = c.post(f"/api/of/{ofx}/documents", headers=H, json={"filename": "p.html", "content_type": "text/html", "file_data": b64(_HTML)})
        check("OF document: text/html is rejected", r.status_code == 400, f"{r.status_code}")


        print("== reported items: audit-log page, operator alerts, SQL filter, admin lock-out, settings")
        # 1) the Activity page reads audit_log (the table log_activity writes)
        r = c.get("/api/auth/activity-logs?hours=24", headers=H)
        j = r.json() if r.status_code == 200 else {}
        check("activity-logs returns the real audit rows (action / created_at present)",
              r.status_code == 200 and j.get("total", 0) > 0 and bool(j.get("rows"))
              and "action" in j["rows"][0] and "created_at" in j["rows"][0], f"{r.status_code} {str(j)[:120]}")
        r = c.get("/api/auth/activity-logs?hours=24&action=CREATE", headers=H)
        check("activity-logs filters by action", r.status_code == 200 and all(x.get("action") == "CREATE" for x in r.json().get("rows", [])))
        r = c.get("/api/auth/activity-logs/stats?hours=24", headers=H)
        check("activity-logs stats are not empty", r.status_code == 200 and len(r.json().get("by_action_type", [])) > 0, r.text[:100])
        r = c.get("/api/auth/users", headers=H)
        check("users list (last_login from audit_log) works", r.status_code == 200 and len(r.json()) >= 1, f"{r.status_code}")

        # 2) operator alerts: an overdue OF must produce a SCHEDULE_OVERDUE alert (date.replace(time=...) used to raise)
        _op = db_one("select max(id) from operateurs")
        _ofo = db_one("select max(id) from ordres_fabrication")
        _c3 = psycopg2.connect(uri)
        _c3.autocommit = True
        _c3.cursor().execute("update ordres_fabrication set operateur_id=%s, statut='IN_PROGRESS', date_echeance='2020-01-01' where id=%s", (_op, _ofo))
        _c3.close()
        r = c.get(f"/api/dashboard/operator/{_op}/alerts", headers=H)
        kinds = [a.get("type") for a in r.json().get("alerts", [])] if r.status_code == 200 else []
        check("operator alerts include the overdue task (no swallowed exception)", "SCHEDULE_OVERDUE" in kinds, f"{r.status_code} {kinds}")

        # ...and one assigned per operation only, which is how work orders are really assigned
        with psycopg2.connect(uri) as cx, cx.cursor() as cur:
            cur.execute("update ordres_fabrication set operateur_id=null where id=%s", (_ofo,))
            cur.execute("delete from of_operations where of_id=%s", (_ofo,))
            cur.execute("insert into of_operations (of_id, ordre, nom, statut) values (%s,1,'Tournage','PENDING') returning id", (_ofo,))
            cur.execute("insert into op_operateurs (of_operation_id, operateur_id) values (%s,%s)", (cur.fetchone()[0], _op))
        r = c.get(f"/api/dashboard/operator/{_op}/alerts", headers=H)
        kinds = [a.get("type") for a in r.json().get("alerts", [])] if r.status_code == 200 else []
        check("operator assigned on an operation gets the overdue alert", "SCHEDULE_OVERDUE" in kinds, f"{r.status_code} {kinds}")

        # 3) the batches filter is parameterised
        r = c.get("/api/tresorerie/batches", params={"statut": "x' OR '1'='1"}, headers=H)
        check("batches filter: an injection string is treated as a plain value", r.status_code == 200 and r.json() == [], f"{r.status_code} {r.text[:100]}")
        r = c.get("/api/tresorerie/batches", params={"statut": "'"}, headers=H)
        check("batches filter: a lone quote no longer breaks the SQL", r.status_code == 200, f"{r.status_code}")

        # 4) an admin cannot lock the system out through PUT /api/auth/users/{id}
        r = c.put(f"/api/auth/users/{admin_id}", headers=H, json={"actif": False})
        check("an admin cannot deactivate their own account", r.status_code == 400
              and db_one("select actif from users where id=%s", (admin_id,)) is True, f"{r.status_code} {r.text[:100]}")
        if db_one("select count(*) from users where role='ADMIN' and actif") == 1:
            r = c.put(f"/api/auth/users/{admin_id}", headers=H, json={"role": "OPERATOR"})
            check("the last active admin cannot be demoted", r.status_code == 400
                  and db_one("select role from users where id=%s", (admin_id,)) == "ADMIN", f"{r.status_code} {r.text[:100]}")
        r = c.post("/api/auth/users", headers=H, json={"nom": "Second", "prenom": "Admin", "role": "ADMIN", "pin": "7391", "username": "admin2"})
        a2 = db_one("select id from users where username='admin2'")
        check("a second admin can be created", r.status_code in (200, 201) and a2 is not None, f"{r.status_code} {r.text[:100]}")
        if a2:
            r = c.put(f"/api/auth/users/{a2}", headers=H, json={"actif": False})
            check("with another active admin left, an admin can be deactivated", r.status_code == 200
                  and db_one("select actif from users where id=%s", (a2,)) is False, f"{r.status_code} {r.text[:100]}")

        # 5) settings bulk: key validation + audit entry (secrets masked)
        r = c.put("/api/settings/bulk", headers=H, json={"settings": {"bad key; drop table": "x"}})
        check("settings bulk rejects an invalid key", r.status_code == 400, f"{r.status_code} {r.text[:100]}")
        r = c.put("/api/settings/bulk", headers=H, json={"settings": {"x" * 100: "v" * 6000}})
        check("settings bulk rejects an oversized value", r.status_code == 400, f"{r.status_code}")
        r = c.put("/api/settings/bulk", headers=H, json={"settings": {"currency": "EUR", "smtp_password": "topsecret123"}})
        check("settings bulk accepts valid keys", r.status_code == 200, f"{r.status_code} {r.text[:100]}")
        _row = db_one("select new_value::text from audit_log where entity_type='SETTINGS' order by id desc limit 1")
        check("settings bulk is audited and the password is masked in the audit trail",
              _row is not None and "EUR" in _row and "topsecret123" not in _row and "***" in _row, str(_row)[:140])



def qa_fix_checks():
    """Regression checks for the owner QA report (2026-11-30): PIN uniqueness, input
    validation, payment / invoice / quote rules, stock race, PDF previews."""
    import threading
    import time as _time
    from fastapi.testclient import TestClient
    import rate_limit as rl
    import main

    with TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost") as c:
        rl.clear_all_for_tests()
        r = c.post("/api/auth/login", json={"pin": "4821", "username": "admin"})
        H = {"Authorization": "Bearer " + r.json()["token"]}

        print("== QA: users / PIN")
        r = c.post("/api/auth/users", headers=H, json={"nom": "Fin", "prenom": "Ance", "role": "FINANCE", "pin": "4821", "username": "fin1"})
        check("a PIN already used by another user is refused (409)", r.status_code == 409, f"{r.status_code} {r.text[:120]}")
        for bad_pin in ("ab", "1234", "7777", "12345"):
            r = c.post("/api/auth/users", headers=H, json={"nom": "W", "prenom": "P", "role": "FINANCE", "pin": bad_pin, "username": f"w{bad_pin}"})
            check(f"weak/invalid PIN {bad_pin!r} refused (400)", r.status_code == 400, f"{r.status_code} {r.text[:100]}")
        r = c.post("/api/auth/users", headers=H, json={"nom": "G", "prenom": "M", "role": "GODMODE", "pin": "5093", "username": "god"})
        check("unknown role refused (400)", r.status_code == 400, f"{r.status_code} {r.text[:100]}")
        r = c.post("/api/auth/users", headers=H, json={"nom": "Fin", "prenom": "Ance", "role": "FINANCE", "pin": "5093", "username": "fin1"})
        check("a user with a unique PIN is created", r.status_code in (200, 201), f"{r.status_code} {r.text[:100]}")
        # a MANAGER creating an operator login cannot choose (and so cannot probe) PINs
        import auth as _auth
        cx = psycopg2.connect(uri); cx.autocommit = True
        cx.cursor().execute("INSERT INTO users (username,nom,prenom,role,pin_hash,pin_lookup,actif) VALUES ('mgr','M','G','MANAGER',%s,%s,TRUE)",
                            (_auth.hash_pin("6284"), __import__("pin_policy").pin_lookup("6284")))
        cx.close()
        rl.clear_all_for_tests()
        HM = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"pin": "6284"}).json()["token"]}
        op_id = c.post("/api/operateurs", headers=H, json={"nom": "Op", "prenom": "Probe", "specialite": "X"}).json().get("id")
        r = c.post(f"/api/operateurs/{op_id}/create-user", headers=HM, json={"pin": "4821", "role": "OPERATOR"})
        got = r.json().get("pin") if r.status_code == 200 else None
        check("a manager trying the admin's PIN gets no 'already used' answer; the server assigns another PIN",
              r.status_code == 200 and got and got != "4821" and len(got) == 4, f"{r.status_code} {r.text[:120]}")
        # Its PIN is random: free it, so it can never be one of the fixed PINs used below (e.g. the "wrong" one).
        cx = psycopg2.connect(uri); cx.autocommit = True
        cx.cursor().execute("UPDATE users SET actif=FALSE WHERE pin_lookup=%s", (__import__("pin_policy").pin_lookup(got or ""),))
        cx.close()
        op2 = c.post("/api/operateurs", headers=H, json={"nom": "Op", "prenom": "Deux", "specialite": "X"}).json().get("id")
        r = c.post(f"/api/operateurs/{op2}/create-user", headers=HM, json={"role": "ADMIN"})
        check("a manager cannot create an ADMIN account (403)", r.status_code == 403, f"{r.status_code} {r.text[:100]}")
        rl.clear_all_for_tests()
        r = c.post("/api/auth/login", json={"pin": "5093"})
        check("PIN-only login returns the right account", r.status_code == 200 and r.json().get("role") == "FINANCE", r.text[:120])
        r = c.post("/api/auth/login", json={"pin": "4821"})
        check("admin PIN still logs in as ADMIN", r.status_code == 200 and r.json().get("role") == "ADMIN", r.text[:120])

        # legacy duplicate (created before the fix, straight in the DB): PIN-only login refuses it
        import auth
        cx = psycopg2.connect(uri); cx.autocommit = True
        cx.cursor().execute("INSERT INTO users (username,nom,prenom,role,pin_hash,actif) VALUES ('dup','D','U','FINANCE',%s,TRUE)",
                            (auth.hash_pin("4821"),))
        cx.cursor().execute("UPDATE users SET pin_lookup=NULL WHERE username='admin'")
        cx.close()
        rl.clear_all_for_tests()
        r = c.post("/api/auth/login", json={"pin": "4821"})
        check("a PIN shared by two old accounts is refused on PIN-only login (409)", r.status_code == 409, f"{r.status_code} {r.text[:120]}")
        r = c.post("/api/auth/login", json={"pin": "4821", "username": "admin"})
        check("...but username + PIN still works for the admin", r.status_code == 200 and r.json().get("role") == "ADMIN", r.text[:120])
        cx = psycopg2.connect(uri); cx.autocommit = True
        cx.cursor().execute("UPDATE users SET actif=FALSE WHERE username='dup'")
        cx.close()

        for i in range(8):
            c.post("/api/auth/users", headers=H, json={"nom": f"U{i}", "prenom": "X", "role": "OPERATOR", "pin": f"{2031 + i * 7:04d}", "username": f"u{i}"})
        rl.clear_all_for_tests()
        for i in range(8):        # each logs in once: their PIN fingerprint is stored
            c.post("/api/auth/login", json={"pin": f"{2031 + i * 7:04d}"})
        rl.clear_all_for_tests()
        t0 = _time.perf_counter()
        r = c.post("/api/auth/login", json={"pin": "9086"})
        dt = _time.perf_counter() - t0
        check("a wrong PIN costs at most one bcrypt check (< 0.6 s with 10+ users)", r.status_code == 401 and dt < 0.6, f"{r.status_code} {dt:.2f}s")
        rl.clear_all_for_tests()

        print("== QA: input validation")
        cl = c.post("/api/clients", headers=H, json={"nom": "Client QA"}).json()["id"]
        cl2 = c.post("/api/clients", headers=H, json={"nom": "Autre client"}).json()["id"]
        line = lambda **kw: {"designation": "Pièce", "quantite": 2, "prix_unitaire_ht": 100, **kw}
        n_devis = lambda: db_one("select count(*) from devis")
        before = n_devis()
        r = c.post("/api/devis", headers={**H, "content-type": "application/json"},
                   content='{"client_id": %d, "lignes": [{"designation": "x", "quantite": NaN, "prix_unitaire_ht": 1}]}' % cl)
        check("NaN literal in a quote -> 400 and nothing stored", r.status_code == 400 and n_devis() == before, f"{r.status_code} {r.text[:100]}")
        for label, ln in (("string 'nan'", line(quantite="nan")), ("Infinity", line(prix_unitaire_ht="inf")),
                          ("negative quantity", line(quantite=-3)), ("zero quantity", line(quantite=0)),
                          ("negative price", line(prix_unitaire_ht=-5)), ("text quantity", line(quantite="abc")),
                          ("overflow 1e308", line(prix_unitaire_ht=1e308))):
            r = c.post("/api/devis", headers=H, json={"client_id": cl, "lignes": [ln]})
            check(f"quote with {label} -> 400", r.status_code == 400 and n_devis() == before, f"{r.status_code} {r.text[:100]}")
        r = c.post("/api/devis", headers=H, json={"client_id": cl, "date_devis": "31/02/2026", "lignes": [line()]})
        check("invalid date -> 400 (not 500)", r.status_code == 400, f"{r.status_code} {r.text[:100]}")
        r = c.post("/api/devis", headers=H, json={"client_id": 999999, "lignes": [line()]})
        check("unknown client id -> 400 (not 500)", r.status_code == 400, f"{r.status_code} {r.text[:100]}")
        r = c.post("/api/devis", headers=H, json={"client_id": cl, "lignes": [line(quantite="1 250,5")]})
        check("comma decimal '1 250,5' is read as 1250.5", r.status_code == 201
              and float(db_one("select quantite from devis_lignes where devis_id=%s", (r.json().get("id"),)) or 0) == 1250.5, r.text[:120])
        r = c.get("/api/devis", headers=H)
        check("quote list still loads", r.status_code == 200, f"{r.status_code}")
        r = c.post("/api/clients", headers=H, json={"nom": "   "})
        check("client with a blank name -> 422", r.status_code == 422, f"{r.status_code}")
        r = c.post("/api/clients", headers=H, json={"nom": "X" * 5000})
        check("client name of 5000 chars -> 422 (not 500)", r.status_code == 422, f"{r.status_code}")
        r = c.post("/api/clients", headers=H, json={"nom": "Mail", "email": "not-an-email"})
        check("client with an invalid e-mail -> 422", r.status_code == 422 and "mail" in r.json().get("detail", "").lower(), r.text[:120])
        r = c.post("/api/materiaux", headers=H, json={"nom": "Neg", "unite": "kg", "stock_actuel": -50})
        check("negative opening stock -> 422", r.status_code == 422, f"{r.status_code}")
        r = c.post("/api/produits", headers=H, json={"nom": "Neg", "prix_vente_ht": -10})
        check("negative product price -> 422", r.status_code == 422, f"{r.status_code} {r.text[:80]}")

        print("== QA: quote lifecycle")
        mk = lambda **kw: c.post("/api/devis", headers=H, json={"client_id": cl, "lignes": [line()], **kw}).json()["id"]
        d1 = mk()
        r = c.post(f"/api/devis/{d1}/convert", headers=H, json={})
        check("a draft quote cannot be converted (409)", r.status_code == 409, f"{r.status_code} {r.text[:100]}")
        r = c.put(f"/api/devis/{d1}", headers=H, json={"client_id": cl, "lignes": [line(quantite=3)]})
        check("a draft quote can be edited", r.status_code == 200 and float(r.json().get("montant_ht") or 0) == 300.0, r.text[:120])
        c.put(f"/api/devis/{d1}/statut", headers=H, json={"statut": "REFUSE"})
        r = c.post(f"/api/devis/{d1}/convert", headers=H, json={})
        check("a refused quote cannot be converted (409)", r.status_code == 409, f"{r.status_code}")
        r = c.put(f"/api/devis/{d1}/statut", headers=H, json={"statut": "CONVERTI"})
        check("CONVERTI cannot be set by hand (409)", r.status_code == 409, f"{r.status_code}")
        d2 = c.post("/api/devis", headers=H, json={"client_nom": "Prospect Nouveau", "lignes": [line()]}).json()["id"]
        c.put(f"/api/devis/{d2}/statut", headers=H, json={"statut": "ENVOYE"})
        r = c.put(f"/api/devis/{d2}", headers=H, json={"client_id": cl, "lignes": [line()]})
        check("a sent quote is frozen (edit -> 409)", r.status_code == 409, f"{r.status_code}")
        c.put(f"/api/devis/{d2}/statut", headers=H, json={"statut": "ACCEPTE"})
        r = c.delete(f"/api/devis/{d2}", headers=H)
        check("an accepted quote cannot be deleted (409)", r.status_code == 409, f"{r.status_code}")
        r = c.post(f"/api/devis/{d2}/convert", headers=H, json={})
        cmd = r.json() if r.status_code == 201 else {}
        check("an accepted prospect quote converts, and the order gets a real client",
              r.status_code == 201 and cmd.get("client_id") and db_one("select nom from clients where id=%s", (cmd.get("client_id"),)) == "Prospect Nouveau",
              f"{r.status_code} {r.text[:120]}")
        r = c.get(f"/api/devis/{d2}", headers=H)
        check("the quote exposes its order (commande_id)", r.json().get("commande_id") == cmd.get("id"), r.text[:120])
        r = c.post(f"/api/devis/{d2}/convert", headers=H, json={})
        check("converting again returns the same order (no duplicate)", r.json().get("id") == cmd.get("id")
              and db_one("select count(*) from commandes_client where devis_id=%s", (d2,)) == 1, r.text[:100])
        r = c.delete(f"/api/devis/{d2}", headers=H)
        check("a converted quote cannot be deleted (409)", r.status_code == 409, f"{r.status_code}")
        r = c.delete(f"/api/commandes-client/{cmd.get('id')}", headers=H)
        check("deleting the order puts the quote back to ACCEPTE", r.status_code == 200
              and db_one("select statut from devis where id=%s", (d2,)) == "ACCEPTE", f"{r.status_code} {r.text[:100]}")

        print("== QA: new products asked by a customer (created only when the quote is accepted)")
        n_prod = lambda: db_one("select count(*) from produits")
        newline = {"designation": "Rouleau spécial Ø300", "quantite": 4, "prix_unitaire_ht": 480}
        dr = c.post("/api/devis", headers=H, json={"client_id": cl, "lignes": [newline]}).json()["id"]
        before = n_prod()
        c.put(f"/api/devis/{dr}/statut", headers=H, json={"statut": "ENVOYE"})
        c.put(f"/api/devis/{dr}/statut", headers=H, json={"statut": "REFUSE"})
        check("a refused quote adds nothing to the product catalogue", n_prod() == before, f"{n_prod()} vs {before}")
        da = c.post("/api/devis", headers=H, json={"client_id": cl, "lignes": [newline, {"designation": "Transport", "quantite": 1, "prix_unitaire_ht": 60}]}).json()["id"]
        c.put(f"/api/devis/{da}/statut", headers=H, json={"statut": "ACCEPTE"})
        lids = [r for r in (c.get(f"/api/devis/{da}", headers=H).json()["lignes"])]
        r = c.post(f"/api/devis/{da}/convert", headers=H, json={"nouveaux_produits": [{"ligne_id": lids[0]["id"], "nom": "Rouleau spécial Ø300", "prix_vente_ht": 480}]})
        check("a new product without its unit is refused, and nothing is created", r.status_code == 400 and n_prod() == before
              and db_one("select count(*) from commandes_client where devis_id=%s", (da,)) == 0, f"{r.status_code} {r.text[:100]}")
        rl.clear_all_for_tests()
        tok_f = c.post("/api/auth/login", json={"pin": "5093"}).json().get("token")
        r = c.post(f"/api/devis/{da}/convert", headers={"Authorization": f"Bearer {tok_f}"},
                   json={"nouveaux_produits": [{"ligne_id": lids[0]["id"], "nom": "Rouleau spécial Ø300", "unite": "pcs", "prix_vente_ht": 480}]})
        check("FINANCE cannot add products to the catalogue (403)", r.status_code == 403 and n_prod() == before, f"{r.status_code} {r.text[:100]}")
        r = c.post(f"/api/devis/{da}/convert", headers=H, json={"nouveaux_produits": [{"ligne_id": lids[0]["id"], "nom": "Rouleau spécial Ø300", "unite": "pcs", "prix_vente_ht": 480, "famille": "Rouleaux"}]})
        pid = db_one("select id from produits where nom='Rouleau spécial Ø300'")
        cmd_line = db_one("select produit_id from commande_client_lignes where commande_id=%s and designation='Rouleau spécial Ø300'", (r.json().get("id"),))
        check("on conversion the new product is created and linked to the quote and the order",
              r.status_code == 201 and pid is not None and cmd_line == pid
              and db_one("select produit_id from devis_lignes where id=%s", (lids[0]["id"],)) == pid
              and float(db_one("select prix_vente_ht from produits where id=%s", (pid,))) == 480.0, f"{r.status_code} {r.text[:120]} pid={pid} line={cmd_line}")
        check("a line not chosen as a product (e.g. Transport) stays plain text",
              db_one("select produit_id from commande_client_lignes where commande_id=%s and designation='Transport'", (r.json().get("id"),)) is None
              and db_one("select count(*) from produits where nom='Transport'") == 0)

        print("== QA: articles typed as new products are created automatically once ordered")
        typed = {"designation": "Carter soudé CX-9", "quantite": 2, "prix_unitaire_ht": 350, "nouveau_produit": True}
        service = {"designation": "Livraison express", "quantite": 1, "prix_unitaire_ht": 40}
        dn = c.post("/api/devis", headers=H, json={"client_id": cl, "lignes": [typed, service]}).json()["id"]
        check("a quote with a typed new product adds nothing to the catalogue",
              db_one("select count(*) from produits where nom='Carter soudé CX-9'") == 0
              and db_one("select nouveau_produit from devis_lignes where devis_id=%s and designation='Carter soudé CX-9'", (dn,)) is True)
        c.put(f"/api/devis/{dn}/statut", headers=H, json={"statut": "ACCEPTE"})
        r = c.post(f"/api/devis/{dn}/convert", headers=H, json={})
        pid_t = db_one("select id from produits where nom='Carter soudé CX-9'")
        check("converting the accepted quote creates the typed product, to complete, linked on the order",
              r.status_code == 201 and pid_t is not None
              and db_one("select a_completer from produits where id=%s", (pid_t,)) is True
              and db_one("select unite from produits where id=%s", (pid_t,)) == "pcs"
              and float(db_one("select prix_vente_ht from produits where id=%s", (pid_t,))) == 350.0
              and db_one("select produit_id from commande_client_lignes where commande_id=%s and designation='Carter soudé CX-9'", (r.json().get("id"),)) == pid_t
              and [p["id"] for p in r.json().get("produits_crees", [])] == [pid_t],
              f"{r.status_code} {r.text[:160]}")
        check("the service line of that quote stays plain text",
              db_one("select produit_id from commande_client_lignes where commande_id=%s and designation='Livraison express'", (r.json().get("id"),)) is None
              and db_one("select count(*) from produits where nom='Livraison express'") == 0)
        r = c.get("/api/produits/a-completer/count", headers=H)
        n_todo = r.json().get("count")
        check("the products to complete are counted for the menu", r.status_code == 200 and n_todo >= 1, r.text[:100])
        c.put(f"/api/produits/{pid_t}", headers=H, json={"famille": "Carters"})
        check("saving the product sheet completes it",
              db_one("select a_completer from produits where id=%s", (pid_t,)) is False
              and c.get("/api/produits/a-completer/count", headers=H).json().get("count") == n_todo - 1)

        r = c.post("/api/commandes-client", headers=H, json={"client_id": cl, "lignes": [
            {"designation": "Bride usinée BU-12", "quantite": 3, "prix_unitaire_ht": 90, "nouveau_produit": True},
            {"designation": "Carter soudé CX-9", "quantite": 1, "prix_unitaire_ht": 350, "nouveau_produit": True}, service]})
        cmd_d = r.json().get("id")
        pid_b = db_one("select id from produits where nom='Bride usinée BU-12'")
        check("a direct order (no quote) creates its typed new products at once",
              r.status_code == 201 and pid_b is not None
              and db_one("select produit_id from commande_client_lignes where commande_id=%s and designation='Bride usinée BU-12'", (cmd_d,)) == pid_b
              and db_one("select a_completer from produits where id=%s", (pid_b,)) is True,
              f"{r.status_code} {r.text[:160]}")
        check("a typed name already in the catalogue is linked, not duplicated",
              db_one("select count(*) from produits where nom='Carter soudé CX-9'") == 1
              and db_one("select produit_id from commande_client_lignes where commande_id=%s and designation='Carter soudé CX-9'", (cmd_d,)) == pid_t)
        r = c.get(f"/api/commandes-client/{cmd_d}", headers=H)
        check("the order detail tells which articles are to complete",
              any(l.get("produit_id") == pid_b and l.get("produit_a_completer") is True for l in r.json().get("lignes", [])), r.text[:160])

        rl.clear_all_for_tests()
        tok_f2 = c.post("/api/auth/login", json={"pin": "5093"}).json().get("token")
        HF = {"Authorization": f"Bearer {tok_f2}"}
        r = c.post("/api/commandes-client", headers=HF, json={"client_id": cl, "lignes": [
            {"designation": "Palier FIN-7", "quantite": 1, "prix_unitaire_ht": 70, "nouveau_produit": True}]})
        cmd_f = r.json().get("id")
        check("an order entered by Finance keeps its new article pending (no product created)",
              r.status_code == 201 and r.json().get("produits_en_attente") == 1
              and db_one("select count(*) from produits where nom='Palier FIN-7'") == 0, f"{r.status_code} {r.text[:120]}")
        r = c.post(f"/api/commandes-client/{cmd_f}/produits", headers=HF, json={})
        check("Finance cannot create the pending product (403)", r.status_code == 403, f"{r.status_code}")
        r = c.post(f"/api/commandes-client/{cmd_f}/produits", headers=H, json={})
        pid_f = db_one("select id from produits where nom='Palier FIN-7'")
        check("a manager creates the pending product from the order",
              r.status_code == 201 and pid_f is not None
              and db_one("select produit_id from commande_client_lignes where commande_id=%s", (cmd_f,)) == pid_f,
              f"{r.status_code} {r.text[:120]}")
        r = c.post(f"/api/commandes-client/{cmd_f}/produits", headers=H, json={})
        check("nothing left to create is a 400", r.status_code == 400, f"{r.status_code}")

        print("== QA P2: tax id, finance summary")
        r = c.post("/api/clients", headers=H, json={"nom": "MF Bad", "matricule_fiscal": "abc"})
        check("a Tunisian customer with a malformed tax id is refused (400)", r.status_code == 400, f"{r.status_code} {r.text[:100]}")
        r = c.post("/api/clients", headers=H, json={"nom": "MF Ok", "matricule_fiscal": "1234567 a / a / m / 000"})
        cid_mf = r.json().get("id")
        check("a well-formed tax id is accepted and normalised", r.status_code == 201
              and db_one("select matricule_fiscal from clients where id=%s", (cid_mf,)) == "1234567A/A/M/000", r.text[:100])
        r = c.post("/api/clients", headers=H, json={"nom": "Foreign", "pays": "France", "matricule_fiscal": "FR12345678901"})
        check("a foreign customer's tax id is free text", r.status_code == 201, f"{r.status_code} {r.text[:100]}")
        r = c.get("/api/dashboard/finance", headers=H)
        check("dashboard finance figures load", r.status_code == 200 and {"ca_mois", "encaisse_mois", "tresorerie"} <= set(r.json()), r.text[:150])

        print("== QA retest: service lines, PDF roles, pool")
        # an order with a service line (no product) can be delivered and invoiced; no stock leaves for it
        pr_s = c.post("/api/materiaux", headers=H, json={"nom": "Svc stock", "unite": "pcs", "stock_actuel": 10}).json()["id"]
        prod_s = c.post("/api/produits", headers=H, json={"nom": "Axe service-test", "prix_vente_ht": 50, "unite": "pcs", "materiau_id": pr_s}).json()["id"]
        prod_of = c.post("/api/produits", headers=H, json={"nom": "Made to order", "prix_vente_ht": 900, "unite": "pcs"}).json()["id"]
        dsv = c.post("/api/devis", headers=H, json={"client_id": cl, "lignes": [
            {"produit_id": prod_s, "designation": "Axe service-test", "quantite": 2, "prix_unitaire_ht": 50},
            {"designation": "Transport", "quantite": 1, "prix_unitaire_ht": 60},
            {"produit_id": prod_of, "designation": "Made to order", "quantite": 1, "prix_unitaire_ht": 900}]}).json()["id"]
        c.put(f"/api/devis/{dsv}/statut", headers=H, json={"statut": "ACCEPTE"})
        csv = c.post(f"/api/devis/{dsv}/convert", headers=H, json={}).json()["id"]
        r = c.post(f"/api/bl/from-commande/{csv}", headers=H, json={})
        blsv = r.json().get("id")
        lines_sv = db_one("select count(*) from bl_lignes where bl_id=%s", (blsv,)) if blsv else None
        check("a BL from an order keeps the service line and leaves out the made-to-order product",
              r.status_code == 201 and lines_sv == 2 and "Made to order" in r.json().get("message", ""), f"{r.status_code} {r.text[:160]} lines={lines_sv}")
        before_mv = db_one("select count(*) from mouvements_stock")
        r = c.post(f"/api/bl/{blsv}/valider", headers=H, json={})
        check("validating it moves stock for the article only (1 movement), not for the service",
              r.status_code == 200 and db_one("select count(*) from mouvements_stock") == before_mv + 1
              and float(db_one("select stock_actuel from materiaux where id=%s", (pr_s,))) == 8.0, f"{r.status_code} {r.text[:160]}")
        mine = c.get("/api/materiaux/mouvements", headers=H, params={"materiau_id": pr_s, "limit": 100}).json()
        check("the material sheet history lists that item only",
              len(mine) >= 1 and all(m["materiau_id"] == pr_s for m in mine), str(mine)[:160])
        r = c.post("/api/factures/from-bls", headers=H, json={"bl_ids": [blsv]})
        check("the invoice carries the service line", r.status_code == 201
              and db_one("select count(*) from facture_lignes where facture_id=%s and designation='Transport'", (r.json().get("id"),)) == 1, r.text[:160])
        inv_id = r.json().get("id")
        from datetime import date as _d
        check("a draft invoice carries a provisional number (PROV-)",
              str(r.json().get("numero", "")).startswith("PROV-"), str(r.json())[:120])
        # chronological, per-year series (direct calls on a scratch connection, rolled back)
        from database_postgres import invoice_numero
        from fastapi import HTTPException as _HE2
        cn = psycopg2.connect(uri)
        try:
            cn.cursor().execute("""INSERT INTO factures (numero, client_id, client_nom, date_facture, montant_ht, montant_ttc, statut)
                                   VALUES ('FAC-2031-005', %s, 'x', '2031-06-10', 1, 1, 'ENVOYEE')""", (cl,))
            try:
                invoice_numero(cn, "2031-06-01"); early = "accepted"
            except _HE2 as e:
                early = e.status_code
            check("an invoice dated before the last one of its series is refused (409)", early == 409, str(early))
            check("same day as the last invoice gets the next number", invoice_numero(cn, "2031-06-10") == "FAC-2031-006")
            check("a new year starts its own series at 001", invoice_numero(cn, "2032-01-02") == "FAC-2032-001")
        finally:
            cn.rollback(); cn.close()
        # a draft is cancelled, never deleted: the number stays in the series
        r_del = c.delete(f"/api/factures/{inv_id}", headers=H)
        check("deleting a draft invoice keeps it, cancelled (no gap in numbering)",
              r_del.status_code == 200 and db_one("select statut from factures where id=%s", (inv_id,)) == "ANNULEE",
              f"{r_del.status_code} {r_del.text[:120]}")
        # an issued invoice in a closed period cannot be cancelled: credit note instead
        cx = psycopg2.connect(uri); cx.autocommit = True
        cu = cx.cursor()
        cu.execute("""INSERT INTO factures (numero, client_id, client_nom, date_facture, montant_ht, montant_ttc, statut)
                      VALUES ('FAC-2020-001', %s, 'x', '2020-01-15', 1, 1, 'ENVOYEE') RETURNING id""", (cl,))
        old_inv = cu.fetchone()[0]
        cu.execute("SELECT valeur FROM settings WHERE cle='periode_cloturee_au'")
        prev_lock = cu.fetchone()
        cu.execute("""INSERT INTO settings (cle, valeur, type, groupe, description) VALUES ('periode_cloturee_au','2020-12-31','text','Finance','t')
                      ON CONFLICT (cle) DO UPDATE SET valeur='2020-12-31'""")
        rc = c.delete(f"/api/factures/{old_inv}", headers=H)
        rs = c.put(f"/api/factures/{old_inv}/statut", headers=H, json={"statut": "ANNULEE"})
        check("an issued invoice in a closed period cannot be cancelled (credit note required)",
              rc.status_code == 409 and rs.status_code == 409 and "avoir" in rc.text, f"{rc.status_code} {rs.status_code} {rc.text[:120]}")
        if prev_lock:
            cu.execute("UPDATE settings SET valeur=%s WHERE cle='periode_cloturee_au'", (prev_lock[0],))
        else:
            cu.execute("DELETE FROM settings WHERE cle='periode_cloturee_au'")
        cx.close()
        # PDFs need the document's roles
        rl.clear_all_for_tests()
        cx = psycopg2.connect(uri); cx.autocommit = True
        cx.cursor().execute("INSERT INTO users (username,nom,prenom,role,pin_hash,pin_lookup,actif) VALUES ('oppdf','O','P','OPERATOR',%s,%s,TRUE)",
                            (auth.hash_pin("7406"), __import__("pin_policy").pin_lookup("7406")))
        cx.close()
        HO = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"pin": "7406"}).json()["token"]}
        for label, url in (("quote", f"/api/devis/{dsv}/pdf"), ("order", f"/api/commandes-client/{csv}/pdf"),
                           ("invoice", f"/api/factures/{r.json().get('id')}/pdf"), ("delivery note", f"/api/bl/{blsv}/pdf")):
            ro = c.get(url, headers=HO)
            ra = c.get(url, headers=H)
            check(f"{label} PDF: refused to an operator (403), allowed to an admin", ro.status_code == 403 and ra.status_code == 200,
                  f"op={ro.status_code} admin={ra.status_code}")
        # e-mailing a quote / invoice: told at once when mail is not set up, queued when it is
        inv = r.json().get("id")
        import os as _os
        for label, url in (("quote", f"/api/devis/{dsv}/email"), ("invoice", f"/api/factures/{inv}/email")):
            if label == "invoice" and db_one("select statut from factures where id=%s", (inv,)) in ("BROUILLON", "ANNULE", "ANNULEE"):
                rd = c.post(url, headers=H, json={"to": "client@exemple.tn"})
                check("an invoice that is not issued cannot be e-mailed", rd.status_code == 400, rd.text[:120])
                continue
            saved = {k: _os.environ.pop(k, None) for k in ("SMTP_USER", "SMTP_PASS")}
            rn = c.post(url, headers=H, json={"to": "client@exemple.tn"})
            _os.environ.update({"SMTP_USER": "u", "SMTP_PASS": "p"})
            ry = c.post(url, headers=H, json={"to": "client@exemple.tn"})
            cx = psycopg2.connect(uri); cx.autocommit = True
            cx.cursor().execute("DELETE FROM jobs WHERE type='email'")   # nothing to really send from a test
            cx.close()
            ro = c.post(url, headers=HO, json={"to": "client@exemple.tn"})
            for k, v in saved.items():
                _os.environ.pop(k, None) if v is None else _os.environ.__setitem__(k, v)
            check(f"{label} e-mail: refused without SMTP (400), queued with it, never for an operator",
                  rn.status_code == 400 and ry.status_code == 200 and ry.json().get("queued") and ro.status_code == 403,
                  f"{rn.status_code} {ry.status_code} {ry.text[:120]} {ro.status_code}")
        # a recurring charge not yet generated this month shows as a notification, and goes once generated
        from datetime import datetime as _dt
        cat = db_one("select id from categories_charges where actif limit 1")
        if cat:
            rr = c.post("/api/charges/recurrentes", headers=H, json={"libelle": "Loyer test", "categorie_id": cat, "montant_ht": 100})
            due = [n for n in c.get("/api/notifications", headers=H).json()["items"] if n["type"] == "charges"]
            c.post("/api/charges/recurrentes/generer", headers=H, json={"mois": _dt.now().strftime("%Y-%m")})
            left = [n for n in c.get("/api/notifications", headers=H).json()["items"] if n["type"] == "charges"]
            check("recurring charges to generate are notified until generated", rr.status_code == 201 and len(due) == 1 and not left,
                  f"{rr.status_code} {rr.text[:100]} {due} {left}")
        # reports over a chosen period
        for url in ("/api/rapports/production-mensuelle", "/api/rapports/operateurs"):
            rp = c.get(url, headers=H, params={"du": "2000-01-01", "au": "2000-01-31"})
            rb = c.get(url, headers=H, params={"du": "2000-02-01", "au": "2000-01-31"})
            check(f"{url} accepts a period and refuses a reversed one", rp.status_code == 200 and rb.status_code == 400
                  and all(not x.get("total_ops") for x in rp.json()), f"{rp.status_code} {rp.text[:100]} {rb.status_code}")
        # a payment reminder by e-mail is sent and recorded in one call
        cid = db_one("select id from clients order by id limit 1")
        before = db_one("select count(*) from relances where client_id=%s", (cid,))
        body = {"client_id": cid, "niveau": 2, "to": "client@exemple.tn", "subject": "Relance", "message": "Bonjour"}
        saved = {k: _os.environ.get(k) for k in ("SMTP_USER", "SMTP_PASS")}
        _os.environ.update({"SMTP_USER": "u", "SMTP_PASS": "p"})
        re_ok = c.post("/api/creances/relance/email", headers=H, json=body)
        re_bad = c.post("/api/creances/relance/email", headers=H, json={**body, "to": "nope"})
        cx = psycopg2.connect(uri); cx.autocommit = True
        cx.cursor().execute("DELETE FROM jobs WHERE type='email'")
        cx.close()
        for k, v in saved.items():
            _os.environ.pop(k, None) if v is None else _os.environ.__setitem__(k, v)
        check("reminder e-mail is queued and recorded; a bad address records nothing",
              re_ok.status_code == 201 and re_bad.status_code == 400
              and db_one("select count(*) from relances where client_id=%s", (cid,)) == before + 1,
              f"{re_ok.status_code} {re_ok.text[:120]} {re_bad.status_code}")
        # attendance: the operator who never signed in is listed, and a forgotten end of shift can be fixed
        uid = db_one("select id from users where username='oppdf'")
        day = c.get("/api/shifts/attendance", headers=H, params={"target_date": "2000-01-03"}).json()
        cx = psycopg2.connect(uri); cx.autocommit = True
        cx.cursor().execute("INSERT INTO shifts (user_id, date, start_time) VALUES (%s, '2000-01-03', '2000-01-03 07:00+01')", (uid,))
        cx.close()
        sid = db_one("select id from shifts where user_id=%s and date='2000-01-03'", (uid,))
        early = c.put(f"/api/shifts/{sid}/end", headers=H, json={"time": "06:00"})
        fixed = c.put(f"/api/shifts/{sid}/end", headers=H, json={"time": "16:30"})
        back = [x for x in c.get("/api/shifts/attendance", headers=H, params={"target_date": "2000-01-03"}).json() if x["user_id"] == uid]
        check("attendance lists absentees; end of shift can be fixed, never before the start",
              any(x["user_id"] == uid and x["id"] is None for x in day) and early.status_code == 400
              and fixed.status_code == 200 and back and abs(float(back[0]["hours_worked"]) - 9.5) < 0.01,
              f"{early.status_code} {fixed.status_code} {fixed.text[:100]} {back}")
        # a fixed-term contract about to end is notified
        cx = psycopg2.connect(uri); cx.autocommit = True
        cx.cursor().execute("INSERT INTO employes (matricule, nom, salaire_base, type_contrat, date_fin_contrat) VALUES ('CDD-T','Cdd',1000,'CDD', CURRENT_DATE + 10)")
        ct = [n for n in c.get("/api/notifications", headers=H).json()["items"] if n["type"] == "contrats"]
        cx.cursor().execute("DELETE FROM employes WHERE matricule='CDD-T'")
        cx.close()
        check("a contract ending within 30 days is notified", len(ct) == 1 and ct[0]["params"]["n"] >= 1, str(ct))
        # rejected parts are stored on the operation, and can't exceed the order quantity
        rq_pid = c.get("/api/produits", headers=H).json()
        rq_pid = (rq_pid if isinstance(rq_pid, list) else rq_pid["items"])[0]["id"]
        rof = c.post("/api/of", headers=H, json={"produit_id": rq_pid, "quantite": 5, "date_echeance": "2030-01-31",
                     "operations": [{"operation_nom": "Tournage"}]}).json()["id"]
        rop = c.get(f"/api/of/{rof}", headers=H).json()["operations"][0]["id"]
        too_many = c.put(f"/api/of/{rof}/operations/{rop}", headers=H, json={"quantite_rebut": 6})
        ok = c.put(f"/api/of/{rof}/operations/{rop}", headers=H, json={"quantite_rebut": 2})
        kept = c.get(f"/api/of/{rof}", headers=H).json()["operations"][0].get("quantite_rebut")
        check("rejected parts are saved and bounded by the order quantity",
              too_many.status_code == 400 and ok.status_code == 200 and float(kept or 0) == 2,
              f"{too_many.status_code} {ok.status_code} {ok.text[:100]} {kept}")
        # operators read the sign-out delay and nothing else; payroll staff see attendance per employee
        cx = psycopg2.connect(uri); cx.autocommit = True; cur = cx.cursor()
        cur.execute("INSERT INTO operateurs (nom, prenom) VALUES ('Presence','Test') RETURNING id"); opid = cur.fetchone()[0]
        cur.execute("INSERT INTO users (username,nom,prenom,role,actif,operateur_id,password_hash) VALUES ('presence.test','Presence','Test','OPERATOR',TRUE,%s,'x') RETURNING id", (opid,)); uid = cur.fetchone()[0]
        cur.execute("INSERT INTO employes (matricule, nom, salaire_base, operateur_id) VALUES ('PRS-T','Presence',1000,%s) RETURNING id", (opid,)); eid = cur.fetchone()[0]
        cur.execute("INSERT INTO shifts (user_id, date, start_time, end_time, last_ping) VALUES (%s,'2030-03-04','2030-03-04 08:00','2030-03-04 16:30','2030-03-04 16:30'), (%s,'2030-03-05','2030-03-05 08:00',NULL,'2030-03-05 09:00')", (uid, uid))
        pr = c.get("/api/paie/presence?periode=2030-03", headers=H).json().get(str(eid))
        cur.execute("DELETE FROM shifts WHERE user_id=%s", (uid,)); cur.execute("DELETE FROM employes WHERE id=%s", (eid,))
        cur.execute("DELETE FROM users WHERE id=%s", (uid,)); cur.execute("DELETE FROM operateurs WHERE id=%s", (opid,)); cx.close()
        check("payroll sees attendance per employee, unclosed shifts counted apart",
              pr == {"jours": 2, "heures": 8.5, "non_clos": 1}, str(pr))
        ss = c.get("/api/settings/session", headers=H)
        check("the sign-out delay has its own minimal endpoint", ss.status_code == 200 and list(ss.json()) == ["session_timeout_min"], ss.text[:100])
        # a slot with no work order (maintenance, delivery...) can be planned
        rp = c.post("/api/planning", headers=H, json={"type": "MAINTENANCE", "titre": "Graissage", "priorite": "NORMALE",
                    "statut": "PLANIFIE", "date_debut": "2030-01-02T08:00", "date_fin": "2030-01-02T12:00"})
        check("a planning slot without a work order is accepted", rp.status_code == 201, f"{rp.status_code} {rp.text[:120]}")
        # a full pool makes a request wait, then answer 503 (never an instant 500)
        import database_postgres as dbp
        from fastapi import HTTPException as _HE
        held = []
        try:
            while True:
                held.append(dbp.connection_pool.getconn())
        except Exception:
            pass
        t0 = __import__("time").monotonic()
        try:
            dbp.getconn_waiting(0.6)
            got = "connection"
        except _HE as e:
            got = e.status_code
        waited = __import__("time").monotonic() - t0
        for h in held:
            dbp.connection_pool.putconn(h)
        check("with the pool full, a request waits then gets 503 (not an instant 500)", got == 503 and waited >= 0.5, f"{got} after {waited:.2f}s")
        held = [dbp.connection_pool.getconn() for _ in range(3)]
        import threading as _th
        _th.Timer(0.3, lambda: [dbp.connection_pool.putconn(h) for h in held]).start()
        try:
            conn = dbp.getconn_waiting(3); dbp.connection_pool.putconn(conn); ok = True
        except _HE:
            ok = False
        check("a request gets a connection as soon as one is released", ok)

        print("== QA should-fix: 401, French messages")
        r = c.get("/api/devis")
        check("no token -> 401 with a French message", r.status_code == 401 and "connectez-vous" in r.json().get("detail", ""), f"{r.status_code} {r.text[:100]}")
        r = c.post("/api/materiaux", headers=H, json={"nom": "Neg2", "unite": "kg", "stock_actuel": -1})
        check("field validation messages are in French", r.status_code == 422 and "supérieur ou égal à 0" in r.json().get("detail", "")
              and "Input should" not in r.json().get("detail", ""), r.text[:140])
        m_sf = c.post("/api/materiaux", headers=H, json={"nom": "Tôle S355", "unite": "kg", "stock_actuel": 2.5}).json()["id"]
        c.put("/api/settings/bulk", headers=H, json={"settings": {"stock_negatif_autorise": "false"}})
        r = c.post("/api/materiaux/mouvement", headers=H, json={"materiau_id": m_sf, "type": "SORTIE", "quantite": 4})
        check("negative stock off: a stock shortage names the article with readable quantities", r.status_code == 400
              and "Tôle S355" in r.json()["detail"] and "2,5" in r.json()["detail"], r.text[:140])
        c.put("/api/settings/bulk", headers=H, json={"settings": {"stock_negatif_autorise": "true"}})
        r = c.post("/api/materiaux/mouvement", headers=H, json={"materiau_id": m_sf, "type": "SORTIE", "quantite": 4})
        check("negative stock on (default): the exit is recorded and the stock goes below zero",
              r.status_code == 200 and r.json().get("stock_apres") == -1.5, r.text[:140])
        r = c.get("/api/rapports/stock-alertes", headers=H)
        check("stock alert report lists an article below zero with a minimum of 0",
              r.status_code == 200 and any(x.get("id") == m_sf for x in r.json()), f"{r.status_code} {r.text[:140]}")

        print("== QA: payments and invoice cancellation")
        cx = psycopg2.connect(uri); cx.autocommit = True
        cur = cx.cursor()
        cur.execute("""INSERT INTO factures (numero, client_id, montant_ht, montant_ttc, statut)
                       VALUES ('FAC-QA-1', %s, 100, 120, 'ENVOYEE') RETURNING id""", (cl,))
        f1 = cur.fetchone()[0]
        cur.execute("""INSERT INTO factures (numero, client_id, montant_ht, montant_ttc, statut)
                       VALUES ('FAC-QA-2', %s, 100, 120, 'ENVOYEE') RETURNING id""", (cl2,))
        f2 = cur.fetchone()[0]
        cx.close()
        n_enc = lambda: db_one("select count(*) from encaissements")
        before = n_enc()
        r = c.post("/api/encaissements", headers=H, json={"client_id": cl, "montant": 500, "methode": "VIREMENT",
                                                          "affectations": [{"facture_id": f1, "montant_affecte": 500}]})
        check("allocating more than the invoice balance -> 400", r.status_code == 400 and n_enc() == before, f"{r.status_code} {r.text[:120]}")
        r = c.post("/api/encaissements", headers=H, json={"client_id": cl, "montant": 50, "methode": "VIREMENT",
                                                          "affectations": [{"facture_id": f2, "montant_affecte": 50}]})
        check("allocating to another client's invoice -> 400", r.status_code == 400 and n_enc() == before, f"{r.status_code} {r.text[:120]}")
        r = c.post("/api/encaissements", headers=H, json={"client_id": cl, "montant": 50, "methode": "VIREMENT",
                                                          "affectations": [{"facture_id": f1, "montant": 50}]})
        check("allocation without montant_affecte -> 400 (not a silent advance)", r.status_code == 400 and n_enc() == before, f"{r.status_code} {r.text[:120]}")
        r = c.post("/api/encaissements", headers=H, json={"client_id": cl, "montant": 120, "methode": "VIREMENT",
                                                          "affectations": [{"facture_id": f1, "montant_affecte": 120}]})
        check("a valid full payment is recorded and the invoice is PAYEE", r.status_code == 201
              and db_one("select statut from factures where id=%s", (f1,)) == "PAYEE", f"{r.status_code} {r.text[:120]}")
        r = c.delete(f"/api/factures/{f1}", headers=H)
        check("a paid invoice cannot be cancelled (409)", r.status_code == 409
              and db_one("select statut from factures where id=%s", (f1,)) == "PAYEE", f"{r.status_code} {r.text[:120]}")
        r = c.put(f"/api/factures/{f1}/statut", headers=H, json={"statut": "ANNULEE"})
        check("...nor through the status endpoint (409)", r.status_code == 409, f"{r.status_code}")
        r = c.delete(f"/api/factures/{f2}", headers=H)
        check("an issued unpaid invoice is not cancelled either: credit note required (409)", r.status_code == 409
              and "avoir" in r.text and db_one("select statut from factures where id=%s", (f2,)) == "ENVOYEE", f"{r.status_code} {r.text[:100]}")
        r = c.put(f"/api/factures/{f2}/statut", headers=H, json={"statut": "ANNULEE"})
        check("...nor through the status endpoint (409)", r.status_code == 409, f"{r.status_code}")
        cx2 = psycopg2.connect(uri); cx2.autocommit = True
        cx2.cursor().execute("UPDATE factures SET statut='ANNULEE' WHERE id=%s", (f2,)); cx2.close()
        r = c.put(f"/api/factures/{f2}/statut", headers=H, json={"statut": "ENVOYEE"})
        check("a cancelled invoice cannot be reopened (409)", r.status_code == 409
              and db_one("select statut from factures where id=%s", (f2,)) == "ANNULEE", f"{r.status_code}")

        print("== QA: overdue invoice count (menu badge)")
        late = lambda: c.get("/api/factures/stats", headers=H).json().get("en_retard")
        before = late()
        cx = psycopg2.connect(uri); cx.autocommit = True
        cur = cx.cursor()
        for num, paye, statut, due in (("FAC-LATE-1", 0, "ENVOYEE", "-5 days"),     # overdue
                                       ("FAC-LATE-2", 20, "PARTIELLE", "-40 days"),  # overdue, part paid
                                       ("FAC-LATE-3", 120, "PAYEE", "-5 days"),      # paid
                                       ("FAC-LATE-4", 0, "ANNULEE", "-5 days"),      # cancelled
                                       ("FAC-LATE-5", 0, "ENVOYEE", "+5 days"),      # not due yet
                                       ("FAC-LATE-6", 0, "ENVOYEE", None)):          # no due date
            cur.execute("""INSERT INTO factures (numero, client_id, montant_ht, montant_ttc, montant_paye, statut, date_echeance)
                           VALUES (%s, %s, 100, 120, %s, %s, (CURRENT_DATE + %s::interval)::date)""",
                        (num, cl, paye, statut, due))
        cx.close()
        after = late()
        check("stats.en_retard counts only unpaid, uncancelled invoices past due", isinstance(before, int) and after == before + 2,
              f"{before} -> {after}")

        print("== QA: low-stock count (menu badge)")
        low = lambda: c.get("/api/inventory/low-stock-count", headers=H).json().get("count")
        before = low()
        cx = psycopg2.connect(uri); cx.autocommit = True
        cur = cx.cursor()
        for code, stock, mini, actif in (("LOW-1", 2, 10, True),    # below minimum
                                         ("LOW-2", 0, 5, None),     # below, actif unset (legacy rows)
                                         ("LOW-3", 10, 10, True),   # exactly at minimum: fine
                                         ("LOW-4", 20, 10, True),   # above
                                         ("LOW-5", 1, 10, False),   # below but inactive
                                         ("LOW-6", 0, 0, True)):    # no minimum set
            cur.execute("INSERT INTO materiaux (code, nom, unite, stock_actuel, stock_minimum, actif) VALUES (%s, %s, 'kg', %s, %s, %s)",
                        (code, code, stock, mini, actif))
        cx.close()
        after = low()
        check("low-stock-count counts active materials below their minimum", isinstance(before, int) and after == before + 2,
              f"{before} -> {after}")
        r = c.get("/api/inventory/low-stock-count")
        check("low-stock-count needs a login", r.status_code in (401, 403), f"{r.status_code}")

        print("== QA: late work-order count (menu badge)")
        r = c.get("/api/of/late-count", headers=H)
        check("late-count is its own route (not taken for /api/of/{id})", r.status_code == 200 and "count" in r.json(), f"{r.status_code} {r.text[:100]}")
        late_of = lambda: c.get("/api/of/late-count", headers=H).json().get("count")
        before = late_of()
        c.post("/api/produits", headers=H, json={"nom": "Pièce LATE", "prix_vente_ht": 1})
        p_late = db_one("select id from produits where nom='Pièce LATE'")
        cx = psycopg2.connect(uri); cx.autocommit = True
        cur = cx.cursor()
        for num, statut, due in (("OF-LATE-1", "DRAFT", "-3 days"),        # late
                                 ("OF-LATE-2", "IN_PROGRESS", "-20 days"), # late
                                 ("OF-LATE-3", "COMPLETED", "-3 days"),    # done
                                 ("OF-LATE-4", "CANCELLED", "-3 days"),    # cancelled
                                 ("OF-LATE-5", "IN_PROGRESS", "0 days"),   # due today: not late yet
                                 ("OF-LATE-6", "APPROVED", "+3 days")):    # due later
            cur.execute("""INSERT INTO ordres_fabrication (numero, produit_id, quantite, statut, date_echeance)
                           VALUES (%s, %s, 1, %s, (CURRENT_DATE + %s::interval)::date)""", (num, p_late, statut, due))
        cx.close()
        after = late_of()
        check("late-count counts open work orders past their due date", isinstance(before, int) and after == before + 2,
              f"{before} -> {after}")
        r = c.get("/api/of/late-count")
        check("late-count needs a login", r.status_code in (401, 403), f"{r.status_code}")

        print("== QA: open non-conformity count (menu badge)")
        r = c.get("/api/qualite/nc/open-count", headers=H)
        check("nc/open-count is its own route (not taken for /nc/{id})", r.status_code == 200 and "count" in r.json(), f"{r.status_code} {r.text[:100]}")
        open_nc = lambda: c.get("/api/qualite/nc/open-count", headers=H).json().get("count")
        before = open_nc()
        of_nc = db_one("select id from ordres_fabrication where numero='OF-LATE-1'")
        cx = psycopg2.connect(uri); cx.autocommit = True
        cur = cx.cursor()
        for res in (None, "OUVERTE", "EN_COURS", "CLOTUREE"):   # unset counts as open (like the NC list)
            cur.execute("INSERT INTO non_conformites (of_id, description, resultat) VALUES (%s, 'badge', %s)", (of_nc, res))
        cx.close()
        after = open_nc()
        check("nc/open-count counts every non-conformity not closed", isinstance(before, int) and after == before + 3,
              f"{before} -> {after}")
        check("nc/open-count agrees with the NC list", after == sum(1 for n in c.get("/api/qualite/nc", headers=H).json() if n["statut"] != "CLOTUREE"))
        r = c.get("/api/qualite/nc/open-count")
        check("nc/open-count needs a login", r.status_code in (401, 403), f"{r.status_code}")

        print("== QA: stock movement race")
        mat = c.post("/api/materiaux", headers=H, json={"nom": "Race", "unite": "pcs", "stock_actuel": 0}).json()["id"]
        errs = []

        def bump():
            try:
                tc = TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost")
                if True:
                    rr = tc.post("/api/materiaux/mouvement", headers=H, json={"materiau_id": mat, "type": "ENTREE", "quantite": 1})
                    if rr.status_code != 200:
                        errs.append(rr.status_code)
            except Exception as e:  # noqa: BLE001
                errs.append(repr(e))
        ths = [threading.Thread(target=bump) for _ in range(20)]
        [t.start() for t in ths]; [t.join() for t in ths]
        final = float(db_one("select stock_actuel from materiaux where id=%s", (mat,)))
        check("20 concurrent +1 receipts raise stock by exactly 20", final == 20.0 and not errs, f"stock={final} errors={errs[:3]}")

        print("== QA: PDF previews (nothing saved)")
        before = (n_devis(), db_one("select count(*) from audit_log"))
        r = c.post("/api/devis/preview/pdf", headers=H, json={"client_id": cl, "lignes": [line()]})
        after = (n_devis(), db_one("select count(*) from audit_log"))
        check("quote preview returns a PDF and stores nothing", r.status_code == 200 and r.content[:4] == b"%PDF"
              and before == after, f"{r.status_code} {r.text[:100] if r.status_code != 200 else ''} {before} {after}")
        r = c.post("/api/devis/preview/pdf", headers=H, json={"client_id": cl, "lignes": [line(quantite=-1)]})
        check("quote preview validates like a save (400)", r.status_code == 400, f"{r.status_code}")
        before = db_one("select count(*) from commandes_client")
        r = c.post("/api/commandes-client/preview/pdf", headers=H, json={"client_id": cl, "lignes": [line()]})
        check("order preview returns a PDF and stores nothing", r.status_code == 200 and r.content[:4] == b"%PDF"
              and db_one("select count(*) from commandes_client") == before, f"{r.status_code}")


def document_chain_checks():
    """Flow bar and history routes: who may read them, and how they answer bad input."""
    from fastapi.testclient import TestClient
    import auth
    import pin_policy
    import rate_limit as rl
    import main

    print("== document chain / histories: access and input")
    pins = {"OPERATOR": "5182", "FINANCE": "6397", "WAREHOUSE_MANAGER": "7254", "CHEF_ATELIER": "8613"}
    cx = psycopg2.connect(uri); cx.autocommit = True
    for role, pin in pins.items():
        cx.cursor().execute("INSERT INTO users (username,nom,prenom,role,pin_hash,pin_lookup,actif) VALUES (%s,'D','C',%s,%s,%s,TRUE)",
                            (f"dc_{role.lower()}", role, auth.hash_pin(pin), pin_policy.pin_lookup(pin)))
    cx.close()
    fac = db_one("SELECT id FROM factures ORDER BY id LIMIT 1")
    fa = db_one("SELECT id FROM factures_achat ORDER BY id LIMIT 1")
    bc = db_one("SELECT id FROM bons_commande ORDER BY id LIMIT 1")
    fac_id, fa_id, bc_id = fac or 999999, fa or 999999, bc or 999999
    sales_chain = f"/api/document-chain/facture/{fac_id}"
    purchase_chain = f"/api/document-chain/achat/fa/{fa_id}"
    sales_hist = f"/api/factures/{fac_id}/historique"
    purchase_hist = f"/api/achats/fa/{fa_id}/historique"
    # Who may read what (backend/access_policy.py; the front end's DocFlow / FAHistory mirror it).
    # The purchasing chain follows the purchase documents: workshop chiefs only see request lists.
    allowed = {
        sales_chain: {"ADMIN", "FINANCE"},
        sales_hist: {"ADMIN", "FINANCE"},
        purchase_chain: {"ADMIN", "FINANCE", "WAREHOUSE_MANAGER"},
        purchase_hist: {"ADMIN", "FINANCE"},
    }
    with TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost") as c:
        rl.clear_all_for_tests()
        heads = {"ADMIN": {"Authorization": "Bearer " + c.post("/api/auth/login", json={"pin": "4821", "username": "admin"}).json()["token"]}}
        for role, pin in pins.items():
            rl.clear_all_for_tests()
            heads[role] = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"pin": pin, "username": f"dc_{role.lower()}"}).json()["token"]}
        for url, ok in allowed.items():
            r = c.get(url)
            check(f"{url}: no token is refused (401)", r.status_code == 401, f"{r.status_code}")
            for role, h in heads.items():
                r = c.get(url, headers=h)
                if role in ok:
                    # 404 only when the database holds no such document; the guard let the role through either way.
                    check(f"{url}: {role} may read it", r.status_code in (200, 404), f"{r.status_code} {r.text[:100]}")
                else:
                    check(f"{url}: {role} is refused (403)", r.status_code == 403, f"{r.status_code} {r.text[:100]}")
        H = heads["ADMIN"]
        if fac:
            r = c.get(sales_chain, headers=H)
            check("sales chain of an invoice lists that invoice", r.status_code == 200 and any(f["id"] == fac_id for f in r.json()["factures"]), r.text[:150])
            r = c.get(sales_hist, headers=H)
            check("invoice history starts from its creation", r.status_code == 200 and any(e["type"] == "CREATION" for e in r.json()), r.text[:150])
        if bc:
            r = c.get(f"/api/document-chain/achat/bc/{bc_id}", headers=H)
            check("purchase chain of an order lists that order", r.status_code == 200 and any(b["id"] == bc_id for b in r.json()["bcs"]), r.text[:150])
        if fa:
            r = c.get(purchase_hist, headers=H)
            check("supplier invoice history starts from its creation", r.status_code == 200 and any(e["type"] == "CREATION" for e in r.json()), r.text[:150])
        for url, code in (("/api/document-chain/nope/1", 400), ("/api/document-chain/achat/nope/1", 400),
                          ("/api/document-chain/facture/999999", 404), ("/api/document-chain/achat/bc/999999", 404),
                          ("/api/factures/999999/historique", 404), ("/api/achats/fa/999999/historique", 404)):
            r = c.get(url, headers=H)
            check(f"{url} answers {code}", r.status_code == code, f"{r.status_code} {r.text[:100]}")


def revenue_checks():
    """One definition of revenue (CA): the analytics page and the dashboard give the same figures."""
    from fastapi.testclient import TestClient
    import rate_limit as rl
    import main

    print("== revenue: analytics agrees with the dashboard")
    with TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost") as c:
        rl.clear_all_for_tests()
        H = {"Authorization": "Bearer " + c.post("/api/auth/login", json={"pin": "4821", "username": "admin"}).json()["token"]}
        biz = c.get("/api/analytics/business", headers=H).json()
        dash = c.get("/api/dashboard/finance", headers=H).json()
        expected = db_one("""SELECT (SELECT COALESCE(SUM(montant_ht), 0) FROM factures WHERE statut NOT IN ('BROUILLON','ANNULEE')
                                     AND COALESCE(source,'OF') <> 'OUVERTURE' AND DATE_TRUNC('year', date_facture) = DATE_TRUNC('year', CURRENT_DATE))
                                  - (SELECT COALESCE(SUM(montant_ht), 0) FROM avoirs WHERE statut = 'VALIDE'
                                     AND DATE_TRUNC('year', date_avoir) = DATE_TRUNC('year', CURRENT_DATE))""")
        check("analytics revenue this year = invoices - credit notes before tax = dashboard",
              abs(float(biz.get("revenue_ytd", -1)) - float(expected)) < 0.001 and abs(float(dash.get("ca_annee", -1)) - float(expected)) < 0.001,
              f"analytics={biz.get('revenue_ytd')} dashboard={dash.get('ca_annee')} invoices={expected}")
        check("analytics revenue this month = dashboard", abs(float(biz.get("revenue_mois", -1)) - float(dash.get("ca_mois", -2))) < 0.001,
              f"analytics={biz.get('revenue_mois')} dashboard={dash.get('ca_mois')}")

        # a 1000 invoice with a 300 credit note adds 700; an opening-balance invoice adds nothing
        cx = psycopg2.connect(uri); cx.autocommit = True
        cu = cx.cursor()
        try:
            cu.execute("SELECT id FROM clients ORDER BY id LIMIT 1")
            cl = cu.fetchone()[0]
            cu.execute("""INSERT INTO factures (numero, client_id, client_nom, date_facture, montant_ht, montant_ttc, statut)
                          VALUES ('FAC-CA-CHECK', %s, 'x', CURRENT_DATE, 1000, 1190, 'ENVOYEE') RETURNING id""", (cl,))
            fid = cu.fetchone()[0]
            cu.execute("""INSERT INTO factures (numero, client_id, client_nom, date_facture, montant_ht, montant_ttc, statut, source)
                          VALUES ('FAC-CA-OUV', %s, 'x', CURRENT_DATE, 500, 500, 'ENVOYEE', 'OUVERTURE')""", (cl,))
            cu.execute("""INSERT INTO avoirs (numero, facture_id, client_id, date_avoir, motif, montant_ht, montant_ttc, statut)
                          VALUES ('AV-CA-CHECK', %s, %s, CURRENT_DATE, 'check', 300, 357, 'VALIDE')""", (fid, cl))
            cu.execute("""INSERT INTO avoirs (numero, facture_id, client_id, date_avoir, motif, montant_ht, montant_ttc, statut)
                          VALUES ('AV-CA-ANNULE', %s, %s, CURRENT_DATE, 'check', 999, 999, 'ANNULE')""", (fid, cl))
            biz2 = c.get("/api/analytics/business", headers=H).json()
            dash2 = c.get("/api/dashboard/finance", headers=H).json()
            d_dash = float(dash2.get("ca_mois", 0)) - float(dash.get("ca_mois", 0))
            d_biz = float(biz2.get("revenue_mois", 0)) - float(biz.get("revenue_mois", 0))
            check("revenue deducts validated credit notes and skips opening-balance invoices (dashboard and analytics)",
                  abs(d_dash - 700) < 0.001 and abs(d_biz - 700) < 0.001
                  and biz2.get("nb_avoirs_mois") == biz.get("nb_avoirs_mois", 0) + 1
                  and biz2.get("nb_factures_mois") == biz.get("nb_factures_mois", 0) + 1
                  and abs(float(dash2.get("avoirs_mois", 0)) - float(dash.get("avoirs_mois", 0)) - 300) < 0.001
                  and dash2.get("nb_avoirs_mois") == dash.get("nb_avoirs_mois", 0) + 1,
                  f"dashboard +{d_dash} analytics +{d_biz} credit notes {biz2.get('nb_avoirs_mois')} credited {dash2.get('avoirs_mois')}")
        finally:
            cu.execute("DELETE FROM avoirs WHERE numero IN ('AV-CA-CHECK','AV-CA-ANNULE')")
            cu.execute("DELETE FROM factures WHERE numero IN ('FAC-CA-CHECK','FAC-CA-OUV')")
            cx.close()


def server_log_guard():
    print("== server logs")
    bad = SERVER_ERRORS.messages
    check("no unexpected SQL errors in server logs", not bad, f"{len(bad)} ERROR record(s) logged")
    for msg in bad:
        print("   offending:", msg)


def limiter_checks():
    """Login limiter on the shared PostgreSQL backend. Each block empties the in-process
    counters to mimic a second worker that never saw these failures."""
    from fastapi import HTTPException
    import database_postgres as dbp
    import rate_limit as rl

    print("== login limiter: shared across workers (PostgreSQL)")
    rl.BACKEND = "postgres"
    if dbp.connection_pool is None:
        dbp.init_postgres()

    def locked(ip, username=None):
        try:
            rl.check_login_allowed(ip, username)
            return False
        except HTTPException as e:
            return e.status_code == 429

    def ip_rows(ip):
        return db_one("SELECT count(*) FROM login_failures WHERE bucket=%s", (f"ip:{ip}",))

    # 1. failures written by one worker are enforced by another with empty memory
    rl.clear_all_for_tests()
    ip = "198.51.100.7"  # TEST-NET-2 documentation range
    for _ in range(rl.LIMITS["ip"]):
        rl.record_login_failure(ip)
    check("limiter: failures are stored in login_failures", ip_rows(ip) == rl.LIMITS["ip"], str(ip_rows(ip)))
    rl._failures.clear()  # simulate another worker: empty in-process memory
    check("limiter: shared lockout raises 429 in a worker with empty memory", locked(ip))

    # 2. a successful login forgives exactly one IP failure (and clears that account)
    rl.clear_all_for_tests()
    ip2 = "198.51.100.8"
    for _ in range(rl.LIMITS["ip"] - 1):
        rl.record_login_failure(ip2, "attacker")
    rl.reset_login_failures(ip2, "attacker")
    check("limiter: success forgives exactly one IP failure",
          ip_rows(ip2) == rl.LIMITS["ip"] - 2, str(ip_rows(ip2)))
    check("limiter: success clears that account's counter",
          db_one("SELECT count(*) FROM login_failures WHERE bucket='user:attacker'") == 0)
    rl.record_login_failure(ip2)
    check("limiter: one more failure after the reset is still allowed", not locked(ip2))
    rl.record_login_failure(ip2)
    check("limiter: the reset did not reopen the IP (locked again)", locked(ip2))

    # 3. global failures slow every login down but never block a fresh IP
    rl.clear_all_for_tests()
    for i in range(rl.GLOBAL_SLOWDOWN_AFTER + 5):
        rl.record_login_failure(f"10.1.{i // 250}.{i % 250}")
    check("limiter: many global failures do not block a fresh IP", not locked("203.0.113.44"))
    check("limiter: ...but logins are slowed down", rl.global_delay_seconds() > 0)

    # 4. database outage: no exception reaches login, and in-process counters still apply
    class _DownPool:
        def getconn(self):
            import psycopg2
            raise psycopg2.OperationalError("simulated outage (integration check)")

    real_pool, dbp.connection_pool = dbp.connection_pool, _DownPool()
    rl._failures.clear()
    try:
        for _ in range(rl.LIMITS["ip"]):
            rl.record_login_failure("198.51.100.9")
        outage_locked = locked("198.51.100.9")
        outage_ok = True
    except Exception:
        outage_ok, outage_locked = False, False
    finally:
        dbp.connection_pool = real_pool
    check("limiter: database outage never raises into login", outage_ok)
    check("limiter: during an outage the in-process counters still lock the IP", outage_locked)
    rl.clear_all_for_tests()


def ui_smoke():
    """Real browser + real backend + the data the API checks just created (no mocks).

    Logs in through the PIN pad, opens every admin page and reports JS errors and failing
    API calls. Skipped (with a note) when Playwright is not installed.
    """
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("== UI smoke: skipped (pip install playwright)")
        return
    import socket
    import threading
    import time

    import uvicorn
    import main
    import rate_limit

    sys.path.insert(0, os.path.join(ROOT, "frontend", "tests"))
    from xss_sweep import launch

    rate_limit.clear_all_for_tests()
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    server = uvicorn.Server(uvicorn.Config(main.app, host="127.0.0.1", port=port, log_level="warning"))
    threading.Thread(target=server.run, daemon=True).start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.1)
    base = f"http://127.0.0.1:{port}"
    print(f"== UI smoke: real browser against {base} (real backend + test database)")

    js_errors, api_5xx, api_4xx = {}, {}, {}
    with sync_playwright() as p:
        browser = launch(p)
        page = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()
        current = {"page": "(login)"}

        def on_response(r):
            if "/api/" in r.url and r.status >= 400:
                bucket = api_5xx if r.status >= 500 else api_4xx
                bucket.setdefault(current["page"], set()).add(f"{r.status} {r.request.method} {r.url.split(base)[-1][:70]}")

        page.on("response", on_response)
        page.on("pageerror", lambda e: js_errors.setdefault(current["page"], set()).add(str(e)[:140]))

        # "/" now sends users to the React app (/app)
        import http.client as _hc
        _cn = _hc.HTTPConnection("127.0.0.1", port, timeout=10); _cn.request("GET", "/"); _rr = _cn.getresponse()
        check("UI: the site root redirects to the React app", _rr.status == 302 and _rr.getheader("Location") == "/app/",
              f"{_rr.status} {_rr.getheader('Location')}")
        _cn.close()
        # real login through the legacy keypad page (the legacy screens are still tested below)
        page.goto(base + "/legacy-login", wait_until="load")
        page.wait_for_timeout(500)
        page.keyboard.type("4821")
        page.keyboard.press("Enter")
        try:
            page.wait_for_url("**/admin**", timeout=15000)
        except Exception:
            pass
        check("UI: PIN login through the real login page reaches /admin", "/admin" in page.url, page.url)
        page.wait_for_timeout(2500)

        names = page.evaluate("Object.keys(window.pageLoaders || {})")
        check("UI: admin app loads its page registry", len(names) > 40, f"{len(names)} pages")
        for name in names:
            current["page"] = name
            page.evaluate("p => { try { navigate(p); } catch (e) {} }", name)
            page.wait_for_timeout(900)
        browser.close()
    server.should_exit = True

    n_err = sum(len(v) for v in js_errors.values())
    n_5xx = sum(len(v) for v in api_5xx.values())
    check(f"UI: {len(names)} pages opened with no uncaught JS errors", n_err == 0,
          "; ".join(f"{k}: {sorted(v)[0]}" for k, v in js_errors.items()))
    check("UI: no API call returned a 5xx while browsing every page", n_5xx == 0,
          "; ".join(f"{k}: {sorted(v)[0]}" for k, v in api_5xx.items()))
    if api_4xx:
        print("   info: 4xx responses (often legitimate: missing optional data / permissions):")
        for k, v in sorted(api_4xx.items()):
            print(f"     {k}: {sorted(v)[:2]}")


try:
    print("== schema: migrations from an empty database")
    apply_migrations()
    run_checks()
    qa_fix_checks()
    document_chain_checks()
    revenue_checks()
    limiter_checks()
    ui_smoke()
    server_log_guard()
finally:
    srv.cleanup()
    shutil.rmtree(tmp, ignore_errors=True)

print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
for f in FAIL:
    print("  FAILED:", f)
sys.exit(1 if FAIL else 0)
