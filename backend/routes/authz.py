"""
Authorization — value-level approval authority (SAP-style amount thresholds).

Beyond page/role access, this gates *actions by amount*: a role may approve a
document only up to a configured ceiling. No configured row (or NULL) = unlimited,
so the feature is a no-op until an admin sets limits. ADMIN is always unlimited.

Usage from an approval/validation endpoint:
    from routes.authz import check_approval_authority
    check_approval_authority(db, user, "FACTURE", montant_ttc)   # raises 403 if over
"""
import logging
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, atomic
from auth import require_admin, require_any_role

logger = logging.getLogger("sofem-authz")
router = APIRouter(prefix="/api/authz", tags=["authz"])

# Document types that can carry an approval ceiling.
DOC_TYPES = ["DA", "BC", "FACTURE", "ECHEANCIER", "ENCAISSEMENT"]
# Where the ceiling is really applied today (issuing an invoice): the settings screen offers only these.
ENFORCED = {"FACTURE": ["MANAGER", "FINANCE", "SUPERVISOR"]}   # who issues or approves
# Roles that can be limited (ADMIN is always unlimited, so excluded).
LIMITABLE_ROLES = ["MANAGER", "FINANCE", "SUPERVISOR", "CHEF_ATELIER",
                   "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "OPERATOR"]


def get_role_limit(db, role: str, document_type: str):
    """Return the max amount for a role+doc, or None (unlimited / not configured)."""
    if not role:
        return None
    row = q(db, "SELECT max_amount FROM approval_limits WHERE role=%s AND document_type=%s",
            (role, (document_type or "").upper()), fetch_one=True)
    if not row:
        return None
    return row.get("max_amount")


def check_approval_authority(db, user: dict, document_type: str, amount):
    """Raise 403 if the user's role may not approve `amount` for this document type.

    No-op when the user is ADMIN, or when no limit is configured for the role/doc.
    """
    role = (user or {}).get("role")
    if role == "ADMIN":
        return
    limit = get_role_limit(db, role, document_type)
    if limit is None:
        return
    try:
        amt = float(amount or 0)
        lim = float(limit)
    except (TypeError, ValueError):
        return
    if amt > lim + 0.001:
        raise HTTPException(
            403,
            f"Montant {amt:.3f} TND dépasse votre plafond d'approbation "
            f"({lim:.3f} TND) pour {(document_type or '').upper()}. "
            f"L'approbation d'un responsable est requise.",
        )


@router.get("/approval-limits", dependencies=[Depends(require_any_role)])
def list_limits(db=Depends(get_db)):
    """List configured limits + the catalogue (roles/doc types) for the admin UI."""
    rows = serialize(q(db, """SELECT id, role, document_type, max_amount
                              FROM approval_limits ORDER BY document_type, role""")) or []
    if isinstance(rows, dict):
        rows = [rows]
    return {"limits": rows, "roles": LIMITABLE_ROLES, "document_types": DOC_TYPES, "enforced": ENFORCED}


@router.put("/approval-limits", dependencies=[Depends(require_admin)])
@atomic
def set_limits(data: dict, db=Depends(get_db)):
    """Upsert a batch of limits. max_amount null/blank clears it (= unlimited)."""
    items = data.get("limits") or []
    n = 0
    for it in items:
        role = (it.get("role") or "").strip().upper()
        dt = (it.get("document_type") or "").strip().upper()
        if role not in LIMITABLE_ROLES or dt not in DOC_TYPES:
            continue
        raw = it.get("max_amount")
        try:
            amt = None if raw in (None, "", "null") else round(float(raw), 3)
        except (TypeError, ValueError):
            raise HTTPException(400, "Plafond invalide")
        if amt is not None and not 0 <= amt < 1e12:
            raise HTTPException(400, "Plafond invalide")
        exe(db, """INSERT INTO approval_limits (role, document_type, max_amount)
                   VALUES (%s,%s,%s)
                   ON CONFLICT (role, document_type)
                   DO UPDATE SET max_amount=EXCLUDED.max_amount, updated_at=CURRENT_TIMESTAMP""",
            (role, dt, amt))
        n += 1
    return {"ok": True, "updated": n}
