"""Document numbers: consecutive, never reused, one per request under concurrency, bounded lock wait."""
import re
import threading
import time
from datetime import date

import pytest
from fastapi import HTTPException
from psycopg2 import errors

import database_postgres as dbp

YEAR = date.today().year


@pytest.fixture(scope="module")
def client_id(pg_app):
    return pg_app.post("/api/clients", {"nom": "Numerotation SA"}).json()["id"]


def make_devis(app, client_id):
    r = app.post("/api/devis", {"client_id": client_id, "lignes": [{"designation": "L", "quantite": 1, "prix_unitaire_ht": 10}]})
    assert r.status_code in (200, 201), r.text
    return r.json()


def seq(numero, prefix):
    m = re.fullmatch(rf"{prefix}-{YEAR}-(\d{{3,}})", numero)
    assert m, numero
    return int(m.group(1))


def test_numbers_follow_the_series_format_and_go_up_by_one(pg_app, client_id):
    nums = [seq(make_devis(pg_app, client_id)["numero"], "DEV") for _ in range(3)]
    assert nums == [nums[0], nums[0] + 1, nums[0] + 2]


def test_a_deleted_documents_number_is_never_handed_out_again(pg_app, client_id):
    d = make_devis(pg_app, client_id)
    pg_app.sql("DELETE FROM devis_lignes WHERE devis_id = %s", (d["id"],))
    pg_app.sql("DELETE FROM devis WHERE id = %s", (d["id"],))              # the customer may already hold this number
    nxt = make_devis(pg_app, client_id)
    assert seq(nxt["numero"], "DEV") > seq(d["numero"], "DEV")


def test_series_are_independent_per_prefix(pg_app, client_id):
    before = pg_app.sql("SELECT dernier FROM doc_sequences WHERE prefix = 'CMD' AND annee = %s", (YEAR,), one=True)
    make_devis(pg_app, client_id)
    after = pg_app.sql("SELECT dernier FROM doc_sequences WHERE prefix = 'CMD' AND annee = %s", (YEAR,), one=True)
    assert (before or {}).get("dernier") == (after or {}).get("dernier")


def test_a_number_already_used_outside_the_counter_is_never_duplicated(pg_app, client_id):
    """Documents imported or inserted by hand: the counter catches up with the highest number that exists."""
    high = seq(make_devis(pg_app, client_id)["numero"], "DEV") + 500
    pg_app.sql("INSERT INTO devis (numero, statut) VALUES (%s, 'BROUILLON')", (f"DEV-{YEAR}-{high:03d}",))
    nxt = seq(make_devis(pg_app, client_id)["numero"], "DEV")
    assert nxt == high + 1


