"""SOFEM MES v6.0 — Auth Routes (patched)
Fix: login now auto-upgrades legacy SHA-256 PIN hashes to bcrypt transparently.
"""

import logging
import os
import json
import secrets
import psycopg2
from fastapi.responses import HTMLResponse, RedirectResponse, JSONResponse
from fastapi import APIRouter, Depends, HTTPException, Request, Query
from database import get_db, q, exe, serialize, log_activity, atomic
from auth import (
    create_token, create_mfa_challenge_token, require_admin, get_current_user,
    RBAC_ROLES,
    hash_pin, verify_pin, is_legacy_hash, is_valid_bcrypt_hash,
    discover_oidc_configuration, exchange_oidc_code, verify_oidc_id_token,
    create_signed_state, verify_signed_state,
)
from rate_limit import (client_ip, check_login_allowed, record_login_failure,
                        reset_login_failures, global_delay_seconds)
from models import PINLogin, UserCreate, UserUpdate, PasswordSetup, PasswordChange
from activity_logger import log_database_operation, log_delete, log_with_data, log_function_call
from datetime import datetime, timedelta
from typing import Literal

from pydantic import BaseModel
from urllib.parse import urlencode
from safe import swallow, swallow_audit
import mfa
import session_cookie

logger = logging.getLogger("sofem-mes")
router = APIRouter(prefix="/api/auth", tags=["auth"])


def _client_ua(request):
    try:
        return (request.headers.get("user-agent") or "")[:250] if request else None
    except Exception:
        return None


def _credential_fingerprint(row) -> str:
    """Changes whenever the stored password/PIN changes: makes a setup token single-use."""
    import hashlib
    raw = f"{row.get('password_hash') or ''}|{row.get('pin_hash') or ''}|{row.get('must_change_password')}"
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


def _check_mfa(db, matched, data, ip, username_in):
    """Raises the MFA challenge / enrolment request; returns when MFA is satisfied or not due.

    Policy (mfa.py): roles in MFA_REQUIRED_ROLES must use MFA. Until MFA_GRACE_UNTIL they sign in normally and the session
    says enrolment is due; after it, signing in leads straight into a self-service enrolment (nobody is locked out, and
    nobody else ever sees the secret)."""
    pol = mfa.policy(matched.get("role"))
    if pol.required and not matched.get("mfa_enabled") and not pol.in_grace:
        reset_login_failures(ip, username_in)               # the credentials were right
        logger.info("MFA enrolment required before sign-in: role %s, user %s", matched.get("role"), matched.get("id"))
        raise HTTPException(403, detail={
            "message": "La double authentification est obligatoire pour votre rôle : configurez-la pour continuer",
            "mfa_setup_required": True,
            "mfa_setup_token": create_signed_state(
                {"purpose": "mfa_setup", "sub": str(matched["id"]), "fp": mfa.setup_fingerprint(matched)}, expires_minutes=15),
        })
    if not matched.get("mfa_enabled"):
        return
    if not data.mfa_code:
        challenge_token = create_mfa_challenge_token(
            user_id=matched["id"], role=matched["role"], nom=matched["nom"],
            prenom=matched["prenom"], operateur_id=matched.get("operateur_id"),
        )
        raise HTTPException(
            status_code=401,
            detail={"message": "MFA requise", "mfa_required": True, "mfa_token": challenge_token},
        )
    mfa_ok = mfa.verify_login_code(db, matched, data.mfa_code)      # TOTP accepted once, or a backup code consumed
    if not mfa_ok:
        record_login_failure(ip, username_in)
        raise HTTPException(401, "Code MFA invalide")


