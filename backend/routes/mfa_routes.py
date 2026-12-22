"""Self-service two-factor authentication: enrol, confirm, disable, backup codes (see mfa.py).

Two entrances, one set of rules:
* /api/auth/mfa/setup/*   PUBLIC. Used while signing in, when the role must use MFA and the account has none yet. The
  caller holds a signed single-use setup token (issued by /login after the password was verified), not a session.
* /api/auth/mfa/*         signed-in user, for "My account": status, enrol, confirm, disable, new backup codes.

Nothing here lets an administrator enrol somebody else: the secret is shown once, to the person scanning it.
"""
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

import mfa
from auth import create_signed_state, require_any_role, verify_signed_state  # noqa: F401  (create_signed_state: used by tests)
from database import exe, get_db, log_activity, q
from rate_limit import check_login_allowed, client_ip, record_login_failure, reset_login_failures
from safe import swallow_audit

logger = logging.getLogger("sofem-mfa")
router = APIRouter(prefix="/api/auth/mfa", tags=["mfa"])


class SetupStart(BaseModel):
    setup_token: str = Field(max_length=2000)


class SetupFinish(SetupStart):
    code: str = Field(max_length=32)


class CodeBody(BaseModel):
    code: str = Field(max_length=32)


def _label(row) -> str:
    return row.get("email") or row.get("username") or f"{row.get('prenom') or ''} {row.get('nom') or ''}".strip() or f"user-{row['id']}"


def _audit(db, row, what, actor_id=None):
    """MFA enrolled / disabled: a security event, always in the activity log."""
    try:
        log_activity(db, "UPDATE", "USER", row["id"], row.get("username"), actor_id or row["id"],
                     f"{row.get('prenom') or ''} {row.get('nom') or ''}".strip(),
                     changes_summary=f"MFA {what} pour {row.get('username') or row['id']}")
    except Exception:  # noqa: BLE001
        swallow_audit()


# ── while signing in (no session yet) ────────────────────────────────────────────────────────

def _user_from_setup_token(db, token: str, ip: str):
    """The account a valid setup token belongs to; 401 for anything else (expired, wrong purpose, already enrolled)."""
    try:
        state = verify_signed_state(token, "mfa_setup")
        uid = int(state.get("sub") or 0)
    except Exception:  # noqa: BLE001
        raise HTTPException(401, "Demande d'activation expirée ou invalide : reconnectez-vous")
    row = q(db, "SELECT * FROM users WHERE id=%s AND actif=TRUE", (uid,), fetch_one=True)
    if not row or mfa.setup_fingerprint(row) != state.get("fp"):      # enrolled meanwhile, or the password changed
        raise HTTPException(401, "Demande d'activation expirée ou invalide : reconnectez-vous")
    return row


@router.post("/setup/start")
def setup_start(data: SetupStart, db=Depends(get_db), request: Request = None):
    ip = client_ip(request)
    row = _user_from_setup_token(db, data.setup_token, ip)
    check_login_allowed(ip, row.get("username"))
    return mfa.start_enrolment(db, row["id"], _label(row))


@router.post("/setup/finish")
def setup_finish(data: SetupFinish, db=Depends(get_db), request: Request = None):
    """Confirms the enrolment with a real code, then signs the user in (the sign-in that asked for the enrolment)."""
    from routes.auth_routes import _issue_session
    from auth import forget_user
    ip = client_ip(request)
    row = _user_from_setup_token(db, data.setup_token, ip)
    check_login_allowed(ip, row.get("username"))
    codes = mfa.finish_enrolment(db, row["id"], data.code)
    if codes is None:
        record_login_failure(ip, row.get("username"))
        raise HTTPException(401, "Code invalide ou expiré : vérifiez l'heure de votre téléphone et réessayez")
    reset_login_failures(ip, row.get("username"))
    forget_user(row["id"], db)
    fresh = q(db, "SELECT * FROM users WHERE id=%s", (row["id"],), fetch_one=True)
    _audit(db, fresh, "activée (première connexion)")
    return {**_issue_session(db, fresh, request, "password"), "backup_codes": codes}


