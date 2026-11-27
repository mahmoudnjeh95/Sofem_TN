# SOFEM MES

Manufacturing/ERP system (FastAPI + PostgreSQL, vanilla-JS frontend). Deployed on Render + Neon.

## Run locally
```
cd backend
pip install -r requirements.txt
export DATABASE_URL=postgresql://...   SECRET_KEY=<random>   # both required
uvicorn main:app --reload
```
Open http://localhost:8000/admin

## Environment
| Var | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (required) |
| `SECRET_KEY` | JWT signing key (required, app refuses to start without it) |
| `ALLOWED_ORIGINS` / `ALLOWED_HOSTS` | CORS origins / trusted hosts, comma-separated |
| `TRUSTED_PROXY_COUNT` | Number of trusted reverse proxies in front of the app (Render = 1, default); used to read the real client IP from `X-Forwarded-For` |
| `ALLOW_QUERY_TOKEN` | `1` (default) accepts `?token=` on document URLs; set `0` once clients use the Authorization header |

## Tests
`cd backend && pytest -q` for unit tests, and `python backend/tests/integration_check.py` for end-to-end checks against a throwaway embedded PostgreSQL (`pip install pgserver`; never touches Neon). CI runs both. `test_every_api_route_requires_auth` fails if a new endpoint has no auth dependency.

## Conventions
- Multi-step writes: decorate the route with `@atomic` (directly above `def`) or use `with transaction(db):` (`database.py`); plain `exe()` commits per statement. Errors inside a transaction roll back only the failing statement (savepoint) unless they propagate, in which case everything rolls back.
- Document numbers: `temp_numero()` (advisory-locked).
- Security notes & audit: see `docs/archive/` and `PROJECT_ARCHITECTURE_ANALYSIS.md`.
- Inserting data into HTML templates (frontend): **never** put raw fields into `innerHTML`.
  - Text / attribute values: `${escapeHtml(x.nom)}` (`core.js`).
  - Inside an inline handler string, e.g. `onclick="open('${escapeJs(x.nom)}')"`: use `escapeJs` (JS-escape, then HTML-escape). `escapeHtml` alone is not enough there: the browser HTML-decodes the attribute before the JS runs.
  - JSON in an attribute: `data-x='${escapeHtml(JSON.stringify(obj))}'`.
- Inserting rows (backend): `exe()` returns the **affected-row count**, not the new id. Use `exe_id(db, "INSERT ...")` (or `q(... RETURNING id, fetch_one=True)`) when you need the id.
