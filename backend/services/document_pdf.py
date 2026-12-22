"""Shared drawing kit for printed documents (quotes, orders, invoices, payslips, receipts…).

Colours follow Paramètres › Personnalisation des documents; the company block comes from the settings table. Used by about ten
route modules; it used to live in ``routes/devis.py``, which they imported from (that import still works: see the re-export there).
"""
import io
from datetime import date, datetime

from reportlab.lib import colors
from reportlab.lib.units import mm

from fiscal import D, r3
from services.settings_store import get_all_settings, company_ids

def _rates(cfg):
    def _num(v, d):
        try:
            return float(v)
        except Exception:
            return d
    tva = _num(cfg.get("tva_rate", cfg.get("tva_pourcentage", 19)), 19.0)
    fodec = _num(cfg.get("fodec_rate", 1), 1.0)
    timbre = _num(cfg.get("timbre_montant", 1.0), 1.0)
    return tva, fodec, timbre


# ════════════════════════════════════════════════════════════════
#  PDF GENERATION — shared helpers
# ════════════════════════════════════════════════════════════════

def _pdf_colors(cfg=None):
    """Document palette; RED (accent) and HEAD (table header) follow Paramètres ›
    Personnalisation des documents."""
    from pdf_branding import branding
    b = branding(cfg)
    return {
        "RED":    colors.HexColor(b["accent"]),
        "HEAD":   colors.HexColor(b["head"]),
        "DARK":   colors.HexColor("#111111"),
        "GRAY":   colors.HexColor("#6B7280"),
        "LIGHT":  colors.HexColor("#F9FAFB"),
        "WHITE":  colors.white,
        "BORDER": colors.HexColor("#E5E7EB"),
        "GREEN":  colors.HexColor("#16a34a"),
    }


def _draw_lettres(c, W, y_cur, text, co):
    """The amount in words, wrapped inside the page margins (long amounts take 2-3 lines)."""
    from reportlab.lib.utils import simpleSplit
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
    lines = simpleSplit(text, "Helvetica-Bold", 9, W - 30 * mm)
    for i, ln in enumerate(lines):
        c.drawString(15 * mm, y_cur - 8 * mm - i * 4.2 * mm, ln)
    return y_cur - 12 * mm - (len(lines) - 1) * 4.2 * mm


def _fr_num(v, dec=3):
    """13969.287 -> '13 969,287' (French grouping, as on the screen)."""
    try:
        txt = f"{float(v or 0):,.{dec}f}"
    except (TypeError, ValueError):
        return str(v or "")
    return txt.replace(",", " ").replace(".", ",")


def _fr_date(v):
    """'2026-11-02' -> '02/11/2026' (anything else unchanged)."""
    t = str(v or "")[:10]
    return f"{t[8:10]}/{t[5:7]}/{t[0:4]}" if len(t) == 10 and t[4] == "-" else (t or "—")


def _draw_fit(c, x, y, text, font, size, width, min_size=6):
    """Draw text whole: shrink the font to fit, cut with an ellipsis only below min_size."""
    from pdf_arabic import string_width
    from pdf_facture import fit
    while size > min_size and string_width(text, font, size) > width:
        size -= 0.5
    c.setFont(font, size)
    c.drawString(x, y, fit(text, font, size, width))


def _doc_recap(doc, lignes, cfg):
    """VAT recap of a stored quote / order (one row per rate) from its lines' own taxes;
    None for an older document whose lines carry no rate (one rate for the whole document)."""
    if not lignes or any(l.get("taux_tva") is None for l in lignes):
        return None
    from fiscal import totaux_document
    _, fodec_rate, _ = _rates(cfg)
    t = totaux_document([dict(l) for l in lignes], doc.get("taux_tva") or 19, fodec_rate, 0)
    return [{"taux_tva": float(g["taux_tva"]), "montant_tva": float(g["montant_tva"])} for g in t["tva_recap"]]


