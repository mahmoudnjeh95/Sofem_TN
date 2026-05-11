"""
Trésorerie module - Manage cheques, bills of exchange, and financial tracking
"""
from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import datetime, timedelta
from typing import Optional, List
from database import get_db, q, exe, serialize, temp_numero, finalize_number
from auth import require_manager_or_admin, get_current_user
import logging

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/tresorerie", tags=["tresorerie"])

# ── CHEQUES ────────────────────────────────────────────────────

@router.get("/cheques", dependencies=[Depends(require_manager_or_admin)])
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
    query = "SELECT * FROM cheques WHERE 1=1"
    params = []
    
    if statut:
        query += " AND statut=%s"
        params.append(statut)
    
    if search:
        query += " AND (numero ILIKE %s OR banque ILIKE %s)"
        search_term = f"%{search}%"
        params.extend([search_term, search_term])
    
    if client:
        query += " AND client_id=%s"
        params.append(client)
    
    if montant_range_min is not None:
        query += " AND montant >= %s"
        params.append(montant_range_min)
    
    if montant_range_max is not None:
        query += " AND montant <= %s"
        params.append(montant_range_max)
    
    if date_range_start:
        query += " AND date_recu >= %s"
        params.append(date_range_start)
    
    if date_range_end:
        query += " AND date_recu <= %s"
        params.append(date_range_end)
    
    query += " ORDER BY date_recu DESC"
    
    cheques = serialize(q(db, query, params))
    if cheques is None:
        return []
    elif isinstance(cheques, dict):
        return [cheques]
    return cheques if isinstance(cheques, list) else []


