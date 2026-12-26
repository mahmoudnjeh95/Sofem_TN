"""SOFEM MES v6.0 — Bons de Commande (patched)
Fixes:
  - Race condition in BC numbering: insert-first, id-based numero
  - N+1 in list_bc: bc_lignes batch-fetched in one query
"""

import logging
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from concurrency import check_version
from database import get_db, q, exe, serialize, temp_numero, finalize_number, log_activity, atomic, preview_rollback
from auth import require_any_role, require_roles_decorator, get_pdf_user, get_current_user, require_pdf_roles
from routes.achats.roles import (PURCHASING_ROLES, PURCHASE_LIST_ROLES, PURCHASE_DOC_ROLES, DA_CREATE_ROLES,
                                  DA_EDIT_ROLES, DA_APPROVE_ROLES, SUPPLIER_INVOICE_ROLES, SUPPLIER_INVOICE_FILE_ROLES)
from models import BCCreate,CancelRequest
from routes.pagination import limit_param, offset_param, paged_query
from activity_logger import log_database_operation, log_status_transition, log_delete, log_with_data
from datetime import date, datetime
import io
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader as _IR
from reportlab.pdfgen import canvas as rl_canvas
from routes.annulation import cancel_keeping_notes
from routes.achats.suivi import BR_ACTIF, BR_EN_ATTENTE, BR_EN_STOCK, das_du_bc, lock_bc, set_da_statut
from routes.settings import get_all_settings, company_ids
from routes.of.of_completed import get_of_completed
from utils.email_utils import enqueue_email
from pydantic import BaseModel
from typing import Optional

logger = logging.getLogger("sofem-bc")


class EmailRequest(BaseModel):
    to: str
    subject: Optional[str] = None
    message: Optional[str] = None
    relance: bool = False   # late order: ask when the rest will arrive


class DateLivraison(BaseModel):
    date_livraison_prevue: Optional[date] = None


router = APIRouter(prefix="/api/achats/bc", tags=["achats-bc"])

# SNAPSHOT POLICY: For BC linked to DA+OF, use OF completion snapshot for product context
# This maintains consistency between production (OF) and procurement (DA/BC/BR) snapshots


def _migrate_bc(db):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


