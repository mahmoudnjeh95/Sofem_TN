"""SOFEM MES v6.0 — Opérateurs"""

from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize, log_activity
from auth import require_any_role, require_manager_or_admin, get_current_user, can_view_pricing
from models import OperateurCreate, OperateurUpdate
from activity_logger import log_database_operation, log_with_data, log_delete

router = APIRouter(prefix="/api/operateurs", tags=["operateurs"])


@router.get("")
def list_operateurs(role: str = None, user=Depends(get_current_user), db=Depends(get_db)):
    # Optional role filter: ?role=CHEF_ATELIER
    try:
        sql = "SELECT * FROM operateurs WHERE actif = TRUE"
        params = []
        if role:
            sql += " AND role = %s"
            params.append(role)
        sql += " ORDER BY nom"
        ops = q(db, sql, params or None)
    except Exception:
        # role column not migrated yet — return all
        ops = q(db, "SELECT * FROM operateurs WHERE actif = TRUE ORDER BY nom")
    ops = serialize(ops)
    if not can_view_pricing(user):
        for op in ops:
            op["taux_horaire"] = None
            op["taux_piece"] = None
            op["type_taux"] = None
    return ops


@router.get("/{op_id}", dependencies=[Depends(require_any_role)])
def get_operateur(op_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    op = q(db, "SELECT * FROM operateurs WHERE id=%s", (op_id,), fetch_one=True)
    if not op: raise HTTPException(404, "Opérateur introuvable")
    try:
        op["operations_recentes"] = q(db, """
            SELECT ops.nom operation_nom, ops.statut, ops.debut, ops.fin,
                   ops.duree_reelle, of2.numero of_numero
            FROM op_operateurs oo
            JOIN of_operations ops ON ops.id = oo.of_operation_id
            JOIN ordres_fabrication of2 ON of2.id = ops.of_id
            WHERE oo.operateur_id = %s
            ORDER BY ops.created_at DESC LIMIT 10
        """, (op_id,))
    except Exception:
        op["operations_recentes"] = []
    op = serialize(op)
    if not can_view_pricing(user):
        op["taux_horaire"] = None
        op["taux_piece"] = None
        op["type_taux"] = None
    return op


@router.post("", status_code=201, dependencies=[Depends(require_manager_or_admin)])
@log_database_operation(action="CREATE", entity_type="OPERATEUR")
def create_operateur(data: OperateurCreate, db=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    # Determine statut and actif values
    statut = data.statut or "ACTIF"
    actif = data.actif if data.actif is not None else (statut == "ACTIF")
    
    try:
        oid = exe(db, """
            INSERT INTO operateurs (nom,prenom,specialite,role,telephone,email,
                                    taux_horaire,taux_piece,type_taux,statut,actif)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        """, (data.nom, data.prenom, data.specialite, data.role,
              data.telephone, data.email,
              data.taux_horaire, data.taux_piece, data.type_taux, statut, actif))
    except Exception as e:
        # Try without statut column if it doesn't exist yet (backward compatibility)
        try:
            oid = exe(db, """
                INSERT INTO operateurs (nom,prenom,specialite,role,telephone,email,
                                        taux_horaire,taux_piece,type_taux,actif)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            """, (data.nom, data.prenom, data.specialite, data.role,
                  data.telephone, data.email,
                  data.taux_horaire, data.taux_piece, data.type_taux, actif))
        except Exception:
            # role column not yet migrated — insert without it
            oid = exe(db, """
                INSERT INTO operateurs (nom,prenom,specialite,telephone,email,
                                        taux_horaire,taux_piece,type_taux,actif)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
            """, (data.nom, data.prenom, data.specialite,
                  data.telephone, data.email,
                  data.taux_horaire, data.taux_piece, data.type_taux, actif))
    
    # Log the activity
    try:
        user_id = user.get("id") if user else None
        user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
        
        log_activity(
            db, "CREATE", "OPERATEUR", oid, f"{data.nom} {data.prenom}",
            user_id, user_nom,
            new_value={
                "nom": data.nom,
                "prenom": data.prenom,
                "specialite": data.specialite,
                "role": data.role,
                "taux_horaire": data.taux_horaire,
                "type_taux": data.type_taux
            },
            changes_summary=f"Opérateur {data.nom} {data.prenom} créé - Spécialité: {data.specialite}"
        )
        print(f"✓ [Operateurs] Activity logged for operateur creation: {data.nom}")
    except Exception as log_err:
        print(f"⚠️  [Operateurs] Failed to log operateur creation: {log_err}")
    
    return {"id": oid, "message": "Opérateur créé"}


@router.put("/{op_id}", dependencies=[Depends(require_manager_or_admin)])
@log_with_data(action="UPDATE", entity_type="OPERATEUR", entity_id_param="op_id")
def update_operateur(op_id: int, data: OperateurUpdate, db=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    # Get old values for logging
    old_op = q(db, "SELECT nom, prenom, specialite, role FROM operateurs WHERE id=%s", (op_id,), fetch_one=True)
    if not old_op:
        raise HTTPException(404, "Opérateur non trouvé")
    
    # Handle statut/actif synchronization
    data_dict = data.dict(exclude_none=True)
    
    # If statut is provided, also set actif accordingly
    if 'statut' in data_dict:
        statut = data_dict['statut']
        data_dict['actif'] = (statut == 'ACTIF')
    # If actif is provided without statut, convert to statut format
    elif 'actif' in data_dict:
        data_dict['statut'] = 'ACTIF' if data_dict['actif'] else 'INACTIF'
    
    fields, params = [], []
    for f, v in data_dict.items():
        fields.append(f"{f}=%s"); params.append(v)
    
    if not fields: raise HTTPException(400, "Aucune donnée")
    params.append(op_id)
    
    try:
        exe(db, f"UPDATE operateurs SET {','.join(fields)} WHERE id=%s", params)
    except Exception as e:
        # Retry without statut field if column not yet migrated
        safe_fields, safe_params = [], []
        for f, v in data_dict.items():
            if f in ["role", "statut"]: continue
            safe_fields.append(f"{f}=%s"); safe_params.append(v)
        if safe_fields:
            safe_params.append(op_id)
            exe(db, f"UPDATE operateurs SET {','.join(safe_fields)} WHERE id=%s", safe_params)
    
    # Log the activity
    try:
        user_id = user.get("id") if user else None
        user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
        
        log_activity(
            db, "UPDATE", "OPERATEUR", op_id, f"{old_op.get('nom')} {old_op.get('prenom')}",
            user_id, user_nom,
            old_value={"specialite": old_op.get("specialite"), "role": old_op.get("role")},
            new_value=data.dict(exclude_none=True),
            changes_summary=f"Opérateur {old_op.get('nom')} mis à jour"
        )
        print(f"✓ [Operateurs] Activity logged for operateur update: op_id={op_id}")
    except Exception as log_err:
        print(f"⚠️  [Operateurs] Failed to log operateur update: {log_err}")
    
    return {"message": "Opérateur mis à jour"}


@router.delete("/{op_id}", dependencies=[Depends(require_manager_or_admin)])
@log_delete(entity_type="OPERATEUR")
def delete_operateur(op_id: int, db=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    old_op = q(db, "SELECT nom, prenom FROM operateurs WHERE id=%s", (op_id,), fetch_one=True)
    
    # Try to set statut to INACTIF (new 4-status system), fall back to actif=FALSE
    try:
        exe(db, "UPDATE operateurs SET statut='INACTIF', actif=FALSE WHERE id=%s", (op_id,))
    except Exception:
        # Fallback for older database schema without statut column
        exe(db, "UPDATE operateurs SET actif=FALSE WHERE id=%s", (op_id,))
    
    # Log the activity
    try:
        user_id = user.get("id") if user else None
        user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
        
        log_activity(
            db, "DELETE", "OPERATEUR", op_id, f"{old_op.get('nom') if old_op else 'Unknown'} {old_op.get('prenom') if old_op else ''}".strip(),
            user_id, user_nom,
            old_value={"actif": True},
            new_value={"actif": False},
            changes_summary=f"Opérateur {old_op.get('nom') if old_op else 'inconnu'} désactivé"
        )
        print(f"✓ [Operateurs] Activity logged for operateur deletion: op_id={op_id}")
    except Exception as log_err:
        print(f"⚠️  [Operateurs] Failed to log operateur deletion: {log_err}")
    
    return {"message": "Opérateur désactivé"}
