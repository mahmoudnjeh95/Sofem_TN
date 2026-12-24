"""SOFEM MES v3.0 — Bon de Livraison Routes (patched)
Fix: race-free BL numbering using insert-first + id-based finalize.
"""

import logging
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from routes.pagination import paged_query, limit_param, offset_param, sort_param, dir_param, order_by, escape_like
from fastapi.responses import StreamingResponse
from database import get_db, q, exe, serialize, temp_numero, finalize_number, log_activity, atomic
from auth import require_roles_decorator, get_pdf_user, get_current_user, require_pdf_roles

# Same readers as the delivery-note screens (routes/ventes_stock.BL_READ_ROLES)
BL_PDF_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "QUALITY_MANAGER", "FINANCE"]
from models import BLCreate, BLUpdate, BLLivrer, CancelRequest
from activity_logger import log_database_operation, log_status_transition, log_with_data, log_delete
from datetime import datetime
import io
from reportlab.lib.utils import ImageReader as _IR
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from routes.annulation import cancel_keeping_notes
from routes.settings import get_all_settings, company_ids
from routes.of.of_completed import get_of_completed
from pdf_facture import fit as _fit_pdf
from utils.email_utils import enqueue_email
from pydantic import BaseModel
from typing import Optional

logger = logging.getLogger("sofem-bl")


class EmailRequest(BaseModel):
    to: str
    subject: Optional[str] = None
    message: Optional[str] = None

router = APIRouter(prefix="/api/bl", tags=["bon-livraison"])


# Delivery page (nav.ts): every role that prepares or checks deliveries, supervisor included.
# List columns: everything the list consumers read (v2 BLListPage, legacy bl.js / planning / global search).
# Left out: free text (notes), cancellation audit, cost and internal links; the detail route returns all.
# quantite / type_bl come from the computed columns of the query. A new column a list needs must be added here.
_BL_LIST_COLS = ", ".join("bl." + c for c in (
    "id", "numero", "of_id", "client_id", "date_livraison", "destinataire", "adresse", "statut", "created_at",
    "quantite_livree", "commande_id", "facture_id", "montant_ht", "montant_tva", "montant_ttc", "valide_le",
))


