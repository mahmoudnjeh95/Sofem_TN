"""SOFEM MES v6.0 — Machines (Commit 01 — ISO 9001 soft delete)"""

from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize, soft_delete, log_activity, cancel_document, exe_id
from auth import require_roles_decorator, get_current_user, require_any_role, require_manager_or_admin

# Machines page: workshop chief. The monitor (supervisor) and expenses per machine (warehouse,
# finance) read the list. Creating or retiring a machine stays with management and the chief.
MACHINE_READ_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "FINANCE"]
MACHINE_WRITE_ROLES = ["ADMIN", "MANAGER", "CHEF_ATELIER"]
from typing import Optional
from pydantic import BaseModel, Field
from models import MachineCreate, MachineUpdate, DeactivateRequest, CancelRequest
from activity_logger import log_database_operation, log_with_data, log_delete

router = APIRouter(prefix="/api/machines", tags=["machines"])


@router.get("", dependencies=[Depends(require_roles_decorator(MACHINE_READ_ROLES))])
def list_machines(show_inactive: bool = False, conn=Depends(get_db)):
    base = "" if show_inactive else "WHERE actif=TRUE OR actif IS NULL"
    rows = q(conn, f"SELECT * FROM machines {base} ORDER BY atelier, nom")
    return serialize(rows)


@router.get("/heures-echues", dependencies=[Depends(require_roles_decorator(MACHINE_READ_ROLES))])
def machines_due_by_hours(marge: float = 50, conn=Depends(get_db)):
    """Machines with an hour-based plan whose service is due: hours left (intervalle - (compteur - dernier
    entretien)) <= `marge`. Negative = overdue. Read-only; `heures_operations` is the information-only total
    of hours booked on completed operations of that machine (the counter itself is entered by hand)."""
    rows = q(conn, """
        SELECT m.id, m.code, m.nom, m.atelier, m.compteur_heures, m.intervalle_heures, m.dernier_entretien_heures,
               m.intervalle_heures - (m.compteur_heures - m.dernier_entretien_heures) AS heures_restantes,
               COALESCE((SELECT SUM(COALESCE(o.duree_reelle_heures, o.duree_reelle, 0)) FROM of_operations o
                          WHERE o.machine_id = m.id), 0) AS heures_operations
        FROM machines m
        WHERE (m.actif = TRUE OR m.actif IS NULL) AND COALESCE(m.intervalle_heures, 0) > 0
          AND m.intervalle_heures - (m.compteur_heures - m.dernier_entretien_heures) <= %s
        ORDER BY heures_restantes
    """, (marge,))
    return serialize(rows)


class MachineHeures(BaseModel):
    compteur_heures: Optional[float] = Field(None, ge=0, le=10_000_000)
    intervalle_heures: Optional[float] = Field(None, ge=0, le=10_000_000)   # 0 clears the hour plan
    dernier_entretien_heures: Optional[float] = Field(None, ge=0, le=10_000_000)
    entretien_fait: bool = False   # True: service done now -> dernier_entretien_heures = compteur_heures


@router.put("/{mid}/heures", dependencies=[Depends(require_roles_decorator(MACHINE_WRITE_ROLES))])
def update_machine_heures(mid: int, data: MachineHeures, request: Request,
                          conn=Depends(get_db), user=Depends(get_current_user)):
    """Set the hour counter / hour-based service plan, or record a service done at the current counter."""
    old = q(conn, "SELECT * FROM machines WHERE id=%s", (mid,), fetch_one=True)
    if not old: raise HTTPException(404, "Machine introuvable")
    compteur = data.compteur_heures if data.compteur_heures is not None else float(old.get("compteur_heures") or 0)
    sets = {}
    if data.compteur_heures is not None: sets["compteur_heures"] = data.compteur_heures
    if data.intervalle_heures is not None: sets["intervalle_heures"] = data.intervalle_heures or None
    if data.entretien_fait: sets["dernier_entretien_heures"] = compteur
    elif data.dernier_entretien_heures is not None: sets["dernier_entretien_heures"] = data.dernier_entretien_heures
    if not sets: raise HTTPException(400, "Aucune donnée")
    dernier = sets.get("dernier_entretien_heures", float(old.get("dernier_entretien_heures") or 0))
    if dernier > compteur:
        raise HTTPException(400, "Le dernier entretien ne peut pas dépasser le compteur d'heures")
    exe(conn, f"UPDATE machines SET {','.join(k + '=%s' for k in sets)} WHERE id=%s", [*sets.values(), mid])
    log_activity(conn, "UPDATE", "MACHINE", mid, old.get("code"),
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 old_value={k: old.get(k) for k in sets}, new_value=sets,
                 changes_summary=f"Machine {old.get('code')} : compteur d'heures mis à jour",
                 ip_address=request.client.host if request.client else None)
    return {"message": "Compteur d'heures mis à jour", **sets}


