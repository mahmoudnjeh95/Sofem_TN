"""Run the real backend (and the built /app frontend) on a THROWAWAY embedded PostgreSQL.

Never touches Neon/production: it starts its own database in a temp dir and deletes it on exit.
Seeds one admin (username "admin", PIN 4821) so you can sign in at http://localhost:8765/app/.

    pip install pgserver
    cd frontend-v2 && npm run build      # so /app is served
    python backend/tests/live_server.py [port]

Against a COPY of real data (e.g. a Neon branch) instead of the embedded database:

    LIVE_DATABASE_URL="postgresql://..." LIVE_CONFIRM_COPY=1 python backend/tests/live_server.py [port]

The backend runs its normal startup migrations on that database, and a test admin
("livetest", PIN 4821) is added; existing users are left untouched. NEVER point this at production:
it refuses to start without LIVE_CONFIRM_COPY=1, and LIVE_REFUSE_HOST (comma-separated host fragments,
e.g. the production endpoint name) blocks known production hosts.
"""
import glob
import os
import sys
import tempfile

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
BACKEND = os.path.join(ROOT, "backend")
sys.path.insert(0, BACKEND)
os.chdir(BACKEND)

import psycopg2  # noqa: E402
from urllib.parse import urlparse  # noqa: E402

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
EXTERNAL = os.environ.get("LIVE_DATABASE_URL")

if EXTERNAL:
    host = urlparse(EXTERNAL).hostname or ""
    if os.environ.get("LIVE_CONFIRM_COPY") != "1":
        sys.exit("Refusing to run against an external database without LIVE_CONFIRM_COPY=1 (it must be a COPY, e.g. a Neon branch).")
    for frag in filter(None, (x.strip() for x in os.environ.get("LIVE_REFUSE_HOST", "").split(","))):
        if frag in host:
            sys.exit(f"Refusing: host {host} matches LIVE_REFUSE_HOST ({frag}). This looks like production.")
    uri = EXTERNAL
    print("external database (copy):", host, flush=True)
else:
    import pgserver  # noqa: E402
    tmp = tempfile.mkdtemp(prefix="sofem_live_")
    srv = pgserver.get_server(tmp, cleanup_mode="delete")
    uri = srv.get_uri()
    print("embedded postgres:", uri.split("@")[-1], flush=True)

os.environ["DATABASE_URL"] = uri
os.environ.setdefault("SECRET_KEY", "live-test-secret")
os.environ["ALLOWED_HOSTS"] = "localhost,127.0.0.1"


def apply_sql_files():
    """Same best-effort schema load as integration_check.py: full dump first, then PG-compatible migrations."""
    first = ["DEPLOY_POSTGRESQL14_COMPLETE_WITH_DATA.sql"]
    others = sorted(os.path.basename(p) for p in glob.glob(os.path.join(ROOT, "sql", "*.sql")))
    skip = ("CLEANUP", "IMPORT_", "TEST_", "FIX_", "DEPLOY_", "UPDATE_",
            "schema.sql", "schema_v2", "schema_v3", "schema_v4", "schema_v6", "schema_v7", "schema_v8",
            "schema_v9_of_completed_snapshot.sql", "schema_postgresql14_base")
    for f in first + [o for o in others if o not in first and not o.startswith(skip) and o not in skip]:
        conn = psycopg2.connect(uri)
        conn.autocommit = True
        try:
            conn.cursor().execute(open(os.path.join(ROOT, "sql", f), encoding="utf-8").read())
            print("  applied", f, flush=True)
        except Exception as e:
            print("  skipped", f, "->", str(e).splitlines()[0][:90], flush=True)
        finally:
            conn.close()


if not EXTERNAL:
    apply_sql_files()

import auth  # noqa: E402

c0 = psycopg2.connect(uri)
c0.autocommit = True
cur = c0.cursor()
if EXTERNAL:
    # Real data: keep every existing user, just add a known test admin.
    cur.execute("SELECT count(*) FROM users WHERE username='livetest'")
    if cur.fetchone()[0]:
        cur.execute("UPDATE users SET pin_hash=%s, role='ADMIN', actif=TRUE, mfa_enabled=FALSE WHERE username='livetest'", (auth.hash_pin("4821"),))
    else:
        cur.execute("INSERT INTO users (username,nom,prenom,role,pin_hash,actif) VALUES ('livetest','Live','Test','ADMIN',%s,TRUE)", (auth.hash_pin("4821"),))
    print("test admin: username 'livetest', PIN 4821", flush=True)
else:
    cur.execute("UPDATE users SET actif=FALSE")
    cur.execute("SELECT count(*) FROM users WHERE username='admin'")
    if cur.fetchone()[0]:
        cur.execute("UPDATE users SET pin_hash=%s, role='ADMIN', actif=TRUE, mfa_enabled=FALSE WHERE username='admin'", (auth.hash_pin("4821"),))
    else:
        cur.execute("INSERT INTO users (username,nom,prenom,role,pin_hash,actif) VALUES ('admin','Admin','Test','ADMIN',%s,TRUE)", (auth.hash_pin("4821"),))
c0.close()
print(f"ready: http://localhost:{PORT}/app/  (PIN 4821)", flush=True)

import uvicorn  # noqa: E402
import main  # noqa: E402

uvicorn.run(main.app, host="127.0.0.1", port=PORT, log_level="warning")
