"""SOFEM MES v6.0 — Opérateurs"""

import logging
import re
logger = logging.getLogger("sofem-mes")
from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize, log_activity, exe_id, atomic
from auth import require_any_role, require_manager_or_admin, get_current_user, hash_pin, require_roles_decorator, forget_user

# Operators page (nav.ts): workshop chief. Forms of production, quality and payroll read the list.
OPERATOR_READ_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "QUALITY_MANAGER", "FINANCE"]
OPERATOR_WRITE_ROLES = ["ADMIN", "MANAGER", "CHEF_ATELIER"]
# Giving an operator a login account, or deleting one, stays with management.
OPERATOR_ADMIN_ROLES = ["ADMIN", "MANAGER"]
from models import OperateurCreate, OperateurUpdate, OperateurUserCreate
from activity_logger import log_database_operation, log_with_data, log_delete

router = APIRouter(prefix="/api/operateurs", tags=["operateurs"])

# Someone with one of these statuses no longer works here: the shop-floor login goes with them. On leave (CONGE) keeps it.
STATUTS_PARTIS = ("INACTIF", "RETRAITE", "SUSPENDU")


def _close_logins(db, op_id: int, who: str, user, request) -> dict:
    """Close the OPERATOR login(s) linked to an operator who leaves. An account with any other role is an office account
    (it may even be the last administrator): it is left open, and the caller is told."""
    closed, kept = [], []
    for u in q(db, "SELECT id, username, role FROM users WHERE operateur_id=%s AND actif=TRUE ORDER BY id", (op_id,)) or []:
        if u["role"] != "OPERATOR":
            kept.append(u["username"])
            continue
        exe(db, "UPDATE users SET actif=FALSE WHERE id=%s", (u["id"],))
        forget_user(u["id"], db)
        closed.append(u["username"])
        log_activity(db, "UPDATE", "USER", u["id"], u["username"], (user or {}).get("id"),
                     f"{(user or {}).get('prenom') or ''} {(user or {}).get('nom') or ''}".strip(), user_role=(user or {}).get("role"),
                     old_value={"actif": True}, new_value={"actif": False},
                     changes_summary=f"Compte {u['username']} fermé : l'opérateur {who} n'est plus en activité")
    msg = ""
    if closed:
        msg += f" Son compte de connexion ({', '.join(closed)}) est fermé."
    if kept:
        msg += f" Attention : le compte {', '.join(kept)} n'est pas un compte opérateur, il reste ouvert (page Utilisateurs)."
    return {"comptes_fermes": closed, "comptes_ouverts": kept, "message": msg}


def _closed_login(db, op_id: int):
    """Username of the operator's closed shop-floor login when there is no open account, else None."""
    row = q(db, """SELECT username FROM users u WHERE operateur_id=%s AND role='OPERATOR' AND actif=FALSE
                   AND NOT EXISTS (SELECT 1 FROM users a WHERE a.operateur_id=u.operateur_id AND a.actif=TRUE)
                   ORDER BY id DESC LIMIT 1""", (op_id,), fetch_one=True)
    return row["username"] if row else None


@router.get("", dependencies=[Depends(require_roles_decorator(OPERATOR_READ_ROLES))])
def list_operateurs(role: str = None, tous: bool = False, db=Depends(get_db)):
    """The active operators (every picker). ``tous=true``: also those on leave, suspended, retired or inactive (Operators page)."""
    try:
        sql = """
            SELECT o.*,
                   (SELECT u.id   FROM users u WHERE u.operateur_id = o.id AND u.actif = TRUE ORDER BY u.id LIMIT 1) AS user_id,
                   (SELECT u.role FROM users u WHERE u.operateur_id = o.id AND u.actif = TRUE ORDER BY u.id LIMIT 1) AS user_role,
                   (SELECT u.username FROM users u WHERE u.operateur_id = o.id AND u.role = 'OPERATOR' AND u.actif = FALSE
                      AND NOT EXISTS (SELECT 1 FROM users a WHERE a.operateur_id = o.id AND a.actif = TRUE)
                    ORDER BY u.id DESC LIMIT 1) AS compte_ferme
            FROM operateurs o
            WHERE (o.actif = TRUE OR %s)
        """
        params = [tous]
        if role:
            sql += " AND o.role = %s"
            params.append(role)
        sql += " ORDER BY o.nom"
        ops = q(db, sql, params)
    except Exception:
        ops = q(db, "SELECT * FROM operateurs WHERE (actif = TRUE OR %s) ORDER BY nom", (tous,))
    return serialize(ops)


