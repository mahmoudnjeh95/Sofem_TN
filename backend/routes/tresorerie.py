"""
Trésorerie module - Manage cheques, bills of exchange, and financial tracking
"""
import os
from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File
from datetime import datetime, timedelta
from typing import Optional, List
from database import get_db, q, exe, serialize, temp_numero, finalize_number, log_activity, atomic, transaction
from auth import require_roles_decorator, get_current_user, require_manager_or_admin
from safe import swallow, swallow_audit

# Treasury page (nav.ts): finance. Mail / scan configuration stays with management.
TREASURY_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
TREASURY_ADMIN_ROLES = ["ADMIN", "MANAGER"]
require_treasury = require_roles_decorator(TREASURY_ROLES)
require_treasury_admin = require_roles_decorator(TREASURY_ADMIN_ROLES)
import logging
import re
from pathlib import Path

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/tresorerie", tags=["tresorerie"])

SCAN_ENABLED = os.environ.get("TRESORERIE_SCAN_ENABLED", "false").lower() in {"1", "true", "yes", "on"}
SCAN_DISABLED_MESSAGE = "Cette fonctionnalité est encore en cours d'implémentation, nous l'activerons quand tout sera terminé."

if SCAN_ENABLED:
    try:
        import easyocr
        from PIL import Image
        import io
    except Exception as exc:
        logger.warning(f"OCR dependencies unavailable, disabling scan feature: {exc}")
        SCAN_ENABLED = False
else:
    easyocr = None
    Image = None
    io = None

# ── PAYMENT ↔ INVOICE LINK ─────────────────────────────────────

def _recompute_facture_paid(db, facture_id):
    """Recompute a sales invoice's paid amount from its linked cheques/lettres.

    A cheque/lettre counts toward the invoice as soon as it is received from the
    client (any status except REFUSE/ANNULE, i.e. a bounced/cancelled effect does
    not count). Updates montant_paye and the derived statut (PAYEE/PARTIELLE).
    """
    if not facture_id:
        return
    try:
        row = q(db, """
            SELECT
              -- chèques directly linked: count only once received / deposited / cashed
              COALESCE((SELECT SUM(montant) FROM cheques
                        WHERE facture_id=%s AND statut IN ('RECU','SOUMIS','ENCAISSE')), 0)
            + COALESCE((SELECT SUM(montant) FROM lettres_change
                        WHERE facture_id=%s AND statut IN ('RECU','SOUMIS','ENCAISSE')), 0)
              -- espèces are immediate cash
            + COALESCE((SELECT SUM(montant) FROM encaissements_especes
                        WHERE facture_id=%s), 0)
              -- unified payment allocations: count when confirmed (not EN_ATTENTE) or rapproché
            + COALESCE((SELECT SUM(a.montant_affecte) FROM encaissement_affectations a
                        JOIN encaissements e ON e.id = a.encaissement_id
                        WHERE a.facture_id=%s
                          AND e.statut NOT IN ('REFUSE','ANNULE')
                          AND (e.statut <> 'EN_ATTENTE' OR e.rapproche = TRUE)), 0) AS paid
        """, (facture_id, facture_id, facture_id, facture_id), fetch_one=True)
        cash = float((row or {}).get('paid') or 0)
        # Non-cash settlements: credit notes allocated, withholding made by the
        # customer (expected or certificate received), write-offs. montant_paye is
        # the total settled, so every "reste = TTC - payé" reader stays right.
        other = q(db, """
            SELECT
              COALESCE((SELECT SUM(aa.montant) FROM avoir_affectations aa
                        JOIN avoirs av ON av.id = aa.avoir_id
                        WHERE aa.facture_id=%s AND av.statut = 'VALIDE'), 0) AS avoir,
              COALESCE((SELECT SUM(montant) FROM retenues_clients
                        WHERE facture_id=%s AND statut <> 'ANNULE'), 0) AS retenue,
              COALESCE((SELECT SUM(montant) FROM abandons_creances
                        WHERE facture_id=%s AND statut = 'VALIDE'), 0) AS abandon
        """, (facture_id, facture_id, facture_id), fetch_one=True) or {}
        avoir = float(other.get('avoir') or 0)
        retenue = float(other.get('retenue') or 0)
        abandon = float(other.get('abandon') or 0)
        paid = round(cash + avoir + retenue + abandon, 3)
        fac = q(db, "SELECT montant_ttc, statut FROM factures WHERE id=%s", (facture_id,), fetch_one=True)
        if not fac:
            return
        ttc = float(fac.get('montant_ttc') or 0)
        statut = fac.get('statut')
        if statut == 'BROUILLON' and cash <= 0.001:
            pass  # a draft is not issued yet: an expected withholding doesn't settle it
        elif statut != 'ANNULEE':
            if ttc > 0 and paid >= ttc - 0.001:
                statut = 'PAYEE'
            elif cash + avoir + abandon > 0.001:
                statut = 'PARTIELLE'
            elif statut in ('PAYEE', 'PARTIELLE'):
                # payment removed, or only the customer's withholding (a promise of a
                # certificate, no money): the invoice is issued, not partly paid
                statut = 'ENVOYEE'
        exe(db, """UPDATE factures SET montant_paye=%s, statut=%s, montant_avoir=%s, montant_retenue=%s,
                          montant_abandon=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s""",
            (paid, statut, avoir, retenue, abandon, facture_id))
    except Exception as e:
        logger.warning(f"_recompute_facture_paid({facture_id}) failed: {e}")


def _audit_tresorerie(db, user, action, numero, summary):
    """ISO 9001 audit trail for a treasury movement (chèque / lettre / espèces)."""
    try:
        log_activity(db, action=action, entity_type="TRESORERIE", entity_numero=numero,
                     user_id=(user or {}).get("id"),
                     user_nom=f"{(user or {}).get('prenom','')} {(user or {}).get('nom','')}".strip(),
                     user_role=(user or {}).get("role"), changes_summary=summary)
    except Exception:
        swallow_audit()


