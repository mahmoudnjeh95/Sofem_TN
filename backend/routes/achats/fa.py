"""SOFEM MES v6.0 — Factures Achat"""

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse, Response
from database import get_db, q, exe, serialize, temp_numero, finalize_number, log_activity, atomic
from safe_files import validate_upload, safe_file_response, clean_filename
from auth import require_any_role, require_manager_or_admin, get_current_user, get_pdf_user, require_roles_decorator, require_pdf_roles
from routes.achats.roles import (PURCHASING_ROLES, PURCHASE_LIST_ROLES, PURCHASE_DOC_ROLES, DA_CREATE_ROLES,
                                  DA_EDIT_ROLES, DA_APPROVE_ROLES, SUPPLIER_INVOICE_ROLES, SUPPLIER_INVOICE_FILE_ROLES)
from models import FACreate, FournisseurFileCreate
from activity_logger import log_database_operation, log_status_transition
from datetime import datetime
from routes.settings import get_all_settings, company_ids
import logging
import base64
import io
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/achats/fa", tags=["achats-fa"])

# SNAPSHOT POLICY: FA (Facture d'Achat) uses frozen prices from fa_lignes.prix_unitaire_snapshot
# Prices are frozen at BR (Bon de Réception) time, ensuring immutable historical invoicing


@router.get("/{fa_id}", dependencies=[Depends(require_roles_decorator(PURCHASE_DOC_ROLES))])
def get_fa_detail(fa_id: int, db=Depends(get_db)):
    """Get FA details with frozen prices from fa_lignes (backfill for legacy FAs)."""
    fa = q(db, """
        SELECT fa.*, bc.numero AS bc_numero,
               COALESCE(fa.fournisseur, bc.fournisseur) AS fournisseur
        FROM factures_achat fa
        LEFT JOIN bons_commande bc ON fa.bc_id = bc.id
        WHERE fa.id = %s
    """, (fa_id,), fetch_one=True)
    if not fa:
        raise HTTPException(404, "FA non trouvée")
    
    fa = serialize(fa)
    
    # Backfill fa_lignes for legacy FAs (created before frozen pricing)
    existing_lignes = q(db, "SELECT id FROM fa_lignes WHERE fa_id=%s LIMIT 1", (fa_id,), fetch_one=True)
    if not existing_lignes:
        # No fa_lignes yet - backfill from BR and BC data
        lignes_data = q(db, """
            SELECT bcl.id, bcl.quantite, bcl.description, bcl.unite,
                   COALESCE(brl.prix_unitaire_snapshot, brl.prix_unitaire, bcl.prix_unitaire, 0) as prix_snapshot
            FROM bc_lignes bcl
            LEFT JOIN br_lignes brl ON brl.bc_ligne_id = bcl.id
            WHERE bcl.bc_id = (SELECT bc_id FROM factures_achat WHERE id=%s LIMIT 1)
        """, (fa_id,))
        
        for l in lignes_data:
            try:
                price_snapshot = float(l.get("prix_snapshot") or 0)
                amount = float(l.get("quantite") or 0) * price_snapshot
                exe(db, """
                    INSERT INTO fa_lignes 
                    (fa_id, bc_ligne_id, description, quantite, unite, prix_unitaire_snapshot, montant)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (fa_id, bc_ligne_id) DO NOTHING
                """, (fa_id, l["id"], l.get("description", ""), 
                      l.get("quantite", 0), l.get("unite", "pcs"), 
                      price_snapshot, amount))
            except (ValueError, TypeError):
                pass  # Skip lines with invalid amounts
    
    # Get frozen price lines
    lignes = serialize(q(db, """
        SELECT * FROM fa_lignes WHERE fa_id = %s ORDER BY id
    """, (fa_id,)))
    
    # Recalculate totals from frozen lignes to ensure consistency
    try:
        ht_total = sum(float(l.get("montant") or 0) for l in lignes)
        tva_rate = float(get_all_settings(db).get("tva_rate", 19))
        tva_total = round(ht_total * tva_rate / 100, 3)
        ttc_total = round(ht_total + tva_total, 3)
    except (ValueError, TypeError):
        ht_total = tva_total = ttc_total = 0
    
    # Update FA totals from frozen prices
    if abs(float(fa.get("montant_ht") or 0) - ht_total) > 0.01:
        exe(db, "UPDATE factures_achat SET montant_ht=%s, tva=%s, montant_ttc=%s WHERE id=%s",
            (ht_total, tva_total, ttc_total, fa_id))
        fa["montant_ht"] = ht_total
        fa["tva"] = tva_total
        fa["montant_ttc"] = ttc_total
    
    fa["lignes"] = lignes
    return fa


