"""
SOFEM — the customer invoice as printed (also the pro-forma and the down-payment invoice).

Two ways to lay it out:
  * the standard layout (render_classic): header, client, lines table, VAT recap and totals,
    then the optional blocks; options from Paramètres › Personnalisation des documents or from
    the customer's invoice template;
  * a designed layout (render_layout): the blocks placed by hand in the template designer
    (Paramètres › Modèles de facture), each one at its position, on the first page, the last page
    or every page. The lines table flows over as many pages as needed.

``f`` is the invoice as routes.factures_bl.facture_detail() returns it (plus, for a pro-forma or
a down-payment invoice, ``_titre`` and ``_mention_doc``). Units: points, origin bottom-left
(ReportLab), except in the layouts, which are stored in millimetres from the top-left corner.
"""
from __future__ import annotations

import io
from datetime import date, datetime, timedelta
from decimal import Decimal

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from pdf_arabic import string_width
from pdf_branding import COLUMNS, LABELS, branding, label


def wrap(text, font, size, width):
    """Lines of ``text`` that fit ``width`` points (keeps the user's line breaks)."""
    out = []
    for para in str(text or "").splitlines() or [""]:
        cur = ""
        for w in para.split():
            t = (cur + " " + w).strip()
            if string_width(t, font, size) <= width:
                cur = t
            else:
                if cur:
                    out.append(cur)
                cur = w
        out.append(cur)
    return out


def fit(text, font, size, width) -> str:
    """``text`` cut to ``width`` points, with an ellipsis when cut."""
    text = str(text or "")
    if string_width(text, font, size) <= width:
        return text
    while text and string_width(text + "…", font, size) > width:
        text = text[:-1]
    return text + "…"


def _n(v, dec=3):
    """2300 -> '2 300,000' (French grouping, as on the screen)."""
    try:
        return f"{float(v or 0):,.{dec}f}".replace(",", " ").replace(".", ",")
    except Exception:
        return str(v or "")


def _q(v):
    """12.5 -> '12,5'; 1500 -> '1 500' (a quantity or a rate)."""
    try:
        x = float(v or 0)
    except Exception:
        return str(v or "")
    txt = f"{x:,.3f}".rstrip("0").rstrip(".")
    return txt.replace(",", " ").replace(".", ",")


class Ctx:
    """Everything a block needs to draw itself."""

    def __init__(self, c, f, cfg, s):
        from routes.devis import _pdf_colors
        self.c, self.f, self.cfg, self.s = c, f, cfg, s
        self.b = branding(cfg)
        self.co = _pdf_colors(cfg)
        self.W, self.H = A4
        # The document's own date (an old invoice reprinted keeps its date), else today
        self.now = _d(f.get("date_facture")) or datetime.now().strftime("%d/%m/%Y")
        self.numero = str(f.get("numero") or "")
        self.titre = title_of(f, self.b)

    def lbl(self, key, fr=None):
        return label(self.b, key, fr)


def title_of(f, b) -> str:
    t = f.get("_titre") or b["titre"]
    if f.get("statut") == "BROUILLON" and not f.get("_titre"):
        t = f"{t} (BROUILLON)"
    if f.get("_duplicata"):
        # A reprint of an issued invoice: same number and date, marked as a copy. Nothing is billed again.
        t = f"{t} - DUPLICATA"
    return t


def title_ar(f, b) -> str:
    """The Arabic title under the French one (bilingual mode)."""
    if not b.get("bilingue"):
        return ""
    key = (f.get("_titre") or "FACTURE").upper()
    return LABELS.get(key, LABELS["FACTURE"])[1]


# ════════════════════════════════════════════════════════════════
#  Blocks — each draws inside a box whose TOP edge is y (points) and returns the bottom y used
# ════════════════════════════════════════════════════════════════

def b_logo(ctx, x, y, w, h, **_):
    from pdf_branding import logo_reader
    logo = logo_reader(ctx.cfg)
    if logo is not None:
        ctx.c.drawImage(logo, x, y - h, w, h, preserveAspectRatio=True, mask="auto", anchor="nw")
    return y - h


def b_societe(ctx, x, y, w, h=None, size=None, **_):
    c, b, co = ctx.c, ctx.b, ctx.co
    size = size or 18
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", size)
    c.drawString(x, y - size, fit(b["nom"], "Helvetica-Bold", size, w))
    yy = y - size - 3 - 7
    c.setFillColor(co["RED"]); c.setFont("Helvetica", 7)
    c.drawString(x, yy, fit(b["tag"].upper(), "Helvetica", 7, w)); yy -= 9
    c.setFillColor(co["GRAY"])
    for line in wrap(b["addr"], "Helvetica", 7, w)[:3]:
        c.drawString(x, yy, line); yy -= 8.5
    mf = ctx.s.get("mf")
    if mf:
        c.drawString(x, yy, fit(f"MF : {mf}", "Helvetica", 7, w)); yy -= 8.5
    return yy


