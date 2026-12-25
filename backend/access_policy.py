"""
SOFEM MES — Central access policy: who may call which API endpoint.

This is the single, reviewable answer to "what can role X reach?". It is enforced on
EVERY /api route (main.py adds `enforce` to each router) in addition to the guard written
on the route itself, so a request must pass BOTH locks:

    lock 1 (here)      : the role is allowed for this area of the application
    lock 2 (the route) : require_roles_decorator(...), require_admin, ownership checks...

Rules, read top to bottom, first match wins:
    (methods, pattern, roles)
      methods  "GET"     read
               "WRITE"   POST / PUT / PATCH / DELETE
               "*"       any method
      pattern  the route's path template, `*` matches anything ("/api/of/*" covers
               "/api/of/{of_id}/bom"). An exact template is matched exactly.
      roles    set of roles, or PUBLIC (no session), AUTHENTICATED (any valid session).
               ADMIN is allowed everywhere except PUBLIC/AUTHENTICATED (already allowed).

A route that matches no rule is REFUSED (fail closed) and the test suite fails
(tests/test_access_policy.py), so a new endpoint cannot ship without a decision.

The roles mirror the pages each role sees in the React app (frontend-v2/src/app/nav.ts
ROLE_PAGES); tests/test_access_policy.py checks the two stay consistent.
"""
from __future__ import annotations

import os
from fnmatch import fnmatchcase
from functools import lru_cache
from typing import Iterable

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

# ── Roles ───────────────────────────────────────────────────────────────
ADMIN = "ADMIN"
M = "MANAGER"
S = "SUPERVISOR"
C = "CHEF_ATELIER"
W = "WAREHOUSE_MANAGER"
Q = "QUALITY_MANAGER"
F = "FINANCE"
O = "OPERATOR"

ALL_ROLES = (ADMIN, M, S, C, W, Q, F, O)
OFFICE = frozenset({M, S, C, W, Q, F})           # every office role (not the shop floor)
EVERYONE = OFFICE | {O}
ADMIN_ONLY = frozenset()                          # ADMIN is implicit everywhere

PUBLIC = "PUBLIC"                                 # no session needed (login, SSO, health)
AUTHENTICATED = "AUTHENTICATED"                   # any valid session, whatever the role

# Areas (who works where). Kept small and named after the business, not the code.
SALES = frozenset({M, F})                         # quotes, orders, invoices, customers, pricing
FINANCE_DESK = frozenset({M, F})                  # receivables, treasury, payroll, VAT, closing
PRODUCTION = frozenset({M, S, C})                 # runs the shop floor
PRODUCTION_VIEW = frozenset({M, S, C, Q})         # sees the work orders (quality checks them)
PURCHASING = frozenset({M, W})                    # requests → RFQ → orders → receipts
PURCHASING_VIEW = frozenset({M, S, C, W, F})      # sees purchase documents (calendar, invoice matching)
STOCK = frozenset({M, S, C, W})                   # inventory, warehouses, availability
QUALITY = frozenset({M, S, Q})                    # controls and non-conformities
DELIVERY = frozenset({M, S, C, W, F})             # prepares delivery notes
DELIVERY_VIEW = DELIVERY | {Q}                    # quality reads them too
APPROVERS = frozenset({M, S, F})                  # the approvals page
EXPENSE_ENTRY = frozenset({M, S, C, W, F})        # declares an expense
LOOKUPS = OFFICE                                  # catalogue data used by forms (articles, materials…)
OPERATOR_FLOOR = frozenset({M, S, C, O})          # operator dashboards (owner check in the route)

R, WR, ANY = "GET", "WRITE", "*"

