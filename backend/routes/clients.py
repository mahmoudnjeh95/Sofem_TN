"""SOFEM MES v6.0 — Clients (Commit 02 — contact, pays, mode_reglement, parametres_custom, files)"""

import logging
import json
import base64
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from database import get_db, q, exe, serialize, soft_delete, log_activity, cancel_document, exe_id
from safe_files import validate_upload, safe_file_response, clean_filename
from auth import require_roles_decorator, require_manager_or_admin, get_current_user

# Customers page (nav.ts): sales = management and finance. Deleting a customer stays with management.
CLIENT_WRITE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
CLIENT_DELETE_ROLES = ["ADMIN", "MANAGER"]
from models import ClientCreate, ClientUpdate, ClientFileCreate, DeactivateRequest, CancelRequest
from activity_logger import log_database_operation, log_with_data, log_delete

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/clients", tags=["clients"])

MAX_FILE_SIZE = 5 * 1024 * 1024  # 5 MB in bytes (base64 length ≈ 4/3 of raw)
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp",
                 "application/pdf", "image/tiff"}


def _migrate(db):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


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


# List = every clients column except the free-text `notes` and the `parametres_custom` JSON, which only the detail
# screens read (they load GET /api/clients/{id}); `nb_parametres` is what the list badge needs. A column added to
# `clients` later must be added here (tests/test_party_list_columns.py checks it).
_LIST_COLS = ", ".join(
    ["id", "code", "nom", "contact", "contact_person", "matricule_fiscal", "adresse", "ville", "pays", "telephone",
     "email", "mode_reglement", "delai_paiement_jours", "plafond_credit", "soumis_retenue", "actif",
     "alerte_paiement", "alerte_paiement_motif", "regime_tva", "attestation_numero", "attestation_date_fin",
     "taux_retenue", "retenue_tva", "compte_comptable", "tva_defaut", "modele_facture_id", "created_at", "updated_at"]
) + """, CASE WHEN jsonb_typeof(parametres_custom)='object'
                 THEN (SELECT COUNT(*) FROM jsonb_object_keys(parametres_custom)) ELSE 0 END AS nb_parametres"""


@router.get("", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))])
def list_clients(show_inactive: bool = False, db=Depends(get_db)):
    _migrate(db)
    where = "" if show_inactive else "WHERE actif=TRUE"
    return serialize(q(db, f"""
        SELECT {_LIST_COLS} FROM clients {where}
        ORDER BY COALESCE(NULLIF(REGEXP_REPLACE(code,'\\D','','g'),'')::int,999999), nom
    """))


@router.get("/choix", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "SUPERVISOR", "CHEF_ATELIER"]))])
def list_client_choices(db=Depends(get_db)):
    """Active customers for a picker (work order form): id, code, name and the payment alert
    the form shows; no balances or contact details."""
    return serialize(q(db, """SELECT id, code, nom, alerte_paiement, alerte_paiement_motif
                              FROM clients WHERE COALESCE(actif, TRUE) ORDER BY nom"""))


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


from fiscal import REGIMES, clean_matricule as _clean_mf


def clean_matricule(mf, pays):
    return _clean_mf(mf, pays, "client")


def _check_fiscal(d: dict, old: dict = None):
    """Validate the VAT regime fields (create or update)."""
    old = old or {}
    if "regime_tva" in d and d["regime_tva"] is not None:
        d["regime_tva"] = str(d["regime_tva"]).upper()
        if d["regime_tva"] not in REGIMES:
            raise HTTPException(400, f"Régime TVA invalide ({', '.join(REGIMES)})")
    regime = d.get("regime_tva") or old.get("regime_tva") or "ASSUJETTI"
    num = d["attestation_numero"] if "attestation_numero" in d else old.get("attestation_numero")
    if regime == "SUSPENSION" and not (num or "").strip():
        raise HTTPException(400, "Suspension de TVA : le numéro de l'attestation est obligatoire")
    if regime == "NON_ASSUJETTI" and (d.get("soumis_retenue") or d.get("retenue_tva")):
        raise HTTPException(400, "Un client non assujetti n'effectue pas de retenue à la source")


def _norm_name(v) -> str:
    """'Société  Méditerranéenne, SMC' -> 'societe mediterraneenne smc' (duplicate check)."""
    import re
    import unicodedata
    # drop accents and Arabic diacritics (combining marks), keep every letter: Arabic names stay distinct
    t = "".join(ch for ch in unicodedata.normalize("NFKD", str(v or "")) if not unicodedata.combining(ch))
    t = t.replace("\u0640", "").casefold()    # tatweel is only a stretch of the letter
    return " ".join(re.sub(r"[\W_]+", " ", t).split())