def b_titre(ctx, x, y, w, h=None, size=None, align="right", **_):
    c, co, f, b = ctx.c, ctx.co, ctx.f, ctx.b
    size = size or (24 if len(ctx.titre) <= 14 else 17)
    draw = c.drawRightString if align == "right" else (c.drawCentredString if align == "center" else c.drawString)
    ax = x + w if align == "right" else (x + w / 2 if align == "center" else x)
    yy = y - size
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", size); draw(ax, yy, ctx.titre)
    ar = title_ar(f, b)
    if ar:
        yy -= size * 0.75
        c.setFont("Helvetica-Bold", size * 0.6); draw(ax, yy, ar)
    yy -= 15
    c.setFillColor(co["RED"]); c.setFont("Helvetica-Bold", 12); draw(ax, yy, ctx.numero)
    yy -= 11
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    draw(ax, yy, f"{ctx.lbl('date')} : {_d(f.get('date_facture')) or ctx.now}")
    return yy - 4


def _d(v) -> str:
    v = str(v or "")[:10]
    return f"{v[8:10]}/{v[5:7]}/{v[0:4]}" if len(v) == 10 and v[4] == "-" else v


def b_client(ctx, x, y, w, h=None, framed=True, **_):
    c, co, f = ctx.c, ctx.co, ctx.f
    h = h or 22 * mm
    if framed:
        c.setFillColor(co["LIGHT"]); c.rect(x, y - h, w, h, fill=1, stroke=0)
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.5); c.rect(x, y - h, w, h, fill=0, stroke=1)
    pad = 3 * mm
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7)
    c.drawString(x + pad, y - 4.5 * mm, ctx.lbl("client"))
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 10)
    c.drawString(x + pad, y - 9.5 * mm, fit(f.get("client_name") or "—", "Helvetica-Bold", 10, w - 2 * pad))
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 7.5)
    pays = (f.get("client_pays") or "").strip()
    if pays.lower() in ("tunisie", "tunisia", "tn"):
        pays = ""   # domestic customers: the country is implied
    addr = " · ".join(p for p in (f.get("client_adresse"), f.get("client_ville"), pays) if p) or "—"
    c.drawString(x + pad, y - 14 * mm, fit(addr, "Helvetica", 7.5, w - 2 * pad))
    ids = " · ".join(p for p in (f"MF: {f['matricule_fiscal']}" if f.get("matricule_fiscal") else None,
                                 f"Tél: {f['client_tel']}" if f.get("client_tel") else None) if p)
    c.drawString(x + pad, y - 18.5 * mm, fit(ids, "Helvetica", 7.5, w - 2 * pad))
    return y - h


def b_infos(ctx, x, y, w, h=None, **_):
    c, co, f, b = ctx.c, ctx.co, ctx.f, ctx.b
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    parts = [f"{ctx.lbl('date')} : {_d(f.get('date_facture'))}"]
    if f.get("date_echeance"):
        parts.append(f"{ctx.lbl('echeance')} : {_d(f.get('date_echeance'))}")
    if f.get("_ref"):
        parts.append(str(f["_ref"]))
    yy = y - 8
    c.drawString(x, yy, fit("   ·   ".join(parts), "Helvetica", 8, w))
    if b["bl"] and f.get("bls"):
        yy -= 11
        txt = ", ".join(f"{x_['numero']} ({_d(x_.get('date_livraison'))})" for x_ in f["bls"])
        c.drawString(x, yy, fit(f"{ctx.lbl('bls')} : {txt}", "Helvetica", 8, w))
    return yy - 4


def _cols(ctx, x, w):
    """[(key, header, x0, x1, right_aligned)] for the lines table spread over width w."""
    keys = ctx.b["colonnes"]
    fixed = sum(COLUMNS[k][2] * mm for k in keys)
    des_w = max(w - fixed, 40 * mm)
    scale = (w - des_w) / fixed if fixed else 1
    out, cx = [], x
    out.append(("designation", None, cx, cx + des_w, False)); cx += des_w
    for k in keys:
        cw = COLUMNS[k][2] * mm * scale
        out.append((k, None, cx, cx + cw, COLUMNS[k][3])); cx += cw
    return out


def _cell(l, key):
    if key == "designation":
        return str(l.get("designation") or "")
    if key == "ref":
        return str(l.get("produit_code") or "")
    if key == "qte":
        return _q(l.get("quantite"))
    if key == "unite":
        return str(l.get("unite") or "")
    if key == "pu":
        return _n(l.get("prix_unitaire_ht"))
    if key == "remise":
        return _q(l.get("remise_pct"))
    if key == "tva":
        return "Exo." if float(l.get("taux_tva") or 0) == 0 else _q(l["taux_tva"])
    if key == "total_ht":
        return _n(l.get("montant_ht"))
    if key == "total_ttc":
        ttc = l.get("montant_ttc")
        if ttc is None:
            ttc = float(l.get("montant_ht") or 0) + float(l.get("montant_fodec") or 0) + float(l.get("montant_tva") or 0)
        return _n(ttc)
    return ""


