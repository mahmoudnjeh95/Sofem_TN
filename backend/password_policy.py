"""Username + password sign-in: password rules, hashing and the account lookup.

Why: a 4-digit PIN has 10 000 possible values and, before usernames were required,
anyone could try them all against every account at once. Sign-in is now
"username + password":

* passwords are hashed with bcrypt (``hash_password`` / ``verify_password``);
* a new password must be at least 8 characters, mix upper case, lower case, a digit
  and a symbol, must not contain the username and must not be a common word;
* an unknown username costs the same bcrypt work as a wrong password, so response
  time does not reveal which usernames exist;
* accounts created before this change have only a PIN. Their owner signs in once with
  the username and the PIN typed in the password field, and must then choose a
  password (``password_setup_required``) before getting a session.

PIN-only sign-in (no username) is refused unless ``ALLOW_PIN_LOGIN=1`` is set, e.g.
for the legacy shop-floor kiosk during a transition.
"""
from __future__ import annotations

import os
import secrets
import re

from fastapi import HTTPException
from passlib.context import CryptContext
from safe import swallow

_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")

PASSWORD_MIN = 8
PASSWORD_MAX = 128
# A real bcrypt hash of a random value: verified when the username does not exist, so an
# unknown account takes as long to refuse as a wrong password.
_DUMMY_HASH = _ctx.hash("dummy-password-for-timing-equalisation")

COMMON = {
    "password", "motdepasse", "azerty", "qwerty", "admin", "administrator", "sofem",
    "welcome", "bienvenue", "letmein", "changeme", "123456", "12345678",
}


def pin_login_allowed() -> bool:
    return os.environ.get("ALLOW_PIN_LOGIN", "0").strip().lower() in ("1", "true", "yes")


def hash_password(password: str) -> str:
    return _ctx.hash(password)


def verify_password(password: str, hashed: str | None) -> bool:
    """Constant work whether or not ``hashed`` exists."""
    if not password or len(password) > PASSWORD_MAX:
        _ctx.verify("x", _DUMMY_HASH)
        return False
    if not hashed:
        _ctx.verify(password, _DUMMY_HASH)
        return False
    try:
        return _ctx.verify(password, hashed)
    except Exception:
        return False


def password_problems(password: str, username: str | None = None) -> list[str]:
    """Human-readable reasons a password is refused (empty list = accepted)."""
    p = password or ""
    out = []
    if len(p) < PASSWORD_MIN:
        out.append(f"au moins {PASSWORD_MIN} caractères")
    if len(p) > PASSWORD_MAX:
        out.append(f"au plus {PASSWORD_MAX} caractères")
    if not re.search(r"[a-z]", p):
        out.append("une lettre minuscule")
    if not re.search(r"[A-Z]", p):
        out.append("une lettre majuscule")
    if not re.search(r"\d", p):
        out.append("un chiffre")
    if not re.search(r"[^A-Za-z0-9]", p):
        out.append("un symbole (ex. @ # ! ?)")
    low = p.lower()
    if username and len(username) >= 3 and username.lower() in low:
        out.append("ne pas contenir le nom d'utilisateur")
    if re.sub(r"[^a-z]", "", low) in COMMON:
        out.append("ne pas être un mot de passe courant")
    return out


def validate_password(password: str, username: str | None = None) -> str:
    problems = password_problems(password, username)
    if problems:
        raise HTTPException(400, "Mot de passe refusé : " + " ; ".join(problems))
    return password


def find_user_by_username(db, q, username: str):
    username = (username or "").strip()
    if not username or len(username) > 80:
        return None
    return q(db, "SELECT * FROM users WHERE LOWER(TRIM(username))=%s AND actif=TRUE ORDER BY id LIMIT 1",
             (username.lower(),), fetch_one=True)


_pin_required: dict = {}


def placeholder_pin_hash(db, q):
    """pin_hash for an account without a PIN: NULL, unless this database declares the column NOT NULL
    (older production tables do); then an unusable random hash that no PIN can ever match."""
    if "v" not in _pin_required:
        row = q(db, """SELECT is_nullable FROM information_schema.columns
                        WHERE table_schema = current_schema() AND table_name='users' AND column_name='pin_hash'""",
                fetch_one=True)
        _pin_required["v"] = bool(row) and row.get("is_nullable") == "NO"
    return hash_password(secrets.token_urlsafe(32)) if _pin_required["v"] else None


