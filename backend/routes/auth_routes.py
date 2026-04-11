"""SOFEM MES v6.0 — Auth Routes (patched)
Fix: login now auto-upgrades legacy SHA-256 PIN hashes to bcrypt transparently.
"""

import logging
from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize
from auth import (
    create_token, require_admin, get_current_user,
    hash_pin, verify_pin, is_legacy_hash,
)
from models import PINLogin, UserCreate, UserUpdate
from activity_logger import log_database_operation, log_delete, log_with_data, log_function_call

logger = logging.getLogger("sofem-mes")
router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login")
@log_function_call(action="LOGIN")
def login(data: PINLogin, db=Depends(get_db), request: Request = None):
    users = q(db, "SELECT * FROM users WHERE actif=TRUE")
    logger.info("Login attempt received")
    logger.debug(f"Active users count: {len(users) if users else 0}")
    
    matched = None
    for u in users:
        username = u.get("username", "unknown")
        pin_hash = u.get("pin_hash")
        logger.debug(f"Checking user '{username}': has_pin_hash={bool(pin_hash)}")
        
        if pin_hash and verify_pin(data.pin, pin_hash):
            matched = u
            logger.info(f"✅ PIN matched for user '{username}'")
            break
    
    if not matched:
        logger.error(f"❌ PIN incorrect - no user matched")
        raise HTTPException(401, "PIN incorrect")

    # ── Transparently upgrade legacy SHA-256 hash to bcrypt ──
    if is_legacy_hash(matched["pin_hash"]):
        try:
            exe(db, "UPDATE users SET pin_hash=%s WHERE id=%s",
                (hash_pin(data.pin), matched["id"]))
        except Exception:
            pass  # non-fatal — user is still authenticated

    token = create_token(
        user_id=matched["id"],
        role=matched["role"],
        nom=matched["nom"],
        prenom=matched["prenom"],
        operateur_id=matched.get("operateur_id"),
    )
    return {
        "token": token,
        "role": matched["role"],
        "nom": matched["nom"],
        "prenom": matched["prenom"],
        "operateur_id": matched.get("operateur_id"),
    }


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    return user


@router.get("/users", dependencies=[Depends(require_admin)])
def list_users(db=Depends(get_db)):
    return serialize(q(db, "SELECT id,nom,prenom,role,operateur_id,operations_ids,actif,created_at FROM users ORDER BY role,nom"))


@router.post("/users", dependencies=[Depends(require_admin)], status_code=201)
@log_database_operation(action="CREATE", entity_type="USER")
def create_user(data: UserCreate, db=Depends(get_db), request: Request = None):
    # Auto-generate username from prenom + nom if not provided
    username = data.username or f"{data.prenom[0].lower()}.{data.nom.lower()}".replace(" ", "")
    ops_json = ','.join(str(op_id) for op_id in data.operations_ids) if data.operations_ids else None
    uid = exe(db, """
        INSERT INTO users (username,email,nom,prenom,role,pin_hash,operateur_id,operations_ids,actif)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (username, data.email, data.nom, data.prenom, data.role, hash_pin(data.pin), data.operateur_id, ops_json, data.actif))
    return {"id": uid, "message": "Utilisateur créé"}


@router.put("/users/{uid}", dependencies=[Depends(require_admin)])
@log_with_data(action="UPDATE", entity_type="USER", entity_id_param="uid")
def update_user(uid: int, data: UserUpdate, db=Depends(get_db), request: Request = None):
    fields, params = [], []
    if data.nom    is not None: fields.append("nom=%s");      params.append(data.nom)
    if data.prenom is not None: fields.append("prenom=%s");   params.append(data.prenom)
    if data.role   is not None: fields.append("role=%s");     params.append(data.role)
    if data.pin    is not None: fields.append("pin_hash=%s"); params.append(hash_pin(data.pin))
    if data.actif  is not None: fields.append("actif=%s");    params.append(data.actif)
    if data.operateur_id is not None: fields.append("operateur_id=%s"); params.append(data.operateur_id)
    if fields:
        params.append(uid)
        exe(db, f"UPDATE users SET {','.join(fields)} WHERE id=%s", params)
    
    # Handle operations assignment (linked directly to user, not to operator)
    if data.operations_ids is not None:
        ops_json = ','.join(str(op_id) for op_id in data.operations_ids) if data.operations_ids else None
        exe(db, "UPDATE users SET operations_ids=%s WHERE id=%s", (ops_json, uid))
    
    return {"message": "Utilisateur mis à jour"}


@router.delete("/users/{uid}", dependencies=[Depends(require_admin)])
@log_delete(entity_type="USER")
def delete_user(uid: int, db=Depends(get_db), request: Request = None):
    exe(db, "UPDATE users SET actif=FALSE WHERE id=%s", (uid,))
    return {"message": "Utilisateur désactivé"}