@router.get("", dependencies=[Depends(require_roles_decorator(BL_PDF_ROLES))])
def list_bl(response: Response = None, limit: Optional[int] = limit_param(),
            offset: int = offset_param(), search: Optional[str] = None, statut: Optional[str] = None,
            type_bl: Optional[str] = None, sort: Optional[str] = sort_param(), dir: str = dir_param(),
            db=Depends(get_db)):
    # ── CRITICAL FIX: Ensure of_id and numero are properly populated ──
    # Check for any BLs with NULL or incorrect of_id
    bad_bls = q(db, """SELECT id, numero FROM bons_livraison
                       WHERE COALESCE(type_bl, 'OF') = 'OF' AND (of_id IS NULL OR of_id = 0)""", ())
    if bad_bls:
        logger.warning(f"⚠️ Found {len(bad_bls)} BLs with missing/invalid of_id: {[b['numero'] for b in bad_bls]}")
    
    # Check for missing numero and auto-generate if needed
    missing_nums = q(db, """SELECT id FROM bons_livraison WHERE numero IS NULL OR numero = '' ORDER BY id""")
    if missing_nums:
        logger.warning(f"⚠️ Found {len(missing_nums)} BLs with missing numero - attempting auto-generation")
        for bl in missing_nums:
            bl_id = bl['id']
            year = datetime.now().year
            try:
                # Generate numero for this BL
                tmp_num = temp_numero("BL", db)
                exe(db, "UPDATE bons_livraison SET numero=%s WHERE id=%s", (tmp_num, bl_id))
                finalized = finalize_number(db, "bons_livraison", "numero", bl_id, "BL", year)
                logger.info(f"✓ Auto-generated BL numero for id={bl_id}: {finalized}")
            except Exception as e:
                logger.error(f"✗ Failed to generate BL numero for id={bl_id}: {e}")
    
    # Two kinds of BL: delivery of an OF (legacy) and sale from stock (lines, lots).
    where, params = "WHERE 1=1", []
    if statut:
        where += " AND bl.statut = %s"; params.append(statut)
    if type_bl:
        where += " AND COALESCE(bl.type_bl, 'OF') = %s"; params.append(type_bl.upper())
    if search and search.strip():
        where += (" AND (bl.numero ILIKE %s OR c.nom ILIKE %s OR cc.numero ILIKE %s OR o.numero ILIKE %s"
                  " OR f.numero ILIKE %s OR p.nom ILIKE %s)")
        params.extend([escape_like(search)] * 6)
    order = order_by(sort, dir, {
        "numero": "bl.numero", "type": "COALESCE(bl.type_bl, 'OF')", "client": "c.nom",
        "commande": "COALESCE(cc.numero, o.numero)", "date": "bl.date_livraison", "ttc": "bl.montant_ttc",
        "facture": "f.numero", "statut": "bl.statut",
    }, "bl.created_at DESC, bl.id DESC")
    return serialize(paged_query(db, f"""
        SELECT {_BL_LIST_COLS},
               bl.numero AS bl_numero,
               COALESCE(bl.type_bl, 'OF') AS type_bl,
               CASE WHEN bl.type_bl = 'STOCK' THEN NULL
                    ELSE COALESCE(o.numero, 'ERROR: OF NOT FOUND') END of_numero,
               CASE WHEN bl.type_bl = 'STOCK' THEN NULL ELSE COALESCE(o.statut, 'ERROR') END of_statut,
               CASE WHEN bl.type_bl = 'STOCK' THEN
                      (SELECT CASE WHEN COUNT(*) = 1 THEN MAX(bll.designation)
                                   ELSE MIN(bll.designation) || ' + ' || (COUNT(*) - 1) || ' autre(s)' END
                       FROM bl_lignes bll WHERE bll.bl_id = bl.id)
                    ELSE COALESCE(p.nom, 'ERROR: PRODUCT NOT FOUND') END produit_nom,
               CASE WHEN bl.type_bl = 'STOCK' THEN
                      (SELECT SUM(bll.quantite) FROM bl_lignes bll WHERE bll.bl_id = bl.id)
                    ELSE COALESCE(bl.quantite, o.quantite) END AS quantite,
               c.id client_ref_id, c.nom client_nom, c.matricule_fiscal client_mf, c.email client_email,
               cc.numero AS commande_numero, f.numero AS facture_numero, f.statut AS facture_statut
        FROM bons_livraison bl
        LEFT JOIN ordres_fabrication o ON bl.of_id = o.id
        LEFT JOIN produits p ON o.produit_id = p.id
        LEFT JOIN clients c ON c.id = COALESCE(bl.client_id, o.client_id)
        LEFT JOIN commandes_client cc ON cc.id = bl.commande_id
        LEFT JOIN factures f ON f.id = bl.facture_id AND f.statut <> 'ANNULEE'
    """ + where + order, params, limit, offset, response))


