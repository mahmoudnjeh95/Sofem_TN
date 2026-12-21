"""Release safety for SQL migrations: every new migration says how to undo it, and none silently breaks the previous release.

The project has no down-migrations, and a deploy runs the migrations at startup BEFORE the new code serves traffic, so the
*previous* release may still be running (a second worker, a rollback) against the new schema. Two rules follow for every
migration numbered above ``LEGACY_UNTIL`` (older ones were written before this check and are left alone):

1. A header line ``-- rollback: <how to undo it>`` (``-- rollback: none, additive`` is fine for a new nullable column or table).
2. A statement the previous release cannot survive needs ``-- breaks-previous-release: <why it is safe / what must ship first>``:
   DROP TABLE / DROP COLUMN, RENAME, ALTER COLUMN ... TYPE, SET NOT NULL, ADD COLUMN ... NOT NULL without a DEFAULT, TRUNCATE.
   Do such a change in two releases (expand, then contract) instead whenever you can.

Run: ``python backend/migration_lint.py`` (CI does). Exit code 1 lists the problems.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"
LEGACY_UNTIL = 67   # 0001..0067 predate the check

_NAME = re.compile(r"^(\d{4})_.+\.sql$")
_ROLLBACK = re.compile(r"^\s*--\s*rollback[ \t]*:[ \t]*\S", re.I | re.M)
_BREAKS = re.compile(r"^\s*--\s*breaks-previous-release[ \t]*:[ \t]*\S", re.I | re.M)

# (label, pattern) matched against the SQL with comments and string literals removed
RISKY = [
    ("DROP TABLE", re.compile(r"\bDROP\s+TABLE\b", re.I)),
    ("DROP COLUMN", re.compile(r"\bDROP\s+COLUMN\b", re.I)),
    ("RENAME", re.compile(r"\bRENAME\s+(?:TO|COLUMN)\b", re.I)),
    ("ALTER COLUMN TYPE", re.compile(r"\bALTER\s+COLUMN\s+\S+\s+(?:SET\s+DATA\s+)?TYPE\b", re.I)),
    ("SET NOT NULL", re.compile(r"\bSET\s+NOT\s+NULL\b", re.I)),
    ("TRUNCATE", re.compile(r"\bTRUNCATE\b", re.I)),
    ("ADD COLUMN NOT NULL without DEFAULT",
     re.compile(r"\bADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?\S+\s+[^,;]*?\bNOT\s+NULL\b(?![^,;]*\bDEFAULT\b)(?<!DEFAULT)", re.I)),
]


def strip_sql(sql: str) -> str:
    """Remove comments and quoted strings (the keywords inside them are not statements)."""
    sql = re.sub(r"/\*.*?\*/", " ", sql, flags=re.S)
    sql = re.sub(r"--[^\n]*", " ", sql)
    sql = re.sub(r"\$\$.*?\$\$", " ", sql, flags=re.S)       # function bodies are checked by review, not by this lint
    return re.sub(r"'(?:[^']|'')*'", "''", sql)


def lint_text(name: str, sql: str) -> list[str]:
    m = _NAME.match(name)
    if not m or int(m.group(1)) <= LEGACY_UNTIL:
        return []
    problems = []
    if not _ROLLBACK.search(sql):
        problems.append(f"{name}: add a header line '-- rollback: <how to undo this migration>' ('-- rollback: none, additive' if nothing to undo)")
    body = strip_sql(sql)
    risky = [label for label, rx in RISKY if rx.search(body)]
    if risky and not _BREAKS.search(sql):
        problems.append(f"{name}: {', '.join(risky)} can break the previous release still running during a deploy or after a rollback; "
                        "split into expand/contract releases, or justify with '-- breaks-previous-release: <why it is safe>'")
    return problems


def lint_dir(directory: Path = MIGRATIONS_DIR) -> list[str]:
    out: list[str] = []
    for f in sorted(directory.glob("*.sql")):
        out += lint_text(f.name, f.read_text(encoding="utf-8"))
    return out


if __name__ == "__main__":
    errors = lint_dir()
    for e in errors:
        print("ERROR", e)
    print(f"migration lint: {'FAILED' if errors else 'ok'} ({len(list(MIGRATIONS_DIR.glob('*.sql')))} files, checks apply above 00{LEGACY_UNTIL})")
    sys.exit(1 if errors else 0)
