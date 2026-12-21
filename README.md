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
| `TZ` / `APP_TIMEZONE` | Business time zone, default `Africa/Tunis` (dates, document numbers, year change). Migration 0007 sets it on the database too |
| `API_DOCS` | `/docs` and `/openapi.json` are hidden when `API_ENV=production`; `1` shows them |
| `MFA_REQUIRED_ROLES` | e.g. `ADMIN,FINANCE`: those roles must use MFA. Turn on only after those accounts have MFA set up |
| `AUTH_LIVE_CHECK_TTL` / `AUTH_EPOCH_POLL` | Seconds a web worker caches an account (default 10) / how often it checks whether another worker changed one (default 1). A role or status change reaches every worker within `AUTH_EPOCH_POLL` seconds |
| `NUMBERING_LOCK_TIMEOUT` | How long a document creation waits for the number series lock held by another transaction (default `10s`); then a 503 asks the user to retry |
| `LIST_DEFAULT_LIMIT` | Rows a paged list returns when the caller sends no `limit` (default 1000; `0` / `off` = unlimited). `X-Truncated: true` marks a cut list |
| `JOBS_WORKER` | `off` stops the background-job worker thread (e-mail queue); default on, one thread per web process |
| `HEAVY_LIMITS` | `off` disables the per-user rate limits and time limits on PDF / OCR / import / analytics / export endpoints (default on; see `docs/ARCHITECTURE.md`) |
| `MFA_REQUIRED_ROLES` / `MFA_GRACE_UNTIL` | Roles that must use two-step verification, e.g. `ADMIN,FINANCE` (default empty: opt-in) / last day (YYYY-MM-DD) they may still sign in without it, with a reminder (default none: enforced at once once roles are set) |
| `LOG_FORMAT` | `json` writes one JSON object per log line (with `request_id`); default is readable text |
| `SENTRY_DSN` | Optional: server-error e-mails with stack traces (sentry.io) |

## Backups and hosting
- **Nightly encrypted backup** (`.github/workflows/backup.yml`): dumps production, proves the dump restores, encrypts it, keeps 30 days. Needs the repository secrets `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE`.
- **Own Linux server**: `deploy/` (Docker Compose: PostgreSQL 17, app, automatic HTTPS, nightly backups). Steps in `deploy/LINUX_SERVER.md`.
- Uptime monitor on `/api/health` (answers 503 when the database is unreachable).

## Tests
Run the tests with Python 3.11 and the pinned `backend/requirements.txt`, as CI does (`python3.11 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt pytest pgserver playwright "httpx<0.28"`): newer FastAPI/Starlette releases register routes differently and make the access-policy tests fail by the hundred. `cd backend && pytest -q` for unit tests; `python backend/tests/integration_check.py` for end-to-end checks against a throwaway embedded PostgreSQL (`pip install pgserver`; never touches Neon), ending with a real-browser run of every admin page (needs `pip install playwright && playwright install chromium`); `python frontend/tests/xss_sweep.py` makes every text field malicious and checks nothing injects, no inline handler breaks and nothing is over-escaped. CI runs all three. `test_every_api_route_requires_auth` fails if a new endpoint has no auth dependency.

## Conventions
- Multi-step writes: decorate the route with `@atomic` (directly above `def`) or use `with transaction(db):` (`database.py`); plain `exe()` commits per statement. Errors inside a transaction roll back only the failing statement (savepoint) unless they propagate, in which case everything rolls back.
- Document numbers: `temp_numero()` (advisory-locked). **Sales invoices** use `invoice_numero(db, date_facture)`: the series year is the invoice date's year, and a date earlier than the last invoice of the series is refused (chronological numbering). A numbered invoice is never deleted (a draft is cancelled, number kept); an issued invoice dated in a closed period is cancelled with a credit note, not by status.
- Roles — two locks, both must open:
  1. `backend/access_policy.py`: one table saying which roles may call each API route (method + path pattern). It is checked on every router before the route runs, and it fails closed: a new route with no rule is refused, even to ADMIN.
  2. The guard on each route (`require_roles_decorator`, ownership checks such as an operator's own screens, a workshop chief's own work orders), plus redaction (an operator never receives prices or customers).
  `frontend-v2/src/app/nav.ts` `ROLE_PAGES` (menu) and `src/auth/roles.ts` `API_ROLES` (background requests) mirror the policy. The tests read them and fail if they drift.
  The resulting access of every role to every endpoint is frozen in `backend/tests/access_contract.json` and readable in `docs/ACCESS_MATRIX.md`. After an intended change, run `python scripts/access_matrix.py --update` and review the diff. Without `--update`, the script fails (as CI does) when access changed.
  `backend/tests/rbac_e2e_check.py` replays it on real data (embedded PostgreSQL).
  A token is re-checked against `users` on every request (cached `AUTH_LIVE_CHECK_TTL` s), so deactivation, role changes and operator links apply at once.
- Security notes & audit: see `docs/archive/` and `PROJECT_ARCHITECTURE_ANALYSIS.md`.
- Inserting data into HTML templates (frontend): **never** put raw fields into `innerHTML`.
  - Text / attribute values: `${escapeHtml(x.nom)}` (`core.js`).
  - Inside an inline handler string, e.g. `onclick="open('${escapeJs(x.nom)}')"`: use `escapeJs` (JS-escape, then HTML-escape). `escapeHtml` alone is not enough there: the browser HTML-decodes the attribute before the JS runs.
  - JSON in an attribute: `data-x='${escapeHtml(JSON.stringify(obj))}'`.
- Inserting rows (backend): `exe()` returns the **affected-row count**, not the new id. Use `exe_id(db, "INSERT ...")` (or `q(... RETURNING id, fetch_one=True)`) when you need the id.
- **Schema changes (migrations)**: the schema lives only in `backend/migrations/`. To change it:
  1. Add `backend/migrations/NNNN_short_name.sql`, where `NNNN` is the next number and the name is lowercase snake_case. Never edit a file that has already been applied; add a new one.
  2. Make it idempotent, because production already has most objects: `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `DROP ... IF EXISTS` before re-adding a constraint, or a guarded `DO $$ ... $$` block (for example, check `pg_constraint` first).
  3. Do not add `BEGIN`/`COMMIT` (each file already runs in one transaction) or `CREATE INDEX CONCURRENTLY`.
  4. Run `python backend/migrate.py` (it uses `DATABASE_URL`); `--status` lists applied and pending files. The app also applies pending files at startup.
  5. Do not add DDL to route handlers or to `sql/`. Then run `python backend/tests/integration_check.py`, which builds the schema from an empty database and replays every file.
- User-uploaded files (stored as base64): validate with `safe_files.validate_upload()` on the way in (allow-list plus magic-byte check) and always serve with `safe_files.safe_file_response()`. Never use a stored `content_type` as the response type, and never put a raw filename into `Content-Disposition`.