@router.post("", status_code=201, dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]))])
@log_database_operation(action="CREATE", entity_type="BL")
@atomic
def create_bl(data: BLCreate, db=Depends(get_db), request: Request = None):
    # ── CRITICAL: Validate of_id is provided and valid ──
    if not data.of_id or data.of_id <= 0:
        raise HTTPException(400, f"Invalid or missing OF ID: {data.of_id}")
    
    of = q(db, "SELECT id, numero, COALESCE(quantite_facturee, quantite) AS quantite FROM ordres_fabrication WHERE id=%s",
           (data.of_id,), fetch_one=True)
    if not of:
        raise HTTPException(404, f"OF with ID {data.of_id} not found")

    existing = q(db, "SELECT id FROM bons_livraison WHERE of_id=%s", (data.of_id,), fetch_one=True)
    if existing:
        raise HTTPException(400, f"BL already exists for OF {of['numero']}")

    if not data.destinataire or not data.adresse:
        from routes.of.workflow_rules import _join_addr, load_settings
        cl = q(db, """SELECT c.nom, c.adresse, c.ville FROM ordres_fabrication o
                      LEFT JOIN clients c ON c.id = o.client_id WHERE o.id=%s""", (data.of_id,), fetch_one=True) or {}
        cfg = load_settings(db)
        if cl.get("nom"):
            data.destinataire = data.destinataire or cl["nom"]
            data.adresse = data.adresse or _join_addr(cl.get("adresse"), cl.get("ville"))
        else:
            data.destinataire = data.destinataire or cfg.get("societe_nom") or "SOFEM"
            data.adresse = data.adresse or _join_addr(cfg.get("societe_adresse"), cfg.get("societe_ville"))

    year = datetime.now().year
    tmp = temp_numero("BL", db)
    logger.info(f"Creating BL for OF {of['numero']} (id={data.of_id}, destinataire={data.destinataire})")
    bl_row = q(db, """
        INSERT INTO bons_livraison (numero, of_id, quantite, date_livraison, destinataire, adresse, notes)
        VALUES (%s,%s,%s,%s,%s,%s,%s)
        RETURNING id
    """, (tmp, data.of_id, of.get("quantite"), data.date_livraison, data.destinataire, data.adresse, data.notes), fetch_one=True)
    bl_id = bl_row["id"] if bl_row else None
    if not bl_id:
        raise ValueError("Failed to create BL record")
    numero = finalize_number(db, "bons_livraison", "numero", bl_id, "BL", year)
    logger.info(f"BL created successfully: {numero} → OF {of['numero']}")
    return {"id": bl_id, "bl_numero": numero, "message": "BL créé"}


@router.put("/{bl_id}", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]))])
@log_with_data(action="UPDATE", entity_type="BL", entity_id_param="bl_id")
def update_bl(bl_id: int, data: BLUpdate, db=Depends(get_db), request: Request = None):
    fields, params = [], []
    for f, v in data.dict(exclude_none=True).items():
        fields.append(f"{f}=%s")
        params.append(v)
    if fields:
        params.append(bl_id)
        exe(db, f"UPDATE bons_livraison SET {','.join(fields)} WHERE id=%s", params)
    return {"message": "BL mis à jour"}