@router.post("/cheques", dependencies=[Depends(require_manager_or_admin)], status_code=201)
def create_cheque(data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """Create a new cheque entry"""
    try:
        year = datetime.now().year
        numero = data.get('numero')
        banque = data.get('banque', '')
        montant = float(data.get('montant', 0))
        devise = data.get('devise', 'TND')
        client_id = data.get('client_id')
        account_number = data.get('account_number', '')
        date_recu = data.get('date_recu')
        notes = data.get('notes', '')
        statut = data.get('statut', 'RECU')  # Auto-calculated status or default to RECU
        
        if not numero or montant <= 0 or not date_recu:
            raise HTTPException(400, "Numero, montant et date_recu requis")
        
        cheque = q(db, """
            INSERT INTO cheques (numero, banque, montant, devise, client_id, account_number, date_recu, notes, statut)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *
        """, (numero, banque, montant, devise, client_id or None, account_number, date_recu, notes, statut), fetch_one=True)
        
        logger.info(f"Cheque {numero} created by {user.get('email')} with status {statut}")
        return serialize(cheque)
    except Exception as e:
        logger.error(f"Error creating cheque: {e}")
        raise HTTPException(400, str(e))


@router.put("/cheques/{cheque_id}", dependencies=[Depends(require_manager_or_admin)])
def update_cheque(cheque_id: int, data: dict, db=Depends(get_db)):
    """Update cheque details"""
    try:
        statut = data.get('statut')
        date_soumis = data.get('date_soumis')
        date_encaisse = data.get('date_encaisse')
        reference_banque = data.get('reference_banque')
        notes = data.get('notes')
        
        exe(db, """
            UPDATE cheques 
            SET statut=%s, date_soumis=%s, date_encaisse=%s, reference_banque=%s, notes=%s, updated_at=CURRENT_TIMESTAMP
            WHERE id=%s
        """, (statut, date_soumis, date_encaisse, reference_banque, notes, cheque_id))
        
        cheque = q(db, "SELECT * FROM cheques WHERE id=%s", (cheque_id,), fetch_one=True)
        logger.info(f"Cheque {cheque_id} updated")
        return serialize(cheque)
    except Exception as e:
        logger.error(f"Error updating cheque: {e}")
        raise HTTPException(400, str(e))


# ── LETTRES DE CHANGE ──────────────────────────────────────────

@router.get("/lettres-change", dependencies=[Depends(require_manager_or_admin)])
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
    query = "SELECT * FROM lettres_change WHERE 1=1"
    params = []
    
    if statut:
        query += " AND statut=%s"
        params.append(statut)
    
    if search:
        query += " AND (numero ILIKE %s OR banque ILIKE %s)"
        search_term = f"%{search}%"
        params.extend([search_term, search_term])
    
    if client:
        query += " AND client_id=%s"
        params.append(client)
    
    if montant_range_min is not None:
        query += " AND montant >= %s"
        params.append(montant_range_min)
    
    if montant_range_max is not None:
        query += " AND montant <= %s"
        params.append(montant_range_max)
    
    if date_range_start:
        query += " AND date_recu >= %s"
        params.append(date_range_start)
    
    if date_range_end:
        query += " AND date_recu <= %s"
        params.append(date_range_end)
    
    query += " ORDER BY date_recu DESC"
    
    lettres = serialize(q(db, query, params))
    if lettres is None:
        return []
    elif isinstance(lettres, dict):
        return [lettres]
    return lettres if isinstance(lettres, list) else []


@router.post("/lettres-change", dependencies=[Depends(require_manager_or_admin)], status_code=201)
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
        date_recu = data.get('date_recu')
        notes = data.get('notes', '')
        statut = data.get('statut', 'RECU')  # Auto-calculated status or default to RECU
        
        if not numero or montant <= 0 or not date_recu:
            raise HTTPException(400, "Numero, montant et date_recu requis")
        
        lettre = q(db, """
            INSERT INTO lettres_change (numero, order_numero, montant, devise, banque, fournisseur_id, client_id, date_recu, notes, statut)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *
        """, (numero, order_numero, montant, devise, banque, fournisseur_id or None, client_id or None, date_recu, notes, statut), fetch_one=True)
        
        logger.info(f"Lettre de change {numero} created by {user.get('email')} with status {statut}")
        return serialize(lettre)
    except Exception as e:
        logger.error(f"Error creating lettre de change: {e}")
        raise HTTPException(400, str(e))


@router.put("/lettres-change/{lettre_id}", dependencies=[Depends(require_manager_or_admin)])
def update_lettre(lettre_id: int, data: dict, db=Depends(get_db)):
    """Update bill of exchange"""
    try:
        statut = data.get('statut')
        date_soumis = data.get('date_soumis')
        date_encaisse = data.get('date_encaisse')
        reference_banque = data.get('reference_banque')
        notes = data.get('notes')
        
        exe(db, """
            UPDATE lettres_change 
            SET statut=%s, date_soumis=%s, date_encaisse=%s, reference_banque=%s, notes=%s, updated_at=CURRENT_TIMESTAMP
            WHERE id=%s
        """, (statut, date_soumis, date_encaisse, reference_banque, notes, lettre_id))
        
        lettre = q(db, "SELECT * FROM lettres_change WHERE id=%s", (lettre_id,), fetch_one=True)
        logger.info(f"Lettre de change {lettre_id} updated")
        return serialize(lettre)
    except Exception as e:
        logger.error(f"Error updating lettre de change: {e}")
        raise HTTPException(400, str(e))


# ── DASHBOARD ──────────────────────────────────────────────────

@router.get("/dashboard", dependencies=[Depends(require_manager_or_admin)])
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

@router.get("/batches", dependencies=[Depends(require_manager_or_admin)])
def list_batches(db=Depends(get_db), statut: str = None):
    """List submission batches, optionally filtered by statut"""
    query = "SELECT * FROM batch_soumissions"
    if statut:
        query += f" WHERE statut = '{statut}'"
    query += " ORDER BY date_soumis DESC"
    
    batches = serialize(q(db, query))
    if batches is None:
        return []
    elif isinstance(batches, dict):
        return [batches]
    return batches if isinstance(batches, list) else []


@router.post("/batches", dependencies=[Depends(require_manager_or_admin)], status_code=201)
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
            INSERT INTO batch_soumissions (numero, date_soumis, montant_total, devise, notes, created_by, statut)
            VALUES (%s, %s, %s, %s, %s, %s, 'PLANIFIE')
            RETURNING id
        """, (tmp, date_soumis, montant_total, devise, notes, user.get('id')), fetch_one=True)
        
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


@router.put("/batches/{batch_id}/submit", dependencies=[Depends(require_manager_or_admin)])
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


@router.put("/batches/{batch_id}", dependencies=[Depends(require_manager_or_admin)])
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

@router.get("/config", dependencies=[Depends(require_manager_or_admin)])
def get_config(db=Depends(get_db)):
    """Get Trésorerie configuration"""
    config = q(db, "SELECT * FROM tresorerie_config WHERE id=1", fetch_one=True)
    return serialize(config) if config else {}


@router.put("/config", dependencies=[Depends(require_manager_or_admin)])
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


# ── NOTIFICATIONS ──────────────────────────────────────────────

@router.get("/notifications", dependencies=[Depends(get_current_user)])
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


@router.put("/notifications/{notif_id}/read", dependencies=[Depends(get_current_user)])
def mark_notification_read(notif_id: int, db=Depends(get_db)):
    """Mark notification as read"""
    exe(db, """
        UPDATE tresorerie_notifications 
        SET lu=true, date_lecture=CURRENT_TIMESTAMP 
        WHERE id=%s
    """, (notif_id,))
    return {"message": "Notification marked as read"}
