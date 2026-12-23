"""SOFEM MES v8.0 — Operation Types (catalog)"""

from fastapi import APIRouter, Depends, HTTPException, Request
from typing import Optional
from pydantic import BaseModel
from database import get_db, q, exe, serialize, exe_id
from auth import require_roles_decorator, require_manager_or_admin
from activity_logger import log_database_operation, log_with_data, log_delete

router = APIRouter(prefix="/api/operation-types", tags=["operation-types"])


class OpTypeCreate(BaseModel):
    nom: str
    description: Optional[str] = None
    ordre: int = 0

class OpTypeUpdate(BaseModel):
    nom: Optional[str] = None
    description: Optional[str] = None
    ordre: Optional[int] = None
    actif: Optional[bool] = None


@router.get("", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]))])
def list_op_types(db=Depends(get_db)):
    return serialize(q(db, """
        SELECT * FROM operation_types
        WHERE actif = TRUE
        ORDER BY ordre, nom
    """))


@router.get("/all", dependencies=[Depends(require_manager_or_admin)])
def list_all_op_types(db=Depends(get_db)):
    return serialize(q(db, "SELECT * FROM operation_types ORDER BY ordre, nom"))


@router.post("", status_code=201, dependencies=[Depends(require_manager_or_admin)])
@log_database_operation(action="CREATE", entity_type="OPERATION_TYPE")
def create_op_type(data: OpTypeCreate, db=Depends(get_db), request: Request = None):
    existing = q(db, "SELECT id FROM operation_types WHERE nom=%s", (data.nom,), fetch_one=True)
    if existing:
        raise HTTPException(400, f"Opération '{data.nom}' existe déjà")
    oid = exe_id(db, """
        INSERT INTO operation_types (nom, description, ordre)
        VALUES (%s, %s, %s)
    """, (data.nom, data.description, data.ordre))
    return {"id": oid, "message": f"Opération '{data.nom}' créée"}


@router.put("/{oid}", dependencies=[Depends(require_manager_or_admin)])
@log_with_data(action="UPDATE", entity_type="OPERATION_TYPE", entity_id_param="oid")
def update_op_type(oid: int, data: OpTypeUpdate, db=Depends(get_db), request: Request = None):
    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
        fields.append(f"{f}=%s"); vals.append(v)
    if not fields: raise HTTPException(400, "Aucune donnée")
    vals.append(oid)
    exe(db, f"UPDATE operation_types SET {','.join(fields)} WHERE id=%s", vals)
    return {"message": "Opération mise à jour"}


@router.delete("/{oid}", dependencies=[Depends(require_manager_or_admin)])
@log_delete(entity_type="OPERATION_TYPE")
def delete_op_type(oid: int, db=Depends(get_db), request: Request = None):
    # Soft delete — check if used in any OF
    in_use = q(db, """
        SELECT COUNT(*) n FROM of_operations
        WHERE operation_nom = (SELECT nom FROM operation_types WHERE id=%s)
    """, (oid,), fetch_one=True)["n"]
    if in_use > 0:
        # Just deactivate instead of hard delete
        exe(db, "UPDATE operation_types SET actif=FALSE WHERE id=%s", (oid,))
        return {"message": f"Opération désactivée ({in_use} OF(s) liés)"}
    exe(db, "DELETE FROM operation_types WHERE id=%s", (oid,))
    return {"message": "Opération supprimée"}
