"""One list of roles, used by every layer; a mistyped role string anywhere is a failing test, not a silent denial."""
import ast
import json
import os
import re

import pytest
from fastapi import HTTPException

import access_policy
import auth
from auth import RBAC_ROLES
from pin_policy import validate_role

BACKEND = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ROOT = os.path.abspath(os.path.join(BACKEND, ".."))
REAL = set(RBAC_ROLES)


# ── the layers agree on the catalogue ────────────────────────────────────────────────────────

def test_access_policy_knows_exactly_the_catalogue_roles():
    assert set(access_policy.ALL_ROLES) == REAL


def test_frontend_menu_names_only_catalogue_roles():
    src = open(os.path.join(ROOT, "frontend-v2/src/app/nav.ts"), encoding="utf-8").read()
    block = re.search(r"export const ROLE_PAGES: Record<string, string\[\]> = \{(.*?)\n\}", src, re.S).group(1)
    keys = {k.upper() for k in re.findall(r"^\s{2}(\w+):", block, re.M)}
    assert keys and keys <= REAL, keys - REAL


@pytest.mark.parametrize("lang", ["fr", "en", "ar"])
def test_every_role_has_a_label_in_every_language(lang):
    cat = json.load(open(os.path.join(ROOT, f"frontend-v2/src/i18n/{lang}.json"), encoding="utf-8"))
    missing = [r for r in REAL if f"usr.role.{r}" not in cat]
    assert not missing, missing


# ── no mistyped role string ──────────────────────────────────────────────────────────────────

def _py_files():
    for root, _, files in os.walk(BACKEND):
        if any(x in root for x in ("tests", "__pycache__", "migrations", "venv")):
            continue
        for f in files:
            if f.endswith(".py"):
                yield os.path.relpath(os.path.join(root, f), BACKEND).replace(os.sep, "/")


def _strings(node):
    """The string constants of a literal list / tuple / set (None if it holds anything else)."""
    if isinstance(node, (ast.List, ast.Tuple, ast.Set)) and node.elts and all(isinstance(e, ast.Constant) and isinstance(e.value, str) for e in node.elts):
        return [e.value for e in node.elts]
    return None


def mistyped_roles():
    bad = []
    for rel in _py_files():
        tree = ast.parse(open(os.path.join(BACKEND, rel), encoding="utf-8").read())
        for n in ast.walk(tree):
            vals = _strings(n)
            if vals and any(v in REAL for v in vals):                               # a role list: every member must be a role
                bad += [f"{rel}:{n.lineno} {v!r} in a role list" for v in vals if v not in REAL]
            if isinstance(n, ast.Call) and getattr(n.func, "id", getattr(n.func, "attr", "")) == "require_roles_decorator" and n.args:
                vals = _strings(n.args[0])
                bad += [f"{rel}:{n.lineno} {v!r} in require_roles_decorator" for v in (vals or []) if v not in REAL]
            if isinstance(n, ast.Compare) and "role" in ast.unparse(n.left).lower():   # user.get("role") == "X" / role in ("A", "B")
                for comp in n.comparators:
                    vals = [comp.value] if isinstance(comp, ast.Constant) and isinstance(comp.value, str) else (_strings(comp) or [])
                    bad += [f"{rel}:{n.lineno} {v!r} compared with a role" for v in vals if v.isupper() and v not in REAL and len(v) > 3]
    return sorted(set(bad))


def test_no_mistyped_role_name_in_the_backend():
    assert mistyped_roles() == [], "a role string that is not in RBAC_ROLES never matches anyone (silent denial or silent gap)"


def test_the_scan_really_catches_a_typo():
    src = 'from fastapi import Depends\nx = ["ADMIN", "MANAGGER"]\ny = require_roles_decorator(["FINANCES"])\nok = user.get("role") == "DIRECTION"'
    tree = ast.parse(src)
    lists = [_strings(n) for n in ast.walk(tree) if _strings(n)]
    assert ["ADMIN", "MANAGGER"] in lists and any(v not in REAL for vs in lists for v in vs)


# ── what the shared helpers allow, frozen ────────────────────────────────────────────────────

def allowed_by(dep):
    ok = set()
    for role in sorted(REAL) + ["QUALITY", "USER", ""]:
        try:
            dep({"role": role, "id": 1})
            ok.add(role)
        except HTTPException:
            pass
    return ok


def test_require_admin_is_admin_only():
    assert allowed_by(auth.require_admin) == {"ADMIN"}


def test_require_manager_or_admin_includes_supervisor():
    """The name is misleading: it has always let SUPERVISOR through (access_policy narrows it per route)."""
    assert allowed_by(auth.require_manager_or_admin) == {"ADMIN", "MANAGER", "SUPERVISOR"}


def test_require_any_role_refuses_unknown_and_legacy_roles():
    assert allowed_by(auth.require_any_role) == REAL


def test_require_roles_decorator_allows_exactly_the_listed_roles():
    dep = auth.require_roles_decorator(["FINANCE", "MANAGER"])
    assert allowed_by(lambda u: dep(user=u)) == {"FINANCE", "MANAGER"}


# ── levels only limit who can hand out which role ────────────────────────────────────────────

@pytest.mark.parametrize("actor,target,allowed", [
    ("ADMIN", "ADMIN", True), ("ADMIN", "MANAGER", True),
    ("MANAGER", "FINANCE", True), ("MANAGER", "OPERATOR", True), ("MANAGER", "MANAGER", False), ("MANAGER", "ADMIN", False),
    ("FINANCE", "OPERATOR", True), ("FINANCE", "SUPERVISOR", False), ("FINANCE", "FINANCE", False),
    ("OPERATOR", "OPERATOR", False),
])
def test_nobody_hands_out_a_role_at_or_above_their_own(actor, target, allowed):
    if allowed:
        assert validate_role(target, actor) == target
    else:
        with pytest.raises(HTTPException) as e:
            validate_role(target, actor)
        assert e.value.status_code == 403


def test_levels_never_decide_access_to_a_route():
    """The levels are not a permission hierarchy: no dependency turns `level >= X` into access. Outside auth.py only
    two files read the catalogue at all: role assignment (pin_policy) and the role list for the UI (auth_routes)."""
    src = open(os.path.join(BACKEND, "auth.py"), encoding="utf-8").read()
    guards = src.split("RBAC_ROLES = {")[1].split("OIDC_CACHE_TTL")[0]
    assert not re.search(r'\["level"\]|\.get\("level"', guards)
    readers = [rel for rel in _py_files() if rel != "auth.py" and "RBAC_ROLES" in open(os.path.join(BACKEND, rel), encoding="utf-8").read()]
    assert sorted(readers) == ["pin_policy.py", "routes/auth_routes.py"]


def test_the_over_threshold_approver_is_a_real_role():
    from routes.achats.da import THRESHOLD_APPROVER_ROLES
    assert set(THRESHOLD_APPROVER_ROLES) <= REAL and THRESHOLD_APPROVER_ROLES == ("ADMIN",)
