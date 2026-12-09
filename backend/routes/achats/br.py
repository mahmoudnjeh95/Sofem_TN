"""SOFEM MES v6.0 — Bons de Réception"""

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from database import get_db, q, exe, serialize, temp_numero, finalize_number, log_activity, transaction, atomic
from auth import require_any_role, require_roles_decorator, get_current_user, get_pdf_user, require_pdf_roles
from routes.achats.roles import (PURCHASING_ROLES, PURCHASE_LIST_ROLES, PURCHASE_DOC_ROLES, DA_CREATE_ROLES,
                                  DA_EDIT_ROLES, DA_APPROVE_ROLES, SUPPLIER_INVOICE_ROLES, SUPPLIER_INVOICE_FILE_ROLES)
from models import BRCreate, BRConfirm
from activity_logger import log_database_operation, log_status_transition, log_with_data
from datetime import datetime
import io
import logging
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from routes.settings import get_all_settings

logger = logging.getLogger("sofem-br")


def wac_apres_entree(stock_avant, wac_avant, qte, prix):
    """Coût moyen unitaire pondéré (CMUP) after a receipt. A negative or zero stock before
    the receipt carries no value: the new cost is then the receipt price."""
    avant = max(float(stock_avant or 0), 0.0)
    qte = float(qte or 0)
    if qte <= 0:
        return round(float(wac_avant or 0), 4)
    if avant <= 0 or wac_avant is None:
        return round(float(prix or 0), 4)
    return round((avant * float(wac_avant) + qte * float(prix or 0)) / (avant + qte), 4)

router = APIRouter(prefix="/api/achats/br", tags=["achats-br"])

# SNAPSHOT POLICY: BR uses frozen pricing from br_lignes.prix_unitaire_snapshot
# (reception-time frozen prices, separate from OF completion snapshots)
# FA (Facture d'Achat) recalculates from these frozen br_lignes prices for invoicing


def _run_br_migrations(conn):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


