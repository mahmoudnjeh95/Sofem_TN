# SOFEM MES: architecture

Manufacturing execution system plus ERP for SOFEM (Sfax). One FastAPI service serves a JSON API and two web frontends. State lives in PostgreSQL (Neon).

## 1. System overview

```mermaid
flowchart LR
    U[Browser] -->|HTTPS| R[Render web service<br/>uvicorn + FastAPI]
    R -->|psycopg2 pool max 20| N[(Neon PostgreSQL 14)]
    R -.optional.-> G[(Neo4j analytics)]
    R -.optional.-> S[SMTP e-mail]
    R -.OIDC.-> I[SSO provider]
    subgraph R_content [inside the one process]
      A[/api/**  74 routers<br/>~430 endpoints/]
      L[/admin  legacy UI<br/>vanilla JS/]
      V[/app  new UI<br/>React SPA/]
      O[/operator  shop-floor UI/]
    end
```

| Piece | Tech | Where |
|---|---|---|
| API | Python 3.11, FastAPI 0.110, uvicorn, Pydantic 2 | `backend/` |
| Database | PostgreSQL 14 on Neon, psycopg2 `ThreadedConnectionPool(1..20)` | `backend/database_postgres.py`, `backend/migrations/` (schema), `backend/migrate.py` (runner) |
| Legacy admin UI | vanilla JS, about 55 global scripts, one 4,100-line `index.html` | `frontend/admin/` (served at `/admin`) |
| Operator UI | single static page | `frontend/operator/` (`/operator`) |
| New admin UI | React 19, Vite 8, TypeScript, Tailwind 4, TanStack Query, React Router 7, i18next, zod | `frontend-v2/` (built to `frontend/app`, served at `/app`) |
| Deploy | Render (blueprint `render.yaml`) or Docker (two-stage `Dockerfile`: Node build, then Python) | root |

The old UI at `/admin` stays live until each module of `/app` reaches parity. Both call the same API.

## 2. Backend

### 2.1 Layout
```
backend/
  main.py              app wiring: middleware, exception handlers, 74 include_router, startup migrations, static mounts
  auth.py              JWT, bcrypt PIN hashing, MFA (TOTP), OIDC helpers, role dependencies
  rate_limit.py        login brute-force limiter (failures in PostgreSQL, shared by all workers)
  database_postgres.py pool, q()/exe()/exe_id(), transaction()/@atomic, temp_numero, audit helpers
  database.py          thin re-export used by routes
  activity_logger.py   decorators writing the audit trail
  spa.py               serves the built React app with SPA fallback
  models.py            Pydantic request models
  routes/              one module per domain (see 2.3): parse the request, check access, shape the response
  services/            business logic below the routes (never imports a router, Request or main; tests/test_services.py enforces it):
                       sales_docs (quote/order rules, order↔OF link, derived statuses), party_codes, document_pdf (printed-document drawing kit), settings_store (settings as a dict).
                       Route modules re-export moved names, so old imports keep working. Move more here as modules are touched.
  tests/               unit tests + integration_check.py
```

### 2.2 Request lifecycle
```mermaid
sequenceDiagram
    participant B as Browser
    participant M as Middleware
    participant D as Dependencies
    participant H as Route handler
    participant DB as PostgreSQL
    B->>M: HTTP request
    M->>M: TrustedHost, CORS, security headers, timeout (OCR)
    M->>D: get_current_user (JWT) + role check
    D->>H: user dict (now includes id)
    H->>DB: q() / exe() / exe_id()
    alt @atomic or transaction()
        H->>DB: statements inside one transaction, savepoint per statement
        Note over H,DB: commit once at the end, full rollback on error
    end
    H-->>B: JSON  (errors: {ok:false, error, detail, code})
```