def _issue_session(db, matched, request=None, method="password"):
    """Token + login bookkeeping (operator link, audit entry, shift start)."""
    # If OPERATOR but operateur_id not linked, resolve by name from operateurs table
    operateur_id = matched.get("operateur_id")
    if matched["role"] == "OPERATOR" and not operateur_id:
        try:
            oper = q(db,
                "SELECT id FROM operateurs WHERE LOWER(prenom)=%s AND LOWER(nom)=%s AND actif=TRUE LIMIT 1",
                ((matched.get("prenom") or "").lower().strip(), (matched.get("nom") or "").lower().strip()),
                fetch_one=True)
            if oper:
                operateur_id = oper["id"]
                exe(db, "UPDATE users SET operateur_id=%s WHERE id=%s", (operateur_id, matched["id"]))
                from auth import forget_user
                forget_user(matched["id"], db)                  # the operator link is part of the cached account state
                logger.info(f"Auto-linked operateur_id={operateur_id} to user {matched['id']}")
        except Exception as e:
            logger.warning(f"Could not auto-resolve operateur_id: {e}")

    token = create_token(
        user_id=matched["id"], role=matched["role"], nom=matched["nom"], prenom=matched["prenom"],
        operateur_id=operateur_id, mfa_verified=bool(matched.get("mfa_enabled")), auth_method=method,
        password_changed_at=matched.get("password_changed_at"),
    )

    # Audit trail: who signed in, when, from where (also feeds "last login" on the Users page).
    try:
        log_activity(db, "LOGIN", "USER", matched["id"], matched.get("username"),
                     matched["id"], f"{matched.get('prenom') or ''} {matched.get('nom') or ''}".strip(),
                     user_role=matched.get("role"), ip_address=client_ip(request) if request else None,
                     user_agent=_client_ua(request), changes_summary=f"Connexion ({method})")
    except Exception as e:
        logger.warning(f"Could not log login: {e}")

    # Auto-start shift on first login of the day
    shift_started = False
    try:
        from routes.shifts import _ensure_table
        from datetime import date
        _ensure_table(db)
        existing_shift = q(db, "SELECT id FROM shifts WHERE user_id=%s AND date=%s",
                           (matched["id"], date.today()), fetch_one=True)
        if not existing_shift:
            exe(db, "INSERT INTO shifts (user_id, date) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (matched["id"], date.today()))
            shift_started = True
    except Exception as e:
        logger.warning(f"Could not auto-start shift: {e}")

    body = {
        "token": token,
        "role": matched["role"],
        "nom": matched["nom"],
        "prenom": matched["prenom"],
        "username": matched.get("username"),
        "operateur_id": operateur_id,
        "langue": matched.get("langue"),           # the app opens in the language this person chose
        "mfa_enabled": bool(matched.get("mfa_enabled")),
        # during the grace period: the date by which this account must have enrolled (the app shows a reminder)
        "mfa_setup_due": (str(mfa.policy(matched.get("role")).grace_until)
                          if mfa.policy(matched.get("role")).required and not matched.get("mfa_enabled") else None),
        "shift_started": shift_started,
    }
    if session_cookie.wants_cookie(request):
        session_cookie.stage(request, token)       # httpOnly cookie instead of a token the page could read
        body.pop("token")
    return body


@router.post("/logout")
def logout(request: Request):
    """Ends a cookie session (clears both cookies). Public and harmless: it only ever clears the caller's own cookies.
    A bearer token cannot be revoked server-side (it simply expires), as before."""
    session_cookie.stage(request, None)
    return {"ok": True}


BAD_CREDENTIALS = "Nom d'utilisateur ou mot de passe incorrect"


def _check_operator_link(db, operateur_id, exclude_uid=None):
    """An account may be linked to one existing operator, and an operator to one active account:
    the link decides whose work orders and operator screen the account sees."""
    if operateur_id is None:
        return
    if not q(db, "SELECT 1 FROM operateurs WHERE id=%s", (operateur_id,), fetch_one=True):
        raise HTTPException(400, "Opérateur introuvable")
    other = q(db, "SELECT id FROM users WHERE operateur_id=%s AND actif=TRUE AND id<>%s LIMIT 1",
              (operateur_id, exclude_uid or 0), fetch_one=True)
    if other:
        raise HTTPException(409, "Cet opérateur est déjà lié à un autre compte actif")


MFA_SETUP_FIRST = ("La double authentification est activée par l'utilisateur lui-même (Mon compte › Double "
                   "authentification), avec un code de confirmation : un administrateur ne peut pas l'activer à sa place")


@router.post("/login")
def login(data: PINLogin, db=Depends(get_db), request: Request = None):
    from password_policy import find_user_by_username, verify_password, pin_login_allowed
    ip = client_ip(request)
    username_in = (data.username or "").strip() or None
    use_password = data.password is not None

    if not use_password and not pin_login_allowed():
        raise HTTPException(400, "Connectez-vous avec votre nom d'utilisateur et votre mot de passe")
    if use_password and not username_in:
        raise HTTPException(400, "Le nom d'utilisateur est obligatoire")

    check_login_allowed(ip, username_in)
    _delay = global_delay_seconds()      # slows a distributed attack; never rejects valid users
    if _delay:
        import time as _t
        _t.sleep(_delay)

    needs_password_setup = False
    if use_password:
        matched = find_user_by_username(db, q, username_in)
        ok = False
        if matched and matched.get("password_hash"):
            ok = verify_password(data.password, matched["password_hash"])
            needs_password_setup = ok and bool(matched.get("must_change_password"))
        elif matched and matched.get("pin_hash") and data.password.strip().isdigit():
            # Account created before passwords existed: its PIN opens it ONCE, to choose a password.
            ok, rehash = verify_pin(data.password.strip(), matched["pin_hash"])
            from pin_policy import weak_pins
            if ok and data.password.strip() in weak_pins():
                # Trivial, or published with the source code: anyone could take the account over. An administrator
                # gives a temporary password (Utilisateurs shows these accounts). Same answer as a wrong password.
                logger.warning("Sign-in refused for user %s: weak or published PIN, an administrator must set a password", matched["id"])
                ok = False
            needs_password_setup = ok
        else:
            verify_password(data.password, None)   # same work as a real check
        if not ok:
            record_login_failure(ip, username_in)
            logger.warning("Login failed from %s", ip)
            raise HTTPException(401, BAD_CREDENTIALS)
    else:
        if not data.pin:
            raise HTTPException(400, "PIN manquant")
        from pin_policy import find_user_by_pin
        matched, should_rehash = find_user_by_pin(db, q, exe, data.pin, username_in)
        if not matched:
            record_login_failure(ip, username_in)
            logger.warning("Login failed from %s", ip)
            raise HTTPException(401, "PIN incorrect")
        # ── Transparently upgrade/repair corrupted hashes ──
        try:
            if should_rehash or is_legacy_hash(matched["pin_hash"]):
                exe(db, "UPDATE users SET pin_hash=%s WHERE id=%s", (hash_pin(data.pin), matched["id"]))
                logger.info(f"✓ PIN hash updated to bcrypt for user {matched['id']}")
        except Exception as e:
            logger.warning(f"⚠️ Failed to update PIN hash: {e}")

    _check_mfa(db, matched, data, ip, username_in)
    reset_login_failures(ip, username_in)

    if needs_password_setup:
        setup_token = create_signed_state(
            {"purpose": "password_setup", "sub": str(matched["id"]), "fp": _credential_fingerprint(matched)},
            expires_minutes=10,
        )
        raise HTTPException(403, detail={
            "message": "Choisissez un nouveau mot de passe pour continuer",
            "password_setup_required": True,
            "setup_token": setup_token,
        })

    return _issue_session(db, matched, request, "password" if use_password else "pin")


def _store_password(db, uid: int, password: str, must_change: bool = False):
    from password_policy import hash_password
    exe(db, "UPDATE users SET password_hash=%s, password_changed_at=now(), must_change_password=%s WHERE id=%s",
        (hash_password(password), must_change, uid))


def _renew_own_session(db, uid: int, user: dict, request) -> dict:
    """Changing a password ends every session of the account: the person doing it gets a new one for this device."""
    row = q(db, "SELECT * FROM users WHERE id=%s", (uid,), fetch_one=True)
    token = create_token(
        user_id=uid, role=row["role"], nom=row["nom"], prenom=row["prenom"], operateur_id=row.get("operateur_id"),
        mfa_verified=bool(user.get("mfa_verified")), auth_method=user.get("auth_method") or "password",
        password_changed_at=row.get("password_changed_at"),
    )
    return session_cookie.renew(request, token)


@router.post("/password/setup")
def password_setup(data: PasswordSetup, db=Depends(get_db), request: Request = None):
    """Second step of a sign-in that requires a new password (legacy PIN account, or a
    password set by an administrator). Returns a normal session on success."""
    from password_policy import validate_password, verify_password
    try:
        state = verify_signed_state(data.setup_token, "password_setup")
    except HTTPException:
        raise HTTPException(401, "Demande de changement de mot de passe expirée ou invalide : reconnectez-vous")
    except Exception:
        raise HTTPException(401, "Demande de changement de mot de passe expirée ou invalide : reconnectez-vous")
    uid = int(state.get("sub") or 0)
    row = q(db, "SELECT * FROM users WHERE id=%s AND actif=TRUE", (uid,), fetch_one=True)
    if not row or _credential_fingerprint(row) != state.get("fp"):
        raise HTTPException(401, "Demande de changement de mot de passe expirée ou invalide : reconnectez-vous")
    validate_password(data.new_password, row.get("username"))
    if row.get("password_hash") and verify_password(data.new_password, row["password_hash"]):
        raise HTTPException(400, "Le nouveau mot de passe doit être différent de l'actuel")
    _store_password(db, uid, data.new_password)
    from auth import forget_user
    forget_user(uid, db)
    row = q(db, "SELECT * FROM users WHERE id=%s", (uid,), fetch_one=True)
    return _issue_session(db, row, request, "password")


@router.post("/password/change")
def password_change(data: PasswordChange, db=Depends(get_db), user: dict = Depends(get_current_user), request: Request = None):
    """Signed-in user changes their own password (current password required)."""
    from password_policy import validate_password, verify_password
    uid = int(user.get("id") or user.get("sub"))
    ip = client_ip(request)
    check_login_allowed(ip, f"pwchange:{uid}")
    row = q(db, "SELECT * FROM users WHERE id=%s", (uid,), fetch_one=True)
    if not row:
        raise HTTPException(404, "Utilisateur non trouvé")
    if row.get("password_hash"):
        ok = verify_password(data.current_password, row["password_hash"])
    else:
        ok = bool(row.get("pin_hash")) and verify_pin(data.current_password.strip(), row["pin_hash"])[0]
    if not ok:
        record_login_failure(ip, f"pwchange:{uid}")
        raise HTTPException(400, "Mot de passe actuel incorrect")
    validate_password(data.new_password, row.get("username"))
    if data.new_password == data.current_password:
        raise HTTPException(400, "Le nouveau mot de passe doit être différent de l'actuel")
    _store_password(db, uid, data.new_password)
    from auth import forget_user
    forget_user(uid, db)
    try:
        log_activity(db, "UPDATE", "USER", uid, row.get("username"), uid,
                     f"{row.get('prenom') or ''} {row.get('nom') or ''}".strip(),
                     changes_summary="Mot de passe modifié par l'utilisateur")
    except Exception:
        swallow_audit()
    return {"message": "Mot de passe modifié", **_renew_own_session(db, uid, user, request)}


def _audit_mfa(db, actor, target, uid, what):
    """MFA turned on or off for an account: a security event, always in the activity log."""
    try:
        who = f"{(target or {}).get('prenom') or ''} {(target or {}).get('nom') or ''}".strip()
        log_activity(db, "UPDATE", "USER", uid, (target or {}).get("username"), actor.get("id"),
                     f"{actor.get('prenom') or ''} {actor.get('nom') or ''}".strip(),
                     changes_summary=f"MFA {what} pour {(target or {}).get('username') or who or uid}")
    except Exception:
        swallow()


@router.post("/users/{uid}/mfa/disable", dependencies=[Depends(require_admin)])
def disable_user_mfa(uid: int, db=Depends(get_db), user=Depends(require_admin)):
    target = q(db, "SELECT id, username, nom, prenom FROM users WHERE id=%s", (uid,), fetch_one=True)
    if not target:
        raise HTTPException(404, "Utilisateur non trouvé")
    mfa.disable(db, uid)                              # secret, backup codes, pending enrolment: all gone
    from auth import forget_user
    forget_user(uid, db)
    _audit_mfa(db, user, target, uid, "réinitialisée par un administrateur")
    return {"message": "MFA réinitialisée : l'utilisateur la configurera à sa prochaine connexion si son rôle l'exige"}


@router.get("/sso/config")
def sso_config():
    issuer = os.environ.get("OIDC_ISSUER_URL", "").strip()
    client_id = os.environ.get("OIDC_CLIENT_ID", "").strip()
    redirect_uri = os.environ.get("OIDC_REDIRECT_URI", "").strip()
    enabled = bool(issuer and client_id and redirect_uri)
    return {
        "enabled": enabled,
        "issuer": issuer if enabled else None,
        "client_id": client_id if enabled else None,
        "redirect_uri": redirect_uri if enabled else None,
        "login_label": os.environ.get("OIDC_LOGIN_LABEL", "Se connecter via SSO") if enabled else None,
    }


@router.get("/sso/login")
def sso_login():
    issuer = os.environ.get("OIDC_ISSUER_URL", "").strip()
    client_id = os.environ.get("OIDC_CLIENT_ID", "").strip()
    client_secret = os.environ.get("OIDC_CLIENT_SECRET", "").strip()
    redirect_uri = os.environ.get("OIDC_REDIRECT_URI", "").strip()
    scopes = os.environ.get("OIDC_SCOPES", "openid email profile").strip()
    if not all([issuer, client_id, client_secret, redirect_uri]):
        raise HTTPException(400, "SSO non configuré")

    discovery = discover_oidc_configuration(issuer)
    state = create_signed_state({"purpose": "oidc_state", "nonce": secrets.token_urlsafe(16)})
    params = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "scope": scopes,
        "state": state,
    }
    auth_url = f"{discovery['authorization_endpoint']}?{urlencode(params)}"
    return RedirectResponse(auth_url)