def table_head(ctx, x, y, w):
    """Header row of the lines table; returns the y under it."""
    c, co, b = ctx.c, ctx.co, ctx.b
    rh = 11 * mm if b["bilingue"] else 8 * mm
    c.setFillColor(co["HEAD"]); c.rect(x, y - rh, w, rh, fill=1, stroke=0)
    c.setFillColor(co["WHITE"])
    for key, _h, x0, x1, right in _cols(ctx, x, w):
        fr, ar = (LABELS["designation"] if key == "designation" else COLUMNS[key][:2])
        for i, t in enumerate([fr] + ([ar] if b["bilingue"] else [])):
            c.setFont("Helvetica-Bold", 7 if i == 0 else 6.5)
            ty = y - (3.6 if i == 0 else 8.2) * mm - (0 if b["bilingue"] else 1.2 * mm)
            t = fit(t, "Helvetica-Bold", 7, x1 - x0 - 3 * mm)
            (c.drawRightString(x1 - 1.5 * mm, ty, t) if right else c.drawString(x0 + 1.5 * mm, ty, t))
    return y - rh


def _des_lines(ctx, x, w, l):
    """A long designation wraps (up to 4 lines) instead of being cut."""
    des = next(((x0, x1) for key, _h, x0, x1, _r in _cols(ctx, x, w) if key == "designation"), None)
    if not des:
        return [""]
    from reportlab.lib.utils import simpleSplit
    width = des[1] - des[0] - 3 * mm
    out = simpleSplit(_cell(l, "designation"), "Helvetica", 8, width) or [""]
    if len(out) > 4:
        out = out[:3] + [fit(" ".join(out[3:]), "Helvetica", 8, width)]
    return out


def row_height(ctx, x, w, l):
    return 7.5 * mm + (len(_des_lines(ctx, x, w, l)) - 1) * 3.4 * mm


def table_row(ctx, x, y, w, l, idx):
    c, co = ctx.c, ctx.co
    rh = 7.5 * mm
    cols = _cols(ctx, x, w)
    des_lines = _des_lines(ctx, x, w, l)
    rh = max(rh, (len(des_lines) - 1) * 3.4 * mm + 7.5 * mm)
    if idx % 2 == 0:
        c.setFillColor(co["LIGHT"]); c.rect(x, y - rh, w, rh, fill=1, stroke=0)
    neg = float(l.get("montant_ht") or 0) < 0
    c.setFillColor(co["RED"] if neg else co["DARK"]); c.setFont("Helvetica", 8)
    top = y - 7.5 * mm + 2.5 * mm      # baseline of the first text line
    for key, _h, x0, x1, right in cols:
        if key == "designation":
            for i, ln in enumerate(des_lines):
                c.drawString(x0 + 1.5 * mm, top - i * 3.4 * mm, ln)
            continue
        t = fit(_cell(l, key), "Helvetica", 8, x1 - x0 - 3 * mm)
        (c.drawRightString(x1 - 1.5 * mm, top, t) if right else c.drawString(x0 + 1.5 * mm, top, t))
    return y - rh


ROW_H = 7.5 * mm


def b_recap(ctx, x, y, w, h=None, **_):
    c, co, f = ctx.c, ctx.co, ctx.f
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7)
    cx = [x, x + w * 0.32, x + w * 0.68]
    for i, k in enumerate(("taux_tva", "base", "tva")):
        c.drawString(cx[i], y - 7, fit(ctx.lbl(k), "Helvetica-Bold", 7, w * 0.32 - 4))
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    yy = y - 7
    for r in f.get("tva_recap") or []:
        yy -= 5 * mm
        taux = float(r["taux_tva"])
        c.drawString(cx[0], yy, "Exonéré" if taux == 0 else f"{taux:g} %")
        c.drawString(cx[1], yy, _n(r["base"]))
        c.drawString(cx[2], yy, _n(r["montant_tva"]))
    return yy - 3


