"""
SOFEM — Factures de vente depuis les BL (ventes depuis le stock)

An invoice gathers one or several delivered stock BLs of ONE customer. Its lines
are copied from the BL lines (delivered quantity, price, discount, VAT rate,
FODEC flag), so one invoice can mix VAT rates (e.g. exempt, 7 %, 19 %).

    HT line   = qty × PU × (1 − remise)
    FODEC     = HT × fodec% (lines subject to FODEC only)
    TVA line  = (HT + FODEC) × taux
    TTC       = Σ(HT + FODEC + TVA) + timbre (once per invoice)

A BL is invoiced at most once (bons_livraison.facture_id). Cancelling or deleting
the invoice frees its BLs. The OF-based invoices (routes/factures.py) are untouched.
"""
import io
import logging
from collections import OrderedDict
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from auth import get_current_user, get_pdf_user, require_pdf_roles, require_roles_decorator
from database import exe, get_db, invoice_numero, log_activity, preview_rollback, q, serialize, temp_numero
from routes.settings import get_all_settings
from routes.ventes_stock import D, company_rates, line_amounts, tx, _rows, _user_nom

logger = logging.getLogger("sofem-factures-bl")
router = APIRouter(prefix="/api/factures", tags=["factures-bl"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]


class FactureFromBLs(BaseModel):
    bl_ids: List[int]
    date_facture: Optional[date] = None
    date_echeance: Optional[date] = None
    notes: Optional[str] = None


class EstimateBLs(BaseModel):
    bl_ids: List[int]


# ════════════════════════════════════════════════════════════════
#  BLs waiting for an invoice
# ════════════════════════════════════════════════════════════════

_TO_INVOICE_SQL = """
    FROM bons_livraison bl
    LEFT JOIN clients c ON c.id = bl.client_id
    LEFT JOIN commandes_client cc ON cc.id = bl.commande_id
    LEFT JOIN factures f ON f.id = bl.facture_id
    WHERE bl.type_bl = 'STOCK'
      AND bl.statut IN ('LIVRE','LIVRE_PARTIEL')
      AND (bl.facture_id IS NULL OR f.statut = 'ANNULEE')
"""


@router.get("/bl-a-facturer", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def bl_a_facturer(client_id: Optional[int] = None, db=Depends(get_db)):
    """Delivered stock BLs not yet invoiced (optionally one customer), and counts per customer."""
    params, extra = [], ""
    if client_id:
        extra, params = " AND bl.client_id = %s", [client_id]
    rows = q(db, f"""
        SELECT bl.id, bl.numero, bl.client_id, c.nom AS client_nom, bl.date_livraison, bl.statut,
               bl.montant_ht, bl.montant_tva, bl.montant_ttc, cc.numero AS commande_numero
        {_TO_INVOICE_SQL} {extra}
        ORDER BY c.nom, bl.date_livraison, bl.id
    """, params)
    counts = q(db, f"""
        SELECT bl.client_id, c.nom AS client_nom, COUNT(*) AS nb_bl, COALESCE(SUM(bl.montant_ttc), 0) AS montant_ttc
        {_TO_INVOICE_SQL}
        GROUP BY bl.client_id, c.nom ORDER BY c.nom
    """)
    return {"bls": serialize(_rows(rows)), "clients": serialize(_rows(counts))}


def _load_bls(cur, bl_ids, lock=False):
    ids = sorted({int(i) for i in bl_ids or []})
    if not ids:
        raise HTTPException(400, "Choisissez au moins un BL")
    cur.execute(f"""SELECT bl.*, f.statut AS facture_statut, f.numero AS facture_numero
                    FROM bons_livraison bl LEFT JOIN factures f ON f.id = bl.facture_id
                    WHERE bl.id = ANY(%s) ORDER BY bl.date_livraison, bl.id
                    {'FOR UPDATE OF bl' if lock else ''}""", (ids,))
    bls = cur.fetchall()
    if len(bls) != len(ids):
        raise HTTPException(404, "BL introuvable")
    clients = {b["client_id"] for b in bls}
    if len(clients) != 1 or None in clients:
        raise HTTPException(400, "Tous les BL doivent être du même client")
    for b in bls:
        if b.get("type_bl") != "STOCK":
            raise HTTPException(400, f"{b['numero']}: BL d'OF, facturez-le depuis son OF")
        if b["statut"] not in ("LIVRE", "LIVRE_PARTIEL"):
            raise HTTPException(409, f"{b['numero']}: BL non livré (statut {b['statut']})")
        if b.get("facture_id") and b.get("facture_statut") != "ANNULEE":
            raise HTTPException(409, f"{b['numero']} est déjà sur la facture {b['facture_numero']}")
    return bls


def _build_lines(cur, bls, cfg, regime=None):
    """Invoice lines + totals from the BLs' delivered lines. ``regime`` (fiscal.regime_of):
    exempt / suspended / export customers get no VAT; export also no FODEC and no stamp."""
    _, fodec_rate, timbre = company_rates(cfg)
    regime = regime or {}
    if regime.get("sans_timbre"):
        timbre = Decimal("0.000")
    cur.execute("""SELECT * FROM bl_lignes WHERE bl_id = ANY(%s) AND COALESCE(quantite_livree, 0) > 0
                   ORDER BY bl_id, id""", ([b["id"] for b in bls],))
    lignes, tot = [], {"montant_ht": Decimal(0), "montant_fodec": Decimal(0), "montant_tva": Decimal(0)}
    recap = OrderedDict()
    for l in cur.fetchall():
        l = dict(l)
        if regime.get("sans_tva"):
            l["taux_tva"] = Decimal(0)
        if regime.get("sans_fodec"):
            l["soumis_fodec"] = False
        a = line_amounts(l["quantite_livree"], l["prix_unitaire_ht"], l["remise_pct"], l["taux_tva"],
                         l["soumis_fodec"], fodec_rate)
        lignes.append({**{k: l[k] for k in ("bl_id", "produit_id", "designation", "unite", "prix_unitaire_ht",
                                            "remise_pct", "taux_tva", "soumis_fodec")},
                       "bl_ligne_id": l["id"], "quantite": D(l["quantite_livree"]), **a})
        for k in tot:
            tot[k] += a[k]
        key = D(l["taux_tva"]).normalize()
        r = recap.setdefault(key, {"taux_tva": D(l["taux_tva"]), "base": Decimal(0), "montant_tva": Decimal(0)})
        r["base"] += a["montant_ht"] + a["montant_fodec"]
        r["montant_tva"] += a["montant_tva"]
    if not lignes:
        raise HTTPException(400, "Les BL choisis n'ont aucune quantité livrée")
    tot["timbre"] = timbre
    tot["montant_ttc"] = tot["montant_ht"] + tot["montant_fodec"] + tot["montant_tva"] + timbre
    return lignes, tot, sorted(recap.values(), key=lambda r: r["taux_tva"])


def _f(d):
    return {k: (float(v) if isinstance(v, Decimal) else v) for k, v in d.items()}


@router.post("/estimate-bls", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def estimate_bls(data: EstimateBLs, db=Depends(get_db)):
    """What the invoice would be, without saving anything."""
    cfg = get_all_settings(db)
    from fiscal import client_regime
    with tx(db) as cur:
        bls = _load_bls(cur, data.bl_ids)
        regime = client_regime(cur, bls[0]["client_id"], date.today(), strict=False)
        lignes, tot, recap = _build_lines(cur, bls, cfg, regime)
    return serialize({"totaux": _f(tot), "tva_recap": [_f(r) for r in recap],
                      "regime_tva": regime["regime"], "mention_fiscale": regime["mention"],
                      "lignes": [_f(l) for l in lignes], "bls": [b["numero"] for b in bls]})


@router.post("/from-bls", status_code=201, dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def create_facture_from_bls(data: FactureFromBLs, request: Request,
                            user=Depends(get_current_user), db=Depends(get_db)):
    cfg = get_all_settings(db)
    try:
        delai = int(float(cfg.get("delai_paiement_jours", 30)))
    except Exception:
        delai = 30
    date_facture = data.date_facture or date.today()
    date_echeance = data.date_echeance or (date_facture + timedelta(days=delai))
    if date_echeance < date_facture:
        raise HTTPException(400, "L'échéance est avant la date de facture")
    from routes.tresorerie_comptes import check_periode
    check_periode(db, date_facture, "La facture")
    from fiscal import client_regime
    with tx(db) as cur:
        bls = _load_bls(cur, data.bl_ids, lock=True)
        client_id = bls[0]["client_id"]
        regime = client_regime(cur, client_id, date_facture)
        lignes, tot, recap = _build_lines(cur, bls, cfg, regime)
        cur.execute("SELECT nom, delai_paiement_jours FROM clients WHERE id=%s", (client_id,))
        client = cur.fetchone() or {}
        if not data.date_echeance and client.get("delai_paiement_jours") is not None:
            date_echeance = date_facture + timedelta(days=int(client["delai_paiement_jours"]))
        from routes.factures import provisional_placeholder, draft_numero
        numero = provisional_placeholder()
        # Header rate: the only rate, or the highest one when the invoice mixes rates
        # (the per-rate breakdown is in facture_lignes / the PDF recap).
        taux_header = max(r["taux_tva"] for r in recap)
        bl_nums = ", ".join(b["numero"] for b in bls)
        notes = (data.notes or "").strip() or f"BL: {bl_nums}"
        cur.execute("""
            INSERT INTO factures (numero, source, client_id, client_nom, date_facture, date_echeance,
                                  montant_ht, montant_fodec, taux_tva, montant_tva, timbre, montant_ttc,
                                  montant_paye, statut, notes, created_by, regime_tva, mention_fiscale)
            VALUES (%s,'BL',%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,0,'BROUILLON',%s,%s,%s,%s) RETURNING id
        """, (numero, client_id, client.get("nom"), date_facture, date_echeance,
              tot["montant_ht"], tot["montant_fodec"], taux_header, tot["montant_tva"], tot["timbre"],
              tot["montant_ttc"], notes, user.get("id"), regime["regime"], regime["mention"]))
        fid = cur.fetchone()["id"]
        numero = draft_numero(cur, fid)
        cur.execute("UPDATE factures SET numero=%s WHERE id=%s", (numero, fid))
        for l in lignes:
            cur.execute("""
                INSERT INTO facture_lignes (facture_id, bl_id, bl_ligne_id, produit_id, designation, unite,
                                            quantite, prix_unitaire_ht, remise_pct, montant_ht, soumis_fodec,
                                            montant_fodec, taux_tva, montant_tva, montant_ttc)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
            """, (fid, l["bl_id"], l["bl_ligne_id"], l["produit_id"], l["designation"], l["unite"],
                  l["quantite"], l["prix_unitaire_ht"], l["remise_pct"], l["montant_ht"], l["soumis_fodec"],
                  l["montant_fodec"], l["taux_tva"], l["montant_tva"], l["montant_ttc"]))
        cur.execute("UPDATE bons_livraison SET facture_id=%s WHERE id = ANY(%s)", (fid, [b["id"] for b in bls]))
    try:
        log_activity(db, action="FACTURE_CREATE", entity_type="FACTURE", entity_id=fid, entity_numero=numero,
                     user_id=user.get("id"), user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request.client else None,
                     changes_summary=f"Facture {numero} créée depuis {bl_nums} — {float(tot['montant_ttc']):.3f} TND TTC")
    except Exception as e:
        logger.warning(f"log_activity failed for facture {numero}: {e}")
    from routes.creances_ext import auto_retenue
    auto_retenue(db, fid, user)
    return facture_detail(db, fid)


# ════════════════════════════════════════════════════════════════
#  Detail (lines + VAT recap) — used by GET /api/factures/{id}
# ════════════════════════════════════════════════════════════════

def facture_lignes_and_recap(db, facture_id: int):
    lignes = serialize(_rows(q(db, """
        SELECT fl.*, bl.numero AS bl_numero FROM facture_lignes fl
        LEFT JOIN bons_livraison bl ON bl.id = fl.bl_id
        WHERE fl.facture_id = %s ORDER BY fl.id
    """, (facture_id,))))
    recap = serialize(_rows(q(db, """
        SELECT taux_tva, SUM(montant_ht + montant_fodec) AS base, SUM(montant_tva) AS montant_tva
        FROM facture_lignes WHERE facture_id = %s GROUP BY taux_tva ORDER BY taux_tva
    """, (facture_id,))))
    bls = serialize(_rows(q(db, """
        SELECT DISTINCT bl.id, bl.numero, bl.date_livraison
        FROM facture_lignes fl JOIN bons_livraison bl ON bl.id = fl.bl_id
        WHERE fl.facture_id = %s ORDER BY bl.date_livraison, bl.id
    """, (facture_id,))))
    return lignes, recap, bls


def facture_detail(db, facture_id: int):
    f = q(db, """
        SELECT f.*, COALESCE(c.nom, f.client_nom, 'Inconnu') AS client_name,
               c.matricule_fiscal, c.adresse AS client_adresse, c.ville AS client_ville,
               c.telephone AS client_tel, (f.montant_ttc - f.montant_paye) AS reste_a_payer
        FROM factures f LEFT JOIN clients c ON c.id = f.client_id WHERE f.id = %s
    """, (facture_id,), fetch_one=True)
    if not f:
        raise HTTPException(404, "Facture introuvable")
    f = serialize(f)
    f["lignes"], f["tva_recap"], f["bls"] = facture_lignes_and_recap(db, facture_id)
    f["retenue"] = serialize(q(db, """SELECT * FROM retenues_clients WHERE facture_id=%s AND statut<>'ANNULE'
                                      ORDER BY id DESC LIMIT 1""", (facture_id,), fetch_one=True))
    return f


# ════════════════════════════════════════════════════════════════
#  PDF of an invoice with lines
# ════════════════════════════════════════════════════════════════

@router.get("/{facture_id}/pdf")
def facture_pdf(facture_id: int, user=Depends(require_pdf_roles(FINANCE_ROLES)), db=Depends(get_db)):
    from routes.devis import _load_cfg, _pdf_colors, _draw_client_block, _draw_notes, _draw_signature
    from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
    f = facture_detail(db, facture_id)
    if not f["lignes"]:
        raise HTTPException(400, "Facture sans lignes: imprimez-la depuis son OF")
    cfg, s = _load_cfg(db)
    co = _pdf_colors()
    W, H = A4
    buf = io.BytesIO()
    numero = f["numero"]
    now = datetime.now().strftime("%d / %m / %Y")
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Facture {numero}")
    SAFE_Y = 44 * mm

    def footer():
        draw_footer(c, W, colors, numero, now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"], s["mf"], s["pied"])

    def new_page():
        footer(); c.showPage()
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
        c.drawString(15 * mm, H - 12 * mm, f"{s['nom']}  ·  FACTURE {numero}  (suite)")
        return H - 20 * mm

    title = "FACTURE" if f["statut"] != "BROUILLON" else "FACTURE (BROUILLON)"
    draw_header(c, W, H, colors, title, numero, now)
    y = H - 63 * mm
    _draw_client_block(c, W, y, {"nom": f["client_name"], "adresse": f.get("client_adresse"),
                                 "ville": f.get("client_ville"), "telephone": f.get("client_tel"),
                                 "matricule_fiscal": f.get("matricule_fiscal")}, co)
    y_cur = y - 8 * mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    c.drawString(15 * mm, y_cur, f"Date: {str(f.get('date_facture'))[:10]}   ·   Échéance: "
                                 f"{str(f.get('date_echeance') or '—')[:10]}")
    y_cur -= 5 * mm
    bl_txt = ", ".join(f"{b['numero']} ({str(b.get('date_livraison') or '')[:10]})" for b in f["bls"])
    c.drawString(15 * mm, y_cur, ("Bons de livraison: " + bl_txt)[:120])
    y_cur -= 9 * mm

    cols = [15 * mm, 92 * mm, 110 * mm, 124 * mm, 146 * mm, 160 * mm, 174 * mm]
    hdrs = ["DÉSIGNATION", "QTÉ", "UNITÉ", "P.U. HT", "REM.%", "TVA%", "TOTAL HT"]

    def head(yc):
        c.setFillColor(co["DARK"]); c.rect(15 * mm, yc - 6 * mm, W - 30 * mm, 8 * mm, fill=1, stroke=0)
        c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
        for i, h in enumerate(hdrs):
            c.drawString(cols[i] + 1.5 * mm, yc - 3 * mm, h)
        return yc - 6 * mm

    y_cur = head(y_cur)
    for idx, l in enumerate(f["lignes"]):
        if y_cur - 8 * mm < SAFE_Y:
            y_cur = head(new_page())
        y_cur -= 8 * mm
        if idx % 2 == 0:
            c.setFillColor(co["LIGHT"]); c.rect(15 * mm, y_cur, W - 30 * mm, 8 * mm, fill=1, stroke=0)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
        vals = [str(l["designation"])[:44], f"{float(l['quantite']):g}", str(l.get("unite") or ""),
                f"{float(l['prix_unitaire_ht']):.3f}", f"{float(l['remise_pct']):g}",
                "Exo." if float(l["taux_tva"]) == 0 else f"{float(l['taux_tva']):g}",
                f"{float(l['montant_ht']):.3f}"]
        for i, v in enumerate(vals):
            c.drawString(cols[i] + 1.5 * mm, y_cur + 2.5 * mm, v)

    # VAT recap (left) and totals (right)
    if y_cur < SAFE_Y + 55 * mm:
        y_cur = new_page()
    y_cur -= 10 * mm
    y_top = y_cur
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7)
    c.drawString(15 * mm, y_cur, "TAUX TVA"); c.drawString(38 * mm, y_cur, "BASE"); c.drawString(68 * mm, y_cur, "TVA")
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    for r in f["tva_recap"]:
        y_cur -= 5 * mm
        taux = float(r["taux_tva"])
        c.drawString(15 * mm, y_cur, "Exonéré" if taux == 0 else f"{taux:g} %")
        c.drawString(38 * mm, y_cur, f"{float(r['base']):.3f}")
        c.drawString(68 * mm, y_cur, f"{float(r['montant_tva']):.3f}")
    y_left = y_cur
    y_cur = y_top + 4 * mm
    bx = W - 85 * mm
    rows = [("Total HT", f["montant_ht"]), ("FODEC", f["montant_fodec"]), ("Total TVA", f["montant_tva"]),
            ("Timbre fiscal", f["timbre"]), ("TOTAL TTC", f["montant_ttc"])]
    for lbl, val in rows:
        is_ttc = lbl == "TOTAL TTC"
        rh = 10 * mm if is_ttc else 7 * mm
        c.setFillColor(co["LIGHT"] if not is_ttc else co["WHITE"])
        c.rect(bx, y_cur - rh, W - 15 * mm - bx, rh, fill=1, stroke=0)
        if is_ttc:
            c.setStrokeColor(co["DARK"]); c.setLineWidth(1.2)
            c.rect(bx, y_cur - rh, W - 15 * mm - bx, rh, fill=0, stroke=1)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 10 if is_ttc else 8)
        c.drawString(bx + 3 * mm, y_cur - rh + 2.5 * mm, lbl)
        c.drawRightString(W - 17 * mm, y_cur - rh + 2.5 * mm, f"{float(val or 0):.3f} TND")
        y_cur -= rh
    ret = f.get("retenue")
    if ret:
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
        c.drawString(bx + 3 * mm, y_cur - 5 * mm, f"Retenue à la source ({float(ret['taux']):g} %)")
        c.drawRightString(W - 17 * mm, y_cur - 5 * mm, f"- {float(ret['montant']):.3f} TND")
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
        c.drawString(bx + 3 * mm, y_cur - 11 * mm, "NET À PAYER")
        c.drawRightString(W - 17 * mm, y_cur - 11 * mm,
                          f"{float(f['montant_ttc'] or 0) - float(ret['montant']):.3f} TND")
        y_cur -= 13 * mm
    y_cur = min(y_cur, y_left) - 8 * mm
    try:
        c.setFont("Helvetica-Bold", 8.5)
        c.drawString(15 * mm, y_cur, "Arrêtée la présente facture à la somme de: "
                     + montant_en_toutes_lettres_fr(float(f["montant_ttc"] or 0)))
        y_cur -= 6 * mm
    except Exception:
        pass
    if f.get("mention_fiscale"):
        c.setFont("Helvetica-Bold", 8); c.setFillColor(co["DARK"])
        c.drawString(15 * mm, y_cur, str(f["mention_fiscale"])[:140])
        y_cur -= 6 * mm
    y_cur = _draw_notes(c, y_cur, f.get("notes"), co)
    _draw_signature(c, W, y_cur, co)
    footer()
    c.save()
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="{numero}.pdf"'})


@router.post("/preview-bls/pdf", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def preview_facture_from_bls_pdf(data: FactureFromBLs, request: Request,
                                 user=Depends(get_current_user), db=Depends(get_db)):
    """The invoice being prepared, rendered as it will print. Nothing is saved:
    the draft, its number and the BL links are rolled back."""
    def run():
        f = create_facture_from_bls(data, request, user=user, db=db)
        exe(db, "UPDATE factures SET numero=%s WHERE id=%s", ("APERÇU", f["id"]))
        return facture_pdf(f["id"], user=user, db=db)
    return preview_rollback(db, run)