@router.get("/sso/callback")
def sso_callback(code: str = Query(None), state: str = Query(None), db=Depends(get_db)):
    issuer = os.environ.get("OIDC_ISSUER_URL", "").strip().rstrip("/")
    client_id = os.environ.get("OIDC_CLIENT_ID", "").strip()
    client_secret = os.environ.get("OIDC_CLIENT_SECRET", "").strip()
    redirect_uri = os.environ.get("OIDC_REDIRECT_URI", "").strip()
    auto_create = os.environ.get("OIDC_AUTO_CREATE_USERS", "true").lower() == "true"
    # A self-created SSO account must get a real role; when none is configured (or it is invalid)
    # the account is created DISABLED and an administrator chooses its role and activates it.
    default_role = os.environ.get("OIDC_DEFAULT_ROLE", "").strip().upper()
    auto_activate = default_role in RBAC_ROLES and default_role != "ADMIN"
    if not auto_activate:
        default_role = "OPERATOR"
    if not all([issuer, client_id, client_secret, redirect_uri]):
        raise HTTPException(400, "SSO non configuré")
    if not code:
        raise HTTPException(400, "Code OIDC manquant")
    if not state:
        raise HTTPException(400, "État OIDC manquant")

    verify_signed_state(state, "oidc_state")

    discovery = discover_oidc_configuration(issuer)
    token_response = exchange_oidc_code(
        discovery["token_endpoint"], client_id, client_secret, code, redirect_uri
    )
    id_token = token_response.get("id_token")
    if not id_token:
        raise HTTPException(401, "id_token absent")

    claims = verify_oidc_id_token(id_token, discovery["jwks_uri"], discovery["issuer"], client_id)
    email = (claims.get("email") or "").lower().strip()
    full_name = claims.get("name") or email or claims.get("preferred_username") or "SSO User"
    prenom, nom = (full_name.split(" ", 1) + [""])[:2]
    subject = claims.get("sub")
    provider = issuer

    matched = None
    if email:
        matched = q(db, "SELECT * FROM users WHERE LOWER(email)=LOWER(%s) LIMIT 1", (email,), fetch_one=True)
    if not matched and subject:
        matched = q(db, "SELECT * FROM users WHERE sso_subject=%s LIMIT 1", (subject,), fetch_one=True)

    if not matched and auto_create:
        new_user_id = q(db, """
            INSERT INTO users (username,email,nom,prenom,role,actif,sso_provider,sso_subject)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
                RETURNING id
            """, (
            (claims.get("preferred_username") or email or subject or "sso-user")[:80],
            email or None,
            nom or full_name,
            prenom or full_name,
            default_role,
            auto_activate,
            provider,
            subject,
            ), fetch_one=True)["id"]
        matched = q(db, "SELECT * FROM users WHERE id=%s", (new_user_id,), fetch_one=True)
    elif matched:
        exe(db, "UPDATE users SET sso_provider=%s, sso_subject=%s WHERE id=%s", (provider, subject, matched["id"]))
    else:
        raise HTTPException(403, "Utilisateur SSO introuvable")
    if matched.get("actif") is False:
        raise HTTPException(403, "Compte en attente d'activation par l'administrateur")

    token = create_token(
        user_id=matched["id"],
        role=matched["role"],
        nom=matched["nom"],
        prenom=matched["prenom"],
        operateur_id=matched.get("operateur_id"),
        mfa_verified=bool(matched.get("mfa_enabled")),
        auth_method="sso",
        password_changed_at=matched.get("password_changed_at"),
    )
    html = f"""
    <html><body style="font-family:sans-serif;background:#0e0f11;color:#e8e9eb;display:flex;align-items:center;justify-content:center;height:100vh;">
      <div>Connexion SSO réussie. Redirection...</div>
      <script>
        localStorage.setItem('token', {json.dumps(token)});
        localStorage.setItem('role', {json.dumps(matched['role'])});
        localStorage.setItem('nom', {json.dumps(matched['nom'])});
        localStorage.setItem('prenom', {json.dumps(matched['prenom'])});
        localStorage.setItem('operateur_id', {json.dumps(str(matched.get('operateur_id') or ''))});
        window.location.replace('/admin');
      </script>
    </body></html>
    """
    return HTMLResponse(html)


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    return user