def b_totaux(ctx, x, y, w, h=None, **_):
    c, co, f = ctx.c, ctx.co, ctx.f
    rows = [("total_ht", f.get("montant_ht")), ("fodec", f.get("montant_fodec")), ("total_tva", f.get("montant_tva")),
            ("timbre", f.get("timbre")), ("total_ttc", f.get("montant_ttc"))]
    yy = y
    for key, val in rows:
        is_ttc = key == "total_ttc"
        rh = 10 * mm if is_ttc else 7 * mm
        c.setFillColor(co["LIGHT"] if not is_ttc else co["WHITE"]); c.rect(x, yy - rh, w, rh, fill=1, stroke=0)
        if is_ttc:
            c.setStrokeColor(co["RED"]); c.setLineWidth(1.2); c.rect(x, yy - rh, w, rh, fill=0, stroke=1)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 10 if is_ttc else 8)
        val_txt = f"{_n(val)} TND"
        lbl = fit(ctx.lbl(key), "Helvetica-Bold", 10 if is_ttc else 8,
                  w - 6 * mm - string_width(val_txt, "Helvetica-Bold", 10 if is_ttc else 8) - 3 * mm)
        c.drawString(x + 3 * mm, yy - rh + 2.5 * mm, lbl)
        c.drawRightString(x + w - 2 * mm, yy - rh + 2.5 * mm, val_txt)
        yy -= rh
    ret = f.get("retenue")
    if ret:
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
        tva_r = float(ret.get("taux_tva_retenue") or 0)
        lbl = f"Retenue à la source ({float(ret['taux']):g} %"
        if tva_r and float(ret.get("montant_tva_retenue") or 0):
            lbl += f" + {tva_r:g} % de la TVA"   # public bodies also withhold part of the VAT
        amt = f"- {_n(ret['montant'])} TND"
        lbl += ")"
        if string_width(lbl, "Helvetica", 8) + string_width(amt, "Helvetica", 8) + 8 * mm > w:
            # a long label (public body: rate + share of the VAT) takes its own line
            c.drawString(x + 3 * mm, yy - 5 * mm, fit(lbl, "Helvetica", 8, w - 5 * mm))
            yy -= 4 * mm
            c.drawRightString(x + w - 2 * mm, yy - 5 * mm, amt)
        else:
            c.drawString(x + 3 * mm, yy - 5 * mm, lbl)
            c.drawRightString(x + w - 2 * mm, yy - 5 * mm, amt)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
        c.drawString(x + 3 * mm, yy - 11 * mm, ctx.lbl("net"))
        c.drawRightString(x + w - 2 * mm, yy - 11 * mm, f"{_n(float(f.get('montant_ttc') or 0) - float(ret['montant']))} TND")
        yy -= 13 * mm
    return yy


def b_lettres(ctx, x, y, w, h=None, **_):
    from routes.facture import montant_en_toutes_lettres_fr
    c, co, f = ctx.c, ctx.co, ctx.f
    try:
        words = montant_en_toutes_lettres_fr(float(f.get("montant_ttc") or 0))
    except Exception:
        return y
    doc = "le présent document" if f.get("_titre") else "la présente facture"
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 8.5)
    yy = y - 9
    for line in wrap(f"Arrêté{'' if f.get('_titre') else 'e'} {doc} à la somme de : {words}", "Helvetica-Bold", 8.5, w):
        c.drawString(x, yy, line); yy -= 4.5 * mm
    return yy + 4.5 * mm - 4


def b_mention(ctx, x, y, w, h=None, **_):
    c, co, f = ctx.c, ctx.co, ctx.f
    texts = [t for t in (f.get("mention_fiscale"), f.get("_mention_doc")) if t]
    yy = y
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 8)
    for t in texts:
        for line in wrap(t, "Helvetica-Bold", 8, w):
            yy -= 4.5 * mm; c.drawString(x, yy + 1, line)
    return yy - 2


def text_block(ctx, x, y, w, title, text, size=8):
    c, co = ctx.c, ctx.co
    if not text:
        return y
    yy = y
    if title:
        yy -= 3.5 * mm
        c.setFillColor(co["RED"]); c.rect(x, yy - 0.5 * mm, 1.2 * mm, 3.5 * mm, fill=1, stroke=0)
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Bold", 7); c.drawString(x + 3 * mm, yy, title)
        yy -= 1 * mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", size)
    for line in wrap(text, "Helvetica", size, w):
        yy -= size * 0.5 * mm + 1.3 * mm
        c.drawString(x, yy, line)
    return yy - 2


def b_conditions(ctx, x, y, w, h=None, size=None, **_):
    return text_block(ctx, x, y, w, ctx.lbl("conditions"), ctx.b["conditions"], size or 8)


def b_rib(ctx, x, y, w, h=None, size=None, **_):
    return text_block(ctx, x, y, w, ctx.lbl("rib"), ctx.b["rib"], size or 8)


def b_notes(ctx, x, y, w, h=None, size=None, **_):
    return text_block(ctx, x, y, w, ctx.lbl("notes"), ctx.f.get("notes"), size or 8)


def b_mention_bas(ctx, x, y, w, h=None, size=None, **_):
    return text_block(ctx, x, y, w, "", ctx.b["mention_bas"], size or 8)