- **Auth**: PIN login (`POST /api/auth/login`, optional `username`), bcrypt hashes (legacy SHA-256 upgraded on login), 12 h JWT with `sub`, `role`, `operateur_id`; optional TOTP MFA and OIDC SSO. `get_current_user` exposes `id` derived from `sub`.
- **Authorization**: `require_roles_decorator([...])` (about 260 uses), `require_manager_or_admin`, `require_any_role`, `require_admin`. A unit test fails if any new endpoint has no auth dependency (only login/SSO/roles are public). There are three overlapping role systems (`ROLE_PERMISSIONS`, `RBAC_ROLES` levels, per-route lists); consolidating them is open work.
- **Roles** (`auth.RBAC_ROLES`, `access_policy.py`): one catalogue of the 8 roles (`RBAC_ROLES`: id, label, level) and two locks that both must open: lock 1 is the reviewed matrix in `access_policy.py` (frozen in `tests/access_contract.json`, readable in `docs/ACCESS_MATRIX.md`), lock 2 is the guard on each route (`require_roles_decorator([...])`, `require_admin`, ownership and data-scoping checks). The `level` numbers are **not** a permission hierarchy: their only job is `pin_policy.validate_role` (nobody hands out a role at or above their own); a test fails if anything else starts reading them. The former level-based helpers (`require_roles_or_higher_decorator`, `require_role_decorator`, `check_role_access`) had no caller and were removed. `tests/test_role_catalogue.py` keeps the layers on the one list (access policy, the frontend menu, the labels in fr/en/ar) and fails on a mistyped role name anywhere in the backend (role lists, `require_roles_decorator(...)` arguments, `role == "X"` comparisons): a string that is not a role never matches anyone. Known naming trap: `require_manager_or_admin` also lets SUPERVISOR through (frozen by a test). Open business decision: `routes/achats/da.py THRESHOLD_APPROVER_ROLES` is `("ADMIN",)`, because the old code listed a `DIRECTION` role that does not exist; add `"MANAGER"` there if managers should approve a request above the threshold. The legacy `/admin` UI still carries its own copy of the role map (`RBAC_CONFIG`), to disappear with it.
- **Account cache** (`backend/auth.py`, table `auth_state`, migration `0066`): every request re-checks the account (active, role, operator link) against a per-process cache of `AUTH_LIVE_CHECK_TTL` seconds (default 10), because a per-request database read would double the pool checkouts of every request. Changing an account calls `forget_user(uid, db)`, which drops the local entry and raises `auth_state.epoch` **inside the caller's transaction**, so it becomes visible together with the change (a worker that re-read the old row first would cache the stale state again). Each worker reads the epoch lazily, at most once per `AUTH_EPOCH_POLL` seconds (default 1) and only while requests arrive (no thread), and drops its whole cache when it moved. Measured with two real uvicorn workers: a role change reached both in about 1 s, against 10 s without the epoch. Role, status and operator-link writers must call `forget_user(uid, db)`: `update_user`, `delete_user`, password change, the operator auto-link at login and in OF operations (the last two were missing). If the epoch cannot be read or raised the cache simply expires as before; nothing fails.
- **Document numbering** (`database_postgres.temp_numero` / `invoice_numero`): one series per prefix and year (`PREFIX-YYYY-NNN`). A transaction-scoped advisory lock serialises each series until the caller's transaction ends; the number is `max(highest existing number in the 9 document tables, counter in doc_sequences + 1)`, so a number is never reused after a delete (the customer may hold it) and documents imported or inserted by hand are never duplicated. Sales invoices use their own rule (`invoice_numero`): one chronological series per invoice year, a date earlier than the latest invoice is refused (409), issued numbers are never deleted. **Measured** (embedded PostgreSQL): about 1.5 ms per number, and 23 ms in the worst case (no usable index) with 100,000 rows in each of the 9 tables, so the nine-table scan is not a bottleneck and was kept. The lock wait is bounded (`NUMBERING_LOCK_TIMEOUT`, default 10 s): a transaction stuck on a series, or two transactions taking two series in opposite orders, now ends in a 503 `NUMBERING_BUSY` / `DEADLOCK_RETRY` ("réessayez": nothing was saved) instead of hanging. Series are taken in one direction in the flows that chain them (CMD, OF, DA, BC, BR): keep that order when adding a flow that creates several documents in one transaction.
- **List sizes** (`backend/routes/pagination.py`): a list endpoint that supports paging (`limit` / `offset`, `X-Total-Count`) is bounded even when the caller sends no `limit`: it returns the first `LIST_DEFAULT_LIMIT` rows (default 1000; `0` or `off` = no cap) and sets `X-Truncated: true` when the cap cut the answer (it costs no extra count query unless it did). A caller that sends its own `limit` is never flagged. `frontend-v2` turns the header into a visible notice on the page (`TruncationNotice`), so a partial list is never mistaken for the whole. Covered: devis, commandes, factures, BL and, since this change, the purchase lists `/api/achats/da|bc|br`. The BR list used to run one query per reception for its lines (now one batched query) and there was no `GET /api/achats/br/{id}` (the detail screen downloaded every BR to show one; it now reads the detail). The dashboard's expiring-quotes line, the delivery-note order picker and the calendar read bounded pages instead of whole tables. **Not paged yet** (about 170 other collection endpoints, most of them small reference lists): audit new screens before they read a growing table whole, and prefer `useServerList`. Known: `list_devis` runs an `UPDATE` (auto-expiry) on every call.
- **Optimistic locking** (`backend/concurrency.py`, migration `0064_row_versions.sql`): `devis`, `commandes_client`, `bons_commande`, `factures` and `ordres_fabrication` have a `version` that a trigger raises by one on every UPDATE; every GET returns it with the document. An edit sends the version it was made from as `If-Match: "<version>"`; if the row has changed since, the server answers 409 with error code `VERSION_CONFLICT` (`current_version`, `your_version`) instead of overwriting. Guarded routes: devis edit and status, commande status, BC edit and status, facture status, OF status and full edit. **No `If-Match` header = no check**, so the legacy screens, scripts and API users behave as before. In `frontend-v2` (`lib/version.ts`): edit forms (devis, OF) pin the version when they open (a background refresh must never replace it); one-click status changes send the version on screen and reload the page after a conflict; the devis form offers "Recharger la dernière version". Caveat for anyone adding an UPDATE inside a GET: it raises the version, so return the new value (see `get_of` price freeze). To guard another route: add `version` to the table (copy the migration), call `check_version(db, table, id, request)` once the row is read, and send `ifMatch` from the screen.
- **Outside services** (`backend/resilience.py`): every call to TTN, the mail server and the SSO provider has a timeout, bounded retries and a circuit breaker (per process; after N consecutive *service* failures calls fail at once, then one probe per reset period). What may be repeated depends on whether the request could have arrived:

  | Call | Retried | Breaker (failures / reset) |
  |---|---|---|
  | TTN `consultEfact`, connection test | 3 tries (0.5 s, 1.5 s) on time-out, refusal, 502/503/504 | per TTN host, 5 / 60 s |
  | TTN `saveEfact` (deposit) | only if the request never left (connection refused, DNS); **never after a time-out**: TTN may already hold the invoice and the send code adopts it (`_held_by_ttn`) | same breaker |
  | SSO discovery, signing keys | 3 tries; cached 10 min, and the cached copy is used for up to 24 h while the provider is down | per provider host, 5 / 30 s |
  | SSO token exchange (single-use code) | only if the request never left | same breaker |
  | SMTP (inside the `email` job) | by the job queue (backoff); while the circuit is open (3 failures / 120 s) jobs are deferred **without using an attempt** and nothing waits for a 20 s time-out | `smtp` |

  A refusal (wrong TTN login, SOAP fault, wrong SMTP password) proves the service is up and never opens a circuit. A TTN outage ends a send with a clear "TTN indisponible" error (the document stays re-sendable); an SSO outage answers 503 with a readable message. Administrators see the circuits in `GET /api/admin/jobs` (`services`). Neo4j is not called anywhere in the backend, so it has no breaker.
