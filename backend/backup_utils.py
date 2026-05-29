"""Shared backup helpers for SOFEM MES."""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
from datetime import datetime
from pathlib import Path

logger = logging.getLogger(__name__)


def build_backup_filename(prefix: str = "sofem") -> str:
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    return f"{prefix}_backup_{stamp}.sql"


def create_backup(output_path: str | Path, database_url: str | None = None) -> Path:
    """Create a PostgreSQL plain SQL dump with pg_dump."""
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    start_time = datetime.now()

    db_url = database_url or os.environ.get("DATABASE_URL")
    if not db_url:
        logger.error("DATABASE_URL not configured")
        raise ValueError("DATABASE_URL environment variable not set")

    if shutil.which("pg_dump") is None:
        logger.error("pg_dump not found in PATH")
        raise RuntimeError("pg_dump introuvable. Installez le client PostgreSQL sur cette machine.")

    logger.info(f"🔄 Starting backup: {target.name}")

    command = [
        "pg_dump",
        "--no-owner",
        "--no-privileges",
        "--format=plain",
        "--file",
        str(target),
        db_url,
    ]

    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=300)
        if result.returncode != 0:
            message = (result.stderr or result.stdout or "pg_dump failed").strip()
            logger.error(f"❌ Backup failed: {message}")
            raise RuntimeError(message)

        file_size = target.stat().st_size
        duration = (datetime.now() - start_time).total_seconds()
        size_mb = file_size / (1024 * 1024)
        logger.info(f"✅ Backup completed: {size_mb:.2f}MB in {duration:.1f}s → {target}")
        return target
    except subprocess.TimeoutExpired:
        logger.error("⏱️ Backup timeout (5min exceeded)")
        raise RuntimeError("Backup timeout après 5 minutes")