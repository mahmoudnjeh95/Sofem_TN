"""Which columns can each generic PUT write? Frozen, like the access matrix: a model that gains a field fails here.

The routes build ``UPDATE <table> SET col=%s, ...`` from the fields of a Pydantic model (never from the request's own
keys: no model accepts extra keys). So the writable columns of a route are exactly (model fields) AND (table columns).
Adding a field to a model therefore silently makes a column writable: this test makes that a reviewed decision.

After an INTENDED change: ``UPDATE_CONTRACT=1 pytest tests/test_update_columns.py``, then review the diff of
tests/update_columns_contract.json.
"""
import ast
import importlib
import json
import os
import re

import pytest

HERE = os.path.dirname(__file__)
BACKEND = os.path.abspath(os.path.join(HERE, ".."))
CONTRACT = os.path.join(HERE, "update_columns_contract.json")
SITE = re.compile(r"UPDATE (\w+) SET \{")

# Never writable through a generic update, whatever the model says.
NEVER = {"id", "numero", "version", "created_at", "created_by", "password_hash", "pin_hash", "pin_lookup", "mfa_secret",
         "mfa_backup_codes", "sso_subject", "sso_provider", "montant_paye"}

# Dynamic UPDATEs whose column names come from constants in the code, reviewed by hand (not from a request model).
INTERNAL = {
    "routes/paie.py:_save_employe": "columns are the fixed tuples _EMP_FIELDS + _EMP_EXTRA of the payroll module, not the request model",
    "routes/paie.py:_store_calc": "columns are the fixed _CALC_COLS tuple of the payroll engine",
}


def _route_files():
    for root, _, files in os.walk(os.path.join(BACKEND, "routes")):
        for f in files:
            if f.endswith(".py"):
                yield os.path.relpath(os.path.join(root, f), BACKEND).replace(os.sep, "/")


def discover():
    """{ 'routes/x.py:function': [(table, model class or None, allowed set literal or None)] } for every dynamic UPDATE."""
    found = {}
    for rel in _route_files():
        src = open(os.path.join(BACKEND, rel), encoding="utf-8").read()
        if "SET {" not in src:
            continue
        tree = ast.parse(src)
        mod = importlib.import_module(rel[:-3].replace("/", "."))
        for fn in (n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))):
            body = ast.get_source_segment(src, fn) or ""
            for m in SITE.finditer(body):
                model = None
                for a in fn.args.args:
                    k = getattr(mod, ast.unparse(a.annotation), None) if a.annotation is not None else None
                    if hasattr(k, "model_fields"):
                        model = k
                allowed = None
                for n in ast.walk(fn):                               # `allowed = {"a", "b"}` written in the function itself
                    if isinstance(n, ast.Assign) and any(getattr(t, "id", "") in ("allowed", "ALLOWED") for t in n.targets) \
                            and isinstance(n.value, ast.Set):
                        allowed = {e.value for e in n.value.elts}
                found.setdefault(f"{rel}:{fn.name}", set()).add((m.group(1), model, tuple(sorted(allowed)) if allowed else None))
    return found


def columns_of(app, table):
    return {r["column_name"] for r in app.sql(
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = %s", (table,))}


def current(app):
    out = {}
    for key, sites in discover().items():
        if key in INTERNAL:
            continue
        tables = {t for t, _, _ in sites}
        assert len(tables) == 1, (key, tables)
        table = tables.pop()
        models = {m for _, m, _ in sites if m is not None}
        allowed = next((a for _, _, a in sites if a), None)
        if models:
            (model,) = models
            writes = sorted(set(model.model_fields) & columns_of(app, table))
            out[key] = {"table": table, "source": f"model {model.__name__}", "writes": writes}
        elif allowed:
            out[key] = {"table": table, "source": "allowed set in the route", "writes": sorted(set(allowed) & columns_of(app, table))}
        else:
            out[key] = {"table": table, "source": "UNCLASSIFIED", "writes": []}
    return dict(sorted(out.items()))


def test_every_dynamic_update_is_classified(pg_app):
    now = current(pg_app)
    unclassified = [k for k, v in now.items() if v["source"] == "UNCLASSIFIED"]
    assert not unclassified, (
        f"{unclassified}: a dynamic UPDATE whose columns are not driven by a Pydantic model or an `allowed = {{...}}` set. "
        "Drive it from a model, or add it to INTERNAL with the reason it cannot take request keys.")
    for key in INTERNAL:
        assert key in discover(), f"{key} is listed in INTERNAL but no longer exists: remove it"


def test_no_update_model_accepts_unknown_keys(pg_app):
    for key, sites in discover().items():
        for _, model, _ in sites:
            if model is not None:
                assert model.model_config.get("extra", "ignore") in ("ignore", "forbid"), \
                    f"{key}: {model.__name__} accepts extra keys, which could become column names"


def test_no_generic_update_can_write_a_protected_column(pg_app):
    bad = {k: sorted(set(v["writes"]) & NEVER) for k, v in current(pg_app).items() if set(v["writes"]) & NEVER}
    assert not bad, f"protected columns writable through a generic update: {bad}"


def test_writable_columns_match_the_reviewed_contract(pg_app):
    now = current(pg_app)
    if os.environ.get("UPDATE_CONTRACT") == "1":
        with open(CONTRACT, "w", encoding="utf-8") as f:
            json.dump(now, f, indent=1, ensure_ascii=False, sort_keys=True)
            f.write("\n")
        pytest.skip("contract rewritten: review the diff")
    frozen = json.load(open(CONTRACT, encoding="utf-8"))
    lines = []
    for k in sorted(set(now) | set(frozen)):
        a, b = frozen.get(k), now.get(k)
        if a is None:
            lines.append(f"  {k}: NEW dynamic UPDATE writing {b['writes']}")
        elif b is None:
            lines.append(f"  {k}: no longer exists")
        elif a["writes"] != b["writes"]:
            gained, lost = sorted(set(b["writes"]) - set(a["writes"])), sorted(set(a["writes"]) - set(b["writes"]))
            lines.append(f"  {k} ({b['table']}): gained {gained} lost {lost}")
    assert not lines, "Writable columns changed. If intended: UPDATE_CONTRACT=1 pytest tests/test_update_columns.py, then review the diff.\n" + "\n".join(lines)