- **Background jobs** (`backend/jobs.py`, `backend/job_handlers.py`, table `jobs`): PostgreSQL is the queue. `jobs.enqueue(db, type, payload)` inserts with the caller's connection, so inside `@atomic` / `transaction()` the job exists only if the business change committed (a rolled-back change never sends its mail). A worker thread in every web process claims one job at a time with `FOR UPDATE SKIP LOCKED`; a claim is a 5-minute lease, so a process that dies mid-job loses it and another worker takes it over (at-least-once: handlers must be safe to repeat). A failure is retried after 30 s, 1 min, 2 min, 4 min (jitter +-20 %), then the job is `failed`; `PermanentJobError` (bad address, SMTP refused, no configuration) fails at once. Finished jobs are pruned after 14 days, failed ones after 90. Job log lines carry the request id that queued them. Handlers: `email` (document e-mails from BC and BL, trésorerie notifications; the admin "test e-mail" stays synchronous). Administrators list, retry and cancel jobs at `/api/admin/jobs` (admin-only), shown in `frontend-v2` at **Administration › Paramétrage › Tâches en arrière-plan** (`/admin/jobs`: failed / waiting / running / done tabs, retry and cancel, the state of the TTN / SMTP / SSO circuits; the menu entry carries a badge with the number of failed jobs, polled once a minute for administrators only). `JOBS_WORKER=off` stops the thread. E-facture submission to TTN is not queued: it is started by a user, claims each document atomically and records every state, and its screen shows the synchronous result.
- **Heavy endpoints** (`backend/heavy_limits.py`, table `api_rate_hits`): per user and per minute, counted in PostgreSQL so all workers share it. Over the limit: 429 `RATE_LIMITED` with `Retry-After`. A response that has not started after the time limit: 504 `REQUEST_TIMEOUT`. Analytics also runs its SQL under `statement_timeout` (30 s, set per request in `get_db`, reset before the connection returns to the pool; a cut query is 504 `QUERY_TIMEOUT`).

  | Category | Routes | Per user per minute | Time limit |
  |---|---|---|---|
  | `pdf` | every `/pdf`, `/pdf-stock`, `/pdf-bulk`, `/fiche`, `/imprimer`, `*.pdf`, `*.zip` | 60 | 90 s |
  | `ocr` | `/api/tresorerie/extract-scan` | 10 | 120 s |
  | `import` | `/api/import/*/analyser`, `/importer`, `/releve-import` | 10 | 180 s |
  | `analytics` | `/api/analytics/**` | 180 | 40 s |
  | `export` | `*.csv`, `/cnss/xlsx`, `/api/efacture/export` | 30 | 90 s |

  Requests without a valid token are not counted; a counter failure lets the request through; `HEAVY_LIMITS=off` disables it. Python cannot stop a sync route's thread, so a 504 frees the client, not the worker; only the analytics SQL is truly cut. Values live in `LIMITS` / `TIMEOUTS` in the module.
