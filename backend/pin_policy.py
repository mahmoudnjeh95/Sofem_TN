"""PIN rules and the PIN lookup key used by PIN-only login.

Problem it solves: login is "type your PIN" with no username, so the server used to
run bcrypt against EVERY active user (0.2 s each), and two users could share a PIN —
the first row returned won, so a FINANCE user given the admin's PIN logged in as ADMIN.

Now each user also stores ``pin_lookup`` = "<key id>$" + HMAC-SHA256(SECRET_KEY, PIN).
It is indexed and UNIQUE (migration 0006), so:
  * login finds the single candidate with one indexed query, then checks bcrypt once;
  * two users can never hold the same PIN.
The bcrypt hash stays the real credential. Rows created before this change have no
lookup yet: they are checked the old way and get their lookup on first login. The key
id changes when SECRET_KEY changes, so stale lookups are treated like missing ones.
"""
from __future__ import annotations

import hashlib
import hmac
import logging

from fastapi import HTTPException

from auth import SECRET_KEY, RBAC_ROLES, hash_pin, verify_pin

logger = logging.getLogger("sofem-pin")

_KEY = hashlib.sha256(("pin-lookup:" + SECRET_KEY).encode()).digest()
KEY_ID = hashlib.sha256(_KEY).hexdigest()[:8]

PIN_MIN, PIN_MAX = 4, 4   # the login keypad (v2 and legacy) submits exactly 4 digits
ASSIGNABLE_ROLES = set(RBAC_ROLES.keys())


def pin_lookup(pin: str) -> str:
    return KEY_ID + "$" + hmac.new(_KEY, pin.encode(), hashlib.sha256).hexdigest()


def validate_pin(pin: str) -> str:
    """4–8 digits, not trivially guessable. Raises HTTP 400."""
    pin = (pin or "").strip()
    if not pin.isdigit() or not (PIN_MIN <= len(pin) <= PIN_MAX):
        raise HTTPException(400, f"Le PIN doit contenir exactement {PIN_MIN} chiffres")
    if len(set(pin)) == 1:
        raise HTTPException(400, "PIN trop simple (chiffres identiques)")
    steps = {int(b) - int(a) for a, b in zip(pin, pin[1:])}
    if steps in ({1}, {-1}):
        raise HTTPException(400, "PIN trop simple (suite de chiffres)")
    return pin


def validate_role(role: str, actor_role: str | None = None) -> str:
    role = (role or "").strip().upper()
    if role not in ASSIGNABLE_ROLES:
        raise HTTPException(400, f"Rôle invalide. Valeurs: {', '.join(sorted(ASSIGNABLE_ROLES))}")
    if actor_role is not None and actor_role != "ADMIN":
        if RBAC_ROLES[role]["level"] >= RBAC_ROLES.get(actor_role, {}).get("level", 0):
            raise HTTPException(403, "Vous ne pouvez pas attribuer un rôle égal ou supérieur au vôtre")
    return role


def _legacy_rows(db, q, username=None, exclude_id=None):
    sql = ("SELECT * FROM users WHERE actif=TRUE AND pin_hash IS NOT NULL "
           "AND (pin_lookup IS NULL OR pin_lookup NOT LIKE %s)")
    params = [KEY_ID + "$%"]
    if username:
        sql += " AND LOWER(username)=%s"; params.append(username.lower())
    if exclude_id:
        sql += " AND id<>%s"; params.append(exclude_id)
    return q(db, sql + " ORDER BY id", tuple(params)) or []


def ensure_pin_available(db, q, pin: str, exclude_user_id: int | None = None):
    """409 when another ACTIVE user already has this PIN."""
    lk = pin_lookup(pin)
    sql = "SELECT id FROM users WHERE actif=TRUE AND pin_lookup=%s"
    params = [lk]
    if exclude_user_id:
        sql += " AND id<>%s"; params.append(exclude_user_id)
    if q(db, sql, tuple(params), fetch_one=True):
        raise HTTPException(409, "Ce PIN est déjà utilisé par un autre utilisateur — choisissez-en un autre")
    for u in _legacy_rows(db, q, exclude_id=exclude_user_id):
        if verify_pin(pin, u["pin_hash"])[0]:
            raise HTTPException(409, "Ce PIN est déjà utilisé par un autre utilisateur — choisissez-en un autre")


def new_pin_columns(db, q, pin: str, exclude_user_id: int | None = None):
    """Validate + check uniqueness; return (pin_hash, pin_lookup) to store."""
    pin = validate_pin(pin)
    ensure_pin_available(db, q, pin, exclude_user_id)
    return hash_pin(pin), pin_lookup(pin)


AMBIGUOUS = ("Ce PIN est utilisé par plusieurs comptes. Connectez-vous avec votre nom "
             "d'utilisateur, puis demandez à l'administrateur de changer le PIN.")


