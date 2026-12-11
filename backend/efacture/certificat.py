"""
Storage of the E-Facture signing certificate (table efacture_certificat, one row at most).

The PKCS#12 file and its password are kept encrypted with AES-256-GCM under a key derived from
the server's SECRET_KEY, so a database dump alone does not give the private key away. If
SECRET_KEY changes, the stored certificate can no longer be read: the administrator imports it
again (the status says so).
"""
from __future__ import annotations

import hashlib
import os
from typing import Optional

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from database import exe, q
from efacture.signing import CertificateError, certificate_info, load_p12, validity_problem

MAX_P12_BYTES = 100_000
_AAD = b"sofem-efacture-certificat"


def _key() -> bytes:
    secret = os.environ.get("SECRET_KEY", "")
    if not secret:
        raise CertificateError("SECRET_KEY absent : le certificat ne peut pas être protégé")
    return hashlib.sha256(b"efacture-certificat:" + secret.encode()).digest()


def _encrypt(data: bytes) -> bytes:
    nonce = os.urandom(12)
    return nonce + AESGCM(_key()).encrypt(nonce, data, _AAD)


def _decrypt(blob: bytes) -> bytes:
    blob = bytes(blob)
    return AESGCM(_key()).decrypt(blob[:12], blob[12:], _AAD)


def save(db, data: bytes, password: str, role: str, user_id: Optional[int]) -> dict:
    """Check the file (readable, private key, RSA, valid today) and store it encrypted."""
    if not data:
        raise CertificateError("Fichier vide")
    if len(data) > MAX_P12_BYTES:
        raise CertificateError("Fichier trop volumineux pour un certificat .p12 / .pfx")
    _, cert, _ = load_p12(data, password)
    problem = validity_problem(cert)
    if problem:
        raise CertificateError(problem)
    info = certificate_info(cert)
    role = (role or "").strip()[:100] or "CEO"
    exe(db, "DELETE FROM efacture_certificat")
    exe(db, """INSERT INTO efacture_certificat (id, p12_chiffre, mdp_chiffre, role_signataire, titulaire, emetteur,
                   numero_serie, valide_du, valide_au, empreinte, importe_par)
               VALUES (1, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
        (_encrypt(data), _encrypt((password or "").encode()), role, info["titulaire"][:255], info["emetteur"][:255],
         info["numero_serie"][:100], info["valide_du"], info["valide_au"], info["empreinte_sha256"][:100], user_id))
    return status(db)


def delete(db) -> None:
    exe(db, "DELETE FROM efacture_certificat")


def _row(db) -> Optional[dict]:
    rows = q(db, """SELECT c.*, NULLIF(TRIM(CONCAT(u.prenom, ' ', u.nom)), '') AS importe_par_nom
                    FROM efacture_certificat c LEFT JOIN users u ON u.id = c.importe_par WHERE c.id = 1""")
    return rows[0] if rows else None


def _load(row: dict):
    try:
        data, password = _decrypt(row["p12_chiffre"]), _decrypt(row["mdp_chiffre"]).decode()
    except Exception:
        raise CertificateError("Le certificat enregistré ne peut plus être lu (clé du serveur changée) : importez-le à nouveau")
    return load_p12(data, password)


def status(db) -> dict:
    """What the pages show. Never includes the file or the password."""
    row = _row(db)
    if not row:
        return {"configure": False}
    out = {"configure": True, "role_signataire": row["role_signataire"], "importe_le": row["importe_le"],
           "importe_par_nom": row.get("importe_par_nom"), "probleme": None}
    try:
        _, cert, _ = _load(row)
        out.update(certificate_info(cert))
        out["probleme"] = validity_problem(cert)
    except CertificateError as e:
        out.update({"titulaire": row["titulaire"], "emetteur": row["emetteur"], "numero_serie": row["numero_serie"],
                    "valide_du": row["valide_du"], "valide_au": row["valide_au"]})
        out["probleme"] = str(e)
    return out


def signer(db):
    """(key, cert, chain, role) of the stored certificate, None when there is none.
    CertificateError when one is stored but cannot sign (expired, unreadable)."""
    row = _row(db)
    if not row:
        return None
    key, cert, chain = _load(row)
    problem = validity_problem(cert)
    if problem:
        raise CertificateError(problem)
    return key, cert, chain, row["role_signataire"]