def _draw_client_block(c, W, y, cl, co):
    """Left panel = client info, right panel = document totals band."""
    c.setFillColor(co["LIGHT"]); c.rect(0, y, W, 22*mm, fill=1, stroke=0)
    c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.5)
    c.line(0, y, W, y); c.line(0, y + 22*mm, W, y + 22*mm)
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7)
    c.drawString(15*mm, y + 18*mm, "CLIENT")
    c.setFillColor(co["DARK"])
    _draw_fit(c, 15*mm, y + 13*mm, str(cl.get("nom") or "—"), "Helvetica-Bold", 10, W - 30*mm)
    c.setFillColor(co["GRAY"])
    addr_parts = [p for p in [cl.get("adresse"), cl.get("ville"), cl.get("pays")] if p]
    _draw_fit(c, 15*mm, y + 8*mm, " · ".join(addr_parts) if addr_parts else "—", "Helvetica", 7.5, W - 30*mm)
    mf = cl.get("matricule_fiscal") or cl.get("client_mf")
    tel = cl.get("telephone") or cl.get("client_tel")
    right_parts = [p for p in [f"MF: {mf}" if mf else None, f"Tél: {tel}" if tel else None] if p]
    c.drawString(15*mm, y + 4*mm, " · ".join(right_parts) if right_parts else "")


def _draw_lines_table(c, W, y_cur, lignes, co, SAFE_Y, new_page_fn, taux_def=None, sans_tva=False):
    """Render line-items table (with each line's VAT rate); returns updated y_cur."""
    cols = [15*mm, 88*mm, 108*mm, 140*mm, 160*mm]
    hdrs = ["DÉSIGNATION", "QTÉ", "PRIX UNIT. HT", "TVA", "TOTAL HT"]
    c.setFillColor(co["HEAD"]); c.rect(15*mm, y_cur - 6*mm, W - 30*mm, 8*mm, fill=1, stroke=0)
    for i, h in enumerate(hdrs):
        c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
        c.drawString(cols[i] + 2*mm, y_cur - 3*mm, h)
    y_cur -= 6*mm
    for idx, l in enumerate(lignes):
        if y_cur < SAFE_Y:
            y_cur = new_page_fn()
            c.setFillColor(co["HEAD"]); c.rect(15*mm, y_cur - 6*mm, W - 30*mm, 8*mm, fill=1, stroke=0)
            for i, h in enumerate(hdrs):
                c.setFillColor(co["WHITE"]); c.setFont("Helvetica-Bold", 7)
                c.drawString(cols[i] + 2*mm, y_cur - 3*mm, h)
            y_cur -= 6*mm
        from pdf_facture import wrap
        text = wrap(str(l.get("designation") or "—"), "Helvetica", 8, cols[1] - cols[0] - 4*mm)
        rh = max(8*mm, (len(text) * 3.6 + 4.4) * mm); y_cur -= rh
        if idx % 2 == 0:
            c.setFillColor(co["LIGHT"]); c.rect(15*mm, y_cur, W - 30*mm, rh, fill=1, stroke=0)
        qte  = float(l.get("quantite") or 0)
        pu   = float(l.get("prix_unitaire_ht") or 0)
        tot  = float(l.get("montant_ht") if l.get("montant_ht") is not None else r3(D(qte) * D(pu)))
        top = y_cur + rh - 5.5*mm
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
        for k, t in enumerate(text):
            c.drawString(cols[0] + 2*mm, top - k * 3.6*mm, t)
        c.drawString(cols[1] + 2*mm, top, _fr_num(qte, 3).rstrip("0").rstrip(","))
        c.drawString(cols[2] + 2*mm, top, f"{_fr_num(pu)} TND")
        # a customer exempt of VAT (export, suspension…): the document carries no VAT at all
        taux = 0 if sans_tva else (l.get("taux_tva") if l.get("taux_tva") is not None else taux_def)
        c.drawString(cols[3] + 2*mm, top, f"{float(taux):g} %" if taux is not None else "—")
        c.setFont("Helvetica-Bold", 8)
        c.drawString(cols[4] + 2*mm, top, f"{_fr_num(tot)} TND")
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.3)
        c.line(15*mm, y_cur, W - 15*mm, y_cur)
    return y_cur


