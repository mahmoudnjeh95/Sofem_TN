"""SOFEM MES v6.0 — Main Entry Point"""

import os, logging
import tn_time  # noqa: F401  — Tunisia time zone first, before any date is computed
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
# PostgreSQL 14 driver (Neon compatible)
from database_postgres import init_postgres as init_db
# ── OF module
from routes.of.of         import router as of_router
from routes.of.operations import router as of_ops_router
from routes.of.bom        import router as of_bom_router
from routes.of.fiche      import router as of_fiche_router

# ── Produits module
from routes.produits.produits import router as produits_router
from routes.produits.bom      import router as produits_bom_router

# ── Achats module
from routes.achats.da import router as da_router
from routes.achats.bc import router as bc_router
from routes.achats.br import router as br_router
from routes.achats.fa import router as fa_router

# ── Standalone routes
from routes.clients          import router as clients_router
from routes.operation_types  import router as op_types_router
from routes.settings          import router as settings_router
from routes.data_health       import router as data_health_router
from routes.admin_backup      import router as admin_backup_router
from routes.admin_jobs        import router as admin_jobs_router
from routes.mfa_routes        import router as mfa_router
from routes.facture      import router as facture_router
from routes.factures     import router as factures_router
from routes.creances     import router as creances_router
from routes.tva          import router as tva_router
from routes.efacture     import router as efacture_router
from routes.comptabilite import router as comptabilite_router
from routes.immobilisations import router as immobilisations_router
from routes.devis        import router as devis_router, router_cmd as commandes_client_router
from routes.document_chain import router as document_chain_router
from routes.operateurs   import router as operateurs_router
from routes.operator_dashboard import router as operator_dashboard_router
from routes.ventes_stock import router as ventes_stock_router
from routes.achats_finance import router as achats_finance_router
from routes.demandes_prix import router as demandes_prix_router
from routes.tresorerie_comptes import router as tresorerie_comptes_router
from routes.charges import router as charges_router
from routes.paie import router as paie_router
from routes.paie_documents import router as paie_documents_router
from routes.parametres_financiers import router as parametres_financiers_router
from routes.cloture import router as cloture_router
from routes.creances_ext import (router_avoirs as avoirs_router, router_retenues as retenues_router,
                                 router_remb as remboursements_router, router_misc as creances_ext_router)
from routes.prix_vente  import router as prix_vente_router
from routes.factures_bl  import router as factures_bl_router
from routes.modeles_document import router as modeles_document_router
from routes.import_donnees import router as import_donnees_router
from routes.effets       import router as effets_router
from routes.bl           import router as bl_router
from routes.pdf_bulk     import router as pdf_bulk_router
from routes.materiaux    import router as materiaux_router
from routes.achats_list  import router as achats_list_router
from routes.dashboard    import router as dashboard_router
from routes.rapports     import router as rapports_router
from routes.auth_routes  import router as auth_router
from routes.machines     import router as machines_router
from routes.maintenance  import router as maintenance_router
from routes.planification import router as planification_router
from routes.qualite      import router as qualite_router
from routes.fournisseurs import router as fournisseurs_router
from routes.inventory   import router as inventory_router
from routes.inventory_procurement import router as inventory_procurement_router
from routes.analytics    import router as analytics_router
from routes.analytics_studio import router as analytics_studio_router
from routes.shifts       import router as shifts_router
from routes.notifications import router as notifications_router
from routes.dossier      import router as dossier_router
from routes.tresorerie   import router as tresorerie_router
from routes.encaissements import router as encaissements_router
from routes.echeanciers   import router as echeanciers_router
from routes.authz         import router as authz_router
from routes.approvals     import router as approvals_router
from routes.warehouses    import router as warehouses_router
from routes.atp           import router as atp_router
from routes.mrp           import router as mrp_router
from routes.pricing       import router as pricing_router
from routes.variants      import router as variants_router

