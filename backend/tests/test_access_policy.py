"""Role-based access: every role sees only what is for it.

Four layers of checks:
  1. The central policy (access_policy.py) is complete, coherent and fail-closed.
  2. The REAL application is probed: every endpoint × every role. The result must equal the
     reviewed contract (access_contract.json) and respect hard invariants (operator allow-list,
     admin-only endpoints, finance walls…).
  3. The React menu (nav.ts ROLE_PAGES) and the backend agree: a page a role sees works for it,
     a page it does not see is closed to it.
  4. Data-level rules: an operator only sees his own screens and work orders, a workshop chief
     only changes his own OFs, notifications are filtered per role, tokens are handled strictly.

Run:  cd backend && SECRET_KEY=test DATABASE_URL=postgresql://u:p@localhost/db python -m pytest tests/test_access_policy.py -q
After an intended change of access:  python scripts/access_matrix.py --update  (then review the diff).
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta

import pytest

sys.path.insert(0, os.path.dirname(__file__))
from access_tools import DENIED, ROLES, api_routes, probe_matrix, reachable, route_guards  # noqa: E402

import access_policy as ap  # noqa: E402

HERE = os.path.dirname(__file__)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
NAV_TS = os.path.join(ROOT, "frontend-v2", "src", "app", "nav.ts")
ROLES_TS = os.path.join(ROOT, "frontend-v2", "src", "auth", "roles.ts")
CONTRACT = os.path.join(HERE, "access_contract.json")
OFFICE = [r for r in ROLES if r not in ("ADMIN", "OPERATOR")]
NON_ADMIN = [r for r in ROLES if r != "ADMIN"]


# ═══════════════════════════════════════════════════════════════════════
# Fixtures
# ═══════════════════════════════════════════════════════════════════════

@pytest.fixture(scope="session")
def routes():
    return api_routes()


@pytest.fixture(scope="session")
def route_keys(routes):
    return sorted(f"{m} {r.path}" for r in routes for m in r.methods - {"HEAD"})


@pytest.fixture(scope="session")
def matrix():
    import logging
    logging.disable(logging.CRITICAL)
    try:
        return probe_matrix()
    finally:
        logging.disable(logging.NOTSET)


@pytest.fixture(scope="session")
def reach(matrix):
    return {k: set(v) for k, v in reachable(matrix).items()}


def roles_reaching(reach, key):
    assert key in reach, f"unknown endpoint {key}"
    return reach[key]


def _all_route_keys():
    return sorted(f"{m} {r.path}" for r in api_routes() for m in r.methods - {"HEAD"})


ALL_KEYS = _all_route_keys()


# ═══════════════════════════════════════════════════════════════════════
# 1. The policy itself
# ═══════════════════════════════════════════════════════════════════════

@pytest.mark.parametrize("key", ALL_KEYS)
def test_every_route_is_covered_by_a_policy_rule(key):
    method, path = key.split(" ", 1)
    assert ap.rule_for(method, path) is not None, (
        f"{key} has no rule in access_policy.RULES: it is refused to everyone. Decide who may call it.")


def test_no_dead_rule(route_keys):
    used = set()
    for key in route_keys:
        m, p = key.split(" ", 1)
        used.add(ap.rule_for(m, p)[0])
    dead = [(i, ap.RULES[i][:2]) for i in range(len(ap.RULES)) if i not in used]
    assert not dead, f"rules that match no route (typo or shadowed by an earlier rule): {dead}"


def test_rules_only_name_known_roles():
    known = set(ap.ALL_ROLES)
    for m, pattern, roles in ap.RULES:
        assert m in ("GET", "WRITE", "*", "POST", "PUT", "DELETE", "PATCH"), (m, pattern)
        if roles in (ap.PUBLIC, ap.AUTHENTICATED):
            continue
        assert set(roles) <= known, (pattern, set(roles) - known)
        assert ap.ADMIN not in roles, f"{pattern}: ADMIN is implicit, do not list it"


def test_rbac_catalogue_matches_policy_roles():
    from auth import RBAC_ROLES
    assert set(RBAC_ROLES) == set(ap.ALL_ROLES)


def test_public_routes_are_only_login_sso_health_and_csp_reports(route_keys):
    public = {k for k in route_keys if ap.PUBLIC in ap.allowed_roles(*k.split(" ", 1))}
    assert public == {
        "GET /api/health", "POST /api/auth/login", "POST /api/auth/password/setup",
        "GET /api/auth/sso/config", "GET /api/auth/sso/login", "GET /api/auth/sso/callback",
        "GET /api/auth/roles",
        "POST /api/csp-report",        # browsers send CSP violation reports without a session (csp.py: capped, logs only)
        "POST /api/auth/logout",           # only clears the caller's own cookies
        "POST /api/auth/mfa/setup/start", "POST /api/auth/mfa/setup/finish",   # signing in, role must enrol: signed setup token, no session
    }


def test_authenticated_only_routes_are_self_service(route_keys):
    auth_only = {k for k in route_keys if ap.AUTHENTICATED in ap.allowed_roles(*k.split(" ", 1))}
    assert auth_only == {"GET /api/auth/me", "PUT /api/auth/langue", "POST /api/auth/password/change",
                         # the user's own two-factor settings (mfa_routes.py: every handler works on the caller's own account)
                         "GET /api/auth/mfa/status", "POST /api/auth/mfa/enroll", "POST /api/auth/mfa/confirm",
                         "POST /api/auth/mfa/disable", "POST /api/auth/mfa/backup-codes",
                         # the inactivity sign-out delay, nothing else: shared shop-floor tablets need it too
                         "GET /api/settings/session"}


@pytest.mark.parametrize("method,path,expected", [
    ("GET", "/api/of", True),
    ("HEAD", "/api/of", True),
    ("POST", "/api/of", False),
    ("PUT", "/api/of/{of_id}/operations/{op_id}", True),
    ("DELETE", "/api/of/{of_id}/operations/{op_id}", False),
    ("POST", "/api/qualite/nc", True),
    ("PUT", "/api/qualite/nc/{nid}", False),
    ("GET", "/api/factures", False),
    ("GET", "/api/settings", False),
    ("GET", "/api/nope", False),
])
def test_rule_matching_for_operator(method, path, expected):
    assert ap.is_allowed("OPERATOR", method, path) is expected


def test_first_matching_rule_wins():
    # /api/settings/flat is a lookup for every office role, /api/settings* is admin-only.
    assert ap.is_allowed("FINANCE", "GET", "/api/settings/flat")
    assert not ap.is_allowed("FINANCE", "GET", "/api/settings")
    assert not ap.is_allowed("FINANCE", "PUT", "/api/settings/bulk")


def test_unmatched_route_is_refused_even_to_admin():
    assert ap.allowed_roles("GET", "/api/not-in-policy") == set()
    assert not ap.is_allowed("ADMIN", "GET", "/api/not-in-policy")


@pytest.mark.parametrize("route", api_routes(), ids=lambda r: f"{sorted(r.methods)[0]} {r.path}")
def test_no_route_has_contradictory_role_guards(route):
    """Two guards with different role lists on one route: the stricter silently wins and the declared
    list lies (that hid supplier, maintenance and quality pages from their own roles)."""
    sets = {s for _, s in route_guards(route)}
    assert len(sets) <= 1, f"{route.path}: {route_guards(route)}"


def test_every_router_carries_the_policy_guard(routes):
    missing = [r.path for r in routes if r.path not in ("/api/health", "/api/csp-report")
               and not any(getattr(d.dependency, "__name__", "") == "enforce" for d in r.dependencies)]
    assert not missing, f"routes registered without access_policy.GUARD: {missing}"


# ═══════════════════════════════════════════════════════════════════════
# 2. The real application, probed
# ═══════════════════════════════════════════════════════════════════════

def test_probe_reaches_handlers_at_all(matrix):
    """Sanity: the probe really gets into handlers (else every check below would pass vacuously)."""
    assert sum(1 for v in matrix.values() if v["ADMIN"] not in DENIED) > 400


def test_access_matches_the_reviewed_contract(reach):
    contract = {k: set(v) for k, v in json.load(open(CONTRACT, encoding="utf-8")).items()}
    lines = []
    for k in sorted(set(contract) | set(reach)):
        a, b = contract.get(k, set()), reach.get(k, set())
        if a != b:
            lines.append(f"  {k}: gained {sorted(b - a)} lost {sorted(a - b)}")
    assert not lines, ("Access changed. If intended: python scripts/access_matrix.py --update, then review "
                       "docs/ACCESS_MATRIX.md in the diff.\n" + "\n".join(lines))


@pytest.mark.parametrize("role", ROLES)
def test_effective_access_never_exceeds_the_policy(role, reach):
    over = [k for k, roles in reach.items() if role in roles and not ap.is_allowed(role, *k.split(" ", 1))]
    assert not over, f"{role} reaches endpoints the policy refuses (lock 1 bypassed?): {over}"


def test_admin_reaches_everything(reach):
    assert all("ADMIN" in roles for roles in reach.values())


OPERATOR_ALLOWED = {
    # sign-in and self-service
    "POST /api/auth/login", "POST /api/auth/password/setup", "PUT /api/auth/langue", "POST /api/auth/password/change",
    "GET /api/auth/me", "GET /api/auth/roles", "GET /api/health", "POST /api/csp-report", "POST /api/auth/logout",
    # a user's own two-factor settings, and the enrolment a sign-in can lead into
    "GET /api/auth/mfa/status", "POST /api/auth/mfa/enroll", "POST /api/auth/mfa/confirm", "POST /api/auth/mfa/disable",
    "POST /api/auth/mfa/backup-codes", "POST /api/auth/mfa/setup/start", "POST /api/auth/mfa/setup/finish",
    "GET /api/auth/sso/config", "GET /api/auth/sso/login", "GET /api/auth/sso/callback",
    # own work
    "GET /api/of", "GET /api/of/{of_id}", "GET /api/of/{of_id}/plans", "GET /api/of/{of_id}/plans/{doc_id}/download", "PUT /api/of/{of_id}/operations/{op_id}",
    "GET /api/dashboard/operator/{operateur_id}",
    "GET /api/dashboard/operator/{opId}/alerts", "GET /api/dashboard/operator/{opId}/tasks-timeline",
    "GET /api/dashboard/operator/{opId}/material-status", "GET /api/dashboard/operator/{opId}/messages",
    "POST /api/dashboard/operator/{opId}/message",
    # inactivity sign-out delay
    "GET /api/settings/session",
    # own shift
    "POST /api/shifts/start", "POST /api/shifts/ping", "POST /api/shifts/end",
    "GET /api/shifts/today", "GET /api/shifts/history",
    # report a defect
    "POST /api/qualite/nc",
}


def test_operator_reaches_exactly_the_shop_floor(reach):
    got = {k for k, roles in reach.items() if "OPERATOR" in roles}
    assert got == OPERATOR_ALLOWED, f"extra: {sorted(got - OPERATOR_ALLOWED)} missing: {sorted(OPERATOR_ALLOWED - got)}"


# ── The operator screens must keep working ─────────────────────────────────────────────────────
# Every call the shop-floor screens make as OPERATOR: the React page (/app/operator, where /operator
# redirects) and the fallback /legacy-operator page outside its chef-only sections (dispatch board,
# attendance, KPIs, purchase requests, stock — hidden unless ADMIN/MANAGER).
OPERATOR_SCREEN_CALLS = {
    "POST /api/auth/login", "GET /api/auth/me",
    "GET /api/of", "GET /api/of/{of_id}", "PUT /api/of/{of_id}/operations/{op_id}",
    "GET /api/dashboard/operator/{opId}/alerts", "GET /api/dashboard/operator/{opId}/material-status",
    "GET /api/dashboard/operator/{opId}/tasks-timeline", "POST /api/dashboard/operator/{opId}/message",
    "POST /api/shifts/start", "POST /api/shifts/ping", "POST /api/shifts/end", "GET /api/shifts/today",
    "POST /api/qualite/nc",
}


@pytest.mark.parametrize("key", sorted(OPERATOR_SCREEN_CALLS))
def test_operator_screen_call_stays_open_to_operators(key, reach):
    assert "OPERATOR" in reach[key], key


# By decision, the legacy operator page's office actions stay closed to operators (they use the
# React operator page): purchase requests, stock list, marking a delivery note delivered.
LEGACY_OPERATOR_CLOSED = ["GET /api/achats/da", "POST /api/achats/da", "GET /api/materiaux", "PUT /api/bl/{bl_id}/livrer"]


@pytest.mark.parametrize("key", LEGACY_OPERATOR_CLOSED)
def test_legacy_operator_office_actions_are_refused_to_operators(key, matrix):
    assert matrix[key]["OPERATOR"] == 403, key

def _operator_source_paths():
    """/api paths written in the React operator page sources (tests excluded), `${…}` → 1."""
    folder = os.path.join(ROOT, "frontend-v2", "src", "features", "operator")
    found = set()
    for name in os.listdir(folder):
        if name.endswith((".ts", ".tsx")) and ".test." not in name:
            src = open(os.path.join(folder, name), encoding="utf-8").read()
            for m in re.finditer(r"[`'\"](/api/[^`'\"?]*)", src):
                found.add(re.sub(r"\$\{[^}]*\}", "1", m.group(1)))
    return sorted(found)


def test_react_operator_page_sources_are_scanned():
    assert len(_operator_source_paths()) >= 8


@pytest.mark.parametrize("path", _operator_source_paths())
def test_every_api_the_react_operator_page_calls_is_open_to_operators(path, routes, reach):
    keys = [f"{m} {r.path}" for r in routes if r.path_regex.match(path) for m in r.methods if m != "HEAD"]
    assert keys, f"{path}: no such API route"
    assert any("OPERATOR" in reach.get(k, []) for k in keys), f"{path}: refused to OPERATOR ({keys})"


def test_legacy_operator_page_hides_office_tabs_from_operators():
    html = open(os.path.join(ROOT, "frontend", "operator", "index.html"), encoding="utf-8").read()
    for el in ("sec-logistique", "nav-da", "nav-stock", "nav-board", "nav-attendance", "nav-kpis"):
        tag = re.search(r'<div[^>]*id="%s"[^>]*>' % el, html).group(0)
        assert "display:none" in tag.replace(" ", ""), f"{el} must be hidden until a chef logs in"
    chef_block = re.search(r"if \(isChef\) \{(.*?)\n  \}", html, re.S).group(1)
    for el in ("sec-logistique", "nav-da", "nav-stock"):
        assert f"$('{el}')" in chef_block, f"{el} must only be revealed for chefs"


ADMIN_ONLY = [
    "GET /api/auth/users", "POST /api/auth/users", "PUT /api/auth/users/{uid}", "DELETE /api/auth/users/{uid}",
    "POST /api/auth/users/{uid}/mfa/disable",           # an administrator can only RESET somebody's MFA, never enrol them
    "GET /api/auth/activity-logs", "GET /api/auth/activity-logs/stats", "GET /api/auth/weak-pins",
    "GET /api/auth/check-pin-hashes",
    "GET /api/settings", "PUT /api/settings/bulk", "PUT /api/settings/{cle}", "GET /api/settings/info",
    "GET /api/admin/backups/download", "POST /api/admin/backups/run",
    "PUT /api/authz/approval-limits",
    "GET /api/operation-types/all", "POST /api/operation-types", "PUT /api/operation-types/{oid}",
    "DELETE /api/operation-types/{oid}",
    "POST /api/cloture/{periode}/rouvrir", "PUT /api/tresorerie/periode",
]


@pytest.mark.parametrize("key", ADMIN_ONLY)
def test_admin_only_endpoints(key, reach):
    assert roles_reaching(reach, key) == {"ADMIN"}


# Areas walled off from roles that do not work there: (endpoint prefix, roles that must never reach it).
WALLS = [
    # money: only management and finance
    ("/api/paie", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/tresorerie", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/encaissements", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/echeanciers", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/factures", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/facture/", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/devis", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/commandes-client", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/avoirs", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/retenues", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/remboursements", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/abandons", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/creances", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/tva", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/cloture", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/pricing", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/achats/paiements", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/achats/avoirs", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/dashboard/finance", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/clients", {"QUALITY_MANAGER", "OPERATOR"}),
    # purchasing documents: not quality, not the shop floor
    ("/api/achats/bc", {"QUALITY_MANAGER", "OPERATOR"}),
    ("/api/achats/br", {"QUALITY_MANAGER", "OPERATOR"}),
    ("/api/achats/fa", {"SUPERVISOR", "CHEF_ATELIER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/achats/demandes-prix", {"SUPERVISOR", "CHEF_ATELIER", "QUALITY_MANAGER", "FINANCE", "OPERATOR"}),
    ("/api/fournisseurs", {"SUPERVISOR", "CHEF_ATELIER", "QUALITY_MANAGER", "OPERATOR"}),
    # stock & planning tools
    ("/api/warehouses", {"QUALITY_MANAGER", "FINANCE", "OPERATOR"}),
    ("/api/atp", {"SUPERVISOR", "QUALITY_MANAGER", "FINANCE", "OPERATOR"}),
    ("/api/mrp", {"SUPERVISOR", "QUALITY_MANAGER", "FINANCE", "OPERATOR"}),
    ("/api/planning", {"WAREHOUSE_MANAGER", "QUALITY_MANAGER", "FINANCE", "OPERATOR"}),
    ("/api/maintenance", {"WAREHOUSE_MANAGER", "QUALITY_MANAGER", "FINANCE", "OPERATOR"}),
    ("/api/analytics", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "OPERATOR"}),
    ("/api/rapports", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "OPERATOR"}),
    ("/api/approvals", {"CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"}),
    ("/api/notifications/activity/", {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER",
                                      "FINANCE", "OPERATOR"}),
    ("/api/settings", {"MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER",
                       "FINANCE", "OPERATOR"}),
]
WALL_CASES = [(p, r) for p, roles in WALLS for r in sorted(roles)]


@pytest.mark.parametrize("prefix,role", WALL_CASES, ids=[f"{p}-{r}" for p, r in WALL_CASES])
def test_area_is_walled_off(prefix, role, reach):
    exempt = {"GET /api/settings/session"} | ({"GET /api/settings/flat"} if role != "OPERATOR" else set())
    leaks = [k for k, roles in reach.items()
             if k.split(" ", 1)[1].startswith(prefix) and role in roles and k not in exempt]
    assert not leaks, f"{role} reaches {leaks}"


def _writes(reach, prefix):
    return [k for k in reach if not k.startswith("GET ") and k.split(" ", 1)[1].startswith(prefix)]


@pytest.mark.parametrize("role", ["WAREHOUSE_MANAGER", "QUALITY_MANAGER", "FINANCE", "OPERATOR"])
def test_only_production_changes_work_orders(role, reach):
    allowed = {"PUT /api/of/{of_id}/operations/{op_id}"} if role == "OPERATOR" else set()
    if role == "FINANCE":
        allowed |= {"POST /api/of/{of_id}/documents", "PUT /api/of/{of_id}/prix-snapshot", "PUT /api/of/{of_id}/prix"}
    leaks = [k for k in _writes(reach, "/api/of") if role in reach[k] and k not in allowed]
    assert not leaks, leaks


@pytest.mark.parametrize("role", ["SUPERVISOR", "CHEF_ATELIER", "QUALITY_MANAGER", "FINANCE", "OPERATOR"])
def test_only_purchasing_changes_orders_and_receipts(role, reach):
    keys = _writes(reach, "/api/achats/bc") + _writes(reach, "/api/achats/br")
    allowed = {"POST /api/achats/bc/{bc_id}/email", "POST /api/achats/br/{br_id}/litige",
               "DELETE /api/achats/br/{br_id}/litige"} if role == "FINANCE" else set()
    leaks = [k for k in keys if role in reach[k] and k not in allowed]
    assert not leaks, leaks


@pytest.mark.parametrize("role", ["CHEF_ATELIER", "WAREHOUSE_MANAGER", "FINANCE", "OPERATOR"])
def test_only_quality_handles_controls_and_non_conformities(role, reach):
    leaks = [k for k in _writes(reach, "/api/qualite") if role in reach[k] and k != "POST /api/qualite/nc"]
    assert not leaks, leaks


@pytest.mark.parametrize("key", ["POST /api/produits", "PUT /api/produits/{pid}", "PUT /api/produits/{pid}/prix",
                                 "DELETE /api/produits/{pid}", "POST /api/variants/characteristics",
                                 "DELETE /api/clients/{cid}", "DELETE /api/materiaux/{mat_id}",
                                 "DELETE /api/machines/{mid}", "POST /api/operateurs/{op_id}/create-user",
                                 "DELETE /api/operateurs/{op_id}", "POST /api/abandons/{aid}/annuler",
                                 "POST /api/charges/{cid}/decision", "PUT /api/tresorerie/config"])
def test_master_data_and_sensitive_decisions_stay_with_management(key, reach):
    assert roles_reaching(reach, key) == {"ADMIN", "MANAGER"}


# Pages each role must be able to WORK on (writes), proving the gaps found in review are closed.
ROLE_CAN = [
    ("QUALITY_MANAGER", "PUT /api/qualite/nc/{nid}"), ("QUALITY_MANAGER", "PUT /api/qualite/controles/{cid}"),
    ("QUALITY_MANAGER", "GET /api/qualite/stats"), ("QUALITY_MANAGER", "GET /api/rapports/production-mensuelle"),
    ("SUPERVISOR", "GET /api/qualite/nc"), ("SUPERVISOR", "GET /api/qualite/controles"),
    ("SUPERVISOR", "GET /api/materiaux"), ("SUPERVISOR", "GET /api/machines"), ("SUPERVISOR", "GET /api/planning"),
    ("SUPERVISOR", "POST /api/approvals/{req_id}/approve"),
    ("CHEF_ATELIER", "POST /api/maintenance"), ("CHEF_ATELIER", "PUT /api/maintenance/{oid}"),
    ("CHEF_ATELIER", "GET /api/maintenance/stats/overview"), ("CHEF_ATELIER", "POST /api/machines"),
    ("CHEF_ATELIER", "POST /api/operateurs"), ("CHEF_ATELIER", "GET /api/qualite/controles"),
    ("CHEF_ATELIER", "POST /api/mrp/create-da"), ("CHEF_ATELIER", "POST /api/achats/da"),
    ("WAREHOUSE_MANAGER", "POST /api/achats/bc"), ("WAREHOUSE_MANAGER", "POST /api/achats/br"),
    ("WAREHOUSE_MANAGER", "PUT /api/achats/br/{br_id}/confirmer"), ("WAREHOUSE_MANAGER", "PUT /api/achats/da/{da_id}"),
    ("WAREHOUSE_MANAGER", "POST /api/achats/demandes-prix/{did}/commander"),
    ("WAREHOUSE_MANAGER", "GET /api/fournisseurs/{fid}"), ("WAREHOUSE_MANAGER", "POST /api/fournisseurs"),
    ("WAREHOUSE_MANAGER", "PUT /api/materiaux/{mat_id}"), ("WAREHOUSE_MANAGER", "POST /api/materiaux/mouvement"),
    ("FINANCE", "POST /api/approvals/{req_id}/approve"), ("FINANCE", "POST /api/clients"),
    ("FINANCE", "POST /api/pricing/conditions"), ("FINANCE", "POST /api/achats/fa"),
    ("FINANCE", "PUT /api/achats/fa/{fa_id}/payer"), ("FINANCE", "GET /api/tresorerie/dashboard"),
    ("FINANCE", "GET /api/rapports/production-mensuelle"), ("FINANCE", "GET /api/fournisseurs/{fid}"),
]


@pytest.mark.parametrize("role,key", ROLE_CAN, ids=[f"{r}-{k}" for r, k in ROLE_CAN])
def test_role_can_do_its_own_job(role, key, reach):
    assert role in roles_reaching(reach, key)


# ═══════════════════════════════════════════════════════════════════════
# 3. Frontend menu ↔ backend
# ═══════════════════════════════════════════════════════════════════════

def _nav():
    src = open(NAV_TS, encoding="utf-8").read()
    items = {m[0]: (m[1], [x.strip(" '") for x in m[2].split(",")] if m[2] else None)
             for m in re.findall(r"item\('(\w+)', \w+, '([^']+)'(?:, \[([^\]]*)\])?\)", src)}
    block = re.search(r"export const ROLE_PAGES[^=]*= \{(.*?)\n\}", src, re.S).group(1)
    role_pages = {k: re.findall(r"'(\w+)'", v) for k, v in re.findall(r"(\w+): \[(.*?)\]", block, re.S)}
    every = re.findall(r"'(\w+)'", re.search(r"EVERY_OFFICE_ROLE = new Set\(\[(.*?)\]\)", src).group(1))
    return items, role_pages, set(every)


NAV_ITEMS, ROLE_PAGES, EVERY_OFFICE = _nav()


def can_open(page, role):
    """Python twin of nav.ts allowed()."""
    r = role.lower()
    roles = NAV_ITEMS[page][1]
    if roles and r not in roles:
        return False
    if r in ("admin", "manager"):
        return True
    if r == "operator":
        return False
    return page in EVERY_OFFICE or page in ROLE_PAGES.get(r, [])


# The endpoints a page cannot work without (its list / main read).
PAGE_PRIMARY = {
    "dashboard": ["GET /api/dashboard"], "mySpace": ["GET /api/auth/me", "GET /api/notifications"],
    "approvals": ["GET /api/approvals"], "calendar": ["GET /api/of"],
    "monitor": ["GET /api/of", "GET /api/machines"], "analytics": ["GET /api/analytics/production"], "studio": ["GET /api/analytics/studio/profit", "GET /api/analytics/studio/operations", "GET /api/analytics/studio/capacity", "GET /api/analytics/studio/scrap"],
    "reports": ["GET /api/rapports/production-mensuelle", "GET /api/rapports/stock-alertes"],
    "quotes": ["GET /api/devis"], "orders": ["GET /api/commandes-client"], "delivery": ["GET /api/bl"],
    "invoices": ["GET /api/factures"], "toInvoice": ["GET /api/factures/a-facturer"], "creditNotes": ["GET /api/avoirs"], "customers": ["GET /api/clients"],
    "pricing": ["GET /api/pricing/conditions"], "attendance": ["GET /api/shifts/attendance"],
    "workOrders": ["GET /api/of", "GET /api/of/{of_id}"], "planning": ["GET /api/planning"],
    "machines": ["GET /api/machines"], "maintenance": ["GET /api/maintenance", "GET /api/maintenance/stats/overview"],
    "quality": ["GET /api/qualite/controles", "GET /api/qualite/stats"],
    "nonConformities": ["GET /api/qualite/nc", "GET /api/qualite/nc/{nid}"],
    "mrp": ["GET /api/mrp/run"], "purchaseRequests": ["GET /api/achats/da"],
    "rfq": ["GET /api/achats/demandes-prix"], "purchaseOrders": ["GET /api/achats/bc", "GET /api/achats/bc/{bc_id}"],
    "receipts": ["GET /api/achats/br", "GET /api/achats/br/{br_id}/pdf"],
    "purchaseInvoices": ["GET /api/achats/fa", "GET /api/achats/fa/{fa_id}"],
    "suppliers": ["GET /api/fournisseurs", "GET /api/fournisseurs/{fid}"],
    "inventory": ["GET /api/inventory/dashboard"], "availability": ["GET /api/atp/overview"],
    "products": ["GET /api/produits", "GET /api/produits/{pid}"], "variants": ["GET /api/variants/all"],
    "materials": ["GET /api/materiaux"], "warehouses": ["GET /api/warehouses", "GET /api/warehouses/stock/overview"],
    "receivables": ["GET /api/creances/summary"], "collections": ["GET /api/encaissements"],
    "paymentPlans": ["GET /api/echeanciers"], "withholdings": ["GET /api/retenues"],
    "writeoffs": ["GET /api/abandons"], "refunds": ["GET /api/remboursements"],
    "supplierPayments": ["GET /api/achats/paiements"],
    "accounts": ["GET /api/tresorerie/comptes"],
    "treasury": ["GET /api/tresorerie/dashboard", "GET /api/tresorerie/cheques", "GET /api/tresorerie/batches"],
    "expenses": ["GET /api/charges", "GET /api/charges/categories"],
    "payroll": ["GET /api/paie/salaires"], "employees": ["GET /api/paie/employes"],
    "accounting": ["GET /api/comptabilite/balance"], "fixedAssets": ["GET /api/immobilisations"],
    "vat": ["GET /api/tva/declaration"], "eInvoice": ["GET /api/efacture"], "closing": ["GET /api/cloture"],
    "financialParams": ["GET /api/parametres-financiers"],
    "operators": ["GET /api/operateurs"],
    "users": ["GET /api/auth/users"], "settings": ["GET /api/settings"],
    "operationTypes": ["GET /api/operation-types/all"], "activity": ["GET /api/auth/activity-logs"],
    "invoiceTemplates": ["GET /api/modeles-document"],
    "dataHealth": ["GET /api/admin/data-health"],
    "jobs": ["GET /api/admin/jobs", "POST /api/admin/jobs/{job_id}/retry", "POST /api/admin/jobs/{job_id}/cancel"],
    "dataImport": ["GET /api/import/entites"],
    "effects": ["GET /api/effets/gabarits", "GET /api/effets/a-imprimer"],
}
# Read as lookups by forms of other pages (a quote picks a product, an invoice an OF…): reachable
# without the page itself. Everything else behind a hidden page must be closed.
LOOKUPS = {"GET /api/of", "GET /api/of/{of_id}", "GET /api/produits", "GET /api/produits/{pid}",
           "GET /api/materiaux", "GET /api/fournisseurs", "GET /api/fournisseurs/{fid}", "GET /api/machines",
           "GET /api/operateurs", "GET /api/notifications", "GET /api/auth/me", "GET /api/achats/da",
           "GET /api/achats/bc", "GET /api/achats/br", "GET /api/achats/fa", "GET /api/achats/fa/{fa_id}",
           "GET /api/achats/bc/{bc_id}", "GET /api/achats/br/{br_id}/pdf", "GET /api/planning",
           "GET /api/maintenance", "GET /api/qualite/controles", "GET /api/tresorerie/comptes",
           "GET /api/charges/categories", "GET /api/inventory/dashboard",
           "GET /api/bl",   # finance's orders page lists the delivery notes of an order
           "GET /api/modeles-document"}   # the customer form picks an invoice template

NAV_CASES = [(r, p) for r in ROLES for p in sorted(NAV_ITEMS)]


def test_every_menu_page_declares_its_endpoints():
    assert set(PAGE_PRIMARY) == set(NAV_ITEMS)


def test_every_page_endpoint_exists():
    unknown = [k for ks in PAGE_PRIMARY.values() for k in ks if k not in ALL_KEYS]
    assert not unknown, unknown


def test_role_pages_only_name_real_pages_and_roles():
    from auth import RBAC_ROLES
    for role, pages in ROLE_PAGES.items():
        assert role.upper() in RBAC_ROLES, role
        assert set(pages) <= set(NAV_ITEMS), (role, set(pages) - set(NAV_ITEMS))
    specialists = {r.lower() for r in RBAC_ROLES} - {"admin", "manager", "operator"}
    assert specialists == set(ROLE_PAGES), "every specialist role needs a menu in nav.ts ROLE_PAGES"


@pytest.mark.parametrize("role,page", NAV_CASES, ids=[f"{r}-{p}" for r, p in NAV_CASES])
def test_menu_and_backend_agree(role, page, reach):
    visible = can_open(page, role)
    for key in PAGE_PRIMARY[page]:
        ok = role in roles_reaching(reach, key)
        if visible:
            assert ok, f"{role} sees the '{page}' page but the backend refuses {key}: the page is broken"
        elif key not in LOOKUPS:
            assert not ok, f"{role} does not see '{page}' but can call {key}: hidden page, open door"


def _api_roles_ts():
    src = open(ROLES_TS, encoding="utf-8").read()
    block = re.search(r"export const API_ROLES = \{(.*?)\n\} as const", src, re.S).group(1)
    return {k: set(re.findall(r"'(\w+)'", v)) for k, v in re.findall(r"(\w+): \[(.*?)\]", block)}


API_ROLES_ENDPOINTS = {
    "approvals": ["GET /api/approvals", "GET /api/approvals/pending-count"],
    "invoiceStats": ["GET /api/factures/stats"],
    "lateWorkOrders": ["GET /api/of/late-count"],
    "lowStock": ["GET /api/inventory/low-stock-count"],
    "productsToComplete": ["GET /api/produits/a-completer/count"],
    "openNonConformities": ["GET /api/qualite/nc/open-count"],
    "notifications": ["GET /api/notifications"],
    "taxCalendar": ["GET /api/tva/calendrier"],
    "operatorScreens": ["GET /api/dashboard/operator/{opId}/alerts", "GET /api/dashboard/operator/{opId}/tasks-timeline"],
    "suppliers": ["GET /api/fournisseurs"],
    "failedJobs": ["GET /api/admin/jobs"],
}


# Role sets hard-coded in components (flow bars, timelines) must equal what the backend serves.
COMPONENT_ROLE_SETS = [
    ("frontend-v2/src/components/DocFlow.tsx", "SALES", "GET /api/document-chain/{kind}/{doc_id}"),
    ("frontend-v2/src/components/DocFlow.tsx", "PURCHASE", "GET /api/document-chain/achat/{kind}/{doc_id}"),
    ("frontend-v2/src/features/achats/FAHistory.tsx", "ROLES", "GET /api/achats/fa/{fa_id}/historique"),
]


@pytest.mark.parametrize("path,name,endpoint", COMPONENT_ROLE_SETS)
def test_component_role_sets_match_backend(path, name, endpoint, reach):
    src = open(os.path.join(ROOT, path), encoding="utf-8").read()
    body = re.search(r"const %s = new Set\(\[(.*?)\]\)" % name, src).group(1)
    fe = sorted(re.findall(r"'([A-Z_]+)'", body))
    assert fe == sorted(roles_reaching(reach, endpoint)), (path, name)

@pytest.mark.parametrize("key", sorted(API_ROLES_ENDPOINTS))
def test_frontend_background_calls_match_backend(key, reach):
    fe = _api_roles_ts()
    assert set(fe) == set(API_ROLES_ENDPOINTS)
    for endpoint in API_ROLES_ENDPOINTS[key]:
        assert fe[key] == roles_reaching(reach, endpoint), (key, endpoint)


# ═══════════════════════════════════════════════════════════════════════
# 4. Tokens, ownership, data filtering
# ═══════════════════════════════════════════════════════════════════════

@pytest.fixture()
def client():
    import main
    import database_postgres
    from fastapi.testclient import TestClient
    from fastapi.responses import JSONResponse

    class Reached(Exception):
        pass

    class Tripwire:
        def __getattr__(self, name):
            raise Reached(name)

    def fake_db():
        yield Tripwire()
    main.app.dependency_overrides[database_postgres.get_db] = fake_db
    main.app.add_exception_handler(Reached, lambda req, exc: JSONResponse({"reached": True}, status_code=299))
    saved = list(main.app.router.on_startup)
    main.app.router.on_startup.clear()
    yield TestClient(main.app, raise_server_exceptions=False, base_url="http://localhost")
    main.app.router.on_startup[:] = saved
    main.app.dependency_overrides.pop(database_postgres.get_db, None)


def tok(role="ADMIN", uid=1, operateur_id=None, **extra):
    import auth
    import jwt
    if extra:
        payload = {"sub": str(uid), "role": role, "nom": "T", "prenom": "T", "operateur_id": operateur_id,
                   "exp": datetime.utcnow() + timedelta(hours=1), **extra}
        return jwt.encode(payload, auth.SECRET_KEY, algorithm=auth.ALGORITHM)
    return auth.create_token(uid, role, "T", "T", operateur_id=operateur_id)


def H(token):
    return {"Authorization": f"Bearer {token}"}


def passed(resp):
    """The request got past every guard (the handler then fails on the tripwire database)."""
    return resp.status_code not in DENIED


NON_PUBLIC = [k for k in ALL_KEYS if ap.PUBLIC not in ap.allowed_roles(*k.split(" ", 1))]


@pytest.mark.parametrize("key", NON_PUBLIC)
def test_no_token_means_401(key, client):
    m, p = key.split(" ", 1)
    r = client.request(m, re.sub(r"\{[^}]+\}", "1", p), json={})
    assert r.status_code == 401, (key, r.status_code)


BAD_TOKENS = {
    "expired": lambda: tok(exp=datetime.utcnow() - timedelta(minutes=1)),
    "mfa_pending": lambda: __import__("auth").create_mfa_challenge_token(1, "ADMIN", "A", "B"),
    "password_setup_state": lambda: __import__("auth").create_signed_state({"purpose": "password_setup", "sub": "1"}),
    "wrong_key": lambda: __import__("jwt").encode({"sub": "1", "role": "ADMIN",
                                                    "exp": datetime.utcnow() + timedelta(hours=1)},
                                                   "another-secret", algorithm="HS256"),
    "alg_none": lambda: __import__("jwt").encode({"sub": "1", "role": "ADMIN"}, None, algorithm="none"),
    "no_role": lambda: tok(role=None, extra_claim=1),
    "garbage": lambda: "not.a.token",
}


@pytest.mark.parametrize("name", sorted(BAD_TOKENS))
@pytest.mark.parametrize("path", ["/api/auth/me", "/api/of", "/api/auth/users", "/api/factures"])
def test_bad_tokens_are_refused(name, path, client):
    r = client.get(path, headers=H(BAD_TOKENS[name]()))
    assert r.status_code == 401, (name, path, r.status_code)


@pytest.mark.parametrize("legacy_role", ["USER", "QUALITY", "PURCHASE", "GUEST", "admin"])
def test_unknown_or_legacy_role_only_reaches_self_service(legacy_role, client):
    t = tok(legacy_role)
    assert client.get("/api/auth/me", headers=H(t)).status_code == 200
    for path in ["/api/dashboard", "/api/of", "/api/produits", "/api/settings/flat", "/api/notifications",
                 "/api/approvals", "/api/factures", "/api/auth/users"]:
        assert client.get(path, headers=H(t)).status_code == 403, (legacy_role, path)


def test_require_any_role_refuses_legacy_roles():
    from fastapi import HTTPException
    from auth import require_any_role
    for r in ["USER", "QUALITY", "PURCHASE"]:
        with pytest.raises(HTTPException):
            require_any_role(user={"role": r})
    assert require_any_role(user={"role": "FINANCE"})["role"] == "FINANCE"


def test_demoted_account_loses_access_at_once(client, monkeypatch):
    import auth
    t = tok("ADMIN", uid=7)
    assert passed(client.get("/api/auth/users", headers=H(t)))
    monkeypatch.setattr(auth, "_load_account", lambda uid: (True, "OPERATOR", 3))
    assert client.get("/api/auth/users", headers=H(t)).status_code == 403
    assert client.get("/api/factures", headers=H(t)).status_code == 403
    me = client.get("/api/auth/me", headers=H(t)).json()
    assert me["role"] == "OPERATOR" and me["operateur_id"] == 3


def test_deactivated_account_is_locked_out_everywhere(client, monkeypatch):
    import auth
    monkeypatch.setattr(auth, "_load_account", lambda uid: (False, "ADMIN", None))
    for path in ["/api/auth/me", "/api/of", "/api/auth/users"]:
        assert client.get(path, headers=H(tok("ADMIN"))).status_code == 401


def test_unlinked_operator_loses_his_screens_at_once(client, monkeypatch):
    import auth
    t = tok("OPERATOR", uid=9, operateur_id=4)
    monkeypatch.setattr(auth, "_load_account", lambda uid: (True, "OPERATOR", 4))
    assert passed(client.get("/api/dashboard/operator/4/alerts", headers=H(t)))
    monkeypatch.setattr(auth, "_load_account", lambda uid: (True, "OPERATOR", None))
    assert client.get("/api/dashboard/operator/4/alerts", headers=H(t)).status_code == 403


@pytest.mark.parametrize("path", ["/api/dashboard/operator/{id}", "/api/dashboard/operator/{id}/alerts",
                                  "/api/dashboard/operator/{id}/tasks-timeline",
                                  "/api/dashboard/operator/{id}/material-status",
                                  "/api/dashboard/operator/{id}/messages"])
@pytest.mark.parametrize("role,own_id,asked,ok", [
    ("OPERATOR", 5, 5, True), ("OPERATOR", 5, 6, False), ("OPERATOR", None, 5, False),
    ("CHEF_ATELIER", None, 6, True), ("SUPERVISOR", None, 6, True), ("MANAGER", None, 6, True), ("ADMIN", None, 6, True),
])
def test_operator_screens_belong_to_their_operator(path, role, own_id, asked, ok, client):
    r = client.get(path.format(id=asked), headers=H(tok(role, operateur_id=own_id)))
    assert passed(r) is ok, (role, own_id, asked, r.status_code)
    if not ok:
        assert r.status_code == 403


@pytest.mark.parametrize("own_id,asked,ok", [(5, 5, True), (5, 6, False)])
def test_operator_posts_messages_only_as_himself(own_id, asked, ok, client):
    r = client.post(f"/api/dashboard/operator/{asked}/message", json={"message": "aide"},
                    headers=H(tok("OPERATOR", operateur_id=own_id)))
    assert passed(r) is ok


@pytest.mark.parametrize("role,own,asked,ok", [
    ("OPERATOR", 3, 3, True), ("OPERATOR", 3, 4, False), ("OPERATOR", None, 3, False), ("OPERATOR", 3, "x", False),
    ("FINANCE", None, 3, False), ("QUALITY_MANAGER", 3, 3, True), ("WAREHOUSE_MANAGER", 2, 3, False),
    ("CHEF_ATELIER", None, 3, True), ("SUPERVISOR", None, 3, True), ("MANAGER", None, 3, True), ("ADMIN", None, 3, True),
])
def test_scope_operator(role, own, asked, ok):
    from fastapi import HTTPException
    user = {"role": role, "operateur_id": own}
    if ok:
        ap.scope_operator(user, asked)
    else:
        with pytest.raises(HTTPException) as e:
            ap.scope_operator(user, asked)
        assert e.value.status_code == 403


OF_ROW = {"id": 1, "numero": "OF-1", "statut": "IN_PROGRESS", "produit_nom": "Vérin",
          "produit_prix_actuel": 120.5, "invoice_snapshot_prix": 118, "produit_prix_snapshot": 118,
          "client_nom": "ACME", "client_mf": "1234567/A", "client_id": 9, "bl_numero": "BL-1",
          "operations": [{"id": 3, "operation_nom": "Soudure"}]}


def test_operator_never_sees_prices_or_customers():
    clean = ap.redact_for_role([OF_ROW], "OPERATOR")[0]
    for k in ("produit_prix_actuel", "invoice_snapshot_prix", "produit_prix_snapshot", "client_nom",
              "client_mf", "client_id", "bl_numero"):
        assert k not in clean
    assert clean["numero"] == "OF-1" and clean["operations"] == OF_ROW["operations"]
    assert ap.redact_for_role(OF_ROW, "OPERATOR")["produit_nom"] == "Vérin"      # single dict


@pytest.mark.parametrize("role", OFFICE + ["ADMIN"])
def test_office_roles_keep_the_full_work_order(role):
    assert ap.redact_for_role([OF_ROW], role) == [OF_ROW]


class _FakeDB:
    """Records queries; answers with a fixed row for q(..., fetch_one=True)."""
    def __init__(self, row=None, rows=None):
        self.row, self.rows, self.sql = row, rows or [], []


def _fake_q(db):
    def q(_db, sql, params=None, fetch_one=False):
        db.sql.append(sql)
        if fetch_one:
            return db.row
        rows, db.rows = db.rows, []          # the list query gets the rows, follow-up queries none
        return rows
    return q


def test_unlinked_operator_sees_no_work_order(monkeypatch):
    from routes.of import of as of_mod
    db = _FakeDB(rows=[dict(OF_ROW)])
    monkeypatch.setattr(of_mod, "q", _fake_q(db))
    assert of_mod.list_of(user={"role": "OPERATOR", "id": 3, "operateur_id": None}, db=db) == []
    assert db.sql == [], "an unlinked operator must not even query the work orders"


def test_operator_list_is_filtered_on_his_operations_and_redacted(monkeypatch):
    from routes.of import of as of_mod
    db = _FakeDB(rows=[dict(OF_ROW)])
    monkeypatch.setattr(of_mod, "q", _fake_q(db))
    out = of_mod.list_of(user={"role": "OPERATOR", "id": 3, "operateur_id": 7}, db=db)
    assert "oo.operateur_id=%s" in db.sql[0]
    assert "produit_prix_actuel" not in out[0] and "client_nom" not in out[0]


def test_chef_list_is_filtered_on_his_work_orders(monkeypatch):
    from routes.of import of as of_mod
    db = _FakeDB(rows=[])
    monkeypatch.setattr(of_mod, "q", _fake_q(db))
    of_mod.list_of(user={"role": "CHEF_ATELIER", "id": 12, "sub": "12"}, db=db)
    # his own OFs and the unassigned ones (which he may pick up), never another chief's
    assert "o.chef_projet_id = %s OR o.chef_projet_id IS NULL" in db.sql[0]


@pytest.mark.parametrize("fn", ["update_of", "cancel_of"])
def test_chef_cannot_change_another_chefs_work_order(fn, monkeypatch):
    from fastapi import HTTPException
    from routes.of import of as of_mod
    from models import CancelRequest, OFUpdate
    db = _FakeDB(row={"id": 1, "statut": "IN_PROGRESS", "quantite": 1, "produit_id": 1, "numero": "OF-1",
                      "chef_projet_id": 99, "produit_nom": "x"})
    monkeypatch.setattr(of_mod, "q", _fake_q(db))
    monkeypatch.setattr(of_mod, "exe", lambda *a, **k: pytest.fail("must not write"))
    user = {"role": "CHEF_ATELIER", "id": 12, "sub": "12"}
    target = getattr(of_mod, fn)
    while hasattr(target, "__wrapped__"):
        target = target.__wrapped__
    data = OFUpdate(statut="APPROVED") if fn == "update_of" else CancelRequest(reason="erreur de saisie")
    with pytest.raises(HTTPException) as e:
        target(1, data, user=user, db=db)
    assert e.value.status_code == 403


ALL_NOTIF_TYPES = ["stock", "retard", "soon", "urgent", "da", "bc", "br", "nc", "maintenance", "charges", "contrats", "suspension"]
NOTIF_EXPECT = {
    "ADMIN": set(ALL_NOTIF_TYPES), "MANAGER": set(ALL_NOTIF_TYPES),
    "SUPERVISOR": {"stock", "retard", "soon", "urgent", "nc"},
    "CHEF_ATELIER": {"stock", "retard", "soon", "urgent", "da", "maintenance"},
    "WAREHOUSE_MANAGER": {"stock", "da", "bc", "br"},
    "QUALITY_MANAGER": {"retard", "nc"},
    "FINANCE": {"charges", "contrats", "suspension"},
    "OPERATOR": set(),
}


@pytest.mark.parametrize("role", ROLES)
def test_notifications_are_filtered_per_role(role):
    from routes.notifications import notifications_for_role
    items = [{"type": t, "level": "info"} for t in ALL_NOTIF_TYPES]
    assert {n["type"] for n in notifications_for_role(items, role)} == NOTIF_EXPECT[role]


@pytest.mark.parametrize("action,allowed", [("VIEW", True), ("print", True), ("EXPORT", True), ("DOWNLOAD", True),
                                            ("DELETE", False), ("LOGIN", False), ("CREATE", False), ("UPDATE", False),
                                            ("CANCEL", False)])
def test_clients_cannot_forge_audit_entries(action, allowed, client):
    r = client.post("/api/notifications/activity", json={"action": action, "entity_type": "FACTURE"},
                    headers=H(tok("FINANCE")))
    if allowed:
        assert passed(r) and r.status_code != 400, (action, r.status_code)
    else:
        assert r.status_code == 400, (action, r.status_code)


@pytest.mark.parametrize("role,ok", [("OPERATOR", False), ("FINANCE", True), ("QUALITY_MANAGER", False),
                                     ("CHEF_ATELIER", False), ("MANAGER", True)])
def test_query_token_pdf_links_are_role_checked(role, ok, client, monkeypatch):
    monkeypatch.setenv("ALLOW_QUERY_TOKEN", "1")
    r = client.get(f"/api/factures/1/pdf?token={tok(role)}")
    assert passed(r) is ok, r.status_code


def test_query_token_can_be_switched_off(client, monkeypatch):
    monkeypatch.setenv("ALLOW_QUERY_TOKEN", "0")
    assert client.get(f"/api/factures/1/pdf?token={tok('FINANCE')}").status_code == 401


# ── Users administration ───────────────────────────────────────────────

def test_manager_cannot_grant_a_role_equal_or_above_his_own():
    from fastapi import HTTPException
    from pin_policy import validate_role
    for r in ("ADMIN", "MANAGER"):
        with pytest.raises(HTTPException):
            validate_role(r, actor_role="MANAGER")
    for r in ("FINANCE", "CHEF_ATELIER", "OPERATOR", "SUPERVISOR", "WAREHOUSE_MANAGER", "QUALITY_MANAGER"):
        assert validate_role(r, actor_role="MANAGER") == r


@pytest.mark.parametrize("bad", ["USER", "QUALITY", "PURCHASE", "", "root", "ADMIN "])
def test_only_catalogue_roles_can_be_assigned(bad):
    from fastapi import HTTPException
    from pin_policy import validate_role
    if bad.strip() == "ADMIN":
        assert validate_role(bad) == "ADMIN"
        return
    with pytest.raises(HTTPException):
        validate_role(bad)


def _auth_routes_with(monkeypatch, answers):
    """auth_routes with q() answering by SQL fragment."""
    from routes import auth_routes as ar

    def q(_db, sql, params=None, fetch_one=False):
        for frag, ans in answers.items():
            if frag in sql:
                return ans
        return None if fetch_one else []
    monkeypatch.setattr(ar, "q", q)
    return ar


def test_operator_link_must_exist(monkeypatch):
    from fastapi import HTTPException
    ar = _auth_routes_with(monkeypatch, {"FROM operateurs": None})
    with pytest.raises(HTTPException) as e:
        ar._check_operator_link(None, 5)
    assert e.value.status_code == 400


def test_operator_cannot_be_linked_to_two_active_accounts(monkeypatch):
    from fastapi import HTTPException
    ar = _auth_routes_with(monkeypatch, {"FROM operateurs": {"?column?": 1}, "FROM users": {"id": 8}})
    with pytest.raises(HTTPException) as e:
        ar._check_operator_link(None, 5, exclude_uid=3)
    assert e.value.status_code == 409


def test_operator_link_ok_and_none_is_fine(monkeypatch):
    ar = _auth_routes_with(monkeypatch, {"FROM operateurs": {"?column?": 1}, "FROM users": None})
    ar._check_operator_link(None, 5, exclude_uid=3)
    ar._check_operator_link(None, None)


def test_an_administrator_cannot_switch_mfa_on_for_somebody_else(monkeypatch):
    from fastapi import HTTPException
    from models import UserUpdate
    ar = _auth_routes_with(monkeypatch, {
        "SELECT nom, prenom, role": {"nom": "X", "prenom": "Y", "role": "FINANCE", "actif": True},
        "SELECT mfa_secret": {"mfa_secret": None},
    })
    monkeypatch.setattr(ar, "exe", lambda *a, **k: pytest.fail("must not write"))
    fn = ar.update_user
    while hasattr(fn, "__wrapped__"):
        fn = fn.__wrapped__
    with pytest.raises(HTTPException) as e:
        fn(5, UserUpdate(mfa_enabled=True), db=None, user={"id": 1, "role": "ADMIN"})
    assert e.value.status_code == 400


def test_admin_cannot_deactivate_himself_or_the_last_admin(monkeypatch):
    from fastapi import HTTPException
    from models import UserUpdate
    ar = _auth_routes_with(monkeypatch, {
        "SELECT nom, prenom, role": {"nom": "X", "prenom": "Y", "role": "ADMIN", "actif": True},
        "COUNT(*) AS n": {"n": 0},
    })
    monkeypatch.setattr(ar, "exe", lambda *a, **k: pytest.fail("must not write"))
    fn = ar.update_user
    while hasattr(fn, "__wrapped__"):
        fn = fn.__wrapped__
    with pytest.raises(HTTPException):
        fn(1, UserUpdate(actif=False), db=None, user={"id": 1, "role": "ADMIN"})        # himself
    with pytest.raises(HTTPException):
        fn(2, UserUpdate(role="FINANCE"), db=None, user={"id": 1, "role": "ADMIN"})     # last admin demoted
