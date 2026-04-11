"""SOFEM MES v6.0 — Auth Routes (patched)
Fix: login now auto-upgrades legacy SHA-256 PIN hashes to bcrypt transparently.
"""

import logging
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from database import get_db, q, exe, serialize, log_activity
from auth import (
    create_token, require_admin, get_current_user,
    hash_pin, verify_pin, is_legacy_hash, is_valid_bcrypt_hash,
)
from models import PINLogin, UserCreate, UserUpdate
from activity_logger import log_database_operation, log_delete, log_with_data, log_function_call
from datetime import datetime, timedelta

logger = logging.getLogger("sofem-mes")
router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login")
@log_function_call(action="LOGIN")
def login(data: PINLogin, db=Depends(get_db), request: Request = None):
    users = q(db, "SELECT * FROM users WHERE actif=TRUE")
    logger.info("Login attempt received")
    logger.debug(f"Active users count: {len(users) if users else 0}")
    
    matched = None
    should_rehash = False
    
    for u in users:
        username = u.get("username", "unknown")
        pin_hash = u.get("pin_hash")
        logger.debug(f"Checking user '{username}': has_pin_hash={bool(pin_hash)}")
        
        if pin_hash:
            is_valid, needs_rehash = verify_pin(data.pin, pin_hash)
            if is_valid:
                matched = u
                should_rehash = needs_rehash
                logger.info(f"✅ PIN matched for user '{username}' (rehash_needed={needs_rehash})")
                break
    
    if not matched:
        logger.error(f"❌ PIN incorrect - no user matched")
        raise HTTPException(401, "PIN incorrect")

    # ── Transparently upgrade/repair corrupted hashes ──
    try:
        if should_rehash or is_legacy_hash(matched["pin_hash"]):
            new_hash = hash_pin(data.pin)
            exe(db, "UPDATE users SET pin_hash=%s WHERE id=%s",
                (new_hash, matched["id"]))
            logger.info(f"✓ PIN hash updated to bcrypt for user {matched['id']}")
    except Exception as e:
        logger.warning(f"⚠️ Failed to update PIN hash: {e}")
        # Non-fatal — user is still authenticated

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
def create_user(data: UserCreate, db=Depends(get_db), user=Depends(require_admin), request: Request = None):
    # Auto-generate username from prenom + nom if not provided
    username = data.username or f"{data.prenom[0].lower()}.{data.nom.lower()}".replace(" ", "")
    ops_json = ','.join(str(op_id) for op_id in data.operations_ids) if data.operations_ids else None
    uid = exe(db, """
        INSERT INTO users (username,email,nom,prenom,role,pin_hash,operateur_id,operations_ids,actif)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (username, data.email, data.nom, data.prenom, data.role, hash_pin(data.pin), data.operateur_id, ops_json, data.actif))
    
    # Log the activity
    try:
        admin_id = user.get("id") if user else None
        admin_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
        
        log_activity(
            db, "CREATE", "USER", uid, data.nom,
            admin_id, admin_nom,
            new_value={
                "username": username,
                "nom": data.nom,
                "prenom": data.prenom,
                "email": data.email,
                "role": data.role,
                "operateur_id": data.operateur_id,
                "actif": data.actif
            },
            changes_summary=f"Utilisateur {data.nom} créé avec rôle {data.role}"
        )
        print(f"✓ [Auth] Activity logged for user creation: {data.nom}")
    except Exception as log_err:
        print(f"⚠️  [Auth] Failed to log user creation: {log_err}")
    
    return {"id": uid, "message": "Utilisateur créé"}


@router.put("/users/{uid}", dependencies=[Depends(require_admin)])
@log_with_data(action="UPDATE", entity_type="USER", entity_id_param="uid")
def update_user(uid: int, data: UserUpdate, db=Depends(get_db), user=Depends(require_admin), request: Request = None):
    # Get old values for logging
    old_user = q(db, "SELECT nom, prenom, role, pin_hash, actif, operateur_id FROM users WHERE id=%s", (uid,), fetch_one=True)
    if not old_user:
        raise HTTPException(404, "Utilisateur non trouvé")
    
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
    
    # Log the activity explicitly
    try:
        admin_id = user.get("id") if user else None
        admin_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
        
        log_activity(
            db, "UPDATE", "USER", uid, old_user.get("nom"),
            admin_id, admin_nom,
            old_value={"nom": old_user.get("nom"), "prenom": old_user.get("prenom"), "role": old_user.get("role"), "actif": old_user.get("actif")},
            new_value=data.dict(exclude_none=True),
            changes_summary=f"Utilisateur {old_user.get('nom')} mis à jour"
        )
        print(f"✓ [Auth] Activity logged for user update: uid={uid}")
    except Exception as log_err:
        print(f"⚠️  [Auth] Failed to log user update: {log_err}")
    
    return {"message": "Utilisateur mis à jour"}


@router.delete("/users/{uid}", dependencies=[Depends(require_admin)])
@log_delete(entity_type="USER")
def delete_user(uid: int, db=Depends(get_db), user=Depends(require_admin), request: Request = None):
    old_user = q(db, "SELECT nom, prenom, role FROM users WHERE id=%s", (uid,), fetch_one=True)
    exe(db, "UPDATE users SET actif=FALSE WHERE id=%s", (uid,))
    
    # Log the activity
    try:
        admin_id = user.get("id") if user else None
        admin_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
        
        log_activity(
            db, "DELETE", "USER", uid, old_user.get("nom") if old_user else "Unknown",
            admin_id, admin_nom,
            old_value={"actif": True},
            new_value={"actif": False},
            changes_summary=f"Utilisateur {old_user.get('nom') if old_user else 'inconnu'} désactivé"
        )
        print(f"✓ [Auth] Activity logged for user deletion: uid={uid}")
    except Exception as log_err:
        print(f"⚠️  [Auth] Failed to log user deletion: {log_err}")
    
    return {"message": "Utilisateur désactivé"}


# ════════════════════════════════════════════════════════════════════
# ACTIVITY LOG ENDPOINTS - Filter & Search
# ════════════════════════════════════════════════════════════════════

@router.get("/activity-logs", dependencies=[Depends(require_admin)])
def list_activity_logs(
    db=Depends(get_db),
    entity_type: str = Query(None, description="Filter by entity type: USER, MAINTENANCE, CONTROLE_QC, NON_CONFORMITE, MACHINE, MATERIAU, etc."),
    action: str = Query(None, description="Filter by action: CREATE, UPDATE, DELETE, CANCEL, LOGIN"),
    user_id: int = Query(None, description="Filter by user ID"),
    hours: int = Query(24, description="Show logs from last N hours (default: 24)"),
    limit: int = Query(100, description="Limit results (max: 500)"),
    offset: int = Query(0, description="Offset for pagination")
):
    """
    Filtered activity log query
    
    Example filters:
    - /activity-logs?entity_type=MAINTENANCE&action=CREATE
    - /activity-logs?user_id=5&hours=168
    - /activity-logs?entity_type=USER&action=UPDATE
    """
    limit = min(limit, 500)  # Cap at 500
    
    # Build WHERE clause dynamically
    where_clauses = []
    params = []
    
    # Time filter
    where_clauses.append("a.created_at > NOW() - INTERVAL '%s hours'")
    params.append(hours)
    
    if entity_type:
        where_clauses.append("a.entity_type = %s")
        params.append(entity_type)
    
    if action:
        where_clauses.append("a.action = %s")
        params.append(action)
    
    if user_id:
        where_clauses.append("a.user_id = %s")
        params.append(user_id)
    
    where_clause = " AND ".join(where_clauses)
    
    # Get total count
    count_query = f"SELECT COUNT(*) as cnt FROM activity_log a WHERE {where_clause}"
    total = q(db, count_query, params, fetch_one=True)["cnt"]
    
    # Get paginated results
    rows = q(db, f"""
        SELECT 
            a.id, a.action, a.entity_type, a.entity_id, a.document_numero,
            a.user_id, a.user_nom, a.old_value, a.new_value, a.changes_summary,
            a.created_at,
            u.nom as user_nom_db, u.prenom as user_prenom_db
        FROM activity_log a
        LEFT JOIN users u ON u.id = a.user_id
        WHERE {where_clause}
        ORDER BY a.created_at DESC
        LIMIT %s OFFSET %s
    """, params + [limit, offset])
    
    return serialize({
        "total": total,
        "offset": offset,
        "limit": limit,
        "rows": rows,
        "has_more": offset + limit < total
    })


@router.get("/activity-logs/stats", dependencies=[Depends(require_admin)])
def activity_log_stats(db=Depends(get_db), hours: int = Query(24)):
    """Get activity statistics for the last N hours"""
    stats = q(db, """
        SELECT 
            action, entity_type,
            COUNT(*) as count
        FROM activity_log
        WHERE created_at > NOW() - INTERVAL '%s hours'
        GROUP BY action, entity_type
        ORDER BY action, entity_type
    """ % hours)
    
    # Also get top users by activity
    top_users = q(db, """
        SELECT 
            user_nom, COUNT(*) as activity_count
        FROM activity_log
        WHERE created_at > NOW() - INTERVAL '%s hours' AND user_id IS NOT NULL
        GROUP BY user_nom
        ORDER BY activity_count DESC
        LIMIT 10
    """ % hours)
    
    return serialize({
        "by_action_type": stats,
        "top_active_users": top_users
    })


@router.get("/check-pin-hashes", dependencies=[Depends(require_admin)])
def check_pin_hashes(db=Depends(get_db)):
    """
    Admin endpoint: Check for malformed or invalid PIN hashes in database
    Returns list of users with problematic hashes
    """
    users = q(db, "SELECT id, username, nom, prenom, pin_hash FROM users WHERE pin_hash IS NOT NULL")
    
    issues = []
    ok_count = 0
    
    for u in users:
        pin_hash = u.get("pin_hash")
        user_id = u.get("id")
        username = u.get("username")
        user_display = f"{u.get('prenom', '')} {u.get('nom', '')}".strip() or username
        
        if is_valid_bcrypt_hash(pin_hash):
            ok_count += 1
        else:
            issues.append({
                "id": user_id,
                "username": username,
                "display_name": user_display,
                "hash_length": len(pin_hash) if pin_hash else 0,
                "hash_type": "bcrypt" if pin_hash and pin_hash.startswith(("$2a$", "$2b$")) else "unrecognized",
                "status": "MALFORMED" if pin_hash else "NULL"
            })
    
    return {
        "total_users_with_hashes": len(users),
        "valid_hashes": ok_count,
        "issues_found": len(issues),
        "problematic_users": issues
    }