def b_texte(ctx, x, y, w, h=None, size=None, text="", align="left", bold=False, **_):
    """A free text placed in the designer; {numero}, {date}, {client}, {total_ttc} are replaced."""
    c, co, f = ctx.c, ctx.co, ctx.f
    vals = {"numero": ctx.numero, "date": _d(f.get("date_facture")), "client": f.get("client_name") or "",
            "total_ttc": _n(f.get("montant_ttc")), "echeance": _d(f.get("date_echeance"))}
    try:
        text = str(text or "").format_map(_Safe(vals))
    except Exception:
        text = str(text or "")
    size = size or 9
    font = "Helvetica-Bold" if bold else "Helvetica"
    c.setFillColor(co["DARK"]); c.setFont(font, size)
    yy = y
    for line in wrap(text, font, size, w):
        yy -= size * 1.25
        (c.drawRightString(x + w, yy, line) if align == "right"
         else c.drawCentredString(x + w / 2, yy, line) if align == "center" else c.drawString(x, yy, line))
    return yy - 2


class _Safe(dict):
    def __missing__(self, k):
        return "{" + k + "}"


def b_qr(ctx, x, y, w, h=None, **_):
    if not ctx.b["qr_ttn"]:
        return y
    from efacture.qr import draw_ttn_qr
    size = min(w, (h or w) - 6 * mm) if h else w
    if draw_ttn_qr(ctx.c, x, y - size - 16, size, ctx.f.get("efacture_reference"), ctx.f.get("efacture_ttn_xml"), ctx.co["GRAY"]):
        return y - size - 16
    return y


def b_signature(ctx, x, y, w, h=None, **_):
    if not ctx.b["signature"]:
        return y
    c, co = ctx.c, ctx.co
    h = h or 22 * mm
    c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.5)
    c.roundRect(x, y - h, w, h, 3, fill=0, stroke=1)
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    lib = ctx.b["signature_libelle"]
    if ctx.b["bilingue"] and lib == "Signature & Cachet":
        lib = label(ctx.b, "signature")
    c.drawCentredString(x + w / 2, y - 6 * mm, fit(lib, "Helvetica", 8, w - 4 * mm))
    c.line(x + 5 * mm, y - h + 4 * mm, x + w - 5 * mm, y - h + 4 * mm)
    return y - h


def b_pied(ctx, *_a, **_k):
    from routes.facture import draw_footer
    s = ctx.s
    draw_footer(ctx.c, ctx.W, colors, ctx.numero, ctx.now, s["nom"], s["tag"], s["addr"], s["ville"], s["web"],
                s["mf"], s["pied"], cfg=ctx.cfg)
    return 14 * mm


def b_bandeau(ctx, x, y, w, h, **_):
    """A coloured band (accent colour), e.g. under the header."""
    ctx.c.setFillColor(ctx.co["RED"]); ctx.c.rect(x, y - h, w, h, fill=1, stroke=0)
    return y - h


BLOCKS = {
    "logo": b_logo, "societe": b_societe, "titre": b_titre, "client": b_client, "infos": b_infos,
    "recap_tva": b_recap, "totaux": b_totaux, "lettres": b_lettres, "mention": b_mention,
    "conditions": b_conditions, "rib": b_rib, "notes": b_notes, "mention_bas": b_mention_bas,
    "texte": b_texte, "qr": b_qr, "signature": b_signature, "pied": b_pied, "bandeau": b_bandeau,
}


# ════════════════════════════════════════════════════════════════
#  Standard layout
# ════════════════════════════════════════════════════════════════

def render_classic(f: dict, cfg: dict, s: dict) -> io.BytesIO:
    from routes.facture import draw_header
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    ctx = Ctx(c, f, cfg, s)
    W, H, co, b = ctx.W, ctx.H, ctx.co, ctx.b
    c.setTitle(f"{ctx.titre} {ctx.numero}")
    SAFE_Y = 44 * mm
    x, w = 15 * mm, W - 30 * mm

    def new_page():
        b_pied(ctx); c.showPage()
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
        c.drawString(15 * mm, H - 12 * mm, f"{s['nom']}  ·  {ctx.titre} {ctx.numero}  (suite)")
        c.setFillColor(co["RED"]); c.rect(15 * mm, H - 14 * mm, W - 30 * mm, 0.6 * mm, fill=1, stroke=0)
        return H - 20 * mm

    def ensure(y, need):
        return new_page() if y - need < SAFE_Y else y

    draw_header(c, W, H, colors, ctx.titre, ctx.numero, ctx.now, cfg=cfg)
    ar = title_ar(f, b)
    if ar:
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 11); c.drawRightString(W - 15 * mm, H - 9 * mm, ar)
    y = H - 41 * mm
    y = b_client(ctx, x, y, w, 22 * mm, framed=True) - 3 * mm
    y = b_infos(ctx, x, y, w) - 3 * mm
    y = table_head(ctx, x, y, w)
    for idx, l in enumerate(f.get("lignes") or []):
        if y - row_height(ctx, x, w, l) < SAFE_Y:
            y = table_head(ctx, x, new_page(), w)
        y = table_row(ctx, x, y, w, l, idx)

    if y < SAFE_Y + 55 * mm:
        y = new_page()
    y -= 6 * mm
    y_left = b_recap(ctx, x, y, 80 * mm)
    y_right = b_totaux(ctx, W - 85 * mm, y, 70 * mm)
    y = min(y_left, y_right) - 4 * mm
    if b["lettres"]:
        y = b_lettres(ctx, x, ensure(y, 12 * mm), w) - 1 * mm
    if f.get("mention_fiscale") or f.get("_mention_doc"):
        y = b_mention(ctx, x, ensure(y, 12 * mm), w) - 1 * mm
    for fn in (b_conditions, b_rib, b_notes, b_mention_bas):
        y = ensure(y, 16 * mm)
        y = fn(ctx, x, y, w) - 1 * mm
    qr = b["qr_ttn"] and bool((f.get("efacture_reference") or "").strip() or f.get("efacture_ttn_xml"))
    if b["signature"] or qr:
        if y - (46 * mm if qr else 38 * mm) < 16 * mm:
            y = new_page()
        if qr:
            b_qr(ctx, x, y - 10 * mm, 28 * mm)
        if b["signature"]:
            b_signature(ctx, W - 75 * mm, y - 14 * mm, 60 * mm, 22 * mm)
    b_pied(ctx)
    c.save()
    buf.seek(0)
    return buf