@router.get("/{op_id}", dependencies=[Depends(require_roles_decorator(OPERATOR_READ_ROLES))])
def get_operateur(op_id: int, db=Depends(get_db)):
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
            ORDER BY COALESCE(ops.debut, of2.created_at) DESC NULLS LAST, ops.id DESC LIMIT 10
        """, (op_id,))
    except Exception as e:
        logger.warning(f"recent operations of operator {op_id}: {e}")
        op["operations_recentes"] = []
    return serialize(op)


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(OPERATOR_WRITE_ROLES))])
@log_database_operation(action="CREATE", entity_type="OPERATEUR")
@atomic
def create_operateur(data: OperateurCreate, db=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    # Determine statut and actif values
    statut = data.statut or "ACTIF"
    actif = data.actif if data.actif is not None else (statut == "ACTIF")
    # Rates left at 0 take the defaults from Paramètres > Finance
    from routes.settings import get_all_settings
    cfg = get_all_settings(db)
    def _default(key):
        try:
            return max(0.0, float(cfg.get(key) or 0))
        except (TypeError, ValueError):
            return 0.0
    if not data.taux_horaire:
        data.taux_horaire = _default("prix_horaire_defaut")
    if not data.taux_piece:
        data.taux_piece = _default("prix_piece_defaut")
    
    try:
        oid = exe_id(db, """
            INSERT INTO operateurs (nom,prenom,specialite,role,telephone,email,
                                    taux_horaire,taux_piece,type_taux,statut,actif)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        """, (data.nom, data.prenom, data.specialite, data.role,
              data.telephone, data.email,
              data.taux_horaire, data.taux_piece, data.type_taux, statut, actif))
    except Exception as e:
        # Try without statut column if it doesn't exist yet (backward compatibility)
        try:
            oid = exe_id(db, """
                INSERT INTO operateurs (nom,prenom,specialite,role,telephone,email,
                                        taux_horaire,taux_piece,type_taux,actif)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            """, (data.nom, data.prenom, data.specialite, data.role,
                  data.telephone, data.email,
                  data.taux_horaire, data.taux_piece, data.type_taux, actif))
        except Exception:
            # role column not yet migrated — insert without it
            oid = exe_id(db, """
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
        logger.info(f"✓ [Operateurs] Activity logged for operateur creation: {data.nom}")
    except Exception as log_err:
        logger.warning(f"⚠️  [Operateurs] Failed to log operateur creation: {log_err}")
    
    return {"id": oid, "message": "Opérateur créé"}


