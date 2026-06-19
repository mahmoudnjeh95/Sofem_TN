"""
SOFEM MES v3.0 — Facture Routes
- Single OF invoice (interne/client)
- Multi-OF grouped client invoice
SMARTMOVE · Mahmoud Njeh
"""

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from database import get_db, q, serialize
from auth import require_any_role, get_pdf_user, require_manager_or_admin, require_roles_decorator
from pydantic import BaseModel
from typing import List
from datetime import datetime
import io
from routes.settings import get_all_settings
from routes.of.of_completed import get_facture_data_from_snapshot

from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader as _IR
from reportlab.pdfgen import canvas as rl_canvas
from num2words import num2words
import math

router = APIRouter(prefix="/api/facture", tags=["facture"])

# SNAPSHOT POLICY: All facture PDFs use immutable snapshot data (frozen product prices at OF completion)
# This ensures historical auditing compliance and prevents price changes from affecting past invoices


def get_of_data(of_id, db):
    """
    Get OF data with PRIORITY to snapshot (frozen historical prices at completion).
    Falls back to current product prices if no snapshot exists (backward compatibility).
    """
    # Load snapshot data first (frozen prices at OF completion)
    snapshot = get_facture_data_from_snapshot(db, of_id)
    
    # Always load base OF info
    of = q(db, """SELECT o.* 
        FROM ordres_fabrication o
        WHERE o.id=%s""", (of_id,), fetch_one=True)
    
    if not of: 
        raise HTTPException(404, f"OF {of_id} non trouvé")
    
    # If snapshot exists, use its frozen prices and client data
    if snapshot:
        of["produit_nom"] = snapshot["produit_nom"]
        of["produit_code"] = snapshot["produit_code"]
        of["prix_vente_ht"] = snapshot["prix_unitaire_ht"]
        of["client_nom"] = snapshot["client_nom"]
        of["client_mf"] = None  # Will fetch from DB below
        of["client_adresse"] = snapshot["client_adresse"]
        of["client_ville"] = snapshot["client_ville"]
        of["client_tel"] = snapshot["client_tel"]
        # Store snapshot pricing for later use
        of["_snapshot_prix"] = snapshot["prix_unitaire_ht"]
        of["_snapshot_montant_ht"] = snapshot["montant_ht"]
    else:
        # Fallback to current product prices (for backward compatibility)
        prod_join = q(db, """SELECT p.nom produit_nom, p.code produit_code, p.prix_vente_ht
            FROM produits p WHERE p.id=%s""", (of["produit_id"],), fetch_one=True)
        if prod_join:
            of["produit_nom"] = prod_join["produit_nom"]
            of["produit_code"] = prod_join["produit_code"]
            of["prix_vente_ht"] = prod_join["prix_vente_ht"]
    
    # Fetch client info
    if of.get("client_id"):
        client = q(db, """SELECT nom client_nom, matricule_fiscal client_mf, 
            adresse client_adresse, ville client_ville, telephone client_tel
            FROM clients WHERE id=%s""", (of["client_id"],), fetch_one=True)
        if client:
            if not snapshot:  # Don't override snapshot client data
                of.update(client)
            else:
                of["client_mf"] = client.get("client_mf")  # Get MF from current client record
    
    # Fetch operations/stages
    of["etapes"] = q(db, """
        SELECT op2.nom etape, op2.statut,
               COALESCE(array_to_string(array_agg(DISTINCT (o2.prenom || ' ' || o2.nom)), ', '), '') operateur_nom,
               op2.duree_reelle
        FROM of_operations op2
        LEFT JOIN op_operateurs oo ON oo.of_operation_id = op2.id
        LEFT JOIN operateurs o2 ON o2.id = oo.operateur_id
        WHERE op2.of_id=%s
        GROUP BY op2.id ORDER BY op2.ordre""", (of_id,))

    # Fetch BL references linked to this OF (usually one, but grouped invoices should carry all)
    bl_rows = serialize(q(db, """
        SELECT id, numero, statut, date_livraison
        FROM bons_livraison
        WHERE of_id = %s
        ORDER BY id
    """, (of_id,)))
    if bl_rows is None:
        bl_rows = []
    elif isinstance(bl_rows, dict):
        bl_rows = [bl_rows]
    elif not isinstance(bl_rows, list):
        bl_rows = []
    of["bls"] = bl_rows
    of["bl_numero"] = bl_rows[0]["numero"] if bl_rows else None
    of["bl_ids"] = [b.get("id") for b in bl_rows if b.get("id")]
    
    return serialize(of)