# ════════════════════════════════════════════════════════════════
#  Designed layout
# ════════════════════════════════════════════════════════════════

PAGE_W_MM, PAGE_H_MM = 210, 297

# The standard layout expressed as blocks: the designer starts from it.
DEFAULT_LAYOUT = {
    "version": 1,
    "suite_y": 18,          # where the lines table restarts on the next pages (mm from the top)
    "blocks": [
        {"id": "logo", "type": "logo", "x": 10, "y": 5, "w": 28, "h": 28, "page": "first"},
        {"id": "societe", "type": "societe", "x": 42, "y": 7, "w": 85, "h": 28, "page": "first", "size": 18},
        {"id": "titre", "type": "titre", "x": 120, "y": 7, "w": 75, "h": 28, "page": "first", "align": "right"},
        {"id": "bandeau", "type": "bandeau", "x": 0, "y": 39, "w": 210, "h": 1.5, "page": "first"},
        {"id": "client", "type": "client", "x": 15, "y": 45, "w": 180, "h": 22, "page": "first"},
        {"id": "infos", "type": "infos", "x": 15, "y": 69, "w": 180, "h": 10, "page": "first"},
        {"id": "lignes", "type": "lignes", "x": 15, "y": 81, "w": 180, "h": 120, "page": "first"},
        {"id": "recap_tva", "type": "recap_tva", "x": 15, "y": 206, "w": 80, "h": 22, "page": "last"},
        {"id": "totaux", "type": "totaux", "x": 125, "y": 206, "w": 70, "h": 42, "page": "last"},
        {"id": "lettres", "type": "lettres", "x": 15, "y": 230, "w": 105, "h": 10, "page": "last"},
        {"id": "conditions", "type": "conditions", "x": 15, "y": 242, "w": 105, "h": 12, "page": "last"},
        {"id": "rib", "type": "rib", "x": 15, "y": 256, "w": 105, "h": 9, "page": "last"},
        {"id": "qr", "type": "qr", "x": 15, "y": 250, "w": 24, "h": 30, "page": "last", "visible": False},
        {"id": "signature", "type": "signature", "x": 135, "y": 252, "w": 60, "h": 22, "page": "last"},
        {"id": "pied", "type": "pied", "x": 0, "y": 283, "w": 210, "h": 14, "page": "all"},
    ],
}

TABLE_ROW_MM = 7.5


def _pt(v) -> float:
    return float(v or 0) * mm


def clean_layout(lay) -> dict:
    """A layout from the designer, checked: known block types, numbers inside the page."""
    if not isinstance(lay, dict):
        raise ValueError("Mise en page invalide")
    blocks, seen = [], set()
    for bl in (lay.get("blocks") or [])[:60]:
        if not isinstance(bl, dict):
            continue
        t = str(bl.get("type") or "")
        if t not in BLOCKS and t != "lignes":
            continue
        bid = str(bl.get("id") or t)[:40]
        if bid in seen:
            continue
        seen.add(bid)
        num = lambda k, lo, hi, d: max(lo, min(hi, float(bl.get(k) if bl.get(k) is not None else d)))
        out = {"id": bid, "type": t,
               "x": num("x", 0, PAGE_W_MM, 0), "y": num("y", 0, PAGE_H_MM, 0),
               "w": num("w", 2, PAGE_W_MM, 40), "h": num("h", 1, PAGE_H_MM, 10),
               "page": bl.get("page") if bl.get("page") in ("first", "last", "all") else "first",
               "visible": bl.get("visible") is not False}
        if bl.get("size") is not None:
            out["size"] = num("size", 5, 40, 9)
        if bl.get("align") in ("left", "center", "right"):
            out["align"] = bl["align"]
        if t == "texte":
            out["text"] = str(bl.get("text") or "")[:1000]
            out["bold"] = bool(bl.get("bold"))
        blocks.append(out)
    if not any(b_["type"] == "lignes" for b_ in blocks):
        raise ValueError("La mise en page doit contenir le tableau des lignes")
    return {"version": 1, "suite_y": max(5.0, min(150.0, float(lay.get("suite_y") or 18))), "blocks": blocks}


