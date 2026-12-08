"""Who can reach which API endpoint — measured on the real application, not read from comments.

    python scripts/access_matrix.py            # check: exit 1 if access changed since the contract
    python scripts/access_matrix.py --update   # after review: rewrite the contract and the document

Every /api endpoint is called as every role (database replaced by a tripwire, so nothing is read or
written). A role "reaches" an endpoint when no guard refuses it (not 401/403). The result is:

  backend/tests/access_contract.json   the reviewed contract (test_access_policy.py compares against it)
  docs/ACCESS_MATRIX.md                the same, readable: one section per role, then the full table
"""
import json
import os
import sys
from collections import defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "backend", "tests"))
os.environ.setdefault("SECRET_KEY", "access-matrix")
os.environ.setdefault("DATABASE_URL", "postgresql://u:p@localhost/db")

import logging  # noqa: E402
logging.disable(logging.CRITICAL)

from access_tools import ROLES, probe_matrix, reachable  # noqa: E402

CONTRACT = os.path.join(ROOT, "backend", "tests", "access_contract.json")
DOC = os.path.join(ROOT, "docs", "ACCESS_MATRIX.md")
LABEL = {"ADMIN": "Administrateur", "MANAGER": "Responsable", "SUPERVISOR": "Superviseur",
         "CHEF_ATELIER": "Chef d'atelier", "WAREHOUSE_MANAGER": "Chef magasin",
         "QUALITY_MANAGER": "Chef qualité", "FINANCE": "Finance", "OPERATOR": "Opérateur"}
SHORT = dict(zip(ROLES, "AMSCWQFO"))


def module_of(key):
    path = key.split(" ", 1)[1]
    parts = path.split("/")
    return parts[2] if len(parts) > 2 else path


def render(contract):
    by_role = defaultdict(list)
    for key, roles in contract.items():
        for r in roles:
            by_role[r].append(key)
    total = len(contract)
    lines = [
        "# Matrice d'accès — qui peut appeler quoi",
        "",
        "> Généré par `python scripts/access_matrix.py --update` : chaque endpoint est appelé avec chaque rôle "
        "sur l'application réelle. Ne pas modifier à la main. Les règles sont dans `backend/access_policy.py` "
        "(verrou 1) et sur chaque route (verrou 2) ; une requête doit passer les deux.",
        "",
        f"{total} endpoints. Lettres : " + ", ".join(f"**{SHORT[r]}** {LABEL[r]}" for r in ROLES) + ".",
        "",
        "## Par rôle",
        "",
        "| Rôle | Endpoints atteints | Lecture | Écriture |",
        "|---|---:|---:|---:|",
    ]
    for r in ROLES:
        keys = by_role[r]
        reads = sum(1 for k in keys if k.startswith("GET "))
        lines.append(f"| {LABEL[r]} (`{r}`) | {len(keys)} | {reads} | {len(keys) - reads} |")
    for r in ROLES:
        if r == "ADMIN":
            continue
        lines += ["", f"### {LABEL[r]} (`{r}`)", ""]
        mods = defaultdict(list)
        for k in sorted(by_role[r], key=lambda k: (k.split(" ", 1)[1], k)):
            mods[module_of(k)].append(k)
        if not mods:
            lines.append("_Aucun endpoint._")
        for m, keys in sorted(mods.items()):
            lines.append(f"- **{m}** : " + ", ".join(f"`{k}`" for k in keys))
    lines += ["", "## Table complète", "", "| Endpoint | " + " | ".join(SHORT[r] for r in ROLES) + " |",
              "|---|" + "|".join(":-:" for _ in ROLES) + "|"]
    for key in sorted(contract, key=lambda k: (k.split(" ", 1)[1], k)):
        roles = set(contract[key])
        lines.append(f"| `{key}` | " + " | ".join("●" if r in roles else "·" for r in ROLES) + " |")
    return "\n".join(lines) + "\n"


def main():
    contract = reachable(probe_matrix())
    if "--update" in sys.argv:
        with open(CONTRACT, "w", encoding="utf-8") as f:
            json.dump(dict(sorted(contract.items())), f, indent=1, ensure_ascii=False)
            f.write("\n")
        os.makedirs(os.path.dirname(DOC), exist_ok=True)
        with open(DOC, "w", encoding="utf-8") as f:
            f.write(render(contract))
        print(f"{len(contract)} endpoints written to {os.path.relpath(CONTRACT, ROOT)} and {os.path.relpath(DOC, ROOT)}")
        return 0
    old = json.load(open(CONTRACT, encoding="utf-8")) if os.path.exists(CONTRACT) else {}
    changed = sorted(k for k in set(old) | set(contract) if set(old.get(k, [])) != set(contract.get(k, [])))
    for k in changed:
        a, b = set(old.get(k, [])), set(contract.get(k, []))
        print(f"{k}: +{sorted(b - a)} -{sorted(a - b)}")
    print("access unchanged" if not changed else f"{len(changed)} endpoint(s) changed: review, then --update")
    return 1 if changed else 0


if __name__ == "__main__":
    sys.exit(main())