@router.get("", dependencies=[Depends(require_roles_decorator(PURCHASE_LIST_ROLES))])
def list_br(db=Depends(get_db)):
    _run_br_migrations(db)
    brs = serialize(q(db, """
        SELECT br.*, br.numero AS br_numero, bc.numero AS bc_numero, bc.fournisseur
        FROM bons_reception br
        JOIN bons_commande bc ON br.bc_id = bc.id
        ORDER BY br.created_at DESC
    """))
    # Normalize brs to always be a list
    if brs is None:
        return []
    elif isinstance(brs, dict):
        brs = [brs]
    elif not isinstance(brs, list):
        return []
    
    for br in brs:
        lignes = serialize(q(db, """
            SELECT brl.*, bcl.description, bcl.unite, bcl.materiau_id,
                   m.nom materiau_nom,
                   COALESCE(m.prix_wac, m.prix_unitaire, 0) AS prix_wac
            FROM br_lignes brl
            JOIN bc_lignes bcl ON brl.bc_ligne_id = bcl.id
            LEFT JOIN materiaux m ON bcl.materiau_id = m.id
            WHERE brl.br_id = %s
        """, (br["id"],)))
        logger.info(f"[GET BR] BR id={br['id']}, numero={br.get('numero')}: fetched {len(lignes) if lignes else 0} lignes")
        
        # Normalize lignes to always be a list of dicts
        if lignes is None:
            br["lignes"] = []
        elif isinstance(lignes, dict):
            br["lignes"] = [lignes]
            logger.info(f"[GET BR] BR {br['id']}: ligne detail: quantite_commandee={lignes.get('quantite_commandee')}, quantite_recue={lignes.get('quantite_recue')}")
        elif isinstance(lignes, list):
            # Filter out non-dict items (in case serialize returned strings)
            br["lignes"] = [l for l in lignes if isinstance(l, dict)]
            for i, l in enumerate(br["lignes"]):
                logger.info(f"[GET BR] BR {br['id']} ligne {i}: quantite_commandee={l.get('quantite_commandee')}, quantite_recue={l.get('quantite_recue')}")
        else:
            # Fallback: if lignes is anything else (string, etc), treat as empty
            br["lignes"] = []
        # Safely calculate montant with defaults
        try:
            montant_ht = sum(
                float(l.get("quantite_recue") or 0) * float(l.get("prix_unitaire_snapshot") or l.get("prix_unitaire") or 0)
                for l in br.get("lignes", [])
                if isinstance(l, dict)  # Double-check items are dicts
            )
            br["montant_ht"] = round(montant_ht, 3)
        except (ValueError, TypeError, AttributeError):
            br["montant_ht"] = 0
    return brs


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@log_database_operation(action="CREATE", entity_type="BR")
@atomic
def create_br(data: BRCreate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    year = datetime.now().year
    tmp = temp_numero("BR", db)
    br_row = q(db, """
        INSERT INTO bons_reception (numero,bc_id,date_reception,statut,notes,posted_to_stock)
        VALUES (%s,%s,%s,%s,%s,FALSE)
        RETURNING id
    """, (tmp, data.bc_id, data.date_reception, data.statut, data.notes), fetch_one=True)
    br_id = br_row["id"] if br_row else None
    if not br_id:
        raise ValueError("Failed to create BR record")
    numero = finalize_number(db, "bons_reception", "numero", br_id, "BR", year)

    for l in data.lignes:
        price = float(l.prix_unitaire) if l.prix_unitaire else 0
        # Get original BC line quantity
        bc_ligne = q(db, "SELECT quantite FROM bc_lignes WHERE id=%s", (l.bc_ligne_id,), fetch_one=True)
        quantite_commandee = float(bc_ligne["quantite"]) if bc_ligne else float(l.quantite_recue)
        # SNAPSHOT the price paid at reception (frozen for history)
        exe(db, """INSERT INTO br_lignes 
                   (br_id,bc_ligne_id,quantite_commandee,quantite_recue,prix_unitaire,prix_unitaire_snapshot) 
                   VALUES (%s,%s,%s,%s,%s,%s)""",
            (br_id, l.bc_ligne_id, quantite_commandee, l.quantite_recue, price, price))
        bcl = q(db, "SELECT materiau_id FROM bc_lignes WHERE id=%s", (l.bc_ligne_id,), fetch_one=True)
        if bcl and bcl["materiau_id"]:
            mat = q(db, "SELECT stock_actuel, COALESCE(prix_wac, prix_unitaire, 0) AS wac FROM materiaux WHERE id=%s FOR UPDATE",
                    (bcl["materiau_id"],), fetch_one=True)
            if mat:
                avant = float(mat["stock_actuel"])
                apres = avant + float(l.quantite_recue)
                exe(db, "UPDATE materiaux SET stock_actuel=%s, prix_wac=%s WHERE id=%s",
                    (apres, wac_apres_entree(avant, mat["wac"], float(l.quantite_recue), price), bcl["materiau_id"]))
                exe(db, """
                    INSERT INTO mouvements_stock
                      (materiau_id,type,quantite,stock_avant,stock_apres,motif,
                       document_type,document_id,reference,unit_cost)
                    VALUES (%s,'ENTREE',%s,%s,%s,%s,%s,%s,%s,%s)
                """, (
                    bcl["materiau_id"],
                    l.quantite_recue,
                    avant,
                    apres,
                    f"Réception {numero}",
                    'BR',
                    br_id,
                    numero,
                    price,
                ))

    exe(db, "UPDATE bons_commande SET statut=%s WHERE id=%s",
        ("RECU" if data.statut == "COMPLET" else "RECU_PARTIEL", data.bc_id))
    exe(db, "UPDATE bons_reception SET posted_to_stock=TRUE, received_by=%s WHERE id=%s",
        (user.get("id"), br_id))
    
    log_activity(db, "CREATE", "BR", br_id, numero,
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 new_value=data.dict(), changes_summary=f"BR {numero} créé — stock mis à jour")
    
    return {"id": br_id, "br_numero": numero, "message": "BR créé — stock mis à jour"}


@router.put("/{br_id}/confirmer", dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@log_status_transition(entity_type="BR")
def confirmer_reception(br_id: int, confirm_data: BRConfirm, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    """Confirm a BR atomically: stock, WAC, statuses and split-BR all commit or none do."""
    _run_br_migrations(db)   # DDL must run outside the transaction
    with transaction(db):
        return _confirmer_reception_impl(br_id, confirm_data, user, db, request)


def _confirmer_reception_impl(br_id: int, confirm_data: BRConfirm, user, db, request: Request = None):
    """
    Confirm reception of an auto-generated BR (EN_ATTENTE).
    If Quantité reçue < Quantité commandée:
      - Close current BR as PARTIEL
      - Create new BR for remaining quantity
    Otherwise marks as COMPLET
    """
    br = q(db, "SELECT * FROM bons_reception WHERE id=%s", (br_id,), fetch_one=True)
    if not br: raise HTTPException(404, "BR introuvable")
    if br.get("posted_to_stock"):
        raise HTTPException(409, "BR deja poste au stock")
    if br["statut"] not in ("EN_ATTENTE", "PARTIEL"):
        raise HTTPException(400, f"BR deja traite (statut: {br['statut']})")

    # Negative quantities/prices would silently close the BR without stock (or remove stock)
    if (confirm_data.quantite_recue or 0) < 0 or (confirm_data.prix_unitaire or 0) < 0 or any(
            (pl.quantite_recue or 0) < 0 or (pl.prix_unitaire or 0) < 0 for pl in (confirm_data.lignes or [])):
        raise HTTPException(400, "Quantité reçue et prix unitaire doivent être positifs")

    _run_br_migrations(db)
    # Get BR lines with BC info
    lignes = q(db, """
        SELECT brl.id, brl.bc_ligne_id, brl.quantite_recue, brl.prix_unitaire,
               brl.quantite_commandee, bcl.materiau_id,
               bcl.unite, m.nom materiau_nom, m.stock_actuel,
               COALESCE(m.prix_wac, m.prix_unitaire, 0) AS mat_prix_wac
        FROM br_lignes brl
        JOIN bc_lignes bcl ON bcl.id = brl.bc_ligne_id
        LEFT JOIN materiaux m ON m.id = bcl.materiau_id
        WHERE brl.br_id = %s
    """, (br_id,))
    if not lignes:
        lignes = []
    elif isinstance(lignes, dict):
        lignes = [lignes]
    elif not isinstance(lignes, list):
        lignes = []

    logger.info(f"[BR Confirm] INITIAL QUERY: Retrieved {len(lignes)} lignes from DB")
    for i, l in enumerate(lignes[:3]):  # Log first 3 lines
        logger.info(f"[BR Confirm] INITIAL QUERY [{i}]: bc_ligne_id={l.get('bc_ligne_id')}, quantite_commandee={l.get('quantite_commandee')}, brl.quantite_recue={l.get('quantite_recue')}")

    # Use manually entered quantity from frontend
    qte_recue = float(confirm_data.quantite_recue or 0)
    prix_unitaire = float(confirm_data.prix_unitaire or 0)
    # Per-line values (one BC with several materials: each its own quantity and price)
    per_line = {pl.br_ligne_id: pl for pl in (confirm_data.lignes or [])}
    if per_line:
        unknown = set(per_line) - {l.get("id") for l in lignes if isinstance(l, dict)}
        if unknown:
            raise HTTPException(400, f"Lignes inconnues pour ce BR: {sorted(unknown)}")

    def _line_vals(l):
        pl = per_line.get(l.get("id"))
        if not pl:
            return qte_recue, prix_unitaire, getattr(confirm_data, 'lot_numero', None), getattr(confirm_data, 'date_expiration', None)
        pu = float(pl.prix_unitaire) if pl.prix_unitaire is not None else float(l.get("prix_unitaire") or prix_unitaire or 0)
        return (float(pl.quantite_recue or 0), pu, pl.lot_numero or getattr(confirm_data, 'lot_numero', None),
                pl.date_expiration or getattr(confirm_data, 'date_expiration', None))

    # Check if partial reception by comparing per-line quantities
    is_partial_reception = False
    remaining_qty_total = 0
    remaining_by_ligne = {}  # Track remaining qty per bc_ligne_id
    
    logger.info(f"[BR Confirm] ====== STARTING LIGNE PROCESSING (user qte_recue={qte_recue}) ======")
    logger.info(f"[BR Confirm] Total lignes to process: {len(lignes)}")
    
    for i, l in enumerate(lignes):
        if isinstance(l, dict) and l.get("bc_ligne_id"):
            bc_ligne_id = l.get("bc_ligne_id")
            qte_commandee_ligne = float(l.get("quantite_commandee") or 0)
            logger.info(f"[BR Confirm] [{i}] bc_ligne_id={bc_ligne_id}, qte_commandee={qte_commandee_ligne}, qte_recue={qte_recue}")
            qte_recue_ligne = _line_vals(l)[0]
            
            if qte_recue_ligne < qte_commandee_ligne:
                is_partial_reception = True
                remaining = qte_commandee_ligne - qte_recue_ligne
                remaining_qty_total += remaining
                remaining_by_ligne[bc_ligne_id] = remaining
                logger.info(f"[BR Confirm] [{i}] PARTIAL: received={qte_recue_ligne}, ordered={qte_commandee_ligne}, remaining={remaining} >>> STORED in remaining_by_ligne[{bc_ligne_id}]={remaining}")
            else:
                # This line received all or more
                remaining_by_ligne[bc_ligne_id] = 0
                logger.info(f"[BR Confirm] [{i}] COMPLETE: received={qte_recue_ligne} >= ordered={qte_commandee_ligne} >>> STORED in remaining_by_ligne[{bc_ligne_id}]=0")
    
    logger.info(f"[BR Confirm] ====== FINISHED LIGNE PROCESSING ======")
    logger.info(f"[BR Confirm] Final remaining_by_ligne dict: {remaining_by_ligne}")
    logger.info(f"[BR Confirm] Total remaining qty: {remaining_qty_total}")
    logger.info(f"[BR Confirm] Is partial reception: {is_partial_reception}")

    stock_updates = []
    for l in lignes:
        # Ensure l is a dict before calling .get()
        if not isinstance(l, dict):
            continue
        
        # Update br_lignes with manually entered price, quantity, and lot
        qte_recue, prix_unitaire, lot_numero, date_exp = _line_vals(l)
        logger.info(f"[BR Confirm] BEFORE UPDATE br_lignes id={l['id']}: quantite_recue was {l.get('quantite_recue')}, will set to {qte_recue}")
        exe(db, "UPDATE br_lignes SET quantite_recue=%s, prix_unitaire=%s, lot_numero=%s, date_expiration=%s WHERE id=%s",
            (qte_recue, prix_unitaire, lot_numero, date_exp, l["id"]))
        
        # Verify what was stored
        stored = q(db, "SELECT id, quantite_recue, prix_unitaire FROM br_lignes WHERE id=%s", (l["id"],), fetch_one=True)
        logger.info(f"[BR Confirm] AFTER UPDATE br_lignes id={l['id']}: quantite_recue={stored.get('quantite_recue') if stored else 'NOT FOUND'}, prix_unitaire={stored.get('prix_unitaire') if stored else 'NOT FOUND'}")

        # Sync price to BC line (use manually entered price)
        exe(db, "UPDATE bc_lignes SET prix_unitaire=%s WHERE id=%s",
            (prix_unitaire, l.get("bc_ligne_id")))

        if l.get("materiau_id") and qte_recue > 0:
            try:
                avant = float(l.get("stock_actuel") or 0)
                apres = avant + qte_recue
                new_wac = wac_apres_entree(avant, l.get("mat_prix_wac"), qte_recue, prix_unitaire)
                exe(db, "UPDATE materiaux SET stock_actuel=%s, prix_wac=%s WHERE id=%s",
                    (apres, new_wac, l.get("materiau_id")))
                existing_move = q(db, """
                    SELECT id FROM mouvements_stock
                    WHERE document_type='BR' AND document_id=%s AND materiau_id=%s
                    LIMIT 1
                """, (br_id, l.get("materiau_id")), fetch_one=True)
                if not existing_move:
                    exe(db, """
                        INSERT INTO mouvements_stock
                          (materiau_id, type, quantite, stock_avant, stock_apres, motif,
                           document_type, document_id, reference, unit_cost, lot_numero,
                           date_expiration)
                        VALUES (%s, 'ENTREE', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """, (l.get("materiau_id"), qte_recue, avant, apres,
                          f"Reception {br.get('numero', '—')}",
                          'BR', br_id, br.get('numero', '—'), prix_unitaire, lot_numero,
                          date_exp))
                stock_updates.append({
                    "materiau": l.get("materiau_nom", "—"),
                    "quantite": qte_recue,
                    "prix": prix_unitaire,
                    "stock_avant": avant,
                    "stock_apres": apres
                })
            except (ValueError, TypeError) as e:
                logger.warning(f"Error updating stock for material {l.get('materiau_id')}: {e}")

    # Determine BR status based on partial reception
    br_statut = "PARTIEL" if is_partial_reception else "COMPLET"
    bc_statut = "RECU_PARTIEL" if is_partial_reception else "RECU"
    
    # Mark BR with appropriate status
    logger.info(f"[BR Confirm] Updating BR {br_id} to status: {br_statut}")
    exe(db, """
        UPDATE bons_reception
        SET statut=%s, date_reception=CURRENT_DATE, posted_to_stock=TRUE, received_by=%s
        WHERE id=%s
    """, (br_statut, user.get('id'), br_id))
    logger.info(f"[BR Confirm] BR {br_id} status update complete")

    # Mark BC with appropriate status
    exe(db, "UPDATE bons_commande SET statut=%s WHERE id=%s", (bc_statut, br["bc_id"]))
    logger.info(f"[BR Confirm] BC {br['bc_id']} status updated to {bc_statut}")

    # Mark DA as RECEIVED only if complete reception
    if not is_partial_reception:
        da = q(db, "SELECT id FROM demandes_achat WHERE id=(SELECT da_id FROM bons_commande WHERE id=%s)",
               (br["bc_id"],), fetch_one=True)
        if da:
            exe(db, "UPDATE demandes_achat SET statut='RECEIVED' WHERE id=%s", (da["id"],))
            logger.info(f"[BR Confirm] DA marked as RECEIVED")

    new_br_id = None
    new_br_numero = None
    
    # Create new BR for remaining quantity if partial reception
    if is_partial_reception and remaining_qty_total > 0:
        try:
            logger.info(f"[BR Confirm] Creating new BR for remaining quantity: {remaining_qty_total}")
            year = datetime.now().year
            tmp = temp_numero("BR", db)
            new_br_row = q(db, """
                INSERT INTO bons_reception (numero, bc_id, date_reception, statut, notes)
                VALUES (%s, %s, NULL, 'EN_ATTENTE', %s)
                RETURNING id
            """, (tmp, br["bc_id"], f"Reste suite à réception partielle de {br.get('numero')}"), 
                fetch_one=True)
            
            if new_br_row:
                new_br_id = new_br_row["id"]
                new_br_numero = finalize_number(db, "bons_reception", "numero", new_br_id, "BR", year)
                logger.info(f"[BR Confirm] Created new BR {new_br_numero} (ID: {new_br_id}) for remaining quantity {remaining_qty_total}")
                
                # Create BR lines for remaining quantity (per-ligne remaining)
                for l in lignes:
                    if isinstance(l, dict) and l.get("bc_ligne_id"):
                        bc_ligne_id = l.get("bc_ligne_id")
                        remaining_for_ligne = remaining_by_ligne.get(bc_ligne_id, 0)
                        
                        logger.info(f"[BR Confirm] [NEW BR LINE] bc_ligne_id={bc_ligne_id}: looking up remaining_by_ligne[{bc_ligne_id}]...")
                        logger.info(f"[BR Confirm] [NEW BR LINE] remaining_by_ligne dict contains: {list(remaining_by_ligne.keys())}")
                        logger.info(f"[BR Confirm] [NEW BR LINE] remaining_for_ligne = remaining_by_ligne.get({bc_ligne_id}, 0) = {remaining_for_ligne}")
                        
                        # Only create line if there's remaining quantity for this line
                        if remaining_for_ligne > 0:
                            logger.info(f"[BR Confirm] [NEW BR LINE] ✓ INSERTING: br_id={new_br_id}, bc_ligne_id={bc_ligne_id}, quantite_commandee={remaining_for_ligne}, quantite_recue=0")
                            exe(db, """
                                INSERT INTO br_lignes (br_id, bc_ligne_id, quantite_commandee, quantite_recue, prix_unitaire, prix_unitaire_snapshot)
                                VALUES (%s, %s, %s, %s, %s, %s)
                            """, (new_br_id, bc_ligne_id, remaining_for_ligne, 0, _line_vals(l)[1], _line_vals(l)[1]))
                            # Verify insertion
                            inserted = q(db, "SELECT id, br_id, bc_ligne_id, quantite_commandee, quantite_recue FROM br_lignes WHERE br_id=%s AND bc_ligne_id=%s ORDER BY id DESC LIMIT 1", 
                                        (new_br_id, bc_ligne_id), fetch_one=True)
                            logger.info(f"[BR Confirm] [NEW BR LINE] ✓ VERIFIED: inserted id={inserted.get('id') if inserted else '?'}, quantite_commandee={inserted.get('quantite_commandee') if inserted else '?'}, quantite_recue={inserted.get('quantite_recue') if inserted else '?'}")
                        else:
                            logger.info(f"[BR Confirm] [NEW BR LINE] ✗ SKIPPING: bc_ligne_id={bc_ligne_id} (remaining={remaining_for_ligne})")
        except Exception as e:
            logger.error(f"[BR Confirm] Error creating new BR for remaining quantity: {e}", exc_info=True)
            # Non-fatal - partial reception is still confirmed

    log_activity(db, "UPDATE", "BR", br_id, br["numero"],
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 old_value={"statut": br["statut"], "prix": 0}, 
                 new_value={"statut": br_statut, "prix": prix_unitaire},
                 changes_summary=f"BR {br['numero']} confirmée — {len(stock_updates)} matériau(x) — Statut: {br_statut}" + 
                                (f" — Nouveau BR créé: {new_br_numero}" if new_br_numero else ""))

    response = {
        "message": f"Reception confirmee — {len(stock_updates)} materiau(x) mis a jour — Statut: {br_statut}",
        "stock_updates": stock_updates,
        "is_partial": is_partial_reception,
        "remaining_quantity": remaining_qty_total,
        "new_br_id": new_br_id,
        "new_br_numero": new_br_numero
    }
    
    logger.info(f"[BR Confirm] Final response: is_partial={is_partial_reception}, remaining={remaining_qty_total}, new_br={new_br_numero}, new_br_id={new_br_id}")
    
    if is_partial_reception and new_br_numero:
        response["info"] = f"Quantité reçue ({qte_recue}) < Quantité commandée. Nouveau BR créé pour le reste ({remaining_qty_total}): {new_br_numero}"
    
    logger.info(f"[BR Confirm] Returning response: {response}")
    return response


@router.put("/{br_id}/quantite", dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@log_with_data(action="UPDATE", entity_type="BR", entity_id_param="br_id")
@atomic
def update_br_quantite(br_id: int, quantite_recue: float, db=Depends(get_db), request: Request = None):
    """Update the received quantity before confirming (partial reception)."""
    br = q(db, "SELECT id, statut FROM bons_reception WHERE id=%s", (br_id,), fetch_one=True)
    if not br: raise HTTPException(404, "BR introuvable")
    if br["statut"] == "COMPLET":
        raise HTTPException(400, "BR deja complete")
    # Update first line (single-line auto-generated BR)
    exe(db, """
        UPDATE br_lignes SET quantite_recue=%s
        WHERE br_id=%s
        ORDER BY id LIMIT 1
    """, (quantite_recue, br_id))
    if br["statut"] == "EN_ATTENTE":
        exe(db, "UPDATE bons_reception SET statut='PARTIEL' WHERE id=%s", (br_id,))
    return {"message": "Quantite mise a jour"}


@router.get("/{br_id}/pdf")
def print_br(br_id: int, user=Depends(require_pdf_roles(PURCHASE_DOC_ROLES)), db=Depends(get_db)):
    br = q(db, """
        SELECT br.*, br.numero AS br_numero, bc.numero AS bc_numero
        FROM bons_reception br
        LEFT JOIN bons_commande bc ON br.bc_id = bc.id
        WHERE br.id = %s
    """, (br_id,), fetch_one=True)
    if not br:
        raise HTTPException(404, "BR non trouvée")
    br = serialize(br)
    cfg = get_all_settings(db)
    TVA_RATE = float(cfg.get("tva_rate", 19))
    lignes = serialize(q(db, """
        SELECT brl.*, bcl.description, m.nom materiau_nom
        FROM br_lignes brl
        JOIN bc_lignes bcl ON brl.bc_ligne_id = bcl.id
        LEFT JOIN materiaux m ON bcl.materiau_id = m.id
        WHERE brl.br_id = %s
    """, (br_id,)))
    # Normalize lignes to always be a list of dicts
    if lignes is None:
        br["lignes"] = []
    elif isinstance(lignes, dict):
        br["lignes"] = [lignes]
    elif isinstance(lignes, list):
        # Filter out non-dict items (in case serialize returned strings)
        br["lignes"] = [l for l in lignes if isinstance(l, dict)]
    else:
        # Fallback: if lignes is anything else (string, etc), treat as empty
        br["lignes"] = []
    # Calculate montant safely
    try:
        montant_ht = sum(
            float(l.get("quantite_recue") or 0) * float(l.get("prix_unitaire_snapshot") or l.get("prix_unitaire") or 0)
            for l in br.get("lignes", [])
            if isinstance(l, dict)  # Double-check items are dicts
        )
        br["montant_ht"] = round(montant_ht, 3)
        br["montant_tva"] = round(montant_ht * TVA_RATE / 100, 3)
        br["montant_ttc"] = round(montant_ht * (1 + TVA_RATE / 100), 3)
    except (ValueError, TypeError, AttributeError):
        br["montant_ht"] = br["montant_tva"] = br["montant_ttc"] = 0
    S_NOM   = cfg.get("societe_nom",       "SOFEM")
    S_TAG   = cfg.get("societe_tagline",   "Partenaire des Briqueteries")
    S_ADDR  = cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM")
    S_VILLE = cfg.get("societe_ville",     "Sfax")
    S_TEL   = cfg.get("societe_telephone", "+216 74 469 181")
    PDF_PIED = cfg.get("pdf_pied_custom",  "SOFEM MES v6.0 · SMARTMOVE")

    W, H = A4
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    RED   = colors.HexColor("#D42B2B")
    DARK  = colors.HexColor("#111")
    GRAY  = colors.HexColor("#6B7280")
    LIGHT = colors.HexColor("#F9FAFB")
    WHITE = colors.white
    BORDER = colors.HexColor("#E5E7EB")
    now = datetime.now().strftime("%d / %m / %Y")

    # Header
    c.setFillColor(LIGHT); c.rect(0, H-38*2.835, W, 38*2.835, fill=1, stroke=0)
    c.setFillColor(RED);  c.rect(0, H-40*2.835, W, 2*2.835, fill=1, stroke=0)
    c.setFillColor(RED);  c.roundRect(15*2.835, H-32*2.835, 22*2.835, 22*2.835, 4, fill=1, stroke=0)
    c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 18); c.drawCentredString(26*2.835, H-24*2.835, "S")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 20); c.drawString(42*2.835, H-22*2.835, S_NOM)
    c.setFillColor(RED);   c.setFont("Helvetica", 7);       c.drawString(42*2.835, H-27*2.835, S_TAG)
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 7)
    c.drawString(42*2.835, H-32*2.835, f"{S_ADDR} · {S_VILLE} · {S_TEL}")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 26); c.drawRightString(W-15*2.835, H-20*2.835, "BON DE RECEPTION")
    c.setFillColor(RED);   c.setFont("Helvetica-Bold", 13); c.drawRightString(W-15*2.835, H-27*2.835, br["br_numero"])
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 8)
    c.drawRightString(W-15*2.835, H-33*2.835, f"Date: {br.get('date_reception', now)}")

    y = H - 63*mm
    c.setFillColor(LIGHT); c.rect(0, y, W, 18*mm, fill=1, stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.line(0, y, W, y); c.line(0, y+18*mm, W, y+18*mm)
    c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 7);  c.drawString(15*mm, y+14*mm, "FOURNISSEUR")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 11); c.drawString(15*mm, y+8*mm, str(br.get("fournisseur", "—"))[:40])
    c.setFillColor(GRAY); c.setFont("Helvetica", 8);       c.drawString(15*mm, y+3*mm, f"BC réf: {br.get('bc_numero', '—')}")
    c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 7);  c.drawRightString(W-15*mm, y+14*mm, "STATUT")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 11); c.drawRightString(W-15*mm, y+8*mm, br.get("statut", "—"))

    # Lines table
    y_cur = y - 14*mm
    c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 8)
    c.drawString(15*mm, y_cur+5*mm, "MATÉRIAU")
    c.drawString(80*mm, y_cur+5*mm, "DESCRIPTION")
    c.drawRightString(W-60*mm, y_cur+5*mm, "QTÉ RECUE")
    c.drawRightString(W-15*mm, y_cur+5*mm, "UNITÉ")
    y_cur -= 8*mm

    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.line(15*mm, y_cur+12*mm, W-15*mm, y_cur+12*mm)

    for ligne in br["lignes"]:
        if y_cur < 30*mm:  # New page if needed
            c.showPage()
            y_cur = H - 50*mm
            c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 8)
            c.drawString(15*mm, y_cur+5*mm, "MATÉRIAU")
            c.drawString(80*mm, y_cur+5*mm, "DESCRIPTION")
            c.drawRightString(W-60*mm, y_cur+5*mm, "QTÉ RECUE")
            c.drawRightString(W-15*mm, y_cur+5*mm, "UNITÉ")
            y_cur -= 8*mm
            c.line(15*mm, y_cur+12*mm, W-15*mm, y_cur+12*mm)

        c.setFillColor(DARK); c.setFont("Helvetica", 8)
        materiau = ligne.get("materiau_nom", "—")
        desc = ligne.get("description", "—")
        qte = ligne.get("quantite_recue", 0)
        unite = ligne.get("unite", "—")

        c.drawString(15*mm, y_cur+5*mm, str(materiau)[:25])
        c.drawString(80*mm, y_cur+5*mm, str(desc)[:40])
        c.drawRightString(W-60*mm, y_cur+5*mm, f"{qte}")
        c.drawRightString(W-15*mm, y_cur+5*mm, str(unite))
        y_cur -= 8*mm

    # Footer
    c.setFillColor(GRAY); c.setFont("Helvetica", 7)
    c.drawCentredString(W/2, 15*mm, PDF_PIED)

    c.showPage()
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename=BR_{br['br_numero']}.pdf"})


