"""Schema drift check: does a live database match what the migrations build?

Builds the schema the migrations produce on a throwaway PostgreSQL and compares it with a live database, object by object
(columns with type / nullability / default, indexes, constraints, triggers). Run it against production (read-only) before a release and
after a manual fix, so a column added by hand in the Neon console, or a migration that only ran in part, shows up.

    python backend/schema_diff.py --live "$PROD_DATABASE_URL"                 # reference built with pgserver (pip install pgserver)
    python backend/schema_diff.py --live "$PROD" --reference "$STAGING"       # or compare two databases
    python backend/schema_diff.py --live "$PROD" --allow-extra                # objects only in live are not an error

Only SELECTs are sent to the live database. Exit code 1 = differences (missing or different in live; extras too unless --allow-extra).
"""
from __future__ import annotations

import argparse
import re
import sys
import tempfile

import psycopg2

SKIP_TABLES = {"schema_migrations"}


def _norm(sql: str | None) -> str:
    """Whitespace, schema prefix and quoting differences are not differences."""
    s = re.sub(r"\s+", " ", (sql or "").strip())
    s = s.replace("public.", "").replace('"', "")
    return s


def snapshot(url: str) -> dict[str, str]:
    """{object key: normalised description} for the public schema."""
    out: dict[str, str] = {}
    with psycopg2.connect(url) as c, c.cursor() as cur:
        cur.execute("""
            SELECT table_name, column_name, udt_name, character_maximum_length, is_nullable, column_default
            FROM information_schema.columns c
            WHERE table_schema='public'
              AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE')
        """)
        for t, col, udt, ln, nullable, default in cur.fetchall():
            if t in SKIP_TABLES:
                continue
            # nextval('seq'::regclass) names the sequence: its name is not part of the contract
            d = re.sub(r"nextval\([^)]*\)", "nextval(seq)", _norm(default))
            out[f"column {t}.{col}"] = f"{udt}{f'({ln})' if ln else ''} {'NULL' if nullable == 'YES' else 'NOT NULL'} default={d or '-'}"
        cur.execute("SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname='public'")
        for t, name, definition in cur.fetchall():
            if t not in SKIP_TABLES:
                out[f"index {t}.{name}"] = _norm(definition)
        cur.execute("""
            SELECT cl.relname, co.conname, pg_get_constraintdef(co.oid)
            FROM pg_constraint co JOIN pg_class cl ON cl.oid = co.conrelid JOIN pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname='public'
        """)
        for t, name, definition in cur.fetchall():
            if t not in SKIP_TABLES:
                out[f"constraint {t}.{name}"] = _norm(definition)
        cur.execute("""
            SELECT cl.relname, t.tgname FROM pg_trigger t JOIN pg_class cl ON cl.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = cl.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal
        """)
        for t, name in cur.fetchall():
            if t not in SKIP_TABLES:
                out[f"trigger {t}.{name}"] = "present"
    return out


def diff(expected: dict[str, str], live: dict[str, str]) -> tuple[list[str], list[str], list[str]]:
    """(missing in live, different in live, only in live)."""
    missing = sorted(k for k in expected if k not in live)
    different = sorted(f"{k}\n      migrations: {expected[k]}\n      live:       {live[k]}" for k in expected if k in live and expected[k] != live[k])
    extra = sorted(k for k in live if k not in expected)
    return missing, different, extra


def build_reference() -> str:
    """Run every migration on a throwaway PostgreSQL (needs the optional pgserver package). Returns its URL."""
    try:
        import pgserver
    except ImportError:
        sys.exit("pgserver is not installed: `pip install pgserver`, or pass --reference <database url>")
    from migrate import run_migrations
    srv = pgserver.get_server(tempfile.mkdtemp(prefix="sofem_ref_"), cleanup_mode="delete")
    build_reference.server = srv      # keep it alive
    url = srv.get_uri()
    run_migrations(url)
    return url


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--live", required=True, help="database to check (read-only)")
    ap.add_argument("--reference", help="database to compare with; default: built from the migrations on a throwaway PostgreSQL")
    ap.add_argument("--allow-extra", action="store_true", help="objects that exist only in the live database are not an error")
    a = ap.parse_args(argv)
    expected = snapshot(a.reference or build_reference())
    missing, different, extra = diff(expected, snapshot(a.live))
    for title, items in (("MISSING in live", missing), ("DIFFERENT in live", different), ("ONLY in live", extra)):
        if items:
            print(f"\n{title} ({len(items)})")
            for i in items:
                print("  -", i)
    bad = bool(missing or different or (extra and not a.allow_extra))
    print("\nschema check:", "DRIFT FOUND" if bad else "live matches the migrations" + (f" ({len(extra)} extra objects ignored)" if extra else ""))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