def _sync_encaissement_status(db, encaissement_id, instrument_statut):
    """When a mirrored chèque/lettre changes status in Trésorerie, propagate it
    to its unified payment so the allocation counts (RECU/ENCAISSE) or drops
    (REFUSE/ANNULE), then recompute the invoices it clears."""
    if not encaissement_id:
        return
    # Map the instrument's banking lifecycle to whether the payment counts:
    #   A_SOUMETTRE (held, not deposited) → EN_ATTENTE (does not count)
    #   RECU / SOUMIS / ENCAISSE          → confirmed (counts)
    #   REFUSE / ANNULE                   → drops
    enc_statut = {
        "REFUSE": "REFUSE", "ANNULE": "ANNULE", "ENCAISSE": "ENCAISSE",
        "RECU": "RECU", "SOUMIS": "RECU", "A_SOUMETTRE": "EN_ATTENTE",
    }.get((instrument_statut or "").upper(), "EN_ATTENTE")
    try:
        exe(db, "UPDATE encaissements SET statut=%s, updated_at=CURRENT_TIMESTAMP WHERE id=%s",
            (enc_statut, encaissement_id))
        for r in (q(db, "SELECT DISTINCT facture_id FROM encaissement_affectations WHERE encaissement_id=%s",
                    (encaissement_id,)) or []):
            _recompute_facture_paid(db, r["facture_id"])
    except Exception as e:
        logger.warning(f"_sync_encaissement_status({encaissement_id}) failed: {e}")


# ── CHEQUES ────────────────────────────────────────────────────

@router.get("/cheques", dependencies=[Depends(require_treasury)])
def list_cheques(
    statut: Optional[str] = None,
    search: Optional[str] = None,
    type: Optional[str] = None,
    client: Optional[str] = None,
    montant_range_min: Optional[float] = None,
    montant_range_max: Optional[float] = None,
    date_range_start: Optional[str] = None,
    date_range_end: Optional[str] = None,
    db=Depends(get_db)
):
    """List cheques with advanced filtering"""
    query = """SELECT ch.*, COALESCE(cl.nom, 'Inconnu') as client_name 
              FROM cheques ch 
              LEFT JOIN clients cl ON ch.client_id = cl.id 
              WHERE 1=1"""
    params = []
    
    if statut:
        query += " AND ch.statut=%s"
        params.append(statut)
    
    if search:
        query += " AND (ch.numero ILIKE %s OR ch.banque ILIKE %s OR cl.nom ILIKE %s)"
        search_term = f"%{search}%"
        params.extend([search_term, search_term, search_term])
    
    if client:
        query += " AND ch.client_id=%s"
        params.append(client)
    
    if montant_range_min is not None:
        query += " AND ch.montant >= %s"
        params.append(montant_range_min)
    
    if montant_range_max is not None:
        query += " AND ch.montant <= %s"
        params.append(montant_range_max)
    
    if date_range_start:
        query += " AND ch.date_recu >= %s"
        params.append(date_range_start)
    
    if date_range_end:
        query += " AND ch.date_recu <= %s"
        params.append(date_range_end)
    
    query += " ORDER BY ch.date_recu DESC"
    
    cheques = serialize(q(db, query, params))
    if cheques is None:
        return []
    elif isinstance(cheques, dict):
        return [cheques]
    return cheques if isinstance(cheques, list) else []


