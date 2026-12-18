"""Payslip v2 (spec P1.3): the frozen snapshot of a slip, its year-to-date totals and the renderer.

A validated or paid slip is printed from what was frozen when it was validated (D3):
``salaires.snapshot`` (employee and employer identity, family situation counted, contract, bank) and
``salaires.cumuls`` (January → this period). A draft is printed from the live records, with the draft
watermark. The renderer draws one slip on a canvas page, so the bulk print (P1.4) puts many slips on
one canvas.
"""
from __future__ import annotations

import json
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from payroll import labels as LB
from payroll.engine import D, fr_amount, fr_rate, mask_rib

CUMUL_KEYS = ("brut", "base_cnss", "cnss_salarie", "perte_emploi_salarie", "salaire_imposable", "irpp", "css", "net_a_payer",
              "hs_heures")



def fr_qty(v):
    """A quantity (hours, days) in French: 10 → "10", 21.67 → "21,67". Never in exponent form ("1E+1")."""
    d = D(str(v if v is not None else 0)).normalize()
    t = format(d, "f")
    return t.replace(".", ",")

def _day(v) -> Optional[date]:
    if not v:
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    return date.fromisoformat(str(v)[:10])


def fr_date(v) -> str:
    d = _day(v)
    return d.strftime("%d/%m/%Y") if d else "—"


def anciennete(embauche, fin) -> str:
    """'3 ans 2 mois' between the hire date and the end of the period."""
    a, b = _day(embauche), _day(fin)
    if not a or not b or b < a:
        return "—"
    months = (b.year - a.year) * 12 + (b.month - a.month) - (1 if b.day < a.day else 0)
    y, m = divmod(max(months, 0), 12)
    parts = ([f"{y} an{'s' if y > 1 else ''}"] if y else []) + [f"{m} mois"]
    return " ".join(parts)


# ── employer identity (parameters, frozen on the slip) ───────────────
def employer_identity(store, jour, cfg: dict) -> dict:
    from routes.settings import company_ids
    g = lambda k: str(store.get(k, jour) or "").strip()
    return {
        "raison_sociale": str(cfg.get("societe_nom") or "SOFEM"),
        "adresse": " ".join(x for x in (str(cfg.get("societe_adresse") or "").strip(), str(cfg.get("societe_ville") or "").strip()) if x),
        "ville": str(cfg.get("societe_ville") or "").strip(),
        "matricule_fiscal": company_ids(cfg),
        "cnss_numero": g("employeur_cnss_numero"),
        "code_exploitation": g("employeur_cnss_code_exploitation"),
        "convention_collective": g("paie_convention_collective"),
        "activite": g("employeur_activite"),
        "mention_bas": g("fiche_mention_bas"),
        "lieu": g("paie_lieu_edition") or str(cfg.get("societe_ville") or "").strip(),
    }


# ── snapshot ─────────────────────────────────────────────────────────
def build_snapshot(cur, s: dict, emp: dict, store, cfg: dict) -> dict:
    """Everything the payslip prints that is not an amount of the slip, as of now."""
    emp = emp or {}
    par = s.get("parametres") or {}
    if isinstance(par, str):
        par = json.loads(par)
    enfants_etud = enfants_hand = 0
    if emp.get("id"):
        cur.execute("""SELECT COUNT(*) FILTER (WHERE etudiant_non_boursier AND a_charge) AS e,
                              COUNT(*) FILTER (WHERE handicape AND a_charge) AS h
                       FROM employe_enfants WHERE employe_id=%s""", (emp["id"],))
        r = cur.fetchone() or {}
        enfants_etud, enfants_hand = int(r.get("e") or 0), int(r.get("h") or 0)
    jour = _day(s.get("date_reference_fiscale")) or date.today()
    ident = employer_identity(store, jour, cfg)
    return {
        "version": 2,
        "employe": {
            "matricule": emp.get("matricule"), "nom": " ".join(x for x in (emp.get("nom"), emp.get("prenom")) if x),
            "type_piece": emp.get("type_piece") or "CIN", "numero_piece": emp.get("numero_piece") or emp.get("cin"),
            "cnss": emp.get("cnss"), "poste": emp.get("poste"), "categorie": emp.get("categorie"), "echelon": emp.get("echelon"),
            "qualification": emp.get("qualification"), "date_embauche": str(emp.get("date_embauche") or "") or None,
            "date_sortie": str(emp.get("date_sortie") or "") or None, "type_contrat": emp.get("type_contrat"),
            "date_fin_contrat": str(emp.get("date_fin_contrat") or "") or None,
            "chef_famille": bool(par.get("chef_famille", emp.get("chef_famille"))),
            "nb_enfants": int(par.get("nb_enfants", emp.get("nb_enfants") or 0) or 0),
            "enfants_etudiants": enfants_etud, "enfants_handicapes": enfants_hand,
            "parents_a_charge": int(emp.get("parents_a_charge") or 0),
            "regime": s.get("regime_horaire") or emp.get("regime_horaire"),
            "taux_temps_partiel": float(emp.get("taux_temps_partiel") or 100),
            "banque": emp.get("banque"), "rib": emp.get("rib"), "departement": emp.get("departement"),
            "centre_cout": emp.get("centre_cout"),
            "convention_collective": emp.get("convention_collective") or ident["convention_collective"],
            "adresse": emp.get("adresse"), "ville": emp.get("ville"),
        },
        "employeur": ident,
    }


