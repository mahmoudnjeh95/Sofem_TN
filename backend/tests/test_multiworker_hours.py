"""Multi-worker startup safety (concurrent migrations, startup lock) and machine-hour maintenance."""
import threading
import time

import pytest

import migrate


def test_concurrent_migrate_runs_apply_each_file_once(pg_app, tmp_path):
    """Two workers booting together: the advisory lock serialises them, nothing is applied twice, no error."""
    (tmp_path / "0001_a.sql").write_text("CREATE TABLE IF NOT EXISTS mw_probe (id int); SELECT pg_sleep(0.5);")
    (tmp_path / "0002_b.sql").write_text("INSERT INTO mw_probe VALUES (1);")
    pg_app.sql("DROP TABLE IF EXISTS mw_probe")
    pg_app.sql("DELETE FROM schema_migrations WHERE version IN ('0001_a','0002_b')")
    results, errors = [], []

    def run():
        try:
            results.append(migrate.run_migrations(pg_app.uri, tmp_path))
        except Exception as e:  # pragma: no cover
            errors.append(e)

    ts = [threading.Thread(target=run) for _ in range(3)]
    [t.start() for t in ts]; [t.join(30) for t in ts]
    assert not errors
    assert sorted(len(r) for r in results) == [0, 0, 2]          # exactly one run applied both files
    assert pg_app.sql("SELECT count(*) n FROM mw_probe", one=True)["n"] == 1
    pg_app.sql("DROP TABLE mw_probe")
    pg_app.sql("DELETE FROM schema_migrations WHERE version IN ('0001_a','0002_b')")


def test_startup_lock_is_exclusive(pg_app):
    order = []

    def worker(name):
        with migrate.startup_lock(pg_app.uri):
            order.append(f"{name}-in"); time.sleep(0.3); order.append(f"{name}-out")

    ts = [threading.Thread(target=worker, args=(n,)) for n in "ab"]
    [t.start() for t in ts]; [t.join(15) for t in ts]
    assert order[0][0] == order[1][0] and order[2][0] == order[3][0]   # a-in a-out b-in b-out (or b first)


def test_pool_is_thread_safe_and_sized_from_env():
    import psycopg2.pool
    import database_postgres as dbp
    assert issubclass(psycopg2.pool.ThreadedConnectionPool, psycopg2.pool.AbstractConnectionPool)
    assert dbp.POOL_MAX >= 2


def test_hours_columns_exist(pg_app):
    cols = {r["column_name"] for r in pg_app.sql("SELECT column_name FROM information_schema.columns WHERE table_name='machines'")}
    assert {"compteur_heures", "intervalle_heures", "dernier_entretien_heures"} <= cols


def _machine(pg_app, code):
    return pg_app.sql("INSERT INTO machines (code, nom) VALUES (%s, %s) RETURNING id", (code, code), one=True)["id"]


def test_hours_update_due_and_service(pg_app):
    mid = _machine(pg_app, "MW-H1")
    r = pg_app.put(f"/api/machines/{mid}/heures", {"compteur_heures": 1180, "intervalle_heures": 200, "dernier_entretien_heures": 1000})
    assert r.status_code == 200, r.text
    due = {m["id"]: m for m in pg_app.get("/api/machines/heures-echues").json()}
    assert float(due[mid]["heures_restantes"]) == 20.0
    # service done at the current counter -> no longer due
    assert pg_app.put(f"/api/machines/{mid}/heures", {"entretien_fait": True}).status_code == 200
    assert mid not in {m["id"] for m in pg_app.get("/api/machines/heures-echues").json()}
    assert float(pg_app.sql("SELECT dernier_entretien_heures d FROM machines WHERE id=%s", (mid,), one=True)["d"]) == 1180


def test_hours_validation_and_access(pg_app):
    mid = _machine(pg_app, "MW-H2")
    assert pg_app.put(f"/api/machines/{mid}/heures", {"compteur_heures": -1}).status_code == 422
    assert pg_app.put(f"/api/machines/{mid}/heures", {}).status_code == 400
    assert pg_app.put(f"/api/machines/{mid}/heures", {"compteur_heures": 10, "dernier_entretien_heures": 50}).status_code == 400
    assert pg_app.put(f"/api/machines/{mid}/heures", {"compteur_heures": 5}, role="FINANCE").status_code == 403
    assert pg_app.put("/api/machines/999999/heures", {"compteur_heures": 5}).status_code == 404


def test_mrp_run_is_readable_for_reorder(pg_app):
    r = pg_app.get("/api/mrp/run")
    assert r.status_code == 200 and "rows" in r.json()