def render_layout(f: dict, cfg: dict, s: dict, layout: dict) -> io.BytesIO:
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    ctx = Ctx(c, f, cfg, s)
    H = ctx.H
    c.setTitle(f"{ctx.titre} {ctx.numero}")
    blocks = [bl for bl in layout["blocks"] if bl.get("visible", True)]
    table = next(bl for bl in layout["blocks"] if bl["type"] == "lignes")
    top = lambda bl: H - _pt(bl["y"])          # top edge, points

    def draw(bl):
        fn = BLOCKS.get(bl["type"])
        if not fn:
            return
        x, y, w, h = _pt(bl["x"]), top(bl), _pt(bl["w"]), _pt(bl["h"])
        # What does not fit in the block is cut at its edge (1 mm of slack for borders and
        # descenders) instead of running over its neighbours: the page matches the designer.
        c.saveState()
        p = c.beginPath()
        p.rect(x - mm, y - h - mm, w + 2 * mm, h + 2 * mm)
        c.clipPath(p, stroke=0, fill=0)
        try:
            fn(ctx, x, y, w, h, size=bl.get("size"),
               align=bl.get("align", "left" if bl["type"] != "titre" else "right"),
               text=bl.get("text", ""), bold=bl.get("bold", False))
        finally:
            c.restoreState()

    def page_blocks(kind):
        for bl in blocks:
            if bl["type"] != "lignes" and (bl["page"] == kind or bl["page"] == "all"):
                draw(bl)

    last_blocks = [bl for bl in blocks if bl["page"] == "last" and bl["type"] != "lignes"]
    # The table must stop above the last-page blocks (on the last page) and above any every-page
    # block that sits under it (footer).
    all_below = [bl["y"] for bl in blocks if bl["page"] == "all" and bl["y"] > table["y"]]
    page_bottom = H - _pt(min(all_below) if all_below else PAGE_H_MM - 10) + 2 * mm
    last_top = H - _pt(min((bl["y"] for bl in last_blocks), default=PAGE_H_MM - 10)) + 2 * mm
    x, w = _pt(table["x"]), _pt(table["w"])

    page_blocks("first")
    y = table_head(ctx, x, top(table), w)
    lignes = list(f.get("lignes") or [])
    for idx, l in enumerate(lignes):
        if y - row_height(ctx, x, w, l) < page_bottom:
            c.showPage()
            page_blocks("next")
            y = table_head(ctx, x, H - _pt(layout.get("suite_y", 18)), w)
        y = table_row(ctx, x, y, w, l, idx)
    if y < last_top:
        c.showPage()
        page_blocks("next")
    for bl in last_blocks:
        draw(bl)
    c.save()
    buf.seek(0)
    return buf


def render(f: dict, cfg: dict, s: dict) -> io.BytesIO:
    lay = cfg.get("_layout")
    if lay:
        try:
            return render_layout(f, cfg, s, clean_layout(lay))
        except ValueError:
            pass
    return render_classic(f, cfg, s)


def company_block(cfg: dict) -> dict:
    """The footer / company values (same keys as routes.devis._load_cfg)."""
    from routes.settings import company_ids
    return {"nom": cfg.get("societe_nom", "SOFEM"), "tag": cfg.get("societe_tagline", ""),
            "addr": cfg.get("societe_adresse", ""), "ville": cfg.get("societe_ville", ""),
            "web": cfg.get("societe_website", ""), "mf": company_ids(cfg), "pied": cfg.get("pdf_pied_custom", "")}


# ════════════════════════════════════════════════════════════════
#  Example invoice (preview of a look or a template)
# ════════════════════════════════════════════════════════════════

