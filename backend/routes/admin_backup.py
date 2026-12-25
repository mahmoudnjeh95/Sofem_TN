"""Admin backup endpoints for manual downloads and local scheduled saves."""

from __future__ import annotations

import logging
import os
import tempfile
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from auth import require_admin
from backup_utils import build_backup_filename, create_backup
from database import get_db, q, serialize
from routes.settings import get_all_settings

logger = logging.getLogger(__name__)


router = APIRouter(prefix="/api/admin/backups", tags=["admin-backups"])


def _remove_file(path: str) -> None:
    try:
        Path(path).unlink(missing_ok=True)
    except OSError:
        pass


@router.get("/status", dependencies=[Depends(require_admin)])
def backup_status(db=Depends(get_db)):
    """The last nightly backup proven to restore. ``en_retard``: more than two days ago. None: never reported yet."""
    r = q(db, """SELECT faite_le, nom, faite_le < CURRENT_TIMESTAMP - INTERVAL '50 hours' AS en_retard
                 FROM sauvegardes ORDER BY faite_le DESC LIMIT 1""", fetch_one=True)
    return serialize(r) if r else {"faite_le": None, "nom": None, "en_retard": False}


@router.get("/download", dependencies=[Depends(require_admin)])
def download_backup(db=Depends(get_db)):
    """Create a temporary backup and stream it to the browser for download."""
    try:
        logger.info("📥 Download backup requested")
        temp_dir = Path(tempfile.gettempdir()) / "sofem_backups"
        temp_dir.mkdir(parents=True, exist_ok=True)
        filename = build_backup_filename("sofem")
        output_path = temp_dir / filename

        create_backup(output_path)
        file_size = output_path.stat().st_size
        logger.info(f"📤 Backup ready for download: {file_size / (1024*1024):.2f}MB - {filename}")
        
        return FileResponse(
            path=str(output_path),
            media_type="application/sql",
            filename=filename,
            background=BackgroundTask(_remove_file, str(output_path)),
        )
    except Exception as e:
        logger.error(f"❌ Download backup error: {str(e)}")
        raise HTTPException(500, f"Erreur de sauvegarde: {str(e)}")


@router.post("/run", dependencies=[Depends(require_admin)])
def create_local_backup(db=Depends(get_db)):
    """Create a backup directly in the configured local folder."""
    try:
        logger.info("💾 Local backup (run) requested")
        settings = get_all_settings(db)
        backup_dir_value = (settings.get("backup_local_path") or os.environ.get("SOFEM_BACKUP_DIR") or "").strip()
        if not backup_dir_value:
            logger.warning("⚠️ Backup path not configured")
            raise HTTPException(400, "Veuillez définir le dossier local des sauvegardes dans Paramètres > Sauvegardes.")

        backup_dir = Path(backup_dir_value).expanduser()
        backup_dir.mkdir(parents=True, exist_ok=True)

        filename = build_backup_filename("sofem")
        output_path = backup_dir / filename
        create_backup(output_path)
        
        file_size = output_path.stat().st_size
        logger.info(f"✅ Local backup created: {file_size / (1024*1024):.2f}MB → {output_path}")
        return {"message": "Sauvegarde créée", "path": str(output_path), "filename": filename}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Local backup error: {str(e)}")
        raise HTTPException(500, f"Erreur de sauvegarde: {str(e)}")