"""SOFEM MES v6.0 — Machines (Commit 01 — ISO 9001 soft delete)"""

from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize, soft_delete, log_activity, cancel_document, exe_id, atomic
from auth import require_roles_decorator, get_current_user, require_any_role, require_manager_or_admin

# Machines page: workshop chief. The monitor (supervisor) and expenses per machine (warehouse,
# finance) read the list. Creating or retiring a machine stays with management and the chief.
MACHINE_READ_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "FINANCE"]
MACHINE_WRITE_ROLES = ["ADMIN", "MANAGER", "CHEF_ATELIER"]
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field
from models import MachineCreate, MachineUpdate, DeactivateRequest, CancelRequest
from activity_logger import log_database_operation, log_with_data, log_delete

router = APIRouter(prefix="/api/machines", tags=["machines"])


# Hours booked automatically: completed operations of the machine that ended after the manual calibration
# (heures_base_at). duree_reelle is in MINUTES, duree_reelle_heures in hours; NULL duration counts 0, an
# operation without end time or machine is never counted. NULL heures_base_at (legacy) counts nothing.
_AUTO_HOURS = """COALESCE((SELECT SUM(COALESCE(o.duree_reelle_heures, o.duree_reelle / 60.0, 0)) FROM of_operations o
                          WHERE o.machine_id = m.id AND o.statut = 'COMPLETED' AND o.fin IS NOT NULL
                            AND m.heures_base_at IS NOT NULL AND o.fin > m.heures_base_at), 0)"""


def _with_hours(row: dict) -> dict:
    """Backward compatible: `compteur_heures` is now the TOTAL; `heures_base` is the manual base and
    `heures_auto` the hours added automatically since `heures_base_at`."""
    base = float(row.get("compteur_heures") or 0)
    auto = round(float(row.pop("heures_auto", 0) or 0), 1)
    row["heures_base"] = base
    row["heures_auto"] = auto
    row["compteur_heures"] = round(base + auto, 1)
    return row


@router.get("", dependencies=[Depends(require_roles_decorator(MACHINE_READ_ROLES))])
def list_machines(show_inactive: bool = False, conn=Depends(get_db)):
    base = "" if show_inactive else "WHERE actif=TRUE OR actif IS NULL"
    rows = q(conn, f"SELECT m.*, {_AUTO_HOURS} AS heures_auto FROM machines m {base} ORDER BY atelier, nom")
    return serialize([_with_hours(r) for r in rows])


@router.get("/heures-echues", dependencies=[Depends(require_roles_decorator(MACHINE_READ_ROLES))])
def machines_due_by_hours(marge: float = 50, conn=Depends(get_db)):
    """Machines with an hour-based plan whose service is due: hours left (intervalle - (total - dernier
    entretien)) <= `marge`. Negative = overdue. Read-only. `compteur_heures` is the total (manual base +
    `heures_auto` from completed operations since the calibration)."""
    rows = q(conn, f"""
        SELECT * FROM (
          SELECT m.id, m.code, m.nom, m.atelier, m.intervalle_heures, m.dernier_entretien_heures,
                 m.compteur_heures AS heures_base, {_AUTO_HOURS} AS heures_auto
          FROM machines m
          WHERE (m.actif = TRUE OR m.actif IS NULL) AND COALESCE(m.intervalle_heures, 0) > 0
        ) t
        WHERE t.intervalle_heures - (t.heures_base + t.heures_auto - t.dernier_entretien_heures) <= %s
        ORDER BY t.intervalle_heures - (t.heures_base + t.heures_auto - t.dernier_entretien_heures)
    """, (marge,))
    out = []
    for r in rows:
        base, auto = float(r["heures_base"] or 0), round(float(r["heures_auto"] or 0), 1)
        total = round(base + auto, 1)
        r.update(heures_base=base, heures_auto=auto, compteur_heures=total,
                 heures_operations=auto,
                 heures_restantes=round(float(r["intervalle_heures"]) - (total - float(r["dernier_entretien_heures"] or 0)), 1))
        out.append(r)
    return serialize(out)


class MachineHeures(BaseModel):
    compteur_heures: Optional[float] = Field(None, ge=0, le=10_000_000)
    intervalle_heures: Optional[float] = Field(None, ge=0, le=10_000_000)   # 0 clears the hour plan
    dernier_entretien_heures: Optional[float] = Field(None, ge=0, le=10_000_000)
    entretien_fait: bool = False   # True: service done now -> dernier_entretien_heures = compteur_heures


@router.put("/{mid}/heures", dependencies=[Depends(require_roles_decorator(MACHINE_WRITE_ROLES))])
def update_machine_heures(mid: int, data: MachineHeures, request: Request,
                          conn=Depends(get_db), user=Depends(get_current_user)):
    """Set the hour counter / hour-based service plan, or record a service done at the current counter."""
    old = q(conn, f"SELECT m.*, {_AUTO_HOURS} AS heures_auto FROM machines m WHERE m.id=%s", (mid,), fetch_one=True)
    if not old: raise HTTPException(404, "Machine introuvable")
    old = _with_hours(old)
    # The counter entered by hand IS the new total: it becomes the base and operations done before now are
    # absorbed in it (heures_base_at = now), so they are never added a second time.
    compteur = data.compteur_heures if data.compteur_heures is not None else float(old["compteur_heures"])
    sets = {}
    if data.compteur_heures is not None:
        sets["compteur_heures"] = data.compteur_heures
        sets["heures_base_at"] = datetime.now()
    if data.intervalle_heures is not None: sets["intervalle_heures"] = data.intervalle_heures or None
    if data.entretien_fait: sets["dernier_entretien_heures"] = compteur
    elif data.dernier_entretien_heures is not None: sets["dernier_entretien_heures"] = data.dernier_entretien_heures
    if not sets: raise HTTPException(400, "Aucune donnée")
    dernier = sets.get("dernier_entretien_heures", float(old.get("dernier_entretien_heures") or 0))
    total_after = float(sets.get("compteur_heures", old["compteur_heures"]))
    if dernier > total_after:
        raise HTTPException(400, "Le dernier entretien ne peut pas dépasser le compteur d'heures")
    exe(conn, f"UPDATE machines SET {','.join(k + '=%s' for k in sets)} WHERE id=%s", [*sets.values(), mid])
    log_activity(conn, "UPDATE", "MACHINE", mid, old.get("code"),
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 old_value={k: old.get(k) for k in sets}, new_value=serialize(dict(sets)),
                 changes_summary=f"Machine {old.get('code')} : compteur d'heures mis à jour",
                 ip_address=request.client.host if request.client else None)
    new_base = float(sets.get("compteur_heures", old["heures_base"]))
    auto = 0.0 if "compteur_heures" in sets else float(old["heures_auto"])
    resp = {k: v for k, v in sets.items() if k != "heures_base_at"}
    resp.update(compteur_heures=round(new_base + auto, 1), heures_base=new_base, heures_auto=auto)
    return {"message": "Compteur d'heures mis à jour", **resp}


