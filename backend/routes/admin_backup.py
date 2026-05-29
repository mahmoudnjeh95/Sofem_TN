"""Admin backup endpoints for manual downloads and local scheduled saves."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from auth import require_admin
from backup_utils import build_backup_filename, create_backup
from database import get_db
from routes.settings import get_all_settings


router = APIRouter(prefix="/api/admin/backups", tags=["admin-backups"])


def _remove_file(path: str) -> None:
    try:
        Path(path).unlink(missing_ok=True)
    except OSError:
        pass


@router.get("/download", dependencies=[Depends(require_admin)])
def download_backup(db=Depends(get_db)):
    """Create a temporary backup and stream it to the browser for download."""
    build_backup_filename("sofem")
    temp_dir = Path(tempfile.gettempdir()) / "sofem_backups"
    temp_dir.mkdir(parents=True, exist_ok=True)
    filename = build_backup_filename("sofem")
    output_path = temp_dir / filename

    create_backup(output_path)
    return FileResponse(
        path=str(output_path),
        media_type="application/sql",
        filename=filename,
        background=BackgroundTask(_remove_file, str(output_path)),
    )


@router.post("/run", dependencies=[Depends(require_admin)])
def create_local_backup(db=Depends(get_db)):
    """Create a backup directly in the configured local folder."""
    settings = get_all_settings(db)
    backup_dir_value = (settings.get("backup_local_path") or os.environ.get("SOFEM_BACKUP_DIR") or "").strip()
    if not backup_dir_value:
        raise HTTPException(400, "Veuillez définir le dossier local des sauvegardes dans Paramètres > Sauvegardes.")

    backup_dir = Path(backup_dir_value).expanduser()
    backup_dir.mkdir(parents=True, exist_ok=True)

    filename = build_backup_filename("sofem")
    output_path = backup_dir / filename
    create_backup(output_path)

    return {"message": "Sauvegarde créée", "path": str(output_path), "filename": filename}