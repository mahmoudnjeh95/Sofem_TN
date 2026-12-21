"""Shared pytest fixtures.

``pg_app``: the real application on a THROWAWAY embedded PostgreSQL (pgserver), schema built by the
migrations, with one user per role (ADMIN, MANAGER, FINANCE). Started once per test session, only by
the tests that ask for it; skipped with a clear reason when pgserver is not installed.
"""
import os
import sys
import tempfile

import pytest

# A dummy signing key for the tests only (review R0.11): importing ``auth`` refuses to start without one.
os.environ.setdefault("SECRET_KEY", "pytest-only-not-a-real-secret")
# Tests run queued jobs by hand (jobs.run_pending) so they stay deterministic: no background worker thread.
os.environ.setdefault("JOBS_WORKER", "off")

BACKEND = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND not in sys.path:
    sys.path.insert(0, BACKEND)


class PgApp:
    def __init__(self, client, uri):
        self.client = client
        self.uri = uri
        self.tokens = {}
        self.user_ids = {}

    def conn(self):
        import psycopg2
        import psycopg2.extras
        c = psycopg2.connect(self.uri, cursor_factory=psycopg2.extras.RealDictCursor)
        c.autocommit = True
        return c

    def sql(self, query, params=None, one=False):
        with self.conn() as c, c.cursor() as cur:
            cur.execute(query, params)
            if cur.description is None:
                return None
            rows = cur.fetchall()
            return (rows[0] if rows else None) if one else rows

    def h(self, role="ADMIN"):
        return {"Authorization": "Bearer " + self.tokens[role]}

    def get(self, path, role="ADMIN", **kw):
        return self.client.get(path, headers=self.h(role), **kw)

    def post(self, path, body=None, role="ADMIN", **kw):
        return self.client.post(path, headers=self.h(role), json=body if body is not None else {}, **kw)

    def put(self, path, body=None, role="ADMIN", **kw):
        return self.client.put(path, headers=self.h(role), json=body if body is not None else {}, **kw)

    def pdf_get(self, path, role="ADMIN", **kw):
        sep = "&" if "?" in path else "?"
        return self.client.get(f"{path}{sep}token={self.tokens[role]}", **kw)


@pytest.fixture(scope="session")
def pg_app():
    pgserver = pytest.importorskip("pgserver", reason="pgserver is needed for the database-backed tests")
    from fastapi.testclient import TestClient

    tmp = tempfile.mkdtemp(prefix="sofem_pytest_")
    srv = pgserver.get_server(tmp, cleanup_mode="delete")
    uri = srv.get_uri()
    old_env = {k: os.environ.get(k) for k in ("DATABASE_URL", "ALLOWED_HOSTS")}
    os.environ["DATABASE_URL"] = uri
    os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1,testserver"
    os.environ.setdefault("SECRET_KEY", "pytest-secret")
    import database_postgres as dbp
    if dbp.connection_pool is not None:
        try:
            dbp.connection_pool.closeall()
        except Exception:
            pass
    dbp.connection_pool = None
    import auth
    import main
    with TestClient(main.app, raise_server_exceptions=True, base_url="http://localhost") as client:
        app = PgApp(client, uri)
        for role in ("ADMIN", "MANAGER", "FINANCE"):
            r = app.sql("""INSERT INTO users (username, nom, prenom, role, actif) VALUES (%s, %s, 'Test', %s, TRUE)
                           RETURNING id""", (f"pytest_{role.lower()}", role.title(), role), one=True)
            app.user_ids[role] = r["id"]
            app.tokens[role] = auth.create_token(r["id"], role, role.title(), "Test", mfa_verified=True)
        yield app
    try:
        if dbp.connection_pool is not None:
            dbp.connection_pool.closeall()
    except Exception:
        pass
    dbp.connection_pool = None
    for k, v in old_env.items():
        if v is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = v
    try:
        srv.cleanup()
    except Exception:
        pass


@pytest.fixture(autouse=True)
def _fresh_breakers():
    """Circuit breakers and the SSO cache live in the process: a test that trips one must not affect the next."""
    import resilience
    resilience.reset_all()
    yield
    resilience.reset_all()


@pytest.fixture(autouse=True)
def _payroll_real_today():
    """Payroll date rules read ``payroll.clock.today()`` (review R1.5); a test that pins it never leaks."""
    yield
    try:
        from payroll import clock
        clock.set_today(None)
    except Exception:
        pass
