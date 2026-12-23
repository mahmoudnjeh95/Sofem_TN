"""
SOFEM MES v6.0 — Planification Universelle
Types: PRODUCTION · MAINTENANCE · LIVRAISON · ACHAT · QUALITE · AUTRE
"""

from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, exe_id
from auth import require_roles_decorator
from models import PlanningCreate, PlanningUpdate

router = APIRouter(prefix="/api/planning", tags=["planning"])


def _run_migrations(conn):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


# Planning page: workshop chief (nav.ts). The supervisor reads it on the calendar.
_DEPS = [Depends(require_roles_decorator(["ADMIN", "MANAGER", "CHEF_ATELIER"]))]
_READ_DEPS = [Depends(require_roles_decorator(["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]))]


@router.get("", dependencies=_READ_DEPS)
def list_planning(conn=Depends(get_db)):
    _run_migrations(conn)
    rows = q(conn, """
        SELECT pp.*,
               of_.numero  AS of_numero,
               p.nom       AS produit_nom,
               m.nom       AS machine_nom,
               m.code      AS machine_code,
               op.nom      AS operateur_nom,
               op.prenom   AS operateur_prenom,
               mn.titre    AS maintenance_titre,
               bl.numero       AS bl_numero,
               bl.destinataire AS bl_destinataire,
               bc.numero       AS bc_numero,
               bc.fournisseur  AS bc_fournisseur
        FROM planning_production pp
        LEFT JOIN ordres_fabrication of_  ON of_.id  = pp.of_id
        LEFT JOIN produits           p    ON p.id    = of_.produit_id
        LEFT JOIN machines           m    ON m.id    = pp.machine_id
        LEFT JOIN operateurs         op   ON op.id   = pp.operateur_id
        LEFT JOIN ordres_maintenance mn   ON mn.id   = pp.maintenance_id
        LEFT JOIN bons_livraison     bl   ON bl.id   = pp.bl_id
        LEFT JOIN bons_commande      bc   ON bc.id   = pp.bc_id
        ORDER BY pp.date_debut ASC
    """)
    data = serialize(rows)
    if data is None:           return []
    if isinstance(data, dict): return [data]   # serialize() flattens single-row results
    return data


def _dt(v):
    from datetime import datetime, date
    if v is None or isinstance(v, datetime):
        return v
    if isinstance(v, date):
        return datetime(v.year, v.month, v.day)
    try:
        return datetime.fromisoformat(str(v).strip().replace("Z", "").replace(" ", "T")[:19])
    except ValueError:
        raise HTTPException(400, f"Date de créneau invalide : {v}")


def _check_slot(conn, slot: dict, exclude_id=None):
    """Same checks at creation and at every edit: dates in order, machine usable,
    no overlap on the machine (production/maintenance) nor for the operator."""
    deb, fin = _dt(slot.get("date_debut")), _dt(slot.get("date_fin"))
    if deb and fin and fin <= deb:
        raise HTTPException(400, "La fin du créneau doit être après son début")
    if (slot.get("statut") or "PLANIFIE") in ("TERMINE", "ANNULE"):
        return
    excl_sql, excl = ("AND id <> %s", [exclude_id]) if exclude_id else ("", [])
    mid, typ = slot.get("machine_id"), slot.get("type") or "PRODUCTION"
    if mid and typ == "PRODUCTION":
        m = q(conn, "SELECT code, nom, statut FROM machines WHERE id=%s", (mid,), fetch_one=True)
        st = ((m or {}).get("statut") or "").upper()
        if st in ("EN_PANNE", "EN_MAINTENANCE", "ARRETEE"):
            label = {"EN_PANNE": "en panne", "EN_MAINTENANCE": "en maintenance", "ARRETEE": "arrêtée"}[st]
            raise HTTPException(409, f"Machine {m.get('code') or m.get('nom')} {label} : elle ne peut pas recevoir de production")
    if mid and typ in ("PRODUCTION", "MAINTENANCE") and deb and fin:
        conflict = q(conn, f"""
            SELECT id FROM planning_production
            WHERE machine_id=%s AND type IN ('PRODUCTION','MAINTENANCE') AND statut NOT IN ('TERMINE','ANNULE')
              AND date_debut < %s AND date_fin > %s {excl_sql}
        """, [mid, fin, deb] + excl, fetch_one=True)
        if conflict:
            raise HTTPException(409, "Conflit: machine déjà occupée sur ce créneau")
    oid = slot.get("operateur_id")
    if oid and deb and fin:
        conflict = q(conn, f"""
            SELECT pp.id, m.code FROM planning_production pp LEFT JOIN machines m ON m.id = pp.machine_id
            WHERE pp.operateur_id=%s AND pp.statut NOT IN ('TERMINE','ANNULE')
              AND pp.date_debut < %s AND pp.date_fin > %s {excl_sql.replace('id', 'pp.id')}
        """, [oid, fin, deb] + excl, fetch_one=True)
        if conflict:
            ou = f" (machine {conflict['code']})" if conflict.get("code") else ""
            raise HTTPException(409, f"Conflit: l'opérateur est déjà planifié sur ce créneau{ou}")


@router.post("", status_code=201, dependencies=_DEPS)
def create_planning(data: PlanningCreate, conn=Depends(get_db)):
    _run_migrations(conn)
    _check_slot(conn, data.dict())

    pid = exe_id(conn, """
        INSERT INTO planning_production
          (type, titre, priorite, of_id, machine_id, operateur_id,
           maintenance_id, bl_id, bc_id,
           date_debut, date_fin, statut, notes)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (
        data.type, data.titre, data.priorite,
        data.of_id, data.machine_id, data.operateur_id,
        data.maintenance_id, data.bl_id, data.bc_id,
        data.date_debut, data.date_fin, data.statut, data.notes
    ))
    return {"id": pid, "message": "Créneau planifié"}


@router.put("/{pid}", dependencies=_DEPS)
def update_planning(pid: int, data: PlanningUpdate, conn=Depends(get_db)):
    cur = q(conn, "SELECT * FROM planning_production WHERE id=%s", (pid,), fetch_one=True)
    if not cur:
        raise HTTPException(404, "Créneau introuvable")
    # A link or a text sent empty is removed; the dates, type and status of a slot are never empty
    vidables = {"titre", "of_id", "machine_id", "operateur_id", "maintenance_id", "bl_id", "bc_id", "notes"}
    changes = {k: v for k, v in data.dict(exclude_unset=True).items() if v is not None or k in vidables}
    if not changes:
        raise HTTPException(400, "Aucune donnée")
    merged = {**cur, **changes}
    _check_slot(conn, merged, exclude_id=pid)
    fields = [f"{f}=%s" for f in changes]
    vals = list(changes.values()) + [pid]
    exe(conn, f"UPDATE planning_production SET {','.join(fields)} WHERE id=%s", vals)
    return {"message": "Créneau mis à jour"}


@router.delete("/{pid}", dependencies=_DEPS)
def delete_planning(pid: int, conn=Depends(get_db)):
    exe(conn, "DELETE FROM planning_production WHERE id=%s", (pid,))
    return {"message": "Créneau supprimé"}


@router.get("/gantt", dependencies=_READ_DEPS)
def gantt_data(conn=Depends(get_db)):
    _run_migrations(conn)
    rows = q(conn, """
        SELECT pp.id, pp.type, pp.titre, pp.priorite, pp.statut, pp.progression,
               pp.date_debut, pp.date_fin,
               of_.numero AS of_numero, p.nom AS produit_nom,
               m.nom AS machine_nom, m.id AS machine_id,
               op.nom AS operateur_nom, op.prenom AS operateur_prenom
        FROM planning_production pp
        LEFT JOIN ordres_fabrication of_ ON of_.id = pp.of_id
        LEFT JOIN produits           p   ON p.id   = of_.produit_id
        LEFT JOIN machines           m   ON m.id   = pp.machine_id
        LEFT JOIN operateurs         op  ON op.id  = pp.operateur_id
        WHERE pp.statut NOT IN ('ANNULE')
        ORDER BY pp.date_debut
    """)
    return serialize(rows)