_QTY_TOL = 0.0005
_PRICE_TOL = 0.0005


def match_line(l):
    """Three-way match verdict of one invoice line against its PO line and what was received.

    ``SANS_BC`` : the line is not tied to any PO line; ``QTE`` : billed quantity differs from the
    received quantity; ``PRIX`` : billed unit price differs from the ordered price; both -> ``QTE_PRIX``.
    """
    if l.get("qte_commandee") is None:
        return "SANS_BC"
    qty_bad = abs((l.get("qte_facturee") or 0) - (l.get("qte_recue") or 0)) > _QTY_TOL
    price_ref = l.get("prix_commande")
    price_bad = price_ref is not None and abs((l.get("prix_facture") or 0) - price_ref) > _PRICE_TOL
    if qty_bad and price_bad:
        return "QTE_PRIX"
    return "QTE" if qty_bad else ("PRIX" if price_bad else "OK")


@router.get("/{fa_id}/rapprochement", dependencies=[Depends(require_roles_decorator(PURCHASE_DOC_ROLES))])
def fa_rapprochement(fa_id: int, db=Depends(get_db)):
    """Three-way match (PO / goods receipt / supplier invoice), line by line, with the differences flagged."""
    fa = q(db, "SELECT id, bc_id FROM factures_achat WHERE id=%s", (fa_id,), fetch_one=True)
    if not fa:
        raise HTTPException(404, "FA non trouvée")
    rows = q(db, """
        SELECT fl.id AS fa_ligne_id, fl.description, fl.quantite AS qte_facturee,
               fl.prix_unitaire_snapshot AS prix_facture,
               bcl.id AS bc_ligne_id, bcl.quantite AS qte_commandee, bcl.prix_unitaire AS prix_commande,
               (SELECT COALESCE(SUM(COALESCE(brl.quantite_recue, brl.quantite_recu, 0)), 0)
                  FROM br_lignes brl JOIN bons_reception br ON br.id = brl.br_id
                 WHERE brl.bc_ligne_id = bcl.id AND br.posted_to_stock IS TRUE) AS qte_recue
        FROM fa_lignes fl
        LEFT JOIN bc_lignes bcl ON bcl.id = COALESCE(
            fl.bc_ligne_id, (SELECT b.bc_ligne_id FROM br_lignes b WHERE b.id = fl.br_ligne_id))
        WHERE fl.fa_id = %s ORDER BY fl.id
    """, (fa_id,)) or []
    out = []
    for r in rows:
        l = {k: (float(v) if k.startswith(("qte_", "prix_")) and v is not None else v) for k, v in dict(r).items()}
        l["statut"] = match_line(l)
        out.append(l)
    return {"lignes": out, "ok": all(l["statut"] == "OK" for l in out), "nb_ecarts": sum(1 for l in out if l["statut"] != "OK")}


