"""
SOFEM MES v4.0 — Contrôle Qualité & Non-Conformités
SMARTMOVE · Mahmoud Njeh
"""

from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize
from auth import require_any_role, require_manager_or_admin
from models import CQCreate, CQUpdate, NCCreate, NCUpdate
from activity_logger import log_database_operation, log_with_data, log_status_transition
from datetime import date

router = APIRouter(prefix="/api/qualite", tags=["qualite"])


# ── CONTRÔLES QUALITÉ ─────────────────────────────────────

@router.get("/controles")
def list_controles(conn=Depends(get_db), user=Depends(require_any_role)):
    rows = q(conn, """
        SELECT cq.*,
               of_.numero AS of_numero, of_.produit_id,
               p.nom as produit_nom,
               o.nom as operateur_nom, o.prenom as operateur_prenom
        FROM controles_qualite cq
        LEFT JOIN ordres_fabrication of_ ON of_.id = cq.of_id
        LEFT JOIN produits p ON p.id = of_.produit_id
        LEFT JOIN operateurs o ON o.id = cq.operateur_id
        ORDER BY cq.date_control DESC
    """)
    return serialize(rows)


@router.post("/controles", status_code=201)
@log_database_operation(action="CREATE", entity_type="CONTROLE_QC")
def create_controle(data: CQCreate, conn=Depends(get_db), user=Depends(require_any_role), request: Request = None):
    count = q(conn, "SELECT COUNT(*) as c FROM controles_qualite", fetch_one=True)["c"]
    cq_num = f"CQ-{date.today().year}-{count+1:04d}"
    cid = exe(conn, """
        INSERT INTO controles_qualite
        (cq_numero,of_id,type_controle,operateur_id,date_control,statut,
         quantite_controlée,quantite_conforme,quantite_rebut,notes)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (cq_num, data.of_id, data.type_controle, data.operateur_id,
          data.date_controle, data.statut, data.quantite_controlee,
          data.quantite_conforme, data.quantite_rebut, data.notes))
    return {"id": cid, "cq_numero": cq_num, "message": "Contrôle créé"}


@router.put("/controles/{cid}")
@log_with_data(action="UPDATE", entity_type="CONTROLE_QC", entity_id_param="cid")
def update_controle(cid: int, data: CQUpdate, conn=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    # Map Pydantic field names to actual DB column names (accent in DB column)
    FIELD_MAP = {"quantite_controlee": "quantite_controlée"}
    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
        db_col = FIELD_MAP.get(f, f)
        fields.append(f"{db_col}=%s")
        vals.append(v)
    if not fields:
        raise HTTPException(400, "Aucune donnée")
    vals.append(cid)
    exe(conn, f"UPDATE controles_qualite SET {','.join(fields)} WHERE id=%s", vals)
    return {"message": "Contrôle mis à jour"}


# ── NON-CONFORMITÉS ───────────────────────────────────────

@router.get("/nc")
def list_nc(conn=Depends(get_db), user=Depends(require_any_role)):
    rows = q(conn, """
        SELECT nc.*,
               cq.cq_numero,
               of_.numero AS of_numero,
               o.nom as responsable_nom, o.prenom as responsable_prenom
        FROM non_conformites nc
        LEFT JOIN controles_qualite cq ON cq.id = nc.cq_id
        LEFT JOIN ordres_fabrication of_ ON of_.id = nc.of_id
        LEFT JOIN operateurs o ON o.id = nc.responsable_id
        ORDER BY nc.date_detection DESC
    """)
    return serialize(rows)


@router.post("/nc", status_code=201)
@log_database_operation(action="CREATE", entity_type="NON_CONFORMITE")
def create_nc(data: NCCreate, conn=Depends(get_db), user=Depends(require_any_role), request: Request = None):
    count = q(conn, "SELECT COUNT(*) as c FROM non_conformites", fetch_one=True)["c"]
    nc_num = f"NC-{date.today().year}-{count+1:04d}"
    nid = exe(conn, """
        INSERT INTO non_conformites
        (nc_numero,cq_id,of_id,type_defaut,description,severite,action_corrective,responsable_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
    """, (nc_num, data.cq_id, data.of_id, data.type_defaut, data.description,
          data.gravite, data.action_corrective, data.responsable_id))
    return {"id": nid, "nc_numero": nc_num, "message": "Non-conformité créée"}


@router.put("/nc/{nid}")
@log_with_data(action="UPDATE", entity_type="NON_CONFORMITE", entity_id_param="nid")
def update_nc(nid: int, data: NCUpdate, conn=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    # Map Pydantic field names to DB columns
    FIELD_MAP = {"gravite": "severite", "statut": "resultat"}
    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
        db_col = FIELD_MAP.get(f, f)
        fields.append(f"{db_col}=%s")
        vals.append(v)
    if not fields:
        raise HTTPException(400, "Aucune donnée")
    vals.append(nid)
    exe(conn, f"UPDATE non_conformites SET {','.join(fields)} WHERE id=%s", vals)
    return {"message": "NC mise à jour"}


# ── STATS QUALITÉ ─────────────────────────────────────────

@router.get("/stats")
def qualite_stats(conn=Depends(get_db), user=Depends(require_manager_or_admin)):
    total_cq = q(conn, "SELECT COUNT(*) as c FROM controles_qualite", fetch_one=True)["c"]
    conformes = q(conn, "SELECT COUNT(*) as c FROM controles_qualite WHERE statut='CONFORME'", fetch_one=True)["c"]
    nc_ouvertes = q(conn, "SELECT COUNT(*) as c FROM non_conformites WHERE resultat IS NULL", fetch_one=True)["c"]
    nc_critiques = q(conn, "SELECT COUNT(*) as c FROM non_conformites WHERE severite='CRITIQUE' AND date_resolution IS NULL", fetch_one=True)["c"]
    taux_conformite = round((conformes / total_cq * 100), 1) if total_cq else 0
    nc_by_severite = q(conn, "SELECT severite, COUNT(*) as c FROM non_conformites GROUP BY severite")
    return serialize({
        "total_controles": total_cq,
        "conformes": conformes,
        "taux_conformite": taux_conformite,
        "nc_ouvertes": nc_ouvertes,
        "nc_critiques": nc_critiques,
        "nc_by_severite": nc_by_severite
    })
