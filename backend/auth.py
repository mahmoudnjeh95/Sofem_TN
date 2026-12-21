"""
SOFEM MES v6.0 — Authentication (patched)
Fixes:
  - PIN hashing upgraded from SHA-256 to bcrypt (via passlib)
  - Legacy SHA-256 hashes are verified and auto-upgraded on login
  - Raises startup warning if SECRET_KEY is the insecure default
  - is_legacy_hash() exported for auth_routes to trigger re-hashing
SMARTMOVE · Mahmoud Njeh
"""


import os
import hashlib
import json
import logging
import secrets
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from typing import Optional

from fastapi import Depends, HTTPException, status, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi import Query
from passlib.context import CryptContext
import jwt
import pyotp

logger = logging.getLogger("sofem-mes")

SECRET_KEY = os.environ.get("SECRET_KEY", "")

if not SECRET_KEY:
    error_msg = (
        "❌ FATAL: SECRET_KEY environment variable is not set. "
        "This is required for production security. "
        "Set it in your Railway/deployment environment variables immediately."
    )
    logger.error(error_msg)
    raise ValueError(error_msg)

ALGORITHM = "HS256"
TOKEN_EXPIRE_HOURS = 12
MFA_TOKEN_EXPIRE_MINUTES = 10

security = HTTPBearer()

# ── Bcrypt context ────────────────────────────────────────
_bcrypt = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Who may call what is decided in access_policy.py (central policy, every /api route) and by
# the role guard on each route. The roles themselves are listed in RBAC_ROLES below.


def is_legacy_hash(hashed: str) -> bool:
    """Returns True if the stored hash is SHA-256 (hex string, not a bcrypt hash)."""
    return not (hashed.startswith("$2b$") or hashed.startswith("$2a$"))


def is_valid_bcrypt_hash(hashed: str) -> bool:
    """
    Check if a bcrypt hash has valid format.
    Valid format: $2a$12$......  (60-61 chars total, checksum exactly 31 chars)
    """
    if not isinstance(hashed, str):
        return False
    # Bcrypt hashes are exactly 60 characters
    if len(hashed) != 60:
        logger.warning(f"⚠️ Invalid bcrypt length: {len(hashed)} chars (expected 60)")
        return False
    # Check format: $2a$12$<22-char-salt><31-char-checksum>
    parts = hashed.split('$')
    if len(parts) != 4:
        return False
    if parts[0] != '' or parts[1] not in ('2a', '2b') or parts[2] not in ('10', '11', '12', '13'):
        return False
    # Last part should be salt+hash = 53 chars
    if len(parts[3]) != 53:
        logger.warning(f"⚠️ Invalid bcrypt salt+hash length: {len(parts[3])} chars (expected 53)")
        return False
    return True


def hash_pin(pin: str) -> str:
    """Hash a PIN with bcrypt."""
    return _bcrypt.hash(pin)


def generate_mfa_secret() -> str:
    return pyotp.random_base32()


def build_mfa_provisioning_uri(secret: str, label: str, issuer: str = "SOFEM MES") -> str:
    return pyotp.totp.TOTP(secret).provisioning_uri(name=label, issuer_name=issuer)


def verify_mfa_code(secret: str, code: str) -> bool:
    if not secret or not code:
        return False
    return pyotp.TOTP(secret).verify(code.strip(), valid_window=1)


def generate_backup_codes(count: int = 8, length: int = 10) -> list[str]:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return ["".join(secrets.choice(alphabet) for _ in range(length)) for _ in range(count)]