from request_context import setup_logging, RequestIdMiddleware, current_request_id  # noqa: E402
setup_logging()
logger = logging.getLogger("sofem-mes")

# ── Error monitoring (optional) ────────────────────────────
# Set SENTRY_DSN (free account at sentry.io) to receive an e-mail for every server error,
# with the stack trace. PINs, tokens and request bodies are not sent (send_default_pii=False).
if os.environ.get("SENTRY_DSN"):
    try:
        import sentry_sdk
        sentry_sdk.init(dsn=os.environ["SENTRY_DSN"], environment=os.environ.get("API_ENV", "development"),
                        send_default_pii=False, traces_sample_rate=0.0)
        logger.info("✅ Sentry error monitoring enabled")
    except Exception as _e:  # monitoring must never stop the app
        logger.warning(f"Sentry not started: {_e}")

BASE_DIR     = Path(__file__).parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

# ── CORS Configuration ─────────────────────────────────────
# Allow specific origins from environment or use defaults
ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", 
    "http://localhost:3000,http://localhost:5173,https://sofem-tn.onrender.com"
).split(",")

# Production does not publish the API map (/docs, /redoc, /openapi.json): it lists every
# endpoint and parameter. Set API_DOCS=1 to show it anyway (e.g. on a staging server).
_IS_PROD = os.environ.get("API_ENV", "").lower() == "production"
_SHOW_DOCS = os.environ.get("API_DOCS", "0" if _IS_PROD else "1") == "1"

app = FastAPI(title="SOFEM MES API v6.0", version="6.0.0",
              description="Manufacturing Execution System — SOFEM Sfax · SMARTMOVE",
              docs_url="/docs" if _SHOW_DOCS else None,
              redoc_url="/redoc" if _SHOW_DOCS else None,
              openapi_url="/openapi.json" if _SHOW_DOCS else None)

# ── Security Middleware ────────────────────────────────────
app.add_middleware(TrustedHostMiddleware, allowed_hosts=os.environ.get("ALLOWED_HOSTS", 
    "localhost,127.0.0.1,sofem-tn.onrender.com").split(","))

app.add_middleware(CORSMiddleware, 
                   allow_origins=ALLOWED_ORIGINS,
                   allow_credentials=True,
                   allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
                   allow_headers=["Content-Type", "Authorization", "Idempotency-Key", "If-Match", "X-CSRF-Token", "X-Session-Mode"],
                   expose_headers=["X-Total-Count", "X-Truncated", "Idempotent-Replay", "X-Request-ID"])

# Add security headers via custom middleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

from csp import REPORTING_ENDPOINTS, app_csp, register_report_route  # noqa: E402


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        path = request.url.path
        if path == "/app" or path.startswith("/app/"):
            # Strict and enforced (csp.py): same-origin only, no inline script or style, no third-party host.
            response.headers["Content-Security-Policy"] = app_csp(getattr(request.state, "csp_nonce", None))
            response.headers["Reporting-Endpoints"] = REPORTING_ENDPOINTS
            return response
        # Legacy screens (/admin) still use inline handlers: report-only there.
        response.headers["Content-Security-Policy-Report-Only"] = (
            "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; "
            "connect-src 'self'; frame-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'")
        return response

app.add_middleware(SecurityHeadersMiddleware)
register_report_route(app)           # POST /api/csp-report: where browsers report CSP violations (public, logs only)


# ── Idempotency-Key on POST /api/* (innermost: validation and gzip wrap it) ────────
from idempotency import IdempotencyMiddleware  # noqa: E402
app.add_middleware(IdempotencyMiddleware)

# Per-user rate limit + time limit on PDF / OCR / import / analytics / export endpoints.
from heavy_limits import HeavyLimitsMiddleware  # noqa: E402
app.add_middleware(HeavyLimitsMiddleware)

# ── Request Timeout Middleware (for OCR and heavy operations) ────────
import asyncio

class TimeoutMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        # Extend timeout for OCR endpoints
        if "/extract-scan" in request.url.path:
            try:
                # Give OCR 120 seconds to complete
                response = await asyncio.wait_for(call_next(request), timeout=120)
                return response
            except asyncio.TimeoutError:
                logger.error(f"❌ Request timeout for {request.url.path}")
                return JSONResponse(
                    status_code=504,
                    content={"detail": "Traitement trop long. Veuillez réessayer avec un fichier plus petit (max 5MB)."}
                )
        else:
            response = await call_next(request)
            return response

app.add_middleware(TimeoutMiddleware)

# Reject JSON bodies holding NaN / Infinity before any route stores them.
from validation import RejectNonFiniteJSON  # noqa: E402
app.add_middleware(RejectNonFiniteJSON)


# Slow-request log + Server-Timing header: shows the real hot spots instead of guesses.
import time as _time

_SLOW_MS = float(os.environ.get("SLOW_REQUEST_MS", "1000") or 1000)

class TimingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        t0 = _time.perf_counter()
        response = await call_next(request)
        ms = (_time.perf_counter() - t0) * 1000
        response.headers["Server-Timing"] = f"app;dur={ms:.0f}"
        if ms >= _SLOW_MS and request.url.path.startswith("/api/"):
            logger.warning("SLOW %s %s -> %s in %.0f ms", request.method, request.url.path, response.status_code, ms)
        return response

app.add_middleware(TimingMiddleware)

# Compress JSON / HTML / JS above 1 KB. Added last = outermost, so it wraps every response.
from starlette.middleware.gzip import GZipMiddleware  # noqa: E402
from session_cookie import SessionCookieMiddleware  # noqa: E402
app.add_middleware(SessionCookieMiddleware)   # outside Idempotency/limits: they read the Authorization header it restores from the cookie
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=5)

# Request id: outermost, so every response (gzip included) carries X-Request-ID and every log line has it.
app.add_middleware(RequestIdMiddleware)


# ── Global error handler — consistent JSON responses ───────
from fastapi import Request as FARequest
from fastapi.exceptions import RequestValidationError
from fastapi.encoders import jsonable_encoder
from starlette.exceptions import HTTPException as StarletteHTTPException

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: FARequest, exc: StarletteHTTPException):
    status, detail, headers = exc.status_code, exc.detail, getattr(exc, "headers", None)
    # FastAPI's HTTPBearer answers 403 "Not authenticated" when no token is sent: that is a 401.
    if status == 403 and detail == "Not authenticated":
        status, detail, headers = 401, "Non authentifié : connectez-vous", {"WWW-Authenticate": "Bearer"}
    content = {"ok": False, "error": detail, "detail": detail, "code": f"HTTP_{status}"}
    if status >= 500:
        content["request_id"] = current_request_id()
    return JSONResponse(status_code=status, content=content, headers=headers)


# Field-validation messages in French (pydantic writes them in English).
_PYDANTIC_FR = {
    "missing": "champ obligatoire",
    "greater_than_equal": "doit être supérieur ou égal à {ge}",
    "greater_than": "doit être supérieur à {gt}",
    "less_than_equal": "doit être inférieur ou égal à {le}",
    "less_than": "doit être inférieur à {lt}",
    "finite_number": "nombre invalide",
    "float_parsing": "nombre attendu",
    "float_type": "nombre attendu",
    "int_parsing": "nombre entier attendu",
    "int_type": "nombre entier attendu",
    "int_from_float": "nombre entier attendu",
    "bool_parsing": "oui / non attendu",
    "bool_type": "oui / non attendu",
    "string_type": "texte attendu",
    "string_too_long": "texte trop long ({max_length} caractères max)",
    "string_too_short": "texte trop court",
    "date_parsing": "date invalide (format AAAA-MM-JJ)",
    "date_from_datetime_parsing": "date invalide (format AAAA-MM-JJ)",
    "date_type": "date invalide (format AAAA-MM-JJ)",
    "datetime_parsing": "date et heure invalides",
    "list_type": "liste attendue",
    "dict_type": "objet attendu",
    "model_type": "objet attendu",
    "literal_error": "valeur non autorisée",
    "enum": "valeur non autorisée",
    "json_invalid": "JSON invalide",
}