class Langue(BaseModel):
    langue: Literal["fr", "en", "ar"]


@router.put("/langue")
def set_langue(data: Langue, user: dict = Depends(get_current_user), db=Depends(get_db)):
    """The language this person reads, on any device."""
    exe(db, "UPDATE users SET langue=%s WHERE id=%s", (data.langue, user["id"]))
    return {"langue": data.langue}


@router.get("/roles")
def list_roles():
    """Return available RBAC roles (key -> label, level)."""
    return {k: {"label": v.get("label"), "level": v.get("level", 0)} for k, v in RBAC_ROLES.items()}


@router.get("/users", dependencies=[Depends(require_admin)])
def list_users(db=Depends(get_db)):
    # Guard against databases that haven't run the audit migration yet
    tbl = q(db, "SELECT to_regclass('audit_log') AS t", fetch_one=True)
    has_log = tbl and tbl.get("t") is not None
    if has_log:
        sql = """
            SELECT u.id, u.nom, u.prenom, u.role, u.operateur_id, u.operations_ids,
                   u.actif, u.created_at, u.mfa_enabled, u.sso_provider, u.sso_subject, u.username,
                   (u.password_hash IS NOT NULL) AS has_password, u.must_change_password, u.password_changed_at,
                   (SELECT a.timestamp_utc FROM audit_log a
                    WHERE a.user_id = u.id AND a.action_type = 'LOGIN'
                    ORDER BY a.timestamp_utc DESC LIMIT 1) AS last_login
            FROM users u ORDER BY u.role, u.nom
        """
    else:
        sql = """
            SELECT u.id, u.nom, u.prenom, u.role, u.operateur_id, u.operations_ids,
                   u.actif, u.created_at, u.mfa_enabled, u.sso_provider, u.sso_subject, u.username,
                   (u.password_hash IS NOT NULL) AS has_password, u.must_change_password, u.password_changed_at,
                   NULL AS last_login
            FROM users u ORDER BY u.role, u.nom
        """
    rows = serialize(q(db, sql))
    for r in rows:
        r["mfa_required"] = mfa.policy(r.get("role")).required        # must use MFA (MFA_REQUIRED_ROLES)
    return rows