- **Request ids and logs** (`backend/request_context.py`): every request gets an id (a valid client `X-Request-ID`, else 16 hex characters), returned in the `X-Request-ID` header, stamped on every log line as `[id]` (sync routes included), tagged on Sentry events as `request_id`, and added to 5xx error bodies as `request_id`. `LOG_FORMAT=json` switches the logs to one JSON object per line. `frontend-v2` appends `(réf. id)` to server-error messages (`ApiError.requestId`). To investigate a report: search the id in the Render logs and in Sentry.
- **Idempotency** (`backend/idempotency.py`, table `idempotency_keys`): a POST to `/api/*` with an `Idempotency-Key` header runs at most once per user and key. A repeat of the same request (double click, retry after a lost answer) gets the stored 2xx JSON response back with `Idempotent-Replay: true`; the same key with a different request is 422 `IDEMPOTENCY_KEY_REUSED`; a failed first request releases the key. `frontend-v2/src/lib/api.ts` adds a key to every POST automatically (same request in flight, or after a network/502/503/504 failure, keeps one key; the operator offline queue uses the queued item's id). `/api/auth/*` and multipart uploads (`apiForm`) are not covered yet. Rows are pruned after 48 h.
- **Brute-force protection**: per-IP (12) and per-account (8) lockouts over 10 minutes, returning 429 with `Retry-After`; a global counter only adds a delay. Failures are rows in the `login_failures` table, so every worker and instance counts against the same budget (see `migrations_pending/login_failures.sql`). If the database call fails, that call falls back to per-process counters, so an outage never locks everyone out. Client IP comes from the trusted-proxy hop of `X-Forwarded-For` (`TRUSTED_PROXY_COUNT`, default 1).
- **Cookie sessions** (`backend/session_cookie.py`): frontend-v2 signs in with `X-Session-Mode: cookie`; the session then lives in an httpOnly, SameSite=Strict (and `Secure` over https / in production) cookie `sofem_session` and the sign-in response carries no token, so a script injected into the page cannot steal the JWT (the strict CSP is the first line, this is the second). A readable `sofem_csrf` cookie (HMAC of the JWT) must be echoed in `X-CSRF-Token` on every non-GET request authenticated by the cookie (403 `CSRF` otherwise); `POST /api/auth/logout` clears both. The middleware restores an `Authorization: Bearer` header from the cookie before anything else reads the request, so dependencies, idempotency, rate limits and the access policy are unchanged; a request that sends its own `Authorization` header is never touched. Bearer clients (legacy admin, scripts) are unchanged and still get a token in the body. Limits: the legacy `/admin` UI and the SSO callback page still keep a bearer token in `localStorage` (they cannot read the cookie session, and a user signed in through v2 must sign in again there); a JWT is still valid until it expires after a logout, as before (no server-side revocation list). Cookie mode needs the SPA and the API on the same site (they are: `/app` is served by the API).
- **Two-step verification (MFA)** (`backend/mfa.py`, `routes/mfa_routes.py`, migration `0067`): TOTP (RFC 6238), self-service. Roles in `MFA_REQUIRED_ROLES` (set `MFA_REQUIRED_ROLES=ADMIN,FINANCE` to enforce it; empty by default so existing deployments are not locked out by an upgrade) must have it. A required user without MFA gets a 403 at login carrying a short signed `mfa_setup_token` (no session yet); the login page then runs the enrolment (QR code + manual key, confirmation with a real code, one-time backup codes) and only the confirmation creates the session and switches MFA on, so an abandoned enrolment locks nobody out. `MFA_GRACE_UNTIL` (YYYY-MM-DD, empty = no grace) lets those users sign in until that date with a reminder banner; an unparsable date means no grace. Secrets are stored sealed (AES-256-GCM, key derived from `SECRET_KEY`), backup codes as HMAC hashes; a code is accepted once per 30 s step (replay-proof, compare-and-set on `mfa_last_step`), window ±1 step. Any signed-in user can enrol/regenerate codes from the account menu; required roles cannot disable it. Admins can only reset an account's MFA (`POST /api/auth/users/{id}/mfa/disable`); they can no longer see or create a user's secret (the old `/mfa/setup` admin route is gone).
- **Uploaded files** (`backend/safe_files.py`): uploads are checked against an allow-list and, for PDF/images, by magic bytes (an HTML file labelled `image/png` is rejected). Downloads decide the type by sniffing the bytes, never from the stored value; only PDF and PNG/JPEG/GIF/WebP are shown inline, everything else is a forced download served as an opaque type with `nosniff`, a sandboxing CSP and a sanitized filename. Applies to client, supplier, purchase-invoice, OF and expense (charges) attachments, including rows stored before the fix.
- **Documents** (PDF/CSV): reportlab. The frontend fetches them with an `Authorization` header and opens a blob. `?token=` still works while `ALLOW_QUERY_TOKEN=1`.

### 2.3 Domains (`backend/routes/`)
| Domain | Modules |
|---|---|
| Production | `of/` (ordres de fabrication, operations, BOM, fiche, completion snapshots), `produits/`, `operateurs`, `operation_types`, `machines`, `maintenance`, `planification`, `qualite`, `shifts`, `mrp`, `atp`, `variants`, `operator_dashboard` |
| Sales (order to cash) | `devis`, `commandes-client`, `bl`, `ventes_stock`, `facture(s)`, `factures_bl`, `creances`, `creances_ext` (avoirs, retenues, remboursements), `encaissements`, `echeanciers`, `pricing`, `clients` |
| Purchasing | `achats/` (DA, BC, BR, FA), `demandes_prix`, `achats_finance`, `achats_list`, `fournisseurs`, `inventory(_procurement)`, `materiaux`, `warehouses` |
| Finance | `tresorerie`, `tresorerie_comptes`, `charges`, `paie`, `cloture`, `tva` |
| Platform | `auth_routes`, `authz`, `approvals`, `settings`, `notifications`, `dashboard`, `analytics`, `rapports`, `dossier`, `admin_backup` |

### 2.4 Data layer
- `q(db, sql, params, fetch_one)` reads; `exe()` writes and commits per statement and returns the **row count**; `exe_id()` inserts and returns the **new id**.
- Multi-step writes use `@atomic` or `with transaction(db):`. Inside a transaction every statement runs in a savepoint: a statement error rolls back only that statement unless it propagates, in which case everything rolls back.
- Document numbers (`PREFIX-YYYY-NNN`) come from `temp_numero()`: a transaction-scoped advisory lock keyed on a stable server-side hash, then the max over every numbered table plus one.
- Audit: `log_activity()` writes `audit_log` (who, when, what, old/new, reason) for ISO 9001 traceability. Soft-delete and cancellation cascades are explicit (`cancel_document`, `_cancel_of_cascade`).
- **Schema management**: the schema is defined only by `backend/migrations/NNNN_*.sql` (plain, idempotent PostgreSQL). `backend/migrate.py` applies the pending files in order, each in its own transaction, under a `pg_advisory_lock`, and records them in `schema_migrations`. The app calls it once at startup (`main.py::_apply_schema_migrations`). `0001_baseline.sql` is the schema as it existed before this change (DDL only); `0002` and `0003` hold the DDL that used to run on every startup or lazily inside routes. The route `_migrate()` / `_ensure_table()` helpers are now no-ops. `sql/` is historical: the old scripts live in `sql/legacy/`.

- **Silent errors** (`backend/safe.py`): an error ignored on purpose must leave a trace. Inside such an `except` block call `swallow()` (WARNING) or, for a failed audit-trail write, `swallow_audit()` (ERROR, "AUDIT ENTRY LOST"); the caller carries on as before, and the log names the module, function and line with the traceback. A place that keeps failing is logged once a minute with a count of the repeats (an audit loss is never throttled). `tests/test_silent_excepts.py` fails on any broad `except Exception: pass` that does not merely clean up a connection (rollback, close, savepoint, advisory unlock, unlink); narrow handlers (`except ValueError: pass` as a parse fallback) are allowed. There were 73 silent handlers; 35 around real work (14 of them audit-log writes, the notification queries, payroll lookups, the invoice amount in words) now log.
- **Writable columns** (`tests/test_update_columns.py`, `tests/update_columns_contract.json`): the 17 generic `PUT` routes build `UPDATE <table> SET col=%s ...` from the fields of a Pydantic model, never from the request's own keys (no model accepts extra keys), so a route can write exactly (model fields) AND (table columns). That set is frozen per route (148 columns); a model that gains a field fails the test and the change must be reviewed (`UPDATE_CONTRACT=1 pytest tests/test_update_columns.py`, then read the diff). The test also refuses any dynamic UPDATE that is not model-driven or listed with a reason (the two payroll ones use fixed column tuples), and protected columns (`id`, `numero`, `version`, `created_*`, `*_hash`, `mfa_secret`, `montant_paye`, ...) can never be writable through a generic update.

### 2.5 Core business flows
```mermaid
flowchart LR
  subgraph Sales
    DEV[Devis] --> CMD[Commande client] --> OF[Ordre de fabrication]
    CMD --> BL[Bon de livraison] --> FAC[Facture vente] --> PAY[Encaissement / échéancier]
    FAC --> CRE[Créances, avoirs, retenues]
  end
  subgraph Purchasing
    DA[Demande d'achat] --> BC[Bon de commande] --> BR[Bon de réception] --> FA[Facture d'achat] --> REG[Règlement]
    BR -->|stock +, WAC| STK[(Stock / mouvements)]
  end
  OF -->|consumes BOM| STK
  OF --> BL
  FAC & REG --> TRE[Trésorerie, clôture mensuelle]
```
Every OF is attached to a commande client (auto-created when absent) so each production run is traceable to a sales order.

## 3. Frontends

### 3.1 Legacy admin (`frontend/admin`)
Global-scope scripts loaded in order from `index.html` (`core.js` first), manual `?v=N` cache busting, pages registered in `window.pageLoaders` and opened with `navigate(page)`. `core.js` provides `api()` (fetch plus 15 s GET cache, Bearer token from `localStorage`, redirects on 401), `toast()`, modals, `escapeHtml` / `escapeJs`, and a `window.open` shim that turns tokenised document URLs into header-authenticated blob downloads. HTML is built with template strings, so all data goes through `escapeHtml` / `escapeJs` (see README conventions).

### 3.2 New admin (`frontend-v2`)
```
src/
  app/        Shell, Sidebar (favourites, recents, collapse), Topbar, Ctrl+K CommandPalette, nav model
  auth/       AuthProvider, LoginPage, RequireAuth
  components/ Drawer, Field, PageHeader, StatusBadge, data-table/, line-grid/ (spreadsheet-style document lines)
  features/   achats, bl, clients, commandes, creances, devis, factures, fournisseurs, pricing, production, stock
  lib/        api (typed fetch), queries (TanStack Query), autofill, options (SmartSelect filtering), totals, dates, theme + contrast (WCAG AA check)
  i18n/ styles/ pages/ (ComingSoon placeholders for modules not yet ported)
```
Principles: semantic colour tokens with tuned dark and light themes, one searchable combobox for every enumerable field, auto-fill wherever a value can be derived, pure logic in plain TS modules with unit tests. Built by `npm run build` into `frontend/app` and served by `backend/spa.py` at `/app` (hashed assets cached immutably, `index.html` never cached).

## 4. Deployment and operations
- **Render**: `buildCommand` installs Python deps and builds `frontend-v2`; `startCommand` is `uvicorn main:app --host 0.0.0.0 --port $PORT --timeout-keep-alive 200`. `render.yaml` sets `WEB_CONCURRENCY=2` (uvicorn reads it for `--workers`) with `DB_POOL_MAX=10`: two workers x 10 = the same 20 connections as the former single worker. Watch memory: every worker is a full copy of the app and PDF generation is the heavy part. To go back to one worker, unset `WEB_CONCURRENCY` (and set `DB_POOL_MAX=20`). The login limiter is database-backed, so more workers or instances no longer weaken it; other per-process state is listed in section 6, gap 7.
- **Releases** (`docs/RELEASES.md`): optional staging before production, `scripts/smoke.py` after each deploy, a one-click **Rollback** workflow (`.github/workflows/rollback.yml`), `backend/migration_lint.py` (every new migration states its rollback, none may break the previous release) and `backend/schema_diff.py` (live database vs what the migrations build).
- **Docker**: stage 1 `node:22` builds the SPA; stage 2 `python:3.11-slim` runs the API and copies `frontend/`, `frontend/app` and `sql/`.
- **Required env**: `DATABASE_URL`, `SECRET_KEY` (the app refuses to start without it). **Optional**: `ALLOWED_HOSTS`, `ALLOWED_ORIGINS`, `TRUSTED_PROXY_COUNT`, `ALLOW_QUERY_TOKEN`, Neo4j and SMTP settings.
- **Backups**: `backup_utils.py` (`pg_dump`), admin endpoints under `/api/admin/backups`, nightly script in `scripts/`.
- **Headers**: nosniff, frame deny, HSTS, referrer policy, permissions policy, and the Content-Security-Policy (next paragraph).
- **Content-Security-Policy** (`backend/csp.py`): the React app (`/app`) is served with a **strict, enforced** policy: scripts, styles, fonts, images, workers and connections from this origin only; no `'unsafe-inline'`, no `'unsafe-eval'`, no third-party host (`tests/test_csp.py` fails if one appears). Only the legacy `/admin` screens stay report-only (they still use inline handlers) and disappear with that UI. How it holds together, and what to keep doing:
  - **Fonts and colour tokens are built into the bundle** (`frontend-v2/src/fonts.ts` with the `@fontsource` packages, `virtual:sofem-tokens.css` from `vite.config.ts`). They used to come from Google Fonts and from a `<style>` injected at start-up. Self-hosting also keeps the fonts in the offline app (the service worker precaches `assets/`) and stops sending each visitor's address to Google. Never add a CDN, an inline `<style>`, an inline script or an event-handler attribute (`src/csp.test.ts` checks the source).
  - **One inline style is allowed, by nonce.** A modal dialog (Radix, via `react-remove-scroll`) injects one `<style>` for the page scroll lock; without it the page keeps scrolling behind an open dialog. `spa.py` stamps a fresh random value into `index.html` (`<meta name="csp-nonce">`) and into that response's `style-src 'self' 'nonce-…'`; `src/nonce.ts` (first import of `main.tsx`) hands it to the library as `__webpack_nonce__`. Any other inline style, including an injected one, is refused (tested in a real browser). Pages are `no-store`, so a nonce is never reused; the service worker caches a page together with its header, so the pair stays consistent offline.
  - **Violations are reported** to `POST /api/csp-report` (public by necessity, capped at 8 KB, always 204, logs only, one line per distinct violation per 10 minutes with query strings removed and control characters stripped): search the logs for `sofem-csp`. Browser extensions cause a little noise; a repeating one from our own origin is a regression.
  - **Prove it in a browser after any front-end change:** `npm run build`, start the backend, then `SOFEM_TOKEN=<admin token> npm run csp:probe` (`frontend-v2/scripts/csp-probe.mjs`) loads all 61 pages, opens the dialogs, drawers and menus, checks the scroll lock, fonts and tokens, and exits 1 on any violation. It found two things reading the code and a first, flawed probe had not.

## 5. Quality gates
| Gate | What it proves | Run |
|---|---|---|
| Unit tests | PIN not logged, rate limiter, default-deny auth, transaction/savepoint logic, SPA serving | `cd backend && pytest -q` |
| Integration check | 61 checks against a throwaway embedded PostgreSQL: auth, BC to BR with partial reception, forced mid-flow failures roll back, ids returned match the DB, real-browser login and all 55 pages with no JS errors or 5xx | `python backend/tests/integration_check.py` |
| XSS sweep | about 780 text fields made malicious over every page and modal: no injection, inline handlers still parse, nothing over-escaped (list and wrapped responses) | `python frontend/tests/xss_sweep.py` |
| frontend-v2 | Vitest unit and component tests, contrast scan | `npm test` in `frontend-v2` |
| CI | all of the above on every push (`.github/workflows/ci.yml`) | GitHub Actions |

## 6. Known gaps and risks
1. **Schema**: one source of truth (`backend/migrations/NNNN_*.sql`, applied by `backend/migrate.py` at startup, tracked in `schema_migrations`). Verified by replaying the migrations on a database built the old way (legacy SQL files, old startup DDL, real data): no row lost, nothing dropped, no column type changed, a second run is a no-op, and the app boots and serves 37 endpoints on it. Data-dependent steps (unique indexes, `SET NOT NULL`, type changes, FK constraints) are wrapped so one bad production row cannot block later migrations. Still open: no down-migrations, and `0001_baseline.sql` has not been diffed against the live Neon schema; compare `pg_dump --schema-only` of Neon with a database built from the migrations before relying on it.
2. **Silent SQL failures**: fixed. The analytics queries now use columns that exist, every swallowed error is logged with a traceback, and the integration run hits each analytics endpoint and fails on any logged SQL error. Cancellation audit rows (a 50-character column overflow) and `@log_delete` audit rows (a dict passed as the entity id) had also been lost silently; both fixed and covered by tests.
3. **Auth**: PIN-only login (4 digits) relies on rate limiting; JWT lives in `localStorage`, protected by an enforced CSP on `/app` (no inline scripts). Each request re-checks the account (active, current role), so deactivation applies within seconds; MFA-pending tokens are refused as sessions. `MFA_REQUIRED_ROLES` can force MFA for sensitive roles. Weak or published PINs are listed on the Users page.
4. **RBAC**: consolidated, see "Roles" in section 2.2 (one catalogue, two locks, no level-based permissions).
5. **Atomicity**: nearly every route that performs several writes is wrapped in `@atomic` / `transaction()`, with forced-failure tests proving all-or-nothing behaviour for the main ones. Remaining risk: handlers added later, so new multi-write routes must be wrapped (see README conventions).
6. **Structure**: large route modules mix SQL, business rules and PDF code (no service layer; Phase 4 of the roadmap). The two other items of this gap are closed: silent `except Exception: pass` blocks and the dynamic `UPDATE ... SET {fields}` routes (see "Silent errors" and "Writable columns" in section 2.4).
7. **Scale-out**: the login limiter is shared through PostgreSQL, so it is safe with several workers or instances. The 15 s GET cache is per browser (`_apiCache` in `frontend/admin/js/core.js`), not per server, so it needs no sharing. Reviewed and safe per process: idempotent DDL flags (`_BR_MIGRATED` in `routes/achats/br.py`, `_MIGRATED` in `routes/planification.py`), the lazily loaded OCR reader in `routes/tresorerie.py` (costs RAM per worker only), the `_TX_CONNECTIONS` set (per connection), the JWT key (required env, not random). Fixed for several workers: (a) `migrate.run_migrations` holds a session-level `pg_advisory_lock`, so concurrent boots apply each file once and the others wait (test: three concurrent runs in `tests/test_multiworker_hours.py`); the post-migration startup work (admin seed, OF to commande backfill) runs under a second advisory lock (`migrate.startup_lock`), one worker at a time, idempotent; (b) the pool is `ThreadedConnectionPool` (thread-safe), sized by `DB_POOL_MAX` (default 20) per process. Still per process, by design (documented, safe): the live-account cache of `auth.py` (`AUTH_LIVE_CHECK_TTL` s; a role / status / operator-link change now reaches every worker in about a second through the shared epoch, see "Account cache" in section 2.2; only changes made outside the app, e.g. by hand in SQL, wait for the cache to expire), the weak-PIN caches of `pin_policy.py`, the required-PIN cache of `password_policy.py`, the idle-ping timestamps of `database_postgres.py`. **Choosing WEB_CONCURRENCY**: connections used = `WEB_CONCURRENCY x DB_POOL_MAX` (+ 1 short-lived connection per worker at boot for migrations and locks) and must stay below the Neon limit (direct connection string; check the plan's `max_connections`, or use Neon's pooled endpoint for the app only and keep `DATABASE_URL` for migrations direct since the advisory lock is session-level). Example: limit 100, 4 workers -> `DB_POOL_MAX=20` (80); limit 50, 4 workers -> `DB_POOL_MAX=10`. Production runs 2 workers x `DB_POOL_MAX=10` (`render.yaml`); the code default without `WEB_CONCURRENCY` is one worker. A pool of 20 per worker is rarely needed: sync routes run in a 40-thread pool, so lower `DB_POOL_MAX` first and expect requests to wait up to `DB_POOL_WAIT_SECONDS` (then 503) when it is too low.
8. **Migration**: `/` and `/operator` redirect to `/app` (every module ported; office roles get a role-filtered menu). The legacy screens stay reachable at `/admin` and `/legacy-login` as a fallback.