LAST_SEED: dict = {"outcome": None}   # shown by /api/health so a deploy can be checked without the logs


def seed_admin(db, q, exe, logger=None) -> str:
    LAST_SEED["outcome"] = _seed_admin(db, q, exe, logger)
    return LAST_SEED["outcome"]


def _seed_admin(db, q, exe, logger=None) -> str:
    """Create or repair the "admin" account from the ADMIN_INITIAL_PASSWORD secret (set in the hosting dashboard).

    - no "admin" user yet: it is created (role ADMIN);
    - an "admin" that has not chosen its own password yet (never had one, or still has to change the
      initial one): it gets the CURRENT secret, so changing the secret before the first sign-in works;
      it is also given the ADMIN role and reactivated;
    - an "admin" who already chose a personal password in the app: left alone, unless
      ADMIN_RESET_PASSWORD=1 is set (break-glass: also turns MFA off and clears the sign-in lockout).
    The account must choose its own password at first sign-in, so the initial one only opens the door once.
    Every start logs what happened. Returns "created", "updated", "unchanged", "kept", "reset" or "no-secret".
    """
    log = (lambda level, msg, *a: getattr(logger, level)(msg, *a)) if logger else (lambda *a: None)
    pw = os.environ.get("ADMIN_INITIAL_PASSWORD", "")
    reset = os.environ.get("ADMIN_RESET_PASSWORD", "").strip().lower() in ("1", "true", "yes")
    if not pw:
        if reset:
            log("warning", "ADMIN_RESET_PASSWORD is set but ADMIN_INITIAL_PASSWORD is empty: nothing done")
        return "no-secret"
    rows = q(db, """SELECT id, username, actif, password_hash, password_changed_at, must_change_password
                      FROM users WHERE LOWER(TRIM(username))='admin' ORDER BY actif DESC, id""") or []
    if len(rows) > 1:
        log("warning", "%d users are named 'admin' (ids %s): seeding the one sign-in uses (id %s)",
            len(rows), ", ".join(str(r["id"]) for r in rows), rows[0]["id"])
    if not rows:
        exe(db, """INSERT INTO users (username, nom, prenom, role, password_hash, pin_hash, password_changed_at, must_change_password, actif)
                   VALUES ('admin', 'SOFEM', 'Administrateur', 'ADMIN', %s, %s, now(), TRUE, TRUE)""",
            (hash_password(pw), placeholder_pin_hash(db, q)))
        log("info", "admin account created from ADMIN_INITIAL_PASSWORD (must change it at first sign-in)")
        return "created"
    row = rows[0]
    own_password = row.get("password_changed_at") is not None and not row.get("must_change_password")
    if own_password and not reset:
        log("info", "admin account (id %s) already has a personal password: ADMIN_INITIAL_PASSWORD not applied "
            "(set ADMIN_RESET_PASSWORD=1 for one restart to force it)", row["id"])
        return "kept"
    if not reset and row.get("actif") and _ctx.identify(row.get("password_hash") or "") and verify_password(pw, row["password_hash"]):
        log("info", "admin account (id %s) waiting for its first sign-in with the current ADMIN_INITIAL_PASSWORD", row["id"])
        return "unchanged"
    exe(db, """UPDATE users SET username='admin', password_hash=%s, password_changed_at=now(), must_change_password=TRUE,
               role='ADMIN', actif=TRUE""" + (", mfa_enabled=FALSE" if reset else "") + " WHERE id=%s",
        (hash_password(pw), row["id"]))
    if reset:
        try:
            exe(db, "DELETE FROM login_failures WHERE bucket=%s", ("user:admin",))
        except Exception:
            swallow()   # the lockout table may not exist yet; the lockout also expires on its own
        log("warning", "admin account (id %s) RESET from ADMIN_INITIAL_PASSWORD (MFA off, lockout cleared). "
            "Remove ADMIN_RESET_PASSWORD now.", row["id"])
        return "reset"
    log("info", "admin account (id %s) given the current ADMIN_INITIAL_PASSWORD (must change it at first sign-in)", row["id"])
    return "updated"