@router.put("/{bl_id}/livrer", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]))])
@router.post("/{bl_id}/livrer", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]))])
@log_status_transition(entity_type="BL")
@atomic
def livrer_bl(bl_id: int, data: BLLivrer, db=Depends(get_db), request: Request = None):
    kind = q(db, "SELECT type_bl FROM bons_livraison WHERE id=%s", (bl_id,), fetch_one=True)
    if kind and kind.get("type_bl") == "STOCK":
        raise HTTPException(400, "BL de stock: utilisez « Valider la livraison » (sortie de stock par lot)")
    bl = q(db, """
        SELECT bl.id, bl.of_id, bl.numero, bl.statut,
               COALESCE(bl.quantite, o.quantite, 0) AS target
        FROM bons_livraison bl LEFT JOIN ordres_fabrication o ON o.id = bl.of_id
        WHERE bl.id=%s FOR UPDATE OF bl
    """, (bl_id,), fetch_one=True)
    if not bl:
        raise HTTPException(404, "BL introuvable")
    if bl.get("statut") in ("ANNULE", "CANCELLED"):
        raise HTTPException(409, f"BL {bl['numero']} annulé : il ne peut plus être livré")
    if bl.get("statut") in ("LIVRE", "LIVRE_PARTIEL"):
        raise HTTPException(409, f"BL {bl['numero']} déjà livré : le reste d'une livraison partielle est sur son propre BL")

    target = float(bl.get("target") or 0)
    eps = 0.001
    if data.quantite_livree is None:
        # Full delivery of this BL's quantity
        ql = target if target > 0 else None
        statut = 'LIVRE'
    else:
        ql = float(data.quantite_livree)
        if ql <= 0:
            raise HTTPException(400, "Quantité livrée requise (supérieure à 0)")
        if target > 0:
            ql = min(ql, target)
        # Complete only when the BL's full quantity has been delivered
        statut = 'LIVRE' if (target > 0 and ql >= target - eps) else 'LIVRE_PARTIEL'

    # Persist current BL — also freeze its own target quantity
    exe(db, """
        UPDATE bons_livraison SET
          statut=%s,
          quantite=COALESCE(quantite, %s),
          quantite_livree=%s,
          date_livraison=%s,
          destinataire=%s,
          adresse=%s,
          notes=%s
        WHERE id=%s
    """, (statut, (target if target > 0 else None), ql,
          data.date_livraison, data.destinataire, data.adresse, data.notes, bl_id))

    # ── Split-on-partial: close this BL, auto-create a DRAFT BL for the rest ──
    nouveau_bl = None
    if statut == 'LIVRE_PARTIEL' and target > 0:
        reste = target - float(ql or 0)
        if reste > eps:
            year = datetime.now().year
            tmp = temp_numero("BL", db)
            child = q(db, """
                INSERT INTO bons_livraison
                    (numero, of_id, quantite, parent_bl_id, date_livraison,
                     destinataire, adresse, notes, statut)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,'DRAFT')
                RETURNING id
            """, (tmp, bl["of_id"], reste, bl_id, data.date_livraison,
                  data.destinataire, data.adresse, f"Reliquat de {bl['numero']}"),
                  fetch_one=True)
            if child and child.get("id"):
                child_num = finalize_number(db, "bons_livraison", "numero", child["id"], "BL", year)
                nouveau_bl = {"id": child["id"], "numero": child_num, "quantite": reste}
                logger.info(f"BL {bl['numero']} partiel ({ql:g}/{target:g}) → reliquat BL {child_num} ({reste:g})")

    if statut == 'LIVRE':
        msg = "BL marqué livré"
    elif nouveau_bl:
        msg = f"Livraison partielle ({ql:g}/{target:g}) · reliquat BL {nouveau_bl['numero']} créé ({nouveau_bl['quantite']:g})"
    else:
        msg = f"Livraison partielle enregistrée ({ql:g}/{target:g})"

    resp = {"message": msg, "statut": statut, "quantite_livree": ql}
    if nouveau_bl:
        resp["nouveau_bl"] = nouveau_bl
    return resp


