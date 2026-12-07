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
import re

from fastapi import HTTPException
from passlib.context import CryptContext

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
    return q(db, "SELECT * FROM users WHERE LOWER(username)=%s AND actif=TRUE LIMIT 1",
             (username.lower(),), fetch_one=True)


def seed_admin(db, q, exe, logger=None) -> str:
    """Create the "admin" account from the ADMIN_INITIAL_PASSWORD secret (set in the hosting dashboard).

    - no "admin" user yet: it is created (role ADMIN);
    - an "admin" user that never had a password set: it gets this one, the ADMIN role, and is reactivated;
    - an "admin" whose password was already set in the app: left alone (the secret can stay in place).
    The account must choose its own password at first sign-in, so the initial one only opens the door once.
    Returns what happened: "created", "updated", "kept" or "no-secret".
    """
    pw = os.environ.get("ADMIN_INITIAL_PASSWORD", "")
    if not pw:
        return "no-secret"
    row = q(db, "SELECT id, password_changed_at FROM users WHERE LOWER(username)='admin' ORDER BY id LIMIT 1", fetch_one=True)
    if row is None:
        exe(db, """INSERT INTO users (username, nom, prenom, role, password_hash, password_changed_at, must_change_password, actif)
                   VALUES ('admin', 'SOFEM', 'Administrateur', 'ADMIN', %s, now(), TRUE, TRUE)""", (hash_password(pw),))
        outcome = "created"
    elif row.get("password_changed_at") is None:
        exe(db, """UPDATE users SET password_hash=%s, password_changed_at=now(), must_change_password=TRUE,
                   role='ADMIN', actif=TRUE WHERE id=%s""", (hash_password(pw), row["id"]))
        outcome = "updated"
    else:
        outcome = "kept"
    if logger and outcome != "kept":
        logger.info("admin account %s from ADMIN_INITIAL_PASSWORD (must change it at first sign-in)", outcome)
    return outcome
