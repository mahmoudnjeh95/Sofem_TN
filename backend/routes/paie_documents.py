"""SOFEM — payroll documents (spec phase 1: P1.2-P1.8).

    GET  /api/paie/salaires/{id}/fiche                  payslip v2 (routes/paie.py → slips_pdf)
    GET  /api/paie/salaires/fiches.pdf?periode=…         bulk print, one slip per page, bookmarks (P1.4)
    GET  /api/paie/salaires/fiches.zip?periode=…         one PDF per employee
    GET  /api/paie/livre?periode=… | annee=…&format=pdf|xlsx|csv|json   livre de paie (P1.5)
    GET  /api/paie/recap?periode=…&format=pdf|xlsx|json  état mensuel de paie (P1.8)
    POST /api/paie/virements                             salary transfer order OV-YYYY-NNNN (P1.6)
    GET  /api/paie/virements?periode=…  ·  GET /api/paie/virements/{id}
    GET  /api/paie/virements/{id}/lettre.pdf  ·  GET /api/paie/virements/{id}/fichier
    POST /api/paie/virements/{id}/envoyer | executer | annuler
    POST /api/paie/attestations  ·  GET /api/paie/attestations  ·  GET /api/paie/attestations/{id}/pdf
    POST /api/paie/attestations/{id}/annuler             (P1.7)

Every document of a validated or paid slip is printed from what was frozen on the slip (D3). Printing
a validated slip or an attestation is refused while the employer's CNSS number is not set (P1.2).
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import zipfile
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas

from auth import get_current_user, get_pdf_user, require_roles_decorator
from database import get_db, log_activity, q, serialize
from payroll import labels as LB
from payroll.engine import D, fr_amount, r3, rib_cle_ok
from routes.ventes_stock import EPS, _rows, _user_nom, tx

router = APIRouter(prefix="/api/paie", tags=["paie-documents"])
ROLES = ["ADMIN", "MANAGER", "FINANCE"]
CHIEF = ["ADMIN", "MANAGER"]
PERIODE_RE = r"^\d{4}-(0[1-9]|1[0-2])$"
CNSS_MANQUANT = "Renseignez le n° d'affiliation CNSS de l'employeur (Finance › Paramètres financiers › Paie & CNSS)"


def _audit(db, user, request, action, eid, numero, summary, entity="PAIE"):
    try:
        log_activity(db, action=action, entity_type=entity, entity_id=eid, entity_numero=numero, user_id=user.get("id"),
                     user_nom=_user_nom(user), user_role=user.get("role"),
                     ip_address=request.client.host if request and request.client else None, changes_summary=summary[:500])
    except Exception:
        pass


def _pdf_role(user):
    if (user or {}).get("role") not in ROLES:
        raise HTTPException(403, "Accès réservé")


def _store():
    from payroll.params import ParamStore
    return ParamStore


def _ctx(db, lang="FR") -> dict:
    from routes.devis import _load_cfg, _pdf_colors
    from payroll.params import ParamStore
    cfg, so = _load_cfg(db)
    lang = (lang or "FR").upper()
    if lang not in ("FR", "FR_AR"):
        raise HTTPException(400, "Langue : FR ou FR_AR")
    return {"cfg": cfg, "so": so, "co": _pdf_colors(cfg), "lang": lang, "now": datetime.now().strftime("%d/%m/%Y"),
            "store": ParamStore.load(db)}


def _param(ctx, cle, jour=None):
    return ctx["store"].get(cle, jour or date.today())


def _safe(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", str(name or "")).strip("_")[:60] or "X"


# ════════════════════════════════════════════════════════════════
#  Payslips (P1.2-P1.4)
# ════════════════════════════════════════════════════════════════

def _prepare(cur, s: dict, ctx: dict) -> tuple:
    """(snapshot, cumuls, advance numbers) of a slip for printing (D3: frozen when validated)."""
    from payroll.documents import build_snapshot, compute_cumuls, legacy_snapshot
    cur.execute("SELECT * FROM employes WHERE id=%s", (s["employe_id"],))
    emp = cur.fetchone() or {}
    frozen = s["statut"] in ("VALIDE", "PAYE")
    if frozen and s.get("snapshot"):
        snap = s["snapshot"]
    elif frozen:
        snap = legacy_snapshot(s, emp, ctx["store"], ctx["cfg"])
    else:
        snap = build_snapshot(cur, s, emp, ctx["store"], ctx["cfg"])
    if frozen:
        cum = s.get("cumuls") or compute_cumuls(cur, s["employe_id"], s["periode"])
        cur.execute("""SELECT a.numero FROM avances_deductions d JOIN avances_salaire a ON a.id = d.avance_id
                       WHERE d.salaire_id=%s ORDER BY a.date_avance, a.id""", (s["id"],))
    else:
        cum = compute_cumuls(cur, s["employe_id"], s["periode"], extra=dict(s)) if s["statut"] == "BROUILLON" \
            else compute_cumuls(cur, s["employe_id"], s["periode"])
        cur.execute("""SELECT numero FROM avances_salaire WHERE employe_id=%s AND statut='VALIDE'
                       AND montant - montant_deduit > 0.0005 ORDER BY date_avance, id""", (s["employe_id"],))
    avs = [r["numero"] for r in cur.fetchall()]
    if frozen:
        er = snap.setdefault("employeur", {})
        if not er.get("cnss_numero"):
            # validated before the number was entered: the employer's registration number is its identity
            er["cnss_numero"] = str(_param(ctx, "employeur_cnss_numero") or "").strip()
        if not er.get("cnss_numero"):
            raise HTTPException(409, CNSS_MANQUANT)
    return snap, cum, avs


def _slips(cur, ids: list) -> list:
    cur.execute("SELECT * FROM salaires WHERE id = ANY(%s)", (list(ids),))
    by = {r["id"]: r for r in cur.fetchall()}
    return [by[i] for i in ids if i in by]


def slips_pdf(db, ids: list, lang="FR", outline=False) -> bytes:
    """One PDF, one slip per page (bookmark per employee when ``outline``)."""
    from payroll.documents import draw_payslip
    ctx = _ctx(db, lang)
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle("Bulletins de paie")
    with tx(db) as cur:
        rows = _slips(cur, ids)
        prepared = [(s, *_prepare(cur, s, ctx)) for s in rows]
    for i, (s, snap, cum, avs) in enumerate(prepared):
        draw_payslip(c, s, snap, cum, {**ctx, "avances": avs})
        if outline:
            key = f"sal{s['id']}"
            c.bookmarkPage(key)
            nom = (snap.get("employe") or {}).get("nom") or ""
            c.addOutlineEntry(f"{(snap.get('employe') or {}).get('matricule') or ''} {nom}".strip(), key, level=0)
        c.showPage()
    c.save()
    return buf.getvalue()


def _bulk_ids(db, periode, ids, statut, ordre, brouillons) -> list:
    """Slips of the period to print, in order (P1.4): non-cancelled; drafts only with brouillons=1;
    ``ids`` outside the period are ignored."""
    sts = {"VALIDE", "PAYE"} | ({"BROUILLON"} if brouillons else set())
    if statut:
        want = {x.strip().upper() for x in statut.split(",") if x.strip()}
        if not want <= {"BROUILLON", "VALIDE", "PAYE"}:
            raise HTTPException(400, "Statut : BROUILLON, VALIDE, PAYE")
        if "BROUILLON" in want and not brouillons:
            raise HTTPException(400, "Brouillons : ajoutez brouillons=1 (imprimés avec le filigrane PROJET)")
        sts &= want
    order = {"matricule": "COALESCE(s.emp_matricule, e.matricule)", "nom": "COALESCE(s.emp_nom, e.nom || ' ' || COALESCE(e.prenom,''))",
             "centre": "COALESCE(e.centre_cout, ''), COALESCE(s.emp_matricule, e.matricule)"}.get(ordre or "matricule")
    if not order:
        raise HTTPException(400, "Ordre : matricule, nom ou centre")
    sql = """SELECT s.id FROM salaires s JOIN employes e ON e.id = s.employe_id
              WHERE s.periode=%s AND s.statut = ANY(%s)"""
    args: list = [periode, sorted(sts)]
    if ids:
        try:
            wanted = [int(x) for x in ids.split(",") if x.strip()]
        except ValueError:
            raise HTTPException(400, "ids : liste d'identifiants séparés par des virgules")
        sql += " AND s.id = ANY(%s)"
        args.append(wanted)
    rows = q(db, sql + f" ORDER BY {order}, s.id", tuple(args))
    return [r["id"] for r in rows]


def _limit(db, n):
    from payroll.params import ParamStore
    mx = int(ParamStore.load(db).get("paie_impression_max_fiches", date.today()) or 500)
    if n > mx:
        raise HTTPException(400, f"{n} fiches demandées : au plus {mx} par impression (paramètre paie_impression_max_fiches). "
                                 "Filtrez par ids ou par statut.")


@router.get("/salaires/fiches.pdf")
def fiches_pdf(request: Request, periode: str = Query(..., pattern=PERIODE_RE), ids: Optional[str] = None,
               statut: Optional[str] = None, ordre: str = "matricule", brouillons: int = 0, lang: str = "FR",
               user=Depends(get_pdf_user), db=Depends(get_db)):
    _pdf_role(user)
    sel = _bulk_ids(db, periode, ids, statut, ordre, bool(brouillons))
    if not sel:
        raise HTTPException(404, "Aucune fiche à imprimer pour cette sélection")
    _limit(db, len(sel))
    data = slips_pdf(db, sel, lang, outline=True)
    _audit(db, user, request, "PAIE_IMPRESSION", None, periode, f"Impression groupée {periode} : {len(sel)} fiche(s) (PDF)")
    return StreamingResponse(io.BytesIO(data), media_type="application/pdf",
                             headers={"Content-Disposition": f'inline; filename="bulletins-{periode}.pdf"'})


@router.get("/salaires/fiches.zip")
def fiches_zip(request: Request, periode: str = Query(..., pattern=PERIODE_RE), ids: Optional[str] = None,
               statut: Optional[str] = None, ordre: str = "matricule", brouillons: int = 0, lang: str = "FR",
               user=Depends(get_pdf_user), db=Depends(get_db)):
    _pdf_role(user)
    sel = _bulk_ids(db, periode, ids, statut, ordre, bool(brouillons))
    if not sel:
        raise HTTPException(404, "Aucune fiche à imprimer pour cette sélection")
    _limit(db, len(sel))
    buf = io.BytesIO()
    names = {r["id"]: r for r in q(db, """SELECT s.id, s.numero, COALESCE(s.emp_nom, e.nom) AS nom FROM salaires s
                                         JOIN employes e ON e.id = s.employe_id WHERE s.id = ANY(%s)""", (sel,))}
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for sid in sel:
            r = names[sid]
            z.writestr(f"{_safe(r['numero'])}_{_safe(r['nom'])}.pdf", slips_pdf(db, [sid], lang))
    _audit(db, user, request, "PAIE_IMPRESSION", None, periode, f"Impression groupée {periode} : {len(sel)} fiche(s) (ZIP)")
    return Response(buf.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="bulletins-{periode}.zip"'})


# ════════════════════════════════════════════════════════════════
#  Livre de paie (P1.5) and monthly recap (P1.8)
# ════════════════════════════════════════════════════════════════

# (key, header, source) — gains are listed only when used in the month
_GAINS = [("salaire_base", "Salaire de base"), ("heures_sup", "Heures sup."), ("primes", "Primes exc."),
          ("indemnites", "Indemnités"), ("absences", "Absences")]
_TAIL = [("brut", "Brut"), ("base_cnss", "Base CNSS"), ("cnss_seule", "CNSS sal."), ("perte_emploi_salarie", "Perte empl. sal."),
         ("salaire_imposable", "Imposable"), ("irpp", "IRPP"), ("css", "CSS"), ("autres_retenues", "Autres ret."),
         ("avances", "Avances"), ("net_a_payer", "Net"), ("cnss_patronale_seule", "CNSS pat."),
         ("perte_emploi_patronal", "Perte empl. pat."), ("accident_travail", "Acc. travail"), ("tfp", "TFP"),
         ("foprolos", "FOPROLOS"), ("cout_total", "Coût total")]


def _livre_rows(db, periode: str) -> list:
    from payroll.documents import temps
    rows = _rows(q(db, """SELECT s.*, e.matricule AS e_matricule, e.nom AS e_nom, e.prenom AS e_prenom, e.cin AS e_cin,
                                 e.numero_piece AS e_piece, e.cnss AS e_cnss, e.categorie AS e_categorie, e.centre_cout,
                                 e.date_embauche AS e_embauche, e.date_sortie AS e_sortie
                          FROM salaires s JOIN employes e ON e.id = s.employe_id
                          WHERE s.periode=%s AND s.statut IN ('VALIDE','PAYE')
                          ORDER BY COALESCE(s.emp_matricule, e.matricule), s.id""", (periode,)))
    out = []
    for s in rows:
        snap = s.get("snapshot") or {}
        e = snap.get("employe") or {}
        if not e:
            e = {"date_embauche": str(s.get("emp_date_embauche") or s.get("e_embauche") or "") or None,
                 "date_sortie": str(s.get("e_sortie") or "") or None}
        tp = temps(s, {"employe": e})
        base_cnss = D(s.get("base_cnss") if s.get("base_cnss") is not None else s["brut"])
        imposable = D(s.get("salaire_imposable") if s.get("salaire_imposable") is not None else D(s["brut"]) - D(s["cnss_salarie"]))
        out.append({
            "id": s["id"], "numero": s["numero"], "type_fiche": s.get("type_fiche") or "MENSUEL",
            "matricule": e.get("matricule") or s.get("emp_matricule") or s["e_matricule"],
            "nom": e.get("nom") or s.get("emp_nom") or f"{s['e_nom']} {s.get('e_prenom') or ''}".strip(),
            "cin": e.get("numero_piece") or s.get("emp_cin") or s.get("e_piece") or s.get("e_cin") or "",
            "cnss": e.get("cnss") or s.get("emp_cnss") or s.get("e_cnss") or "",
            "categorie": e.get("categorie") or s.get("e_categorie") or "", "centre_cout": s.get("centre_cout") or "",
            "mode_paiement": s.get("mode_paiement") or "",
            "jours": tp["jours_payes"], "heures": tp["heures_normales"], "hs_heures": D(s.get("hs_heures")),
            "salaire_base": D(s["salaire_base"]), "heures_sup": D(s["heures_sup"]), "primes": D(s["primes"]),
            "indemnites": D(s["indemnites"]), "absences": -D(s["absences"]), "brut": D(s["brut"]), "base_cnss": base_cnss,
            "cnss_seule": D(s["cnss_salarie"]) - D(s.get("perte_emploi_salarie")),
            "perte_emploi_salarie": D(s.get("perte_emploi_salarie")), "cnss_salarie": D(s["cnss_salarie"]),
            "salaire_imposable": imposable, "irpp": D(s["irpp"]), "css": D(s.get("css")),
            "autres_retenues": D(s["autres_retenues"]), "avances": D(s["avances"]), "net_a_payer": D(s["net_a_payer"]),
            "cnss_patronale_seule": D(s["cnss_patronal"]) - D(s.get("perte_emploi_patronal")),
            "perte_emploi_patronal": D(s.get("perte_emploi_patronal")), "cnss_patronal": D(s["cnss_patronal"]),
            "accident_travail": D(s.get("accident_travail")), "tfp": D(s.get("tfp")), "foprolos": D(s.get("foprolos")),
            "cout_total": D(s["brut"]) + D(s["cnss_patronal"]) + D(s.get("accident_travail")) + D(s.get("tfp")) + D(s.get("foprolos")),
        })
    return out


_SUMMABLE = ("jours", "heures", "hs_heures", "salaire_base", "heures_sup", "primes", "indemnites", "absences", "brut", "base_cnss",
             "cnss_seule", "perte_emploi_salarie", "cnss_salarie", "salaire_imposable", "irpp", "css", "autres_retenues",
             "avances", "net_a_payer", "cnss_patronale_seule", "perte_emploi_patronal", "cnss_patronal", "accident_travail",
             "tfp", "foprolos", "cout_total")


def _totaux(rows: list) -> dict:
    return {k: sum((D(r.get(k)) for r in rows), Decimal(0)) for k in _SUMMABLE}


def _livre_columns(rows: list) -> list:
    """[(key, header, kind)] — kind 'txt' or 'num' / 'qty'."""
    tot = _totaux(rows)
    cols = [("matricule", "Matricule", "txt"), ("nom", "Nom et prénom", "txt"), ("cin", "CIN / pièce", "txt"),
            ("cnss", "N° CNSS", "txt"), ("categorie", "Cat.", "txt"), ("jours", "Jours", "qty"), ("heures", "H. norm.", "qty"),
            ("hs_heures", "HS (h)", "qty")]
    cols += [(k, h, "num") for k, h in _GAINS if k == "salaire_base" or tot[k] != 0]
    cols += [(k, h, "num") for k, h in _TAIL]
    return cols


def _employer(ctx) -> dict:
    from payroll.documents import employer_identity
    return employer_identity(ctx["store"], date.today(), ctx["cfg"])


def _fmt_cell(v, kind):
    if kind == "txt":
        return str(v or "")
    if kind == "qty":
        d = D(v)
        return str(d.normalize()) if d != d.to_integral_value() else str(int(d))
    return fr_amount(v)


MIN_PT = 6.0   # Q-DEV-11: nothing in the register below 6 pt


def _draw_fit_right(c, x_right, y, text, width, font="Helvetica", size=6.6, min_size=MIN_PT):
    from pdf_arabic import string_width
    while size > min_size and string_width(text, font, size) > width:
        size -= 0.2
    c.setFont(font, max(size, min_size))
    c.drawRightString(x_right, y, text)


def _draw_fit_left(c, x, y, text, width, font="Helvetica", size=6.6, min_size=MIN_PT):
    from pdf_facture import fit
    from pdf_arabic import string_width
    while size > min_size and string_width(text, font, size) > width:
        size -= 0.2
    size = max(size, min_size)
    c.setFont(font, size)
    c.drawString(x, y, fit(text, font, size, width))


def _wrap2(text: str, font: str, size: float, width: float) -> list:
    """A column header on at most two lines."""
    from pdf_arabic import string_width
    words = text.split()
    for i in range(1, len(words)):
        a, b = " ".join(words[:i]), " ".join(words[i:])
        if string_width(a, font, size) <= width and string_width(b, font, size) <= width:
            return [a, b]
    return [text]


def _livre_bands(cols: list, annual: bool = False) -> list:
    """Q-DEV-11: band A identity → net, band B identity (matricule, name) → employer contributions → total
    cost. The annual recap puts the twelve monthly gross amounts in a band of their own."""
    ident = [c for c in cols if c[0] in ("matricule", "nom")]
    keys = [c[0] for c in cols]
    i_net = keys.index("net_a_payer") + 1
    salarie, employeur = cols[:i_net], ident + cols[i_net:]
    if not annual:
        return [("Partie salarié", salarie), ("Partie employeur", employeur)]
    i_brut = keys.index("brut") + 1
    return [("Bruts mensuels", cols[:i_brut]), ("Partie salarié", ident + cols[i_brut:i_net]), ("Partie employeur", employeur)]


def _register_pdf(title: str, numero: str, bands: list, rows: list, ctx: dict, sous_titre: str, arrete: Optional[str] = None) -> bytes:
    """A4 landscape register printed in bands (Q-DEV-11): all the pages of band A, then of band B…; each band
    has its own "À reporter" / "Report" lines and totals; "page n / N" runs over the whole document; no text
    below 6 pt."""
    from routes.facture import draw_header, draw_footer
    W, H = landscape(A4)
    co, so, cfg = ctx["co"], ctx["so"], ctx["cfg"]
    x0, x1 = 8 * mm, W - 8 * mm
    widths = {"matricule": 15, "nom": 32, "cin": 15, "cnss": 15, "categorie": 9, "mois": 11}
    qty_w = 10
    row_h = 4.4 * mm
    head_h = 7.6 * mm
    top = H - 58 * mm
    bottom = 30 * mm
    per_page = max(int((top - head_h - bottom) / row_h) - 2, 1)
    chunks = [rows[i:i + per_page] for i in range(0, len(rows), per_page)] or [[]]
    n_pages = len(chunks) * len(bands)
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=(W, H))
    c.setTitle(title)
    er = _employer(ctx)
    page_no = 0
    for band_label, cols in bands:
        fixed = sum(widths.get(k, 12) for k, _h, kind in cols if kind == "txt") + qty_w * sum(1 for *_x, kind in cols if kind == "qty")
        n_num = sum(1 for *_x, kind in cols if kind == "num")
        nw = ((x1 - x0) / mm - fixed) / max(n_num, 1)
        xs, x = [], x0
        for k, _h, kind in cols:
            w = (widths.get(k, 12) if kind == "txt" else qty_w if kind == "qty" else nw) * mm
            xs.append((x, w))
            x += w
        nums = [k for k, _h, kind in cols if kind != "txt"]
        carried = {k: Decimal(0) for k in nums}
        first_txt = next((k for k, _h, kind in cols if kind == "txt" and k != "matricule"), cols[0][0])

        def line(y, values, bold=False, fill=None):
            if fill is not None:
                c.setFillColor(fill); c.rect(x0, y - 1.4 * mm, x1 - x0, row_h, fill=1, stroke=0)
            c.setFillColor(co["DARK"])
            font = "Helvetica-Bold" if bold else "Helvetica"
            for (k, _h, kind), (xx, w), v in zip(cols, xs, values):
                if kind == "txt":
                    _draw_fit_left(c, xx + 0.6 * mm, y, str(v), w - 1.2 * mm, font=font)
                else:
                    _draw_fit_right(c, xx + w - 0.6 * mm, y, v, w - 1.2 * mm, font=font)

        def label_row(text):
            return [(text if k == first_txt else "") if kind == "txt" else _fmt_cell(carried[k], kind) for k, _h, kind in cols]

        for pi, chunk in enumerate(chunks, start=1):
            page_no += 1
            draw_header(c, W, H, colors, title, numero, ctx["now"], cfg=cfg)
            c.setFillColor(co["DARK"]); c.setFont("Helvetica", 7.5)
            c.drawString(x0, H - 46 * mm, f"{er['raison_sociale']} · MF {er['matricule_fiscal']} · N° d'affiliation CNSS employeur : "
                                          f"{er['cnss_numero'] or '—'}" + (f" · Code d'exploitation {er['code_exploitation']}" if er['code_exploitation'] else ""))
            c.drawString(x0, H - 50 * mm, sous_titre)
            c.setFont("Helvetica-Bold", 8)
            c.drawString(x0, H - 54 * mm, band_label + (f" ({len(bands)} parties : imprimées l'une après l'autre)" if pi == 1 else ""))
            if arrete:
                c.setFillColor(co["RED"]); c.setFont("Helvetica-Bold", 8)
                c.drawRightString(x1, H - 50 * mm, arrete)
            y = top
            c.setFillColor(co["HEAD"]); c.rect(x0, y - head_h + 3.4 * mm, x1 - x0, head_h, fill=1, stroke=0)
            c.setFillColor(colors.white)
            for (k, h, kind), (xx, w) in zip(cols, xs):
                lines = _wrap2(h, "Helvetica-Bold", MIN_PT, w - 1.2 * mm)
                for li, txt in enumerate(lines):
                    yy = y - li * 2.8 * mm if len(lines) == 2 else y - 1.4 * mm
                    if kind == "txt":
                        _draw_fit_left(c, xx + 0.6 * mm, yy, txt, w - 1.2 * mm, font="Helvetica-Bold", size=MIN_PT)
                    else:
                        _draw_fit_right(c, xx + w - 0.6 * mm, yy, txt, w - 1.2 * mm, font="Helvetica-Bold", size=MIN_PT)
            y -= head_h + 0.4 * mm
            if pi > 1:
                line(y, label_row("Report"), bold=True, fill=co["LIGHT"])
                y -= row_h
            for r in chunk:
                line(y, [_fmt_cell(r.get(k), kind) for k, _h, kind in cols])
                for k in nums:
                    carried[k] += D(r.get(k))
                y -= row_h
            if pi < len(chunks):
                line(y, label_row("À reporter"), bold=True, fill=co["LIGHT"])
            else:
                vals = label_row("TOTAL")
                if cols[0][0] == "matricule" and first_txt != "matricule":
                    vals[0] = f"{len(rows)} lig."
                line(y, vals, bold=True, fill=co["LIGHT"])
            c.setFillColor(co["DARK"]); c.setFont("Helvetica", 7)
            c.drawRightString(x1, 18 * mm, f"Page {page_no} / {n_pages}")
            draw_footer(c, W, colors, numero, ctx["now"], so["nom"], so["tag"], so["addr"], so["ville"], so["web"], so["mf"], so["pied"], cfg=cfg)
            c.showPage()
    c.save()
    return buf.getvalue()


def _livre_mois_pdf(db, periode: str, ctx: dict, arrete: Optional[str] = None) -> bytes:
    import calendar
    rows = _livre_rows(db, periode)
    y, m = int(periode[:4]), int(periode[5:])
    sous = (f"Période du 01/{m:02d}/{y} au {calendar.monthrange(y, m)[1]:02d}/{m:02d}/{y} — "
            f"{len(rows)} bulletin(s) validé(s) ou payé(s)")
    return _register_pdf("LIVRE DE PAIE", f"LP-{periode}", _livre_bands(_livre_columns(rows)), rows, ctx, sous, arrete)


def archive_livre(db, periode: str, evenement: str, arrete_date: date, user_id=None) -> bool:
    """Store the livre de paie of ``periode`` as filed ("Livre arrêté le <arrete_date>"); no-op when already
    stored. Returns True when a copy was stored now."""
    if q(db, "SELECT 1 FROM documents_paie WHERE type='LIVRE_PAIE' AND periode=%s", (periode,), fetch_one=True):
        return False
    data = _livre_mois_pdf(db, periode, _ctx(db), f"Livre arrêté le {arrete_date:%d/%m/%Y}")
    with tx(db) as cur:
        cur.execute("""INSERT INTO documents_paie (type, periode, sha256, fichier, created_by, arrete_date, evenement)
                       VALUES ('LIVRE_PAIE', %s, %s, %s, %s, %s, %s) ON CONFLICT (type, periode) DO NOTHING""",
                    (periode, hashlib.sha256(data).hexdigest(), data, user_id, arrete_date, evenement))
    return True


def archive_livre_if_due(db, periode: str, evenement: str = "DECLARATION", user_id=None) -> bool:
    """Review R1.3. At the filing of the monthly return of M, the livre of M is archived only when no slip of
    M is still BROUILLON or VALIDE (unpaid slips of M are not in that return and can still be recomputed);
    otherwise it waits for the CNSS quarter (``archive_livres_trimestre``)."""
    dep = q(db, "SELECT date_depot FROM declarations_mensuelles WHERE periode=%s", (periode,), fetch_one=True)
    if not dep:
        return False
    if q(db, "SELECT 1 FROM salaires WHERE periode=%s AND statut IN ('BROUILLON','VALIDE') LIMIT 1", (periode,), fetch_one=True):
        return False
    if not q(db, "SELECT 1 FROM salaires WHERE periode=%s AND statut IN ('VALIDE','PAYE') LIMIT 1", (periode,), fetch_one=True):
        return False
    return archive_livre(db, periode, evenement, dep["date_depot"] or date.today(), user_id)


def archive_livres_trimestre(db, annee: int, trimestre: int, date_depot: date, user_id=None) -> list:
    """Review R1.3: the filing of a CNSS quarter archives the livre of each of its months not archived yet,
    dated with the CNSS filing date. Called by the CNSS quarterly filing (Phase 4)."""
    out = []
    for m in range(3 * trimestre - 2, 3 * trimestre + 1):
        p = f"{annee:04d}-{m:02d}"
        if q(db, "SELECT 1 FROM salaires WHERE periode=%s AND statut IN ('VALIDE','PAYE') LIMIT 1", (p,), fetch_one=True) \
                and archive_livre(db, p, "CNSS_TRIMESTRE", date_depot, user_id):
            out.append(p)
    return out


def drop_livre_archive(db, periode: str, evenement: str = "DECLARATION") -> None:
    """The filing of the return is undone: the copy archived at that filing goes with it."""
    from database import exe
    exe(db, "DELETE FROM documents_paie WHERE type='LIVRE_PAIE' AND periode=%s AND evenement=%s", (periode, evenement))


def _livre_annuel(db, annee: int) -> tuple:
    months = [f"{annee:04d}-{m:02d}" for m in range(1, 13)]
    per_emp: dict = {}
    for per in months:
        for r in _livre_rows(db, per):
            e = per_emp.setdefault(r["matricule"], {"matricule": r["matricule"], "nom": r["nom"], "_rows": []})
            e["_rows"].append(r)
            e[f"m{per[5:]}"] = D(e.get(f"m{per[5:]}")) + r["brut"]
    out = []
    for e in sorted(per_emp.values(), key=lambda x: x["matricule"] or ""):
        tot = _totaux(e.pop("_rows"))
        out.append({**e, **tot})
    cols = [("matricule", "Matricule", "txt"), ("nom", "Nom et prénom", "txt")]
    cols += [(f"m{m:02d}", f"Brut {m:02d}", "num") for m in range(1, 13)]
    cols += [(k, h, "num") for k, h in _TAIL]
    return cols, out


@router.get("/livre")
def livre(request: Request, periode: Optional[str] = Query(None, pattern=PERIODE_RE), annee: Optional[int] = None,
          format: str = "pdf", user=Depends(get_pdf_user), db=Depends(get_db)):
    """Livre de paie (registre de paie, P1.5): a month (``periode``) or the annual recap (``annee``)."""
    _pdf_role(user)
    fmt = (format or "pdf").lower()
    if fmt not in ("pdf", "xlsx", "csv", "json"):
        raise HTTPException(400, "Format : pdf, xlsx, csv ou json")
    if bool(periode) == bool(annee):
        raise HTTPException(400, "Indiquez periode=AAAA-MM ou annee=AAAA")
    ctx = _ctx(db)
    if periode:
        rows = _livre_rows(db, periode)
        cols = _livre_columns(rows)
        name = f"livre-paie-{periode}"
        titre, numero, sous = "LIVRE DE PAIE", f"LP-{periode}", ""
    else:
        if not 2000 <= int(annee) <= 2100:
            raise HTTPException(400, "Année invalide")
        cols, rows = _livre_annuel(db, int(annee))
        name = f"livre-paie-{annee}"
        titre, numero, sous = "LIVRE DE PAIE ANNUEL", f"LP-{annee}", f"Année {annee} — {len(rows)} salarié(s)"
    tot = _totaux(rows) if periode else {k: sum((D(r.get(k)) for r in rows), Decimal(0)) for k, _h, kind in cols if kind != "txt"}
    if fmt == "json":
        return {"periode": periode, "annee": annee, "colonnes": [{"cle": k, "libelle": h, "type": kind} for k, h, kind in cols],
                "lignes": serialize([{k: (float(v) if isinstance(v, Decimal) else v) for k, v in r.items()} for r in rows]),
                "totaux": {k: float(r3(v)) for k, v in tot.items()}}
    if fmt in ("xlsx", "csv"):
        from payroll.xlsx import csv_fr, workbook
        table = [[h for _k, h, _t in cols]]
        for r in rows:
            table.append([(r.get(k) if kind == "txt" else (float(r3(D(r.get(k)))) if kind == "num" else float(D(r.get(k)))))
                          for k, _h, kind in cols])
        table.append([("TOTAL" if k == "nom" else "") if kind == "txt" else float(r3(D(tot.get(k)))) for k, _h, kind in cols])
        if fmt == "csv":
            return Response(csv_fr(table), media_type="text/csv; charset=utf-8",
                            headers={"Content-Disposition": f'attachment; filename="{name}.csv"'})
        return Response(workbook([(titre.title()[:31], table, 1)]),
                        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="{name}.xlsx"'})
    # PDF: the copy archived at the filing (R1.3) when there is one, else the live register
    if periode:
        stored = q(db, "SELECT fichier FROM documents_paie WHERE type='LIVRE_PAIE' AND periode=%s", (periode,), fetch_one=True)
        data = bytes(stored["fichier"]) if stored else _livre_mois_pdf(db, periode, ctx)
    else:
        data = _register_pdf(titre, numero, _livre_bands(cols, annual=True), rows, ctx, sous)
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{name}.pdf"'})


def _recap_data(db, periode: str, ctx) -> dict:
    from payroll.params import month_bounds
    from routes.tva import echeances_config
    first, last = month_bounds(periode)
    rows = _rows(q(db, """SELECT s.*, e.centre_cout, e.date_embauche AS e_embauche, e.date_sortie AS e_sortie, e.mode_paiement AS e_mode
                          FROM salaires s JOIN employes e ON e.id = s.employe_id
                          WHERE s.periode=%s AND s.statut <> 'ANNULE'""", (periode,)))
    t = lambda k: r3(sum((D(r.get(k)) for r in rows), Decimal(0)))
    rub = [("Salaire de base", t("salaire_base")), ("Heures supplémentaires", t("heures_sup")), ("Primes exceptionnelles", t("primes")),
           ("Indemnités", t("indemnites")), ("Absences", -t("absences")), ("SALAIRE BRUT", t("brut")),
           ("CNSS salarié (y c. perte d'emploi)", t("cnss_salarie")), ("IRPP", t("irpp")), ("CSS", t("css")),
           ("Autres retenues", t("autres_retenues")), ("Avances déduites", t("avances")), ("NET À PAYER", t("net_a_payer")),
           ("CNSS patronale (y c. perte d'emploi)", t("cnss_patronal")), ("Accident du travail", t("accident_travail")),
           ("TFP", t("tfp")), ("FOPROLOS", t("foprolos"))]
    cout = t("brut") + t("cnss_patronal") + t("accident_travail") + t("tfp") + t("foprolos")
    rub.append(("COÛT TOTAL EMPLOYEUR", r3(cout)))
    centres: dict = {}
    for r in rows:
        k = r.get("centre_cout") or "—"
        x = centres.setdefault(k, {"centre": k, "nb": 0, "brut": Decimal(0), "net": Decimal(0), "cout": Decimal(0)})
        x["nb"] += 1
        x["brut"] += D(r["brut"])
        x["net"] += D(r["net_a_payer"])
        x["cout"] += D(r["brut"]) + D(r["cnss_patronal"]) + D(r.get("accident_travail")) + D(r.get("tfp")) + D(r.get("foprolos"))
    modes: dict = {}
    for r in rows:
        m_ = r.get("mode_paiement") or r.get("e_mode") or "VIREMENT"
        modes[m_] = modes.get(m_, Decimal(0)) + D(r["net_a_payer"])
    entrees = sum(1 for r in rows if r.get("e_embauche") and first <= r["e_embauche"] <= last)
    sorties = sum(1 for r in rows if r.get("e_sortie") and first <= r["e_sortie"] <= last)
    ech = echeances_config(ctx["store"])
    y, m = int(periode[:4]), int(periode[5:])
    qn = (m - 1) // 3 + 1
    qd_y, qd_m = (y + 1, 1) if qn == 4 else (y, qn * 3 + 1)
    due_cnss = date(qd_y, qd_m, ech["cnss"](y, qn))
    a_payer = [("Salaires nets — " + LB.MODES.get(k, k).lower(), r3(v), None) for k, v in sorted(modes.items())]
    a_payer.append(("CNSS du mois (salarié + patronal + AT + perte d'emploi)",
                    r3(t("cnss_salarie") + t("cnss_patronal") + t("accident_travail")), due_cnss))
    # R1.4: the taxes are declared with the month in which the salary is paid — a paid slip by its payment
    # date, an unpaid one by the later of its planned date and today — and due on the declaration day of
    # the following month.
    from payroll.clock import today as _today
    auj = _today()
    groups: dict = {}
    for r in rows:
        pd_ = r.get("date_paiement") if r["statut"] == "PAYE" else max(r.get("date_paiement_prevue") or last, auj)
        groups.setdefault((pd_.year, pd_.month), []).append(r)
    several = len(groups) > 1
    for (py_, pm_), grp in sorted(groups.items()):
        ny, nm = (py_ + 1, 1) if pm_ == 12 else (py_, pm_ + 1)
        due = date(ny, nm, ech["mensuelle"](py_, pm_))
        g = lambda k: r3(sum((D(r.get(k)) for r in grp), Decimal(0)))
        suffix = f" — paiements de {pm_:02d}/{py_}" if several else ""
        a_payer += [(f"IRPP à retenir{suffix}", g("irpp"), due), (f"CSS à retenir{suffix}", g("css"), due),
                    (f"TFP{suffix}", g("tfp"), due), (f"FOPROLOS{suffix}", g("foprolos"), due)]
    statuts: dict = {}
    for r in rows:
        statuts[r["statut"]] = statuts.get(r["statut"], 0) + 1
    return {"periode": periode, "effectif": len(rows), "entrees": entrees, "sorties": sorties, "statuts": statuts,
            "brouillons": statuts.get("BROUILLON", 0),
            "rubriques": rub, "centres": sorted(centres.values(), key=lambda x: x["centre"]), "a_payer": a_payer}


@router.get("/recap")
def recap(periode: str = Query(..., pattern=PERIODE_RE), format: str = "pdf", user=Depends(get_pdf_user), db=Depends(get_db)):
    """État mensuel de paie (P1.8): what the accountant signs off before validation (drafts included)."""
    _pdf_role(user)
    fmt = (format or "pdf").lower()
    if fmt not in ("pdf", "xlsx", "json"):
        raise HTTPException(400, "Format : pdf, xlsx ou json")
    ctx = _ctx(db)
    d = _recap_data(db, periode, ctx)
    if fmt == "json":
        return {**d, "rubriques": [{"libelle": a, "montant": float(b)} for a, b in d["rubriques"]],
                "centres": [{**x, "brut": float(r3(x["brut"])), "net": float(r3(x["net"])), "cout": float(r3(x["cout"]))}
                            for x in d["centres"]],
                "a_payer": [{"libelle": a, "montant": float(b), "echeance": str(c) if c else None} for a, b, c in d["a_payer"]]}
    if fmt == "xlsx":
        from payroll.xlsx import workbook
        s1 = [["Rubrique", "Montant"]] + [[a, float(b)] for a, b in d["rubriques"]]
        s2 = [["Centre de coût", "Fiches", "Brut", "Net", "Coût total"]] + \
             [[x["centre"], x["nb"], float(r3(x["brut"])), float(r3(x["net"])), float(r3(x["cout"]))] for x in d["centres"]]
        s3 = [["À payer", "Montant", "Échéance"]] + [[a, float(b), (c.strftime("%d/%m/%Y") if c else "")] for a, b, c in d["a_payer"]]
        s3 += [[], ["Effectif", d["effectif"]], ["Entrées", d["entrees"]], ["Sorties", d["sorties"]]]
        if d["brouillons"]:
            s3.append([f"Provisoire — contient {d['brouillons']} brouillon(s)"])
        return Response(workbook([("Rubriques", s1, 1), ("Centres de coût", s2, 1), ("À payer", s3, 1)]),
                        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="recap-paie-{periode}.xlsx"'})
    from routes.facture import draw_header, draw_footer
    W, H = A4
    co, so, cfg = ctx["co"], ctx["so"], ctx["cfg"]
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"État mensuel de paie {periode}")
    draw_header(c, W, H, colors, "ÉTAT MENSUEL DE PAIE", f"RP-{periode}", ctx["now"], cfg=cfg)
    er = _employer(ctx)
    x0, x1 = 15 * mm, W - 15 * mm
    y = H - 48 * mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
    c.drawString(x0, y, f"Période {periode[5:]}/{periode[:4]} · N° d'affiliation CNSS employeur : {er['cnss_numero'] or '—'}")
    y -= 5 * mm
    st = ", ".join(f"{LB_STATUT.get(k, k)} {v}" for k, v in sorted(d["statuts"].items())) or "aucune fiche"
    c.drawString(x0, y, f"Effectif : {d['effectif']} fiche(s) ({st}) · entrées {d['entrees']} · sorties {d['sorties']}")
    if d["brouillons"]:
        c.setFillColor(co["RED"]); c.setFont("Helvetica-Bold", 9)
        c.drawRightString(x1, H - 48 * mm, f"Provisoire — contient {d['brouillons']} brouillon(s)")
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)

    def table(y, title, head, rows, widths):
        c.setFillColor(co["HEAD"]); c.setFont("Helvetica-Bold", 9); c.drawString(x0, y, title)
        y -= 5 * mm
        c.setFillColor(co["LIGHT"]); c.rect(x0, y - 1.5 * mm, x1 - x0, 5 * mm, fill=1, stroke=0)
        xs = [x0]
        for w in widths[:-1]:
            xs.append(xs[-1] + w * mm)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 7.5)
        for i, h in enumerate(head):
            (c.drawString if i == 0 else c.drawRightString)(xs[i] + (1.5 * mm if i == 0 else widths[i] * mm - 1.5 * mm), y, h)
        y -= 5 * mm
        for row in rows:
            bold = str(row[0]).isupper()
            c.setFont("Helvetica-Bold" if bold else "Helvetica", 7.5)
            for i, v in enumerate(row):
                (c.drawString if i == 0 else c.drawRightString)(xs[i] + (1.5 * mm if i == 0 else widths[i] * mm - 1.5 * mm), y, str(v))
            y -= 4.3 * mm
        return y - 3 * mm

    y -= 9 * mm
    y = table(y, "Totaux par rubrique", ["Rubrique", "Montant (TND)"], [(a, fr_amount(b)) for a, b in d["rubriques"]], [120, 60])
    y = table(y, "Par centre de coût", ["Centre", "Fiches", "Brut", "Net", "Coût total"],
              [(x["centre"], x["nb"], fr_amount(x["brut"]), fr_amount(x["net"]), fr_amount(x["cout"])) for x in d["centres"]],
              [60, 20, 33, 33, 34])
    y = table(y, "Montants à payer et échéances", ["Nature", "Montant (TND)", "Échéance"],
              [(a, fr_amount(b), c_.strftime("%d/%m/%Y") if c_ else "—") for a, b, c_ in d["a_payer"]], [110, 40, 30])
    c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 8)
    c.drawString(x0, max(y - 4 * mm, 32 * mm), "Visa du comptable avant validation :")
    draw_footer(c, W, colors, f"RP-{periode}", ctx["now"], so["nom"], so["tag"], so["addr"], so["ville"], so["web"], so["mf"], so["pied"], cfg=cfg)
    c.showPage()
    c.save()
    return Response(buf.getvalue(), media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="recap-paie-{periode}.pdf"'})


LB_STATUT = {"BROUILLON": "brouillon", "VALIDE": "validée", "PAYE": "payée"}


# ════════════════════════════════════════════════════════════════
#  Salary transfer orders (P1.6)
# ════════════════════════════════════════════════════════════════

class VirementIn(BaseModel):
    periode: str
    ids: Optional[List[int]] = None
    compte_id: Optional[int] = None
    date_execution: date


def _next_numero(cur, prefix: str, table: str, year: int) -> str:
    cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"{table}-{year}",))
    cur.execute(f"""SELECT COALESCE(MAX(CAST(substring(numero FROM %s) AS INTEGER)), 0) AS n FROM {table}
                    WHERE numero LIKE %s""", (rf"^{prefix}-{year}-(\d+)$", f"{prefix}-{year}-%"))
    return f"{prefix}-{year}-{int(cur.fetchone()['n']) + 1:04d}"


def _compte_banque(cur, compte_id):
    cur.execute("""SELECT c.*, b.nom AS banque_nom, b.code AS banque_code, b.format_virement AS banque_format FROM comptes_tresorerie c
                   LEFT JOIN banques b ON b.id = c.banque_id WHERE c.id=%s""", (compte_id,))
    c = cur.fetchone()
    if not c or c["type"] != "BANQUE" or not c["actif"]:
        raise HTTPException(400, "Compte de virement : un compte bancaire actif de la trésorerie")
    return c


@router.post("/virements", status_code=201, dependencies=[Depends(require_roles_decorator(ROLES))])
def create_virement(data: VirementIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if not re.fullmatch(PERIODE_RE, data.periode or ""):
        raise HTTPException(400, "Période AAAA-MM")
    from payroll.clock import today as _today
    if data.date_execution < _today():
        raise HTTPException(400, f"Date d'exécution passée : choisissez une date à partir d'aujourd'hui ({_today():%d/%m/%Y})")
    from routes.paie import _ctx as paie_ctx, drift_at
    pctx = paie_ctx(db)
    a_recalculer = []
    from payroll.params import ParamStore
    st = ParamStore.load(db)
    today = date.today()
    compte_id = data.compte_id or (int(st.get("paie_compte_virement_id", today)) if str(st.get("paie_compte_virement_id", today) or "").strip() else None)
    if not compte_id:
        raise HTTPException(400, "Choisissez le compte bancaire à débiter (ou renseignez le paramètre paie_compte_virement_id)")
    fmt = str(st.get("virement_format", today) or "GENERIC_CSV")
    signataires = [x.strip() for x in str(st.get("paie_signataires_virement", today) or "").split(";") if x.strip()][:2]
    retenus, rejets, alertes = [], [], []
    with tx(db) as cur:
        compte = _compte_banque(cur, compte_id)
        if (compte.get("banque_format") or "GENERIC_CSV") != "GENERIC_CSV":
            fmt = compte["banque_format"]   # the debit bank's own file format, once its plug-in exists
        sql = """SELECT s.*, e.rib AS e_rib, e.banque AS e_banque, trim(e.nom || ' ' || COALESCE(e.prenom,'')) AS e_nom
                 FROM salaires s JOIN employes e ON e.id = s.employe_id
                 WHERE s.periode=%s AND s.statut='VALIDE' AND COALESCE(s.mode_paiement, e.mode_paiement)='VIREMENT'"""
        args: list = [data.periode]
        if data.ids:
            sql += " AND s.id = ANY(%s)"
            args.append(list(data.ids))
        cur.execute(sql + " ORDER BY COALESCE(s.emp_matricule, e.matricule) FOR UPDATE OF s", tuple(args))
        for s in cur.fetchall():
            cur.execute("""SELECT o.numero FROM ordres_virement_lignes l JOIN ordres_virement o ON o.id = l.ordre_id
                           WHERE l.salaire_id=%s AND o.statut <> 'ANNULE' LIMIT 1""", (s["id"],))
            if cur.fetchone():
                continue                     # already in an order (T-P1.6-2)
            e = (s.get("snapshot") or {}).get("employe") or {}
            rib = re.sub(r"\D", "", str(e.get("rib") or s.get("e_rib") or ""))
            nom = e.get("nom") or s.get("emp_nom") or s["e_nom"]
            ecarts = drift_at(cur, pctx, s, data.date_execution)     # R1.1: the tax of the execution date
            if ecarts:
                rejets.append({"salaire_id": s["id"], "numero": s["numero"], "nom": nom, "code": "RECALCUL_REQUIS",
                               "motif": f"Recalcul requis à la date d'exécution du {data.date_execution:%d/%m/%Y}",
                               "ecarts": ecarts})
                a_recalculer.append({"id": s["id"], "numero": s["numero"], "ecarts": ecarts})
                continue
            if len(rib) != 20:
                rejets.append({"salaire_id": s["id"], "numero": s["numero"], "nom": nom, "motif": "RIB manquant ou invalide"})
                continue
            ok = rib_cle_ok(rib)
            if ok is False:
                alertes.append(f"{nom} : clé du RIB à vérifier")
            retenus.append({"salaire_id": s["id"], "beneficiaire": nom, "rib": rib,
                            "banque": e.get("banque") or s.get("e_banque"), "montant": r3(D(s["net_a_payer"])), "cle_ok": ok})
        if not retenus and a_recalculer:
            raise HTTPException(409, detail={
                "code": "RECALCUL_REQUIS", "date_paiement": str(data.date_execution), "fiches": a_recalculer, "rejets": rejets,
                "message": f"Les paramètres fiscaux en vigueur le {data.date_execution:%d/%m/%Y} changent la retenue de : "
                           + ", ".join(x["numero"] for x in a_recalculer)
                           + ". Recalculez ces fiches à la date de paiement, validez-les puis préparez l'ordre."})
        if not retenus:
            raise HTTPException(409, detail={"code": "AUCUNE_FICHE", "rejets": rejets,
                                             "message": "Aucune fiche validée payable par virement (RIB valide, hors ordre en cours)"})
        numero = _next_numero(cur, "OV", "ordres_virement", data.date_execution.year)
        total = r3(sum((x["montant"] for x in retenus), Decimal(0)))
        contenu = {"compte": {"id": compte["id"], "nom": compte["nom"], "rib": compte.get("rib"), "banque": compte.get("banque_nom"),
                              "code_banque": compte.get("banque_code")},
                   "signataires": signataires, "lieu": str(st.get("paie_lieu_edition", today) or "").strip(),
                   "alertes": alertes, "rejets": rejets}
        cur.execute("""INSERT INTO ordres_virement (numero, periode, compte_id, date_execution, total, nb, statut, format_fichier,
                           contenu, created_by) VALUES (%s,%s,%s,%s,%s,%s,'PREPARE',%s,%s::jsonb,%s) RETURNING id""",
                    (numero, data.periode, compte["id"], data.date_execution, total, len(retenus), fmt, json.dumps(contenu),
                     user.get("id")))
        oid = cur.fetchone()["id"]
        for x in retenus:
            cur.execute("""INSERT INTO ordres_virement_lignes (ordre_id, salaire_id, beneficiaire, rib, banque, montant, cle_rib_ok)
                           VALUES (%s,%s,%s,%s,%s,%s,%s)""",
                        (oid, x["salaire_id"], x["beneficiaire"][:250], x["rib"], (x["banque"] or None), x["montant"], x["cle_ok"]))
    _audit(db, user, request, "VIREMENT_PREPARE", oid, numero, f"Ordre {numero} : {len(retenus)} virement(s), {total} TND"
           + (f" ; rejetés : {', '.join(r['nom'] for r in rejets)}" if rejets else ""), entity="ORDRE_VIREMENT")
    return {"id": oid, "numero": numero, "total": float(total), "nb": len(retenus), "rejets": rejets, "alertes": alertes,
            "a_recalculer": a_recalculer, "date_paiement": str(data.date_execution)}


def _ordre(db, oid) -> dict:
    o = q(db, "SELECT * FROM ordres_virement WHERE id=%s", (oid,), fetch_one=True)
    if not o:
        raise HTTPException(404, "Ordre de virement introuvable")
    o["lignes"] = _rows(q(db, "SELECT * FROM ordres_virement_lignes WHERE ordre_id=%s ORDER BY id", (oid,)))
    return o


@router.get("/virements", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_virements(periode: Optional[str] = Query(None, pattern=PERIODE_RE), db=Depends(get_db)):
    sql = "SELECT * FROM ordres_virement"
    args: tuple = ()
    if periode:
        sql += " WHERE periode=%s"
        args = (periode,)
    return {"ordres": serialize(_rows(q(db, sql + " ORDER BY id DESC LIMIT 200", args)))}


@router.get("/virements/{oid}", dependencies=[Depends(require_roles_decorator(ROLES))])
def get_virement(oid: int, db=Depends(get_db)):
    from routes.facture import montant_en_toutes_lettres_fr
    o = _ordre(db, oid)
    return serialize({**o, "total_lettres": montant_en_toutes_lettres_fr(float(o["total"]))})


@router.get("/virements/{oid}/lettre.pdf")
def lettre_virement(oid: int, user=Depends(get_pdf_user), db=Depends(get_db)):
    """Letter to the bank (P1.6): debit account, full RIBs (the letter is for the bank), total in figures
    and words, execution date, place/date, signatures."""
    _pdf_role(user)
    from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
    from pdf_facture import fit
    o = _ordre(db, oid)
    ctx = _ctx(db)
    co, so, cfg = ctx["co"], ctx["so"], ctx["cfg"]
    k = o.get("contenu") or {}
    cpt = k.get("compte") or {}
    W, H = A4
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Ordre de virement {o['numero']}")
    x0, x1 = 15 * mm, W - 15 * mm
    lieu = k.get("lieu") or str(cfg.get("societe_ville") or "")
    lignes = o["lignes"]
    per_page = 32
    pages = [lignes[i:i + per_page] for i in range(0, len(lignes), per_page)] or [[]]
    for pi, chunk in enumerate(pages, start=1):
        draw_header(c, W, H, colors, "ORDRE DE VIREMENT", o["numero"], ctx["now"], cfg=cfg)
        y = H - 50 * mm
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
        if pi == 1:
            c.drawString(x1 - 80 * mm, y, f"À l'attention de : {cpt.get('banque') or 'la banque'}")
            y -= 4.5 * mm
            c.setFont("Helvetica", 8.5)
            c.drawString(x1 - 80 * mm, y, f"Agence / compte : {cpt.get('nom') or '—'}")
            y -= 9 * mm
            c.setFont("Helvetica-Bold", 9)
            c.drawString(x0, y, f"Objet : virement des salaires de {o['periode'][5:]}/{o['periode'][:4]} — {o['numero']}")
            y -= 7 * mm
            c.setFont("Helvetica", 9)
            c.drawString(x0, y, "Madame, Monsieur,")
            y -= 6 * mm
            for line in _wrap(f"Veuillez virer par le débit de notre compte n° {cpt.get('rib') or '—'} les montants ci-dessous, "
                              f"avec date d'exécution le {o['date_execution']:%d/%m/%Y}.", "Helvetica", 9, x1 - x0):
                c.drawString(x0, y, line)
                y -= 4.6 * mm
            y -= 3.4 * mm
        cols = [(x0, 10 * mm, "N°"), (x0 + 10 * mm, 62 * mm, "Bénéficiaire"), (x0 + 72 * mm, 52 * mm, "RIB"),
                (x0 + 124 * mm, 22 * mm, "Code banque"), (x0 + 146 * mm, x1 - x0 - 146 * mm, "Montant (TND)")]
        c.setFillColor(co["HEAD"]); c.rect(x0, y - 1.6 * mm, x1 - x0, 5.2 * mm, fill=1, stroke=0)
        c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 8)
        for i, (x, w, h) in enumerate(cols):
            (c.drawRightString if i == 4 else c.drawString)(x + w - 1.5 * mm if i == 4 else x + 1.5 * mm, y, h)
        y -= 5.5 * mm
        c.setFillColor(co["DARK"]); c.setFont("Helvetica", 8)
        start = (pi - 1) * per_page
        for i, l in enumerate(chunk, start=start + 1):
            c.drawString(cols[0][0] + 1.5 * mm, y, str(i))
            c.drawString(cols[1][0] + 1.5 * mm, y, fit(l["beneficiaire"], "Helvetica", 8, cols[1][1] - 3 * mm))
            c.drawString(cols[2][0] + 1.5 * mm, y, l["rib"])
            c.drawString(cols[3][0] + 1.5 * mm, y, l["rib"][:2])
            c.drawRightString(cols[4][0] + cols[4][1] - 1.5 * mm, y, fr_amount(l["montant"]))
            y -= 4.6 * mm
        if pi == len(pages):
            c.setFillColor(co["LIGHT"]); c.rect(x0, y - 1.8 * mm, x1 - x0, 5.6 * mm, fill=1, stroke=0)
            c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 9)
            c.drawString(x0 + 1.5 * mm, y, f"TOTAL — {o['nb']} virement(s)")
            c.drawRightString(x1 - 1.5 * mm, y, fr_amount(o["total"]))
            y -= 7 * mm
            c.setFont("Helvetica", 8.5)
            c.drawString(x0, y, fit("Soit la somme de : " + montant_en_toutes_lettres_fr(float(o["total"])), "Helvetica", 8.5, x1 - x0))
            y -= 5 * mm
            c.drawString(x0, y, f"Nombre de virements : {o['nb']} · Date d'exécution : {o['date_execution']:%d/%m/%Y}")
            y -= 10 * mm
            c.drawRightString(x1, y, f"{lieu}, le {ctx['now']}" if lieu else f"Le {ctx['now']}")
            y -= 8 * mm
            sig = k.get("signataires") or []
            if not sig:
                sig = ["Signature autorisée"]
            for i, n in enumerate(sig[:2]):
                xx = x0 + 20 * mm + i * 85 * mm
                c.setFont("Helvetica-Bold", 8.5); c.drawString(xx, y, n)
                c.setFont("Helvetica", 7.5); c.drawString(xx, y - 4 * mm, "Signature et cachet")
        c.setFont("Helvetica", 7); c.drawRightString(x1, 18 * mm, f"Page {pi} / {len(pages)}")
        draw_footer(c, W, colors, o["numero"], ctx["now"], so["nom"], so["tag"], so["addr"], so["ville"], so["web"], so["mf"], so["pied"], cfg=cfg)
        c.showPage()
    c.save()
    return Response(buf.getvalue(), media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{o["numero"]}.pdf"'})


@router.get("/virements/{oid}/fichier")
def fichier_virement(oid: int, request: Request, user=Depends(get_pdf_user), db=Depends(get_db)):
    _pdf_role(user)
    from payroll.bank_formats import get_format
    o = _ordre(db, oid)
    if o["statut"] == "ANNULE":
        raise HTTPException(409, "Ordre annulé")
    f = get_format(o.get("format_fichier"))
    data = f.render(o, o["lignes"])
    _audit(db, user, request, "VIREMENT_FICHIER", oid, o["numero"], f"Fichier {f.code} de l'ordre {o['numero']}", entity="ORDRE_VIREMENT")
    return Response(data, media_type=f.media_type, headers={"Content-Disposition": f'attachment; filename="{f.filename(o)}"'})


@router.post("/virements/{oid}/envoyer", dependencies=[Depends(require_roles_decorator(ROLES))])
def envoyer_virement(oid: int, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """"Marquer envoyé": the letter goes to the bank only if every net in it is the one the execution date
    will pay (review R1.1); otherwise 409 RECALCUL_REQUIS — cancel the order, recompute the slips at the
    payment date, validate them and prepare a new order."""
    from routes.paie import _ctx as paie_ctx, drift_at
    o = _ordre(db, oid)
    pctx = paie_ctx(db)
    with tx(db) as cur:
        a_recalculer = []
        for l in o["lignes"]:
            cur.execute("SELECT * FROM salaires WHERE id=%s", (l["salaire_id"],))
            sl = cur.fetchone()
            ecarts = drift_at(cur, pctx, sl, o["date_execution"]) if sl and sl["statut"] == "VALIDE" else {}
            if ecarts:
                a_recalculer.append({"id": sl["id"], "numero": sl["numero"], "ecarts": ecarts})
        if a_recalculer:
            raise HTTPException(409, detail={
                "code": "RECALCUL_REQUIS", "date_paiement": str(o["date_execution"]), "fiches": a_recalculer,
                "message": f"Les paramètres fiscaux en vigueur le {o['date_execution']:%d/%m/%Y} changent la retenue de : "
                           + ", ".join(x["numero"] for x in a_recalculer)
                           + ". Annulez l'ordre, recalculez ces fiches à la date de paiement, validez-les et préparez un nouvel ordre."})
        cur.execute("UPDATE ordres_virement SET statut='ENVOYE' WHERE id=%s AND statut='PREPARE' RETURNING numero", (oid,))
        r = cur.fetchone()
    if not r:
        raise HTTPException(409, "Seul un ordre préparé s'envoie à la banque")
    _audit(db, user, request, "VIREMENT_ENVOYE", oid, r["numero"], f"Ordre {r['numero']} transmis à la banque", entity="ORDRE_VIREMENT")
    return {"ok": True}


class Executer(BaseModel):
    date_execution: Optional[date] = None


@router.post("/virements/{oid}/executer", dependencies=[Depends(require_roles_decorator(ROLES))])
def executer_virement(oid: int, data: Executer, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """"Marquer exécuté": the slips become PAYE on the execution date, reference = the order number, one
    treasury movement per slip — or one for the order when ``virement_mouvement_groupe`` is on. The tax
    of the payment date applies (R0.1): a slip whose withholding would change refuses the whole order."""
    from routes.paie import _ctx as paie_ctx, _check, pay_slips
    o = _ordre(db, oid)
    if o["statut"] not in ("PREPARE", "ENVOYE"):
        raise HTTPException(409, "Ordre déjà exécuté ou annulé")
    d = data.date_execution or o["date_execution"]
    from payroll.clock import today as _today
    if d > _today():
        raise HTTPException(400, f"Exécution du {d:%d/%m/%Y} pas encore passée : marquez l'ordre exécuté le jour où la banque "
                                 f"a viré (au plus tard aujourd'hui, {_today():%d/%m/%Y})")
    _check(db, d, "Le paiement des salaires")
    ctx = paie_ctx(db)
    groupe = bool(ctx["store"].get("virement_mouvement_groupe", d))
    with tx(db) as cur:
        cur.execute("SELECT * FROM ordres_virement WHERE id=%s FOR UPDATE", (oid,))
        if cur.fetchone()["statut"] not in ("PREPARE", "ENVOYE"):
            raise HTTPException(409, "Ordre déjà exécuté ou annulé")
        ids = [l["salaire_id"] for l in o["lignes"]]
        cur.execute("SELECT id, statut FROM salaires WHERE id = ANY(%s)", (ids,))
        bad = [r["id"] for r in cur.fetchall() if r["statut"] != "VALIDE"]
        if bad:
            raise HTTPException(409, "Des fiches de l'ordre ne sont plus validées : annulez l'ordre et préparez-en un autre")
        n, total = pay_slips(cur, ctx, ids, d, "VIREMENT", o["compte_id"], o["numero"], ordre_id=oid)
        if n != len(ids) or abs(D(total) - D(o["total"])) > EPS:
            raise HTTPException(409, "Le total payé diffère de l'ordre : annulez l'ordre et préparez-en un autre")
        cur.execute("""UPDATE ordres_virement SET statut='EXECUTE', date_execution=%s, mouvement_groupe=%s, execute_le=NOW()
                       WHERE id=%s""", (d, groupe, oid))
    _audit(db, user, request, "VIREMENT_EXECUTE", oid, o["numero"],
           f"Ordre {o['numero']} exécuté le {d:%d/%m/%Y} : {n} salaire(s) payé(s), {r3(total)} TND"
           + (" (un seul mouvement bancaire)" if groupe else ""), entity="ORDRE_VIREMENT")
    return {"ok": True, "payes": n, "total": float(r3(total)), "mouvement_groupe": groupe}


class MotifIn(BaseModel):
    motif: str


@router.post("/virements/{oid}/annuler", dependencies=[Depends(require_roles_decorator(ROLES))])
def annuler_virement(oid: int, data: MotifIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    with tx(db) as cur:
        cur.execute("""UPDATE ordres_virement SET statut='ANNULE', annule_le=NOW() WHERE id=%s AND statut IN ('PREPARE','ENVOYE')
                       RETURNING numero""", (oid,))
        r = cur.fetchone()
    if not r:
        raise HTTPException(409, "Seul un ordre non exécuté s'annule")
    _audit(db, user, request, "VIREMENT_ANNULE", oid, r["numero"], f"Ordre {r['numero']} annulé : {data.motif.strip()}",
           entity="ORDRE_VIREMENT")
    return {"ok": True}


# ════════════════════════════════════════════════════════════════
#  Attestations and certificates (P1.7)
# ════════════════════════════════════════════════════════════════

TYPES_ATT = tuple(LB.ATTESTATIONS)


class AttestationIn(BaseModel):
    type: str
    employe_id: int
    objet: Optional[str] = None             # purpose, free text
    mention_contrat: bool = False           # ATTESTATION_TRAVAIL: print the contract type
    salaire_mode: str = "MOYENNE"           # ATTESTATION_SALAIRE: MOYENNE (last N paid slips) | BASE (current monthly base)
    nb_mois: Optional[int] = None           # default attestation_salaire_nb_mois


def _identite(emp: dict) -> dict:
    return {"nom": " ".join(x for x in (emp.get("nom"), emp.get("prenom")) if x), "matricule": emp.get("matricule"),
            "type_piece": emp.get("type_piece") or "CIN", "numero_piece": emp.get("numero_piece") or emp.get("cin"),
            "cnss": emp.get("cnss"), "poste": emp.get("poste"), "categorie": emp.get("categorie"),
            "date_embauche": str(emp.get("date_embauche") or "") or None, "date_sortie": str(emp.get("date_sortie") or "") or None,
            "type_contrat": emp.get("type_contrat"), "date_fin_contrat": str(emp.get("date_fin_contrat") or "") or None,
            "sexe": emp.get("sexe")}


@router.post("/attestations", status_code=201, dependencies=[Depends(require_roles_decorator(ROLES))])
def create_attestation(data: AttestationIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    t = (data.type or "").strip().upper()
    if t not in TYPES_ATT:
        raise HTTPException(400, "Type : " + ", ".join(TYPES_ATT))
    from payroll.params import ParamStore
    from payroll.documents import employer_identity
    from routes.devis import _load_cfg
    st = ParamStore.load(db)
    today = date.today()
    cfg, _so = _load_cfg(db)
    er = employer_identity(st, today, cfg)
    if not er["cnss_numero"]:
        raise HTTPException(409, CNSS_MANQUANT)
    emp = q(db, "SELECT * FROM employes WHERE id=%s", (data.employe_id,), fetch_one=True)
    if not emp:
        raise HTTPException(404, "Employé introuvable")
    ident = _identite(emp)
    contenu = {"employeur": er, "employe": ident, "objet": (data.objet or "").strip()[:300] or None,
               "signataire": {"nom": str(st.get("paie_signataire_nom", today) or "").strip(),
                              "qualite": str(st.get("paie_signataire_qualite", today) or "").strip(),
                              "civilite": str(st.get("paie_signataire_civilite", today) or "").strip()},
               "lieu": er["lieu"]}
    if t == "ATTESTATION_TRAVAIL":
        if emp.get("date_sortie") and emp["date_sortie"] <= today:
            raise HTTPException(409, "Attestation de travail : salarié sorti — établissez un certificat de travail")
        if not emp.get("date_embauche"):
            raise HTTPException(409, "Date d'embauche manquante sur la fiche employé")
        contenu["mention_contrat"] = bool(data.mention_contrat)
    elif t == "ATTESTATION_SALAIRE":
        mode = (data.salaire_mode or "MOYENNE").upper()
        if mode not in ("MOYENNE", "BASE"):
            raise HTTPException(400, "Mode : MOYENNE ou BASE")
        contenu["salaire_mode"] = mode
        if mode == "BASE":
            contenu["base_mensuelle"] = str(r3(D(emp["salaire_base"])))
        else:
            n = int(data.nb_mois or st.get("attestation_salaire_nb_mois", today) or 3)
            if not 1 <= n <= 24:
                raise HTTPException(400, "Nombre de mois entre 1 et 24")
            sl = _rows(q(db, """SELECT periode, brut, net_a_payer FROM salaires WHERE employe_id=%s AND statut='PAYE'
                                AND type_fiche = 'MENSUEL' ORDER BY periode DESC LIMIT %s""", (emp["id"], n)))
            if not sl:
                raise HTTPException(409, "Aucune fiche payée : l'attestation de salaire moyenne n'est pas possible")
            sl.reverse()
            contenu.update({"nb_mois": len(sl), "mois": [x["periode"] for x in sl],
                            "brut_moyen": str(r3(sum(D(x["brut"]) for x in sl) / len(sl))),
                            "net_moyen": str(r3(sum(D(x["net_a_payer"]) for x in sl) / len(sl))),
                            "detail": [{"periode": x["periode"], "brut": str(r3(D(x["brut"]))), "net": str(r3(D(x["net_a_payer"])))} for x in sl]})
    else:  # CERTIFICAT_TRAVAIL
        if not emp.get("date_sortie"):
            raise HTTPException(409, "Certificat de travail : renseignez d'abord la date de sortie du salarié")
        contenu["emplois"] = [{"emploi": emp.get("poste") or "—", "du": str(emp.get("date_embauche") or "") or None,
                               "au": str(emp["date_sortie"])}]
        contenu["libre_engagement"] = bool(st.get("certificat_libre_engagement", today))
    with tx(db) as cur:
        numero = _next_numero(cur, "ATT", "attestations", today.year)
        cur.execute("""INSERT INTO attestations (numero, type, employe_id, date_emission, contenu, created_by)
                       VALUES (%s,%s,%s,%s,%s::jsonb,%s) RETURNING id""",
                    (numero, t, emp["id"], today, json.dumps(contenu, default=str), user.get("id")))
        aid = cur.fetchone()["id"]
    _audit(db, user, request, "ATTESTATION_EMISE", aid, numero, f"{LB.ATTESTATIONS[t].capitalize()} {numero} — {ident['nom']}",
           entity="ATTESTATION")
    return {"id": aid, "numero": numero, "type": t, "contenu": contenu}


@router.get("/attestations", dependencies=[Depends(require_roles_decorator(ROLES))])
def list_attestations(employe_id: Optional[int] = None, db=Depends(get_db)):
    sql = """SELECT a.id, a.numero, a.type, a.employe_id, a.date_emission, a.annulee, a.created_at,
                    a.contenu->'employe'->>'nom' AS employe_nom FROM attestations a"""
    args: tuple = ()
    if employe_id:
        sql += " WHERE a.employe_id=%s"
        args = (employe_id,)
    return {"attestations": serialize(_rows(q(db, sql + " ORDER BY a.id DESC LIMIT 300", args)))}


@router.post("/attestations/{aid}/annuler", dependencies=[Depends(require_roles_decorator(CHIEF))])
def annuler_attestation(aid: int, data: MotifIn, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    with tx(db) as cur:
        cur.execute("UPDATE attestations SET annulee=TRUE, annulee_motif=%s WHERE id=%s AND NOT annulee RETURNING numero",
                    (data.motif.strip()[:300], aid))
        r = cur.fetchone()
    if not r:
        raise HTTPException(409, "Attestation introuvable ou déjà annulée")
    _audit(db, user, request, "ATTESTATION_ANNULEE", aid, r["numero"], f"{r['numero']} annulée : {data.motif.strip()}", entity="ATTESTATION")
    return {"ok": True}


def _wrap(text: str, font: str, size: float, width: float) -> list:
    from pdf_arabic import string_width
    out, cur = [], ""
    for w in str(text).split():
        nxt = (cur + " " + w).strip()
        if string_width(nxt, font, size) <= width or not cur:
            cur = nxt
        else:
            out.append(cur)
            cur = w
    if cur:
        out.append(cur)
    return out


def _fr(v) -> str:
    from payroll.documents import fr_date
    return fr_date(v)


@router.get("/attestations/{aid}/pdf")
def attestation_pdf(aid: int, user=Depends(get_pdf_user), db=Depends(get_db)):
    """The attestation printed from what was frozen when it was issued (``contenu``)."""
    _pdf_role(user)
    from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
    a = q(db, "SELECT * FROM attestations WHERE id=%s", (aid,), fetch_one=True)
    if not a:
        raise HTTPException(404, "Attestation introuvable")
    ctx = _ctx(db)
    co, so, cfg = ctx["co"], ctx["so"], ctx["cfg"]
    k = a["contenu"] or {}
    er, e, sg = k.get("employeur") or {}, k.get("employe") or {}, k.get("signataire") or {}
    W, H = A4
    buf = io.BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    titre = LB.ATTESTATIONS.get(a["type"], a["type"])
    c.setTitle(f"{titre} {a['numero']}")
    draw_header(c, W, H, colors, titre, a["numero"], _fr(a["date_emission"]), cfg=cfg)
    if a["annulee"]:
        c.saveState(); c.setFillColor(colors.Color(0.6, 0.6, 0.6, alpha=0.35)); c.setFont("Helvetica-Bold", 46)
        c.translate(W / 2, H / 2); c.rotate(35); c.drawCentredString(0, 0, "ANNULÉE"); c.restoreState()
    x0, x1 = 22 * mm, W - 22 * mm
    y = H - 60 * mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 15)
    c.drawCentredString(W / 2, y, titre.capitalize())
    y -= 14 * mm
    # R1.7: the article of each identity document, and agreement with the employee's sex
    tp = e.get("type_piece") or "CIN"
    piece = f"{LB.PIECES_ARTICLE.get(tp, 'de la pièce ' + str(tp))} n° {e.get('numero_piece') or '—'}"
    sx = e.get("sexe") or ""
    ag = {"F": "e", "M": ""}.get(sx, "(e)")
    signataire = sg.get("nom") or "Le représentant légal"
    # Q-DEV-14: the signatory's civility (frozen in the attestation's content) agrees "soussigné"
    je = "Je soussigné" + {"M.": "", "Mme": "e"}.get(sg.get("civilite") or "", "(e)")
    qualite = sg.get("qualite") or "représentant légal"
    societe = f"la société {er.get('raison_sociale')}, {er.get('adresse')}, matricule fiscal {er.get('matricule_fiscal')}, " \
              f"affiliée à la CNSS sous le n° {er.get('cnss_numero')}"
    civ = {"F": "Madame", "M": "Monsieur"}.get(e.get("sexe") or "", "Madame / Monsieur")
    emp_txt = f"{civ} {e.get('nom')}, titulaire {piece}, immatriculé{ag} à la CNSS sous le n° {e.get('cnss') or '—'}"
    paras = []
    if a["type"] == "ATTESTATION_TRAVAIL":
        paras.append(f"{je}, {signataire}, agissant en qualité de {qualite} de {societe}, atteste que {emp_txt}, "
                     f"est employé{ag} au sein de notre société depuis le {_fr(e.get('date_embauche'))} à ce jour en qualité de "
                     f"{e.get('poste') or '—'}" + (f", catégorie {e['categorie']}" if e.get("categorie") else "") + ".")
        if k.get("mention_contrat") and e.get("type_contrat"):
            ct = LB.CONTRATS.get(e["type_contrat"], e["type_contrat"])
            paras.append(f"Type de contrat : {ct}" + (f" jusqu'au {_fr(e.get('date_fin_contrat'))}" if e.get("type_contrat") == "CDD" and e.get("date_fin_contrat") else "") + ".")
    elif a["type"] == "ATTESTATION_SALAIRE":
        paras.append(f"{je}, {signataire}, agissant en qualité de {qualite} de {societe}, atteste que {emp_txt}, "
                     f"employé{ag} depuis le {_fr(e.get('date_embauche'))} en qualité de {e.get('poste') or '—'}, perçoit :")
        if k.get("salaire_mode") == "BASE":
            paras.append(f"un salaire de base mensuel brut de {fr_amount(k.get('base_mensuelle'))} TND "
                         f"({montant_en_toutes_lettres_fr(float(k.get('base_mensuelle') or 0))}).")
        else:
            mois = ", ".join(f"{m[5:]}/{m[:4]}" for m in k.get("mois") or [])
            paras.append(f"un salaire mensuel moyen brut de {fr_amount(k.get('brut_moyen'))} TND et net de "
                         f"{fr_amount(k.get('net_moyen'))} TND, calculé sur les {k.get('nb_mois')} derniers mois payés ({mois}).")
    else:
        em = k.get("emplois") or []
        paras.append(f"{je}, {signataire}, agissant en qualité de {qualite} de {societe}, certifie que {emp_txt}, "
                     f"a été employé{ag} au sein de notre société du {_fr(e.get('date_embauche'))} au {_fr(e.get('date_sortie'))}.")
        for x in em:
            paras.append(f"Emploi occupé : {x.get('emploi')}, du {_fr(x.get('du'))} au {_fr(x.get('au'))}.")
        if k.get("libre_engagement"):
            paras.append(f"{civ} {e.get('nom')} quitte la société libre de tout engagement.")
    if k.get("objet"):
        paras.append(f"Objet : {k['objet']}.")
    paras.append(f"La présente attestation est délivrée à l'intéressé{ag} pour servir et valoir ce que de droit."
                 if a["type"] != "CERTIFICAT_TRAVAIL" else "Le présent certificat est délivré pour servir et valoir ce que de droit.")
    c.setFont("Helvetica", 10.5)
    for p in paras:
        for line in _wrap(p, "Helvetica", 10.5, x1 - x0):
            c.drawString(x0, y, line)
            y -= 5.6 * mm
        y -= 3 * mm
    if a["type"] == "ATTESTATION_SALAIRE" and k.get("salaire_mode") != "BASE" and k.get("detail"):
        c.setFont("Helvetica-Bold", 9)
        c.drawString(x0, y, "Mois"); c.drawRightString(x0 + 90 * mm, y, "Brut (TND)"); c.drawRightString(x0 + 130 * mm, y, "Net (TND)")
        y -= 5 * mm
        c.setFont("Helvetica", 9)
        for d_ in k["detail"]:
            c.drawString(x0, y, f"{d_['periode'][5:]}/{d_['periode'][:4]}")
            c.drawRightString(x0 + 90 * mm, y, fr_amount(d_["brut"])); c.drawRightString(x0 + 130 * mm, y, fr_amount(d_["net"]))
            y -= 4.6 * mm
        y -= 3 * mm
    y -= 6 * mm
    c.setFont("Helvetica", 10)
    lieu = k.get("lieu") or ""
    c.drawRightString(x1, y, (f"Fait à {lieu}, le " if lieu else "Fait le ") + _fr(a["date_emission"]))
    y -= 10 * mm
    c.setFont("Helvetica-Bold", 10); c.drawRightString(x1, y, signataire)
    y -= 5 * mm
    c.setFont("Helvetica", 9); c.drawRightString(x1, y, f"{qualite.capitalize()} — signature et cachet")
    draw_footer(c, W, colors, a["numero"], _fr(a["date_emission"]), so["nom"], so["tag"], so["addr"], so["ville"], so["web"], so["mf"],
                so["pied"], cfg=cfg)
    c.showPage()
    c.save()
    return Response(buf.getvalue(), media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{a["numero"]}.pdf"'})
