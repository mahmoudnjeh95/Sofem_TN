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
| Database | PostgreSQL 14 on Neon, psycopg2 `SimpleConnectionPool(1..20)` | `backend/database_postgres.py`, `backend/migrations/` (schema), `backend/migrate.py` (runner) |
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
  routes/              one module per domain (see 2.3)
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
- **Brute-force protection**: per-IP (12) and per-account (8) lockouts over 10 minutes, returning 429 with `Retry-After`; a global counter only adds a delay. Failures are rows in the `login_failures` table, so every worker and instance counts against the same budget (see `migrations_pending/login_failures.sql`). If the database call fails, that call falls back to per-process counters, so an outage never locks everyone out. Client IP comes from the trusted-proxy hop of `X-Forwarded-For` (`TRUSTED_PROXY_COUNT`, default 1).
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
- **Render**: `buildCommand` installs Python deps and builds `frontend-v2`; `startCommand` is `uvicorn main:app --host 0.0.0.0 --port $PORT --timeout-keep-alive 200`. Single worker by default (`uvicorn` reads `WEB_CONCURRENCY` for more). The login limiter is database-backed, so more workers or instances no longer weaken it; other per-process state is listed in section 6, gap 7.
- **Docker**: stage 1 `node:22` builds the SPA; stage 2 `python:3.11-slim` runs the API and copies `frontend/`, `frontend/app` and `sql/`.
- **Required env**: `DATABASE_URL`, `SECRET_KEY` (the app refuses to start without it). **Optional**: `ALLOWED_HOSTS`, `ALLOWED_ORIGINS`, `TRUSTED_PROXY_COUNT`, `ALLOW_QUERY_TOKEN`, Neo4j and SMTP settings.
- **Backups**: `backup_utils.py` (`pg_dump`), admin endpoints under `/api/admin/backups`, nightly script in `scripts/`.
- **Headers**: nosniff, frame deny, HSTS, referrer policy, `Content-Security-Policy-Report-Only` (enforce once the legacy inline handlers are gone).

## 5. Quality gates
| Gate | What it proves | Run |
|---|---|---|
| Unit tests | PIN not logged, rate limiter, default-deny auth, transaction/savepoint logic, SPA serving | `cd backend && pytest -q` |
| Integration check | 61 checks against a throwaway embedded PostgreSQL: auth, BC to BR with partial reception, forced mid-flow failures roll back, ids returned match the DB, real-browser login and all 55 pages with no JS errors or 5xx | `python backend/tests/integration_check.py` |
| XSS sweep | about 780 text fields made malicious over every page and modal: no injection, inline handlers still parse, nothing over-escaped (list and wrapped responses) | `python frontend/tests/xss_sweep.py` |
| frontend-v2 | Vitest unit and component tests, contrast scan | `npm test` in `frontend-v2` |
| CI | all of the above on every push (`.github/workflows/ci.yml`) | GitHub Actions |

## 6. Known gaps and risks
1. **Schema**: one source of truth now (`backend/migrations`, applied by `backend/migrate.py`, tracked in `schema_migrations`). Still open: migrations are hand-written SQL with no down-migrations, and `0001_baseline.sql` was assembled from the old scripts, so it has not been diffed against the live Neon schema. Before relying on it, compare `pg_dump --schema-only` of Neon with a database built from the migrations. Alembic would add autogeneration, but is not needed for now.
2. **Silent SQL failures**: a few analytics queries use columns missing from the repo SQL (`nc.created_at`, `p.actif`, `oo.updated_at`, `op.updated_at`) and return empty results instead of failing. Verify against Neon.
3. **Auth**: PIN-only login (4 digits) relies on rate limiting; JWT lives in `localStorage` (cookie plus CSP would be stronger); no refresh or revocation.
4. **RBAC**: three overlapping role models.
5. **Atomicity**: about 14 write routes plus several deletes and updates are wrapped in `@atomic`; others (parts of OF update, completion, some finance flows) still commit per statement or use their own commits.
6. **Structure**: large route modules mix SQL, business rules and PDF code (no service layer); about 30 `except: pass` blocks; dynamic `UPDATE ... SET {fields}` in about 10 routes needs a column whitelist.
7. **Scale-out**: the login limiter is shared through PostgreSQL, so it is safe with several workers or instances. The 15 s GET cache is per browser (`_apiCache` in `frontend/admin/js/core.js`), not per server, so it needs no sharing. Reviewed and safe per process: idempotent DDL flags (`_BR_MIGRATED` in `routes/achats/br.py`, `_MIGRATED` in `routes/planification.py`), the lazily loaded OCR reader in `routes/tresorerie.py` (costs RAM per worker only), the `_TX_CONNECTIONS` set (per connection), the JWT key (required env, not random). Still open before scaling out: `_run_column_migrations()` runs `ALTER`/`CREATE` in every worker at startup, so concurrent boots can race and fail; `SimpleConnectionPool` is not thread-safe (`ThreadedConnectionPool` is the fix); the 20-connection pool is per process, so keep workers x 20 under the database connection limit.
8. **Migration**: `/admin` and `/app` coexist; `/app` still shows ComingSoon pages for unported modules.
