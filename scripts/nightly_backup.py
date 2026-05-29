#!/usr/bin/env python3
"""Nightly PostgreSQL backup job for SOFEM MES.

Run this from Windows Task Scheduler or cron. It reads the backup directory
from the admin settings table (backup_local_path) and falls back to
SOFEM_BACKUP_DIR or C:\SOFEM_BACKUPS.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import database_postgres as dbmod  # noqa: E402
from backup_utils import build_backup_filename, create_backup  # noqa: E402
from routes.settings import get_all_settings  # noqa: E402


def prune_old_backups(folder: Path, keep_count: int = 7) -> None:
    files = sorted(folder.glob("sofem_backup_*.sql"), key=lambda p: p.stat().st_mtime, reverse=True)
    for old_file in files[keep_count:]:
        try:
            old_file.unlink()
        except OSError:
            pass


def main() -> int:
    dbmod.init_postgres()
    conn = dbmod.connection_pool.getconn()
    try:
        settings = get_all_settings(conn)
        backup_dir_value = (settings.get("backup_local_path") or os.environ.get("SOFEM_BACKUP_DIR") or r"C:\SOFEM_BACKUPS").strip()
        backup_dir = Path(backup_dir_value).expanduser()
        backup_dir.mkdir(parents=True, exist_ok=True)

        filename = build_backup_filename("sofem")
        output_path = backup_dir / filename
        create_backup(output_path)

        keep_count = int(os.environ.get("SOFEM_BACKUP_KEEP", "7"))
        if keep_count > 0:
            prune_old_backups(backup_dir, keep_count)

        print(json.dumps({"status": "ok", "path": str(output_path), "keep_count": keep_count}, ensure_ascii=False))
        return 0
    finally:
        if conn and not conn.closed:
            dbmod.connection_pool.putconn(conn)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"Backup failed: {exc}", file=sys.stderr)
        raise SystemExit(1)