def _build_bl_pdf(bl: dict, cfg: dict, avec_prix: bool = False) -> bytes:
    S_NOM  = cfg.get("societe_nom",       "SOFEM")
    S_TAG  = cfg.get("societe_tagline",   "Partenaire des Briqueteries")
    S_ADDR = cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM")
    S_VILLE = cfg.get("societe_ville",    "Sfax")
    S_TEL  = cfg.get("societe_telephone", "+216 74 469 181")
    S_MF   = company_ids(cfg)
    S_WEB  = cfg.get("societe_website",   "sofem-tn.com")
    PDF_PIED = cfg.get("pdf_pied_custom", "")

    # Determine quantity: for partial deliveries use quantite_livree
    is_partiel = bl.get("statut") == "LIVRE_PARTIEL"
    if is_partiel and bl.get("quantite_livree"):
        qty_display = float(bl.get("quantite_livree") or 0)
    else:
        qty_display = float(bl.get("quantite_livree") or bl.get("quantite") or 0)

    # Price data for avec_prix mode
    prix_ht  = float(bl.get("produit_prix_unitaire") or 0)
    tva_pct  = float(bl.get("tva_pourcentage") or cfg.get("tva_pourcentage") or 19)
    montant_ht  = qty_display * prix_ht
    tva_montant = montant_ht * tva_pct / 100
    montant_ttc = montant_ht + tva_montant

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
    c.setFillColor(LIGHT); c.rect(0, H-38*2.835, W, 38*2.835, fill=1, stroke=0)
    c.setFillColor(RED);  c.rect(0, H-40*2.835, W, 2*2.835, fill=1, stroke=0)
    # ── Company logo ──────────────────────────────────────
    import os as _os
    _logo_path = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "..", "frontend", "images", "sofem-logo.png")
    if _os.path.exists(_logo_path):
        c.drawImage(_IR(_logo_path), 12*2.835, H-33*2.835, 26*2.835, 26*2.835,
                    preserveAspectRatio=True, mask='auto')
    else:
        c.setFillColor(RED); c.roundRect(13*2.835, H-33*2.835, 26*2.835, 26*2.835, 4, fill=1, stroke=0)
        c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 20); c.drawCentredString(26*2.835, H-20*2.835, "S")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 20); c.drawString(42*2.835, H-22*2.835, S_NOM)
    c.setFillColor(RED);   c.setFont("Helvetica", 7);       c.drawString(42*2.835, H-27*2.835, S_TAG)
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 7)
    c.drawString(42*2.835, H-32*2.835, f"{S_ADDR} · {S_VILLE} · {S_TEL}")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 18); c.drawRightString(W-15*2.835, H-20*2.835, "BON DE LIVRAISON")
    c.setFillColor(RED);   c.setFont("Helvetica-Bold", 13); c.drawRightString(W-15*2.835, H-27*2.835, str(bl.get("bl_numero", "ERROR: NO NUMBER")))
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 8)
    c.drawRightString(W-15*2.835, H-33*2.835, f"Date: {now}")

    # Info band
    y = H - 63*mm
    c.setFillColor(LIGHT); c.rect(0, y, W, 22*mm, fill=1, stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.line(0, y, W, y); c.line(0, y+22*mm, W, y+22*mm)

    def icol(lbl, val, sub, x):
        c.setFillColor(GRAY); c.setFont("Helvetica-Bold", 7);  c.drawString(x, y+18*mm, lbl.upper())
        c.setFillColor(DARK); c.setFont("Helvetica-Bold", 10)
        c.drawString(x, y+13*mm, _fit_pdf(str(val or "—"), "Helvetica-Bold", 10, (W - 17*mm - x) if x > 100*mm else 58*mm))
        c.setFillColor(GRAY); c.setFont("Helvetica", 7.5)
        for i, line in enumerate(str(sub or "").split("\n")):
            c.drawString(x, y+8*mm-i*4*mm, _fit_pdf(line, "Helvetica", 7.5, (W - 17*mm - x) if x > 100*mm else 58*mm))

    qte_label = "Qté: " + f"{float(qty_display):,.3f}".rstrip("0").rstrip(".").replace(",", " ").replace(".", ",") + (" (partielle)" if is_partiel else "")
    from routes.devis import _fr_date
    of_sub = [f"Commande: {bl['commande_numero']}"] if bl.get("commande_numero") else []
    if bl.get("reference_client"):
        of_sub.append(f"Votre commande: {bl['reference_client']}")
    elif bl.get("atelier"):   # three lines at most: the customer's number matters more on their copy
        of_sub.append(f"Atelier: {bl['atelier']}")
    of_sub.append(f"Échéance: {_fr_date(bl.get('date_echeance'))}")
    icol("OF", bl.get("of_numero", "—"), "\n".join(of_sub[:3]), 15*mm)
    icol("Produit", bl.get("produit_nom", "—"), f"Code: {bl.get('produit_code','—')}\n{qte_label}", 75*mm)
    icol("Destinataire", bl.get("destinataire","—"), bl.get("adresse","—"), 145*mm)

    # Items table — wider columns when avec_prix to fit price columns
    y_cur = y - 15*mm
    c.setFillColor(RED); c.rect(15*mm, y_cur-0.5*mm, 3*mm, 5*mm, fill=1, stroke=0)
    c.setFillColor(DARK); c.setFont("Helvetica-Bold", 9); c.drawString(20*mm, y_cur, "DÉSIGNATION")
    y_cur -= 10*mm

    if avec_prix:
        cols = [15*mm, 80*mm, 115*mm, 133*mm, 153*mm, 175*mm]
        hdrs = ["PRODUIT / DÉSIGNATION", "RÉFÉRENCE", "QTÉ", "PU HT", "TVA", "TOTAL TTC"]
    else:
        cols = [15*mm, 100*mm, 145*mm, 175*mm]
        hdrs = ["PRODUIT / DÉSIGNATION", "RÉFÉRENCE", "UNITÉ", "QUANTITÉ"]

    c.setFillColor(DARK); c.rect(15*mm, y_cur-6*mm, W-30*mm, 8*mm, fill=1, stroke=0)
    for i, h in enumerate(hdrs):
        c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 7); c.drawString(cols[i]+2*mm, y_cur-3*mm, h)
    y_cur -= 14*mm
    c.setFillColor(LIGHT); c.rect(15*mm, y_cur, W-30*mm, 8*mm, fill=1, stroke=0)
    c.setFillColor(DARK);  c.setFont("Helvetica", 8)
    try:
        c.drawString(cols[0]+2*mm, y_cur+2.5*mm, str(bl.get("produit_nom") or "—")[:40])
        if avec_prix:
            c.drawString(cols[1]+2*mm, y_cur+2.5*mm, str(bl.get("produit_code") or "—"))
            c.setFont("Helvetica-Bold", 8)
            c.drawString(cols[2]+2*mm, y_cur+2.5*mm, f"{qty_display:g}")
            c.setFont("Helvetica", 8)
            c.drawString(cols[3]+2*mm, y_cur+2.5*mm, f"{prix_ht:,.3f}")
            c.drawString(cols[4]+2*mm, y_cur+2.5*mm, f"{tva_pct:g}%")
            c.setFont("Helvetica-Bold", 8)
            c.setFillColor(RED)
            c.drawString(cols[5]+2*mm, y_cur+2.5*mm, f"{montant_ttc:,.3f}")
            c.setFillColor(DARK)
        else:
            c.drawString(cols[1]+2*mm, y_cur+2.5*mm, str(bl.get("produit_code") or "—"))
            c.drawString(cols[2]+2*mm, y_cur+2.5*mm, "pcs")
            c.setFont("Helvetica-Bold", 8)
            c.drawString(cols[3]+2*mm, y_cur+2.5*mm, f"{qty_display:g}")
    except (ValueError, TypeError):
        c.drawString(cols[0]+2*mm, y_cur+2.5*mm, "—")
    c.setStrokeColor(BORDER); c.setLineWidth(0.3); c.line(15*mm, y_cur, W-15*mm, y_cur)

    # Amount summary block (avec_prix only)
    if avec_prix and prix_ht > 0:
        y_cur -= 10*mm
        def _amt_row(label, value, bold=False, color=DARK):
            nonlocal y_cur
            c.setFillColor(GRAY); c.setFont("Helvetica", 7.5); c.drawRightString(W-50*mm, y_cur, label)
            c.setFillColor(color)
            c.setFont("Helvetica-Bold" if bold else "Helvetica", 8 if bold else 7.5)
            c.drawRightString(W-15*mm, y_cur, f"{value:,.3f} TND")
            y_cur -= 5*mm
        _amt_row("Montant HT :", montant_ht)
        _amt_row(f"TVA ({tva_pct:g}%) :", tva_montant)
        # separator line
        c.setStrokeColor(BORDER); c.setLineWidth(0.4)
        c.line(W-80*mm, y_cur+1*mm, W-15*mm, y_cur+1*mm)
        y_cur -= 2*mm
        _amt_row("TOTAL TTC :", montant_ttc, bold=True, color=RED)
        y_cur -= 3*mm
    else:
        y_cur -= 8*mm

    # Signature
    y_sig = y_cur - 12*mm
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    for label, sx in [("Expéditeur / SOFEM", 15*mm), ("Récepteur", W/2+5*mm)]:
        c.roundRect(sx, y_sig-28*mm, 85*mm, 28*mm, 3, fill=0, stroke=1)
        c.setFillColor(GRAY); c.setFont("Helvetica", 8)
        c.drawCentredString(sx+42.5*mm, y_sig-8*mm, label)
        c.line(sx+5*mm, y_sig-20*mm, sx+80*mm, y_sig-20*mm)

    # Footer
    c.setFillColor(DARK); c.rect(0, 0, W, 14*2.835, fill=1, stroke=0)
    c.setFillColor(RED);  c.rect(0, 14*2.835, W, 0.8*2.835, fill=1, stroke=0)
    c.setFillColor(WHITE); c.setFont("Helvetica-Bold", 7)
    c.drawString(15*2.835, 9*2.835, f"{S_NOM} · {S_TAG}")
    c.setFillColor(colors.HexColor("#9CA3AF")); c.setFont("Helvetica", 7)
    c.drawString(15*2.835, 5*2.835, f"{S_ADDR} · {S_VILLE} · {S_WEB} · MF: {S_MF}")
    c.drawRightString(W-15*2.835, 9*2.835, f"{bl.get('bl_numero', 'ERROR')} · {now}")
    c.drawRightString(W-15*2.835, 5*2.835, PDF_PIED)

    c.save()
    buf.seek(0)
    return buf.read()