RULES: list[tuple[str, str, object]] = [
    # ── Platform ──────────────────────────────────────────────────────
    (R,   "/api/health", PUBLIC),
    (WR,  "/api/csp-report", PUBLIC),                  # browsers report CSP violations here (csp.py: capped, logs only)
    (WR,  "/api/auth/login", PUBLIC),
    (WR,  "/api/auth/password/setup", PUBLIC),
    (WR,  "/api/auth/logout", PUBLIC),                  # only clears the caller's own cookies
    (R,   "/api/auth/sso/*", PUBLIC),
    (R,   "/api/auth/roles", PUBLIC),
    (WR,  "/api/auth/mfa/setup/*", PUBLIC),            # signing in, role must enrol: a signed setup token instead of a session
    (R,   "/api/auth/me", AUTHENTICATED),
    (WR,  "/api/auth/langue", AUTHENTICATED),           # one's own language
    (ANY, "/api/auth/mfa/*", AUTHENTICATED),           # the user's own status / enrol / confirm / disable / backup codes
    (WR,  "/api/auth/password/change", AUTHENTICATED),
    (ANY, "/api/auth/*", ADMIN_ONLY),                     # users, MFA, audit log, PIN checks
    (R,   "/api/settings/session", AUTHENTICATED),          # inactivity sign-out delay only
    (R,   "/api/settings/flat", LOOKUPS),                 # company header for PDFs and forms
    (ANY, "/api/settings*", ADMIN_ONLY),
    (ANY, "/api/admin/*", ADMIN_ONLY),
    (R,   "/api/authz/approval-limits", {M}),
    (ANY, "/api/authz/*", ADMIN_ONLY),

    # ── Home, my day ──────────────────────────────────────────────────
    (R,   "/api/dashboard", OFFICE),
    (R,   "/api/dashboard/finance", FINANCE_DESK),
    (ANY, "/api/dashboard/operator/*", EVERYONE),         # own operator id only (scope_operator)
    (R,   "/api/approvals*", APPROVERS),
    (WR,  "/api/approvals/*", APPROVERS),
    (R,   "/api/notifications", OFFICE),                  # filtered per role in the route
    (R,   "/api/notifications/lues", OFFICE),             # own read state only (scoped to the caller)
    (WR,  "/api/notifications/lues", OFFICE),
    (WR,  "/api/notifications/activity", OFFICE),         # page views / prints (allow-listed actions)
    (ANY, "/api/notifications/activity*", {M}),           # the audit trail
    (WR,  "/api/shifts/start", EVERYONE),                 # own shift only
    (WR,  "/api/shifts/ping", EVERYONE),
    (WR,  "/api/shifts/end", EVERYONE),
    (WR,  "/api/shifts/*/end", {M, S}),                   # fixing a forgotten end of shift
    (R,   "/api/shifts/today", EVERYONE),
    (R,   "/api/shifts/history", EVERYONE),
    (R,   "/api/shifts/*", PRODUCTION),                   # attendance, discipline KPIs

    # ── Production ────────────────────────────────────────────────────
    (R,   "/api/of/late-count", PRODUCTION_VIEW),
    (R,   "/api/of/matieres-pretes", PRODUCTION_VIEW),
    (R,   "/api/of/operateurs-occupes", PRODUCTION),      # who is on a running operation: OF numbers only
    (R,   "/api/of", EVERYONE | {F}),                     # scoped per role; prices hidden from operators
    (R,   "/api/of/{of_id}", PRODUCTION_VIEW | {O, F}),
    ("PUT", "/api/of/{of_id}/operations/{op_id}", OPERATOR_FLOOR),   # operators: own operations only
    (R,   "/api/of/{of_id}/dossier", PRODUCTION_VIEW | {W, F}),
    (R,   "/api/of/{of_id}/plans*", OPERATOR_FLOOR),      # files chosen for the workshop, own orders only
    (R,   "/api/of/{of_id}/documents*", PRODUCTION_VIEW | {F}),
    ("PUT", "/api/of/{of_id}/documents/{doc_id}", {M, C}),     # which files the workshop sees
    (WR,  "/api/of/{of_id}/documents*", {M, C, F}),
    (WR,  "/api/of/{of_id}/prix-snapshot", {M, F}),
    (WR,  "/api/of/{of_id}/prix", {M, F}),
    (R,   "/api/of/*", PRODUCTION_VIEW),
    (WR,  "/api/of*", PRODUCTION),
    (R,   "/api/planning*", {M, S, C}),                   # supervisors read it on the calendar
    (WR,  "/api/planning*", {M, C}),
    (R,   "/api/machines/stats/*", {M, C}),
    (R,   "/api/machines/{mid}/operations", {M, C}),      # what waits for a broken-down machine
    (R,   "/api/machines*", {M, S, C, W, F}),             # monitor, expenses per machine
    ("DELETE", "/api/machines/{mid}", {M}),
    (WR,  "/api/machines*", {M, C}),
    (R,   "/api/maintenance*", {M, S, C}),
    (WR,  "/api/maintenance*", {M, C}),
    (R,   "/api/operateurs*", {M, S, C, Q, F}),
    (WR,  "/api/operateurs/{op_id}/create-user", {M}),    # creates a login account
    (WR,  "/api/operateurs/{op_id}", {M, C}),
    (WR,  "/api/operateurs", {M, C}),
    (R,   "/api/operation-types", {M, S, C}),
    (ANY, "/api/operation-types*", ADMIN_ONLY),
    (R,   "/api/rapports/*", {M, Q, F}),

    # ── Quality ───────────────────────────────────────────────────────
    (WR,  "/api/qualite/nc", EVERYONE),                   # anyone on the floor reports a defect
    (R,   "/api/qualite/controles", QUALITY | {C}),       # calendar
    (R,   "/api/qualite/nc/open-count", QUALITY),
    (ANY, "/api/qualite/*", QUALITY),

    # ── Stock ─────────────────────────────────────────────────────────
    (R,   "/api/inventory/procurement", {M, C, W, F}),
    (WR,  "/api/inventory/requisitions", {M, C, W}),
    (WR,  "/api/inventory/*", PURCHASING),
    (R,   "/api/inventory/*", STOCK),
    (R,   "/api/materiaux/{mat_id}/prix-historique", {M, W, F}),
    (R,   "/api/materiaux/mouvements", STOCK),
    (R,   "/api/materiaux", LOOKUPS),
    ("DELETE", "/api/materiaux/{mat_id}", {M}),
    (WR,  "/api/materiaux*", {M, W}),
    (WR,  "/api/warehouses/quants/transfer", {M, C, W}),
    (WR,  "/api/warehouses*", {M, W}),
    (R,   "/api/warehouses*", {M, C, W}),               # warehouses page: chief, warehouse manager
    (R,   "/api/atp/*", {M, C, W}),
    (R,   "/api/mrp/run", {M, C, W}),
    (WR,  "/api/mrp/*", {M, C, W}),
    (R,   "/api/produits/{pid}/prix-historique", {M, W, F}),
    (R,   "/api/produits/{pid}/prix/documents", {M}),        # customers and agreed prices
    (R,   "/api/produits/a-completer/count", {M}),           # menu badge: products to complete
    (R,   "/api/produits*", LOOKUPS),
    (WR,  "/api/produits*", {M}),
    (R,   "/api/variants/product/*", {M, S, C, W}),     # the OF form configures a product
    (R,   "/api/variants/*", {M, W}),                   # the variants catalogue page
    (WR,  "/api/variants/configure", {M, S, C, W}),       # computes a configuration (no write)
    (WR,  "/api/variants/*", {M}),

    # ── Purchasing ────────────────────────────────────────────────────
    (ANY, "/api/achats/br/{br_id}/litige", {M, W, F}),
    (R,   "/api/achats/retenues/{lid}/certificat", FINANCE_DESK),
    (ANY, "/api/achats/br-a-facturer", FINANCE_DESK),
    (ANY, "/api/achats/fa/from-brs", FINANCE_DESK),
    (ANY, "/api/achats/paiements*", FINANCE_DESK),
    (ANY, "/api/achats/effets*", FINANCE_DESK),
    (ANY, "/api/achats/retenues*", FINANCE_DESK),
    (ANY, "/api/achats/avoirs*", FINANCE_DESK),
    (ANY, "/api/achats/echeancier*", FINANCE_DESK),
    (ANY, "/api/achats/balance-fournisseurs", FINANCE_DESK),
    (ANY, "/api/fournisseurs/{fid}/situation", FINANCE_DESK),
    (ANY, "/api/fournisseurs/{fid}/releve", FINANCE_DESK),
    (ANY, "/api/achats/demandes-prix*", PURCHASING),
    (R,   "/api/achats/da", PURCHASING_VIEW),
    (R,   "/api/achats/da/*", PURCHASING_VIEW),
    (WR,  "/api/achats/da", {M, S, C, W}),                # a workshop asks for material
    (WR,  "/api/achats/da/bulk-approve", {M, S}),
    (WR,  "/api/achats/da/*", {M, C, W}),
    (R,   "/api/achats/bc", PURCHASING_VIEW),
    (R,   "/api/achats/bc/*", {M, W, F}),
    (WR,  "/api/achats/bc/{bc_id}/email", {M, W, F}),
    (WR,  "/api/achats/bc*", PURCHASING),
    (R,   "/api/achats/br", PURCHASING_VIEW),
    (R,   "/api/achats/br/*", {M, W, F}),
    (WR,  "/api/achats/br*", PURCHASING),
    (R,   "/api/achats/fa/{fa_id}/historique", FINANCE_DESK),   # booking/payment timeline
    (WR,  "/api/achats/fa/{fa_id}/files", {M, W, F}),
    (R,   "/api/achats/fa*", {M, W, F}),
    (WR,  "/api/achats/fa*", FINANCE_DESK),
    (R,   "/api/da", PURCHASING_VIEW),
    (R,   "/api/bc", PURCHASING_VIEW),
    (R,   "/api/br", PURCHASING_VIEW),
    (R,   "/api/fournisseurs", {M, W, F}),
    (R,   "/api/fournisseurs/*", {M, W, F}),
    (WR,  "/api/fournisseurs/{fid}/files*", PURCHASING),
    (WR,  "/api/fournisseurs*", PURCHASING),

    # ── Sales & delivery ──────────────────────────────────────────────
    (R,   "/api/clients/{cid}/situation", DELIVERY),      # credit check when delivering
    ("DELETE", "/api/clients/{cid}/files/{fid}", {M}),
    (R,   "/api/clients/{cid}/files/{fid}/download", SALES),
    ("DELETE", "/api/clients/{cid}", {M}),
    (R,   "/api/clients/choix", SALES | PRODUCTION),   # names only, for the work order form
    (ANY, "/api/clients*", SALES),
    (WR,  "/api/documents/pdf-bulk", OFFICE),            # merged PDF; the route re-checks the roles of each kind
    (R,   "/api/bl/stock/disponible", DELIVERY),
    (WR,  "/api/bl/{bl_id}/annuler-stock", SALES),
    (WR,  "/api/bl/{bl_id}/lignes/{ligne_id}/prix", SALES),
    (WR,  "/api/bl/{bl_id}/email", SALES),
    (R,   "/api/bl*", DELIVERY_VIEW),
    (WR,  "/api/bl*", DELIVERY),
    (ANY, "/api/pricing/*", SALES),
    # Flow bars: who reads the documents of the chain reads the chain (no more, no less).
    (R,   "/api/document-chain/achat/{kind}/{doc_id}", {M, W, F}),
    (R,   "/api/document-chain/{kind}/{doc_id}", SALES),
    (ANY, "/api/devis*", SALES),
    (ANY, "/api/commandes-client*", SALES),
    (ANY, "/api/facture/*", SALES),
    (ANY, "/api/factures*", SALES),
    (ANY, "/api/abandons*", SALES),
    (ANY, "/api/avoirs*", SALES),
    (ANY, "/api/retenues*", FINANCE_DESK),
    (ANY, "/api/remboursements*", FINANCE_DESK),
    (ANY, "/api/creances/*", FINANCE_DESK),
    (ANY, "/api/encaissements*", FINANCE_DESK),
    (ANY, "/api/echeanciers*", FINANCE_DESK),

    # ── Finance ───────────────────────────────────────────────────────
    (R,   "/api/charges/categories", EXPENSE_ENTRY),
    (WR,  "/api/charges", EXPENSE_ENTRY),
    (R,   "/api/charges", EXPENSE_ENTRY),
    (R,   "/api/charges/par-categorie", EXPENSE_ENTRY),
    (WR,  "/api/charges/{cid}/soumettre", EXPENSE_ENTRY),
    (R,   "/api/charges/recurrentes/*", FINANCE_DESK),
    (R,   "/api/charges/{cid}", EXPENSE_ENTRY),
    (R,   "/api/charges/{cid}/justificatif", EXPENSE_ENTRY),
    (ANY, "/api/charges*", FINANCE_DESK),
    (ANY, "/api/tresorerie/config", {M}),
    (ANY, "/api/tresorerie/test-email", {M}),
    (ANY, "/api/tresorerie/extract-scan", {M}),
    (ANY, "/api/tresorerie/activity", {M}),
    (ANY, "/api/tresorerie*", FINANCE_DESK),
    (R,   "/api/parametres-financiers*", FINANCE_DESK),     # rates, scales, SMIG, due dates, payroll accounts
    (WR,  "/api/parametres-financiers*", {F}),             # edit: ADMIN + FINANCE (open question 23); MANAGER reads
    (WR,  "/api/paie/attestations/{aid}/annuler", {M}),   # cancelling an issued attestation: ADMIN + MANAGER
    (ANY, "/api/paie/*", FINANCE_DESK),                    # payroll, payslips, livre de paie, transfer orders, attestations
    (ANY, "/api/cloture*", FINANCE_DESK),
    (ANY, "/api/tva/*", FINANCE_DESK),
    (WR,  "/api/efacture/certificat", ADMIN_ONLY),         # the signing certificate: administrators only
    (WR,  "/api/efacture/ttn", ADMIN_ONLY),                # the TTN connection (login, password): administrators only
    (WR,  "/api/efacture/ttn/tester", ADMIN_ONLY),
    (ANY, "/api/efacture*", FINANCE_DESK),
    (ANY, "/api/comptabilite/*", FINANCE_DESK),
    (ANY, "/api/immobilisations*", FINANCE_DESK),
    (WR,  "/api/effets/gabarits*", ADMIN_ONLY),            # cheque / bill print layouts
    (ANY, "/api/effets*", FINANCE_DESK),                   # printing cheques and bills, calibration

    # ── Document templates ────────────────────────────────────────────
    (R,   "/api/modeles-document*", SALES),                # the customer form picks one
    (ANY, "/api/modeles-document*", ADMIN_ONLY),
    (R,   "/api/analytics*", {M, Q, F}),

    # ── Data import (Paramètres › Import): each kind is further limited to its own roles ──
    (ANY, "/api/import/*", {M, F, W}),
]