@router.get("/{mid}", dependencies=[Depends(require_roles_decorator(MACHINE_READ_ROLES))])
def get_machine(mid: int, conn=Depends(get_db), user=Depends(get_current_user)):
    row = q(conn, "SELECT * FROM machines WHERE id=%s", (mid,), fetch_one=True)
    if not row: raise HTTPException(404, "Machine introuvable")
    hist = q(conn, """
        SELECT om.*, o.nom as technicien_nom, o.prenom as technicien_prenom
        FROM ordres_maintenance om
        LEFT JOIN operateurs o ON o.id = om.technicien_id
        WHERE om.machine_id=%s ORDER BY om.created_at DESC LIMIT 10
    """, (mid,))
    row["historique_maintenance"] = hist
    return serialize(row)


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(MACHINE_WRITE_ROLES))])
@log_database_operation(action="CREATE", entity_type="MACHINE")
def create_machine(data: MachineCreate, request: Request,
                   conn=Depends(get_db), user=Depends(get_current_user)):
    if not data.code:
        count = q(conn, "SELECT COUNT(*) as c FROM machines", fetch_one=True)["c"]
        data.code = f"MCH-{count+1:04d}"
    mid = exe_id(conn, """
        INSERT INTO machines
            (code,nom,type,marque,modele,numero_serie,atelier,statut,date_acquisition,notes)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (data.code, data.nom, data.type, data.marque, data.modele,
          data.numero_serie, data.atelier, data.statut, data.date_acquisition, data.notes))

    log_activity(conn, "CREATE", "MACHINE", mid, data.code,
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 new_value=data.dict(), changes_summary=f"Machine {data.code} — {data.nom} créée",
                 ip_address=request.client.host if request.client else None)
    return {"id": mid, "message": "Machine créée"}


@router.put("/{mid}", dependencies=[Depends(require_roles_decorator(MACHINE_WRITE_ROLES))])
@log_with_data(action="UPDATE", entity_type="MACHINE", entity_id_param="mid")
def update_machine(mid: int, data: MachineUpdate, request: Request,
                   conn=Depends(get_db), user=Depends(get_current_user)):
    old = q(conn, "SELECT * FROM machines WHERE id=%s", (mid,), fetch_one=True)
    if not old: raise HTTPException(404, "Machine introuvable")

    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
        fields.append(f"{f}=%s"); vals.append(v)
    if not fields: raise HTTPException(400, "Aucune donnée")
    vals.append(mid)
    exe(conn, f"UPDATE machines SET {','.join(fields)} WHERE id=%s", vals)

    log_activity(conn, "UPDATE", "MACHINE", mid, old.get("code"),
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 old_value={f: old.get(f) for f in data.dict(exclude_none=True).keys()},
                 new_value=data.dict(exclude_none=True),
                 changes_summary=f"Machine {old.get('code')} mise à jour",
                 ip_address=request.client.host if request.client else None)
    return {"message": "Machine mise à jour"}


@router.delete("/{mid}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER"]))])
@log_delete(entity_type="MACHINE")
def deactivate_machine(mid: int, data: DeactivateRequest,
                       request: Request,
                       conn=Depends(get_db), user=Depends(get_current_user)):
    """
    ISO 9001 — machines are never physically deleted.
    Machine with active maintenance orders cannot be deactivated.
    """
    machine = q(conn, "SELECT * FROM machines WHERE id=%s", (mid,), fetch_one=True)
    if not machine: raise HTTPException(404, "Machine introuvable")

    active_om = q(conn, """
        SELECT COUNT(*) n FROM ordres_maintenance
        WHERE machine_id=%s AND statut IN ('PLANIFIE','EN_COURS')
    """, (mid,), fetch_one=True)
    if active_om and active_om["n"] > 0:
        raise HTTPException(400,
            f"Machine liée à {active_om['n']} ordre(s) de maintenance actif(s)")

    soft_delete(conn, "machines", mid,
                data.reason,
                user_id=user.get("id"),
                user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                entity_type="MACHINE",
                entity_numero=machine.get("code"))
    return {"message": f"Machine {machine.get('code')} désactivée"}


@router.get("/stats/overview", dependencies=[Depends(require_roles_decorator(MACHINE_WRITE_ROLES))])
def machines_stats(conn=Depends(get_db), user=Depends(get_current_user)):
    total      = q(conn, "SELECT COUNT(*) as c FROM machines WHERE actif=TRUE OR actif IS NULL", fetch_one=True)["c"]
    by_status  = q(conn, "SELECT statut, COUNT(*) as c FROM machines WHERE actif=TRUE OR actif IS NULL GROUP BY statut")
    en_maint   = q(conn, "SELECT COUNT(*) as c FROM ordres_maintenance WHERE statut IN ('PLANIFIE','EN_COURS')", fetch_one=True)["c"]
    return serialize({"total": total, "by_status": by_status, "en_maintenance": en_maint})
