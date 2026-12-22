"""Heavy endpoints: per-user rate limit (shared in PostgreSQL), time limit (504), SQL cut-off for analytics."""
import asyncio
import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import heavy_limits as hl
from request_context import statement_timeout_var


# ── which requests are "heavy" ───────────────────────────────────────────────────────────────

@pytest.mark.parametrize("method,path,category", [
    ("GET", "/api/factures/12/pdf", "pdf"),
    ("GET", "/api/bl/3/pdf-stock", "pdf"),
    ("POST", "/api/devis/preview/pdf", "pdf"),
    ("POST", "/api/documents/pdf-bulk", "pdf"),
    ("GET", "/api/of/7/fiche", "pdf"),
    ("GET", "/api/paie/salaires/fiches.zip", "pdf"),
    ("POST", "/api/effets/imprimer", "pdf"),
    ("POST", "/api/tresorerie/extract-scan", "ocr"),
    ("POST", "/api/import/clients/importer", "import"),
    ("POST", "/api/import/clients/analyser", "import"),
    ("POST", "/api/tresorerie/comptes/4/releve-import", "import"),
    ("GET", "/api/analytics/production", "analytics"),
    ("GET", "/api/analytics/studio/profit", "analytics"),
    ("GET", "/api/comptabilite/export.csv", "export"),
    ("GET", "/api/paie/cnss/xlsx", "export"),
])
def test_heavy_requests_are_classified(method, path, category):
    assert hl.classify(method, path) == category


@pytest.mark.parametrize("method,path", [
    ("GET", "/api/factures"), ("GET", "/api/clients"), ("POST", "/api/clients"), ("GET", "/api/effets/a-imprimer"),
    ("GET", "/api/import/entites"), ("GET", "/api/import/clients/modele"), ("POST", "/api/auth/login"),
    ("GET", "/app/index.html"), ("DELETE", "/api/factures/1/pdf"),
])
def test_ordinary_requests_are_not(method, path):
    assert hl.classify(method, path) is None


def test_every_real_heavy_route_is_covered():
    """The rules are meant for the real routes: each category must match something that exists."""
    import main
    seen = {}
    for r in main.app.routes:
        for m in getattr(r, "methods", None) or []:
            c = hl.classify(m, getattr(r, "path", ""))
            if c:
                seen.setdefault(c, []).append(r.path)
    assert set(seen) == set(hl.LIMITS), seen.keys()
    assert len(seen["pdf"]) >= 20 and len(seen["analytics"]) >= 15


# ── rate limit ───────────────────────────────────────────────────────────────────────────────

def counted(app, category, role):
    row = app.sql("SELECT COALESCE(SUM(n), 0) AS n FROM api_rate_hits WHERE bucket = %s",
                  (f"{category}:{app.user_ids[role]}",), one=True)
    return int(row["n"])


def test_over_the_limit_gets_429_with_retry_after(pg_app, monkeypatch):
    monkeypatch.setitem(hl.LIMITS, "analytics", 3)
    pg_app.sql("DELETE FROM api_rate_hits")
    codes = [pg_app.get("/api/analytics/alerts", role="ADMIN").status_code for _ in range(5)]
    assert all(c != 429 for c in codes[:3]), codes
    assert codes[3:] == [429, 429]
    r = pg_app.get("/api/analytics/alerts", role="ADMIN")
    body = r.json()
    assert r.status_code == 429 and body["code"] == "RATE_LIMITED" and "par minute" in body["error"]
    assert 1 <= int(r.headers["retry-after"]) <= 60
    assert "x-request-id" in r.headers


def test_limits_are_per_user_and_per_category(pg_app, monkeypatch):
    monkeypatch.setitem(hl.LIMITS, "analytics", 2)
    pg_app.sql("DELETE FROM api_rate_hits")
    for _ in range(3):
        pg_app.get("/api/analytics/alerts", role="ADMIN")
    assert pg_app.get("/api/analytics/alerts", role="ADMIN").status_code == 429
    assert pg_app.get("/api/analytics/alerts", role="MANAGER").status_code != 429     # another user: own budget
    assert pg_app.get("/api/factures", role="ADMIN").status_code != 429               # not a heavy endpoint
    assert counted(pg_app, "analytics", "ADMIN") >= 4 and counted(pg_app, "analytics", "MANAGER") == 1


