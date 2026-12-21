"""Two-factor authentication (TOTP): enrolment, verification, policy.

What this module guarantees
* The TOTP secret is stored SEALED (AES-256-GCM, key derived from SECRET_KEY, its own domain), never in clear: a database
  dump or backup does not hand out the seeds. Backup codes are stored as keyed hashes (HMAC-SHA256).
* A code is accepted ONCE: the time step it matched is recorded (``users.mfa_last_step``, compare-and-set), so a code
  that was seen (shoulder-surfing, a proxy log) cannot be replayed inside its 90 seconds of validity.
* Enrolment is SELF-SERVICE and confirmed: the user scans the QR code, types a real code, and only then is MFA switched
  on. Nobody else (no administrator) ever sees the secret, and an account cannot be locked out by an unconfirmed setup.
* Policy: ``MFA_REQUIRED_ROLES`` (e.g. ADMIN,FINANCE) must use MFA. ``MFA_GRACE_UNTIL`` (YYYY-MM-DD) gives those users
  until that day: they sign in normally and are told to enrol; after it, signing in leads straight into enrolment.

Rotating SECRET_KEY makes the sealed secrets unreadable: those users re-enrol (an administrator resets their MFA).
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from dataclasses import dataclass
from datetime import date
from typing import Optional

import pyotp
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from auth import SECRET_KEY

logger = logging.getLogger("sofem-mfa")

PERIOD = 30                 # seconds per TOTP step
WINDOW = 1                  # accepted clock drift: one step either side
PENDING_MINUTES = 15        # an unconfirmed enrolment expires
ISSUER = "SOFEM MES"
SEALED = "enc1:"
HASHED = "bc1:"
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


# ── sealed secrets ───────────────────────────────────────────────────────────────────────────

def _key(purpose: bytes) -> bytes:
    return hashlib.sha256(b"sofem-mfa:" + purpose + b":" + SECRET_KEY.encode()).digest()


def is_sealed(stored: Optional[str]) -> bool:
    return bool(stored) and stored.startswith(SEALED)


def seal(secret: str) -> str:
    nonce = os.urandom(12)
    return SEALED + base64.b64encode(nonce + AESGCM(_key(b"secret")).encrypt(nonce, secret.encode(), b"mfa-secret")).decode()


def unseal(stored: Optional[str]) -> Optional[str]:
    """The clear secret, or None when it cannot be read (empty, or sealed under another SECRET_KEY). A value that was
    never sealed (stored before this module) is returned as it is, and sealed by upgrade_legacy() at start-up."""
    if not stored:
        return None
    if not is_sealed(stored):
        return stored
    try:
        blob = base64.b64decode(stored[len(SEALED):])
        return AESGCM(_key(b"secret")).decrypt(blob[:12], blob[12:], b"mfa-secret").decode()
    except Exception:  # noqa: BLE001  (wrong key / corrupted)
        logger.error("a sealed MFA secret cannot be read (SECRET_KEY changed?): the user must re-enrol")
        return None


# ── TOTP, replay-proof ───────────────────────────────────────────────────────────────────────

def totp_step(secret: str, code: str, last_step: Optional[int] = None, now: Optional[float] = None) -> Optional[int]:
    """The time step ``code`` is valid for, or None. A step at or before ``last_step`` is refused (already used)."""
    code = re.sub(r"\s+", "", code or "")
    if not secret or not re.fullmatch(r"\d{6}", code):
        return None
    cur = int((time.time() if now is None else now) // PERIOD)
    totp = pyotp.TOTP(secret)
    found = None
    for step in range(cur - WINDOW, cur + WINDOW + 1):                  # always check all, constant work
        if hmac.compare_digest(totp.at(step * PERIOD), code):
            found = step
    if found is None or (last_step is not None and found <= int(last_step)):
        return None
    return found


# ── backup codes ─────────────────────────────────────────────────────────────────────────────

def _norm(code: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (code or "").upper())


def _bc_hash(code: str) -> str:
    return HASHED + hmac.new(_key(b"backup"), _norm(code).encode(), hashlib.sha256).hexdigest()


def new_backup_codes(count: int = 8, length: int = 10) -> list:
    """Clear codes to show the user ONCE, formatted XXXXX-XXXXX."""
    return ["".join(secrets.choice(_ALPHABET) for _ in range(length)) for _ in range(count)]


def pretty(code: str) -> str:
    return f"{code[:5]}-{code[5:]}" if len(code) == 10 else code


def hash_codes(codes) -> str:
    return json.dumps([_bc_hash(c) for c in codes])


def _load_codes(stored: Optional[str]) -> list:
    try:
        v = json.loads(stored or "[]")
        return [c for c in v if isinstance(c, str)] if isinstance(v, list) else []
    except ValueError:
        return []


def codes_left(stored: Optional[str]) -> int:
    return len(_load_codes(stored))


def consume_backup_code(stored: Optional[str], code: str):
    """(True, new JSON list without that code, hashed) when ``code`` is one of the stored ones, else (False, None).
    Entries stored before hashing existed (clear text) still match, and are hashed on the way out."""
    codes = _load_codes(stored)
    if not codes or len(_norm(code)) < 8:
        return False, None
    want = _bc_hash(code)
    hit = None
    for c in codes:
        same = hmac.compare_digest(c, want) if c.startswith(HASHED) else hmac.compare_digest(_norm(c), _norm(code))
        if same and hit is None:
            hit = c
    if hit is None:
        return False, None
    rest = [c if c.startswith(HASHED) else _bc_hash(c) for c in codes if c != hit]
    return True, json.dumps(rest)


# ── policy ───────────────────────────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class Policy:
    required: bool
    grace_until: Optional[date]
    in_grace: bool


def required_roles() -> set:
    return {r.strip().upper() for r in os.environ.get("MFA_REQUIRED_ROLES", "").split(",") if r.strip()}


def grace_until() -> Optional[date]:
    raw = os.environ.get("MFA_GRACE_UNTIL", "").strip()
    try:
        return date.fromisoformat(raw) if raw else None
    except ValueError:
        logger.error("MFA_GRACE_UNTIL=%r is not a date (YYYY-MM-DD): no grace period applies", raw)
        return None


def policy(role: Optional[str], today: Optional[date] = None) -> Policy:
    g = grace_until()
    today = today or date.today()
    return Policy(required=(role or "").upper() in required_roles(), grace_until=g, in_grace=bool(g and today <= g))


# ── enrolment helpers ────────────────────────────────────────────────────────────────────────

def provisioning_uri(secret: str, label: str) -> str:
    return pyotp.totp.TOTP(secret).provisioning_uri(name=label, issuer_name=ISSUER)


def qr_svg(text: str) -> str:
    """The QR code of ``text`` as a small SVG (drawn here: the secret never goes to an outside QR service)."""
    from reportlab.graphics.barcode import qrencoder
    q = qrencoder.QRCode(None, qrencoder.QRErrorCorrectLevel.M)
    q.addData(text)
    q.make()
    n, quiet = q.getModuleCount(), 4
    cells = "".join(f"M{c + quiet} {r + quiet}h1v1h-1z" for r in range(n) for c in range(n) if q.isDark(r, c))
    size = n + 2 * quiet
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" shape-rendering="crispEdges">'
            f'<rect width="{size}" height="{size}" fill="#fff"/><path d="{cells}" fill="#000"/></svg>')


def setup_fingerprint(row) -> str:
    """Changes when the account's MFA state or password changes: a setup token is good for one enrolment."""
    raw = f"{bool(row.get('mfa_enabled'))}|{row.get('password_hash') or ''}|{row.get('pin_hash') or ''}"
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


