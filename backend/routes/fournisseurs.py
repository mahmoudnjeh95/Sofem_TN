"""SOFEM MES v6.0 — Fournisseurs (with files, params, mode_reglement)"""

import logging
import base64
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from database import get_db, q, exe, serialize
from auth import require_roles_decorator, require_manager_or_admin
from models import FournisseurCreate, FournisseurUpdate, FournisseurFileCreate
from activity_logger import log_database_operation, log_with_data, log_delete

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/fournisseurs", tags=["fournisseurs"])

MAX_FILE_SIZE = 5 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp",
                 "application/pdf", "image/tiff"}

SUPPLIER_DB_FIELDS = {
    "code", "nom", "contact", "telephone", "email", "adresse",
    "ville", "matricule_fiscal", "statut", "notes",
    "mode_reglement", "parametres_custom",
}


def _migrate(db):
    exe(db, "ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS mode_reglement VARCHAR(50)")
    exe(db, "ALTER TABLE fournisseurs ADD COLUMN IF NOT EXISTS parametres_custom JSONB DEFAULT '{}'")
    exe(db, """
        CREATE TABLE IF NOT EXISTS fournisseur_files (
            id               SERIAL PRIMARY KEY,
            fournisseur_id   INTEGER NOT NULL REFERENCES fournisseurs(id) ON DELETE CASCADE,
            filename         TEXT    NOT NULL,
            content_type     TEXT    NOT NULL DEFAULT 'application/octet-stream',
            file_data        TEXT    NOT NULL,
            file_size        INTEGER DEFAULT 0,
            uploaded_at      TIMESTAMP DEFAULT NOW()
        )
    """)


@router.get("", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def list_fournisseurs(conn=Depends(get_db)):
    try:
        _migrate(conn)
        rows = q(conn, "SELECT * FROM fournisseurs ORDER BY nom")
        return serialize(rows)
    except Exception as e:
        logger.error(f"Error listing fournisseurs: {e}")
        return []


@router.get("/{fid}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def get_fournisseur(fid: int, conn=Depends(get_db), user=Depends(require_manager_or_admin)):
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


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
@log_database_operation(action="CREATE", entity_type="FOURNISSEUR")
def create_fournisseur(data: FournisseurCreate, conn=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    _migrate(conn)
    if not data.code:
        count = q(conn, "SELECT COUNT(*) as c FROM fournisseurs", fetch_one=True)["c"]
        data.code = f"FOURN-{count+1:04d}"
    payload = data.dict(exclude_none=True)
    payload.pop("pays", None)
    payload = {k: v for k, v in payload.items() if k in SUPPLIER_DB_FIELDS}
    if "parametres_custom" in payload and isinstance(payload["parametres_custom"], dict):
        import json
        payload["parametres_custom"] = json.dumps(payload["parametres_custom"])
    columns = ",".join(payload.keys())
    placeholders = ",".join(["%s"] * len(payload))
    fid = exe(conn, f"INSERT INTO fournisseurs ({columns}) VALUES ({placeholders})",
              tuple(payload.values()))
    return {"id": fid, "message": "Fournisseur créé"}


@router.put("/{fid}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
@log_with_data(action="UPDATE", entity_type="FOURNISSEUR", entity_id_param="fid")
def update_fournisseur(fid: int, data: FournisseurUpdate, conn=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    _migrate(conn)
    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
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


@router.delete("/{fid}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "WAREHOUSE_MANAGER"]))])
@log_delete(entity_type="FOURNISSEUR")
def delete_fournisseur(fid: int, conn=Depends(get_db), user=Depends(require_manager_or_admin), request: Request = None):
    exe(conn, "DELETE FROM fournisseurs WHERE id=%s", (fid,))
    return {"message": "Fournisseur supprimé"}


# ── File attachments ──────────────────────────────────────────

@router.get("/{fid}/files", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def list_files(fid: int, conn=Depends(get_db)):
    _migrate(conn)
    return serialize(q(conn, """
        SELECT id, filename, content_type, file_size, uploaded_at
        FROM fournisseur_files WHERE fournisseur_id=%s ORDER BY uploaded_at DESC
    """, (fid,)))


@router.post("/{fid}/files", status_code=201, dependencies=[Depends(require_manager_or_admin)])
def upload_file(fid: int, data: FournisseurFileCreate, conn=Depends(get_db)):
    _migrate(conn)
    if not q(conn, "SELECT id FROM fournisseurs WHERE id=%s", (fid,), fetch_one=True):
        raise HTTPException(404, "Fournisseur introuvable")
    if data.content_type not in ALLOWED_TYPES:
        raise HTTPException(400, f"Type non autorisé: {data.content_type}")
    try:
        raw_size = len(base64.b64decode(data.file_data))
    except Exception:
        raise HTTPException(400, "Données base64 invalides")
    if raw_size > MAX_FILE_SIZE:
        raise HTTPException(400, "Fichier trop volumineux (max 5 Mo)")
    file_id = exe(conn, """
        INSERT INTO fournisseur_files (fournisseur_id, filename, content_type, file_data, file_size)
        VALUES (%s,%s,%s,%s,%s)
    """, (fid, data.filename, data.content_type, data.file_data, raw_size))
    return {"id": file_id, "message": "Fichier ajouté"}


@router.get("/{fid}/files/{file_id}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def download_file(fid: int, file_id: int, conn=Depends(get_db)):
    _migrate(conn)
    row = q(conn, "SELECT * FROM fournisseur_files WHERE id=%s AND fournisseur_id=%s",
            (file_id, fid), fetch_one=True)
    if not row:
        raise HTTPException(404, "Fichier introuvable")
    try:
        raw = base64.b64decode(row["file_data"])
        return Response(content=raw, media_type=row["content_type"],
                        headers={"Content-Disposition": f'attachment; filename="{row["filename"]}"'})
    except Exception:
        raise HTTPException(500, "Erreur lors du téléchargement")


@router.delete("/{fid}/files/{file_id}", dependencies=[Depends(require_manager_or_admin)])
def delete_file(fid: int, file_id: int, conn=Depends(get_db)):
    _migrate(conn)
    if not q(conn, "SELECT id FROM fournisseur_files WHERE id=%s AND fournisseur_id=%s",
             (file_id, fid), fetch_one=True):
        raise HTTPException(404, "Fichier introuvable")
    exe(conn, "DELETE FROM fournisseur_files WHERE id=%s", (file_id,))
    return {"message": "Fichier supprimé"}
