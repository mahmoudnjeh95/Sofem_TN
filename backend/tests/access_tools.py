"""Helpers shared by the access-control tests and scripts/access_matrix.py.

- route_guards(route): every role guard in a route's dependency tree, with the roles it lets through.
- probe_matrix(): calls every /api endpoint as every role against the REAL app (database replaced by a
  tripwire) and returns {"METHOD /path": {role: status}}. 401/403 = refused by a guard; anything
  else = the request got past every guard into the handler.
"""
import os
import re
import sys

os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("DATABASE_URL", "postgresql://u:p@localhost/db")
BACKEND = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND not in sys.path:
    sys.path.insert(0, BACKEND)

ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER",
         "QUALITY_MANAGER", "FINANCE", "OPERATOR"]
DENIED = (401, 403)


def _guard_passes(fn, role):
    """True/False if `fn` is a role guard taking `user`, else None."""
    import inspect
    from fastapi import HTTPException
    try:
        params = inspect.signature(fn).parameters
    except (TypeError, ValueError):
        return None
    if list(params) != ["user"]:
        return None
    try:
        fn(user={"role": role, "id": 1, "sub": "1"})
        return True
    except HTTPException as e:
        if e.status_code in DENIED:
            return False
        return None
    except Exception:
        return None


def route_guards(route):
    """[(guard name, frozenset of roles it lets through)] for every role guard in the route's tree."""
    out, stack, seen = [], [route.dependant], set()
    while stack:
        d = stack.pop()
        for sub in d.dependencies:
            fn = sub.call
            if fn is None or id(fn) in seen:
                stack.append(sub)
                continue
            seen.add(id(fn))
            res = {r: _guard_passes(fn, r) for r in ROLES}
            if all(v is not None for v in res.values()):
                name = getattr(fn, "__qualname__", repr(fn))
                out.append((name, frozenset(r for r, ok in res.items() if ok)))
            stack.append(sub)
    return out


def api_routes():
    import main
    from fastapi.routing import APIRoute
    return [r for r in main.app.routes if isinstance(r, APIRoute) and r.path.startswith("/api")]


def probe_matrix(roles=ROLES, routes=None, extra_headers=None):
    import main
    import auth
    import database_postgres
    from fastapi.responses import JSONResponse
    from fastapi.testclient import TestClient

    class Reached(Exception):
        pass

    class Tripwire:
        def __getattr__(self, name):
            raise Reached(name)

    def fake_db():
        yield Tripwire()

    app = main.app
    app.dependency_overrides[database_postgres.get_db] = fake_db
    if Reached not in app.exception_handlers:
        @app.exception_handler(Reached)
        async def _reached(request, exc):  # noqa: ANN001
            return JSONResponse({"reached": True}, status_code=299)
    saved_startup = list(app.router.on_startup)
    app.router.on_startup.clear()
    try:
        client = TestClient(app, raise_server_exceptions=False, base_url="http://localhost")
        tokens = {r: auth.create_token(1, r, "T", "T", operateur_id=1 if r == "OPERATOR" else None)
                  for r in roles}
        out = {}
        for rt in routes or api_routes():
            path = re.sub(r"\{[^}]+\}", "1", rt.path)
            for m in sorted(rt.methods - {"HEAD"}):
                out[f"{m} {rt.path}"] = {
                    r: client.request(m, path, json={}, headers={"Authorization": f"Bearer {tokens[r]}",
                                                                 **(extra_headers or {})}).status_code
                    for r in roles}
        return out
    finally:
        app.dependency_overrides.pop(database_postgres.get_db, None)
        app.router.on_startup[:] = saved_startup


def reachable(matrix):
    """{"METHOD /path": sorted roles that get past every guard}."""
    return {k: sorted(r for r, s in v.items() if s not in DENIED) for k, v in matrix.items()}
