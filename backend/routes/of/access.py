"""Who may see and change a work order (OF), in one place.

Every OF route (the OF itself, its operations, its materials, duplication) goes through
these helpers, so a role never gets a button that the server then refuses, and a
workshop chief can never reach, through a sub-route, an OF he cannot open.

Workshop chief (CHEF_ATELIER) scope: the OFs he leads (chef_projet_id = him) and the
OFs nobody leads yet (chef_projet_id IS NULL), which he can pick up. An OF led by
another chief is out of his scope.
"""
from typing import Optional

from fastapi import HTTPException

from database import q

# Who may change a work order (create, edit, operations, materials, duplicate, cancel).
OF_WRITE_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]
_SEE_ALL = ("ADMIN", "MANAGER", "SUPERVISOR")


def user_role(user: dict) -> str:
    return str((user or {}).get("role") or "").upper()


def user_numeric_id(user: dict) -> Optional[int]:
    raw = (user or {}).get("sub") or (user or {}).get("id")
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def chef_scope_sql(user: dict, alias: str = "o"):
    """SQL fragment (starting with ' AND') and params limiting a query on
    ordres_fabrication to the OFs this user may see. Empty for roles that see all."""
    if user_role(user) == "CHEF_ATELIER":
        uid = user_numeric_id(user)
        if uid is None:
            return " AND FALSE", []
        return f" AND ({alias}.chef_projet_id = %s OR {alias}.chef_projet_id IS NULL)", [uid]
    return "", []


def can_access_of(db, of_row: dict, user: dict) -> bool:
    role = user_role(user)
    if role in _SEE_ALL:
        return True
    if role == "CHEF_ATELIER":
        uid = user_numeric_id(user)
        lead = of_row.get("chef_projet_id")
        return uid is not None and (lead is None or int(lead) == uid)
    if role == "OPERATOR":
        operateur_id = (user or {}).get("operateur_id")
        if not operateur_id:
            return False
        linked = q(db, """
            SELECT 1 FROM of_operations op
            JOIN op_operateurs oo ON oo.of_operation_id = op.id
            WHERE op.of_id = %s AND oo.operateur_id = %s LIMIT 1
        """, (of_row.get("id"), operateur_id), fetch_one=True)
        return bool(linked)
    # Other office roles (quality, warehouse, finance) read OFs; the access policy
    # already decides which of them reach which route.
    return True


def load_of_for(db, of_id: int, user: dict, write: bool = False) -> dict:
    """The OF row, or 404 / 403. With write=True the role must also be an OF writer."""
    of = q(db, "SELECT * FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
    if not of:
        raise HTTPException(404, "OF non trouvé")
    if write and user_role(user) not in OF_WRITE_ROLES:
        raise HTTPException(403, "Accès refusé : modification des ordres de fabrication non autorisée pour votre rôle")
    if not can_access_of(db, of, user):
        raise HTTPException(403, "Accès refusé pour cet OF")
    return of


# ── Status machine ──────────────────────────────────────────────────────────
OF_STATUTS = ("DRAFT", "APPROVED", "IN_PROGRESS", "COMPLETED", "CANCELLED")
# Allowed moves. COMPLETED and CANCELLED are final: a cancelled OF has had its stock
# put back and its BL cancelled, so it can never silently restart.
OF_TRANSITIONS = {
    "DRAFT": {"APPROVED", "IN_PROGRESS", "CANCELLED"},
    "APPROVED": {"DRAFT", "IN_PROGRESS", "CANCELLED"},
    "IN_PROGRESS": {"COMPLETED", "CANCELLED"},
    "COMPLETED": set(),
    "CANCELLED": set(),
}


def check_of_transition(current: str, new: str):
    new = (new or "").upper()
    if new not in OF_STATUTS:
        raise HTTPException(400, f"Statut d'OF invalide : {new or '(vide)'}. Valeurs : {', '.join(OF_STATUTS)}")
    cur = (current or "DRAFT").upper()
    if new == cur:
        return new
    if new not in OF_TRANSITIONS.get(cur, set()):
        raise HTTPException(409, f"Passage de l'OF de « {cur} » à « {new} » impossible")
    return new