_WRITE = {"POST", "PUT", "PATCH", "DELETE"}


def _method_matches(rule_method: str, method: str) -> bool:
    if rule_method == ANY:
        return True
    if rule_method == WR:
        return method in _WRITE
    return method == rule_method or (rule_method == R and method == "HEAD")


def _pattern_matches(pattern: str, path: str) -> bool:
    return fnmatchcase(path, pattern) if "*" in pattern else path == pattern


@lru_cache(maxsize=2048)
def rule_for(method: str, path: str):
    """The (index, roles) of the first rule covering this route, or None (= refused)."""
    for i, (m, pattern, roles) in enumerate(RULES):
        if _method_matches(m, method) and _pattern_matches(pattern, path):
            return i, roles
    return None


def allowed_roles(method: str, path: str) -> set[str]:
    """Roles lock 1 lets through for a route template ({"PUBLIC"} / {"AUTHENTICATED"} markers kept)."""
    hit = rule_for(method.upper(), path)
    if hit is None:
        return set()
    roles = hit[1]
    if roles in (PUBLIC, AUTHENTICATED):
        return {roles}
    return set(roles) | {ADMIN}


def is_allowed(role: str | None, method: str, path: str) -> bool:
    roles = allowed_roles(method, path)
    if PUBLIC in roles or AUTHENTICATED in roles:
        return True
    return bool(role) and role in roles