def verify_pin(pin: str, hashed: str) -> tuple[bool, bool]:
    """
    Verify a PIN against a stored hash.
    Returns (is_valid, should_rehash)
    
    Supports both bcrypt (new) and SHA-256 (legacy) hashes.
    Detects and handles malformed hashes gracefully.
    """
    # Handle NULL/None hashes
    if not hashed:
        logger.info(f"❌ verify_pin: hashed is NULL/None")
        return False, True
    
    # Compute what we expect
    pin_sha256 = hashlib.sha256(pin.encode()).hexdigest()
    
    if is_legacy_hash(hashed):
        # Legacy SHA-256 path
        match = secrets.compare_digest(pin_sha256, hashed)
        # If matches legacy hash, suggest rehashing to bcrypt for security
        return match, match  # Return (is_valid, should_rehash)
    
    # Check if bcrypt hash format is valid
    if not is_valid_bcrypt_hash(hashed):
        logger.warning(f"⚠️ verify_pin: Malformed bcrypt hash detected, attempting SHA256 fallback")
        # Try SHA256 as fallback (in case the hash got corrupted during migration)
        match = secrets.compare_digest(pin_sha256, hashed)
        if match:
            logger.info(f"✓ SHA256 fallback matched - will rehash to bcrypt")
            return True, True  # (is_valid=True, should_rehash=True)
        else:
            logger.error(f"❌ Both bcrypt and SHA256 verification failed")
            return False, False

    # Bcrypt path
    try:
        match = _bcrypt.verify(pin, hashed)
        return match, False  # (is_valid, should_rehash=False since it's valid bcrypt)
    except Exception as e:
        logger.warning(f"⚠️ verify_pin: bcrypt verification error -> {e}")
        # Try SHA256 as fallback
        match = secrets.compare_digest(pin_sha256, hashed)
        if match:
            logger.info(f"✓ SHA256 fallback matched after bcrypt error")
            return True, True  # (is_valid=True, should_rehash=True)
        else:
            logger.error(f"❌ PIN verification failed completely")
            return False, False


# ── JWT ───────────────────────────────────────────────────

