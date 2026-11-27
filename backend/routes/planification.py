"""
SOFEM MES v6.0 — Planification Universelle
Types: PRODUCTION · MAINTENANCE · LIVRAISON · ACHAT · QUALITE · AUTRE
"""

from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize, exe_id
from auth import require_roles_decorator
from models import PlanningCreate, PlanningUpdate

router = APIRouter(prefix="/api/planning", tags=["planning"])

_MIGRATED = False

def _run_migrations(conn):
    global _MIGRATED
    if _MIGRATED:
        return
    migrations = [
        "ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS type VARCHAR(20) DEFAULT 'PRODUCTION'",
        "ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS titre VARCHAR(255)",
        "ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS priorite VARCHAR(10) DEFAULT 'NORMALE'",
        "ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS progression INT DEFAULT 0",
        "ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS maintenance_id INT",
        "ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS bl_id INT",
        "ALTER TABLE planning_production ADD COLUMN IF NOT EXISTS bc_id INT",
    ]
    for sql in migrations:
        try:
            exe(conn, sql)
        except Exception:
            pass
    _MIGRATED = True


_DEPS = [Depends(require_roles_decorator(["ADMIN", "MANAGER", "CHEF_ATELIER"]))]


@router.get("", dependencies=_DEPS)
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


@router.post("", status_code=201, dependencies=_DEPS)
def create_planning(data: PlanningCreate, conn=Depends(get_db)):
    _run_migrations(conn)
    # Conflict check only for production/maintenance on same machine
    if data.machine_id and data.type in ("PRODUCTION", "MAINTENANCE"):
        conflict = q(conn, """
            SELECT id FROM planning_production
            WHERE machine_id=%s AND statut NOT IN ('TERMINE','ANNULE')
              AND date_debut < %s AND date_fin > %s
        """, (data.machine_id, data.date_fin, data.date_debut), fetch_one=True)
        if conflict:
            raise HTTPException(409, "Conflit: machine déjà occupée sur ce créneau")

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
    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
        fields.append(f"{f}=%s")
        vals.append(v)
    if not fields:
        raise HTTPException(400, "Aucune donnée")
    vals.append(pid)
    exe(conn, f"UPDATE planning_production SET {','.join(fields)} WHERE id=%s", vals)
    return {"message": "Créneau mis à jour"}


@router.delete("/{pid}", dependencies=_DEPS)
def delete_planning(pid: int, conn=Depends(get_db)):
    exe(conn, "DELETE FROM planning_production WHERE id=%s", (pid,))
    return {"message": "Créneau supprimé"}


@router.get("/gantt", dependencies=_DEPS)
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
