#!/usr/bin/env python3
"""Generate the seed SQL of the financial-parameters catalogue (spec P0.8, Appendix C).

The catalogue lives in ``backend/payroll/catalogue.py``. The NEWEST migration that holds a block between
``-- BEGIN GENERATED CATALOGUE`` and ``-- END GENERATED CATALOGUE`` carries the current catalogue (the block
is idempotent: catalogue rows are upserted, seed values inserted only when missing), and
``backend/tests/test_payroll_engine.py`` fails if it differs. Released migrations are never edited: a
catalogue change after a release goes into a NEW migration — create it with the two marker lines, then
run this script (0034 = phase 0, 0035 = the accountant's review of phase 0, …).

    python scripts/gen_param_catalogue.py           # rewrite the block in the newest migration that has one
    python scripts/gen_param_catalogue.py --print   # print the block
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from payroll.catalogue import CATALOGUE, seed_rows  # noqa: E402

BEGIN = "-- BEGIN GENERATED CATALOGUE (scripts/gen_param_catalogue.py)"
END = "-- END GENERATED CATALOGUE"


def _latest() -> Path:
    found = [f for f in sorted((ROOT / "backend" / "migrations").glob("*.sql")) if BEGIN in f.read_text(encoding="utf-8")]
    return found[-1]


MIGRATION = _latest()


def lit(v) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    return "'" + str(v).replace("'", "''") + "'"


def value_sql(v) -> str:
    """A seed value: a literal, the company's current setting, or the current account of a role."""
    if isinstance(v, tuple) and v[0] == "SETTING":
        return (f"COALESCE(NULLIF(trim((SELECT valeur FROM settings WHERE cle = {lit(v[1])})), ''), {lit(v[2])})")
    if isinstance(v, tuple) and v[0] == "COMPTA":
        return (f"COALESCE((SELECT numero FROM compta_parametres WHERE role = {lit(v[1])} LIMIT 1), {lit(v[2])})")
    return lit(v)


def default_text(v) -> str:
    return v[2] if isinstance(v, tuple) else str(v)


def block() -> str:
    out = [BEGIN]
    out.append("INSERT INTO parametres_financiers_catalogue (cle, libelle_fr, sous_section, unite, type, valeurs_enum,\n"
               "    date_effet_requise, defaut, min, max, source_legale, a_confirmer, roles_edition, systeme, ordre, aide) VALUES")
    rows = []
    for p in CATALOGUE:
        enum = ",".join(p.enum) if p.enum else None
        rows.append("    (" + ", ".join([
            lit(p.cle), lit(p.libelle), lit(p.ss), lit(p.unite), lit(p.type), lit(enum), lit(p.dated),
            lit(default_text(p.defaut)), lit(p.min), lit(p.max), lit(p.source or None), lit(p.ac), lit(p.edit),
            lit(p.systeme), str(p.ordre), lit(p.aide or None)]) + ")")
    out.append(",\n".join(rows))
    out.append("ON CONFLICT (cle) DO UPDATE SET libelle_fr = EXCLUDED.libelle_fr, sous_section = EXCLUDED.sous_section,\n"
               "    unite = EXCLUDED.unite, type = EXCLUDED.type, valeurs_enum = EXCLUDED.valeurs_enum,\n"
               "    date_effet_requise = EXCLUDED.date_effet_requise, defaut = EXCLUDED.defaut, min = EXCLUDED.min,\n"
               "    max = EXCLUDED.max, source_legale = EXCLUDED.source_legale, roles_edition = EXCLUDED.roles_edition,\n"
               "    systeme = EXCLUDED.systeme, ordre = EXCLUDED.ordre, aide = EXCLUDED.aide;")
    out.append("")
    out.append("-- Seed values: never added twice, never overwriting a value already entered.")
    for p in CATALOGUE:
        for d, v, ac in seed_rows(p):
            out.append(
                "INSERT INTO parametres_financiers (cle, date_effet, valeur, source, a_confirmer)\n"
                f"SELECT {lit(p.cle)}, DATE {lit(d)}, {value_sql(v)}, {lit('Reprise initiale' + (' — ' + p.source if p.source else ''))}, {lit(ac)}\n"
                f"WHERE NOT EXISTS (SELECT 1 FROM parametres_financiers WHERE cle = {lit(p.cle)} AND date_effet = DATE {lit(d)} AND NOT annule);")
    out.append(END)
    return "\n".join(out) + "\n"


def current_block(text: str) -> str:
    i, j = text.index(BEGIN), text.index(END)
    return text[i:j + len(END)] + "\n"


def main() -> int:
    b = block()
    if "--print" in sys.argv:
        sys.stdout.write(b)
        return 0
    text = MIGRATION.read_text(encoding="utf-8")
    i, j = text.index(BEGIN), text.index(END)
    MIGRATION.write_text(text[:i] + b.rstrip("\n") + text[j + len(END):], encoding="utf-8")
    print(f"updated {MIGRATION.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
