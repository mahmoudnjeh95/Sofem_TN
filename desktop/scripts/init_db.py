"""
SOFEM MES Desktop — Database Bootstrap
Run once on first launch to create the database and apply the full schema.
Usage:
    python init_db.py --host localhost --port 5432 --user postgres --password sofem123
"""

import argparse
import os
import sys
import psycopg2
from psycopg2 import sql
from pathlib import Path

SCHEMA_FILE = Path(__file__).parent.parent / "sql" / "schema.sql"
DB_NAME = "sofem_mes"


def get_admin_conn(host, port, user, password, dbname="postgres"):
    return psycopg2.connect(
        host=host, port=port, user=user, password=password,
        dbname=dbname, connect_timeout=10
    )


def create_database(host, port, user, password):
    conn = get_admin_conn(host, port, user, password)
    conn.autocommit = True
    cur = conn.cursor()
    cur.execute("SELECT 1 FROM pg_database WHERE datname = %s", (DB_NAME,))
    if not cur.fetchone():
        cur.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(DB_NAME)))
        print(f"✅ Database '{DB_NAME}' created.")
    else:
        print(f"ℹ️  Database '{DB_NAME}' already exists.")
    cur.close()
    conn.close()


def apply_schema(host, port, user, password):
    if not SCHEMA_FILE.exists():
        print(f"⚠️  Schema file not found: {SCHEMA_FILE}")
        print("   Tables will be created automatically on first API request.")
        return

    conn = get_admin_conn(host, port, user, password, dbname=DB_NAME)
    conn.autocommit = True
    cur = conn.cursor()
    schema_sql = SCHEMA_FILE.read_text(encoding="utf-8")
    try:
        cur.execute(schema_sql)
        print("✅ Schema applied.")
    except Exception as e:
        print(f"⚠️  Schema apply warning (may be safe to ignore if tables exist): {e}")
    finally:
        cur.close()
        conn.close()


def seed_admin(host, port, user, password):
    """Insert default admin user if table is empty."""
    conn = get_admin_conn(host, port, user, password, dbname=DB_NAME)
    conn.autocommit = True
    cur = conn.cursor()
    try:
        cur.execute("SELECT COUNT(*) FROM users")
        if cur.fetchone()[0] == 0:
            from passlib.context import CryptContext
            pwd_ctx = CryptContext(schemes=["bcrypt"])
            hashed = pwd_ctx.hash("admin123")
            cur.execute(
                "INSERT INTO users (username, email, hashed_password, role, is_active) "
                "VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
                ("admin", "admin@sofem.tn", hashed, "admin", True)
            )
            print("✅ Default admin created  (admin / admin123) — change password after first login.")
        else:
            print("ℹ️  Users table not empty — skipping seed.")
    except Exception as e:
        print(f"⚠️  Seed skipped: {e}")
    finally:
        cur.close()
        conn.close()


def main():
    parser = argparse.ArgumentParser(description="SOFEM MES database initialisation")
    parser.add_argument("--host",     default=os.getenv("PG_HOST",     "localhost"))
    parser.add_argument("--port",     default=os.getenv("PG_PORT",     "5432"), type=int)
    parser.add_argument("--user",     default=os.getenv("PG_USER",     "postgres"))
    parser.add_argument("--password", default=os.getenv("PG_PASSWORD", "sofem123"))
    args = parser.parse_args()

    print(f"\n🔧 SOFEM MES — Initialisation base de données")
    print(f"   Hôte   : {args.host}:{args.port}")
    print(f"   Compte : {args.user}\n")

    create_database(args.host, args.port, args.user, args.password)
    apply_schema(args.host, args.port, args.user, args.password)
    seed_admin(args.host, args.port, args.user, args.password)
    print("\n✅ Initialisation terminée.\n")


if __name__ == "__main__":
    main()