def _get_bl_for_pdf(bl_id: int, db):
    bl = q(db, """
        SELECT bl.*,
               bl.numero AS bl_numero,
               COALESCE(o.numero, 'OF INCONNU') of_numero,
               COALESCE(bl.quantite, o.quantite) AS quantite, o.atelier, o.date_echeance, o.id of_id,
               COALESCE(p.nom, 'PRODUIT INCONNU') produit_nom,
               COALESCE(p.code, '') produit_code,
               COALESCE(ois.produit_prix_unitaire, o.produit_prix_snapshot, p.prix_vente_ht, 0) produit_prix_unitaire,
               COALESCE(o.tva_pourcentage, 19) tva_pourcentage,
               (cp.prenom||' '||cp.nom) operateur_nom,
               c.nom client_nom, c.email client_email,
               c.adresse client_adresse, c.ville client_ville,
               cc.numero commande_numero, cc.reference_client
        FROM bons_livraison bl
        LEFT JOIN ordres_fabrication o ON bl.of_id = o.id
        LEFT JOIN commandes_client cc ON cc.id = o.commande_id
        LEFT JOIN produits p ON o.produit_id = p.id
        LEFT JOIN of_invoice_snapshot ois ON ois.of_id = o.id
        LEFT JOIN users cp ON o.chef_projet_id = cp.id
        LEFT JOIN clients c ON c.id = COALESCE(bl.client_id, o.client_id)
        WHERE bl.id = %s
    """, (bl_id,), fetch_one=True)
    if not bl:
        raise HTTPException(404, "BL non trouve")
    bl = serialize(bl)
    if bl.get("of_id"):
        snapshot = get_of_completed(db, bl["of_id"])
        if snapshot:
            bl["produit_nom"]  = snapshot.get("produit_nom",  bl.get("produit_nom"))
            bl["produit_code"] = snapshot.get("produit_code", bl.get("produit_code"))
    return bl


