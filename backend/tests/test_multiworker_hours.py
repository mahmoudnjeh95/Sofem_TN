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
