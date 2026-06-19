"""SOFEM MES v6.0 — Clients (Commit 02 — contact, pays, mode_reglement, parametres_custom, files)"""

import logging
import json
import base64
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from database import get_db, q, exe, serialize, soft_delete, log_activity, cancel_document
from auth import require_roles_decorator, require_manager_or_admin, get_current_user
from models import ClientCreate, ClientUpdate, ClientFileCreate, DeactivateRequest, CancelRequest
from activity_logger import log_database_operation, log_with_data, log_delete

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/clients", tags=["clients"])

MAX_FILE_SIZE = 5 * 1024 * 1024  # 5 MB in bytes (base64 length ≈ 4/3 of raw)
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp",
                 "application/pdf", "image/tiff"}


def _migrate(db):
    """Idempotent migrations — run on every request that touches clients."""
    exe(db, "ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact TEXT")
    exe(db, "ALTER TABLE clients ADD COLUMN IF NOT EXISTS pays VARCHAR(50) DEFAULT 'Tunisie'")
    exe(db, "ALTER TABLE clients ADD COLUMN IF NOT EXISTS mode_reglement VARCHAR(50)")
    exe(db, "ALTER TABLE clients ADD COLUMN IF NOT EXISTS parametres_custom JSONB DEFAULT '{}'")
    exe(db, "ALTER TABLE clients ADD COLUMN IF NOT EXISTS alerte_paiement BOOLEAN DEFAULT FALSE")
    exe(db, "ALTER TABLE clients ADD COLUMN IF NOT EXISTS alerte_paiement_motif TEXT")
    exe(db, """
        CREATE TABLE IF NOT EXISTS client_files (
            id            SERIAL PRIMARY KEY,
            client_id     INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
            filename      TEXT    NOT NULL,
            content_type  TEXT    NOT NULL DEFAULT 'application/octet-stream',
            file_data     TEXT    NOT NULL,
            file_size     INTEGER DEFAULT 0,
            uploaded_at   TIMESTAMP DEFAULT NOW()
        )
    """)


def next_code(db) -> str:
    rows = q(db, """
        SELECT COALESCE(
            MAX(CAST(SUBSTRING(code FROM '[0-9]+') AS INTEGER)), 0
        ) as max_code_num
        FROM clients
        WHERE code ~ 'CLT-[0-9]+'
    """)
    max_num = rows[0].get("max_code_num") or 0 if rows else 0
    return f"CLT-{str(max_num + 1).zfill(3)}"


@router.get("", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))])
def list_clients(show_inactive: bool = False, db=Depends(get_db)):
    _migrate(db)
    if show_inactive:
        return serialize(q(db, """
            SELECT * FROM clients
            ORDER BY COALESCE(NULLIF(REGEXP_REPLACE(code,'\\D','','g'),'')::int,999999), nom
        """))
    return serialize(q(db, """
        SELECT * FROM clients WHERE actif=TRUE
        ORDER BY COALESCE(NULLIF(REGEXP_REPLACE(code,'\\D','','g'),'')::int,999999), nom
    """))