def draw_header(c, W, H, colors, title, numero, now):
    RED=colors.HexColor("#D42B2B"); DARK=colors.HexColor("#111"); WHITE=colors.white; LIGHT=colors.HexColor("#F9FAFB")
    c.setFillColor(LIGHT); c.rect(0,H-38*2.835,W,38*2.835,fill=1,stroke=0)
    c.setFillColor(RED);  c.rect(0,H-40*2.835,W,2*2.835,fill=1,stroke=0)
    # Logo
    import os as _os
    _logo_path = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "..", "frontend", "images", "sofem-logo.png")
    if _os.path.exists(_logo_path):
        from reportlab.lib.utils import ImageReader as _IR
        c.drawImage(_IR(_logo_path), 10*2.835, H-34*2.835, 28*2.835, 28*2.835, preserveAspectRatio=True, mask='auto')
    else:
        c.setFillColor(RED);  c.roundRect(12*2.835,H-34*2.835,28*2.835,28*2.835,4,fill=1,stroke=0)
        c.setFillColor(WHITE); c.setFont("Helvetica-Bold",22); c.drawCentredString(26*2.835,H-20*2.835,"S")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold",20); c.drawString(42*2.835,H-22*2.835,"SOFEM")
    c.setFillColor(RED); c.setFont("Helvetica",7); c.drawString(42*2.835,H-27*2.835,"PARTENAIRE DES BRIQUETERIES")
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica",7)
    c.drawString(42*2.835,H-32*2.835,"Route Sidi Salem 2.5KM · Sfax · +216 74 469 181")
    c.setFillColor(DARK); c.setFont("Helvetica-Bold",26); c.drawRightString(W-15*2.835,H-20*2.835,title)
    c.setFillColor(RED); c.setFont("Helvetica-Bold",13); c.drawRightString(W-15*2.835,H-27*2.835,numero)
    c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica",8)
    c.drawRightString(W-15*2.835,H-33*2.835,f"Date: {now}")

def draw_footer(c, W, colors, numero, now,
                S_NOM="SOFEM", S_TAG="Partenaire des Briqueteries",
                S_ADDR="Route Sidi Salem 2.5KM", S_VILLE="Sfax",
                S_WEB="sofem-tn.com", S_MF="000000000/A/M/000",
                PDF_PIED="SOFEM MES v6.0 · SMARTMOVE"):
    RED=colors.HexColor("#D42B2B"); GRAY=colors.HexColor("#6B7280"); LIGHT=colors.HexColor("#F9FAFB")
    c.setFillColor(LIGHT); c.rect(0,0,W,14*2.835,fill=1,stroke=0)
    c.setFillColor(RED);   c.rect(0,14*2.835,W,0.8*2.835,fill=1,stroke=0)
    c.setFillColor(GRAY);  c.setFont("Helvetica-Bold",7); c.drawString(15*2.835,9*2.835,f"{S_NOM} · {S_TAG}")
    c.setFillColor(colors.HexColor("#9CA3AF")); c.setFont("Helvetica",7)
    c.drawString(15*2.835,5*2.835,f"{S_ADDR} · {S_VILLE} · {S_WEB} · MF: {S_MF}")
    c.drawRightString(W-15*2.835,9*2.835,f"{numero} · {now}")
    c.drawRightString(W-15*2.835,5*2.835,PDF_PIED)


def montant_en_toutes_lettres_fr(amount: float) -> str:
    """Return amount in French words as 'X dinars et Y millimes'.

    amount: float expressed in TND (with up to 3 decimals for millimes)
    """
    try:
        amt = round(float(amount), 3)
    except Exception:
        return ""
    entier = int(math.floor(abs(amt)))
    milli = int(round((abs(amt) - entier) * 1000))
    # Normalize milli (e.g., 1000 -> carry)
    if milli == 1000:
        entier += 1
        milli = 0

    # Use num2words for French
    parts = []
    parts.append(f"{num2words(entier, lang='fr')} {'dinar' if entier==1 else 'dinars'}")
    if milli:
        parts.append(f"{num2words(milli, lang='fr')} {'millime' if milli==1 else 'millimes'}")

    sign = "-" if amt < 0 else ""
    if parts:
        return sign + " et ".join(parts)
    return sign + f"{num2words(0, lang='fr')} dinars"

