"""Optimistic locking for documents several people can edit (devis, commandes, BC, factures, OF).

Every such row has a ``version`` (migration 0064) that a trigger raises by one on each UPDATE. The GET
endpoints return it with the document; a client that edits sends it back as ``If-Match: "<version>"``.
If the row has changed since, the edit is refused with 409 ``VERSION_CONFLICT`` instead of silently
overwriting someone else's work. No ``If-Match`` header = no check (legacy screens, scripts, API users).
"""
import re
from typing import Optional

from fastapi import HTTPException, Request

from database import q

TABLES = frozenset({"devis", "commandes_client", "bons_commande", "factures", "ordres_fabrication"})
_ETAG = re.compile(r'^(?:W/)?"?(\d{1,9})"?$')


def expected_version(request: Optional[Request]) -> Optional[int]:
    """The version the client edited from: ``If-Match: "7"`` / ``W/"7"`` / ``7``. None = not sent (or ``*``)."""
    raw = request.headers.get("if-match") if request is not None else None
    if raw is None or raw.strip() in ("", "*"):
        return None
    m = _ETAG.match(raw.strip())
    if not m:
        raise HTTPException(400, 'If-Match invalide : attendu un numéro de version, ex. "3"')
    return int(m.group(1))


def check_version(db, table: str, row_id: int, request: Optional[Request]) -> Optional[int]:
    """Refuse the edit (409) when the row is no longer at the version the client read. Locks the row for the
    rest of the transaction so nobody can slip in between this check and the update. Returns the current version."""
    expected = expected_version(request)
    if expected is None:
        return None
    if table not in TABLES:
        raise ValueError(f"no version column on {table}")
    row = q(db, f"SELECT version FROM {table} WHERE id = %s FOR UPDATE", (row_id,), fetch_one=True)
    if row is None:
        return None                                   # the route reports 404 itself
    current = int(row["version"])
    if current != expected:
        raise HTTPException(409, detail={
            "code": "VERSION_CONFLICT",
            "error": "Ce document a été modifié par quelqu'un d'autre depuis que vous l'avez ouvert : "
                     "rechargez-le pour voir la dernière version avant de modifier.",
            "current_version": current, "your_version": expected})
    return current