def _add_retenue_suggestions(db, fas):
    """Withholding (RS) the payment form proposes per open invoice: nature and rate of the
    supplier, base = TTC without the stamp duty, threshold for purchases; nothing once done."""
    from fiscal import D, r3, NATURES_RETENUE
    from routes.achats_finance import nature_retenue, retenue_fournisseur_taux, retenue_seuil_applicable
    if not fas:
        return
    cfg = get_all_settings(db)
    ids = sorted({f["fournisseur_id"] for f in fas if f.get("fournisseur_id")})
    sups = {r["id"]: r for r in (q(db, "SELECT * FROM fournisseurs WHERE id = ANY(%s)", (ids,)) or [])} if ids else {}
    done = {r["fa_id"] for r in (q(db, """SELECT l.fa_id FROM paiement_fournisseur_lignes l
                                        JOIN paiements_fournisseurs p ON p.id = l.paiement_id
                                        WHERE l.methode='RETENUE' AND p.statut='VALIDE'""") or [])}
    for fa in fas:
        fa["retenue_faite"] = fa["id"] in done
        fa["retenue_suggeree"] = None
        sup = sups.get(fa.get("fournisseur_id"))
        if not sup or fa["retenue_faite"]:
            continue
        nature = nature_retenue(sup)
        if nature == "AUCUNE" or not retenue_seuil_applicable(cfg, nature, fa.get("montant_ttc") or 0):
            continue
        taux = retenue_fournisseur_taux(cfg, sup, nature)
        base = D(fa.get("montant_ttc") or 0) - D(fa.get("timbre") or 0)
        if taux > 0 and base > 0:
            # pre-ticked when the supplier record says we withhold on it
            fa["retenue_suggeree"] = {"nature": nature, "libelle": NATURES_RETENUE[nature][0],
                                      "coche": bool(sup.get("soumis_retenue")),
                                      "taux": float(taux), "base": float(r3(base)), "montant": float(r3(base * taux / 100))}