@router.post("/users", dependencies=[Depends(require_admin)], status_code=201)
@log_database_operation(action="CREATE", entity_type="USER")
def create_user(data: UserCreate, db=Depends(get_db), user=Depends(require_admin), request: Request = None):
    # Auto-generate username from prenom + nom if not provided
    from pin_policy import new_pin_columns, validate_role
    if not (data.nom or "").strip() or not (data.prenom or "").strip():
        raise HTTPException(400, "Nom et prénom sont obligatoires")
    from password_policy import validate_password, hash_password, placeholder_pin_hash
    role = validate_role(data.role)
    username = (data.username or "").strip() or f"{data.prenom.strip()[0].lower()}.{data.nom.strip().lower()}".replace(" ", "")
    if not data.password and not data.pin:
        raise HTTPException(400, "Le mot de passe est obligatoire")
    pw_hash = hash_password(validate_password(data.password, username)) if data.password else None
    pin_hash, pin_lk = new_pin_columns(db, q, data.pin) if data.pin else (placeholder_pin_hash(db, q), None)
    if q(db, "SELECT 1 FROM users WHERE LOWER(username)=%s", (username.lower(),), fetch_one=True):
        raise HTTPException(409, f"Le nom d'utilisateur « {username} » existe déjà")
    if data.mfa_enabled:
        raise HTTPException(400, MFA_SETUP_FIRST)
    if data.actif:
        _check_operator_link(db, data.operateur_id)
    ops_json = ','.join(str(op_id) for op_id in data.operations_ids) if data.operations_ids else None
    uid = q(db, """
        INSERT INTO users (username,email,nom,prenom,role,pin_hash,pin_lookup,password_hash,password_changed_at,
                           must_change_password,operateur_id,operations_ids,actif,mfa_enabled)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (username, data.email, data.nom.strip(), data.prenom.strip(), role, pin_hash, pin_lk,
          pw_hash, datetime.utcnow() if pw_hash else None, bool(pw_hash and data.must_change_password),
          data.operateur_id, ops_json, data.actif, data.mfa_enabled), fetch_one=True)["id"]
    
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
                "actif": data.actif,
                "mfa_enabled": data.mfa_enabled
            },
            changes_summary=f"Utilisateur {data.nom} créé avec rôle {data.role}"
        )
        logger.info(f"✓ [Auth] Activity logged for user creation: {data.nom}")
    except Exception as log_err:
        logger.warning(f"⚠️  [Auth] Failed to log user creation: {log_err}")
    
    return {"id": uid, "username": username, "message": "Utilisateur créé"}


@router.put("/users/{uid}", dependencies=[Depends(require_admin)])
@log_with_data(action="UPDATE", entity_type="USER", entity_id_param="uid")
@atomic
def update_user(uid: int, data: UserUpdate, db=Depends(get_db), user=Depends(require_admin), request: Request = None):
    # Get old values for logging
    old_user = q(db, "SELECT nom, prenom, role, pin_hash, actif, operateur_id, mfa_enabled FROM users WHERE id=%s", (uid,), fetch_one=True)
    if not old_user:
        raise HTTPException(404, "Utilisateur non trouvé")

    # Lock-out protection (DELETE already had it; PUT did not)
    _self = str(user.get("id")) == str(uid)
    _deactivating = data.actif is False
    _demoting = data.role is not None and data.role != "ADMIN"
    if _self and _deactivating:
        raise HTTPException(400, "Vous ne pouvez pas désactiver votre propre compte")
    if (_deactivating or _demoting) and old_user.get("role") == "ADMIN" and old_user.get("actif") is not False:
        _others = q(db, "SELECT COUNT(*) AS n FROM users WHERE role='ADMIN' AND actif=TRUE AND id<>%s", (uid,), fetch_one=True)
        if not _others or int(_others["n"]) == 0:
            raise HTTPException(400, "Impossible: c'est le dernier administrateur actif")

    from pin_policy import new_pin_columns, validate_role
    if data.mfa_enabled and not old_user.get("mfa_enabled"):
        raise HTTPException(400, MFA_SETUP_FIRST)
    if data.operateur_id is not None and data.actif is not False:
        _check_operator_link(db, data.operateur_id, exclude_uid=uid)
    fields, params = [], []
    if data.nom    is not None:
        if not data.nom.strip(): raise HTTPException(400, "Le nom est obligatoire")
        fields.append("nom=%s");      params.append(data.nom.strip())
    if data.prenom is not None:
        if not data.prenom.strip(): raise HTTPException(400, "Le prénom est obligatoire")
        fields.append("prenom=%s");   params.append(data.prenom.strip())
    if data.role   is not None: fields.append("role=%s");     params.append(validate_role(data.role))
    if data.pin:
        pin_hash, pin_lk = new_pin_columns(db, q, data.pin, exclude_user_id=uid)
        fields.append("pin_hash=%s"); params.append(pin_hash)
        fields.append("pin_lookup=%s"); params.append(pin_lk)
    elif data.actif and old_user.get("actif") is False:
        clash = q(db, """SELECT 1 FROM users o, users u WHERE u.id=%s AND o.id<>u.id AND o.actif=TRUE
                         AND u.pin_lookup IS NOT NULL AND o.pin_lookup=u.pin_lookup""", (uid,), fetch_one=True)
        if clash:
            raise HTTPException(409, "Un autre utilisateur actif a le même PIN : définissez un nouveau PIN pour réactiver ce compte")
    if data.password:
        from password_policy import validate_password, hash_password
        _uname = (q(db, "SELECT username FROM users WHERE id=%s", (uid,), fetch_one=True) or {}).get("username")
        fields.append("password_hash=%s"); params.append(hash_password(validate_password(data.password, _uname)))
        fields.append("password_changed_at=now()")
        # A password chosen by an administrator for someone else is temporary by default.
        fields.append("must_change_password=%s")
        params.append(bool(data.must_change_password) if data.must_change_password is not None else not _self)
    elif data.must_change_password is not None:
        fields.append("must_change_password=%s"); params.append(data.must_change_password)
    if data.actif  is not None: fields.append("actif=%s");    params.append(data.actif)
    if data.operateur_id is not None: fields.append("operateur_id=%s"); params.append(data.operateur_id)
    # MFA is only ever switched ON by the user (mfa_routes.py); switching it OFF here wipes the secret too
    if data.mfa_enabled is False and old_user.get("mfa_enabled"): mfa.disable(db, uid)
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
            old_value={"nom": old_user.get("nom"), "prenom": old_user.get("prenom"), "role": old_user.get("role"), "actif": old_user.get("actif"), "mfa_enabled": old_user.get("mfa_enabled")},
            new_value=data.dict(exclude_none=True, exclude={"pin", "password"}),  # never log credentials
            changes_summary=f"Utilisateur {old_user.get('nom')} mis à jour"
        )
        logger.info(f"✓ [Auth] Activity logged for user update: uid={uid}")
    except Exception as log_err:
        logger.warning(f"⚠️  [Auth] Failed to log user update: {log_err}")
    
    from auth import forget_user
    forget_user(uid, db)
    renewed = _renew_own_session(db, uid, user, request) if _self and data.password else {}
    return {"message": "Utilisateur mis à jour", **renewed}


@router.delete("/users/{uid}", dependencies=[Depends(require_admin)])
@atomic
def delete_user(uid: int, db=Depends(get_db), user=Depends(require_admin), request: Request = None):
    old_user = q(db, "SELECT nom, prenom, role FROM users WHERE id=%s", (uid,), fetch_one=True)
    if not old_user:
        raise HTTPException(404, "Utilisateur non trouvé")

    # Cannot delete yourself
    if user.get("id") == uid:
        raise HTTPException(400, "Vous ne pouvez pas supprimer votre propre compte")

    # Cannot delete the last admin
    if old_user.get("role") == "ADMIN":
        admin_count = q(db, "SELECT COUNT(*) as c FROM users WHERE role='ADMIN' AND actif=TRUE", fetch_one=True)["c"]
        if admin_count <= 1:
            raise HTTPException(400, "Impossible de supprimer le dernier administrateur")

    hard_deleted = False
    try:
        exe(db, "DELETE FROM users WHERE id=%s", (uid,))
        hard_deleted = True
    except psycopg2.errors.ForeignKeyViolation:
        # User is referenced by other records — soft delete instead.
        # (exe() undoes only its own failed statement, so no db.rollback() here:
        # that would also discard the rest of this @atomic transaction.)
        exe(db, "UPDATE users SET actif=FALSE WHERE id=%s", (uid,))
    from auth import forget_user
    forget_user(uid, db)

    try:
        admin_id = user.get("id") if user else None
        admin_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
        summary = (
            f"Utilisateur {old_user.get('nom')} supprimé définitivement"
            if hard_deleted
            else f"Utilisateur {old_user.get('nom')} désactivé (référencé par d'autres données)"
        )
        log_activity(
            db, "DELETE", "USER", uid, old_user.get("nom"),
            admin_id, admin_nom,
            old_value={"nom": old_user.get("nom"), "prenom": old_user.get("prenom"), "role": old_user.get("role")},
            new_value=None if hard_deleted else {"actif": False},
            changes_summary=summary
        )
    except Exception as log_err:
        logger.warning(f"⚠️  [Auth] Failed to log user deletion: {log_err}")

    if hard_deleted:
        return {"message": "Utilisateur supprimé définitivement"}
    return {"message": "Utilisateur désactivé (lié à des données existantes, suppression physique impossible)", "soft_deleted": True}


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

    # Return empty result if the audit_log table doesn't exist yet
    tbl = q(db, "SELECT to_regclass('audit_log') AS t", fetch_one=True)
    if not tbl or tbl.get("t") is None:
        return {"total": 0, "offset": offset, "limit": limit, "rows": [], "has_more": False}

    # Build WHERE clause dynamically
    where_clauses = []
    params = []

    # Time filter
    where_clauses.append("a.timestamp_utc > NOW() - INTERVAL '%s hours'")
    params.append(hours)

    if entity_type:
        where_clauses.append("a.entity_type = %s")
        params.append(entity_type)

    if action:
        where_clauses.append("a.action_type = %s")
        params.append(action)

    if user_id:
        where_clauses.append("a.user_id = %s")
        params.append(user_id)

    where_clause = " AND ".join(where_clauses)

    # Get total count
    count_query = f"SELECT COUNT(*) as cnt FROM audit_log a WHERE {where_clause}"
    total = q(db, count_query, params, fetch_one=True)["cnt"]

    # Get paginated results
    rows = q(db, f"""
        SELECT
            a.id, a.action_type AS action, a.entity_type, a.entity_id, a.entity_numero AS document_numero,
            a.user_id, a.user_nom, a.old_value, a.new_value, a.changes_summary,
            a.timestamp_utc AS created_at,
            u.nom as user_nom_db, u.prenom as user_prenom_db
        FROM audit_log a
        LEFT JOIN users u ON u.id = a.user_id
        WHERE {where_clause}
        ORDER BY a.timestamp_utc DESC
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
    tbl = q(db, "SELECT to_regclass('audit_log') AS t", fetch_one=True)
    if not tbl or tbl.get("t") is None:
        return {"by_action_type": [], "top_active_users": []}

    stats = q(db, """
        SELECT
            action_type AS action, entity_type,
            COUNT(*) as count
        FROM audit_log
        WHERE timestamp_utc > NOW() - INTERVAL '%s hours'
        GROUP BY action_type, entity_type
        ORDER BY action_type, entity_type
    """ % hours)

    top_users = q(db, """
        SELECT
            user_nom, COUNT(*) as activity_count
        FROM audit_log
        WHERE timestamp_utc > NOW() - INTERVAL '%s hours' AND user_id IS NOT NULL
        GROUP BY user_nom
        ORDER BY activity_count DESC
        LIMIT 10
    """ % hours)

    return serialize({
        "by_action_type": stats,
        "top_active_users": top_users
    })


@router.get("/weak-pins", dependencies=[Depends(require_admin)])
def weak_pin_users(db=Depends(get_db)):
    """Active accounts still using a trivial PIN (1111, 1234…) or one of the published test
    PINs. Shown as a warning on the Users page: change these PINs before going live."""
    from pin_policy import find_weak_pin_users
    return {"users": find_weak_pin_users(db, q)}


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