@router.get("", dependencies=[Depends(require_roles_decorator(PURCHASE_LIST_ROLES))])
def list_bc(response: Response = None, limit: Optional[int] = limit_param(), offset: int = offset_param(),
            db=Depends(get_db)):
    _migrate_bc(db)
    bcs = serialize(paged_query(db, """
        SELECT bc.*, bc.numero AS bc_numero, da.numero da_numero
        FROM bons_commande bc
        LEFT JOIN demandes_achat da ON bc.da_id = da.id
        ORDER BY bc.created_at DESC, bc.id DESC
    """, [], limit, offset, response))

    if not bcs:
        return bcs

    # ── Batch-fetch all lignes in ONE query (eliminates N+1) ──
    bc_ids = [bc["id"] for bc in bcs]
    placeholders = ",".join(["%s"] * len(bc_ids))
    all_lignes = serialize(q(db, f"""
        SELECT bcl.*, m.nom materiau_nom
        FROM bc_lignes bcl
        LEFT JOIN materiaux m ON bcl.materiau_id = m.id
        WHERE bcl.bc_id IN ({placeholders})
        ORDER BY bcl.bc_id, bcl.id
    """, bc_ids))

    lignes_by_bc: dict = {}
    for ligne in all_lignes:
        lignes_by_bc.setdefault(ligne["bc_id"], []).append(ligne)

    for bc in bcs:
        bc["lignes"] = lignes_by_bc.get(bc["id"], [])
        # Note: Prices are entered manually in BR, not calculated from BC
        # BCs show quantities only; pricing happens at reception (BR)
        bc["montant_ht"] = None
        bc["montant_tva"] = None
        bc["montant_ttc"] = None

    return bcs


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@log_database_operation(action="CREATE", entity_type="BC")
@atomic
def create_bc(data: BCCreate, db=Depends(get_db), user: dict = Depends(get_current_user), request: Request = None):
    year = datetime.now().year
    if data.da_id:
        from routes.achats.da import check_da_commandable
        check_da_commandable(db, user, data.da_id, data.lignes)
    
    # ── Look up fournisseur ID from supplier name ──
    fournisseur = q(db, "SELECT id FROM fournisseurs WHERE nom=%s", (data.fournisseur,), fetch_one=True)
    if not fournisseur:
        raise HTTPException(400, f"Fournisseur '{data.fournisseur}' non trouvé")
    fournisseur_id = fournisseur["id"]
    
    tmp = temp_numero("BC", db)
    bc_row = q(db, """
        INSERT INTO bons_commande (numero, fournisseur_id, fournisseur, da_id, notes, date_livraison_prevue)
        VALUES (%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (tmp, fournisseur_id, data.fournisseur, data.da_id, data.notes, data.date_livraison_prevue), fetch_one=True)
    bc_id = bc_row["id"] if bc_row else None
    if not bc_id:
        raise ValueError("Failed to create BC record")
    numero = finalize_number(db, "bons_commande", "numero", bc_id, "BC", year)

    for l in data.lignes:
        exe(db, """
            INSERT INTO bc_lignes (bc_id, materiau_id, description, quantite, unite)
            VALUES (%s,%s,%s,%s,%s)
        """, (bc_id, l.materiau_id, l.description, l.quantite, l.unite))
        # Note: Prices are entered manually in BR (Bon de Réception), not in BC

    if data.da_id:
        exe(db, "UPDATE demandes_achat SET statut='ORDERED' WHERE id=%s", (data.da_id,))

    log_activity(db, "CREATE", "BC", bc_id, numero,
                 user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 new_value=data.dict(), changes_summary=f"BC {numero} créé")

    return {"id": bc_id, "bc_numero": numero, "message": "BC créé"}


@router.get("/{bc_id}", dependencies=[Depends(require_roles_decorator(PURCHASE_DOC_ROLES))])
def get_bc(bc_id: int, db=Depends(get_db)):
    bc = q(db, "SELECT bc.*, f.email fournisseur_email FROM bons_commande bc "
               "LEFT JOIN fournisseurs f ON f.id = bc.fournisseur_id WHERE bc.id=%s", (bc_id,), fetch_one=True)
    if not bc:
        raise HTTPException(404, "BC non trouvé")
    bc = serialize(bc)
    bc["lignes"] = serialize(q(db, """
        SELECT bcl.*, m.nom materiau_nom
        FROM bc_lignes bcl LEFT JOIN materiaux m ON bcl.materiau_id = m.id
        WHERE bcl.bc_id = %s
    """, (bc_id,)))
    return bc



@router.put("/{bc_id}/statut", dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@log_status_transition(entity_type="BC")
@atomic
def update_bc_statut(bc_id: int, statut: str, db=Depends(get_db), request: Request = None):
    # Valid statuses: DRAFT → ENVOYE → RECU/RECU_PARTIEL OR ANNULE
    valid = ("DRAFT", "ENVOYE", "RECU", "RECU_PARTIEL", "ANNULE")
    if statut not in valid:
        raise HTTPException(400, f"Statut invalide. Valeurs: {', '.join(valid)}")
    
    bc = lock_bc(db, bc_id)   # a double click must not create two receipts
    if not bc:
        raise HTTPException(404, "BC non trouvé")
    check_version(db, "bons_commande", bc_id, request)
    
    current_statut = bc["statut"]
    
    # ── Lock BC: Cannot transition from RECU/RECU_PARTIEL ──
    if current_statut in ("RECU", "RECU_PARTIEL"):
        raise HTTPException(400, f"BC déjà reçu (statut: {current_statut}). Impossible de modifier le statut.")
    
    # ── Validate status transitions ──
    valid_transitions = {
        "DRAFT": ("ENVOYE", "ANNULE"),  # From DRAFT can go to ENVOYE or ANNULE
        "ENVOYE": ("ANNULE",),  # From ENVOYE can only be cancelled (BR will handle RECU transition)
        "ANNULE": (),  # Cancelled cannot transition
    }
    
    if current_statut not in valid_transitions or statut not in valid_transitions[current_statut]:
        raise HTTPException(400, f"Transition invalide: {current_statut} → {statut}")
    
    # ── If transitioning DRAFT → ENVOYE: Auto-create BR only if none exists ──
    if current_statut == "DRAFT" and statut == "ENVOYE":
        try:
            # Check if BR already exists for this BC (created by DA confirmation)
            existing_br = q(db, f"SELECT id FROM bons_reception br WHERE br.bc_id=%s AND {BR_ACTIF} LIMIT 1", (bc_id,), fetch_one=True)
            
            if not existing_br:
                # BR doesn't exist yet, create it
                year = datetime.now().year
                
                # Get all BC lignes (materials)
                bc_lignes = q(db, "SELECT id, quantite, prix_unitaire FROM bc_lignes WHERE bc_id=%s", (bc_id,))
                if not bc_lignes:
                    raise HTTPException(400, "BC n'a pas de lignes (matériaux)")
                
                # Create ONE BR for all materials (not one per material)
                tmp_br = temp_numero("BR", db)
                br_row = q(db, """
                    INSERT INTO bons_reception (numero, bc_id, date_reception, statut, notes)
                    VALUES (%s, %s, NULL, 'EN_ATTENTE', %s)
                    RETURNING id
                """, (tmp_br, bc_id, f"Réception en attente pour BC {bc.get('numero', '—')}"), fetch_one=True)
                
                br_id = br_row["id"] if br_row else None
                if not br_id:
                    raise ValueError("Failed to create BR record")
                
                br_numero = finalize_number(db, "bons_reception", "numero", br_id, "BR", year)
                logger.info(f"Auto-created BR {br_numero} for BC {bc['numero']}")
                
                # Create BR lines for each material
                for bc_ligne in bc_lignes:
                    # The agreed price (e.g. from a price request) is proposed at reception
                    exe(db, """
                        INSERT INTO br_lignes (br_id, bc_ligne_id, quantite_commandee, quantite_recue,
                                               prix_unitaire, prix_unitaire_snapshot)
                        VALUES (%s, %s, %s, 0, %s, %s)
                    """, (br_id, bc_ligne["id"], bc_ligne["quantite"],
                          bc_ligne.get("prix_unitaire"), bc_ligne.get("prix_unitaire")))
                
                log_activity(db, "CREATE", "BR", br_id, br_numero,
                            None, "Auto-created",
                            new_value={"statut": "EN_ATTENTE"},
                            changes_summary=f"BR {br_numero} créé automatiquement lors du changement BC {bc['numero']} → ENVOYE")
            else:
                logger.info(f"BR already exists for BC {bc['numero']}, skipping auto-creation")
        
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Failed to auto-create BR for BC {bc_id}: {e}")
            raise HTTPException(500, f"Erreur lors de la création automatique du BR: {str(e)}")
    
    exe(db, "UPDATE bons_commande SET statut=%s WHERE id=%s", (statut, bc_id))
    return {"message": f"BC statut mis à jour → {statut}", "br_created": current_statut == "DRAFT" and statut == "ENVOYE"}

@router.put("/{bc_id}", dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@log_with_data(action="UPDATE", entity_type="BC", entity_id_param="bc_id")
@atomic
def update_bc(bc_id: int, data: dict, db=Depends(get_db), request: Request = None):
    bc = q(db, "SELECT statut FROM bons_commande WHERE id=%s", (bc_id,), fetch_one=True)
    if not bc:
        raise HTTPException(404, "BC non trouvé")
    check_version(db, "bons_commande", bc_id, request)
    
    # ── Lock BC: Cannot edit if ANY linked BR has received items (RECU or RECU_PARTIEL) ──
    received_br = q(db, """
        SELECT id FROM bons_reception 
        WHERE bc_id=%s AND statut IN ('RECU', 'RECU_PARTIEL')
        LIMIT 1
    """, (bc_id,), fetch_one=True)
    
    if received_br:
        raise HTTPException(400, f"BC verrouillé: items ont été reçus. Impossible de modifier.")
    
    allowed = {"fournisseur", "notes", "statut", "date_livraison_prevue"}  # Allow statut but validate it
    fields, params = [], []
    
    # Handle status separately if provided
    new_statut = data.get("statut")
    if new_statut:
        # Only allow DRAFT, ENVOYE, ANNULE to be manually set
        # RECU and RECU_PARTIEL are set automatically by BR confirmation
        allowed_manual_statuts = ("DRAFT", "ENVOYE", "ANNULE")
        if new_statut not in allowed_manual_statuts:
            raise HTTPException(400, f"Statut '{new_statut}' ne peut pas être défini manuellement. "
                              f"Valeurs autorisées: {', '.join(allowed_manual_statuts)}")

    # Add other allowed fields
    for k, v in data.items():
        if k != "statut" and k in allowed:
            fields.append(f"{k}=%s")
            params.append(v)
    
    if not fields and not new_statut:
        raise HTTPException(400, "Aucun champ valide à mettre à jour")
    
    if fields:
        params.append(bc_id)
        exe(db, f"UPDATE bons_commande SET {','.join(fields)} WHERE id=%s", params)
    # A new status follows the rules of the status button (allowed changes, receipt prepared when sent).
    # The version was checked above: the update just made must not count as someone else's change.
    if new_statut and new_statut != bc["statut"]:
        return update_bc_statut(bc_id, new_statut, db, None)
    return {"message": "BC mis à jour"}


def _build_bc_pdf(bc: dict, cfg: dict) -> bytes:
    S_NOM   = cfg.get("societe_nom",       "SOFEM")
    S_TAG   = cfg.get("societe_tagline",   "Partenaire des Briqueteries")
    S_ADDR  = cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM")
    S_VILLE = cfg.get("societe_ville",     "Sfax")
    S_TEL   = cfg.get("societe_telephone", "+216 74 469 181")
    S_WEB   = cfg.get("societe_website",   "sofem-tn.com")
    S_MF    = company_ids(cfg)
    PDF_PIED = cfg.get("pdf_pied_custom",  "")



    W, H = A4
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    RED   = colors.HexColor("#D42B2B")
    DARK  = colors.HexColor("#111")
    GRAY  = colors.HexColor("#6B7280")
    LIGHT = colors.HexColor("#F9FAFB")
    WHITE = colors.white
    BORDER = colors.HexColor("#E5E7EB")
    now = datetime.now().strftime("%d/%m/%Y")

    # Header
    c.setFillColor(LIGHT); c.rect(0, H-50*2.835, W, 50*2.835, fill=1, stroke=0)
    c.setFillColor(RED);  c.rect(0, H-52*2.835, W, 2*2.835, fill=1, stroke=0)
    
    # Logo with proper sizing
    import os as _os
    _logo_path = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "..", "..", "frontend", "images", "sofem-logo.png")
    if _os.path.exists(_logo_path):
        c.drawImage(_IR(_logo_path), 14*2.835, H-42*2.835, 28*2.835, 28*2.835, preserveAspectRatio=True, mask='auto')
    else:
        c.setFillColor(RED);  c.roundRect(15*2.835, H-42*2.835, 28*2.835, 28*2.835, 4, fill=1, stroke=0)
        c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 22); c.drawCentredString(29*2.835, H-28*2.835, "S")
    
    # Company info (left side)
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 18); c.drawString(48*2.835, H-22*2.835, S_NOM)
    c.setFillColor(RED);   c.setFont("Helvetica-Bold", 8);       c.drawString(48*2.835, H-28*2.835, S_TAG)
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 7)
    c.drawString(48*2.835, H-32*2.835, f"{S_ADDR}")
    c.drawString(48*2.835, H-36*2.835, f"{S_VILLE} · {S_TEL}")
    
    # Title and details (right side) - better spacing
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 20); c.drawRightString(W-10*2.835, H-20*2.835, "BON DE COMMANDE")
    c.setFillColor(RED);   c.setFont("Helvetica-Bold", 14); c.drawRightString(W-10*2.835, H-28*2.835, bc["bc_numero"])
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 7.5)
    c.drawRightString(W-10*2.835, H-34*2.835, f"Date: {now}")

    y = H - 65*mm
    # Supplier section
    c.setFillColor(LIGHT); c.rect(0, y-24*mm, W, 24*mm, fill=1, stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.5); c.line(0, y, W, y); c.line(0, y-24*mm, W, y-24*mm)
    
    c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 8);  c.drawString(15*mm, y-4*mm, "FOURNISSEUR")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 12); c.drawString(15*mm, y-10*mm, str(bc.get("fournisseur", "—"))[:50])
    c.setFillColor(GRAY); c.setFont("Helvetica", 7.5);     c.drawString(15*mm, y-15*mm, f"DA réf: {bc.get('da_numero', '—')}")
    
    c.setFillColor(GRAY); c.setFont("Helvetica", 7.5);     c.drawRightString(W-15*mm, y-15*mm, f"Créé: {now}")

    y_cur = y - 28*mm
    # Table header
    cols = [15*mm, 120*mm, 155*mm]
    c.setFillColor(DARK); c.rect(15*mm, y_cur-7*mm, W-30*mm, 9*mm, fill=1, stroke=0)
    for i, h in enumerate(["DÉSIGNATION", "QTÉ", "UNITÉ"]):
        c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 7); c.drawString(cols[i]+2*mm, y_cur-3*mm, h)
    y_cur -= 6*mm
    for idx, l in enumerate(bc["lignes"]):
        rh = 8*mm; y_cur -= rh
        if idx % 2 == 0:
            c.setFillColor(LIGHT); c.rect(15*mm, y_cur, W-30*mm, rh, fill=1, stroke=0)
        qty = float(l.get("quantite") or 0)
        c.setFillColor(DARK); c.setFont("Helvetica", 8)
        c.drawString(cols[0]+2*mm, y_cur+2.5*mm, str(l.get("description") or "")[:35])
        c.drawString(cols[1]+2*mm, y_cur+2.5*mm, str(qty))
        c.drawString(cols[2]+2*mm, y_cur+2.5*mm, str(l.get("unite") or ""))
        c.setStrokeColor(BORDER); c.setLineWidth(0.3); c.line(15*mm, y_cur, W-15*mm, y_cur)

    y_sig = y_cur - 16*mm
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.roundRect(W-75*mm, y_sig-22*mm, 60*mm, 22*mm, 3, fill=0, stroke=1)
    c.setFillColor(GRAY); c.setFont("Helvetica", 8)
    c.drawCentredString(W-45*mm, y_sig-6*mm, "Signature & Cachet")
    c.line(W-70*mm, y_sig-18*mm, W-20*mm, y_sig-18*mm)

    c.setFillColor(DARK); c.rect(0, 0, W, 14*2.835, fill=1, stroke=0)
    c.setFillColor(RED);  c.rect(0, 14*2.835, W, 0.8*2.835, fill=1, stroke=0)
    c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 7)
    c.drawString(15*2.835, 9*2.835, f"{S_NOM} · {S_TAG}")
    c.setFillColor(colors.HexColor("#9CA3AF")); c.setFont("Helvetica", 7)
    c.drawString(15*2.835, 5*2.835, f"{S_ADDR} · {S_VILLE} · {S_WEB} · MF: {S_MF}")
    c.drawRightString(W-15*2.835, 9*2.835, f"{bc['bc_numero']} · {now}")
    c.drawRightString(W-15*2.835, 5*2.835, PDF_PIED)

    c.save(); buf.seek(0)
    return buf.read()


def _get_bc_for_pdf(bc_id: int, db):
    bc = q(db, """
        SELECT bc.*, bc.numero AS bc_numero, da.numero da_numero, da.of_id,
               f.email fournisseur_email
        FROM bons_commande bc
        LEFT JOIN demandes_achat da ON bc.da_id = da.id
        LEFT JOIN fournisseurs f ON f.id = bc.fournisseur_id
        WHERE bc.id = %s
    """, (bc_id,), fetch_one=True)
    if not bc:
        raise HTTPException(404, "BC non trouve")
    bc = serialize(bc)
    of_snapshot = None
    if bc.get("of_id"):
        of_snapshot = get_of_completed(db, bc["of_id"])
    lignes = serialize(q(db, """
        SELECT bcl.*, m.nom materiau_nom, m.code materiau_code
        FROM bc_lignes bcl LEFT JOIN materiaux m ON bcl.materiau_id = m.id
        WHERE bcl.bc_id = %s ORDER BY bcl.id
    """, (bc_id,)))
    bc["lignes"] = lignes if isinstance(lignes, list) else ([lignes] if lignes else [])
    if of_snapshot and bc.get("lignes"):
        for ligne in bc["lignes"]:
            if not ligne.get("materiau_nom") or ligne.get("materiau_nom") == "—":
                ligne["materiau_nom"] = of_snapshot.get("produit_nom", ligne.get("materiau_nom"))
    return bc


@router.get("/{bc_id}/pdf")
def print_bc(bc_id: int, user=Depends(require_pdf_roles(PURCHASE_DOC_ROLES)), db=Depends(get_db)):
    bc  = _get_bc_for_pdf(bc_id, db)
    cfg = get_all_settings(db)
    pdf = _build_bc_pdf(bc, cfg)
    return StreamingResponse(
        io.BytesIO(pdf), media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="BC_{bc["bc_numero"]}.pdf"'},
    )


def _relance_text(db, bc_id, bc, fname, cfg) -> str:
    reste = q(db, f"""
        SELECT * FROM (
            SELECT l.id, l.description, l.unite, l.quantite - COALESCE((SELECT SUM(brl.quantite_recue) FROM br_lignes brl
                       JOIN bons_reception br ON br.id = brl.br_id
                       WHERE brl.bc_ligne_id = l.id AND {BR_EN_STOCK}), 0) AS reste
            FROM bc_lignes l WHERE l.bc_id = %s) x
        WHERE reste > 0 ORDER BY id""", (bc_id,)) or []
    prevue = bc.get("date_livraison_prevue")
    quand = f", dont la livraison était prévue le {str(prevue)[8:10]}/{str(prevue)[5:7]}/{str(prevue)[:4]}" if prevue else ""
    lignes = "\n".join(f"- {l['description']} : {float(l['reste']):g} {l['unite'] or ''}".rstrip() for l in reste)
    return (f"Bonjour,\n\nSauf erreur de notre part, nous n'avons pas encore reçu la totalité du Bon de Commande {fname}{quand}.\n\n"
            + (f"Reste à livrer :\n{lignes}\n\n" if lignes else "")
            + f"Merci de nous confirmer la date de livraison.\n\nCordialement,\n{cfg.get('societe_nom','SOFEM')}")


@router.put("/{bc_id}/livraison", dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@atomic
def set_date_livraison(bc_id: int, data: DateLivraison, db=Depends(get_db), user: dict = Depends(get_current_user), request: Request = None):
    """New delivery date promised by the supplier, also for the rest of a partly received order."""
    bc = lock_bc(db, bc_id)
    if not bc:
        raise HTTPException(404, "BC non trouvé")
    check_version(db, "bons_commande", bc_id, request)
    if bc["statut"] not in ("DRAFT", "ENVOYE", "RECU_PARTIEL"):
        raise HTTPException(409, "Commande reçue ou annulée : la date de livraison ne change plus")
    old, new = bc.get("date_livraison_prevue"), data.date_livraison_prevue
    if new and bc.get("date_commande") and str(new) < str(bc["date_commande"])[:10]:
        raise HTTPException(400, "La livraison est avant la date de commande")
    exe(db, "UPDATE bons_commande SET date_livraison_prevue=%s WHERE id=%s", (new, bc_id))
    log_activity(db, "UPDATE", "BC", bc_id, bc["numero"], user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 changes_summary=f"BC {bc['numero']} : livraison prévue {old or '—'} → {new or '—'}")
    return {"id": bc_id, "date_livraison_prevue": new}


@router.post("/{bc_id}/email", dependencies=[Depends(require_roles_decorator(PURCHASE_DOC_ROLES))])
def email_bc(bc_id: int, data: EmailRequest, db=Depends(get_db)):
    bc  = _get_bc_for_pdf(bc_id, db)
    cfg = get_all_settings(db)
    pdf = _build_bc_pdf(bc, cfg)
    fname   = bc.get("bc_numero", f"BC-{bc_id}")
    subject = data.subject or f"Bon de Commande {fname} — {cfg.get('societe_nom','SOFEM')}"
    if data.relance:
        if bc.get("statut") not in ("ENVOYE", "RECU_PARTIEL"):
            raise HTTPException(409, "Seule une commande envoyée et non reçue se relance")
        subject = data.subject or f"Relance : Bon de Commande {fname} — {cfg.get('societe_nom','SOFEM')}"
    body    = data.message or (_relance_text(db, bc_id, bc, fname, cfg) if data.relance else
        f"Veuillez trouver ci-joint le Bon de Commande {fname}.\n\n"
        f"Fournisseur: {bc.get('fournisseur','—')}\n"
        f"Reference DA: {bc.get('da_numero','—')}\n\n"
        f"Cordialement,\n{cfg.get('societe_nom','SOFEM')}"
    )
    try:
        # Queued: sent by the background worker and retried if the mail server is down (failures: Admin > jobs).
        enqueue_email(
            db, to=data.to, subject=subject, body=body,
            pdf_bytes=pdf, filename=f"BC_{fname}.pdf",
            from_name=cfg.get("societe_nom", "SOFEM"),
        )
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "to": data.to, "queued": True}


@router.put("/{bc_id}/cancel", dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
@log_delete(entity_type="BC")
@atomic
def cancel_bc(
        bc_id: int,
        data: CancelRequest,
        user=Depends(get_current_user),
        db=Depends(get_db),
        request: Request = None
):
    """
    ISO 9001 — Cancel a BC with mandatory reason.
    CASCADE: Canceling BC also cancels linked BR automatically.
    RECU BCs cannot be cancelled (goods already received).
    When BC is cancelled, the DAs it answered are open again (PENDING).
    
    Cascade Rules:
      1. BC CANCELLED → All linked BRs → ANNULE (unless already COMPLET)
      2. BC CANCELLED → its DAs → PENDING, to be approved (ordered) again
    """
    bc = lock_bc(db, bc_id)
    if not bc:
        raise HTTPException(404, "BC introuvable")
    if bc["statut"] in ("CANCELLED", "ANNULE"):
        raise HTTPException(400, "BC déjà annulé")
    
    # ── Goods already in stock: the order cannot be undone ──
    received_br = q(db, f"SELECT br.id FROM bons_reception br WHERE br.bc_id=%s AND {BR_EN_STOCK} LIMIT 1",
                    (bc_id,), fetch_one=True)

    if received_br or bc["statut"] in ("RECU", "RECU_PARTIEL"):
        raise HTTPException(400,
                            "Un BC avec items reçus ne peut pas être annulé. "
                            "Effectuer un ajustement de stock si nécessaire.")

    user_id = user.get("id")
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip()

    warnings = []

    # Warn if already sent to supplier
    if bc["statut"] == "ENVOYE":
        warnings.append(
            f"⚠ Ce BC était déjà envoyé au fournisseur {bc.get('fournisseur', '')} — "
            f"contacter le fournisseur pour annuler la commande physiquement"
        )

    numero = cancel_keeping_notes(db, "bons_commande", bc_id, data.reason)
    # A cancelled BC is ANNULE (the BC status list, the UI and the BR cascade all use it);
    # cancel_document writes the generic CANCELLED.
    exe(db, "UPDATE bons_commande SET statut='ANNULE', cancel_reason=%s, cancelled_by=%s, cancelled_at=NOW() WHERE id=%s",
        (data.reason[:500], user_id, bc_id))

    # CASCADE: Also cancel associated BR (Bon de Réception) if not yet received
    brs = q(db, f"""
        SELECT br.id, br.numero AS br_numero, br.statut FROM bons_reception br
        WHERE br.bc_id = %s AND {BR_EN_ATTENTE}
    """, (bc_id,))
    
    for br in brs:
        exe(db, """
            UPDATE bons_reception
            SET statut='ANNULE'
            WHERE id=%s
        """, (br["id"],))
        
        log_activity(db, "CANCEL", "BR", br["id"], br["br_numero"],
                     user_id, user_nom,
                     reason=f"BC {numero} annulé — {data.reason}",
                     changes_summary=f"BR {br['br_numero']} annulée — cascade BC annulation")

    # The need is still there: the requests are open again, to be approved (ordered) once more
    for da_id in das_du_bc(db, bc_id):
        da = q(db, "SELECT numero, statut FROM demandes_achat WHERE id=%s", (da_id,), fetch_one=True)
        if da["statut"] in ("ORDERED", "APPROVED"):
            set_da_statut(db, da_id, "PENDING")
            log_activity(
                db, "UPDATE", "DA", da_id, da["numero"],
                user_id, user_nom,
                old_value={"statut": da["statut"]},
                new_value={"statut": "PENDING"},
                changes_summary=f"DA {da['numero']} à approuver de nouveau suite à annulation BC {numero}"
            )

    msg = f"BC {numero} annulé"
    if warnings:
        msg += f" · {len(warnings)} avertissement(s)"

    return {"message": msg, "numero": numero, "warnings": warnings}


@router.post("/preview/pdf", dependencies=[Depends(require_roles_decorator(PURCHASING_ROLES))])
def preview_bc_pdf(data: BCCreate, request: Request, db=Depends(get_db), user: dict = Depends(get_current_user)):
    """The purchase order being typed, rendered as it will print. Nothing is saved."""
    raw_create = getattr(create_bc, "__wrapped__", create_bc)   # skip the audit decorator

    def run():
        r = raw_create(data, db=db, user=user, request=request)
        exe(db, "UPDATE bons_commande SET numero=%s WHERE id=%s", ("APERÇU", r["id"]))
        bc = _get_bc_for_pdf(r["id"], db)
        pdf = _build_bc_pdf(bc, get_all_settings(db))
        return StreamingResponse(io.BytesIO(pdf), media_type="application/pdf",
                                 headers={"Content-Disposition": 'inline; filename="apercu-bc.pdf"'})
    return preview_rollback(db, run)