def _fr_validation_message(err: dict) -> str:
    kind = err.get("type") or ""
    if kind == "value_error":           # our own validators already speak French
        return str(err.get("msg") or "").replace("Value error, ", "")
    tpl = _PYDANTIC_FR.get(kind)
    if tpl:
        try:
            return tpl.format(**(err.get("ctx") or {}))
        except (KeyError, IndexError, ValueError):
            return tpl
    return str(err.get("msg") or "valeur invalide")

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: FARequest, exc: RequestValidationError):
    parts = []
    for err in exc.errors()[:3]:
        field = next((str(x) for x in reversed(err.get("loc") or ()) if not isinstance(x, int) and x != "body"), "")
        field = field.replace("_", " ")
        msg = _fr_validation_message(err)
        parts.append(f"{field} : {msg}" if field else msg)
    readable = "Données invalides — " + " ; ".join(parts) if parts else "Données invalides"
    return JSONResponse(
        status_code=422,
        content={"ok": False, "error": readable, "detail": readable,
                 "code": "VALIDATION_ERROR", "details": jsonable_encoder(exc.errors())}
    )

def _db_error_response(status: int, message: str, code: str):
    return JSONResponse(status_code=status,
                        content={"ok": False, "error": message, "detail": message, "code": code})


import psycopg2 as _pg  # noqa: E402
from psycopg2 import errors as _pgerr  # noqa: E402


@app.exception_handler(_pg.DataError)
async def db_data_error_handler(request: FARequest, exc: Exception):
    """Bad user input reaching the database (invalid date, too long text, numeric
    overflow...) is a 400, not a 500."""
    logger.warning(f"Rejected invalid data on {request.url.path}: {str(exc).splitlines()[0]}")
    if isinstance(exc, _pgerr.StringDataRightTruncation):
        msg = "Texte trop long pour ce champ"
    elif isinstance(exc, (_pgerr.InvalidDatetimeFormat, _pgerr.DatetimeFieldOverflow)):
        msg = "Date invalide"
    elif isinstance(exc, _pgerr.NumericValueOutOfRange):
        msg = "Nombre trop grand"
    else:
        msg = "Valeur invalide"
    return _db_error_response(400, msg, "INVALID_DATA")


@app.exception_handler(_pgerr.LockNotAvailable)
async def db_lock_timeout_handler(request: FARequest, exc: Exception):
    """A document-number lock stayed taken past NUMBERING_LOCK_TIMEOUT: ask the user to try again."""
    logger.error(f"Lock wait timed out on {request.url.path}: {str(exc).splitlines()[0]}")
    return JSONResponse(status_code=503, headers={"Retry-After": "2"},
                        content={"ok": False, "error": "Numérotation occupée : une autre opération est en cours, réessayez dans un instant",
                                 "detail": "Numérotation occupée : une autre opération est en cours, réessayez dans un instant",
                                 "code": "NUMBERING_BUSY"})


@app.exception_handler(_pgerr.DeadlockDetected)
async def db_deadlock_handler(request: FARequest, exc: Exception):
    """PostgreSQL broke a deadlock by cancelling this transaction: nothing was saved, trying again is safe."""
    logger.error(f"Deadlock on {request.url.path}: {str(exc).splitlines()[0]}")
    return JSONResponse(status_code=503, headers={"Retry-After": "1"},
                        content={"ok": False, "error": "Conflit momentané avec une autre opération : rien n'a été enregistré, réessayez",
                                 "detail": "Conflit momentané avec une autre opération : rien n'a été enregistré, réessayez",
                                 "code": "DEADLOCK_RETRY"})