def sample_facture(nb_lignes: int = 3) -> dict:
    from routes.ventes_stock import line_amounts
    raw = [("Axe de transmission Ø120 — acier traité", "SOFEM-012", 4, "pcs", 250, 5, 19, True),
           ("Pignon denté Z32", "SOFEM-031", 10, "pcs", 42.5, 0, 19, True),
           ("Transport et livraison", "", 1, "forfait", 60, 0, 7, False)]
    while len(raw) < nb_lignes:
        i = len(raw) + 1
        raw.append((f"Pièce de rechange n° {i}", f"SOFEM-{100 + i}", 2, "pcs", 18.5, 0, 19, True))
    lignes, recap = [], {}
    tot = {"montant_ht": 0.0, "montant_fodec": 0.0, "montant_tva": 0.0}
    for des, code, qte, unite, pu, rem, taux, fodec_flag in raw[:max(nb_lignes, 1)]:
        a = line_amounts(qte, pu, rem, taux, fodec_flag, 1)
        lignes.append({"designation": des, "produit_code": code, "quantite": qte, "unite": unite,
                       "prix_unitaire_ht": pu, "remise_pct": rem, "taux_tva": taux,
                       **{k: float(v) for k, v in a.items()}})
        r = recap.setdefault(taux, {"taux_tva": taux, "base": 0.0, "montant_tva": 0.0})
        r["base"] += float(a["montant_ht"] + a["montant_fodec"]); r["montant_tva"] += float(a["montant_tva"])
        for k in tot:
            tot[k] += float(a[k])
    today = date.today()
    return {
        "numero": "FAC-APERÇU", "statut": "VALIDEE", "client_name": "Client Exemple SARL",
        "client_adresse": "Zone industrielle", "client_ville": "Sfax", "client_tel": "+216 74 000 000",
        "matricule_fiscal": "1234567A/A/M/000", "date_facture": today.isoformat(),
        "date_echeance": (today + timedelta(days=30)).isoformat(),
        "bls": [{"numero": "BL-APERÇU", "date_livraison": today.isoformat()}],
        "lignes": lignes, "tva_recap": sorted(recap.values(), key=lambda r: r["taux_tva"]),
        **{k: round(v, 3) for k, v in tot.items()}, "timbre": 1.0,
        "montant_ttc": round(sum(tot.values()) + 1.0, 3),
        "notes": "Exemple de note saisie sur la facture.", "mention_fiscale": None, "retenue": None,
        "efacture_reference": "TTN-APERCU-0000000000",
    }


def d(v):
    """Decimal → float for the renderer."""
    return float(v) if isinstance(v, Decimal) else v


def proforma_from(doc: dict, lignes: list, ref: str, date_doc, fodec_rate=1, mention=None) -> dict:
    """A quote or a customer order as a pro-forma invoice (same layout as the invoice, no number
    in the invoice series, nothing recorded). Lines carry their own VAT rate and FODEC (shared
    engine); an older document without them keeps one rate, FODEC spread in proportion to HT."""
    ht = float(doc.get("montant_ht") or 0)
    fodec = float(doc.get("montant_fodec") or 0)
    taux = float(doc.get("taux_tva") or 0)
    tva = float(doc.get("montant_tva") or 0)
    out_lines = []
    per_line = bool(lignes) and all(l.get("taux_tva") is not None for l in lignes)
    recap = None
    if per_line:
        from fiscal import totaux_document
        calc = [dict(l) for l in lignes]
        t = totaux_document(calc, taux or 19, fodec_rate, 0)
        recap = [{"taux_tva": float(g["taux_tva"]), "base": float(g["base"]), "montant_tva": float(g["montant_tva"])}
                 for g in t["tva_recap"]]
    for k, l in enumerate(lignes or []):
        lht = float(l.get("montant_ht") or 0)
        if per_line:
            lt, lf, lv = float(calc[k]["taux_tva"]), float(calc[k]["montant_fodec"]), float(calc[k]["montant_tva"])
        else:
            lt = taux
            lf = round(fodec * lht / ht, 3) if ht else 0.0
            lv = round((lht + lf) * taux / 100, 3)
        out_lines.append({"designation": l.get("designation"), "produit_code": l.get("produit_code"),
                          "quantite": float(l.get("quantite") or 0), "unite": l.get("unite") or "",
                          "prix_unitaire_ht": float(l.get("prix_unitaire_ht") or 0), "remise_pct": 0,
                          "taux_tva": lt, "montant_ht": lht, "montant_fodec": lf, "montant_tva": lv})
    if recap is None:
        recap = [{"taux_tva": taux, "base": ht + fodec, "montant_tva": tva}] if out_lines else []
    return {
        "numero": f"PRO-{doc.get('numero')}", "statut": "PROFORMA", "_titre": "FACTURE PROFORMA",
        "_ref": ref, "_mention_doc": "Facture proforma : document sans valeur comptable ni fiscale, "
                                     "établi à titre indicatif.",
        "client_id": doc.get("client_id"),
        "client_name": doc.get("client_name") or doc.get("client_nom") or "—",
        "client_adresse": doc.get("adresse"), "client_ville": doc.get("ville"),
        "client_tel": doc.get("telephone"), "matricule_fiscal": doc.get("matricule_fiscal"),
        "date_facture": str(date_doc or date.today())[:10], "date_echeance": None, "bls": [],
        "lignes": out_lines,
        "tva_recap": recap,
        "montant_ht": ht, "montant_fodec": fodec, "montant_tva": tva,
        "timbre": float(doc.get("timbre") or 0), "montant_ttc": float(doc.get("montant_ttc") or 0),
        "notes": doc.get("notes"), "mention_fiscale": mention, "retenue": None,
    }