# ── database operations (one place that changes MFA columns) ─────────────────────────────────

def start_enrolment(db, uid: int, label: str) -> dict:
    """A NEW secret, kept pending until a real code confirms it; an enabled MFA keeps working meanwhile."""
    from database import exe
    secret = pyotp.random_base32()
    exe(db, "UPDATE users SET mfa_pending_secret=%s, mfa_pending_at=now() WHERE id=%s", (seal(secret), uid))
    uri = provisioning_uri(secret, label)
    return {"mfa_secret": secret, "otpauth_uri": uri, "qr_svg": qr_svg(uri)}


def finish_enrolment(db, uid: int, code: str) -> Optional[list]:
    """Confirm with a real code. Returns the backup codes (clear, shown once) or None when the code is wrong or the
    enrolment expired. The pending secret becomes THE secret only here."""
    from database import exe, q
    row = q(db, """SELECT mfa_pending_secret, (mfa_pending_at > now() - make_interval(mins => %s)) AS fresh
                   FROM users WHERE id=%s""", (PENDING_MINUTES, uid), fetch_one=True) or {}
    secret = unseal(row.get("mfa_pending_secret"))
    if not secret or not row.get("fresh"):
        return None
    step = totp_step(secret, code)
    if step is None:
        return None
    codes = new_backup_codes()
    n = exe(db, """UPDATE users SET mfa_secret=%s, mfa_enabled=TRUE, mfa_backup_codes=%s, mfa_last_step=%s,
                          mfa_enrolled_at=now(), mfa_pending_secret=NULL, mfa_pending_at=NULL
                   WHERE id=%s AND mfa_pending_secret IS NOT NULL""", (seal(secret), hash_codes(codes), step, uid))
    return [pretty(c) for c in codes] if n else None