_A_VENIR = """
    FROM of_operations o JOIN ordres_fabrication of2 ON of2.id = o.of_id
    LEFT JOIN produits p ON p.id = of2.produit_id
    WHERE o.machine_id=%s AND o.statut IN ('PENDING','IN_PROGRESS') AND of2.statut NOT IN ('COMPLETED','CANCELLED')"""


@router.get("/{mid}/operations", dependencies=[Depends(require_roles_decorator(MACHINE_WRITE_ROLES))])
def machine_operations(mid: int, conn=Depends(get_db), user=Depends(get_current_user)):
    """The work that waits for this machine (and what runs on it now), the most urgent order first."""
    from routes.of.access import chef_scope_sql
    scope, sp = chef_scope_sql(user, "of2")
    return serialize(q(conn, f"""
        SELECT o.id, o.nom AS operation_nom, o.statut, o.of_id, of2.numero AS of_numero, of2.date_echeance, p.nom AS produit_nom
        {_A_VENIR} {scope} ORDER BY (o.statut='IN_PROGRESS') DESC, of2.date_echeance NULLS LAST, of2.id, o.ordre""", [mid, *sp])) or []


class Transfert(BaseModel):
    vers: int
    operation_ids: List[int] = Field(min_length=1, max_length=500)


@router.post("/{mid}/transferer", dependencies=[Depends(require_roles_decorator(MACHINE_WRITE_ROLES))])
@atomic
def transferer_operations(mid: int, data: Transfert, conn=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    """Breakdown: the operations not started yet go to another machine. Planning slots are not moved (they need a free
    time on the other machine): their number is returned."""
    from routes.of.access import chef_scope_sql
    from routes.of.operations import check_machine_usable
    if data.vers == mid:
        raise HTTPException(400, "Choisissez une autre machine")
    cible = q(conn, "SELECT code, nom, actif FROM machines WHERE id=%s", (data.vers,), fetch_one=True)
    if not cible or cible.get("actif") is False:
        raise HTTPException(400, "Machine introuvable")
    check_machine_usable(conn, data.vers)
    source = q(conn, "SELECT code, nom FROM machines WHERE id=%s", (mid,), fetch_one=True)
    if not source:
        raise HTTPException(404, "Machine introuvable")
    scope, sp = chef_scope_sql(user, "of2")
    ops = q(conn, f"""SELECT o.id, o.of_id, of2.numero, o.nom {_A_VENIR} AND o.statut='PENDING' AND o.id = ANY(%s) {scope}
                      ORDER BY o.id FOR UPDATE OF o""", [mid, data.operation_ids, *sp]) or []
    if len(ops) != len(set(data.operation_ids)):
        raise HTTPException(409, "Une opération a démarré ou changé entre-temps : rechargez la liste")
    exe(conn, "UPDATE of_operations SET machine_id=%s WHERE id = ANY(%s)", (data.vers, [o["id"] for o in ops]))
    ofs = sorted({o["of_id"] for o in ops})
    for of_id in ofs:
        noms = ", ".join(o["nom"] for o in ops if o["of_id"] == of_id)
        log_activity(conn, "UPDATE", "OF", of_id, next(o["numero"] for o in ops if o["of_id"] == of_id), user.get("id"),
                     f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                     changes_summary=f"{noms} : machine {source.get('code') or source['nom']} → {cible.get('code') or cible['nom']}")
    creneaux = q(conn, """SELECT count(*) AS n FROM planning_production WHERE machine_id=%s AND of_id = ANY(%s)
                          AND statut NOT IN ('TERMINE','ANNULE') AND date_fin >= CURRENT_TIMESTAMP""", (mid, ofs), fetch_one=True)["n"]
    return {"deplacees": len(ops), "creneaux": creneaux}


@router.get("/{mid}", dependencies=[Depends(require_roles_decorator(MACHINE_READ_ROLES))])
def get_machine(mid: int, conn=Depends(get_db), user=Depends(get_current_user)):
    row = q(conn, f"SELECT m.*, {_AUTO_HOURS} AS heures_auto FROM machines m WHERE m.id=%s", (mid,), fetch_one=True)
    if not row: raise HTTPException(404, "Machine introuvable")
    _with_hours(row)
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
            (code,nom,type,marque,modele,numero_serie,atelier,statut,date_acquisition,notes,heures_base_at)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (data.code, data.nom, data.type, data.marque, data.modele,
          data.numero_serie, data.atelier, data.statut, data.date_acquisition, data.notes, datetime.now()))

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