@router.get("", dependencies=[Depends(require_roles_decorator(PURCHASE_DOC_ROLES))])
def list_fa(db=Depends(get_db)):
    try:
        fas = serialize(q(db, """
            SELECT fa.*, fa.numero AS fa_numero, bc.numero AS bc_numero,
                   COALESCE(fa.fournisseur, bc.fournisseur) AS fournisseur,
                   (SELECT COUNT(*) FROM fa_files ff WHERE ff.fa_id = fa.id) AS nb_fichiers
            FROM factures_achat fa
            LEFT JOIN bons_commande bc ON fa.bc_id = bc.id
            ORDER BY fa.created_at DESC
        """))
        
        # Ensure each FA has frozen prices calculated
        for fa in fas:
            if fa.get("source") == "BR":
                fa["tva"] = fa.get("montant_tva")
                continue
            try:
                fa_id = fa["id"]
                # Get or create fa_lignes
                existing_lignes = q(db, "SELECT id FROM fa_lignes WHERE fa_id=%s LIMIT 1", (fa_id,), fetch_one=True)
                if not existing_lignes:
                    # Backfill from BR/BC data
                    lignes_data = q(db, """
                        SELECT bcl.id, bcl.quantite, bcl.description, bcl.unite,
                               COALESCE(brl.prix_unitaire_snapshot, brl.prix_unitaire, bcl.prix_unitaire, 0) as prix_snapshot
                        FROM bc_lignes bcl
                        LEFT JOIN br_lignes brl ON brl.bc_ligne_id = bcl.id
                        WHERE bcl.bc_id = %s
                    """, (fa["bc_id"],))
                    
                    for l in lignes_data:
                        try:
                            price_snapshot = float(l.get("prix_snapshot") or 0)
                            amount = float(l.get("quantite") or 0) * price_snapshot
                            exe(db, """
                                INSERT INTO fa_lignes 
                                (fa_id, bc_ligne_id, description, quantite, unite, prix_unitaire_snapshot, montant)
                                VALUES (%s, %s, %s, %s, %s, %s, %s)
                                ON CONFLICT (fa_id, bc_ligne_id) DO NOTHING
                            """, (fa_id, l.get("id"), l.get("description", ""), 
                                  float(l.get("quantite") or 0), l.get("unite", "pcs"), 
                                  price_snapshot, amount))
                        except (ValueError, TypeError, Exception) as e:
                            logger.warning(f"Failed to insert FA ligne for FA {fa_id}: {e}")
                            pass  # Skip invalid line items
                
                # Recalculate totals from frozen lignes
                lignes = q(db, "SELECT montant FROM fa_lignes WHERE fa_id=%s", (fa_id,))
                if lignes:
                    ht_total = sum(float(l.get("montant") or 0) for l in lignes)
                else:
                    ht_total = 0
                
                try:
                    tva_rate = float(get_all_settings(db).get("tva_rate", 19) or 19)
                except:
                    tva_rate = 19
                
                tva_total = round(ht_total * tva_rate / 100, 3)
                ttc_total = round(ht_total + tva_total, 3)
                
                fa["montant_ht"] = ht_total
                fa["tva"] = tva_total
                fa["montant_ttc"] = ttc_total
            except Exception as e:
                logger.warning(f"Error processing FA {fa.get('id')}: {e}")
                # Set defaults if calculation fails
                fa["montant_ht"] = 0
                fa["tva"] = 0
                fa["montant_ttc"] = 0
        _add_retenue_suggestions(db, fas)
        return fas
    except Exception as e:
        logger.error(f"Error in list_fa: {e}")
        # Return empty list on error to prevent 500
        return []


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(SUPPLIER_INVOICE_ROLES))])
@log_database_operation(action="CREATE", entity_type="FA")
@atomic
def create_fa(data: FACreate, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    TVA_RATE = float(get_all_settings(db).get("tva_rate", 19))
    year = datetime.now().year
    tmp = temp_numero("FA", db)
    
    # ── PURCHASE INVOICE (from BC) ────────────────────────
    if data.bc_id:
        bc = q(db, "SELECT id, montant_total, statut, fournisseur_id, fournisseur FROM bons_commande WHERE id=%s", (data.bc_id,), fetch_one=True)
        if not bc: raise HTTPException(404, "BC non trouvé")

        # ── 3-way match validation ────────────────────────
        # 1) Check BR exists and has received qty
        br_check = q(db, """
            SELECT br.id, br.statut,
                   SUM(brl.quantite_recue) AS total_recu
            FROM bons_reception br
            JOIN br_lignes brl ON brl.br_id = br.id
            WHERE br.bc_id = %s AND br.statut = 'COMPLET'
            GROUP BY br.id, br.statut
        """, (data.bc_id,))
        if not br_check:
            raise HTTPException(409, {
                "ok": False, "code": "NO_BR",
                "error": "Aucun BR confirmé pour ce BC — réception requise avant facturation"
            })

        # 2) FA amount must not exceed BC amount by more than 5%
        bc_amount = float(bc.get("montant_total") or 0)
        if bc_amount > 0 and data.montant_ttc:
            fa_amount = float(data.montant_ttc)
            variance = abs(fa_amount - bc_amount) / bc_amount * 100
            if variance > 5:
                raise HTTPException(409, {
                    "ok": False, "code": "AMOUNT_MISMATCH",
                    "error": f"Montant FA ({fa_amount:.2f} TND) dépasse BC ({bc_amount:.2f} TND) de {variance:.1f}% — vérifier avant de continuer",
                    "bc_amount": bc_amount, "fa_amount": fa_amount, "variance_pct": round(variance, 1)
                })

        # 3b) Receptions of this BC already invoiced (invoice from several BR)
        br_inv = q(db, """SELECT br.numero, fa.numero AS fa_numero FROM bons_reception br
                          JOIN factures_achat fa ON fa.id = br.fa_id
                          WHERE br.bc_id=%s AND COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE') LIMIT 1""",
                   (data.bc_id,), fetch_one=True)
        if br_inv:
            raise HTTPException(409, {"ok": False, "code": "BR_INVOICED",
                                      "error": f"{br_inv['numero']} est déjà sur la facture {br_inv['fa_numero']}"})

        # 3) Block duplicate FA for same BC
        existing_fa = q(db, "SELECT id, numero FROM factures_achat WHERE bc_id=%s AND statut != 'ANNULEE' LIMIT 1",
                        (data.bc_id,), fetch_one=True)
        if existing_fa:
            raise HTTPException(409, {
                "ok": False, "code": "DUPLICATE_FA",
                "error": f"FA déjà existante pour ce BC: {existing_fa['numero']}"
            })
        
        # Read prices from BR lignes (actual frozen prices at reception)
        lignes = q(db, """
            SELECT bcl.id, bcl.quantite, bcl.description, bcl.unite, 
                   COALESCE(brl.prix_unitaire_snapshot, brl.prix_unitaire, bcl.prix_unitaire, 0) as prix_snapshot
            FROM bc_lignes bcl
            LEFT JOIN br_lignes brl ON brl.bc_ligne_id = bcl.id
            WHERE bcl.bc_id=%s
        """, (data.bc_id,))
        
        try:
            ht  = sum(float(l.get("quantite") or 0)*float(l.get("prix_snapshot") or 0) for l in lignes)
            tva = round(ht*TVA_RATE/100, 3)
            ttc = round(ht+tva, 3)
        except (ValueError, TypeError):
            ht = tva = ttc = 0
        
        fa_row = q(db, """
            INSERT INTO factures_achat
              (numero,bc_id,fournisseur_id,fournisseur,date_facture,montant_ht,tva,montant_ttc,
               cost_locked_at,cost_locked_by,notes)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            RETURNING id
        """, (tmp, data.bc_id, bc.get("fournisseur_id"), data.fournisseur or bc.get("fournisseur"),
              data.date_facture, ht, tva, ttc, datetime.now(), user.get("id"), data.notes), fetch_one=True)
        fa_id = fa_row["id"] if fa_row else None
        if not fa_id:
            raise ValueError("Failed to create FA record")
        
        numero = finalize_number(db, "factures_achat", "numero", fa_id, "FA", year)
        # Due date from the supplier's payment terms (default 30 days)
        exe(db, """UPDATE factures_achat fa SET date_echeance = COALESCE(fa.date_facture, CURRENT_DATE)
                       + COALESCE((SELECT delai_paiement_jours FROM fournisseurs WHERE id = fa.fournisseur_id), 30)
                   WHERE fa.id=%s AND fa.date_echeance IS NULL""", (fa_id,))
        
        # Create fa_lignes with frozen prices (immutable history)
        for l in lignes:
            try:
                price_snapshot = float(l.get("prix_snapshot") or 0)
                amount = float(l.get("quantite") or 0) * price_snapshot
                exe(db, """
                    INSERT INTO fa_lignes 
                    (fa_id, bc_ligne_id, description, quantite, unite, prix_unitaire_snapshot, montant)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                """, (fa_id, l["id"], l.get("description", ""), 
                      l.get("quantite", 0), l.get("unite", "pcs"), 
                      price_snapshot, amount))
            except (ValueError, TypeError):
                pass  # Skip invalid lines
        
        log_activity(db, "CREATE", "FA", fa_id, numero,
                     user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                     new_value={"bc_id": data.bc_id, "montant_ttc": ttc, "frozen_prices": True},
                     changes_summary=f"FA {numero} créée — Montant TTC: {ttc} TND — Prix figés")
        
        return {"id": fa_id, "fa_numero": numero, "montant_ttc": ttc, "message": "Facture Achat créée avec prix figés"}
    
    # ── SALES INVOICE (from OF - using frozen snapshot) ────
    elif data.of_id:
        # Get frozen invoice data from OF snapshot
        snapshot = q(db, """
            SELECT os.*, o.numero as of_numero FROM of_invoice_snapshot os
            JOIN ordres_fabrication o ON os.of_id = o.id
            WHERE os.of_id=%s
        """, (data.of_id,), fetch_one=True)
        if not snapshot:
            raise HTTPException(404, f"OF {data.of_id} n'a pas de snapshot ou n'existe pas")
        
        # Create facture using frozen snapshot data
        ht = float(snapshot.get("montant_vente_ht") or 0)
        tva = round(ht * TVA_RATE / 100, 3)
        ttc = round(ht + tva, 3)
        
        fa_row = q(db, """
            INSERT INTO factures_achat
              (numero, of_id, fournisseur, date_facture, montant_ht, tva, montant_ttc,
               cost_locked_at, cost_locked_by, notes)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (tmp, data.of_id, data.fournisseur or "SOFEM", data.date_facture,
              ht, tva, ttc, datetime.now(), user.get("id"), data.notes or f"Facture ventes OF"), fetch_one=True)
        fa_id = fa_row["id"] if fa_row else None
        if not fa_id:
            raise ValueError("Failed to create FA record")
        
        numero = finalize_number(db, "factures_achat", "numero", fa_id, "FA", year)
        
        # Create single fa_ligne for the product (from frozen snapshot)
        exe(db, """
            INSERT INTO fa_lignes 
            (fa_id, description, quantite, unite, prix_unitaire_snapshot, montant)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (fa_id, f"{snapshot['produit_code']} - {snapshot['produit_nom']}", 
              snapshot["quantite_of"], "pcs", snapshot["produit_prix_unitaire"], ht))
        
        log_activity(db, "CREATE", "FA", fa_id, numero,
                     user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                     new_value={"of_id": data.of_id, "montant_ttc": ttc, "frozen_prices": True},
                     changes_summary=f"FA Ventes {numero} — OF {snapshot['of_numero']} — Montant TTC: {ttc} TND")
        
        return {"id": fa_id, "fa_numero": numero, "montant_ttc": ttc, "message": f"Facture Ventes {numero} créée from OF {data.of_id}"}
    
    # ── DIRECT PURCHASE INVOICE (no BC, no OF) — tools / services / expenses ──
    else:
        if not (data.fournisseur or data.fournisseur_id):
            raise HTTPException(400, "Fournisseur requis pour une facture directe")

        f_name = data.fournisseur
        if data.fournisseur_id and not f_name:
            frow = q(db, "SELECT nom FROM fournisseurs WHERE id=%s", (data.fournisseur_id,), fetch_one=True)
            f_name = frow.get("nom") if frow else None

        lignes_in = data.lignes or []
        try:
            ht = sum(float(l.quantite or 0) * float(l.prix_unitaire or 0) for l in lignes_in)
        except (ValueError, TypeError):
            ht = 0
        tva = round(ht * TVA_RATE / 100, 3)
        ttc = round(ht + tva, 3)

        fa_row = q(db, """
            INSERT INTO factures_achat
              (numero, fournisseur_id, fournisseur, categorie, date_facture,
               montant_ht, tva, montant_ttc, cost_locked_at, cost_locked_by, notes)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            RETURNING id
        """, (tmp, data.fournisseur_id, f_name, (data.categorie or "AUTRE"), data.date_facture,
              ht, tva, ttc, datetime.now(), user.get("id"), data.notes), fetch_one=True)
        fa_id = fa_row["id"] if fa_row else None
        if not fa_id:
            raise ValueError("Failed to create FA record")

        numero = finalize_number(db, "factures_achat", "numero", fa_id, "FA", year)

        for l in lignes_in:
            try:
                amount = float(l.quantite or 0) * float(l.prix_unitaire or 0)
                exe(db, """
                    INSERT INTO fa_lignes
                    (fa_id, bc_ligne_id, description, quantite, unite, prix_unitaire_snapshot, montant)
                    VALUES (%s, NULL, %s, %s, %s, %s, %s)
                """, (fa_id, l.description, l.quantite, l.unite or "pcs", l.prix_unitaire, amount))
            except (ValueError, TypeError):
                pass

        log_activity(db, "CREATE", "FA", fa_id, numero,
                     user.get("id"), f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                     new_value={"direct": True, "categorie": data.categorie or "AUTRE", "montant_ttc": ttc},
                     changes_summary=f"FA directe {numero} — {data.categorie or 'AUTRE'} — TTC {ttc} TND")

        return {"id": fa_id, "fa_numero": numero, "montant_ttc": ttc, "message": "Facture directe créée"}


@router.put("/{fa_id}/payer", dependencies=[Depends(require_roles_decorator(SUPPLIER_INVOICE_ROLES))])
@log_status_transition(entity_type="FA")
def payer_fa(fa_id: int, data: dict = None, user=Depends(get_current_user), db=Depends(get_db), request: Request = None):
    """Pay what is left on the invoice in one go (default: virement). Recorded as a
    supplier payment so cash flow, balances and statements see it."""
    from routes.achats_finance import create_paiement, PaiementIn, PFLigne, PFAffect
    data = data or {}
    fa = q(db, "SELECT id, fournisseur_id, montant_ttc, montant_paye, statut FROM factures_achat WHERE id=%s",
           (fa_id,), fetch_one=True)
    if not fa:
        raise HTTPException(404, "Facture introuvable")
    reste = round(float(fa["montant_ttc"] or 0) - float(fa.get("montant_paye") or 0), 3)
    if reste <= 0.0005:
        return {"message": "Facture déjà soldée"}
    if not fa.get("fournisseur_id"):
        exe(db, """UPDATE factures_achat SET statut='PAYEE', date_paiement=CURRENT_DATE, updated_at=CURRENT_TIMESTAMP
                   WHERE id=%s""", (fa_id,))
        return {"message": "Facture payée"}
    p = create_paiement(PaiementIn(
        fournisseur_id=fa["fournisseur_id"], auto=False, confirmer_especes=bool(data.get("confirmer_especes")),
        lignes=[PFLigne(methode=(data.get("methode") or "VIREMENT").upper(), montant=reste,
                        reference=data.get("reference"), date_echeance=data.get("date_echeance"))],
        affectations=[PFAffect(fa_id=fa_id, montant=reste)]), request, user, db)
    return {"message": f"Facture payée — règlement {p['numero']}", "paiement": p}


@router.get("/{fa_id}/pdf")
def print_fa(fa_id: int, user=Depends(require_pdf_roles(PURCHASE_DOC_ROLES)), db=Depends(get_db)):
    fa = q(db, """
        SELECT fa.*, fa.numero AS fa_numero, bc.numero AS bc_numero,
               COALESCE(fa.fournisseur, bc.fournisseur) AS fournisseur
        FROM factures_achat fa
        LEFT JOIN bons_commande bc ON fa.bc_id = bc.id
        WHERE fa.id = %s
    """, (fa_id,), fetch_one=True)
    if not fa:
        raise HTTPException(404, "FA non trouvée")
    fa = serialize(fa)

    cfg = get_all_settings(db)
    S_NOM   = cfg.get("societe_nom",       "SOFEM")
    S_TAG   = cfg.get("societe_tagline",   "Partenaire des Briqueteries")
    S_ADDR  = cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM")
    S_VILLE = cfg.get("societe_ville",     "Sfax")
    S_TEL   = cfg.get("societe_telephone", "+216 74 469 181")
    S_MF    = company_ids(cfg)
    S_WEB   = cfg.get("societe_website",   "sofem-tn.com")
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
    # date_facture is a str after serialize() — handle both str and date objects
    _df = fa.get("date_facture")
    if hasattr(_df, "strftime"):
        date_str = _df.strftime("%d/%m/%Y")
    elif _df:
        date_str = str(_df)[:10]
    else:
        date_str = now

    # Header
    c.setFillColor(LIGHT); c.rect(0, H-38*2.835, W, 38*2.835, fill=1, stroke=0)
    c.setFillColor(RED);  c.rect(0, H-40*2.835, W, 2*2.835, fill=1, stroke=0)
    c.setFillColor(RED);  c.roundRect(15*2.835, H-32*2.835, 22*2.835, 22*2.835, 4, fill=1, stroke=0)
    c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 18); c.drawCentredString(26*2.835, H-24*2.835, "S")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 20); c.drawString(42*2.835, H-22*2.835, S_NOM)
    c.setFillColor(RED);   c.setFont("Helvetica", 7);       c.drawString(42*2.835, H-27*2.835, S_TAG)
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 7)
    c.drawString(42*2.835, H-32*2.835, f"{S_ADDR} · {S_VILLE} · {S_TEL}")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 26); c.drawRightString(W-15*2.835, H-20*2.835, "FACTURE ACHAT")
    c.setFillColor(RED);   c.setFont("Helvetica-Bold", 13); c.drawRightString(W-15*2.835, H-27*2.835, fa["fa_numero"])
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 8)
    c.drawRightString(W-15*2.835, H-33*2.835, f"Date: {date_str}")

    y = H - 63*mm
    c.setFillColor(LIGHT); c.rect(0, y, W, 18*mm, fill=1, stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.line(0, y, W, y); c.line(0, y+18*mm, W, y+18*mm)
    c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 7);  c.drawString(15*mm, y+14*mm, "FOURNISSEUR")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 11); c.drawString(15*mm, y+8*mm, str(fa.get("fournisseur") or "—")[:40])
    _ref = f"BC réf: {fa['bc_numero']}" if fa.get("bc_numero") else f"Facture directe · {fa.get('categorie') or 'AUTRE'}"
    c.setFillColor(GRAY); c.setFont("Helvetica", 8);       c.drawString(15*mm, y+3*mm, _ref)
    c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 7);  c.drawRightString(W-15*mm, y+14*mm, "MONTANT TTC")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 11); c.drawRightString(W-15*mm, y+8*mm, f"{float(fa.get('montant_ttc') or 0):.2f} TND")

    # Footer
    c.setFillColor(GRAY); c.setFont("Helvetica", 7)
    c.drawCentredString(W/2, 15*mm, PDF_PIED)

    c.showPage()
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename=FA_{fa['fa_numero']}.pdf"})