@app.exception_handler(_pgerr.QueryCanceled)
async def db_query_canceled_handler(request: FARequest, exc: Exception):
    """The database cut a query that ran past its statement_timeout (heavy analytics)."""
    logger.error(f"Query cancelled on {request.url.path}: {str(exc).splitlines()[0]}")
    return _db_error_response(504, "Requête trop longue : réduisez la période ou le volume, ou réessayez.",
                              "QUERY_TIMEOUT")


@app.exception_handler(_pg.IntegrityError)
async def db_integrity_error_handler(request: FARequest, exc: Exception):
    logger.warning(f"Integrity error on {request.url.path}: {str(exc).splitlines()[0]}")
    if isinstance(exc, _pgerr.ForeignKeyViolation):
        return _db_error_response(400, "Référence introuvable (élément lié inexistant ou supprimé)", "INVALID_REFERENCE")
    if isinstance(exc, _pgerr.UniqueViolation):
        return _db_error_response(409, "Cette valeur existe déjà", "DUPLICATE")
    if isinstance(exc, _pgerr.NotNullViolation):
        return _db_error_response(400, "Champ obligatoire manquant", "MISSING_FIELD")
    return _db_error_response(400, "Données incohérentes", "INTEGRITY_ERROR")


@app.exception_handler(Exception)
async def generic_exception_handler(request: FARequest, exc: Exception):
    logger.error(f"Unhandled exception on {request.url.path}: {exc}", exc_info=True)
    rid = current_request_id()
    # This handler runs outside the user middlewares (Starlette's ServerErrorMiddleware), so it adds the header itself.
    return JSONResponse(
        status_code=500,
        content={"ok": False, "error": "Erreur interne du serveur", "detail": "Erreur interne du serveur",
                 "code": "INTERNAL_ERROR", "request_id": rid},
        headers={"X-Request-ID": rid},
    )


@app.on_event("startup")
def startup():
    init_db()
    _apply_schema_migrations()
    import jobs
    jobs.start_worker()                      # background jobs (e-mail ...); JOBS_WORKER=off disables
    logger.info(f"✅ Frontend: {FRONTEND_DIR}")


@app.on_event("shutdown")
def shutdown():
    import jobs
    jobs.stop_worker()


def _apply_schema_migrations():
    """Apply pending backend/migrations/*.sql (see backend/migrate.py), then the
    one-time OF -> commande backfill. A failing migration is rolled back, logged,
    and retried on the next start; the app still starts."""
    from migrate import run_migrations
    try:
        run_migrations(os.environ["DATABASE_URL"])
    except Exception:
        logger.exception("❌ Schema migration failed; the schema stays as it is until the SQL is fixed")
    # Connections opened before the migrations keep the old session settings (time zone):
    # start the pool afresh so every connection picks up the database defaults.
    try:
        import database_postgres as _dbp
        if _dbp.connection_pool is not None:
            _dbp.connection_pool.closeall()
            _dbp.connection_pool = None
            init_db()
    except Exception:
        logger.exception("Pool restart after migrations failed")
    from migrate import startup_lock
    try:
        # Several workers boot together: seed + backfill run one worker at a time.
        with startup_lock(os.environ["DATABASE_URL"]):
            _seed_and_backfill()
    except Exception:
        logger.exception("Startup seed/backfill lock failed; running without it")
        _seed_and_backfill()


def _seed_and_backfill():
    from database import get_db, q, exe
    db = next(get_db())
    try:
        from password_policy import seed_admin
        seed_admin(db, q, exe, logger)
    except Exception as e:
        logger.exception("Seeding the admin account failed")
        import password_policy as _pp
        # First line only: the DB error's DETAIL line can quote the row being written.
        _pp.LAST_SEED["outcome"] = f"failed: {type(e).__name__}: {str(e).splitlines()[0][:200] if str(e) else ''}"
        try:
            db.rollback()
        except Exception:
            pass
    try:
        import mfa
        mfa.upgrade_legacy(db)               # seal clear-text MFA secrets / hash clear-text backup codes (idempotent)
    except Exception:
        logger.exception("MFA secret upgrade failed")
        try:
            db.rollback()
        except Exception:
            pass
    _backfill_of_commandes(db)


