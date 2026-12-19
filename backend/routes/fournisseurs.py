"""SOFEM MES v6.0 — Fournisseurs (with files, params, mode_reglement)"""

import logging
import base64
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from database import get_db, q, exe, serialize, log_activity, atomic
from safe_files import validate_upload, safe_file_response, clean_filename
from auth import require_roles_decorator, require_manager_or_admin, get_current_user

# Suppliers page: warehouse manager (nav.ts); finance reads them for supplier invoices and payments.
SUPPLIER_READ_ROLES = ["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]
SUPPLIER_WRITE_ROLES = ["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]
from models import FournisseurCreate, FournisseurUpdate, FournisseurFileCreate
from activity_logger import log_database_operation, log_with_data

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/fournisseurs", tags=["fournisseurs"])

MAX_FILE_SIZE = 5 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp",
                 "application/pdf", "image/tiff"}

SUPPLIER_DB_FIELDS = {
    "code", "nom", "contact", "telephone", "email", "adresse",
    "ville", "matricule_fiscal", "statut", "notes",
    "mode_reglement", "parametres_custom",
    "delai_paiement_jours", "tva_defaut", "soumis_retenue", "taux_retenue",
    "nature_retenue", "compte_comptable",
}


def _check_fiscal(payload: dict, pays=None):
    from fiscal import NATURES_RETENUE, clean_matricule
    if "matricule_fiscal" in payload:
        payload["matricule_fiscal"] = clean_matricule(payload["matricule_fiscal"], pays, "fournisseur")
    n = payload.get("nature_retenue")
    if n is not None:
        n = str(n).upper() or None
        if n and n not in NATURES_RETENUE:
            raise HTTPException(400, f"Nature de retenue invalide ({', '.join(NATURES_RETENUE)})")
        payload["nature_retenue"] = n


def _next_code(db) -> str:
    rows = q(db, "SELECT code FROM fournisseurs WHERE code LIKE 'FOURN-%' ORDER BY id DESC LIMIT 1")
    last = 0
    if rows:
        try:
            last = int(rows[0]["code"].split("-")[-1])
        except (ValueError, IndexError):
            pass
    return f"FOURN-{str(last + 1).zfill(3)}"


def _migrate(db):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


# List = every fournisseurs column except the free-text `notes` and the `parametres_custom` JSON (the detail screens
# load GET /api/fournisseurs/{id}); `nb_parametres` is what the list badge needs. A column added to `fournisseurs`
# later must be added here (tests/test_party_list_columns.py checks it).
_LIST_COLS = ", ".join(
    ["id", "code", "nom", "contact", "contact_person", "telephone", "email", "adresse", "ville",
     "matricule_fiscal", "statut", "actif", "mode_reglement", "delai_paiement_jours", "delai_livraison_jours",
     "tva_defaut", "soumis_retenue", "taux_retenue", "nature_retenue", "compte_comptable", "created_at"]
) + """, CASE WHEN jsonb_typeof(parametres_custom)='object'
                 THEN (SELECT COUNT(*) FROM jsonb_object_keys(parametres_custom)) ELSE 0 END AS nb_parametres"""


@router.get("", dependencies=[Depends(require_roles_decorator(SUPPLIER_READ_ROLES))])
def list_fournisseurs(conn=Depends(get_db)):
    try:
        _migrate(conn)
        rows = q(conn, f"SELECT {_LIST_COLS} FROM fournisseurs ORDER BY nom")
        return serialize(rows)
    except Exception as e:
        logger.error(f"Error listing fournisseurs: {e}")
        return []


@router.get("/{fid}", dependencies=[Depends(require_roles_decorator(SUPPLIER_READ_ROLES))])
def get_fournisseur(fid: int, conn=Depends(get_db), user=Depends(get_current_user)):
    _migrate(conn)
    row = q(conn, "SELECT * FROM fournisseurs WHERE id=%s", (fid,), fetch_one=True)
    if not row:
        raise HTTPException(404, "Fournisseur introuvable")
    row["materiaux"] = q(conn, """
        SELECT m.code, m.nom, m.unite, mf.prix_unitaire, mf.delai_jours, mf.principal
        FROM materiau_fournisseurs mf
        JOIN materiaux m ON m.id = mf.materiau_id
        WHERE mf.fournisseur_id=%s
    """, (fid,))
    row["historique_commandes"] = q(conn, """
        SELECT bc.numero AS bc_numero, bc.statut, bc.created_at,
               COALESCE(SUM(brl.quantite_recue * brl.prix_unitaire_snapshot), 0) AS total_ht
        FROM bons_commande bc
        LEFT JOIN bons_reception br ON br.bc_id = bc.id
        LEFT JOIN br_lignes brl ON brl.br_id = br.id
        WHERE bc.fournisseur ILIKE %s
        GROUP BY bc.id, bc.numero, bc.statut, bc.created_at
        ORDER BY bc.created_at DESC LIMIT 10
    """, (f"%{row['nom']}%",))
    row["files"] = q(conn, """
        SELECT id, filename, content_type, file_size, uploaded_at
        FROM fournisseur_files WHERE fournisseur_id=%s ORDER BY uploaded_at DESC
    """, (fid,))
    return serialize(row)


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(SUPPLIER_WRITE_ROLES))])
@log_database_operation(action="CREATE", entity_type="FOURNISSEUR")
def create_fournisseur(data: FournisseurCreate, conn=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    _migrate(conn)
    if not data.code:
        data.code = _next_code(conn)
    payload = data.dict(exclude_none=True)
    _check_fiscal(payload, data.pays)
    payload.pop("pays", None)
    payload = {k: v for k, v in payload.items() if k in SUPPLIER_DB_FIELDS}
    if "parametres_custom" in payload and isinstance(payload["parametres_custom"], dict):
        import json
        payload["parametres_custom"] = json.dumps(payload["parametres_custom"])
    columns = ",".join(payload.keys())
    placeholders = ",".join(["%s"] * len(payload))
    row = q(conn, f"INSERT INTO fournisseurs ({columns}) VALUES ({placeholders}) RETURNING id",
            tuple(payload.values()), fetch_one=True)
    conn.commit()
    fid = row["id"] if row else None
    return {"id": fid, "message": "Fournisseur créé"}


@router.put("/{fid}", dependencies=[Depends(require_roles_decorator(SUPPLIER_WRITE_ROLES))])
@log_with_data(action="UPDATE", entity_type="FOURNISSEUR", entity_id_param="fid")
def update_fournisseur(fid: int, data: FournisseurUpdate, conn=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    _migrate(conn)
    fields, vals = [], []
    changes = data.dict(exclude_none=True)
    for k in ("delai_paiement_jours", "tva_defaut", "taux_retenue", "nature_retenue", "compte_comptable"):   # may be cleared (null = default)
        if k in data.__fields_set__:
            changes[k] = getattr(data, k)
    _check_fiscal(changes, data.pays)
    for f, v in changes.items():
        if f not in SUPPLIER_DB_FIELDS:
            continue
        if f == "parametres_custom" and isinstance(v, dict):
            import json
            v = json.dumps(v)
        fields.append(f"{f}=%s")
        vals.append(v)
    if not fields:
        raise HTTPException(400, "Aucune donnée")
    vals.append(fid)
    exe(conn, f"UPDATE fournisseurs SET {','.join(fields)} WHERE id=%s", vals)
    return {"message": "Fournisseur mis à jour"}


@router.delete("/{fid}", dependencies=[Depends(require_roles_decorator(SUPPLIER_WRITE_ROLES))])
@atomic
def delete_fournisseur(fid: int, force: bool = False, conn=Depends(get_db),
                       user=Depends(get_current_user), request: Request = None):
    _migrate(conn)
    fourn = q(conn, "SELECT * FROM fournisseurs WHERE id=%s", (fid,), fetch_one=True)
    if not fourn:
        raise HTTPException(404, "Fournisseur introuvable")

    bc_count  = int((q(conn, "SELECT COUNT(*) AS n FROM bons_commande WHERE fournisseur_id=%s",      (fid,), fetch_one=True) or {}).get("n", 0))
    mf_count  = int((q(conn, "SELECT COUNT(*) AS n FROM materiau_fournisseurs WHERE fournisseur_id=%s", (fid,), fetch_one=True) or {}).get("n", 0))
    lc_count  = int((q(conn, "SELECT COUNT(*) AS n FROM lettres_change WHERE fournisseur_id=%s",     (fid,), fetch_one=True) or {}).get("n", 0))
    linked = bc_count + mf_count + lc_count

    parts = []
    if bc_count: parts.append(f"{bc_count} bon(s) de commande")
    if mf_count: parts.append(f"{mf_count} matériau(x) associé(s)")
    if lc_count: parts.append(f"{lc_count} lettre(s) de change")

    if linked > 0 and not force:
        raise HTTPException(
            409,
            f"Ce fournisseur est lié à : {', '.join(parts)}. "
            f"La suppression forcée nullifiera ces références (les documents restent consultables)."
        )

    if force and linked > 0:
        if bc_count:
            exe(conn, "UPDATE bons_commande SET fournisseur_id = NULL WHERE fournisseur_id = %s", (fid,))
        if mf_count:
            exe(conn, "DELETE FROM materiau_fournisseurs WHERE fournisseur_id = %s", (fid,))
        if lc_count:
            exe(conn, "UPDATE lettres_change SET fournisseur_id = NULL WHERE fournisseur_id = %s", (fid,))

    exe(conn, "DELETE FROM fournisseurs WHERE id=%s", (fid,))

    log_activity(
        conn,
        action="DELETE",
        entity_type="FOURNISSEUR",
        entity_id=fid,
        entity_numero=fourn.get("code"),
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(),
        changes_summary=f"FOURNISSEUR supprimé · {fourn.get('code')} · {fourn.get('nom')}"
                        + (f" (forcé: {', '.join(parts)})" if linked > 0 else ""),
        ip_address=request.client.host if request and request.client else None,
        application_module="fournisseurs"
    )

    return {"message": f"Fournisseur {fourn.get('nom')} supprimé"}


# ── File attachments ──────────────────────────────────────────

@router.get("/{fid}/files", dependencies=[Depends(require_roles_decorator(SUPPLIER_READ_ROLES))])
def list_files(fid: int, conn=Depends(get_db)):
    _migrate(conn)
    return serialize(q(conn, """
        SELECT id, filename, content_type, file_size, uploaded_at
        FROM fournisseur_files WHERE fournisseur_id=%s ORDER BY uploaded_at DESC
    """, (fid,)))


@router.post("/{fid}/files", status_code=201, dependencies=[Depends(require_roles_decorator(SUPPLIER_WRITE_ROLES))])
def upload_file(fid: int, data: FournisseurFileCreate, conn=Depends(get_db)):
    _migrate(conn)
    if not q(conn, "SELECT id FROM fournisseurs WHERE id=%s", (fid,), fetch_one=True):
        raise HTTPException(404, "Fournisseur introuvable")
    try:
        _raw = base64.b64decode(data.file_data)
    except Exception:
        raise HTTPException(400, "Données base64 invalides")
    raw_size = len(_raw)
    _ctype = validate_upload(data.content_type, _raw)
    if raw_size > MAX_FILE_SIZE:
        raise HTTPException(400, "Fichier trop volumineux (max 5 Mo)")
    file_id = q(conn, """
        INSERT INTO fournisseur_files (fournisseur_id, filename, content_type, file_data, file_size)
        VALUES (%s,%s,%s,%s,%s) RETURNING id
    """, (fid, clean_filename(data.filename), _ctype, data.file_data, raw_size), fetch_one=True)["id"]
    return {"id": file_id, "message": "Fichier ajouté"}


@router.get("/{fid}/files/{file_id}", dependencies=[Depends(require_roles_decorator(SUPPLIER_READ_ROLES))])
def download_file(fid: int, file_id: int, conn=Depends(get_db)):
    _migrate(conn)
    row = q(conn, "SELECT * FROM fournisseur_files WHERE id=%s AND fournisseur_id=%s",
            (file_id, fid), fetch_one=True)
    if not row:
        raise HTTPException(404, "Fichier introuvable")
    try:
        raw = base64.b64decode(row["file_data"])
        return safe_file_response(raw, row["content_type"], row["filename"], download=True)
    except Exception:
        raise HTTPException(500, "Erreur lors du téléchargement")


@router.delete("/{fid}/files/{file_id}", dependencies=[Depends(require_roles_decorator(SUPPLIER_WRITE_ROLES))])
def delete_file(fid: int, file_id: int, conn=Depends(get_db)):
    _migrate(conn)
    if not q(conn, "SELECT id FROM fournisseur_files WHERE id=%s AND fournisseur_id=%s",
             (file_id, fid), fetch_one=True):
        raise HTTPException(404, "Fichier introuvable")
    exe(conn, "DELETE FROM fournisseur_files WHERE id=%s", (file_id,))
    return {"message": "Fichier supprimé"}