# ── Enforcement (FastAPI dependency added to every router in main.py) ─────
_bearer = HTTPBearer(auto_error=False)


def enforce(request: Request,
            credentials: HTTPAuthorizationCredentials = Depends(_bearer)) -> None:
    route = request.scope.get("route")
    path = getattr(route, "path", None) or request.url.path
    method = request.method.upper()
    roles = allowed_roles(method, path)
    if PUBLIC in roles:
        return
    token = credentials.credentials if credentials else None
    if not token and os.environ.get("ALLOW_QUERY_TOKEN", "1") == "1":
        token = request.query_params.get("token")      # legacy PDF links (see auth.get_pdf_user)
    if not token:
        raise HTTPException(401, "Non authentifié : connectez-vous", headers={"WWW-Authenticate": "Bearer"})
    from auth import decode_token
    user = decode_token(token)                          # 401 if expired / invalid / deactivated
    if AUTHENTICATED in roles:
        return
    if user.get("role") not in roles:
        raise HTTPException(403, "Accès refusé : cette fonction n'est pas ouverte à votre rôle")


GUARD = [Depends(enforce)]


# ── Ownership helpers (lock 2, data level) ─────────────────────────────
# Roles that supervise the shop floor and may look at any operator's screen.
FLOOR_SUPERVISORS = {ADMIN, M, S, C}