@router.get("/{bl_id}/pdf")
def print_bl(bl_id: int, avec_prix: int = 0, user=Depends(require_pdf_roles(BL_PDF_ROLES)), db=Depends(get_db)):
    kind = q(db, "SELECT type_bl, numero FROM bons_livraison WHERE id=%s", (bl_id,), fetch_one=True)
    if kind and kind.get("type_bl") == "STOCK":
        from routes.ventes_stock import build_bl_stock_pdf
        return StreamingResponse(io.BytesIO(build_bl_stock_pdf(db, bl_id, bool(avec_prix))),
                                 media_type="application/pdf",
                                 headers={"Content-Disposition": f'inline; filename="BL_{kind["numero"]}.pdf"'})
    bl = _get_bl_for_pdf(bl_id, db)
    if not bl.get("bl_numero"):
        raise HTTPException(500, "Numero BL manquant")
    cfg = get_all_settings(db)
    pdf_bytes = _build_bl_pdf(bl, cfg, avec_prix=bool(avec_prix))
    fname = bl.get("bl_numero", f"BL-{bl_id}")
    suffix = "_prix" if avec_prix else ""
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="BL_{fname}{suffix}.pdf"'},
    )


@router.post("/{bl_id}/email", dependencies=[Depends(require_roles_decorator(["ADMIN","MANAGER","FINANCE"]))])
def email_bl(bl_id: int, data: EmailRequest, db=Depends(get_db)):
    bl  = _get_bl_for_pdf(bl_id, db)
    cfg = get_all_settings(db)
    if bl.get("type_bl") == "STOCK":
        from routes.ventes_stock import build_bl_stock_pdf
        pdf_bytes = build_bl_stock_pdf(db, bl_id)
    else:
        pdf_bytes = _build_bl_pdf(bl, cfg)
    fname     = bl.get("bl_numero", f"BL-{bl_id}")
    subject   = data.subject or f"Bon de Livraison {fname} — {cfg.get('societe_nom','SOFEM')}"
    body      = data.message or (
        f"Veuillez trouver ci-joint le Bon de Livraison {fname}.\n\n"
        f"OF: {bl.get('of_numero','—')}  |  Produit: {bl.get('produit_nom','—')}\n"
        f"Quantite: {bl.get('quantite','—')}\n\n"
        f"Cordialement,\n{cfg.get('societe_nom','SOFEM')}"
    )
    try:
        # Queued: sent by the background worker and retried if the mail server is down (failures: Admin > jobs).
        enqueue_email(
            db, to=data.to, subject=subject, body=body,
            pdf_bytes=pdf_bytes, filename=f"BL_{fname}.pdf",
            from_name=cfg.get("societe_nom", "SOFEM"),
        )
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "to": data.to, "subject": subject, "queued": True}