# ── FA attachments (scanned supplier invoice) ─────────────────────────────
_FA_ALLOWED_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp",
                     "application/pdf", "image/tiff"}
_FA_MAX_FILE = 5 * 1024 * 1024


@router.post("/{fa_id}/files", status_code=201, dependencies=[Depends(require_roles_decorator(SUPPLIER_INVOICE_FILE_ROLES))])
def upload_fa_file(fa_id: int, data: FournisseurFileCreate, db=Depends(get_db)):
    if not q(db, "SELECT id FROM factures_achat WHERE id=%s", (fa_id,), fetch_one=True):
        raise HTTPException(404, "FA introuvable")
    try:
        _raw = base64.b64decode(data.file_data)
    except Exception:
        raise HTTPException(400, "Données base64 invalides")
    raw_size = len(_raw)
    _ctype = validate_upload(data.content_type, _raw)
    if raw_size > _FA_MAX_FILE:
        raise HTTPException(400, "Fichier trop volumineux (max 5 Mo)")
    file_id = q(db, """
        INSERT INTO fa_files (fa_id, filename, content_type, file_data, file_size)
        VALUES (%s,%s,%s,%s,%s) RETURNING id
    """, (fa_id, clean_filename(data.filename), _ctype, data.file_data, raw_size), fetch_one=True)["id"]
    return {"id": file_id, "message": "Fichier ajouté"}