def scope_operator(user: dict, operateur_id) -> None:
    """Refuse when a user who does not supervise the floor asks for another operator's data."""
    role = (user or {}).get("role")
    if role in FLOOR_SUPERVISORS:
        return
    own = (user or {}).get("operateur_id")
    try:
        if own is not None and int(own) == int(operateur_id):
            return
    except (TypeError, ValueError):
        pass
    raise HTTPException(403, "Accès refusé : ce tableau de bord appartient à un autre opérateur")


def own_operator_path(request: Request,
                      credentials: HTTPAuthorizationCredentials = Depends(_bearer)) -> dict:
    """Dependency: the `{opId}` / `{operateur_id}` in the URL must be the caller's own operator,
    unless the caller supervises the floor. Returns the user."""
    if not credentials:
        raise HTTPException(401, "Non authentifié : connectez-vous")
    from auth import decode_token
    user = decode_token(credentials.credentials)
    op = request.path_params.get("opId", request.path_params.get("operateur_id"))
    scope_operator(user, op)
    return user


# Price / customer fields a shop-floor operator never needs on a work order.
OPERATOR_HIDDEN_FIELDS = (
    "produit_prix_actuel", "invoice_snapshot_prix", "produit_prix_snapshot", "prix_unitaire",
    "prix_vente_ht", "montant_ht", "montant_ttc", "cout_total", "cout_matieres", "cout_main_oeuvre",
    "client_mf", "client_nom", "client_id", "bl_numero", "bl_statut", "bl_id", "cost_summary",
    "marge", "prix_total",
)


def redact_for_role(rows, role: str | None, hidden: Iterable[str] = OPERATOR_HIDDEN_FIELDS):
    """Drop commercial fields from work-order rows for operators (list or single dict)."""
    if role != O:
        return rows
    hidden = set(hidden)

    def _clean(row):
        if isinstance(row, dict):
            return {k: v for k, v in row.items() if k not in hidden}
        return row
    if isinstance(rows, list):
        return [_clean(r) for r in rows]
    return _clean(rows)