def verify_login_code(db, row, code: str) -> bool:
    """TOTP (accepted once) or a backup code (consumed). Compare-and-set, so two requests cannot both use one code."""
    from database import exe
    secret = unseal(row.get("mfa_secret"))
    step = totp_step(secret, code, row.get("mfa_last_step")) if secret else None
    if step is not None:
        return bool(exe(db, "UPDATE users SET mfa_last_step=%s WHERE id=%s AND (mfa_last_step IS NULL OR mfa_last_step < %s)",
                        (step, row["id"], step)))
    ok, rest = consume_backup_code(row.get("mfa_backup_codes"), code)
    if ok:
        return bool(exe(db, "UPDATE users SET mfa_backup_codes=%s WHERE id=%s AND mfa_backup_codes IS NOT DISTINCT FROM %s",
                        (rest, row["id"], row.get("mfa_backup_codes"))))
    return False


def regenerate_backup_codes(db, uid: int) -> list:
    from database import exe
    codes = new_backup_codes()
    exe(db, "UPDATE users SET mfa_backup_codes=%s WHERE id=%s", (hash_codes(codes), uid))
    return [pretty(c) for c in codes]


def disable(db, uid: int) -> None:
    from database import exe
    exe(db, """UPDATE users SET mfa_enabled=FALSE, mfa_secret=NULL, mfa_backup_codes=NULL, mfa_pending_secret=NULL,
                      mfa_pending_at=NULL, mfa_last_step=NULL, mfa_enrolled_at=NULL WHERE id=%s""", (uid,))


def upgrade_legacy(db) -> int:
    """Start-up, idempotent: seal clear-text secrets and hash clear-text backup codes stored before this module."""
    from database import exe, q
    n = 0
    for u in q(db, "SELECT id, mfa_secret, mfa_backup_codes FROM users WHERE mfa_secret IS NOT NULL OR mfa_backup_codes IS NOT NULL") or []:
        secret, codes = u.get("mfa_secret"), u.get("mfa_backup_codes")
        new_secret = seal(secret) if secret and not is_sealed(secret) else secret
        listed = _load_codes(codes)
        new_codes = json.dumps([c if c.startswith(HASHED) else _bc_hash(c) for c in listed]) if listed and any(not c.startswith(HASHED) for c in listed) else codes
        if new_secret != secret or new_codes != codes:
            exe(db, "UPDATE users SET mfa_secret=%s, mfa_backup_codes=%s WHERE id=%s", (new_secret, new_codes, u["id"]))
            n += 1
    if n:
        logger.info("MFA: %d account(s) upgraded to sealed secrets and hashed backup codes", n)
    return n