@router.put("/{br_id}/cancel", dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@log_status_transition(entity_type="BR")
@atomic
def cancel_br(br_id: int, cancel_data: dict, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    """
    Cancel a BR (Bon de Réception)
    """
    br = q(db, "SELECT * FROM bons_reception WHERE id=%s", (br_id,), fetch_one=True)
    if not br:
        raise HTTPException(404, "BR introuvable")
    
    if br["statut"] in ("ANNULE", "ARCHIVED"):
        raise HTTPException(400, f"BR déjà {br['statut']}")
    
    reason = cancel_data.get("reason", "—") if isinstance(cancel_data, dict) else "—"
    
    logger.info(f"[BR Cancel] Cancelling BR {br_id} ({br.get('numero')}): {reason}")
    
    # Mark BR as ANNULE
    exe(db, "UPDATE bons_reception SET statut=%s WHERE id=%s", ("ANNULE", br_id))
    logger.info(f"[BR Cancel] BR {br_id} marked as ANNULE")
    
    # Revert stock changes (subtract received quantity)
    lignes = q(db, """
        SELECT brl.*, bcl.materiau_id
        FROM br_lignes brl
        JOIN bc_lignes bcl ON brl.bc_ligne_id = bcl.id
        WHERE brl.br_id = %s
    """, (br_id,))
    
    if lignes and isinstance(lignes, dict):
        lignes = [lignes]
    elif not lignes:
        lignes = []
    elif not isinstance(lignes, list):
        lignes = []
    
    for ligne in lignes:
        if isinstance(ligne, dict) and ligne.get("materiau_id"):
            qte_recue = float(ligne.get("quantite_recue") or 0)
            if qte_recue > 0:
                mat = q(db, "SELECT stock_actuel FROM materiaux WHERE id=%s", 
                        (ligne["materiau_id"],), fetch_one=True)
                if mat:
                    avant = float(mat["stock_actuel"])
                    apres = avant - qte_recue  # Subtract received quantity
                    exe(db, "UPDATE materiaux SET stock_actuel=%s WHERE id=%s",
                        (apres, ligne["materiau_id"]))
                    exe(db, """
                        INSERT INTO mouvements_stock
                          (materiau_id, type, quantite, stock_avant, stock_apres, motif)
                        VALUES (%s, 'SORTIE', %s, %s, %s, %s)
                    """, (ligne["materiau_id"], qte_recue, avant, apres,
                          f"Annulation {br.get('numero', '—')}"))
                    logger.info(f"[BR Cancel] Stock reverted for materiau {ligne['materiau_id']}: -{qte_recue}")
    
    log_activity(db, "UPDATE", "BR", br_id, br.get("numero"),
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 old_value={"statut": br["statut"]}, 
                 new_value={"statut": "ANNULE"},
                 changes_summary=f"BR {br.get('numero')} annulé — Motif: {reason} — Stock revert: {len(lignes)} matériau(x)")
    
    return {"message": f"BR {br.get('numero')} annulé et stock réversé", "numero": br.get("numero")}