@router.put("/{op_id}", dependencies=[Depends(require_roles_decorator(OPERATOR_WRITE_ROLES))])
@log_with_data(action="UPDATE", entity_type="OPERATEUR", entity_id_param="op_id")
@atomic
def update_operateur(op_id: int, data: OperateurUpdate, db=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    # Get old values for logging
    old_op = q(db, "SELECT nom, prenom, specialite, role, statut, actif FROM operateurs WHERE id=%s FOR UPDATE", (op_id,), fetch_one=True)
    if not old_op:
        raise HTTPException(404, "Opérateur non trouvé")
    
    # Handle statut/actif synchronization
    data_dict = data.dict(exclude_none=True)
    for f in ("telephone", "email"):          # sent empty: cleared
        if f in data_dict:
            data_dict[f] = data_dict[f].strip() or None
    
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
        logger.info(f"✓ [Operateurs] Activity logged for operateur update: op_id={op_id}")
    except Exception as log_err:
        logger.warning(f"⚠️  [Operateurs] Failed to log operateur update: {log_err}")
    
    reply = {"message": "Opérateur mis à jour.", "comptes_fermes": [], "comptes_ouverts": [], "compte_ferme": None}
    before = old_op.get("statut") or ("ACTIF" if old_op.get("actif") is not False else "INACTIF")
    after = data_dict.get("statut", before)
    if after != before and after in STATUTS_PARTIS:
        res = _close_logins(db, op_id, f"{old_op.get('prenom')} {old_op.get('nom')}", user, request)
        reply.update(res, message=reply["message"] + res["message"])
    elif after != before and before in STATUTS_PARTIS:
        # Back at work: the login is never reopened behind anyone's back
        reply["compte_ferme"] = _closed_login(db, op_id)
        if reply["compte_ferme"]:
            reply["message"] += f" Son compte de connexion ({reply['compte_ferme']}) reste fermé : un administrateur peut le rouvrir (page Utilisateurs)."
    return reply


# Arabic letters -> Latin, the usual Tunisian spelling (enough for a login name anyone can type).
_AR = {"ا": "a", "أ": "a", "إ": "i", "آ": "a", "ب": "b", "ت": "t", "ث": "th", "ج": "j", "ح": "h", "خ": "kh",
       "د": "d", "ذ": "dh", "ر": "r", "ز": "z", "س": "s", "ش": "ch", "ص": "s", "ض": "dh", "ط": "t", "ظ": "dh",
       "ع": "a", "غ": "gh", "ف": "f", "ق": "k", "ك": "k", "ل": "l", "م": "m", "ن": "n", "ه": "h", "ة": "a",
       "و": "ou", "ي": "i", "ى": "a", "ئ": "i", "ؤ": "ou", "ء": ""}


def _latin(text) -> str:
    import unicodedata
    t = "".join(_AR.get(ch, ch) for ch in str(text or ""))
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", t.lower())


def latin_username(prenom, nom) -> str:
    """'هشام', 'بن عمار' -> 'hbenamar' ; 'Éric', 'Ben Salah' -> 'ebensalah'."""
    p, n = _latin(prenom), _latin(nom)
    return ((p[:1] + n) or p)[:30]


@router.post("/{op_id}/create-user", dependencies=[Depends(require_roles_decorator(OPERATOR_ADMIN_ROLES))])
def create_user_for_operateur(
    op_id: int, data: OperateurUserCreate,
    db=Depends(get_db), user=Depends(get_current_user), request: Request = None
):
    op = q(db, "SELECT * FROM operateurs WHERE id=%s", (op_id,), fetch_one=True)
    if not op:
        raise HTTPException(404, "Opérateur introuvable")
    if (op.get("statut") or ("ACTIF" if op.get("actif") is not False else "INACTIF")) in STATUTS_PARTIS:
        raise HTTPException(400, "Cet opérateur n'est plus en activité : remettez-le d'abord au statut « Actif »")

    existing = q(db, "SELECT id FROM users WHERE operateur_id=%s AND actif=TRUE", (op_id,), fetch_one=True)
    if existing:
        raise HTTPException(400, "Cet opérateur a déjà un compte utilisateur")

    from pin_policy import generate_unique_pin, new_pin_columns, validate_role
    actor_role = (user or {}).get("role")
    role = validate_role(data.role, actor_role=actor_role)
    # Only an admin (who can reset any PIN anyway) may choose it. For a manager, a
    # "PIN already used" answer would reveal another user's PIN: the server picks it.
    pin = data.pin if actor_role == "ADMIN" and data.pin else generate_unique_pin(db, q)
    pin_hash, pin_lk = new_pin_columns(db, q, pin)
    if data.username and data.username.strip():
        username = data.username.strip().lower()
        if not re.fullmatch(r"[a-z0-9._-]{3,40}", username):
            raise HTTPException(400, "Identifiant : 3 à 40 caractères parmi a-z, 0-9, point, tiret, tiret bas")
        if q(db, "SELECT id FROM users WHERE lower(username)=%s", (username,), fetch_one=True):
            raise HTTPException(409, f"L'identifiant {username} est déjà pris")
        base_username = None
    else:
        base_username = latin_username(op.get("prenom"), op.get("nom")) or f"op{op_id}"
        username = base_username
    i = 1
    while base_username and q(db, "SELECT id FROM users WHERE lower(username)=%s", (username,), fetch_one=True):
        username = f"{base_username}{i}"; i += 1

    uid = q(db, """
        INSERT INTO users (username, nom, prenom, role, pin_hash, pin_lookup, operateur_id, actif)
        VALUES (%s, %s, %s, %s, %s, %s, %s, TRUE)
        RETURNING id
    """, (username, op["nom"], op["prenom"], role, pin_hash, pin_lk, op_id), fetch_one=True)["id"]

    try:
        user_id = user.get("id") if user else None
        user_nom = f"{user.get('prenom','')} {user.get('nom','')}".strip() if user else "Système"
        log_activity(
            db, "CREATE", "USER", uid, f"{op['nom']} {op['prenom']}",
            user_id, user_nom,
            new_value={"role": data.role, "operateur_id": op_id, "username": username},
            changes_summary=f"Compte utilisateur créé pour l'opérateur {op['nom']} {op['prenom']} (rôle: {data.role})"
        )
    except Exception as log_err:
        logger.warning(f"⚠️  [Operateurs] Failed to log user creation: {log_err}")

    return {"id": uid, "username": username, "pin": pin, "message": "Compte utilisateur créé"}


@router.delete("/{op_id}", dependencies=[Depends(require_roles_decorator(OPERATOR_ADMIN_ROLES))])
@log_delete(entity_type="OPERATEUR")
@atomic
def delete_operateur(op_id: int, db=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    old_op = q(db, "SELECT nom, prenom FROM operateurs WHERE id=%s", (op_id,), fetch_one=True)
    if not old_op:
        raise HTTPException(404, "Opérateur introuvable")
    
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
        logger.info(f"✓ [Operateurs] Activity logged for operateur deletion: op_id={op_id}")
    except Exception as log_err:
        logger.warning(f"⚠️  [Operateurs] Failed to log operateur deletion: {log_err}")
    
    res = _close_logins(db, op_id, f"{old_op.get('prenom')} {old_op.get('nom')}", user, request)
    return {**res, "message": "Opérateur désactivé." + res["message"]}
