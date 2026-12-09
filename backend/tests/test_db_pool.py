"""Pooled connections that Neon dropped while idle. Run:  cd backend && SECRET_KEY=test DATABASE_URL=x pytest -q tests/test_db_pool.py

Neon suspends an idle database and closes its connections, but psycopg2 cannot tell
(conn.closed stays 0). These tests use a fake pool to check that such a connection is
discarded instead of failing the request, and that every connection is handed back.
"""
import os
os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("DATABASE_URL", "postgresql://u:p@localhost/db")

import psycopg2
import psycopg2.extensions as ext
import pytest

import database_postgres as dbp


class FakeCursor:
    def __init__(self, conn): self.conn = conn
    def execute(self, sql, params=None):
        self.conn.queries.append(sql)
        if self.conn.dead:
            raise psycopg2.OperationalError("SSL connection has been closed unexpectedly")
    def fetchone(self): return (1,)
    def close(self): pass
    def __enter__(self): return self
    def __exit__(self, *a): return False


class FakeInfo:
    def __init__(self, conn): self.conn = conn
    @property
    def transaction_status(self): return ext.TRANSACTION_STATUS_IDLE


class FakeConn:
    _n = 0
    def __init__(self, dead=False):
        FakeConn._n += 1
        self.n, self.dead, self.closed, self.queries = FakeConn._n, dead, 0, []
        self.info = FakeInfo(self)
    def cursor(self): return FakeCursor(self)
    def rollback(self):
        if self.dead: raise psycopg2.InterfaceError("connection already closed")
    def commit(self): pass
    def close(self): self.closed = 1


class FakePool:
    """Mimics psycopg2's ThreadedConnectionPool bookkeeping: a slot stays used until putconn."""
    def __init__(self, idle=(), maxconn=3):
        self.idle, self.used, self.maxconn, self.returned = list(idle), set(), maxconn, []
    def getconn(self):
        if len(self.used) >= self.maxconn and not self.idle:
            raise psycopg2.pool.PoolError("connection pool exhausted")
        conn = self.idle.pop(0) if self.idle else FakeConn()
        self.used.add(conn)
        return conn
    def putconn(self, conn, close=False):
        self.used.discard(conn)
        self.returned.append((conn.n, close))
        if close:
            conn.close()
        elif not conn.closed:
            self.idle.append(conn)


@pytest.fixture
def fake_pool(monkeypatch):
    def make(idle=(), maxconn=3):
        p = FakePool(idle, maxconn)
        monkeypatch.setattr(dbp, "connection_pool", p)
        monkeypatch.setattr(dbp, "_returned_at", {})
        return p
    return make


def test_dead_idle_connection_is_discarded_and_a_fresh_one_used(fake_pool):
    dead = FakeConn(dead=True)
    p = fake_pool(idle=[dead])
    conn = dbp.getconn_waiting(timeout=1)
    assert conn is not dead and not conn.dead
    assert (dead.n, True) in p.returned           # the dead one went back with close=True
    assert dead not in p.used                      # ...so its slot is free again


def test_recently_used_connection_is_not_pinged(fake_pool):
    p = fake_pool()
    conn = dbp.getconn_waiting(timeout=1)          # new: pinged once
    dbp.release(conn)
    conn.queries.clear()
    again = dbp.getconn_waiting(timeout=1)
    assert again is conn and again.queries == []   # returned seconds ago: no extra round-trip


def test_connection_idle_past_the_threshold_is_checked(fake_pool, monkeypatch):
    p = fake_pool()
    conn = dbp.getconn_waiting(timeout=1)
    dbp.release(conn)
    dbp._returned_at[id(conn)] -= dbp.IDLE_PING_SECONDS + 1   # pretend it sat idle
    conn.dead = True                                            # ...and Neon dropped it
    fresh = dbp.getconn_waiting(timeout=1)
    assert fresh is not conn and not fresh.dead


def test_get_db_hands_back_a_connection_that_died_during_the_request(fake_pool):
    p = fake_pool(maxconn=1)
    gen = dbp.get_db()
    conn = next(gen)
    conn.closed = 1                                 # the server dropped it mid-request
    with pytest.raises(StopIteration):
        next(gen)
    assert conn not in p.used                       # slot released (it used to leak for good)
    assert dbp.getconn_waiting(timeout=0.2) is not conn   # pool of 1 is usable again


def test_leaked_slots_no_longer_exhaust_the_pool(fake_pool):
    p = fake_pool(maxconn=2)
    for _ in range(10):                              # far more than the pool holds
        gen = dbp.get_db()
        conn = next(gen)
        conn.closed = 1
        with pytest.raises(StopIteration):
            next(gen)
    assert len(p.used) == 0
    dbp.release(dbp.getconn_waiting(timeout=0.2))


def test_gives_up_with_503_when_every_connection_is_dead(fake_pool, monkeypatch):
    from fastapi import HTTPException
    p = fake_pool()
    monkeypatch.setattr(p, "getconn", lambda: FakeConn(dead=True))
    with pytest.raises(HTTPException) as e:
        dbp.getconn_waiting(timeout=1)
    assert e.value.status_code == 503


def test_health_survives_a_dropped_connection(fake_pool, monkeypatch):
    from fastapi.testclient import TestClient
    import main
    p = fake_pool(idle=[FakeConn(dead=True)])
    monkeypatch.setattr(main, "init_db", lambda: None)
    r = TestClient(main.app, base_url="http://localhost").get("/api/health")
    assert r.status_code == 200, r.text
    assert r.json()["database"] == "ok"
    assert len(p.used) == 0