@router.post("/cheques", dependencies=[Depends(require_treasury)], status_code=201)
@atomic
def create_cheque(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Create a new cheque entry"""
    try:
        year = datetime.now().year
        numero = data.get('numero')
        banque = data.get('banque', '')
        montant = float(data.get('montant', 0))
        devise = data.get('devise', 'TND')
        client_id = data.get('client_id')
        facture_id = data.get('facture_id')
        account_number = data.get('account_number', '')
        date_recu = data.get('date_recu')
        notes = data.get('notes', '')
        statut = data.get('statut', 'RECU')  # Auto-calculated status or default to RECU

        if not numero or montant <= 0 or not date_recu:
            raise HTTPException(400, "Numero, montant et date_recu requis")

        cheque = q(db, """
            INSERT INTO cheques (numero, banque, montant, devise, client_id, facture_id, account_number, date_recu, notes, statut)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *
        """, (numero, banque, montant, devise, client_id or None, facture_id or None, account_number, date_recu, notes, statut), fetch_one=True)

        _recompute_facture_paid(db, facture_id or None)
        _audit_tresorerie(db, user, "CHEQUE_CREATE", numero, f"Chèque {numero} reçu — {montant} {devise}")
        logger.info(f"Cheque {numero} created by {user.get('email')} with status {statut}")
        return serialize(cheque)
    except Exception as e:
        logger.error(f"Error creating cheque: {e}")
        raise HTTPException(400, str(e))


@router.put("/cheques/{cheque_id}", dependencies=[Depends(require_treasury)])
def update_cheque(cheque_id: int, data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Update cheque details"""
    try:
        statut = data.get('statut')
        date_soumis = data.get('date_soumis')
        date_encaisse = data.get('date_encaisse')
        reference_banque = data.get('reference_banque')
        notes = data.get('notes')

        with transaction(db):
            exe(db, """
                UPDATE cheques
                SET statut=%s, date_soumis=%s, date_encaisse=%s, reference_banque=%s, notes=%s, updated_at=CURRENT_TIMESTAMP
                WHERE id=%s
            """, (statut, date_soumis, date_encaisse, reference_banque, notes, cheque_id))

            cheque = q(db, "SELECT * FROM cheques WHERE id=%s", (cheque_id,), fetch_one=True)
            _recompute_facture_paid(db, (cheque or {}).get('facture_id'))
            _sync_encaissement_status(db, (cheque or {}).get('encaissement_id'), statut)
            _audit_tresorerie(db, user, "CHEQUE_STATUT", (cheque or {}).get('numero'), f"Chèque → {statut}")
        logger.info(f"Cheque {cheque_id} updated to {statut}")

        # Email is an external side effect: sent after the writes have committed
        if statut in ('SOUMIS', 'ENCAISSE'):
            _send_tresorerie_notif(db, 'CHEQUE', cheque, statut, user)

        return serialize(cheque)
    except Exception as e:
        logger.error(f"Error updating cheque: {e}")
        raise HTTPException(400, str(e))


@router.delete("/cheques/{cheque_id}", dependencies=[Depends(require_treasury)])
@atomic
def delete_cheque(cheque_id: int, reason: str = None, user=Depends(get_current_user), db=Depends(get_db)):
    cheque = q(db, "SELECT numero, facture_id FROM cheques WHERE id=%s", (cheque_id,), fetch_one=True)
    if not cheque:
        raise HTTPException(404, "Chèque introuvable")
    exe(db, "DELETE FROM cheques WHERE id=%s", (cheque_id,))
    _recompute_facture_paid(db, cheque.get('facture_id'))
    _audit_tresorerie(db, user, "CHEQUE_DELETE", cheque.get('numero'),
                      f"Chèque {cheque.get('numero')} supprimé" + (f" — motif: {reason}" if reason else ""))
    logger.info(f"Cheque {cheque_id} deleted")
    return {"ok": True, "message": "Chèque supprimé"}


# ── ESPÈCES (cash receipts) ────────────────────────────────────

@router.get("/especes", dependencies=[Depends(require_treasury)])
def list_especes(client_id: Optional[int] = None, facture_id: Optional[int] = None, db=Depends(get_db)):
    """List cash receipts, with the client name and linked invoice number."""
    query = """
        SELECT e.*, c.nom AS client_nom, f.numero AS facture_numero
        FROM encaissements_especes e
        LEFT JOIN clients c ON c.id = e.client_id
        LEFT JOIN factures f ON f.id = e.facture_id
        WHERE 1=1
    """
    params = []
    if client_id:
        query += " AND e.client_id=%s"; params.append(client_id)
    if facture_id:
        query += " AND e.facture_id=%s"; params.append(facture_id)
    query += " ORDER BY e.date_recu DESC, e.id DESC"
    rows = serialize(q(db, query, params))
    if rows is None:
        return []
    return rows if isinstance(rows, list) else [rows]


@router.post("/especes", dependencies=[Depends(require_treasury)], status_code=201)
@atomic
def create_espece(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Record a cash payment. If linked to an invoice, recompute that invoice's paid amount/status."""
    try:
        montant = float(data.get('montant', 0))
    except (TypeError, ValueError):
        montant = 0
    if montant <= 0:
        raise HTTPException(400, "Montant invalide")
    facture_id = data.get('facture_id') or None
    client_id = data.get('client_id') or None
    date_recu = data.get('date_recu') or datetime.now().date().isoformat()
    from routes.tresorerie_comptes import check_periode
    check_periode(db, date_recu, "L'encaissement espèces")
    devise = data.get('devise', 'TND')
    notes = data.get('notes', '')

    # If linked to an invoice, default the client from it
    if facture_id and not client_id:
        f = q(db, "SELECT client_id FROM factures WHERE id=%s", (facture_id,), fetch_one=True)
        client_id = (f or {}).get('client_id')

    # Self-contained numbering ESP-YYYY-NNN (does not depend on temp_numero)
    year = datetime.now().year
    nrow = q(db, """SELECT COALESCE(MAX(CAST(SPLIT_PART(numero,'-',3) AS INTEGER)),0)+1 AS n
                    FROM encaissements_especes WHERE numero LIKE %s""", (f"ESP-{year}-%",), fetch_one=True)
    numero = f"ESP-{year}-{int((nrow or {}).get('n') or 1):03d}"

    row = q(db, """
        INSERT INTO encaissements_especes (numero, montant, devise, client_id, facture_id, date_recu, notes, created_by)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *
    """, (numero, montant, devise, client_id, facture_id, date_recu, notes, user.get('id')), fetch_one=True)
    _recompute_facture_paid(db, facture_id)
    _audit_tresorerie(db, user, "ESPECES_CREATE", numero, f"Encaissement espèces {numero} — {montant} {devise}")
    logger.info(f"Espèces {numero} ({montant} {devise}) recorded by {user.get('email')}")
    return serialize(row)


@router.delete("/especes/{espece_id}", dependencies=[Depends(require_treasury)])
@atomic
def delete_espece(espece_id: int, reason: str = None, user=Depends(get_current_user), db=Depends(get_db)):
    e = q(db, "SELECT numero, facture_id FROM encaissements_especes WHERE id=%s", (espece_id,), fetch_one=True)
    if not e:
        raise HTTPException(404, "Encaissement introuvable")
    exe(db, "DELETE FROM encaissements_especes WHERE id=%s", (espece_id,))
    _recompute_facture_paid(db, e.get('facture_id'))
    _audit_tresorerie(db, user, "ESPECES_DELETE", e.get('numero'),
                      f"Espèces {e.get('numero')} supprimé" + (f" — motif: {reason}" if reason else ""))
    logger.info(f"Espèces {espece_id} deleted")
    return {"ok": True, "message": "Encaissement supprimé"}


# ── LETTRES DE CHANGE ──────────────────────────────────────────

@router.get("/lettres-change", dependencies=[Depends(require_treasury)])
def list_lettres(
    statut: Optional[str] = None,
    search: Optional[str] = None,
    type: Optional[str] = None,
    client: Optional[str] = None,
    montant_range_min: Optional[float] = None,
    montant_range_max: Optional[float] = None,
    date_range_start: Optional[str] = None,
    date_range_end: Optional[str] = None,
    db=Depends(get_db)
):
    """List bills of exchange with advanced filtering"""
    query = """SELECT l.*, COALESCE(cl.nom, 'Inconnu') as client_name, COALESCE(f.nom, 'Inconnu') as fournisseur_name
              FROM lettres_change l
              LEFT JOIN clients cl ON l.client_id = cl.id
              LEFT JOIN fournisseurs f ON l.fournisseur_id = f.id
              WHERE 1=1"""
    params = []
    
    if statut:
        query += " AND l.statut=%s"
        params.append(statut)
    
    if search:
        query += " AND (l.numero ILIKE %s OR l.banque ILIKE %s OR cl.nom ILIKE %s OR f.nom ILIKE %s)"
        search_term = f"%{search}%"
        params.extend([search_term, search_term, search_term, search_term])
    
    if client:
        query += " AND l.client_id=%s"
        params.append(client)
    
    if montant_range_min is not None:
        query += " AND l.montant >= %s"
        params.append(montant_range_min)
    
    if montant_range_max is not None:
        query += " AND l.montant <= %s"
        params.append(montant_range_max)
    
    if date_range_start:
        query += " AND l.date_recu >= %s"
        params.append(date_range_start)
    
    if date_range_end:
        query += " AND l.date_recu <= %s"
        params.append(date_range_end)
    
    query += " ORDER BY l.date_recu DESC"
    
    lettres = serialize(q(db, query, params))
    if lettres is None:
        return []
    elif isinstance(lettres, dict):
        return [lettres]
    return lettres if isinstance(lettres, list) else []


@router.post("/lettres-change", dependencies=[Depends(require_treasury)], status_code=201)
@atomic
def create_lettre(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Create a new bill of exchange"""
    try:
        numero = data.get('numero')
        order_numero = data.get('order_numero', '')
        montant = float(data.get('montant', 0))
        devise = data.get('devise', 'TND')
        banque = data.get('banque', '')
        fournisseur_id = data.get('fournisseur_id')
        client_id = data.get('client_id')
        facture_id = data.get('facture_id')
        fa_id = data.get('fa_id') or None  # linked supplier purchase invoice
        destination_type = (data.get('destination_type') or 'BANK').upper()
        destination_name = data.get('destination_name') or None
        date_recu = data.get('date_recu')
        notes = data.get('notes', '')

        # When linked to a purchase invoice, inherit its supplier so cash-flow nets correctly
        if fa_id:
            fa = q(db, "SELECT fournisseur_id, fournisseur FROM factures_achat WHERE id=%s", (fa_id,), fetch_one=True)
            if fa:
                fournisseur_id = fournisseur_id or fa.get('fournisseur_id')
                if not destination_name:
                    destination_name = fa.get('fournisseur')
                destination_type = 'SUPPLIER'
        statut = data.get('statut', 'RECU')  # Auto-calculated status or default to RECU
        
        if not numero or montant <= 0 or not date_recu:
            raise HTTPException(400, "Numero, montant et date_recu requis")

        if destination_type not in {'BANK', 'SUPPLIER'}:
            raise HTTPException(400, "destination_type must be BANK or SUPPLIER")

        if destination_type == 'BANK':
            destination_name = None
        elif not destination_name:
            raise HTTPException(400, "destination_name requis quand destination_type = SUPPLIER")
        
        lettre = q(db, """
            INSERT INTO lettres_change (numero, order_numero, montant, devise, banque, fournisseur_id, client_id, facture_id, fa_id, destination_type, destination_name, date_recu, notes, statut)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *
        """, (numero, order_numero, montant, devise, banque, fournisseur_id or None, client_id or None, facture_id or None, fa_id, destination_type, destination_name, date_recu, notes, statut), fetch_one=True)

        _recompute_facture_paid(db, facture_id or None)
        _audit_tresorerie(db, user, "LETTRE_CREATE", numero, f"Lettre de change {numero} — {montant} {devise}")
        logger.info(f"Lettre de change {numero} created by {user.get('email')} with status {statut}")
        return serialize(lettre)
    except Exception as e:
        logger.error(f"Error creating lettre de change: {e}")
        raise HTTPException(400, str(e))


@router.put("/lettres-change/{lettre_id}", dependencies=[Depends(require_treasury)])
def update_lettre(lettre_id: int, data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Update bill of exchange"""
    try:
        statut = data.get('statut')
        date_soumis = data.get('date_soumis')
        date_encaisse = data.get('date_encaisse')
        reference_banque = data.get('reference_banque')
        destination_type = data.get('destination_type')
        destination_name = data.get('destination_name')
        notes = data.get('notes')

        if destination_type is not None:
            destination_type = destination_type.upper()
            if destination_type not in {'BANK', 'SUPPLIER'}:
                raise HTTPException(400, "destination_type must be BANK or SUPPLIER")
            if destination_type == 'BANK':
                destination_name = None
            elif destination_name is not None and not destination_name:
                raise HTTPException(400, "destination_name requis quand destination_type = SUPPLIER")
        
        update_fields = [
            "statut=%s",
            "date_soumis=%s",
            "date_encaisse=%s",
            "reference_banque=%s",
        ]
        update_values = [statut, date_soumis, date_encaisse, reference_banque]

        if destination_type is not None:
            update_fields.append("destination_type=%s")
            update_fields.append("destination_name=%s")
            update_values.extend([destination_type, destination_name])

        update_fields.append("notes=%s")
        update_fields.append("updated_at=CURRENT_TIMESTAMP")
        update_values.append(notes)
        update_values.append(lettre_id)

        with transaction(db):
            exe(db, f"""
                UPDATE lettres_change 
                SET {', '.join(update_fields)}
                WHERE id=%s
            """, tuple(update_values))
            
            lettre = q(db, "SELECT * FROM lettres_change WHERE id=%s", (lettre_id,), fetch_one=True)
            _recompute_facture_paid(db, (lettre or {}).get('facture_id'))
            _sync_encaissement_status(db, (lettre or {}).get('encaissement_id'), data.get('statut'))
            _audit_tresorerie(db, user, "LETTRE_STATUT", (lettre or {}).get('numero'), f"Lettre → {data.get('statut')}")
            logger.info(f"Lettre de change {lettre_id} updated to {data.get('statut')}")

            # When a supplier traite linked to an FA is honored, settle that FA too
            # (keeps cash-flow SORTIES and EN ATTENTE consistent; cash-flow nets the traite out)
            if (lettre or {}).get('fa_id') and (data.get('statut') or '').upper() in ('ENCAISSE', 'PAYEE'):
                try:
                    exe(db, """UPDATE factures_achat
                               SET statut='PAYEE',
                                   date_paiement=COALESCE(date_paiement, %s, CURRENT_DATE),
                                   updated_at=CURRENT_TIMESTAMP
                               WHERE id=%s AND statut <> 'PAYEE'""",
                        (lettre.get('date_encaisse'), lettre.get('fa_id')))
                except Exception as e:
                    logger.warning(f"Failed to settle FA {lettre.get('fa_id')} from lettre {lettre_id}: {e}")

        # Email is an external side effect: sent after the writes have committed
        if data.get('statut') in ('SOUMIS', 'ENCAISSE'):
            _send_tresorerie_notif(db, 'LETTRE', lettre, data.get('statut'), user)

        return serialize(lettre)
    except Exception as e:
        logger.error(f"Error updating lettre de change: {e}")
        raise HTTPException(400, str(e))


@router.delete("/lettres-change/{lettre_id}", dependencies=[Depends(require_treasury)])
@atomic
def delete_lettre(lettre_id: int, reason: str = None, user=Depends(get_current_user), db=Depends(get_db)):
    lettre = q(db, "SELECT numero, facture_id FROM lettres_change WHERE id=%s", (lettre_id,), fetch_one=True)
    if not lettre:
        raise HTTPException(404, "Lettre de change introuvable")
    exe(db, "DELETE FROM lettres_change WHERE id=%s", (lettre_id,))
    _recompute_facture_paid(db, lettre.get('facture_id'))
    _audit_tresorerie(db, user, "LETTRE_DELETE", lettre.get('numero'),
                      f"Lettre {lettre.get('numero')} supprimée" + (f" — motif: {reason}" if reason else ""))
    logger.info(f"Lettre {lettre_id} deleted")
    return {"ok": True, "message": "Lettre supprimée"}


# ── EMAIL NOTIFICATION HELPER ─────────────────────────────────

def _send_tresorerie_notif(db, doc_type: str, doc: dict, new_statut: str, user: dict):
    """Send email notification when a cheque/lettre changes to SOUMIS or ENCAISSE."""
    try:
        cfg = q(db, "SELECT * FROM tresorerie_config WHERE id=1", fetch_one=True) or {}
        if not cfg.get('email_notification'):
            return

        import json, os
        smtp_user = os.getenv("SMTP_USER", "")
        smtp_pass = os.getenv("SMTP_PASS", "")
        if not smtp_user or not smtp_pass:
            return

        # Build recipient list
        recipients = []
        if cfg.get('email_principal'):
            recipients.append(cfg['email_principal'])
        try:
            extras = cfg.get('notification_emails')
            if isinstance(extras, str):
                extras = json.loads(extras)
            if isinstance(extras, list):
                recipients.extend(extras)
        except Exception:
            swallow()
        if not recipients:
            return

        statut_labels = {'SOUMIS': 'soumis à la banque', 'ENCAISSE': 'encaissé'}
        label = statut_labels.get(new_statut, new_statut)
        doc_label = 'Chèque' if doc_type == 'CHEQUE' else 'Lettre de change'
        numero = doc.get('numero', '?') if doc else '?'
        montant = doc.get('montant', 0) if doc else 0

        subject = f"[SOFEM Trésorerie] {doc_label} {numero} — {label}"
        body = (
            f"Bonjour,\n\n"
            f"Le {doc_label} N° {numero} d'un montant de {montant} TND\n"
            f"vient d'être {label}.\n\n"
            f"Par: {user.get('nom', user.get('email', '?'))}\n"
            f"Date: {datetime.now().strftime('%d/%m/%Y %H:%M')}\n\n"
            f"— SOFEM MES Trésorerie"
        )

        from utils.email_utils import enqueue_email
        for to in recipients:
            try:
                # Queued, not sent here: the status change must not wait for (or fail on) the mail server.
                enqueue_email(db, to=to, subject=subject, body=body, from_name="SOFEM Trésorerie",
                              user_id=(user or {}).get("id"))
            except Exception as e:
                logger.warning(f"Could not queue notif to {to}: {e}")
    except Exception as e:
        logger.warning(f"_send_tresorerie_notif failed: {e}")


# ── DASHBOARD ──────────────────────────────────────────────────

@router.get("/dashboard", dependencies=[Depends(require_treasury)])
def dashboard(db=Depends(get_db)):
    """Get trésorerie dashboard stats"""
    try:
        # Cheques stats
        cheques_stats = q(db, """
            SELECT 
                COUNT(*) as total,
                COUNT(CASE WHEN statut='RECU' THEN 1 END) as recu,
                COUNT(CASE WHEN statut='A_SOUMETTRE' THEN 1 END) as a_soumettre,
                COUNT(CASE WHEN statut='SOUMIS' THEN 1 END) as soumis,
                COUNT(CASE WHEN statut='ENCAISSE' THEN 1 END) as encaisse,
                COALESCE(SUM(montant), 0) as montant_total,
                COALESCE(SUM(CASE WHEN statut='A_SOUMETTRE' THEN montant ELSE 0 END), 0) as montant_a_soumettre,
                COALESCE(SUM(CASE WHEN statut='SOUMIS' THEN montant ELSE 0 END), 0) as montant_soumis,
                COALESCE(SUM(CASE WHEN statut='ENCAISSE' THEN montant ELSE 0 END), 0) as montant_encaisse
            FROM cheques
        """, fetch_one=True)
        
        # Lettres de change stats
        lettres_stats = q(db, """
            SELECT 
                COUNT(*) as total,
                COUNT(CASE WHEN statut='RECU' THEN 1 END) as recu,
                COUNT(CASE WHEN statut='A_SOUMETTRE' THEN 1 END) as a_soumettre,
                COUNT(CASE WHEN statut='SOUMIS' THEN 1 END) as soumis,
                COUNT(CASE WHEN statut='ENCAISSE' THEN 1 END) as encaisse,
                COALESCE(SUM(montant), 0) as montant_total,
                COALESCE(SUM(CASE WHEN statut='A_SOUMETTRE' THEN montant ELSE 0 END), 0) as montant_a_soumettre,
                COALESCE(SUM(CASE WHEN statut='SOUMIS' THEN montant ELSE 0 END), 0) as montant_soumis,
                COALESCE(SUM(CASE WHEN statut='ENCAISSE' THEN montant ELSE 0 END), 0) as montant_encaisse
            FROM lettres_change
        """, fetch_one=True)
        
        # Items pending submission (due within X days)
        config = q(db, "SELECT jours_avant_soumission FROM tresorerie_config WHERE id=1", fetch_one=True)
        jours = config.get('jours_avant_soumission', 3) if config else 3
        date_limite = (datetime.now() + timedelta(days=jours)).date()
        
        pendants = q(db, """
            SELECT COUNT(*) as count, COALESCE(SUM(montant), 0) as montant
            FROM (
                SELECT montant FROM cheques WHERE statut='A_SOUMETTRE' AND date_recu <= %s
                UNION ALL
                SELECT montant FROM lettres_change WHERE statut='A_SOUMETTRE' AND date_recu <= %s
            ) combined
        """, (date_limite, date_limite), fetch_one=True)
        
        return {
            "cheques": serialize(cheques_stats),
            "lettres": serialize(lettres_stats),
            "pendants": serialize(pendants),
            "jours_avant_soumission": jours
        }
    except Exception as e:
        logger.error(f"Error getting dashboard: {e}")
        raise HTTPException(400, str(e))


# ── BATCHES ────────────────────────────────────────────────────

@router.get("/batches", dependencies=[Depends(require_treasury)])
def list_batches(db=Depends(get_db), statut: str = None):
    """List submission batches, optionally filtered by statut"""
    query = "SELECT * FROM batch_soumissions"
    params = None
    if statut:
        query += " WHERE statut = %s"          # parameterised: never interpolate request input into SQL
        params = (statut,)
    query += " ORDER BY date_soumis DESC"

    batches = serialize(q(db, query, params))
    if batches is None:
        return []
    elif isinstance(batches, dict):
        return [batches]
    return batches if isinstance(batches, list) else []


@router.post("/batches", dependencies=[Depends(require_treasury)], status_code=201)
@atomic
def create_batch(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Create a new submission batch"""
    try:
        year = datetime.now().year
        date_soumis = data.get('date_soumis')
        montant_total = float(data.get('montant_total', 0))
        devise = data.get('devise', 'TND')
        notes = data.get('notes', '')
        cheque_ids = data.get('cheque_ids', [])
        lettre_ids = data.get('lettre_ids', [])
        
        # Generate batch number
        tmp = temp_numero("BATCH", db)
        batch = q(db, """
            INSERT INTO batch_soumissions (numero, date_soumis, montant_total, devise, notes, created_by, statut, compte_id)
            VALUES (%s, %s, %s, %s, %s, %s, 'PLANIFIE', %s)
            RETURNING id
        """, (tmp, date_soumis, montant_total, devise, notes, user.get('id'), data.get('compte_id') or None), fetch_one=True)
        
        batch_id = batch['id']
        
        # Add cheques to batch
        for cheque_id in cheque_ids:
            exe(db, """
                INSERT INTO batch_items (batch_id, item_type, cheque_id)
                VALUES (%s, 'CHEQUE', %s)
            """, (batch_id, cheque_id))
            exe(db, "UPDATE cheques SET statut='A_SOUMETTRE' WHERE id=%s", (cheque_id,))
        
        # Add lettres to batch
        for lettre_id in lettre_ids:
            exe(db, """
                INSERT INTO batch_items (batch_id, item_type, lettre_id)
                VALUES (%s, 'LETTRE_CHANGE', %s)
            """, (batch_id, lettre_id))
            exe(db, "UPDATE lettres_change SET statut='A_SOUMETTRE' WHERE id=%s", (lettre_id,))
        
        logger.info(f"Batch created by {user.get('email')}: {len(cheque_ids)} cheques, {len(lettre_ids)} lettres")
        return {"id": batch_id, "message": "Batch créé"}
    except Exception as e:
        logger.error(f"Error creating batch: {e}")
        raise HTTPException(400, str(e))


@router.put("/batches/{batch_id}/submit", dependencies=[Depends(require_treasury)])
@atomic
def submit_batch(batch_id: int, data: dict, db=Depends(get_db)):
    """Mark batch as submitted to bank"""
    try:
        reference_banque = data.get('reference_banque')
        date_soumis = data.get('date_soumis', datetime.now().date())
        
        exe(db, """
            UPDATE batch_soumissions 
            SET statut='SOUMIS', date_soumis=%s, reference_banque=%s
            WHERE id=%s
        """, (date_soumis, reference_banque, batch_id))
        
        # Update all items in batch to SOUMIS
        items = q(db, """
            SELECT cheque_id, lettre_id FROM batch_items WHERE batch_id=%s
        """, (batch_id,))
        
        for item in items:
            if item.get('cheque_id'):
                exe(db, "UPDATE cheques SET statut='SOUMIS', date_soumis=%s WHERE id=%s", 
                    (date_soumis, item['cheque_id']))
            if item.get('lettre_id'):
                exe(db, "UPDATE lettres_change SET statut='SOUMIS', date_soumis=%s WHERE id=%s", 
                    (date_soumis, item['lettre_id']))
        
        logger.info(f"Batch {batch_id} submitted to bank")
        return {"message": "Batch soumis à la banque"}
    except Exception as e:
        logger.error(f"Error submitting batch: {e}")
        raise HTTPException(400, str(e))


@router.put("/batches/{batch_id}", dependencies=[Depends(require_treasury)])
@atomic
def update_batch(batch_id: int, data: dict, db=Depends(get_db)):
    """Update batch status (e.g., mark as ENCAISSE when money received)"""
    try:
        statut = data.get('statut')
        date_encaisse = data.get('date_encaisse', datetime.now().date())
        
        if statut == 'ENCAISSE':
            # Update batch status only (batch table has no date_encaisse column)
            exe(db, """
                UPDATE batch_soumissions 
                SET statut='ENCAISSE'
                WHERE id=%s
            """, (batch_id,))
            
            # Update all items in batch to ENCAISSE with date
            items = q(db, """
                SELECT cheque_id, lettre_id FROM batch_items WHERE batch_id=%s
            """, (batch_id,))
            
            for item in items:
                if item.get('cheque_id'):
                    exe(db, "UPDATE cheques SET statut='ENCAISSE', date_encaisse=%s WHERE id=%s", 
                        (date_encaisse, item['cheque_id']))
                if item.get('lettre_id'):
                    exe(db, "UPDATE lettres_change SET statut='ENCAISSE', date_encaisse=%s WHERE id=%s", 
                        (date_encaisse, item['lettre_id']))
            
            logger.info(f"Batch {batch_id} marked as received")
            return {"message": "Batch marqué comme reçu"}
        else:
            raise HTTPException(400, "Statut non supporté")
    except Exception as e:
        logger.error(f"Error updating batch: {e}")
        raise HTTPException(400, str(e))


# ── CONFIGURATION ──────────────────────────────────────────────

@router.get("/config", dependencies=[Depends(require_treasury_admin)])
def get_config(db=Depends(get_db)):
    """Get Trésorerie configuration"""
    config = q(db, "SELECT * FROM tresorerie_config WHERE id=1", fetch_one=True)
    return serialize(config) if config else {}


@router.put("/config", dependencies=[Depends(require_treasury_admin)])
def update_config(data: dict, db=Depends(get_db)):
    """Update Trésorerie configuration"""
    try:
        jours_avant_soumission = data.get('jours_avant_soumission', 3)
        jours_avant_encaissement = data.get('jours_avant_encaissement', 7)
        email_notification = data.get('email_notification', True)
        app_notification = data.get('app_notification', True)
        notification_roles = data.get('notification_roles', 'FINANCE,ADMIN')
        devise_principale = data.get('devise_principale', 'TND')
        email_principal = data.get('email_principal', '')
        notification_emails = data.get('notification_emails', [])
        rappel_jour = data.get('rappel_jour', 5)
        
        # Convert notification_emails to JSON
        import json
        notification_emails_json = json.dumps(notification_emails)
        
        exe(db, """
            UPDATE tresorerie_config 
            SET jours_avant_soumission=%s, jours_avant_encaissement=%s, 
                email_notification=%s, app_notification=%s, 
                notification_roles=%s, devise_principale=%s,
                email_principal=%s, notification_emails=%s,
                date_rappel_jour=%s,
                updated_at=CURRENT_TIMESTAMP
            WHERE id=1
        """, (jours_avant_soumission, jours_avant_encaissement, email_notification, 
              app_notification, notification_roles, devise_principale, 
              email_principal, notification_emails_json, rappel_jour))
        
        config = q(db, "SELECT * FROM tresorerie_config WHERE id=1", fetch_one=True)
        logger.info("Trésorerie config updated")
        return serialize(config)
    except Exception as e:
        logger.error(f"Error updating config: {e}")
        raise HTTPException(400, str(e))


# ── ACTIVITY LOG ──────────────────────────────────────────────

@router.get("/activity", dependencies=[Depends(require_treasury_admin)])
def get_tresorerie_activity(
    limit: int = 100,
    action: Optional[str] = None,
    db=Depends(get_db)
):
    """Return audit_log entries for tresorerie operations."""
    params = ['%TRESORERIE%', '%TRESORERIE%']
    where = "WHERE (entity_type ILIKE %s OR action_type ILIKE %s)"

    if action:
        where += " AND action_type=%s"
        params.append(action)

    rows = q(db, f"""
        SELECT id,
               timestamp_utc   AS created_at,
               user_nom, user_email, user_role,
               action_type     AS action,
               entity_type, entity_id, entity_numero,
               changes_summary AS detail,
               ip_address
        FROM audit_log
        {where}
        ORDER BY timestamp_utc DESC
        LIMIT %s
    """, params + [limit])
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows


# ── TEST EMAIL ─────────────────────────────────────────────────

@router.post("/test-email", dependencies=[Depends(require_treasury_admin)])
def test_email(user=Depends(get_current_user), db=Depends(get_db)):
    """Send a test email. Always returns 200 so the frontend can read ok/error without catching."""
    import os
    smtp_user = os.getenv("SMTP_USER", "")
    smtp_pass = os.getenv("SMTP_PASS", "")

    if not smtp_user or not smtp_pass:
        return {
            "ok": False,
            "code": "SMTP_NOT_CONFIGURED",
            "message": "SMTP non configuré — ajoutez SMTP_USER et SMTP_PASS dans les variables d'environnement Render."
        }

    config = q(db, "SELECT email_principal FROM tresorerie_config WHERE id=1", fetch_one=True)
    recipient = (config or {}).get("email_principal") or user.get("email") or smtp_user
    if not recipient:
        return {"ok": False, "code": "NO_RECIPIENT", "message": "Aucune adresse email destinataire configurée"}

    try:
        from utils.email_utils import send_document_email
        send_document_email(
            to=recipient,
            subject="[SOFEM Trésorerie] Test de notification email",
            body=(
                f"Bonjour,\n\n"
                f"Ceci est un email de test envoyé depuis le module Trésorerie de SOFEM MES.\n"
                f"Les notifications email sont correctement configurées.\n\n"
                f"Utilisateur: {user.get('nom', '')}\n"
                f"Date: {datetime.now().strftime('%d/%m/%Y %H:%M')}\n\n"
                f"— SOFEM MES"
            ),
            from_name="SOFEM Trésorerie"
        )
        logger.info(f"Test email sent to {recipient} by {user.get('email')}")
        return {"ok": True, "message": f"Email de test envoyé à {recipient}"}
    except Exception as e:
        logger.error(f"Test email failed: {e}")
        return {"ok": False, "code": "SMTP_ERROR", "message": str(e)}


# ── NOTIFICATIONS ──────────────────────────────────────────────

@router.get("/notifications", dependencies=[Depends(require_treasury)])
def get_notifications(user=Depends(get_current_user), db=Depends(get_db)):
    """Get user notifications"""
    user_id = user.get('id')
    notifs = serialize(q(db, """
        SELECT * FROM tresorerie_notifications 
        WHERE user_id=%s 
        ORDER BY date_envoi DESC 
        LIMIT 50
    """, (user_id,)))
    
    if notifs is None:
        return []
    elif isinstance(notifs, dict):
        return [notifs]
    return notifs if isinstance(notifs, list) else []


@router.put("/notifications/{notif_id}/read", dependencies=[Depends(require_treasury)])
def mark_notification_read(notif_id: int, db=Depends(get_db)):
    """Mark notification as read"""
    exe(db, """
        UPDATE tresorerie_notifications 
        SET lu=true, date_lecture=CURRENT_TIMESTAMP 
        WHERE id=%s
    """, (notif_id,))
    return {"message": "Notification marked as read"}


# ── OCR DOCUMENT EXTRACTION ────────────────────────────────────

# Initialize EasyOCR reader (lazy loading for performance)
_ocr_reader = None

def get_ocr_reader():
    """Get or initialize EasyOCR reader (lazy loading)"""
    global _ocr_reader
    if _ocr_reader is None:
        logger.info("Initializing EasyOCR reader (first time - may take 30-60 seconds)")
        try:
            # Use exact language configuration that EasyOCR recommends for Arabic support
            # Arabic requires specific language companions
            _ocr_reader = easyocr.Reader(['en', 'fr'], gpu=False)
        except Exception as e:
            logger.error(f"Failed to initialize English+French OCR: {e}")
            logger.info("Retrying with English only...")
            _ocr_reader = easyocr.Reader(['en'], gpu=False)
    return _ocr_reader

def extract_ocr_text(image_data: bytes) -> str:
    """Extract text from image using EasyOCR"""
    try:
        img = Image.open(io.BytesIO(image_data))
        # Convert to RGB if necessary
        if img.mode != 'RGB':
            img = img.convert('RGB')
        
        # Resize large images to reduce processing time (max 2000px)
        max_size = 2000
        if img.width > max_size or img.height > max_size:
            img.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
        
        # Extract text using EasyOCR
        reader = get_ocr_reader()
        results = reader.readtext(img, detail=0)  # detail=0 returns only text
        
        # Combine results into single string
        text = '\n'.join(results)
        logger.info(f"OCR extraction complete. Text length: {len(text)} chars")
        return text
        
    except Exception as e:
        logger.error(f"OCR extraction error: {e}")
        error_text = str(e).lower()
        if "out of memory" in error_text or "memory" in error_text:
            raise HTTPException(503, "Service OCR temporairement indisponible (mémoire serveur insuffisante). Réessayez plus tard.")
        raise HTTPException(500, f"Erreur lors de l'extraction OCR: {str(e)}")



def parse_extracted_text(text: str) -> dict:
    """
    Parse OCR text to extract key financial document fields.
    Returns structured data for both checks and bills of exchange.
    """
    data = {
        "montant": None,
        "devise": "TND",
        "numero": None,
        "banque": None,
        "date_recu": None,
        "date_echeance": None,
        "beneficiaire": None,
        "document_type": None,
        "confidence": 0,  # Confidence score for extraction
        "extracted_fields": []  # List of fields successfully extracted
    }
    
    lines = text.split('\n')
    
    # Detect document type
    text_lower = text.lower()
    if 'cheque' in text_lower or 'chèque' in text_lower:
        data["document_type"] = "CHEQUE"
    elif 'lettre' in text_lower and 'change' in text_lower:
        data["document_type"] = "LETTRE_CHANGE"
    elif 'traite' in text_lower or 'effet' in text_lower:
        data["document_type"] = "LETTRE_CHANGE"
    
    # Extract amounts - look for numeric values followed by TND/DT or payment indicators
    amount_patterns = [
        r'(\d+[\s,.]?\d*)\s*(?:TND|DT|\u062f\.ت)',  # Arabic: دت
        r'Montant[:\s]+(\d+[\s,.]?\d*)',
        r'Amount[:\s]+(\d+[\s,.]?\d*)',
        r'(\d+[\s,.]?\d{2,3})\s+(?:mille|dinars)',
    ]
    
    for pattern in amount_patterns:
        matches = re.findall(pattern, text, re.IGNORECASE)
        if matches:
            for match in matches:
                try:
                    # Clean numeric value
                    amount_str = match.replace(' ', '').replace(',', '.')
                    amount = float(amount_str)
                    # Valid check/letter amounts typically between 10 and 500,000 TND
                    if 10 < amount < 500000:
                        data["montant"] = round(amount, 3)
                        data["extracted_fields"].append("montant")
                        break
                except (ValueError, AttributeError):
                    continue
            if data["montant"]:
                break
    
    # Extract dates - multiple formats
    date_patterns = [
        r'(\d{1,2})[/\-\.](\d{1,2})[/\-\.](\d{4})',  # DD/MM/YYYY
        r'(?:le)?[\s:]+(\d{1,2})\s+(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|jan|fev|mar|avr|mai|jui|jul|aou|sep|oct|nov|dec)[\s]+(\d{4})',
    ]
    
    for pattern in date_patterns:
        matches = re.findall(pattern, text, re.IGNORECASE)
        if matches:
            for match in matches:
                try:
                    if len(match) == 3:
                        day, month, year = match
                        date_str = f"{year}-{month.zfill(2)}-{day.zfill(2)}"
                        datetime.strptime(date_str, "%Y-%m-%d")
                        if not data["date_recu"]:
                            data["date_recu"] = date_str
                            data["extracted_fields"].append("date_recu")
                except (ValueError, IndexError):
                    continue
    
    # Extract check/document number
    number_patterns = [
        r'Chèque\s+N[°#]?\s*:?\s*(\d+)',
        r'Check\s+N[°#]?\s*:?\s*(\d+)',
        r'N[°#]\s+chèque[:\s]+(\d+)',
        r'(?:Ref|Reference|Numéro)[:\s]+(\d+)',
        r'^(\d{5,8})\s*$',  # Standalone number (check number)
    ]
    
    for pattern in number_patterns:
        matches = re.findall(pattern, text, re.IGNORECASE | re.MULTILINE)
        if matches and not data["numero"]:
            data["numero"] = matches[0]
            data["extracted_fields"].append("numero")
            break
    
    # Extract bank name
    bank_patterns = [
        r'(?:Bank|Banque|BANK)[:\s]*([A-Za-z0-9\s]+)(?:\n|$)',
        r'(ATB|BNA|BIAT|BTK|UBCI|STB|Amen|Assurance|Banque\s+\w+)',
    ]
    
    for pattern in bank_patterns:
        matches = re.findall(pattern, text, re.IGNORECASE)
        if matches and not data["banque"]:
            bank_name = matches[0].strip()
            if len(bank_name) < 50:  # Reasonable bank name length
                data["banque"] = bank_name
                data["extracted_fields"].append("banque")
                break
    
    # Calculate confidence score based on extracted fields
    required_fields = ["montant", "numero", "date_recu"]
    fields_found = sum(1 for f in required_fields if f in data["extracted_fields"])
    data["confidence"] = min(100, int((fields_found / len(required_fields)) * 100))
    
    return data


@router.post("/extract-scan", dependencies=[Depends(require_treasury_admin)])
async def extract_document_scan(file: UploadFile = File(...), db: dict = Depends(get_db)):
    """
    Extract financial document data from scanned image using OCR.
    Supports checks and bills of exchange.

    Notes:
    - PDF files are currently disabled for OCR in this endpoint.
    - Use JPG/PNG images only.
    """
    if not SCAN_ENABLED:
        raise HTTPException(503, SCAN_DISABLED_MESSAGE)

    try:
        # Validate file type
        allowed_types = {"image/png", "image/jpeg", "image/jpg"}
        if file.content_type not in allowed_types:
            raise HTTPException(400, "Type de fichier non supporté. Formats acceptés: JPG, PNG.")
        
        # Read image file
        contents = await file.read()
        if len(contents) > 5 * 1024 * 1024:  # 5MB limit
            raise HTTPException(413, "Fichier trop volumineux (max 5MB)")
        
        # Extract text using OCR
        ocr_text = extract_ocr_text(contents)
        logger.info(f"OCR extraction completed. Text length: {len(ocr_text)} chars")
        
        # Parse extracted text into structured data
        extracted_data = parse_extracted_text(ocr_text)
        extracted_data["raw_text"] = ocr_text  # Include raw for debugging
        
        return {
            "success": True,
            "data": extracted_data,
            "message": f"Document analysé avec confiance {extracted_data['confidence']}%"
        }
    
    except HTTPException as e:
        raise e
    except Exception as e:
        logger.error(f"Document extraction error: {e}")
        if isinstance(e, MemoryError):
            raise HTTPException(503, "Service OCR temporairement indisponible (mémoire serveur insuffisante). Réessayez plus tard.")
        raise HTTPException(500, f"Erreur lors du traitement du document: {str(e)}")