def test_simultaneous_creations_each_get_their_own_number(pg_app, client_id):
    out, errors_ = [], []

    def go():
        try:
            out.append(make_devis(pg_app, client_id)["numero"])
        except Exception as e:                                             # noqa: BLE001
            errors_.append(e)
    threads = [threading.Thread(target=go) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert not errors_, errors_
    nums = sorted(seq(n, "DEV") for n in out)
    assert len(set(nums)) == 8
    assert nums == list(range(nums[0], nums[0] + 8))                       # no gaps either


# ── the bounded wait ─────────────────────────────────────────────────────────────────────────

def test_a_stuck_transaction_makes_the_next_creator_fail_fast_not_hang(pg_app, monkeypatch):
    monkeypatch.setenv("NUMBERING_LOCK_TIMEOUT", "1s")
    holder, db_a = _conn()
    waiter, db_b = _conn()
    try:
        dbp.temp_numero("LCK", db_a)                                       # takes the series lock, transaction stays open
        t0 = time.perf_counter()
        with pytest.raises(errors.LockNotAvailable):
            dbp.temp_numero("LCK", db_b)
        waited = time.perf_counter() - t0
        assert 0.8 < waited < 5, waited                                    # waited about the timeout, not for ever
        db_a.rollback()                                                    # the holder finishes
        db_b.rollback()
        assert re.fullmatch(rf"LCK-{YEAR}-\d{{3}}", dbp.temp_numero("LCK", db_b))   # and the series works again
        # the longer lock_timeout was only for this wait: it is back to what it was
        cur = db_b.cursor(); cur.execute("SELECT current_setting('lock_timeout')")
        assert cur.fetchone()[0] in ("0", "0ms")
    finally:
        db_a.rollback(); db_b.rollback()
        holder.close(); waiter.close()


def _conn():
    gen = dbp.get_db()
    return gen, next(gen)


def test_the_timeout_is_a_clear_503_for_the_user(pg_app, monkeypatch):
    from fastapi.testclient import TestClient as TC
    import main
    import routes.clients as clients

    def busy(db):
        raise errors.LockNotAvailable("canceling statement due to lock timeout")
    monkeypatch.setattr(clients, "_migrate", busy)
    c = TC(main.app, raise_server_exceptions=False, base_url="http://localhost")   # no `with`: no second startup
    r = c.post("/api/clients", headers=pg_app.h("ADMIN"), json={"nom": "Busy SA"})
    assert r.status_code == 503 and r.json()["code"] == "NUMBERING_BUSY" and r.headers["retry-after"] == "2"


def test_a_deadlock_is_a_clear_retryable_503(pg_app, monkeypatch):
    from fastapi.testclient import TestClient as TC
    import main
    import routes.clients as clients
    monkeypatch.setattr(clients, "_migrate", lambda db: (_ for _ in ()).throw(errors.DeadlockDetected("deadlock detected")))
    c = TC(main.app, raise_server_exceptions=False, base_url="http://localhost")
    r = c.post("/api/clients", headers=pg_app.h("ADMIN"), json={"nom": "Dead SA"})
    assert r.status_code == 503 and r.json()["code"] == "DEADLOCK_RETRY" and "rien n'a été enregistré" in r.json()["error"]


# ── invoices: one chronological series per year ──────────────────────────────────────────────

def test_an_invoice_cannot_be_dated_before_the_previous_one(pg_app):
    pg_app.sql("DELETE FROM factures WHERE numero LIKE 'NUM-%'")
    pg_app.sql("INSERT INTO factures (numero, statut, date_facture) VALUES (%s, 'ENVOYEE', %s)", (f"NUM-{YEAR}-001", date(YEAR, 6, 10)))
    gen, db = _conn()
    try:
        with pytest.raises(HTTPException) as e:
            dbp.invoice_numero(db, date(YEAR, 6, 1), prefix="NUM")
        assert e.value.status_code == 409 and "chronologique" in e.value.detail
        db.rollback()
        assert dbp.invoice_numero(db, date(YEAR, 6, 10), prefix="NUM") == f"NUM-{YEAR}-002"
        db.rollback()
        assert dbp.invoice_numero(db, date(YEAR, 7, 1), prefix="NUM") == f"NUM-{YEAR}-002"
    finally:
        db.rollback(); gen.close()
        pg_app.sql("DELETE FROM factures WHERE numero LIKE 'NUM-%'")


def test_duplicate_numero_indexes_are_gone_but_uniqueness_stays(pg_app):
    for tbl, idx in (("demandes_achat", "idx_da_numero"), ("bons_commande", "idx_bc_numero"), ("bons_reception", "idx_br_numero"),
                     ("factures_achat", "idx_fa_numero"), ("ordres_fabrication", "idx_of_numero")):
        assert not pg_app.sql("SELECT 1 AS x FROM pg_indexes WHERE indexname = %s", (idx,), one=True), idx
        assert pg_app.sql("""SELECT 1 AS x FROM pg_indexes WHERE tablename = %s AND indexdef ILIKE 'CREATE UNIQUE INDEX%%(numero)%%'""",
                          (tbl,), one=True), f"{tbl} lost its unique numero"