def _backfill_of_commandes(db):
    """One-time, idempotent: ensure every existing OF is attached to a sales
    order so it appears in Commandes Client with a derived status. Only touches
    OFs that have no commande_id yet, so re-running is a no-op."""
    from database import q
    try:
        rows = q(db, "SELECT id FROM ordres_fabrication WHERE commande_id IS NULL AND statut <> 'CANCELLED' ORDER BY id") or []
    except Exception as e:
        logger.warning(f"OF→Commande backfill query failed: {e}")
        return
    if not rows:
        return
    from routes.devis import create_commande_from_of
    n = 0
    for r in rows:
        try:
            if create_commande_from_of(db, r["id"]):
                n += 1
        except Exception as e:
            logger.warning(f"Backfill commande for OF {r['id']} failed: {e}")
    if n:
        logger.info(f"✅ Backfilled {n} commande(s) for existing OFs")

# ── Register all routers ──────────────────────────────────
# Every /api route passes the central access policy (access_policy.py: who may call what)
# on top of its own role guard. A route the policy does not cover is refused.
from access_policy import GUARD as POLICY_GUARD  # noqa: E402
app.include_router(auth_router, dependencies=POLICY_GUARD)
app.include_router(dashboard_router, dependencies=POLICY_GUARD)

# OF module
app.include_router(of_router, dependencies=POLICY_GUARD)
app.include_router(of_ops_router, dependencies=POLICY_GUARD)
app.include_router(of_bom_router, dependencies=POLICY_GUARD)
app.include_router(of_fiche_router, dependencies=POLICY_GUARD)

# Produits module
app.include_router(produits_router, dependencies=POLICY_GUARD)
app.include_router(produits_bom_router, dependencies=POLICY_GUARD)

# Achats module
app.include_router(achats_finance_router, dependencies=POLICY_GUARD)
app.include_router(demandes_prix_router, dependencies=POLICY_GUARD)
app.include_router(da_router, dependencies=POLICY_GUARD)
app.include_router(bc_router, dependencies=POLICY_GUARD)
app.include_router(br_router, dependencies=POLICY_GUARD)
app.include_router(fa_router, dependencies=POLICY_GUARD)

