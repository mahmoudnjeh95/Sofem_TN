"""
Approval workflow (park → approve).

Extends value-level authority (routes.authz): instead of hard-blocking an action
that exceeds a role's ceiling, the action is *parked* as a PENDING approval_request
that a manager approves or rejects. An APPROVED request authorises the original
action exactly once — the requester retries, the approval is CONSUMED, the action
proceeds. The approver must themselves have authority for the amount.

Integration from an endpoint:
    from routes.approvals import require_or_request_approval
    require_or_request_approval(db, user, "FACTURE", fid, numero, montant, "STATUT:ENVOYEE")
    # raises 409 (and creates/keeps a PENDING request) when approval is needed.
"""
import logging
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, log_activity
from auth import require_any_role, require_manager_or_admin, get_current_user, require_roles_decorator

# The approvals page (nav.ts): management, supervisor, finance. Amount ceilings still apply (authz.py).
APPROVER_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "FINANCE"]
require_approver = require_roles_decorator(APPROVER_ROLES)
from routes.authz import get_role_limit

logger = logging.getLogger("sofem-approvals")
router = APIRouter(prefix="/api/approvals", tags=["approvals"])

EPS = 0.001


def _list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    return [rows] if isinstance(rows, dict) else (rows if isinstance(rows, list) else [])


def _nom(user):
    return f"{(user or {}).get('prenom','')} {(user or {}).get('nom','')}".strip() or (user or {}).get("nom")


def _within_authority(db, role, document_type, amount):
    """True if `role` may approve `amount` of this document type."""
    if role == "ADMIN":
        return True
    limit = get_role_limit(db, role, document_type)
    if limit is None:
        return True
    try:
        return float(amount or 0) <= float(limit) + EPS
    except (TypeError, ValueError):
        return True


def require_or_request_approval(db, user, document_type, document_id,
                               document_numero, amount, action="VALIDATE"):
    """Allow the action, or park a PENDING request and raise 409.

    - Within authority → returns (caller proceeds).
    - An APPROVED request on file → consume it and return (caller proceeds).
    - Otherwise → ensure a PENDING request exists and raise 409.
    """
    role = (user or {}).get("role")
    document_type = (document_type or "").upper()
    if _within_authority(db, role, document_type, amount):
        return
    appr = q(db, """SELECT id, amount FROM approval_requests
                    WHERE document_type=%s AND document_id=%s AND action=%s AND statut='APPROVED'
                    ORDER BY id DESC LIMIT 1""",
             (document_type, document_id, action), fetch_one=True)
    # An approval covers the amount that was shown to the approver: raised since, it is asked again.
    if appr and float(amount or 0) <= float(appr["amount"] or 0) + EPS:
        exe(db, "UPDATE approval_requests SET statut='CONSUMED', updated_at=CURRENT_TIMESTAMP WHERE id=%s",
            (appr["id"],))
        return
    if appr:
        exe(db, "UPDATE approval_requests SET statut='CONSUMED', updated_at=CURRENT_TIMESTAMP WHERE id=%s", (appr["id"],))
    existing = q(db, """SELECT id FROM approval_requests
                        WHERE document_type=%s AND document_id=%s AND action=%s AND statut='PENDING'
                        LIMIT 1""", (document_type, document_id, action), fetch_one=True)
    if existing:
        exe(db, "UPDATE approval_requests SET amount=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s AND amount IS DISTINCT FROM %s",
            (amount, existing["id"], amount))
    else:
        exe(db, """INSERT INTO approval_requests
                   (document_type, document_id, document_numero, action, amount,
                    statut, requested_by, requested_by_nom, requested_role)
                   VALUES (%s,%s,%s,%s,%s,'PENDING',%s,%s,%s)""",
            (document_type, document_id, document_numero, action, amount,
             (user or {}).get("id"), _nom(user), role))
        log_activity(db, action="APPROVAL_REQUESTED", entity_type=document_type,
                     entity_id=document_id, entity_numero=document_numero,
                     user_id=(user or {}).get("id"), user_nom=_nom(user), user_role=role,
                     changes_summary=f"Approbation demandée ({action}) — {amount} TND")
    raise HTTPException(409, "Approbation requise — votre demande a été soumise à un responsable.")


@router.get("", dependencies=[Depends(require_approver)])
def list_requests(statut: str = "PENDING", db=Depends(get_db)):
    sql = "SELECT * FROM approval_requests"
    params = ()
    if statut and statut.upper() != "ALL":
        sql += " WHERE statut=%s"
        params = (statut.upper(),)
    sql += " ORDER BY created_at DESC, id DESC"
    return _list(q(db, sql, params))


@router.get("/pending-count", dependencies=[Depends(require_approver)])
def pending_count(db=Depends(get_db)):
    row = q(db, "SELECT COUNT(*) n FROM approval_requests WHERE statut='PENDING'", fetch_one=True)
    return {"count": int((row or {}).get("n") or 0)}


@router.post("/{req_id}/approve", dependencies=[Depends(require_approver)])
def approve(req_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    r = q(db, "SELECT * FROM approval_requests WHERE id=%s", (req_id,), fetch_one=True)
    if not r:
        raise HTTPException(404, "Demande introuvable")
    if r["statut"] != "PENDING":
        raise HTTPException(400, f"Demande déjà traitée ({r['statut']})")
    # The approver must have authority for the amount themselves.
    if not _within_authority(db, user.get("role"), r["document_type"], r["amount"]):
        raise HTTPException(403, "Votre plafond ne couvre pas ce montant — approbation par un niveau supérieur requise.")
    exe(db, """UPDATE approval_requests SET statut='APPROVED', decided_by=%s, decided_by_nom=%s,
                   decided_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
        (user.get("id"), _nom(user), req_id))
    log_activity(db, action="APPROVAL_GRANTED", entity_type=r["document_type"],
                 entity_id=r["document_id"], entity_numero=r["document_numero"],
                 user_id=user.get("id"), user_nom=_nom(user), user_role=user.get("role"),
                 changes_summary=f"Approbation accordée ({r['action']}) — {r['amount']} TND")
    return {"ok": True, "statut": "APPROVED"}


@router.post("/{req_id}/reject", dependencies=[Depends(require_approver)])
def reject(req_id: int, data: dict = None, user=Depends(get_current_user), db=Depends(get_db)):
    data = data or {}
    r = q(db, "SELECT * FROM approval_requests WHERE id=%s", (req_id,), fetch_one=True)
    if not r:
        raise HTTPException(404, "Demande introuvable")
    if r["statut"] != "PENDING":
        raise HTTPException(400, f"Demande déjà traitée ({r['statut']})")
    motif = (data.get("motif") or "").strip() or None
    exe(db, """UPDATE approval_requests SET statut='REJECTED', decided_by=%s, decided_by_nom=%s,
                   decided_at=CURRENT_TIMESTAMP, motif=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
        (user.get("id"), _nom(user), motif, req_id))
    log_activity(db, action="APPROVAL_REJECTED", entity_type=r["document_type"],
                 entity_id=r["document_id"], entity_numero=r["document_numero"],
                 user_id=user.get("id"), user_nom=_nom(user), user_role=user.get("role"),
                 changes_summary=f"Approbation refusée ({r['action']}) — {motif or 'sans motif'}")
    return {"ok": True, "statut": "REJECTED"}