def generate_unique_pin(db, q) -> str:
    """A random valid PIN no active user has. Used whenever the person creating the
    account is not an admin: letting them choose would turn the "PIN already used"
    answer into a way to discover other users' PINs (e.g. the admin's)."""
    import secrets
    for _ in range(200):
        pin = f"{secrets.randbelow(10 ** PIN_MIN):0{PIN_MIN}d}"
        try:
            validate_pin(pin)
            ensure_pin_available(db, q, pin)
        except HTTPException:
            continue
        return pin
    raise HTTPException(503, "Impossible de générer un PIN libre, réessayez")


def find_user_by_pin(db, q, exe, pin: str, username: str | None = None):
    """Return (user_row, needs_rehash) or (None, False). One bcrypt check in the
    normal case; legacy rows without a lookup are scanned and then upgraded.
    PIN-only login refuses (409) a PIN that several accounts share."""
    pin = (pin or "").strip()
    if not pin or len(pin) > 64:
        return None, False
    lk = pin_lookup(pin)
    sql = "SELECT * FROM users WHERE actif=TRUE AND pin_lookup=%s"
    params = [lk]
    if username:
        sql += " AND LOWER(username)=%s"; params.append(username.lower())
    matches = []
    row = q(db, sql, tuple(params), fetch_one=True)
    if row and row.get("pin_hash"):
        ok, rehash = verify_pin(pin, row["pin_hash"])
        if ok:
            matches.append((row, rehash, False))
            if username:
                return row, rehash

    for u in _legacy_rows(db, q, username=username):
        ok, rehash = verify_pin(pin, u["pin_hash"])
        if ok:
            matches.append((u, rehash, True))
            if username:
                break
    if not matches:
        return None, False
    if len(matches) > 1:
        logger.warning("PIN-only login refused: PIN shared by users %s", [m[0]["id"] for m in matches])
        raise HTTPException(409, AMBIGUOUS)
    user, rehash, legacy = matches[0]
    if legacy:
        try:
            exe(db, "UPDATE users SET pin_lookup=%s WHERE id=%s", (lk, user["id"]))
        except Exception as e:  # another active user already owns this lookup
            logger.warning("Could not store PIN lookup for user %s (%s)", user["id"], type(e).__name__)
    return user, rehash


# PINs that must not stay in use: every "trivial" PIN validate_pin refuses, plus the
# test PINs that were published in sql/legacy/TEST_USER_PINS.sql (public repository).
def weak_pins() -> list[str]:
    out = {d * 4 for d in "0123456789"}
    for start in range(10):
        up = "".join(str((start + k)) for k in range(4) if start + k <= 9)
        dn = "".join(str((start - k)) for k in range(4) if start - k >= 0)
        if len(up) == 4: out.add(up)
        if len(dn) == 4: out.add(dn)
    out |= {"1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999", "1234",
            "0000", "1212", "1122", "1004", "2000", "2020", "2025", "2026", "2027"}
    return sorted(out)


# (user id, pin_hash) -> weak PIN found or "" : bcrypt is slow (~0.1 s a check, ~50 checks per
# account), and the answer only changes when the stored hash changes, so compute it once.
_weak_cache: dict = {}
_weak_progress: dict = {}   # (user id, pin_hash) -> next weak PIN index to try


def find_weak_pin_users(db, q, budget_seconds: float = 2.0) -> list[dict]:
    """Active users whose PIN is trivial or was published AND can still be used to sign in
    (no password yet, or PIN sign-in enabled). Uses the indexed HMAC lookup (instant); rows
    without a current lookup are checked with bcrypt once per stored hash, within a time
    budget per call so a request never blocks a worker for long."""
    from password_policy import pin_login_allowed
    weak = weak_pins()
    lookups = {pin_lookup(p): p for p in weak}
    sql = ("SELECT id, username, nom, prenom, role, pin_hash, pin_lookup FROM users "
           "WHERE actif=TRUE AND pin_hash IS NOT NULL")
    if not pin_login_allowed():
        sql += " AND password_hash IS NULL"
    rows = q(db, sql + " ORDER BY id") or []
    found = []
    import time as _time
    deadline = _time.monotonic() + budget_seconds
    for r in rows:
        hit = lookups.get(r.get("pin_lookup") or "")
        if not hit and not str(r.get("pin_lookup") or "").startswith(KEY_ID + "$"):
            ck = (r["id"], r["pin_hash"])
            if ck not in _weak_cache:
                # Resume where the previous call stopped; out of time → finished on a later call.
                i = _weak_progress.get(ck, 0)
                while i < len(weak) and _time.monotonic() <= deadline:
                    if verify_pin(weak[i], r["pin_hash"])[0]:
                        _weak_cache[ck] = weak[i]
                        break
                    i += 1
                else:
                    if i >= len(weak):
                        _weak_cache[ck] = ""
                if ck not in _weak_cache:
                    _weak_progress[ck] = i
                    continue
                _weak_progress.pop(ck, None)
            hit = _weak_cache[ck] or None
        if hit:
            found.append({"id": r["id"], "username": r["username"], "nom": r.get("nom"),
                          "prenom": r.get("prenom"), "role": r.get("role")})
    return found