# ── for the signed-in user ───────────────────────────────────────────────────────────────────

def _me(db, user) -> dict:
    row = q(db, "SELECT * FROM users WHERE id=%s", (user.get("id"),), fetch_one=True)
    if not row:
        raise HTTPException(404, "Compte introuvable")
    return row


@router.get("/status")
def status(db=Depends(get_db), user=Depends(require_any_role)):
    row = _me(db, user)
    pol = mfa.policy(row.get("role"))
    return {"enabled": bool(row.get("mfa_enabled")), "required": pol.required,
            "grace_until": str(pol.grace_until) if pol.grace_until else None, "in_grace": pol.in_grace,
            "backup_codes_left": mfa.codes_left(row.get("mfa_backup_codes")) if row.get("mfa_enabled") else 0,
            "enrolled_at": row["mfa_enrolled_at"].isoformat() if row.get("mfa_enrolled_at") else None}


@router.post("/enroll")
def enroll(db=Depends(get_db), user=Depends(require_any_role)):
    """A new secret to scan. MFA only turns on when /confirm receives a real code from it."""
    row = _me(db, user)
    if row.get("mfa_enabled"):
        raise HTTPException(409, "La double authentification est déjà activée : désactivez-la d'abord (code requis)")
    return mfa.start_enrolment(db, row["id"], _label(row))


@router.post("/confirm")
def confirm(data: CodeBody, db=Depends(get_db), user=Depends(require_any_role), request: Request = None):
    from auth import forget_user
    ip = client_ip(request)
    row = _me(db, user)
    check_login_allowed(ip, row.get("username"))
    codes = mfa.finish_enrolment(db, row["id"], data.code)
    if codes is None:
        record_login_failure(ip, row.get("username"))
        raise HTTPException(401, "Code invalide ou expiré : vérifiez l'heure de votre téléphone et réessayez")
    reset_login_failures(ip, row.get("username"))
    forget_user(row["id"], db)
    _audit(db, row, "activée")
    return {"enabled": True, "backup_codes": codes}


def _require_current_code(db, row, code: str, request: Request):
    ip = client_ip(request)
    check_login_allowed(ip, row.get("username"))
    if not mfa.verify_login_code(db, row, code):
        record_login_failure(ip, row.get("username"))
        raise HTTPException(401, "Code invalide")
    reset_login_failures(ip, row.get("username"))


@router.post("/disable")
def disable(data: CodeBody, db=Depends(get_db), user=Depends(require_any_role), request: Request = None):
    """The user turns their own MFA off (a current code is needed). Refused for a role that must use MFA."""
    from auth import forget_user
    row = _me(db, user)
    if not row.get("mfa_enabled"):
        raise HTTPException(409, "La double authentification n'est pas activée")
    pol = mfa.policy(row.get("role"))
    if pol.required:
        raise HTTPException(403, "La double authentification est obligatoire pour votre rôle : seul un administrateur peut la réinitialiser")
    _require_current_code(db, row, data.code, request)
    mfa.disable(db, row["id"])
    forget_user(row["id"], db)
    _audit(db, row, "désactivée par l'utilisateur")
    return {"enabled": False}


@router.post("/backup-codes")
def new_backup_codes(data: CodeBody, db=Depends(get_db), user=Depends(require_any_role), request: Request = None):
    """Replaces the 8 backup codes (the old ones stop working). A current code is needed."""
    row = _me(db, user)
    if not row.get("mfa_enabled"):
        raise HTTPException(409, "La double authentification n'est pas activée")
    _require_current_code(db, row, data.code, request)
    _audit(db, row, "codes de secours renouvelés")
    return {"backup_codes": mfa.regenerate_backup_codes(db, row["id"])}