@router.get("/{fa_id}/files", dependencies=[Depends(require_roles_decorator(PURCHASE_DOC_ROLES))])
def list_fa_files(fa_id: int, db=Depends(get_db)):
    return serialize(q(db, """
        SELECT id, filename, content_type, file_size, uploaded_at
        FROM fa_files WHERE fa_id=%s ORDER BY uploaded_at DESC
    """, (fa_id,)))


@router.get("/{fa_id}/files/{file_id}")
def download_fa_file(fa_id: int, file_id: int, user=Depends(require_pdf_roles(PURCHASE_DOC_ROLES)), db=Depends(get_db)):
    row = q(db, "SELECT * FROM fa_files WHERE id=%s AND fa_id=%s", (file_id, fa_id), fetch_one=True)
    if not row:
        raise HTTPException(404, "Fichier introuvable")
    try:
        raw = base64.b64decode(row["file_data"])
    except Exception:
        raise HTTPException(500, "Fichier corrompu")
    return safe_file_response(raw, row["content_type"], row["filename"])


@router.delete("/{fa_id}/files/{file_id}", dependencies=[Depends(require_roles_decorator(SUPPLIER_INVOICE_ROLES))])
@atomic
def delete_fa_file(fa_id: int, file_id: int, request: Request = None, user=Depends(get_current_user), db=Depends(get_db)):
    """Remove a scan attached by mistake (kept in the activity log)."""
    row = q(db, "SELECT ff.filename, fa.numero FROM fa_files ff JOIN factures_achat fa ON fa.id=ff.fa_id WHERE ff.id=%s AND ff.fa_id=%s",
            (file_id, fa_id), fetch_one=True)
    if not row:
        raise HTTPException(404, "Fichier introuvable")
    exe(db, "DELETE FROM fa_files WHERE id=%s", (file_id,))
    log_activity(db, action="DELETE", entity_type="FA_FICHIER", entity_id=fa_id, entity_numero=row["numero"], user_id=user.get("id"),
                 user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(), user_role=user.get("role"),
                 changes_summary=f"Fichier retiré : {row['filename']}")
    return {"ok": True}
