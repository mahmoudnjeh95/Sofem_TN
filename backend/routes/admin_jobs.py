"""Administrator view of the background jobs (failed e-mails, ...): list, retry, cancel."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

import jobs
from auth import require_admin
from database import serialize

router = APIRouter(prefix="/api/admin/jobs", tags=["admin-jobs"])


@router.get("", dependencies=[Depends(require_admin)])
def list_jobs(status: Optional[str] = Query(None), type: Optional[str] = Query(None, max_length=50),
              limit: int = Query(50, ge=1, le=200)):
    if status is not None and status not in jobs.STATUSES:
        raise HTTPException(400, f"Statut invalide ({', '.join(jobs.STATUSES)})")
    return {"stats": jobs.stats(), "jobs": serialize(jobs.list_jobs(status, type, limit))}


@router.post("/{job_id}/retry", dependencies=[Depends(require_admin)])
def retry(job_id: int):
    if not jobs.retry_job(job_id):
        raise HTTPException(409, "Seule une tâche en échec ou annulée peut être relancée")
    return {"ok": True}


@router.post("/{job_id}/cancel", dependencies=[Depends(require_admin)])
def cancel(job_id: int):
    if not jobs.cancel_job(job_id):
        raise HTTPException(409, "Seule une tâche en attente ou en échec peut être annulée")
    return {"ok": True}