def legacy_snapshot(s: dict, emp: dict, store, cfg: dict) -> dict:
    """A slip validated before phase 1 has no snapshot (review Q-DEV-9): identity from the columns frozen
    at validation (emp_*), family situation and regime from the slip's own parameters, and "—" for what
    was never frozen (category, échelon, contract, collective agreement): a reprint never states facts
    that may not have been true that month. Printed with the "Duplicata" mention."""
    class _NoCur:
        def execute(self, *a, **k):
            pass

        def fetchone(self):
            return {}
    snap = build_snapshot(_NoCur(), s, {**(emp or {}), "id": None}, store, cfg)
    e = snap["employe"]
    if s.get("emp_nom"):
        e["nom"] = s["emp_nom"]
    for k_slip, k in (("emp_matricule", "matricule"), ("emp_poste", "poste"), ("emp_cnss", "cnss")):
        if s.get(k_slip):
            e[k] = s[k_slip]
    if s.get("emp_cin"):
        e["type_piece"], e["numero_piece"] = "CIN", s["emp_cin"]
    if s.get("emp_date_embauche"):
        e["date_embauche"] = str(s["emp_date_embauche"])
    par = s.get("parametres") or {}
    if isinstance(par, str):
        par = json.loads(par)
    e["chef_famille"] = bool(par.get("chef_famille", False))
    e["nb_enfants"] = int(par.get("nb_enfants", 0) or 0)
    e["enfants_etudiants"] = e["enfants_handicapes"] = 0
    e["regime"] = s.get("regime_horaire") or par.get("regime") or None
    for k in ("categorie", "echelon", "qualification", "type_contrat", "date_fin_contrat", "convention_collective",
              "parents_a_charge", "date_sortie", "banque", "departement", "centre_cout"):
        e[k] = None
    snap["duplicata"] = True
    return snap


# ── year-to-date totals ──────────────────────────────────────────────
def compute_cumuls(cur, employe_id: int, periode: str, extra: Optional[dict] = None) -> dict:
    """Σ of the VALIDE/PAYE slips of the employee in the calendar year of ``periode`` up to it (P1.3
    item 15); ``extra`` = a draft counted as if validated (live cumul of a draft)."""
    from payroll.engine import cumuls
    cur.execute("""SELECT id, periode, statut, brut, base_cnss, cnss_salarie, perte_emploi_salarie, salaire_imposable, irpp, css,
                          net_a_payer, hs_heures
                   FROM salaires WHERE employe_id=%s AND substr(periode, 1, 4)=%s AND statut IN ('VALIDE','PAYE')""",
                (employe_id, periode[:4]))
    rows = [dict(r) for r in cur.fetchall()]
    if extra is not None:
        rows = [r for r in rows if r["id"] != extra.get("id")] + [{**extra, "statut": "VALIDE"}]
    out = cumuls(rows, periode)
    return {k: (str(v) if isinstance(v, Decimal) else v) for k, v in out.items()}