# Cancelling a delivery note: the roles that prepare deliveries (ventes_stock.BL_WRITE_ROLES), never the shop floor.
@router.put("/{bl_id}/cancel", dependencies=[Depends(require_roles_decorator(
    ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER", "FINANCE"]))])
@log_delete(entity_type="BL")
def cancel_bl(
        bl_id: int,
        data: CancelRequest,
        user=Depends(get_current_user),
        db=Depends(get_db),
        request: Request = None
):
    """
    ISO 9001 — Cancel a BL with mandatory reason.
    Delivered BLs (LIVRE) cannot be cancelled.
    """
    bl = q(db, "SELECT * FROM bons_livraison WHERE id=%s", (bl_id,), fetch_one=True)
    if not bl:
        raise HTTPException(404, "BL introuvable")
    if bl.get("type_bl") == "STOCK":
        from routes.ventes_stock import cancel_stock_bl
        cancel_stock_bl(db, bl_id, data.reason, user)
        return {"message": f"BL {bl['numero']} annulé", "numero": bl["numero"]}
    if bl["statut"] == "ANNULE":
        raise HTTPException(400, "BL déjà annulé")
    if bl["statut"] in ("LIVRE", "LIVRE_PARTIEL"):
        raise HTTPException(400,
                            "Un BL déjà livré (même partiellement) ne peut pas être annulé. "
                            "Créer une Non-Conformité si nécessaire.")

    user_id = user.get("id")
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip()

    numero = cancel_keeping_notes(db, "bons_livraison", bl_id, data.reason)

    return {"message": f"BL {numero} annulé", "numero": numero}