# Standalone
app.include_router(clients_router, dependencies=POLICY_GUARD)
app.include_router(op_types_router, dependencies=POLICY_GUARD)
app.include_router(settings_router, dependencies=POLICY_GUARD)
app.include_router(data_health_router, dependencies=POLICY_GUARD)
app.include_router(admin_backup_router, dependencies=POLICY_GUARD)
app.include_router(admin_jobs_router, dependencies=POLICY_GUARD)
app.include_router(mfa_router, dependencies=POLICY_GUARD)
app.include_router(facture_router, dependencies=POLICY_GUARD)
# Before factures_router / bl_router: their "/{id}" routes would catch these paths
app.include_router(factures_bl_router, dependencies=POLICY_GUARD)
app.include_router(prix_vente_router, dependencies=POLICY_GUARD)
app.include_router(creances_ext_router, dependencies=POLICY_GUARD)
app.include_router(avoirs_router, dependencies=POLICY_GUARD)
app.include_router(retenues_router, dependencies=POLICY_GUARD)
app.include_router(remboursements_router, dependencies=POLICY_GUARD)
app.include_router(ventes_stock_router, dependencies=POLICY_GUARD)
app.include_router(factures_router, dependencies=POLICY_GUARD)
app.include_router(creances_router, dependencies=POLICY_GUARD)
app.include_router(tva_router, dependencies=POLICY_GUARD)
app.include_router(efacture_router, dependencies=POLICY_GUARD)
app.include_router(comptabilite_router, dependencies=POLICY_GUARD)
app.include_router(immobilisations_router, dependencies=POLICY_GUARD)
app.include_router(devis_router, dependencies=POLICY_GUARD)
app.include_router(commandes_client_router, dependencies=POLICY_GUARD)
app.include_router(document_chain_router, dependencies=POLICY_GUARD)
app.include_router(operateurs_router, dependencies=POLICY_GUARD)
app.include_router(operator_dashboard_router, dependencies=POLICY_GUARD)
app.include_router(bl_router, dependencies=POLICY_GUARD)
app.include_router(pdf_bulk_router, dependencies=POLICY_GUARD)
app.include_router(materiaux_router, dependencies=POLICY_GUARD)
app.include_router(achats_list_router, dependencies=POLICY_GUARD)
app.include_router(rapports_router, dependencies=POLICY_GUARD)
app.include_router(machines_router, dependencies=POLICY_GUARD)
app.include_router(maintenance_router, dependencies=POLICY_GUARD)
app.include_router(planification_router, dependencies=POLICY_GUARD)
app.include_router(qualite_router, dependencies=POLICY_GUARD)
app.include_router(fournisseurs_router, dependencies=POLICY_GUARD)
app.include_router(inventory_router, dependencies=POLICY_GUARD)
app.include_router(inventory_procurement_router, dependencies=POLICY_GUARD)
app.include_router(analytics_router, dependencies=POLICY_GUARD)
app.include_router(analytics_studio_router, dependencies=POLICY_GUARD)
app.include_router(shifts_router, dependencies=POLICY_GUARD)
app.include_router(notifications_router, dependencies=POLICY_GUARD)
app.include_router(dossier_router, dependencies=POLICY_GUARD)
app.include_router(tresorerie_comptes_router, dependencies=POLICY_GUARD)
app.include_router(charges_router, dependencies=POLICY_GUARD)
app.include_router(paie_router, dependencies=POLICY_GUARD)
app.include_router(paie_documents_router, dependencies=POLICY_GUARD)
app.include_router(parametres_financiers_router, dependencies=POLICY_GUARD)
app.include_router(cloture_router, dependencies=POLICY_GUARD)
app.include_router(tresorerie_router, dependencies=POLICY_GUARD)
app.include_router(encaissements_router, dependencies=POLICY_GUARD)
app.include_router(echeanciers_router, dependencies=POLICY_GUARD)
app.include_router(authz_router, dependencies=POLICY_GUARD)
app.include_router(approvals_router, dependencies=POLICY_GUARD)
app.include_router(warehouses_router, dependencies=POLICY_GUARD)
app.include_router(atp_router, dependencies=POLICY_GUARD)
app.include_router(mrp_router, dependencies=POLICY_GUARD)
app.include_router(pricing_router, dependencies=POLICY_GUARD)
app.include_router(variants_router, dependencies=POLICY_GUARD)
app.include_router(modeles_document_router, dependencies=POLICY_GUARD)
app.include_router(import_donnees_router, dependencies=POLICY_GUARD)
app.include_router(effets_router, dependencies=POLICY_GUARD)

# ── Health ───────────────────────────────────────────────
# Git commit this process runs (Render sets RENDER_GIT_COMMIT). The CI deploy job polls it
# to confirm that the merged code is really live. Public repository: the hash is not a secret.
DEPLOYED_COMMIT = os.environ.get("RENDER_GIT_COMMIT", "")