def refresh_later_cumuls(cur, employe_id: int, periode: str) -> list:
    """After a slip of ``periode`` is cancelled or sent back to draft, the running totals of the LATER
    slips of the same year that are VALIDE and not paid yet are recomputed (their amounts never change).
    A PAID slip was handed to the employee: its cumuls stay as printed and the next slip shows the
    correction (review Q-DEV-8). Returns the numbers of the slips refreshed (for the audit trail)."""
    cur.execute("""SELECT id, numero, periode FROM salaires WHERE employe_id=%s AND substr(periode, 1, 4)=%s AND periode > %s
                   AND statut = 'VALIDE' ORDER BY periode""", (employe_id, periode[:4], periode))
    done = []
    for r in cur.fetchall():
        c = compute_cumuls(cur, employe_id, r["periode"])
        cur.execute("UPDATE salaires SET cumuls=%s::jsonb WHERE id=%s", (json.dumps(c), r["id"]))
        done.append(r["numero"])
    return done


# ── working time of the period (item 14) ─────────────────────────────
def jours_ouvrables(s: dict, par: dict) -> Decimal:
    """Working days of a full month for the slip's regime (review RF.5): ``jours_ouvrables_mois`` (48 h) or
    ``jours_ouvrables_mois_40`` (40 h, Monday to Friday); a part-time slip takes its share of the days of
    the regime it refers to (its monthly hours over that regime's hours)."""
    from payroll.engine import reference_regime
    regime = str(s.get("regime_horaire") or par.get("paie_regime_horaire_defaut") or "48").strip().upper()
    ref = reference_regime(regime, par.get("paie_regime_horaire_defaut") or "48")
    from payroll.catalogue import BY_KEY
    k = "jours_ouvrables_mois_40" if ref == "40" else "jours_ouvrables_mois"
    jo = D(par.get(k) or BY_KEY[k].defaut)     # a slip snapshotted before the key existed: catalogue default
    if regime == "PARTIEL":
        h_ref = D(par.get(f"heures_mensuelles_{ref}") or 0)
        if h_ref > 0 and D(s.get("heures_mensuelles")) > 0:
            jo = jo * D(s.get("heures_mensuelles")) / h_ref
    return jo


def temps(s: dict, snap: dict) -> dict:
    """Days worked / payable and normal hours of the period. Before phases 2-3 (time and leave
    tracking) they follow the employment days of the month: the calendar days employed over the days of
    the month, applied to ``jours_ouvrables_mois`` and to the monthly hours; absence hours = absence
    amount / hourly rate."""
    from payroll.params import month_bounds
    first, last = month_bounds(s["periode"])
    e = snap.get("employe") or {}
    debut = max(first, _day(e.get("date_embauche")) or first)
    fin = min(last, _day(e.get("date_sortie")) or last)
    total = (last - first).days + 1
    jours = max((fin - debut).days + 1, 0)
    par = s.get("parametres") or {}
    if isinstance(par, str):
        par = json.loads(par)
    jo = jours_ouvrables(s, par)
    ratio = D(jours) / D(total) if total else D(1)
    payes = (jo * ratio).quantize(Decimal("0.01"))
    hn = (D(s.get("heures_mensuelles")) * ratio).quantize(Decimal("0.01"))
    th = D(s.get("taux_horaire"))
    habs = (D(s.get("absences")) / th).quantize(Decimal("0.01")) if th > 0 and D(s.get("absences")) > 0 else Decimal(0)
    return {"du": debut, "au": fin, "jours_payes": payes, "jours_travailles": payes, "heures_normales": hn,
            "heures_absence": habs}


_AR_UNITS = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة", "عشرة",
             "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"]
_AR_TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"]
_AR_HUNDREDS = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"]