# ── SINGLE OF FACTURE ─────────────────────────────────────
@router.get("/{of_id}")
def get_facture(of_id: int, user=Depends(get_pdf_user), type: str = "interne", db=Depends(get_db)):
    # ── RBAC Phase 2: Only ADMIN, MANAGER, and FINANCE can generate factures ──
    user_role = user.get("role") if user else None
    allowed_roles = ["ADMIN", "MANAGER", "FINANCE"]
    if user_role not in allowed_roles:
        raise HTTPException(403, f"Accès refusé. Rôles autorisés: {', '.join(allowed_roles)}")
    
    of = get_of_data(of_id, db)
    # Load settings
    cfg = get_all_settings(db)
    S_NOM  = cfg.get("societe_nom",       "SOFEM")
    S_TAG  = cfg.get("societe_tagline",   "Partenaire des Briqueteries")
    S_ADDR = cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM")
    S_VILLE= cfg.get("societe_ville",     "Sfax")
    S_TEL  = cfg.get("societe_telephone", "+216 74 469 181")
    S_MF   = cfg.get("societe_mf",        "000000000/A/M/000")
    S_WEB  = cfg.get("societe_website",   "sofem-tn.com")
    TVA_RATE = float(cfg.get("tva_rate",  19)) / 100
    FODEC_RATE = float(cfg.get("fodec_rate", 1)) / 100
    TIMBRE_MONTANT = float(cfg.get("timbre_montant", 1.0))
    PDF_PIED = cfg.get("pdf_pied_custom", "SOFEM MES v6.0 · SMARTMOVE")

    if of["statut"] != "COMPLETED":
        raise HTTPException(400, "Facture disponible uniquement pour les OFs terminés")

    # Block client invoice if product has no price
    if type == "client":
        prix = float(of.get("prix_vente_ht") or 0)
        if prix <= 0:
            raise HTTPException(
                422,
                f"Impossible de générer la facture client : le produit «{of.get('produit_nom','—')}» "
                f"n'a pas de prix défini. Veuillez définir le prix dans la fiche produit avant de générer la facture."
            )
    # Fetch actual BOM for this OF (of_bom table), fallback to product BOM
    materiaux = serialize(q(db, """
        SELECT m.nom, m.code, m.unite,
               ob.quantite_planifiee AS quantite_estimee
        FROM of_bom ob
        JOIN materiaux m ON m.id = ob.materiau_id
        WHERE ob.of_id = %s
        ORDER BY m.nom
    """, (of_id,)))
    # If of_bom is empty, fall back to product BOM × quantite
    if not materiaux:
        materiaux = serialize(q(db, """
            SELECT m.nom, m.code, m.unite,
                   ROUND(b.quantite_par_unite * %s, 3) AS quantite_estimee
            FROM bom b
            JOIN materiaux m ON m.id = b.materiau_id
            JOIN produits p ON p.id = b.produit_id
            JOIN ordres_fabrication o ON o.produit_id = p.id
            WHERE o.id = %s
            ORDER BY m.nom
        """, (of["quantite"], of_id)))



    W, H = A4
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    now = datetime.now().strftime("%d / %m / %Y")
    fac_num = f"FAC-{of['numero'].replace('OF-','')}"
    suffix = "-INTERNE" if type == "interne" else "-CLIENT"
    c.setTitle(f"Facture {fac_num}{suffix}")
    c.setAuthor(S_NOM)
    c.setSubject("Facture de vente — SOFEM MES")
    RED=colors.HexColor("#D42B2B"); DARK=colors.HexColor("#111"); GRAY=colors.HexColor("#6B7280")
    LIGHT=colors.HexColor("#F9FAFB"); WHITE=colors.white; BORDER=colors.HexColor("#E5E7EB")
    GREEN=colors.HexColor("#16a34a")

    draw_header(c, W, H, colors, "FACTURE", fac_num+suffix, now)

    FOOTER_H = 14*2.835   # footer height in points
    SAFE_Y   = FOOTER_H + 30*mm  # trigger new page below this

    page_num = [1]

    def fac_draw_footer():
        draw_footer(c,W,colors,fac_num+suffix,now,S_NOM,S_TAG,S_ADDR,S_VILLE,S_WEB,S_MF,PDF_PIED)

    def fac_new_page():
        fac_draw_footer()
        c.showPage()
        page_num[0] += 1
        # Mini continuation header
        c.setFillColor(colors.HexColor("#F9FAFB")); c.rect(0, H-12*mm, W, 12*mm, fill=1, stroke=0)
        c.setFillColor(colors.HexColor("#D42B2B")); c.rect(0, H-13*mm, W, 1*mm, fill=1, stroke=0)
        c.setFillColor(colors.HexColor("#111")); c.setFont("Helvetica-Bold", 9)
        c.drawString(15*mm, H-8*mm, f"{S_NOM}  ·  FACTURE {fac_num+suffix}  (suite)")
        c.setFillColor(colors.HexColor("#6B7280")); c.setFont("Helvetica", 7)
        c.drawRightString(W-15*mm, H-8*mm, f"Page {page_num[0]}")
        return H - 18*mm

    # Info band
    y = H - 63*mm
    c.setFillColor(LIGHT); c.rect(0,y,W,22*mm,fill=1,stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.line(0,y,W,y); c.line(0,y+22*mm,W,y+22*mm)

    def icol(lbl,val,sub,x):
        c.setFillColor(GRAY); c.setFont("Helvetica-Bold",7); c.drawString(x,y+18*mm,lbl.upper())
        c.setFillColor(DARK); c.setFont("Helvetica-Bold",10); c.drawString(x,y+13*mm,str(val)[:30])
        c.setFillColor(GRAY); c.setFont("Helvetica",7.5)
        for i,line in enumerate(str(sub).split('\n')):
            c.drawString(x,y+8*mm-i*4*mm,line[:40])

    icol("OF",of["numero"],f"Créé: {str(of.get('created_at',''))[:10]}",15*mm)
    icol("Produit",of["produit_nom"],f"Code: {of.get('produit_code','—')}\nAtelier: {of.get('atelier','—')}",75*mm)
    # Prefer showing BL numbers only (user-visible), not internal DB IDs
    bl_nums_label = ", ".join([b.get("numero", "—") for b in of.get("bls", [])]) if of.get("bls") else "—"
    icol("BL N°", bl_nums_label, f"BL lié(s): {len(of.get('bls') or [])}",145*mm)

    # KPIs
    y_kpi = y - 18*mm
    kpis=[("QUANTITÉ PRODUITE",f"{str(float(of.get('quantite') or 0))} pcs",RED),("CLIENT",str(of.get('client_nom') or "—"),DARK),("N° FACTURE",fac_num+suffix,DARK)]
    bw=(W-30*mm)/3
    for i,(lbl,val,col) in enumerate(kpis):
        bx=15*mm+i*bw
        c.setFillColor(LIGHT); c.roundRect(bx,y_kpi,bw-3*mm,14*mm,3,fill=1,stroke=0)
        c.setStrokeColor(BORDER); c.setLineWidth(0.4); c.roundRect(bx,y_kpi,bw-3*mm,14*mm,3,fill=0,stroke=1)
        c.setFillColor(GRAY); c.setFont("Helvetica-Bold",7); c.drawString(bx+3*mm,y_kpi+10*mm,lbl)
        c.setFillColor(col); c.setFont("Helvetica-Bold",11); c.drawString(bx+3*mm,y_kpi+4*mm,val)

    y_cur = y_kpi - 10*mm

    def sec_title(title, y):
        c.setFillColor(RED); c.rect(15*mm,y-0.5*mm,3*mm,5*mm,fill=1,stroke=0)
        c.setFillColor(DARK); c.setFont("Helvetica-Bold",9); c.drawString(20*mm,y,title)
        return y - 8*mm

    if type == "interne":
        y_cur = sec_title("ÉTAPES DE PRODUCTION", y_cur)
        cols_e=[15*mm,75*mm,130*mm,175*mm]
        c.setFillColor(DARK); c.rect(15*mm,y_cur-6*mm,W-30*mm,8*mm,fill=1,stroke=0)
        for i,h in enumerate(["ÉTAPE","STATUT","OPÉRATEUR","DURÉE"]):
            c.setFillColor(WHITE); c.setFont("Helvetica-Bold",7); c.drawString(cols_e[i]+2*mm,y_cur-3*mm,h)
        y_cur-=6*mm
        for idx,e in enumerate(of["etapes"]):
            if y_cur < SAFE_Y:
                y_cur = fac_new_page()
                # re-draw ops table header
                c.setFillColor(DARK); c.rect(15*mm,y_cur-6*mm,W-30*mm,8*mm,fill=1,stroke=0)
                for i,h in enumerate(["ÉTAPE","STATUT","OPÉRATEUR","DURÉE"]):
                    c.setFillColor(WHITE); c.setFont("Helvetica-Bold",7); c.drawString(cols_e[i]+2*mm,y_cur-3*mm,h)
                y_cur-=6*mm
            sn = e.get("etape") or e.get("operation_nom","—")
            rh=8*mm; y_cur-=rh
            if idx%2==0: c.setFillColor(LIGHT); c.rect(15*mm,y_cur,W-30*mm,rh,fill=1,stroke=0)
            duree = "—"
            try:
                if e.get("duree_reelle"):
                    mins = int(e.get("duree_reelle") or 0)
                    duree = f"{mins//60}h {mins%60}min" if mins >= 60 else f"{mins} min"
                elif e.get("debut") and e.get("fin"):
                    def parse_dt(d):
                        if isinstance(d, str):
                            return datetime.fromisoformat(d.replace('Z','').replace('T',' '))
                        return d
                    mins = int((parse_dt(e.get("fin")) - parse_dt(e.get("debut"))).total_seconds() / 60)
                    duree = f"{mins//60}h {mins%60}min" if mins >= 60 else f"{mins} min"
            except (ValueError, TypeError):
                pass  # Keep default "—"
            st_icon="✓ TERMINÉ" if e.get("statut")=="COMPLETED" else "⏳ EN COURS" if e.get("statut")=="IN_PROGRESS" else "— EN ATTENTE"
            st_col=GREEN if e.get("statut")=="COMPLETED" else RED if e.get("statut")=="IN_PROGRESS" else GRAY
            c.setFillColor(DARK); c.setFont("Helvetica-Bold",8); c.drawString(cols_e[0]+2*mm,y_cur+2.5*mm,sn)
            c.setFillColor(st_col); c.setFont("Helvetica",7.5); c.drawString(cols_e[1]+2*mm,y_cur+2.5*mm,st_icon)
            c.setFillColor(DARK); c.setFont("Helvetica",7.5); c.drawString(cols_e[2]+2*mm,y_cur+2.5*mm,str(e.get("operateur_nom") or "—")[:20])
            c.setFont("Helvetica-Bold",7.5); c.drawString(cols_e[3]+2*mm,y_cur+2.5*mm,duree)
            c.setStrokeColor(BORDER); c.setLineWidth(0.3); c.line(15*mm,y_cur,W-15*mm,y_cur)

        y_cur-=10*mm
        if y_cur < SAFE_Y + 30*mm: y_cur = fac_new_page()
        y_cur=sec_title("MATÉRIAUX CONSOMMÉS (ESTIMATIF)",y_cur)
        cols_m=[15*mm,100*mm,145*mm,175*mm]
        c.setFillColor(DARK); c.rect(15*mm,y_cur-6*mm,W-30*mm,8*mm,fill=1,stroke=0)
        for i,h in enumerate(["MATÉRIAU","CODE","UNITÉ","QTÉ ESTIMÉE"]):
            c.setFillColor(WHITE); c.setFont("Helvetica-Bold",7); c.drawString(cols_m[i]+2*mm,y_cur-3*mm,h)
        y_cur-=6*mm
        for idx,m in enumerate(materiaux):
            if y_cur < SAFE_Y:
                y_cur = fac_new_page()
                c.setFillColor(DARK); c.rect(15*mm,y_cur-6*mm,W-30*mm,8*mm,fill=1,stroke=0)
                for i,h in enumerate(["MATÉRIAU","CODE","UNITÉ","QTÉ ESTIMÉE"]):
                    c.setFillColor(WHITE); c.setFont("Helvetica-Bold",7); c.drawString(cols_m[i]+2*mm,y_cur-3*mm,h)
                y_cur-=6*mm
            cons=float(m.get("quantite_estimee") or 0)
            rh=8*mm; y_cur-=rh
            if idx%2==0: c.setFillColor(LIGHT); c.rect(15*mm,y_cur,W-30*mm,rh,fill=1,stroke=0)
            c.setFillColor(DARK); c.setFont("Helvetica",7.5)
            c.drawString(cols_m[0]+2*mm,y_cur+2.5*mm,str(m.get("nom",""))[:35])
            c.drawString(cols_m[1]+2*mm,y_cur+2.5*mm,str(m.get("code","—")))
            c.drawString(cols_m[2]+2*mm,y_cur+2.5*mm,str(m.get("unite","—")))
            c.setFont("Helvetica-Bold",7.5); c.drawString(cols_m[3]+2*mm,y_cur+2.5*mm,str(cons))
            c.setStrokeColor(BORDER); c.setLineWidth(0.3); c.line(15*mm,y_cur,W-15*mm,y_cur)

    # ── DÉTAIL FINANCIER — new page only if genuinely not enough space ──
    # Need ~100mm: title(8) + table(22) + totals(30) + sig(40)
    # Only trigger if remaining space < 100mm (absolute from bottom)
    if y_cur < 100*mm:
        y_cur = fac_new_page()

    y_cur-=14*mm
    lbl_sec="DÉTAIL FINANCIER" if type=="interne" else "FACTURE CLIENT"
    y_cur=sec_title(lbl_sec,y_cur)
    qty = float(of.get("quantite") or 1)
    ht = float(of.get('prix_vente_ht') or 0) * qty
    fodec = ht * FODEC_RATE
    # TVA applied on (HT + FODEC)
    tva = (ht + fodec) * TVA_RATE
    ttc = ht + fodec + tva + TIMBRE_MONTANT
    cols_p=[15*mm,90*mm,130*mm,165*mm]
    c.setFillColor(LIGHT); c.rect(15*mm,y_cur-6*mm,W-30*mm,8*mm,fill=1,stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.6); c.rect(15*mm,y_cur-6*mm,W-30*mm,8*mm,fill=0,stroke=1)
    for i,h in enumerate(["DÉSIGNATION","QTÉ","PRIX UNIT. HT","TOTAL HT"]):
        c.setFillColor(DARK); c.setFont("Helvetica-Bold",7); c.drawString(cols_p[i]+2*mm,y_cur-3*mm,h)
    # ── item row with word-wrap for long product names ──
    from reportlab.pdfbase.pdfmetrics import stringWidth as _sw
    desig = f"Fabrication {of.get('produit_nom','—')} — {of.get('numero','—')}"
    desig_col_w = 90*mm - 17*mm
    words = desig.split(); d_lines, cur = [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if _sw(t, 'Helvetica', 8) <= desig_col_w: cur = t
        else:
            if cur: d_lines.append(cur)
            cur = w
    if cur: d_lines.append(cur)
    d_lines = d_lines or [desig]
    item_h = max(8*mm, len(d_lines) * 5*mm + 3*mm)
    y_cur -= 14*mm
    c.setFillColor(LIGHT); c.rect(15*mm, y_cur, W-30*mm, item_h, fill=1, stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.3); c.rect(15*mm, y_cur, W-30*mm, item_h, fill=0, stroke=1)
    c.setFillColor(DARK); c.setFont("Helvetica", 8)
    for li, line in enumerate(d_lines):
        c.drawString(cols_p[0]+2*mm, y_cur + item_h - (li+1)*5*mm + 1*mm, line)
    oth_y = y_cur + item_h/2 - 1.5*mm
    c.drawString(cols_p[1]+2*mm, oth_y, str(float(of.get('quantite') or 0)))
    c.drawString(cols_p[2]+2*mm, oth_y, f"{float(of.get('prix_vente_ht') or 0):.3f} TND")
    c.setFont("Helvetica-Bold",8); c.drawString(cols_p[3]+2*mm, oth_y, f"{ht:.3f} TND")
    y_cur -= (item_h - 8*mm)

    y_cur-=12*mm; bx=W-85*mm
    tva_label = f"TVA ({round(TVA_RATE*100)}%)"
    for lbl,val,bg,fg in [("Total HT",f"{ht:.3f} TND",LIGHT,DARK),(f"Fodec ({round(FODEC_RATE*100, 2)}%)",f"{fodec:.3f} TND",LIGHT,GRAY),(tva_label,f"{tva:.3f} TND",LIGHT,GRAY),("Timbre",f"{TIMBRE_MONTANT:.3f} TND",LIGHT,GRAY),("TOTAL TTC",f"{ttc:.3f} TND",WHITE,DARK)]:
        rh=9*mm if lbl!="TOTAL TTC" else 11*mm
        is_ttc = lbl == "TOTAL TTC"
        c.setFillColor(bg); c.rect(bx,y_cur-rh,W-15*mm-bx,rh,fill=1,stroke=0)
        if is_ttc:
            c.setStrokeColor(DARK); c.setLineWidth(1.2); c.rect(bx,y_cur-rh,W-15*mm-bx,rh,fill=0,stroke=1)
        else:
            c.setStrokeColor(BORDER); c.setLineWidth(0.4); c.line(bx,y_cur-rh,W-15*mm,y_cur-rh)
        c.setFillColor(fg); c.setFont("Helvetica-Bold",9 if not is_ttc else 11)
        c.drawString(bx+3*mm,y_cur-rh+3*mm,lbl); c.drawRightString(W-17*mm,y_cur-rh+3*mm,val)
        y_cur-=rh

    # Montant en toutes lettres (FR, dinar(s)/millime(s))
    try:
        montant_lettres = montant_en_toutes_lettres_fr(ttc)
        c.setFillColor(DARK); c.setFont("Helvetica-Bold",10)
        c.drawString(15*mm, y_cur-8*mm, f"Arrêtée la facture présente à la somme de: {montant_lettres}")
        y_cur -= 12*mm
    except Exception:
        pass

    # Signature
    y_sig=y_cur-16*mm
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.roundRect(W-75*mm,y_sig-22*mm,60*mm,22*mm,3,fill=0,stroke=1)
    c.setFillColor(GRAY); c.setFont("Helvetica",8); c.drawCentredString(W-45*mm,y_sig-6*mm,"Signature & Cachet")
    c.line(W-70*mm,y_sig-18*mm,W-20*mm,y_sig-18*mm)

    fac_draw_footer()
    c.save(); buf.seek(0)
    return StreamingResponse(io.BytesIO(buf.read()),media_type="application/pdf",
        headers={"Content-Disposition":f'inline; filename="{fac_num}{suffix}.pdf"'})

# ── MULTI-OF GROUPED CLIENT INVOICE ──────────────────────
class MultiOFRequest(BaseModel):
    of_ids: List[int]

@router.post("/grouped")
def get_facture_groupee(data: MultiOFRequest, user=Depends(get_pdf_user), db=Depends(get_db)):
    # ── RBAC Phase 2: Only ADMIN, MANAGER, and FINANCE can generate grouped factures ──
    user_role = user.get("role") if user else None
    allowed_roles = ["ADMIN", "MANAGER", "FINANCE"]
    if user_role not in allowed_roles:
        raise HTTPException(403, f"Accès refusé. Rôles autorisés: {', '.join(allowed_roles)}")
    
    if not data.of_ids:
        raise HTTPException(400, "Aucun OF sélectionné")

    ofs = []
    for oid in data.of_ids:
        of = get_of_data(oid, db)
        if of["statut"] != "COMPLETED":
            raise HTTPException(400, f"OF {of['numero']} n'est pas terminé")
        if float(of.get("prix_vente_ht") or 0) <= 0:
            raise HTTPException(
                422,
                f"Impossible de générer la facture groupée : le produit «{of.get('produit_nom','—')}» "
                f"(OF {of.get('numero','—')}) n'a pas de prix défini."
            )
        ofs.append(of)

    # Load company settings for footer
    cfg = get_all_settings(db)
    S_NOM   = cfg.get("societe_nom",       "SOFEM")
    S_TAG   = cfg.get("societe_tagline",   "Partenaire des Briqueteries")
    S_ADDR  = cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM")
    S_VILLE = cfg.get("societe_ville",     "Sfax")
    S_WEB   = cfg.get("societe_website",   "sofem-tn.com")
    S_MF    = cfg.get("societe_mf",        "000000000/A/M/000")
    PDF_PIED = cfg.get("pdf_pied_custom",  "SOFEM MES v6.0 · SMARTMOVE")
    TVA_RATE  = float(cfg.get("tva_rate", 19)) / 100
    FODEC_RATE = float(cfg.get("fodec_rate", 1)) / 100
    TIMBRE_MONTANT = float(cfg.get("timbre_montant", 1.0))


    W, H = A4
    buf = io.BytesIO()
    now = datetime.now().strftime("%d / %m / %Y")
    fac_num = f"FAC-GROUP-{datetime.now().strftime('%Y%m%d%H%M')}"
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Facture groupée {fac_num}")
    c.setAuthor(S_NOM)
    c.setSubject("Facture groupée de vente — SOFEM MES")
    RED=colors.HexColor("#D42B2B"); DARK=colors.HexColor("#111"); GRAY=colors.HexColor("#6B7280")
    LIGHT=colors.HexColor("#F9FAFB"); WHITE=colors.white; BORDER=colors.HexColor("#E5E7EB")
    GREEN=colors.HexColor("#16a34a")
    total_ht  = sum(float(of.get('prix_vente_ht') or 0) * float(of.get("quantite") or 1) for of in ofs)
    total_fodec = round(total_ht * FODEC_RATE, 3)
    # Apply TVA on (Total HT + Total FODEC)
    total_tva = round((total_ht + total_fodec) * TVA_RATE, 3)
    total_ttc = round(total_ht + total_fodec + total_tva + TIMBRE_MONTANT, 3)

    draw_header(c,W,H,colors,"facture",fac_num,now)

    y=H-63*mm
    c.setFillColor(LIGHT); c.rect(0,y,W,16*mm,fill=1,stroke=0)
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.line(0,y,W,y); c.line(0,y+16*mm,W,y+16*mm)
    c.setFillColor(GRAY);  c.setFont("Helvetica-Bold",7); c.drawString(15*mm,y+12*mm,"CLIENT")
    c.setFillColor(DARK);  c.setFont("Helvetica-Bold",11); c.drawString(15*mm,y+7*mm,"SOFEM")
    c.setFillColor(GRAY);  c.setFont("Helvetica",8); c.drawString(15*mm,y+3*mm,"Route Sidi Salem 2.5KM · Sfax · +216 74 469 181")
    c.setFillColor(GRAY);  c.setFont("Helvetica-Bold",7); c.drawRightString(W-15*mm,y+12*mm,f"{len(ofs)} ORDRES FACTURÉS")
    c.setFillColor(DARK);  c.setFont("Helvetica-Bold",11); c.drawRightString(W-15*mm,y+7*mm,f"TOTAL TTC: {total_ttc:.3f} TND")

    y_cur=y-14*mm
    c.setFillColor(RED); c.rect(15*mm,y_cur-0.5*mm,3*mm,5*mm,fill=1,stroke=0)
    c.setFillColor(DARK); c.setFont("Helvetica-Bold",9); c.drawString(20*mm,y_cur,"DÉTAIL DES ORDRES DE FABRICATION")
    y_cur-=10*mm

    cols=[15*mm,65*mm,115*mm,140*mm,165*mm]
    hdrs=["N° OF","PRODUIT","QTÉ","PRIX UNIT. HT","TOTAL HT"]
    c.setFillColor(DARK); c.rect(15*mm,y_cur-6*mm,W-30*mm,8*mm,fill=1,stroke=0)
    for i,h in enumerate(hdrs):
        c.setFillColor(WHITE); c.setFont("Helvetica-Bold",7.5); c.drawString(cols[i]+2*mm,y_cur-3*mm,h)
    y_cur-=6*mm

    for idx,of in enumerate(ofs):
        qty = float(of.get("quantite") or 1)
        ht=float(of.get('prix_vente_ht') or 0)*qty; rh=8*mm; y_cur-=rh
        if idx%2==0: c.setFillColor(LIGHT); c.rect(15*mm,y_cur,W-30*mm,rh,fill=1,stroke=0)
        c.setFillColor(RED);  c.setFont("Helvetica-Bold",8); c.drawString(cols[0]+2*mm,y_cur+2.5*mm,str(of.get("numero","—")))
        c.setFillColor(DARK); c.setFont("Helvetica",8)
        c.drawString(cols[1]+2*mm,y_cur+2.5*mm,str(of.get("produit_nom","—"))[:25])
        c.drawString(cols[2]+2*mm,y_cur+2.5*mm,str(float(of.get('quantite') or 0)))
        c.drawString(cols[3]+2*mm,y_cur+2.5*mm,f"{float(of.get('prix_vente_ht') or 0):.3f}")
        c.setFont("Helvetica-Bold",8); c.drawString(cols[4]+2*mm,y_cur+2.5*mm,f"{ht:.3f} TND")
        c.setStrokeColor(BORDER); c.setLineWidth(0.3); c.line(15*mm,y_cur,W-15*mm,y_cur)

    # BL references section for grouped invoices
    y_cur -= 6*mm
    c.setFillColor(RED); c.rect(15*mm,y_cur-0.5*mm,3*mm,5*mm,fill=1,stroke=0)
    c.setFillColor(DARK); c.setFont("Helvetica-Bold",9); c.drawString(20*mm,y_cur,"BONS DE LIVRAISON LIÉS")
    y_cur -= 8*mm
    c.setFillColor(DARK); c.rect(15*mm,y_cur-6*mm,W-30*mm,8*mm,fill=1,stroke=0)
    for i,h in enumerate(["N° OF","N° BL"]):
        c.setFillColor(WHITE); c.setFont("Helvetica-Bold",7.5); c.drawString([15*mm,130*mm][i]+2*mm,y_cur-3*mm,h)
    y_cur -= 6*mm
    for idx,of in enumerate(ofs):
        bls = of.get("bls") or []
        bl_label = ", ".join([b.get("numero", "—") for b in bls]) if bls else "—"
        rh = 8*mm
        y_cur -= rh
        if idx % 2 == 0:
            c.setFillColor(LIGHT); c.rect(15*mm,y_cur,W-30*mm,rh,fill=1,stroke=0)
        c.setFillColor(RED); c.setFont("Helvetica-Bold",8); c.drawString(17*mm,y_cur+2.5*mm,str(of.get("numero","—")))
        c.setFillColor(DARK); c.setFont("Helvetica",8); c.drawString(132*mm,y_cur+2.5*mm,bl_label[:30])
        c.setStrokeColor(BORDER); c.setLineWidth(0.3); c.line(15*mm,y_cur,W-15*mm,y_cur)

    # Totals
    y_cur-=14*mm; bx=W-85*mm
    for lbl,val,bg,fg in [("Total HT",f"{total_ht:.3f} TND",LIGHT,DARK),(f"Fodec ({round(FODEC_RATE*100, 2)}%)",f"{total_fodec:.3f} TND",LIGHT,GRAY),(f"TVA ({round(float(cfg.get('tva_rate', 19)))}%)",f"{total_tva:.3f} TND",LIGHT,GRAY),("Timbre",f"{TIMBRE_MONTANT:.3f} TND",LIGHT,GRAY),("TOTAL TTC",f"{total_ttc:.3f} TND",WHITE,DARK)]:
        rh=9*mm if lbl!="TOTAL TTC" else 12*mm
        is_ttc = lbl == "TOTAL TTC"
        c.setFillColor(bg); c.rect(bx,y_cur-rh,W-15*mm-bx,rh,fill=1,stroke=0)
        if is_ttc:
            c.setStrokeColor(DARK); c.setLineWidth(1.2); c.rect(bx,y_cur-rh,W-15*mm-bx,rh,fill=0,stroke=1)
        else:
            c.setStrokeColor(BORDER); c.setLineWidth(0.4); c.line(bx,y_cur-rh,W-15*mm,y_cur-rh)
        c.setFillColor(fg); c.setFont("Helvetica-Bold",9 if not is_ttc else 12)
        c.drawString(bx+3*mm,y_cur-rh+3*mm,lbl); c.drawRightString(W-17*mm,y_cur-rh+3*mm,val)
        y_cur-=rh

    # Montant en toutes lettres (FR, dinar(s)/millime(s)) for grouped invoice
    try:
        montant_lettres = montant_en_toutes_lettres_fr(total_ttc)
        c.setFillColor(GRAY); c.setFont("Helvetica",8)
        c.drawString(15*mm, y_cur-8*mm, f"Arrêtée la facture présente à la somme de: {montant_lettres}")
        y_cur -= 12*mm
    except Exception:
        pass

    # Signature
    y_sig=y_cur-16*mm
    c.setStrokeColor(BORDER); c.setLineWidth(0.5)
    c.roundRect(W-75*mm,y_sig-22*mm,60*mm,22*mm,3,fill=0,stroke=1)
    c.setFillColor(GRAY); c.setFont("Helvetica",8); c.drawCentredString(W-45*mm,y_sig-6*mm,"Signature & Cachet")
    c.line(W-70*mm,y_sig-18*mm,W-20*mm,y_sig-18*mm)

    draw_footer(c,W,colors,fac_num,now,S_NOM,S_TAG,S_ADDR,S_VILLE,S_WEB,S_MF,PDF_PIED)
    c.save(); buf.seek(0)
    return StreamingResponse(io.BytesIO(buf.read()),media_type="application/pdf",
        headers={"Content-Disposition":f'inline; filename="{fac_num}.pdf"'})