def test_requests_without_a_valid_token_are_not_counted(pg_app, monkeypatch):
    monkeypatch.setitem(hl.LIMITS, "analytics", 1)
    pg_app.sql("DELETE FROM api_rate_hits")
    for _ in range(4):
        assert pg_app.client.get("/api/analytics/alerts").status_code in (401, 403)
        assert pg_app.client.get("/api/analytics/alerts", headers={"Authorization": "Bearer nope"}).status_code in (401, 403)
    assert pg_app.sql("SELECT COUNT(*) AS n FROM api_rate_hits", one=True)["n"] == 0


def test_legacy_query_token_is_counted_too(pg_app, monkeypatch):
    monkeypatch.setitem(hl.LIMITS, "analytics", 1)
    pg_app.sql("DELETE FROM api_rate_hits")
    tok = pg_app.tokens["FINANCE"]
    pg_app.client.get(f"/api/analytics/alerts?token={tok}")
    assert pg_app.client.get(f"/api/analytics/alerts?token={tok}").status_code == 429


def test_the_switch_turns_it_off(pg_app, monkeypatch):
    monkeypatch.setitem(hl.LIMITS, "analytics", 1)
    monkeypatch.setenv("HEAVY_LIMITS", "off")
    pg_app.sql("DELETE FROM api_rate_hits")
    assert all(pg_app.get("/api/analytics/alerts", role="ADMIN").status_code != 429 for _ in range(4))


def test_a_broken_counter_never_blocks(pg_app, monkeypatch):
    def boom(bucket):
        raise RuntimeError("database down")
    monkeypatch.setattr(hl, "hit", boom)
    monkeypatch.setitem(hl.LIMITS, "analytics", 0)
    assert pg_app.get("/api/analytics/alerts", role="ADMIN").status_code != 429


# ── time limit ───────────────────────────────────────────────────────────────────────────────

def slow_app(delay):
    app = FastAPI()

    @app.get("/api/analytics/slow")
    async def slow():
        await asyncio.sleep(delay)
        return {"ok": True}

    app.add_middleware(hl.HeavyLimitsMiddleware)
    return app


def test_a_request_past_its_time_limit_gets_504(monkeypatch):
    monkeypatch.setitem(hl.TIMEOUTS, "analytics", 0.2)
    r = TestClient(slow_app(2)).get("/api/analytics/slow")
    assert r.status_code == 504 and r.json()["code"] == "REQUEST_TIMEOUT"


def test_a_fast_request_is_untouched(monkeypatch):
    monkeypatch.setitem(hl.TIMEOUTS, "analytics", 5)
    r = TestClient(slow_app(0)).get("/api/analytics/slow")
    assert r.status_code == 200 and r.json() == {"ok": True}


# ── SQL cut-off ──────────────────────────────────────────────────────────────────────────────

def test_statement_timeout_cuts_the_sql_and_is_reset(pg_app):
    import database_postgres as dbp
    from psycopg2 import errors

    def timeout_of(conn):
        cur = conn.cursor()
        cur.execute("SHOW statement_timeout")
        row = cur.fetchone()
        cur.close()
        return list(row.values())[0] if isinstance(row, dict) else row[0]

    token = statement_timeout_var.set(300)
    try:
        gen = dbp.get_db()
        conn = next(gen)
        assert timeout_of(conn) == "300ms"
        with pytest.raises(errors.QueryCanceled):
            conn.cursor().execute("SELECT pg_sleep(3)")
        gen.close()                                      # request over: the connection goes back to the pool
    finally:
        statement_timeout_var.reset(token)
    gen = dbp.get_db()                                   # whoever gets a pooled connection next has no timeout
    try:
        assert timeout_of(next(gen)) == "0"
    finally:
        gen.close()


def test_a_cancelled_query_is_answered_with_504(pg_app, monkeypatch):
    from fastapi.testclient import TestClient as TC
    from psycopg2 import errors
    import main
    import routes.clients as clients

    def cancelled(db):
        raise errors.QueryCanceled("canceling statement due to statement timeout")
    monkeypatch.setattr(clients, "_migrate", cancelled)
    c = TC(main.app, raise_server_exceptions=False, base_url="http://localhost")   # no `with`: no second startup
    r = c.post("/api/clients", headers=pg_app.h("ADMIN"), json={"nom": "Timeout SA"})
    assert r.status_code == 504 and r.json()["code"] == "QUERY_TIMEOUT"
