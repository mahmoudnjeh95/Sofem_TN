"""
SOFEM MES v4.0 — Fournisseurs
SMARTMOVE · Mahmoud Njeh
"""

from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize
from auth import require_roles_decorator, require_manager_or_admin
from models import FournisseurCreate, FournisseurUpdate
from activity_logger import log_database_operation, log_with_data, log_delete
import logging

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/fournisseurs", tags=["fournisseurs"])

SUPPLIER_DB_FIELDS = {
    "code",
    "nom",
    "contact",
    "telephone",
    "email",
    "adresse",
    "ville",
    "matricule_fiscal",
    "statut",
    "notes",
}


@router.get("", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def list_fournisseurs(conn=Depends(get_db)):
    try:
        rows = q(conn, "SELECT * FROM fournisseurs ORDER BY nom")
        return serialize(rows)
    except Exception as e:
        logger.error(f"Error listing fournisseurs: {e}")
        return []


@router.get("/{fid}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def get_fournisseur(fid: int, conn=Depends(get_db), user=Depends(require_manager_or_admin)):
    row = q(conn, "SELECT * FROM fournisseurs WHERE id=%s", (fid,), fetch_one=True)
    if not row:
        raise HTTPException(404, "Fournisseur introuvable")
    # associated materiaux
    mats = q(conn, """
        SELECT m.code, m.nom, m.unite, mf.prix_unitaire, mf.delai_jours, mf.principal
        FROM materiau_fournisseurs mf
        JOIN materiaux m ON m.id = mf.materiau_id
        WHERE mf.fournisseur_id=%s
    """, (fid,))
    # purchase history
    purchases = q(conn, """
        SELECT bc.numero AS bc_numero, bc.statut, bc.created_at,
               SUM(bcl.quantite * bcl.prix_unitaire) as total_ht
        FROM bons_commande bc
        LEFT JOIN bc_lignes bcl ON bcl.bc_id = bc.id
        WHERE bc.fournisseur ILIKE %s
        GROUP BY bc.id, bc.numero, bc.statut, bc.created_at ORDER BY bc.created_at DESC LIMIT 10
    """, (f"%{row['nom']}%",))
    row["materiaux"] = mats
    row["historique_commandes"] = purchases
    return serialize(row)


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
@log_database_operation(action="CREATE", entity_type="FOURNISSEUR")
def create_fournisseur(data: FournisseurCreate, conn=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    if not data.code:
        count = q(conn, "SELECT COUNT(*) as c FROM fournisseurs", fetch_one=True)["c"]
        data.code = f"FOURN-{count+1:04d}"
    payload = data.dict(exclude_none=True)
    payload.pop("pays", None)
    payload = {k: v for k, v in payload.items() if k in SUPPLIER_DB_FIELDS}
    columns = ",".join(payload.keys())
    placeholders = ",".join(["%s"] * len(payload))
    fid = exe(conn, """
        INSERT INTO fournisseurs ({columns})
        VALUES ({placeholders})
    """.format(columns=columns, placeholders=placeholders), tuple(payload.values()))
    return {"id": fid, "message": "Fournisseur créé"}


@router.put("/{fid}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
@log_with_data(action="UPDATE", entity_type="FOURNISSEUR", entity_id_param="fid")
def update_fournisseur(fid: int, data: FournisseurUpdate, conn=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
        if f not in SUPPLIER_DB_FIELDS:
            continue
        fields.append(f"{f}=%s")
        vals.append(v)
    if not fields:
        raise HTTPException(400, "Aucune donnée")
    vals.append(fid)
    exe(conn, f"UPDATE fournisseurs SET {','.join(fields)} WHERE id=%s", vals)
    return {"message": "Fournisseur mis à jour"}


@router.delete("/{fid}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
@log_delete(entity_type="FOURNISSEUR")
def delete_fournisseur(fid: int, conn=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    exe(conn, "DELETE FROM fournisseurs WHERE id=%s", (fid,))
    return {"message": "Fournisseur supprimé"}