def _ar_below_1000(n: int) -> list:
    """Parts of 1-999 in Arabic words, largest first (joined by "و" without a space, review RF.6)."""
    parts = []
    if n >= 100:
        parts.append(_AR_HUNDREDS[n // 100])
        n %= 100
    if n >= 20:
        parts += ([_AR_UNITS[n % 10]] if n % 10 else []) + [_AR_TENS[n // 10]]
    elif n:
        parts.append(_AR_UNITS[n])
    return parts


def nombre_en_lettres_ar(n: int) -> str:
    """0-999 999 999 in Arabic words ("ألف ومائتان وواحد وثمانون"); each part is joined to the previous one
    by "و" attached to the word (review RF.6)."""
    if n == 0:
        return "صفر"
    parts = []
    for size, one, two, few in ((10 ** 6, "مليون", "مليونان", "ملايين"), (1000, "ألف", "ألفان", "آلاف")):
        k, n = divmod(n, size)
        if k == 1:
            parts.append(one)
        elif k == 2:
            parts.append(two)
        elif 3 <= k <= 10:
            parts.append(f"{_AR_UNITS[k]} {few}")
        elif k > 10:
            sub = _ar_below_1000(k)
            if k % 100 == 0 and sub[-1] == "مائتان":
                sub[-1] = "مائتا"      # construct state: مائتا ألف
            parts.append(" و".join(sub) + " " + (one + "ا" if 11 <= k % 100 <= 99 else one))
    parts += _ar_below_1000(n)
    return " و".join(parts)


def montant_en_lettres_ar(v) -> str:
    """Amount in Arabic words: "<n> دينارا و<m> مليما" (review R1.9 / RF.6; wording to be checked by a
    native payroll reader, À CONFIRMER)."""
    m = int((D(v) * 1000).quantize(Decimal(1)))
    dinars, millimes = divmod(abs(m), 1000)
    if dinars == 0 and millimes:
        return f"{nombre_en_lettres_ar(millimes)} مليما"
    out = f"{nombre_en_lettres_ar(dinars)} دينارا"
    if millimes:
        out += f" و{nombre_en_lettres_ar(millimes)} مليما"
    return out


# ── body lines ───────────────────────────────────────────────────────
def lignes(s: dict, avances_nums: list) -> list:
    """(code, label, base, number, rate, gain, retenue, kind) in the order of P1.3."""
    rate = lambda k: f"{fr_rate(s.get(k))} %" if s.get(k) is not None else ""
    out = [("BASE", "Salaire de base", fr_amount(s.get("taux_horaire") or 0) if s.get("taux_horaire") else "",
            fr_amount(s.get("heures_mensuelles") or 0).replace(",000", "") if s.get("heures_mensuelles") else "", "",
            D(s.get("salaire_base")), None, "")]
    hs = D(s.get("heures_sup"))
    if hs > 0:
        if D(s.get("hs_heures")) > 0:
            maj = s.get("hs_majoration")
            out.append(("HS", f"Heures supplémentaires majorées de {fr_rate(maj or 0)} %", fr_amount(s.get("taux_horaire") or 0),
                        fr_qty(s["hs_heures"]), f"{fr_rate(maj or 0)} %", hs, None, ""))
        else:
            out.append(("HS", "Heures supplémentaires", "", "", "", hs, None, ""))
    if D(s.get("primes")) > 0:
        out.append(("PRIME", "Primes exceptionnelles", "", "", "", D(s["primes"]), None, ""))
    if D(s.get("indemnites")) > 0:
        out.append(("IND", "Indemnités", "", "", "", D(s["indemnites"]), None, ""))
    if D(s.get("absences")) > 0:
        out.append(("ABS", "Absences", "", "", "", -D(s["absences"]), None, ""))
    out.append(("", LB.L["brut"], "", "", "", D(s.get("brut")), None, "total"))
    base_cnss = s.get("base_cnss") if s.get("base_cnss") is not None else s.get("brut")
    out.append(("", LB.L["base_cnss"], fr_amount(base_cnss), "", "", None, None, "info"))
    perte = D(s.get("perte_emploi_salarie"))
    out.append(("CNSS", "Cotisation CNSS salarié", fr_amount(base_cnss), "", rate("taux_cnss_salarie"), None,
                D(s.get("cnss_salarie")) - perte, ""))
    out.append(("PE", "Assurance perte d'emploi", fr_amount(base_cnss), "", rate("taux_perte_emploi_salarie") or "0,00 %", None,
                perte, ""))
    imposable = s.get("salaire_imposable")
    if imposable is None:
        imposable = D(s.get("brut")) - D(s.get("cnss_salarie"))
    out.append(("", LB.L["imposable"], fr_amount(imposable), "", "", None, None, "info"))
    out.append(("IRPP", "Impôt sur le revenu (IRPP)", fr_amount(imposable), "", "", None, D(s.get("irpp")), ""))
    out.append(("CSS", "Contribution sociale de solidarité", fr_amount(imposable), "", rate("taux_css"), None, D(s.get("css")), ""))
    if D(s.get("autres_retenues")) > 0:
        out.append(("RET", "Autres retenues", "", "", "", None, D(s["autres_retenues"]), ""))
    if D(s.get("avances")) > 0:
        lib = "Avance sur salaire" + (f" ({', '.join(avances_nums)})" if avances_nums else "")
        out.append(("AVS", lib, "", "", "", None, D(s["avances"]), ""))
    return out


# ── renderer ─────────────────────────────────────────────────────────
def draw_payslip(c, s: dict, snap: dict, cum: dict, ctx: dict, page: tuple = (1, 1)):
    """Draw one payslip on the current page of canvas ``c`` (A4 portrait). ``ctx``: cfg, so, co (palette),
    lang (FR | FR_AR), avances (numbers of the advances deducted), now (dd/mm/yyyy)."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from routes.facture import draw_header, draw_footer, montant_en_toutes_lettres_fr
    from pdf_facture import fit

    W, H = A4
    cfg, so, co, lang, now = ctx["cfg"], ctx["so"], ctx["co"], ctx.get("lang") or "FR", ctx["now"]
    L, AR = LB.L, LB.AR
    ar = lang == "FR_AR"
    statut = s["statut"]
    e, er = snap.get("employe") or {}, snap.get("employeur") or {}
    titre = (L["titre_projet"] if statut == "BROUILLON" else L["titre"]) + f" {s['periode'][5:7]}/{s['periode'][:4]}"
    draw_header(c, W, H, colors, titre, s["numero"], now, cfg=cfg)
    if ar:
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 10)
        c.drawRightString(W - 12 * mm, H - 42.5 * mm,
                          (AR["titre_projet"] if statut == "BROUILLON" else AR["titre"]) + f" {s['periode'][5:7]}/{s['periode'][:4]}")
    if statut in ("BROUILLON", "ANNULE"):
        c.saveState()
        c.setFillColor(colors.Color(0.6, 0.6, 0.6, alpha=0.35))
        c.setFont("Helvetica-Bold", 46)
        c.translate(W / 2, H / 2)
        c.rotate(35)
        c.drawCentredString(0, 0, "PROJET — NON VALABLE" if statut == "BROUILLON" else "ANNULÉE")
        c.restoreState()

    x0, x1 = 12 * mm, W - 12 * mm
    mid = W / 2

    def kv(x, y, key, value, width=90 * mm, lab_w=36 * mm):
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 6.8)
        c.drawString(x, y, L[key])
        if ar and key in AR:
            c.setFont("Helvetica", 5.6)
            c.drawString(x, y - 2.6 * mm, AR[key])
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 7.4)
        c.drawString(x + lab_w, y, fit(str(value if value not in (None, "") else "—"), "Helvetica-Bold", 7.4, width - lab_w))

    def title_ar(x, y, fr, key, font="Helvetica-Bold", size=7.5):
        """French title in ``font``, then (FR_AR) its Arabic label after it, each in its own font."""
        c.setFont(font, size)
        c.drawString(x, y, fr)
        if ar and key in AR:
            c.drawString(x + c.stringWidth(fr, font, size) + 3 * mm, y, AR[key])

    def box(y_top, h, title):
        c.setStrokeColor(co["BORDER"]); c.setLineWidth(0.6)
        c.rect(x0, y_top - h, x1 - x0, h, fill=0, stroke=1)
        c.setFillColor(co["HEAD"]); c.setFont("Helvetica-Bold", 7.5)
        c.drawString(x0 + 2 * mm, y_top - 3.6 * mm, title)

    step = 3.9 * mm if not ar else 6.0 * mm
    # employer (items 1-3)
    y = H - 45 * mm
    h_emp = 4.5 * mm + 3 * step
    box(y, h_emp, "Employeur")
    yy = y - 4.5 * mm - 2.6 * mm
    kv(x0 + 2 * mm, yy, "raison_sociale", er.get("raison_sociale"))
    kv(mid, yy, "matricule_fiscal", er.get("matricule_fiscal"))
    yy -= step
    kv(x0 + 2 * mm, yy, "adresse", er.get("adresse"))
    cnss_emp = er.get("cnss_numero") or "—"
    if er.get("code_exploitation"):
        cnss_emp += f" — {L['code_exploitation']} {er['code_exploitation']}"
    kv(mid, yy, "cnss_employeur", cnss_emp, lab_w=40 * mm)
    yy -= step
    kv(x0 + 2 * mm, yy, "convention", e.get("convention_collective") or er.get("convention_collective"), width=180 * mm)

    # employee (items 4-11)
    y -= h_emp + 2 * mm
    h_sal = 4.5 * mm + 6 * step
    box(y, h_sal, "Salarié")
    yy = y - 4.5 * mm - 2.6 * mm
    from payroll.params import month_bounds
    _first, last = month_bounds(s["periode"])
    piece = f"{LB.PIECES.get(e.get('type_piece') or 'CIN', e.get('type_piece'))} {e.get('numero_piece') or '—'}"
    contrat = LB.CONTRATS.get(e.get("type_contrat") or "", e.get("type_contrat") or "—")
    if e.get("type_contrat") == "CDD" and e.get("date_fin_contrat"):
        contrat += f" jusqu'au {fr_date(e['date_fin_contrat'])}"
    reg = e.get("regime") or s.get("regime_horaire")
    regime = (f"Temps partiel {fr_rate(e.get('taux_temps_partiel') or 100)} %" if reg == "PARTIEL"
              else LB.REGIMES.get(str(reg or ""), str(reg or "—")))
    enf = str(e.get("nb_enfants") or 0)
    if e.get("enfants_etudiants") or e.get("enfants_handicapes"):
        enf += f" (dont étudiants {e.get('enfants_etudiants') or 0}, handicapés {e.get('enfants_handicapes') or 0})"
    rows = [("nom_prenom", e.get("nom")), ("matricule", e.get("matricule")),
            ("piece", piece), ("cnss_assure", e.get("cnss")),
            ("emploi", e.get("poste")), ("categorie", f"{e.get('categorie') or '—'} — {L['echelon']} {e.get('echelon') or '—'}"),
            ("date_embauche", fr_date(e.get("date_embauche"))), ("anciennete", anciennete(e.get("date_embauche"), last)),
            ("contrat", contrat), ("regime", regime),
            ("chef_famille", "Oui" if e.get("chef_famille") else "Non"),
            ("enfants", enf + f" · {L['parents']} : {e.get('parents_a_charge') or 0}")]
    for i, (k, v) in enumerate(rows):
        kv(x0 + 2 * mm + (i % 2) * (mid - x0 - 2 * mm), yy - (i // 2) * step, k, v)
    # period (items 12-14)
    y -= h_sal + 2 * mm
    tp = temps(s, snap)
    h_per = 4.5 * mm + 3 * step
    box(y, h_per, "Période")
    yy = y - 4.5 * mm - 2.6 * mm
    kv(x0 + 2 * mm, yy, "periode", f"du {fr_date(tp['du'])} au {fr_date(tp['au'])}")
    paid = statut == "PAYE"
    mode = s.get("mode_paiement") or "VIREMENT"
    kv(mid, yy, "date_paiement", fr_date(s.get("date_paiement")) if paid else f"{fr_date(s.get('date_paiement_prevue'))} (prévue)")
    yy -= step
    mtxt = LB.MODES.get(mode, mode) + (f" — réf. {s['reference']}" if paid and s.get("reference") else "")
    kv(x0 + 2 * mm, yy, "mode_paiement", mtxt)
    rib = mask_rib(e.get("rib")) if mode == "VIREMENT" else "—"
    kv(mid, yy, "rib", (f"{e['banque']} " if e.get("banque") and mode == "VIREMENT" else "") + rib)
    yy -= step
    q = fr_qty
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 7)
    seg = [("jours_travailles", q(tp["jours_travailles"])), ("jours_payes", q(tp["jours_payes"])),
           ("heures_normales", q(tp["heures_normales"])), ("heures_absence", q(tp["heures_absence"]))]
    xx = x0 + 2 * mm
    for key, v in seg:
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 6.8); c.drawString(xx, yy, L[key])
        if ar:
            c.setFont("Helvetica", 5.6); c.drawString(xx, yy - 2.6 * mm, AR[key])
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 7.4); c.drawString(xx + 27 * mm, yy, v)
        xx += 46 * mm

    # body
    y -= h_per + 3 * mm
    cols = [(x0, 12 * mm, "col_code"), (x0 + 12 * mm, 70 * mm, "col_rubrique"), (x0 + 82 * mm, 24 * mm, "col_base"),
            (x0 + 106 * mm, 16 * mm, "col_nombre"), (x0 + 122 * mm, 14 * mm, "col_taux"), (x0 + 136 * mm, 25 * mm, "col_gain"),
            (x0 + 161 * mm, x1 - x0 - 161 * mm, "col_retenue")]
    hh = 7.8 * mm if ar else 5.2 * mm
    c.setFillColor(co["HEAD"]); c.rect(x0, y - hh + 3.4 * mm, x1 - x0, hh, fill=1, stroke=0)
    c.setFillColor(colors.white)
    for i, (x, w, k) in enumerate(cols):
        for txt, font, size, dy in ((L[k], "Helvetica-Bold", 7, 0), *(((AR[k], "Helvetica", 6, 2.8 * mm),) if ar else ())):
            c.setFont(font, size)
            if i >= 2:
                c.drawRightString(x + w - 1.5 * mm, y - dy, txt)
            else:
                c.drawString(x + 1.5 * mm, y - dy, txt)
    y -= hh
    tg, tr = Decimal(0), Decimal(0)
    for code, lib, base, nb, taux, gain, ret, kind in lignes(s, ctx.get("avances") or []):
        bold = kind == "total"
        if bold:
            c.setFillColor(co["LIGHT"]); c.rect(x0, y - 1.6 * mm, x1 - x0, 4.6 * mm, fill=1, stroke=0)
        c.setFillColor(co["GRAY"] if kind == "info" else co["DARK"])
        c.setFont("Helvetica-Bold" if bold else ("Helvetica-Oblique" if kind == "info" else "Helvetica"), 7.2)
        c.drawString(cols[0][0] + 1.5 * mm, y, code)
        lab_ar = ""
        if ar:
            lab_ar = AR.get(f"l_{code}") if code else next((AR[k] for k in ("brut", "base_cnss", "imposable") if L[k] == lib), "")
        if lab_ar:
            from pdf_arabic import string_width
            c.setFont("Helvetica", 6)
            aw = string_width(lab_ar, "Helvetica", 6)
            c.drawRightString(cols[1][0] + cols[1][1] - 1 * mm, y, lab_ar)
            c.setFont("Helvetica-Bold" if bold else ("Helvetica-Oblique" if kind == "info" else "Helvetica"), 7.2)
            c.drawString(cols[1][0] + 1.5 * mm, y, fit(lib, "Helvetica", 7.2, cols[1][1] - aw - 4 * mm))
        else:
            c.drawString(cols[1][0] + 1.5 * mm, y, fit(lib, "Helvetica", 7.2, cols[1][1] - 2 * mm))
        for (x, w, _k), v in zip(cols[2:], (base, nb, taux,
                                            fr_amount(gain) if gain is not None else "",
                                            fr_amount(ret) if ret is not None else "")):
            c.drawRightString(x + w - 1.5 * mm, y, str(v))
        if kind == "":
            tg += gain or 0
            tr += ret or 0
        y -= 4.3 * mm
    c.setStrokeColor(co["BORDER"]); c.line(x0, y + 2.6 * mm, x1, y + 2.6 * mm)
    c.setFillColor(co["RED"]); c.rect(x0, y - 2.2 * mm, x1 - x0, 6 * mm, fill=1, stroke=0)
    c.setFillColor(colors.white); c.setFont("Helvetica-Bold", 9)
    title_ar(x0 + 2 * mm, y, L["net"], "net", size=9)
    c.drawRightString(x1 - 2 * mm, y, f"{fr_amount(s.get('net_a_payer'))} TND")
    y -= 6 * mm
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 7)
    c.drawString(x0, y, fit(f"{L['net_lettres']} : " + montant_en_toutes_lettres_fr(float(s.get("net_a_payer") or 0)),
                            "Helvetica", 7, x1 - x0))
    if ar:
        y -= 4 * mm
        # one right-to-left line, label first (on the right), then the amount (review RF.6)
        c.drawRightString(x1, y, AR["net_lettres"] + ": " + montant_en_lettres_ar(s.get("net_a_payer")))

    # cumuls (item 15)
    y -= 6 * mm
    c.setFillColor(co["HEAD"])
    title_ar(x0, y, f"{L['cumuls']} {s['periode'][:4]} (janvier à {s['periode'][5:7]}/{s['periode'][:4]})", "cumuls")
    y -= 4 * mm
    cum = dict(cum or {})
    if "perte_emploi_salarie" in cum:     # R1.6: the same split as the livre de paie
        cum["cnss_seule"] = str(D(cum.get("cnss_salarie")) - D(cum.get("perte_emploi_salarie")))
        cnss_heads = [("CNSS salarié", "cnss_seule"), ("Perte d'emploi", "perte_emploi_salarie")]
    else:                                 # cumuls stored before the split: printed as they were, labelled
        cnss_heads = [("CNSS y c. perte empl.", "cnss_salarie")]
    heads = [("Brut", "brut"), ("Base CNSS", "base_cnss"), *cnss_heads, ("Imposable", "salaire_imposable"),
             ("IRPP", "irpp"), ("CSS", "css"), ("Net payé", "net_a_payer"), ("Heures sup.", "hs_heures"), ("Congés pris (j)", None)]
    cw = (x1 - x0) / len(heads)
    for i, (h, k) in enumerate(heads):
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 6.4)
        c.drawRightString(x0 + (i + 1) * cw - 1 * mm, y, h)
        c.setFillColor(co["DARK"]); c.setFont("Helvetica-Bold", 7)
        if k is None:
            v = "—"
        elif k == "hs_heures":
            v = fr_qty((cum or {}).get(k) or 0)
        else:
            v = fr_amount((cum or {}).get(k) or 0)
        c.drawRightString(x0 + (i + 1) * cw - 1 * mm, y - 3.6 * mm, v)
    # congés (item 16), employer contributions (item 17)
    y -= 9 * mm
    c.setFillColor(co["HEAD"]); title_ar(x0, y, L["conges"], "conges")
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 7)
    c.drawString(x0 + 22 * mm, y, f"{L['conges_acquis']} : —   {L['conges_pris']} : —   {L['conges_solde']} : —   (suivi des congés : phase 3)")
    y -= 5 * mm
    cp = D(s.get("cnss_patronal")) - D(s.get("perte_emploi_patronal"))
    cout = D(s.get("brut")) + D(s.get("cnss_patronal")) + D(s.get("accident_travail")) + D(s.get("tfp")) + D(s.get("foprolos"))
    rt = lambda k: fr_rate(s.get(k)) if s.get(k) is not None else "—"
    c.setFillColor(co["HEAD"]); title_ar(x0, y, L["patronal"], "patronal")
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 6.8)
    y -= 3.8 * mm
    c.drawString(x0, y, fit(f"CNSS patronale ({rt('taux_cnss_patronal')} %) {fr_amount(cp)} · perte d'emploi "
                            f"({rt('taux_perte_emploi_patronal')} %) {fr_amount(s.get('perte_emploi_patronal') or 0)} · accident du travail "
                            f"({rt('taux_accident_travail')} %) {fr_amount(s.get('accident_travail') or 0)} · TFP ({rt('taux_tfp')} %) "
                            f"{fr_amount(s.get('tfp') or 0)} · FOPROLOS ({rt('taux_foprolos')} %) {fr_amount(s.get('foprolos') or 0)}",
                            "Helvetica", 6.8, x1 - x0))
    y -= 3.8 * mm
    c.setFont("Helvetica-Bold", 7)
    c.drawString(x0, y, f"{L['cout_total']} : {fr_amount(cout)} TND")
    # mention (item 18), signatures
    y -= 5 * mm
    if snap.get("duplicata"):
        c.setFillColor(co["RED"]); c.setFont("Helvetica-Bold", 7.4)
        c.drawString(x0, y, L["duplicata"])
        y -= 4 * mm
    if er.get("mention_bas"):
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica-Oblique", 6.8)
        c.drawString(x0, y, fit(er["mention_bas"], "Helvetica-Oblique", 6.8, x1 - x0))
        y -= 4 * mm
    if statut in ("VALIDE", "PAYE"):
        c.setFillColor(co["GRAY"]); c.setFont("Helvetica", 7)
        c.drawString(x0, max(y - 2 * mm, 30 * mm), L["cachet"])
        c.drawString(W - 70 * mm, max(y - 2 * mm, 30 * mm), L["signature_employe"])
    # item 19
    c.setFillColor(co["DARK"]); c.setFont("Helvetica", 7)
    c.drawString(x0, 17 * mm, f"{L['numero']} : {s['numero']}   ·   {L['edite_le']} {now}")
    c.drawRightString(x1, 17 * mm, f"{L['page']} {page[0]}/{page[1]}")
    draw_footer(c, W, colors, s["numero"], now, so["nom"], so["tag"], so["addr"], so["ville"], so["web"], so["mf"], so["pied"], cfg=cfg)