def _check_duplicate(db, nom, mf, exclude_id=None):
    """One customer per tax id and per name: refuse a second record (409) naming the first."""
    if mf:
        same = q(db, "SELECT code, nom FROM clients WHERE UPPER(matricule_fiscal)=UPPER(%s) AND id<>%s LIMIT 1",
                 (mf, exclude_id or 0), fetch_one=True)
        if same:
            raise HTTPException(409, f"Client existant {same['code']} — {same['nom']} avec le matricule fiscal {mf}")
    key = _norm_name(nom)
    if key:
        for c in q(db, "SELECT id, code, nom FROM clients WHERE id<>%s", (exclude_id or 0,)) or []:
            if _norm_name(c["nom"]) == key:
                raise HTTPException(409, f"Client existant {c['code']} — {c['nom']} (même nom)")


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(CLIENT_WRITE_ROLES))])
def create_client(data: ClientCreate, request: Request,
                  user=Depends(get_current_user), db=Depends(get_db)):
    _migrate(db)
    code = next_code(db)
    params_json = json.dumps(data.parametres_custom or {})
    data.matricule_fiscal = clean_matricule(data.matricule_fiscal, data.pays)
    _check_duplicate(db, data.nom, data.matricule_fiscal)
    if data.plafond_credit is not None and data.plafond_credit < 0:
        raise HTTPException(400, "Plafond de crédit invalide")
    fisc = {k: getattr(data, k) for k in ("regime_tva", "attestation_numero", "soumis_retenue", "retenue_tva")}
    fisc["regime_tva"] = fisc["regime_tva"] or "ASSUJETTI"
    _check_fiscal(fisc)
    row = q(db, """
        INSERT INTO clients
            (code, nom, contact, matricule_fiscal, adresse, ville, pays,
             telephone, email, mode_reglement, notes, parametres_custom,
             plafond_credit, soumis_retenue, delai_paiement_jours,
             regime_tva, attestation_numero, attestation_date_fin, taux_retenue, retenue_tva, compte_comptable,
             tva_defaut, modele_facture_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id
    """, (code, data.nom, data.contact, data.matricule_fiscal, data.adresse,
          data.ville, data.pays or 'Tunisie', data.telephone, data.email,
          data.mode_reglement, data.notes, params_json,
          data.plafond_credit, bool(data.soumis_retenue), data.delai_paiement_jours,
          fisc["regime_tva"], (data.attestation_numero or "").strip() or None, data.attestation_date_fin,
          data.taux_retenue, bool(data.retenue_tva), (data.compte_comptable or "").strip() or None,
          data.tva_defaut, data.modele_facture_id), fetch_one=True)
    db.commit()
    cid = row["id"] if row else None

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


@router.put("/{cid}", dependencies=[Depends(require_roles_decorator(CLIENT_WRITE_ROLES))])
def update_client(cid: int, data: ClientUpdate, request: Request,
                  user=Depends(get_current_user), db=Depends(get_db)):
    _migrate(db)
    old = q(db, "SELECT * FROM clients WHERE id=%s", (cid,), fetch_one=True)
    if not old: raise HTTPException(404, "Client introuvable")

    update_dict = data.dict(exclude_none=True)
    if "matricule_fiscal" in update_dict:
        update_dict["matricule_fiscal"] = clean_matricule(update_dict["matricule_fiscal"], update_dict.get("pays") or old.get("pays"))
    # These may be cleared on purpose (null = no limit / company default)
    for k in ("plafond_credit", "delai_paiement_jours", "attestation_numero", "attestation_date_fin",
              "taux_retenue", "compte_comptable", "tva_defaut", "modele_facture_id"):
        if k in data.__fields_set__:
            update_dict[k] = getattr(data, k)
    _check_fiscal(update_dict, old)
    if "nom" in update_dict or "matricule_fiscal" in update_dict:
        _check_duplicate(db, update_dict.get("nom", old.get("nom")),
                         update_dict.get("matricule_fiscal", old.get("matricule_fiscal")), cid)
    if (update_dict.get("plafond_credit") or 0) < 0:
        raise HTTPException(400, "Plafond de crédit invalide")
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


@router.delete("/{cid}", dependencies=[Depends(require_roles_decorator(CLIENT_DELETE_ROLES))])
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
             dependencies=[Depends(require_roles_decorator(CLIENT_WRITE_ROLES))])
def upload_file(cid: int, data: ClientFileCreate, db=Depends(get_db)):
    _migrate(db)
    c = q(db, "SELECT id FROM clients WHERE id=%s", (cid,), fetch_one=True)
    if not c: raise HTTPException(404, "Client introuvable")

    # Rough size estimate from base64 length (checked before decoding)
    raw_size = len(data.file_data) * 3 // 4
    if raw_size > MAX_FILE_SIZE:
        raise HTTPException(400, "Fichier trop volumineux (max 5 Mo)")
    try:
        _raw = base64.b64decode(data.file_data)
    except Exception:
        raise HTTPException(400, "Données base64 invalides")
    _ctype = validate_upload(data.content_type, _raw)

    fid = exe_id(db, """
        INSERT INTO client_files (client_id, filename, content_type, file_data, file_size)
        VALUES (%s,%s,%s,%s,%s)
    """, (cid, clean_filename(data.filename), _ctype, data.file_data, raw_size))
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
    return safe_file_response(raw, row["content_type"], row["filename"], download=True)


@router.delete("/{cid}/files/{fid}", dependencies=[Depends(require_roles_decorator(CLIENT_DELETE_ROLES))])
def delete_file(cid: int, fid: int, db=Depends(get_db)):
    _migrate(db)
    row = q(db, "SELECT id FROM client_files WHERE id=%s AND client_id=%s",
            (fid, cid), fetch_one=True)
    if not row: raise HTTPException(404, "Fichier introuvable")
    exe(db, "DELETE FROM client_files WHERE id=%s", (fid,))
    return {"message": "Fichier supprimé"}
