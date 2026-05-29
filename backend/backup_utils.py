"""Shared backup helpers for SOFEM MES."""

from __future__ import annotations

import os
import shutil
import subprocess
from datetime import datetime
from pathlib import Path


def build_backup_filename(prefix: str = "sofem") -> str:
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    return f"{prefix}_backup_{stamp}.sql"


def create_backup(output_path: str | Path, database_url: str | None = None) -> Path:
    """Create a PostgreSQL plain SQL dump with pg_dump."""
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)

    db_url = database_url or os.environ.get("DATABASE_URL")
    if not db_url:
        raise ValueError("DATABASE_URL environment variable not set")

    if shutil.which("pg_dump") is None:
        raise RuntimeError("pg_dump introuvable. Installez le client PostgreSQL sur cette machine.")

    command = [
        "pg_dump",
        "--no-owner",
        "--no-privileges",
        "--format=plain",
        "--file",
        str(target),
        db_url,
    ]

    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode != 0:
        message = (result.stderr or result.stdout or "pg_dump failed").strip()
        raise RuntimeError(message)

    return target