def _complete_op(pg_app, mid, minutes, fin_sql="LOCALTIMESTAMP"):
    of = pg_app.sql("SELECT id FROM ordres_fabrication WHERE numero='OF-MWH-1'", one=True) or pg_app.sql(
        "INSERT INTO ordres_fabrication (numero, quantite, date_echeance, statut) VALUES ('OF-MWH-1', 1, CURRENT_DATE, 'IN_PROGRESS') RETURNING id", one=True)
    pg_app.sql(f"INSERT INTO of_operations (of_id, nom, machine_id, statut, duree_reelle, fin) VALUES (%s,'op',%s,'COMPLETED',%s,{fin_sql})",
               (of["id"], mid, minutes))


def test_hours_auto_accumulate_without_double_count(pg_app):
    mid = _machine(pg_app, "MW-H3")
    pg_app.sql("UPDATE machines SET heures_base_at = LOCALTIMESTAMP - interval '1 hour' WHERE id=%s", (mid,))
    pg_app.put(f"/api/machines/{mid}/heures", {"compteur_heures": 100})   # base=100, base_at=now
    _complete_op(pg_app, mid, 90)                                         # 1.5 h after calibration
    _complete_op(pg_app, mid, 30, "LOCALTIMESTAMP - interval '1 day'")    # before calibration: not counted
    pg_app.sql("INSERT INTO of_operations (of_id, nom, machine_id, statut, fin) SELECT of_id,'x',machine_id,'COMPLETED',LOCALTIMESTAMP FROM of_operations WHERE machine_id=%s LIMIT 1", (mid,))  # NULL duration
    m = pg_app.get(f"/api/machines/{mid}").json()
    assert float(m["heures_base"]) == 100 and float(m["heures_auto"]) == 1.5 and float(m["compteur_heures"]) == 101.5
    # recalibrating by hand: the counter is the new total, operations done so far are never added again
    r = pg_app.put(f"/api/machines/{mid}/heures", {"compteur_heures": 101.5}).json()
    assert float(r["compteur_heures"]) == 101.5 and float(r["heures_auto"]) == 0
    m = [x for x in pg_app.get("/api/machines").json() if x["id"] == mid][0]
    assert float(m["compteur_heures"]) == 101.5 and float(m["heures_auto"]) == 0
    _complete_op(pg_app, mid, 60)
    m = pg_app.get(f"/api/machines/{mid}").json()
    assert float(m["compteur_heures"]) == 102.5
    # due-by-hours uses the total
    pg_app.put(f"/api/machines/{mid}/heures", {"intervalle_heures": 3, "dernier_entretien_heures": 100})
    due = {x["id"]: x for x in pg_app.get("/api/machines/heures-echues").json()}
    assert float(due[mid]["heures_restantes"]) == 0.5 and float(due[mid]["compteur_heures"]) == 102.5


def test_mrp_rows_carry_supplier(pg_app):
    r = pg_app.get("/api/mrp/run?include_ok=true").json()
    assert all("fournisseur_nom" in row and "fournisseur_source" in row for row in r["rows"])


def test_mrp_supplier_principal_then_last_bc(pg_app):
    f1 = pg_app.sql("INSERT INTO fournisseurs (code, nom) VALUES ('F-MRP1','Alpha') RETURNING id", one=True)["id"]
    f2 = pg_app.sql("INSERT INTO fournisseurs (code, nom) VALUES ('F-MRP2','Beta') RETURNING id", one=True)["id"]
    mat = pg_app.sql("INSERT INTO materiaux (code, nom, unite, actif, stock_actuel, reorder_point, reorder_qty) VALUES ('MRP-S1','Acier MRP','kg',TRUE,0,10,5) RETURNING id", one=True)["id"]
    def row():
        return next(r for r in pg_app.get("/api/mrp/run").json()["rows"] if r["id"] == mat)
    assert row()["fournisseur_nom"] is None
    bc = pg_app.sql("INSERT INTO bons_commande (numero, fournisseur_id, statut) VALUES ('BC-MRPS1',%s,'RECU') RETURNING id", (f2,), one=True)["id"]
    pg_app.sql("INSERT INTO bc_lignes (bc_id, materiau_id, quantite) VALUES (%s,%s,1)", (bc, mat))
    assert (row()["fournisseur_nom"], row()["fournisseur_source"]) == ("Beta", "DERNIER_BC")
    pg_app.sql("INSERT INTO materiau_fournisseurs (materiau_id, fournisseur_id, principal) VALUES (%s,%s,TRUE)", (mat, f1))
    assert (row()["fournisseur_nom"], row()["fournisseur_source"]) == ("Alpha", "PRINCIPAL")