@router.get("/next-code", dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE"]))])
def get_next_code(db=Depends(get_db)):
    _migrate(db)
    return {"code": next_code(db)}


@router.get("/{cid}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))])
def get_client(cid: int, db=Depends(get_db)):
    _migrate(db)
    c = q(db, "SELECT * FROM clients WHERE id=%s", (cid,), fetch_one=True)
    if not c: raise HTTPException(404, "Client introuvable")
    c["ofs"] = q(db, """
        SELECT o.numero, o.statut, o.created_at, p.nom produit_nom
        FROM ordres_fabrication o JOIN produits p ON p.id=o.produit_id
        WHERE o.client_id=%s ORDER BY o.created_at DESC LIMIT 10
    """, (cid,))
    c["files"] = q(db, """
        SELECT id, filename, content_type, file_size, uploaded_at
        FROM client_files WHERE client_id=%s ORDER BY uploaded_at DESC
    """, (cid,))
    return serialize(c)


@router.post("", status_code=201, dependencies=[Depends(require_manager_or_admin)])
def create_client(data: ClientCreate, request: Request,
                  user=Depends(get_current_user), db=Depends(get_db)):
    _migrate(db)
    code = next_code(db)
    params_json = json.dumps(data.parametres_custom or {})
    cid = exe(db, """
        INSERT INTO clients
            (code, nom, contact, matricule_fiscal, adresse, ville, pays,
             telephone, email, mode_reglement, notes, parametres_custom)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb)
    """, (code, data.nom, data.contact, data.matricule_fiscal, data.adresse,
          data.ville, data.pays or 'Tunisie', data.telephone, data.email,
          data.mode_reglement, data.notes, params_json))

    log_activity(
        db, action="CREATE", entity_type="CLIENT",
        entity_id=cid, entity_numero=code,
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        new_value=data.dict(),
        changes_summary=f"Client {code} — {data.nom} créé",
        ip_address=request.client.host if request.client else None,
    )
    return {"id": cid, "code": code, "message": f"Client créé — {code}"}


@router.put("/{cid}", dependencies=[Depends(require_manager_or_admin)])
def update_client(cid: int, data: ClientUpdate, request: Request,
                  user=Depends(get_current_user), db=Depends(get_db)):
    _migrate(db)
    old = q(db, "SELECT * FROM clients WHERE id=%s", (cid,), fetch_one=True)
    if not old: raise HTTPException(404, "Client introuvable")

    update_dict = data.dict(exclude_none=True)
    if not update_dict: raise HTTPException(400, "Aucune donnée")

    fields, vals = [], []
    for f, v in update_dict.items():
        if f == "parametres_custom":
            fields.append("parametres_custom=%s::jsonb")
            vals.append(json.dumps(v))
        else:
            fields.append(f"{f}=%s")
            vals.append(v)
    vals.append(cid)
    exe(db, f"UPDATE clients SET {','.join(fields)} WHERE id=%s", vals)

    log_activity(
        db, action="UPDATE", entity_type="CLIENT",
        entity_id=cid, entity_numero=old.get("code"),
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        old_value={f: old.get(f) for f in update_dict.keys()},
        new_value=update_dict,
        changes_summary=f"Client {old.get('code')} mis à jour",
        ip_address=request.client.host if request.client else None,
    )
    return {"message": "Client mis à jour"}


@router.delete("/{cid}", dependencies=[Depends(require_manager_or_admin)])
@log_delete(entity_type="CLIENT")
def deactivate_client(cid: int, data: DeactivateRequest,
                      request: Request, user=Depends(get_current_user),
                      db=Depends(get_db)):
    client = q(db, "SELECT * FROM clients WHERE id=%s", (cid,), fetch_one=True)
    if not client: raise HTTPException(404, "Client introuvable")
    if not client.get("actif"): raise HTTPException(400, "Client déjà inactif")

    active_ofs = q(db, """
        SELECT COUNT(*) n FROM ordres_fabrication
        WHERE client_id=%s AND statut NOT IN ('COMPLETED','CANCELLED')
    """, (cid,), fetch_one=True)
    if active_ofs and active_ofs["n"] > 0:
        raise HTTPException(400,
            f"Client lié à {active_ofs['n']} OF(s) actif(s) — impossible de désactiver")

    soft_delete(
        db, table="clients", record_id=cid,
        user_id=user.get("id"),
        user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
        reason=data.reason, entity_type="CLIENT",
        entity_numero=client.get("code"),
    )
    return {"message": f"Client {client.get('code')} désactivé"}


# ── Statement (relevé de compte) ─────────────────────────────────────────────

@router.get("/{cid}/statement", dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE"]))])
def get_client_statement(cid: int, db=Depends(get_db)):
    _migrate(db)
    client = q(db, "SELECT * FROM clients WHERE id=%s", (cid,), fetch_one=True)
    if not client:
        raise HTTPException(404, "Client introuvable")

    ofs = q(db, """
        SELECT o.id, o.numero, o.statut, o.date_echeance, o.created_at,
               o.quantite, p.nom produit_nom, p.code produit_code,
               COALESCE(s.montant_vente_ht, 0) montant_ht,
               COALESCE(s.marge_pourcentage, 0) marge_pct,
               bl.numero bl_numero, bl.statut bl_statut,
               bl.date_livraison
        FROM ordres_fabrication o
        JOIN produits p ON p.id = o.produit_id
        LEFT JOIN of_invoice_snapshot s ON s.of_id = o.id
        LEFT JOIN bons_livraison bl ON bl.of_id = o.id
        WHERE o.client_id = %s
        ORDER BY o.created_at DESC
    """, (cid,))

    total_ht     = sum(float(r.get("montant_ht") or 0) for r in (ofs or []))
    total_livres = sum(1 for r in (ofs or []) if r.get("bl_statut") == "LIVRE")
    total_ofs    = len(ofs or [])

    return serialize({
        "client":       client,
        "ofs":          ofs or [],
        "total_ht":     total_ht,
        "total_livres": total_livres,
        "total_ofs":    total_ofs,
    })


# ── Client Statement ──────────────────────────────────────────────────────────

@router.get("/{cid}/statement",
            dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE"]))])
def client_statement(cid: int, db=Depends(get_db)):
    client = q(db, "SELECT * FROM clients WHERE id=%s", (cid,), fetch_one=True)
    if not client:
        raise HTTPException(404, "Client introuvable")
    ofs = q(db, """
        SELECT o.id, o.numero, o.statut, o.priorite, o.quantite,
               o.date_echeance, o.created_at,
               COALESCE(p.nom, '[Supprimé]') produit_nom,
               COALESCE(p.code,'—') produit_code,
               COALESCE(ois.produit_prix_unitaire, o.produit_prix_snapshot, 0) AS prix_unit,
               COALESCE(ois.produit_prix_unitaire, o.produit_prix_snapshot, 0) * o.quantite AS montant_ht,
               bl.numero bl_numero, bl.statut bl_statut
        FROM ordres_fabrication o
        LEFT JOIN produits p ON p.id = o.produit_id
        LEFT JOIN of_invoice_snapshot ois ON ois.of_id = o.id
        LEFT JOIN bons_livraison bl ON bl.of_id = o.id
        WHERE o.client_id = %s
        ORDER BY o.created_at DESC
    """, (cid,)) or []
    done    = [o for o in ofs if o.get('statut') == 'COMPLETED']
    total   = round(sum(float(o.get('montant_ht') or 0) for o in done), 3)
    pending = round(sum(float(o.get('montant_ht') or 0) for o in ofs if o.get('statut') == 'IN_PROGRESS'), 3)
    return serialize({
        "client": client,
        "ofs": ofs,
        "summary": {
            "total_ofs":        len(ofs),
            "total_completed":  len(done),
            "total_in_progress":len([o for o in ofs if o.get('statut') == 'IN_PROGRESS']),
            "total_draft":      len([o for o in ofs if o.get('statut') == 'DRAFT']),
            "montant_ht_total": total,
            "montant_en_cours": pending,
        }
    })


# ── File attachments ──────────────────────────────────────────────────────────

@router.get("/{cid}/files", dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE"]))])
def list_files(cid: int, db=Depends(get_db)):
    _migrate(db)
    return serialize(q(db, """
        SELECT id, filename, content_type, file_size, uploaded_at
        FROM client_files WHERE client_id=%s ORDER BY uploaded_at DESC
    """, (cid,)))


@router.post("/{cid}/files", status_code=201,
             dependencies=[Depends(require_manager_or_admin)])
def upload_file(cid: int, data: ClientFileCreate, db=Depends(get_db)):
    _migrate(db)
    c = q(db, "SELECT id FROM clients WHERE id=%s", (cid,), fetch_one=True)
    if not c: raise HTTPException(404, "Client introuvable")

    if data.content_type not in ALLOWED_TYPES:
        raise HTTPException(400, f"Type de fichier non autorisé: {data.content_type}")

    # Rough size estimate from base64 length
    raw_size = len(data.file_data) * 3 // 4
    if raw_size > MAX_FILE_SIZE:
        raise HTTPException(400, "Fichier trop volumineux (max 5 Mo)")

    fid = exe(db, """
        INSERT INTO client_files (client_id, filename, content_type, file_data, file_size)
        VALUES (%s,%s,%s,%s,%s)
    """, (cid, data.filename, data.content_type, data.file_data, raw_size))
    return {"id": fid, "message": "Fichier ajouté"}


@router.get("/{cid}/files/{fid}/download",
            dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE"]))])
def download_file(cid: int, fid: int, db=Depends(get_db)):
    _migrate(db)
    row = q(db, "SELECT * FROM client_files WHERE id=%s AND client_id=%s",
            (fid, cid), fetch_one=True)
    if not row: raise HTTPException(404, "Fichier introuvable")
    try:
        raw = base64.b64decode(row["file_data"])
    except Exception:
        raise HTTPException(500, "Données corrompues")
    return Response(
        content=raw,
        media_type=row["content_type"],
        headers={"Content-Disposition": f'attachment; filename="{row["filename"]}"'},
    )


@router.delete("/{cid}/files/{fid}", dependencies=[Depends(require_manager_or_admin)])
def delete_file(cid: int, fid: int, db=Depends(get_db)):
    _migrate(db)
    row = q(db, "SELECT id FROM client_files WHERE id=%s AND client_id=%s",
            (fid, cid), fetch_one=True)
    if not row: raise HTTPException(404, "Fichier introuvable")
    exe(db, "DELETE FROM client_files WHERE id=%s", (fid,))
    return {"message": "Fichier supprimé"}
