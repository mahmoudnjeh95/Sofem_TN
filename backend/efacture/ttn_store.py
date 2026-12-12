"""
The TTN web-service connection (table efacture_ttn, one row at most), set by an administrator.
The password is encrypted like the signing certificate (AES-256-GCM, key from SECRET_KEY) and is
never returned by the API.
"""
from __future__ import annotations

from typing import Optional
from urllib.parse import urlparse

from database import exe, q
from efacture.certificat import _decrypt, _encrypt
from efacture.teif import identifier_type, normalize_identifier
from efacture.ttn import PRODUCTION_URL, TtnConfig

ENVIRONNEMENTS = ("TEST", "PRODUCTION")


class TtnConfigError(ValueError):
    """Settings that cannot be saved or used (message in French, shown to the user)."""


def _row(db) -> Optional[dict]:
    rows = q(db, """SELECT t.*, NULLIF(TRIM(CONCAT(u.prenom, ' ', u.nom)), '') AS modifie_par_nom
                    FROM efacture_ttn t LEFT JOIN users u ON u.id = t.modifie_par WHERE t.id = 1""")
    return rows[0] if rows else None


def status(db) -> dict:
    row = _row(db)
    if not row:
        return {"configure": False}
    return {"configure": True, "environnement": row["environnement"], "url": row["url"], "login": row["login"],
            "matricule": row["matricule"], "modifie_le": row["modifie_le"], "modifie_par_nom": row.get("modifie_par_nom")}


def save(db, environnement: str, url: str, login: str, password: Optional[str], matricule: Optional[str],
         user_id: Optional[int]) -> dict:
    env = (environnement or "").upper()
    if env not in ENVIRONNEMENTS:
        raise TtnConfigError("Environnement attendu : TEST ou PRODUCTION")
    url = (url or "").strip() or (PRODUCTION_URL if env == "PRODUCTION" else "")
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise TtnConfigError("Adresse du service TTN invalide (http://… ou https://…, donnée par TTN)")
    login = (login or "").strip()
    if not login:
        raise TtnConfigError("Identifiant TTN obligatoire")
    mf = normalize_identifier(matricule) if (matricule or "").strip() else None
    if mf and identifier_type(mf) != "I-01":
        raise TtnConfigError("Matricule fiscal invalide (13 caractères, ex. 1234567AAM000)")
    row = _row(db)
    if password:
        blob = _encrypt(password.encode())
    elif row:
        blob = row["mdp_chiffre"]
    else:
        raise TtnConfigError("Mot de passe TTN obligatoire")
    exe(db, "DELETE FROM efacture_ttn")
    exe(db, """INSERT INTO efacture_ttn (id, environnement, url, login, mdp_chiffre, matricule, modifie_par)
               VALUES (1, %s, %s, %s, %s, %s, %s)""", (env, url[:300], login[:100], bytes(blob), mf, user_id))
    return status(db)


def delete(db) -> None:
    exe(db, "DELETE FROM efacture_ttn")


def config(db, company_mf: Optional[str]) -> Optional[TtnConfig]:
    """Ready-to-use connection, None when none is set. TtnConfigError if it cannot be used."""
    row = _row(db)
    if not row:
        return None
    try:
        password = _decrypt(row["mdp_chiffre"]).decode()
    except Exception:
        raise TtnConfigError("Le mot de passe TTN enregistré ne peut plus être lu (clé du serveur changée) : saisissez-le à nouveau")
    matricule = row["matricule"] or normalize_identifier(company_mf)
    if identifier_type(matricule) != "I-01":
        raise TtnConfigError("Matricule fiscal de la société invalide : renseignez-le dans Paramètres")
    return TtnConfig(url=row["url"], login=row["login"], password=password, matricule=matricule)