def create_token(user_id: int, role: str, nom: str, prenom: str,
                 operateur_id: Optional[int] = None,
                 mfa_verified: bool = False,
                 auth_method: str = "password") -> str:
    payload = {
        "sub":          str(user_id),
        "role":         role,
        "nom":          nom,
        "prenom":       prenom,
        "operateur_id": operateur_id,
        "mfa_verified": mfa_verified,
        "auth_method":  auth_method,
        "exp":          datetime.utcnow() + timedelta(hours=TOKEN_EXPIRE_HOURS),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def create_mfa_challenge_token(user_id: int, role: str, nom: str, prenom: str,
                               operateur_id: Optional[int] = None) -> str:
    payload = {
        "sub": str(user_id),
        "role": role,
        "nom": nom,
        "prenom": prenom,
        "operateur_id": operateur_id,
        "stage": "mfa_pending",
        "exp": datetime.utcnow() + timedelta(minutes=MFA_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def create_signed_state(data: dict, expires_minutes: int = 15) -> str:
    payload = dict(data)
    payload["exp"] = datetime.utcnow() + timedelta(minutes=expires_minutes)
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def verify_signed_state(token: str, purpose: str) -> dict:
    payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    if payload.get("purpose") != purpose:
        raise HTTPException(401, "État SSO invalide")
    return payload


def decode_token(token: str) -> dict:
    try:
        decoded = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        # Routes (audit log, created_by, received_by...) read user["id"], but the
        # JWT only carries "sub": expose the numeric id so "who" is never NULL.
        if "id" not in decoded and str(decoded.get("sub", "")).isdigit():
            decoded["id"] = int(decoded["sub"])
    except jwt.ExpiredSignatureError:
        logger.warning("Token expired")
        raise HTTPException(401, "Session expirée — reconnectez-vous")
    except jwt.InvalidTokenError as e:
        logger.warning(f"Invalid token: {str(e)}")
        raise HTTPException(401, "Token invalide")
    if decoded.get("stage") == "mfa_pending":
        # Issued after a correct PIN but BEFORE the MFA code: never a session token.
        raise HTTPException(401, "Vérification MFA requise")
    if decoded.get("purpose"):
        # Signed state (password-setup step, SSO state): never a session. The setup token is issued
        # BEFORE the forced password change, so it must not open /api/auth/me or any other route.
        raise HTTPException(401, "Token invalide")
    if not decoded.get("role"):
        raise HTTPException(401, "Token invalide")
    return _apply_live_account(decoded)


# ── Live account check ────────────────────────────────────
# A JWT stays valid for TOKEN_EXPIRE_HOURS. Without this check a deactivated user (or
# one whose role was lowered) kept their old access until the token expired. Each
# request now re-reads the account (cached a few seconds per user), refuses inactive
# or deleted accounts and uses the role stored in the database, not the one in the token.
LIVE_CHECK_TTL = float(os.environ.get("AUTH_LIVE_CHECK_TTL", "10"))
_live_cache: dict = {}
_live_lock = __import__("threading").Lock()


# Shared invalidation: the cache above is per web process, so forgetting a user here would leave the OTHER workers
# serving the old role / status for the cache's whole lifetime. A counter in the database (auth_state.epoch) is raised
# on every change; each worker reads it lazily, at most once every EPOCH_POLL seconds, and drops its cache when it moved.
EPOCH_POLL = float(os.environ.get("AUTH_EPOCH_POLL", "1"))
_epoch = {"seen": None, "checked": float("-inf")}     # "never read yet"


def forget_user(user_id, db=None) -> None:
    """Drop the cached account state, in every worker (call after changing a user's role, status or operator link).

    Pass the caller's ``db`` whenever the change is not committed yet (inside @atomic / transaction()): the epoch is then
    raised in the SAME transaction, so other workers only see it once the change itself is visible. Without it a worker
    could drop its cache, re-read the not-yet-committed old row, and cache the stale state again."""
    with _live_lock:
        _live_cache.pop(int(user_id), None) if str(user_id).isdigit() else None
    _bump_epoch(db)


def _bump_epoch(db=None) -> None:
    """Tell the other workers that some account changed. Never fails the caller: without it they simply keep
    their cache until it expires (AUTH_LIVE_CHECK_TTL), as before."""
    try:
        if db is not None:
            cur = db.cursor()
            cur.execute("SAVEPOINT auth_epoch")             # a missing table must not break the caller's transaction
            try:
                cur.execute("UPDATE auth_state SET epoch = epoch + 1 WHERE id = 1")
                cur.execute("RELEASE SAVEPOINT auth_epoch")
            except Exception:
                cur.execute("ROLLBACK TO SAVEPOINT auth_epoch")
                raise
            return
        import database_postgres as _dbp
        if _dbp.connection_pool is None:
            return
        from db_short import with_conn
        with_conn(lambda cur: cur.execute("UPDATE auth_state SET epoch = epoch + 1 WHERE id = 1"))
    except Exception as e:
        logger.warning(f"auth epoch not raised (other workers keep their cache up to {LIVE_CHECK_TTL:g} s): {e}")


def _sync_epoch(now: float) -> None:
    """At most once per EPOCH_POLL seconds: if another worker changed an account, drop the whole cache."""
    with _live_lock:
        if now - _epoch["checked"] < EPOCH_POLL:
            return
        _epoch["checked"] = now                     # one thread reads, the others carry on with the cache
    try:
        import database_postgres as _dbp
        if _dbp.connection_pool is None:
            return
        from db_short import with_conn
        row = with_conn(lambda cur: (cur.execute("SELECT epoch FROM auth_state WHERE id = 1"), cur.fetchone())[1])
    except Exception as e:                          # table missing (not migrated) or a DB hiccup: keep the cache
        logger.debug(f"auth epoch not read: {e}")
        return
    if row is None:
        return
    seen = int(row[0])
    with _live_lock:
        if _epoch["seen"] is not None and seen != _epoch["seen"]:
            _live_cache.clear()
        _epoch["seen"] = seen


def _load_account(uid: int):
    """(actif, role, operateur_id) from the database, or None when the pool is unavailable
    (unit tests, startup). Raises LookupError when the account no longer exists."""
    import time as _t
    now = _t.monotonic()
    _sync_epoch(now)
    with _live_lock:
        hit = _live_cache.get(uid)
        if hit and now - hit[0] < LIVE_CHECK_TTL:
            return hit[1]
    try:
        import database_postgres as _dbp
        if _dbp.connection_pool is None:
            return None
        conn = _dbp.getconn_waiting(timeout=5)
    except Exception as e:                       # never lock everyone out on a DB hiccup
        logger.warning(f"live account check skipped: {e}")
        return None
    try:
        cur = conn.cursor()
        cur.execute("SELECT actif, role, operateur_id FROM users WHERE id=%s", (uid,))
        row = cur.fetchone()
        conn.rollback()
    except Exception as e:
        logger.warning(f"live account check failed: {e}")
        try:
            conn.rollback()
        except Exception:
            pass
        return None
    finally:
        _dbp.release(conn)
    if row is None:
        state = "missing"
    else:
        r = row if isinstance(row, (tuple, list)) else (row.get("actif"), row.get("role"), row.get("operateur_id"))
        state = (r[0] is not False, r[1], r[2])
    with _live_lock:
        _live_cache[uid] = (now, state)
    return state


def _apply_live_account(decoded: dict) -> dict:
    uid = decoded.get("id")
    if not isinstance(uid, int):
        return decoded
    state = _load_account(uid)
    if state is None:
        return decoded
    if state == "missing" or not state[0]:
        raise HTTPException(401, "Compte désactivé — contactez l'administrateur")
    if state[1] and state[1] != decoded.get("role"):
        decoded["role"] = state[1]
    # The operator link decides which work orders and operator screens the account sees: the
    # database value wins over the token too (an account unlinked by the admin loses access at once).
    if len(state) > 2 and state[2] != decoded.get("operateur_id"):
        decoded["operateur_id"] = state[2]
    return decoded



# ── Dependencies ──────────────────────────────────────────

def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> dict:
    return decode_token(credentials.credentials)


def get_pdf_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(HTTPBearer(auto_error=False)),
) -> dict:
    """Accepts token from query param OR Authorization header (for PDF window.open())."""
    token = request.query_params.get("token")
    if token and os.environ.get("ALLOW_QUERY_TOKEN", "1") == "1":
        # Deprecated: the frontend now sends the Authorization header (core.js
        # window.open shim). Set ALLOW_QUERY_TOKEN=0 once all clients are updated.
        return decode_token(token)
    if credentials:
        return decode_token(credentials.credentials)
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Non authentifié")


def require_pdf_roles(roles):
    """Same authentication as get_pdf_user (header or legacy ?token=), plus a role check.
    Documents (quotes, invoices, payslips…) were readable by ANY logged-in user who guessed
    an id; each PDF now requires the roles of the screen that shows that document."""
    allowed = set(roles)

    def _dependency(
        request: Request,
        credentials: HTTPAuthorizationCredentials = Depends(HTTPBearer(auto_error=False)),
    ) -> dict:
        user = get_pdf_user(request, credentials)
        if (user or {}).get("role") not in allowed:
            raise HTTPException(403, "Accès refusé à ce document")
        return user
    return _dependency


def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user.get("role") != "ADMIN":
        raise HTTPException(403, "Accès réservé aux administrateurs")
    return user


def require_manager_or_admin(user: dict = Depends(get_current_user)) -> dict:
    if user.get("role") not in ("ADMIN", "MANAGER", "SUPERVISOR"):
        raise HTTPException(403, "Accès réservé aux managers et administrateurs")
    return user


def require_any_role(user: dict = Depends(get_current_user)) -> dict:
    """Any of the real roles (RBAC_ROLES). An account carrying an unknown or legacy role
    (QUALITY, PURCHASE, USER…) is refused instead of being treated as a full member."""
    if user.get("role") not in RBAC_ROLES:
        raise HTTPException(403, "Accès non autorisé")
    return user


# ── RBAC Phase 2: Role-Based Access Control Decorators ──────────────────
# Maps frontend roles (RBAC_CONFIG) to backend permission levels

RBAC_ROLES = {
    "ADMIN": {"label": "Administrator", "level": 5},
    "MANAGER": {"label": "Responsable", "level": 4},
    "CHEF_ATELIER": {"label": "Chef Atelier", "level": 3},
    "WAREHOUSE_MANAGER": {"label": "Chef Magasin", "level": 3},
    "QUALITY_MANAGER": {"label": "Chef Qualité", "level": 3},
    "FINANCE": {"label": "Finance", "level": 3},
    "OPERATOR": {"label": "Opérateur", "level": 1},
    "SUPERVISOR": {"label": "Superviseur", "level": 3},
}


def require_role_decorator(required_role: str):
    """
    Decorator to require a SPECIFIC role.
    Usage: @require_role_decorator("CHEF_ATELIER")
    
    Returns: Dependency function for FastAPI
    """
    def _dependency(user: dict = Depends(get_current_user)) -> dict:
        user_role = user.get("role") if user else None
        if user_role != required_role:
            raise HTTPException(403, f"Accès refusé. Rôle requis: {required_role}")
        return user
    return _dependency


def require_roles_decorator(allowed_roles: list):
    """
    Decorator to require ONE OF multiple roles.
    Usage: @require_roles_decorator(["ADMIN", "MANAGER"])
    
    Returns: Dependency function for FastAPI
    """
    def _dependency(user: dict = Depends(get_current_user)) -> dict:
        user_role = user.get("role") if user else None
        if user_role not in allowed_roles:
            roles_str = ", ".join(allowed_roles)
            raise HTTPException(403, f"Accès refusé. Rôles requis: {roles_str}")
        return user
    return _dependency


def require_roles_or_higher_decorator(min_role: str):
    """
    Decorator to require a role at a certain level or HIGHER.
    Role hierarchy: ADMIN (5) > MANAGER (4) > Specialists (3) > OPERATOR (1)
    
    Usage: @require_roles_or_higher_decorator("MANAGER")  # Allows ADMIN and MANAGER
    
    Returns: Dependency function for FastAPI
    """
    def _dependency(user: dict = Depends(get_current_user)) -> dict:
        user_role = user.get("role") if user else None
        
        if user_role not in RBAC_ROLES:
            raise HTTPException(403, "Accès refusé. Rôle invalide ou non défini")
        
        min_level = RBAC_ROLES.get(min_role, {}).get("level", 0)
        user_level = RBAC_ROLES.get(user_role, {}).get("level", -1)
        
        if user_level < min_level:
            raise HTTPException(403, f"Accès refusé. Niveau requis: {min_role} ou supérieur")
        return user
    return _dependency


def check_role_access(user_role: str, required_role: str) -> bool:
    """
    Helper to check if a user's role has access to a resource.
    Returns True if user role matches or exceeds required role level.
    """
    if user_role not in RBAC_ROLES or required_role not in RBAC_ROLES:
        return False
    
    user_level = RBAC_ROLES[user_role].get("level", 0)
    required_level = RBAC_ROLES[required_role].get("level", 0)
    
    return user_level >= required_level


OIDC_CACHE_TTL = 600           # discovery document and signing keys are reused for 10 minutes
OIDC_STALE_TTL = 86400         # and, when the provider is down, for a day (signatures are still verified)


def _sso_unavailable(e) -> HTTPException:
    transient = getattr(e, "transient", True)
    return HTTPException(503 if transient else 502,
                         "Service SSO indisponible : réessayez dans un instant ou connectez-vous avec votre identifiant"
                         if transient else "Réponse invalide du fournisseur SSO")


def _oidc_json(url: str, **kw):
    from urllib.parse import urlparse
    from resilience import ExternalServiceError, fetch_json
    try:
        return fetch_json(url, name=f"oidc:{urlparse(url).hostname}", **kw)
    except ExternalServiceError as e:
        logger.warning("SSO: %s", e)
        raise _sso_unavailable(e)


def discover_oidc_configuration(issuer_url: str) -> dict:
    issuer_url = issuer_url.rstrip("/")
    return _oidc_json(f"{issuer_url}/.well-known/openid-configuration", timeout=10,
                      cache_ttl=OIDC_CACHE_TTL, stale_ttl=OIDC_STALE_TTL)


def exchange_oidc_code(token_endpoint: str, client_id: str, client_secret: str,
                       code: str, redirect_uri: str) -> dict:
    payload = urllib.parse.urlencode({
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "client_id": client_id,
        "client_secret": client_secret,
    }).encode("utf-8")
    # The authorization code is single-use: it is only sent again when the first request never left.
    return _oidc_json(token_endpoint, data=payload, timeout=15, repeatable=False,
                      headers={"Content-Type": "application/x-www-form-urlencoded"})


def verify_oidc_id_token(id_token: str, jwks_uri: str, issuer: str, client_id: str) -> dict:
    header = jwt.get_unverified_header(id_token)
    jwks = _oidc_json(jwks_uri, timeout=10, cache_ttl=OIDC_CACHE_TTL, stale_ttl=OIDC_STALE_TTL)
    key_data = next((key for key in jwks.get("keys", []) if key.get("kid") == header.get("kid")), None)
    if not key_data:    # the provider may have rotated its keys since we cached them: look once more
        jwks = _oidc_json(jwks_uri, timeout=10, cache_ttl=OIDC_CACHE_TTL, stale_ttl=OIDC_STALE_TTL, bypass_cache=True)
        key_data = next((key for key in jwks.get("keys", []) if key.get("kid") == header.get("kid")), None)
    if not key_data:
        raise HTTPException(401, "Clé OIDC introuvable")

    public_key = jwt.algorithms.RSAAlgorithm.from_jwk(json.dumps(key_data))
    return jwt.decode(
        id_token,
        public_key,
        algorithms=[header.get("alg", "RS256")],
        audience=client_id,
        issuer=issuer,
    )


# Backward-compatibility alias
require_role = require_any_role