def _draw_totals_block(c, W, y_cur, totals, cfg, co):
    """Render the fiscal totals box (HT / Fodec / TVA / Timbre / TTC)."""
    bx = W - 85*mm
    fodec_rate = float(cfg.get("fodec_rate", 1))
    tva_rate   = float(totals.get("taux_tva", cfg.get("tva_rate", 19)))
    recap = totals.get("tva_recap") or [{"taux_tva": tva_rate, "montant_tva": totals["montant_tva"]}]
    rows = [("Total HT", f"{_fr_num(totals['montant_ht'])} TND", co["LIGHT"], co["DARK"])]
    if float(totals["montant_fodec"] or 0):
        rows.append((f"Fodec ({fodec_rate:g}%)", f"{_fr_num(totals['montant_fodec'])} TND", co["LIGHT"], co["GRAY"]))
    for g in recap:
        rows.append((f"TVA ({float(g['taux_tva']):g}%)", f"{_fr_num(g['montant_tva'])} TND", co["LIGHT"], co["GRAY"]))
    if float(totals["timbre"] or 0):
        rows.append(("Timbre", f"{_fr_num(totals['timbre'])} TND", co["LIGHT"], co["GRAY"]))
    rows.append(("TOTAL TTC", f"{_fr_num(totals['montant_ttc'])} TND", co["WHITE"], co["DARK"]))
    for lbl, val, bg, fg in rows:
        is_ttc = lbl == "TOTAL TTC"
        rh = 11*mm if is_ttc else 9*mm
        c.setFillColor(bg); c.rect(bx, y_cur - rh, W - 15*mm - bx, rh, fill=1, stroke=0)
        if is_ttc:
            c.setStrokeColor(co["DARK"]); c.setLineWidth(1.2)
            c.rect(bx, y_cur - rh, W - 15*mm - bx, rh, fill=0, stroke=1)
        else:
            c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.4)
            c.line(bx, y_cur - rh, W - 15*mm, y_cur - rh)
        c.setFillColor(fg); c.setFont("Helvetica-Bold", 11 if is_ttc else 9)
        c.drawString(bx + 3*mm, y_cur - rh + 3*mm, lbl)
        c.drawRightString(W - 17*mm, y_cur - rh + 3*mm, val)
        y_cur -= rh
    return y_cur


def _draw_mention(c, W, y_cur, db, doc, co):
    """The customer's VAT regime mention (export, exempt, suspension) under the totals."""
    if not doc.get("client_id"):
        return y_cur
    from fiscal import client_regime
    from pdf_facture import wrap
    mention = client_regime(db, doc["client_id"], doc.get("date_devis") or doc.get("date_commande"),
                            strict=False).get("mention")
    if not mention:
        return y_cur
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Oblique", 8)
    for t in wrap(mention, "Helvetica-Oblique", 8, W - 30*mm):
        y_cur -= 4.5*mm
        c.drawString(15*mm, y_cur, t)
    return y_cur


def _draw_notes(c, y_cur, notes, co):
    if not notes:
        return y_cur
    y_cur -= 6*mm
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7); c.drawString(15*mm, y_cur, "NOTES")
    y_cur -= 5*mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    for line in str(notes).splitlines():
        c.drawString(15*mm, y_cur, line[:100]); y_cur -= 5*mm
    return y_cur


def _draw_signature(c, W, y_cur, co, label="Signature & Cachet"):
    y_sig = y_cur - 14*mm
    c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.5)
    c.roundRect(W - 75*mm, y_sig - 22*mm, 60*mm, 22*mm, 3, fill=0, stroke=1)
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    c.drawCentredString(W - 45*mm, y_sig - 6*mm, label[:40])
    c.line(W - 70*mm, y_sig - 18*mm, W - 20*mm, y_sig - 18*mm)


def _load_cfg(db):
    from pdf_branding import load_logo
    cfg = get_all_settings(db)
    cfg["_logo"] = load_logo(db)
    return cfg, {
        "nom":    cfg.get("societe_nom",       "SOFEM"),
        "tag":    cfg.get("societe_tagline",   "Partenaire des Briqueteries"),
        "addr":   cfg.get("societe_adresse",   "Route Sidi Salem 2.5KM"),
        "ville":  cfg.get("societe_ville",     "Sfax"),
        "tel":    cfg.get("societe_telephone", "+216 74 469 181"),
        "mf":     company_ids(cfg),
        "web":    cfg.get("societe_website",   "sofem-tn.com"),
        "pied":   cfg.get("pdf_pied_custom",   ""),
    }