@app.get("/api/health")
def health():
    """Liveness + database check, for uptime monitors (UptimeRobot, Better Stack...).
    Answers 503 when the database cannot be reached, so the monitor alerts."""
    try:
        import database_postgres as _dbp
        if _dbp.connection_pool is None:
            init_db()
        # getconn_waiting already discards connections Neon dropped while idle; one more try covers
        # a connection that dies between that check and this query.
        for attempt in (1, 2):
            conn = _dbp.getconn_waiting(timeout=5)
            try:
                cur = conn.cursor()
                cur.execute("SELECT 1")
                cur.fetchone()
                conn.rollback()
                _dbp.release(conn)
                break
            except (_pg.OperationalError, _pg.InterfaceError):
                _dbp.release(conn, discard=True)
                if attempt == 2:
                    raise
            except Exception:
                _dbp.release(conn)
                raise
    except Exception as e:
        logger.error(f"Health check: database unreachable: {e}")
        return JSONResponse(status_code=503, content={"status": "degraded", "database": "unreachable", "version": "6.0.0", "commit": DEPLOYED_COMMIT})
    # What startup did with the "admin" account (created / kept / no-secret / failed: ...); never a secret.
    from password_policy import LAST_SEED
    return {"status": "ok", "database": "ok", "version": "6.0.0", "commit": DEPLOYED_COMMIT, "admin_seed": LAST_SEED["outcome"]}

# ── Frontend ─────────────────────────────────────────────
# Never cache the SPA shells: the HTML references versioned (?v=N) JS/CSS, so the
# HTML itself must always be revalidated, otherwise a stale cached index.html can
# point at old assets (or miss new nav/scripts) after a deploy.
_HTML_NO_CACHE = {
    "Cache-Control": "no-cache, no-store, must-revalidate",
    "Pragma": "no-cache",
    "Expires": "0",
}

@app.get("/admin",    include_in_schema=False)
@app.get("/admin/",   include_in_schema=False)
@app.head("/admin",   include_in_schema=False)
@app.head("/admin/",  include_in_schema=False)
def admin():
    return FileResponse(str(FRONTEND_DIR / "admin" / "index.html"), headers=_HTML_NO_CACHE)

# One user interface for the client: the React app at /app (it routes shop-floor roles to
# its own operator page). The legacy screens stay reachable by typing /admin (fallback
# during the first weeks) and the legacy login page at /legacy-login (SSO button).
from fastapi.responses import RedirectResponse  # noqa: E402

@app.get("/operator",  include_in_schema=False)
@app.get("/operator/", include_in_schema=False)
def operator():
    return RedirectResponse("/app/operator", status_code=302)

@app.get("/legacy-operator", include_in_schema=False)
def legacy_operator():
    return FileResponse(str(FRONTEND_DIR / "operator" / "index.html"), headers=_HTML_NO_CACHE)

@app.get("/", include_in_schema=False)
@app.head("/", include_in_schema=False)
def root():
    return RedirectResponse("/app/", status_code=302)

@app.get("/legacy-login", include_in_schema=False)
def legacy_login():
    return FileResponse(str(FRONTEND_DIR / "index.html"), headers=_HTML_NO_CACHE)

assets_dir = FRONTEND_DIR / "assets"
if assets_dir.exists():
    app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

# Serve admin JS files
admin_js = FRONTEND_DIR / "admin" / "js"
if admin_js.exists():
    app.mount("/admin/js", StaticFiles(directory=str(admin_js)), name="admin-js")
    app.mount("/js",       StaticFiles(directory=str(admin_js)), name="js-root")

# Serve admin CSS
admin_css = FRONTEND_DIR / "admin" / "css"
if admin_css.exists():
    app.mount("/admin/css", StaticFiles(directory=str(admin_css)), name="admin-css")
    app.mount("/css",       StaticFiles(directory=str(admin_css)), name="css-root")

# Serve page fragments (analytics, modals)
admin_pages = FRONTEND_DIR / "admin" / "pages"
if admin_pages.exists():
    app.mount("/admin/pages", StaticFiles(directory=str(admin_pages)), name="admin-pages")

# Serve frontend images
images_dir = FRONTEND_DIR / "images"
if images_dir.exists():
    app.mount("/images", StaticFiles(directory=str(images_dir)), name="images")

# New React frontend (frontend-v2 builds to frontend/app) — served at /app with SPA fallback
from spa import register_spa
register_spa(app, FRONTEND_DIR / "app")
