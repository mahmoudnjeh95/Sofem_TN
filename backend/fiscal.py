"""
SOFEM — Tunisian fiscal rules shared by sales, purchases, payroll and the monthly return.

Customer VAT regime (clients.regime_tva):
    ASSUJETTI      normal customer, VAT invoiced
    NON_ASSUJETTI  private person / non-registered: VAT invoiced, never withholds
    EXONERE        exempt sale: no VAT, mention on the invoice
    SUSPENSION     sale in VAT suspension (attestation d'achat en suspension): no VAT, the
                   certificate number and validity are printed and must cover the invoice date
    EXPORT         export: no VAT, no FODEC, no stamp duty

A customer may also have its own VAT rate (clients.tva_defaut, NULL = company rate). It applies
to every sale to that customer whose regime invoices VAT, unless a line carries its own rate.

The rates below are company settings (Paramètres › Finance / Paie) with the defaults in
force when this was written; the accountant confirms them each finance law.
"""
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from fastapi import HTTPException

REGIMES = ("ASSUJETTI", "NON_ASSUJETTI", "EXONERE", "SUSPENSION", "EXPORT")
SANS_TVA = {"EXONERE", "SUSPENSION", "EXPORT"}
SANS_FODEC = {"EXPORT"}
SANS_TIMBRE = {"EXPORT"}

# Withholding made by SOFEM when paying a supplier, by nature of the operation.
# key: (label, settings key, default rate %, threshold applies)
NATURES_RETENUE = {
    "ACHATS":       ("Achats de biens et services (≥ seuil)", "retenue_fournisseur_taux", "1", True),
    "HONORAIRES":   ("Honoraires, commissions, courtages", "retenue_honoraires_taux", "10", False),
    "LOYERS":       ("Loyers", "retenue_loyers_taux", "10", False),
    "NON_RESIDENT": ("Prestations de non-résidents", "retenue_non_resident_taux", "15", False),
    "AUCUNE":       ("Pas de retenue", None, "0", False),
}


def D(v, default="0") -> Decimal:
    try:
        return Decimal(str(v)) if v is not None and v != "" else Decimal(default)
    except Exception:
        return Decimal(default)


def r3(v) -> Decimal:
    return D(v).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


def _as_date(d):
    if d is None or isinstance(d, date):
        return d
    return date.fromisoformat(str(d)[:10])


def regime_of(client: Optional[dict], day=None, strict: bool = True) -> dict:
    """What the customer's regime means for an invoice dated ``day``.
    strict: a suspension certificate that is missing or expired at that date is refused (400)."""
    c = client or {}
    regime = (c.get("regime_tva") or "ASSUJETTI").upper()
    if regime not in REGIMES:
        regime = "ASSUJETTI"
    day = _as_date(day) or date.today()
    num = (c.get("attestation_numero") or "").strip()
    fin = _as_date(c.get("attestation_date_fin"))
    mention = None
    if regime == "SUSPENSION":
        if strict and not num:
            raise HTTPException(400, "Client en suspension de TVA sans numéro d'attestation : complétez sa fiche")
        if strict and fin and fin < day:
            raise HTTPException(400, f"Attestation de suspension de TVA du client expirée le {fin.strftime('%d/%m/%Y')} : "
                                     "demandez la nouvelle attestation ou repassez le client en assujetti")
        mention = (f"Vente en suspension de TVA — attestation d'achat en suspension n° {num or '—'}"
                   + (f" valable jusqu'au {fin.strftime('%d/%m/%Y')}" if fin else ""))
    elif regime == "EXONERE":
        mention = "Vente exonérée de la TVA" + (f" — référence : {num}" if num else "")
    elif regime == "EXPORT":
        mention = "Opération d'exportation — exonérée de TVA, de FODEC et du droit de timbre"
    taux = c.get("tva_defaut")
    return {
        "regime": regime,
        # The customer's own VAT % (None = company rate); 0 when the regime removes VAT.
        "taux_tva": Decimal(0) if regime in SANS_TVA else (D(taux) if taux not in (None, "") else None),
        "sans_tva": regime in SANS_TVA,
        "sans_fodec": regime in SANS_FODEC,
        "sans_timbre": regime in SANS_TIMBRE,
        "mention": mention,
    }


def client_regime(cur_or_db, client_id, day=None, strict=True) -> dict:
    sql = """SELECT regime_tva, attestation_numero, attestation_date_fin, tva_defaut FROM clients WHERE id=%s"""
    if hasattr(cur_or_db, "execute") and not hasattr(cur_or_db, "cursor"):
        cur_or_db.execute(sql, (client_id,))
        c = cur_or_db.fetchone()
    else:
        from database import q
        c = q(cur_or_db, sql, (client_id,), fetch_one=True)
    return regime_of(c, day, strict)


def taux_tva_client(regime: Optional[dict], taux_societe) -> Decimal:
    """VAT % for a sale to this customer: 0 if the regime removes VAT, else the customer's
    own rate, else the company rate."""
    r = regime or {}
    if r.get("sans_tva"):
        return Decimal(0)
    return D(r["taux_tva"]) if r.get("taux_tva") is not None else D(taux_societe, "19")


def client_tva(cur_or_db, client_id, taux_societe) -> Decimal:
    """VAT % for a sale to ``client_id`` (no certificate check: for quotes and estimates)."""
    if not client_id:
        return D(taux_societe, "19")
    return taux_tva_client(client_regime(cur_or_db, client_id, strict=False), taux_societe)



def taux_ligne(regime: Optional[dict], taux_produit, taux_societe) -> Decimal:
    """VAT % of one sales line: 0 when the customer's regime removes VAT, else the customer's
    own rate, else the product's rate, else the company rate (same order as stock BLs)."""
    r = regime or {}
    if r.get("sans_tva"):
        return Decimal(0)
    if r.get("taux_tva") is not None:
        return D(r["taux_tva"])
    if taux_produit not in (None, ""):
        return D(taux_produit)
    return D(taux_societe, "19")


def totaux_document(lignes, taux_societe, fodec_rate, timbre, regime: Optional[dict] = None) -> dict:
    """Totals of a quote, order, pro-forma or OF invoice, one engine for all of them.

    lignes: dicts with montant_ht, and optionally taux_tva (the product's rate) and
    soumis_fodec (True for a manufactured product; False for a service or a resold item).
    Each line gets its own VAT rate (taux_ligne) and FODEC flag; the export regime removes
    FODEC and the stamp duty. FODEC and VAT are computed per VAT rate on the summed bases
    (base x rate, the figure the TTN e-invoice check expects), rounded half-up to the millime.
    The lines are updated in place with taux_tva, montant_fodec and montant_tva (for display;
    the document totals are the grouped figures)."""
    r = regime or {}
    groups = {}   # rate -> [HT, HT subject to FODEC]
    total_ht = Decimal(0)
    fr = D(fodec_rate, "1")
    for l in lignes or []:
        ht = r3(l.get("montant_ht"))
        taux = taux_ligne(r, l.get("taux_tva"), taux_societe)
        fodec_on = bool(l.get("soumis_fodec")) and not r.get("sans_fodec")
        lf = r3(ht * fr / 100) if fodec_on else Decimal("0.000")
        l["taux_tva"] = taux
        l["soumis_fodec"] = fodec_on
        l["montant_ht"] = ht
        l["montant_fodec"] = lf
        l["montant_tva"] = r3((ht + lf) * taux / 100)
        g = groups.setdefault(taux, [Decimal(0), Decimal(0)])
        g[0] += ht
        if fodec_on:
            g[1] += ht
        total_ht += ht
    recap, fodec, tva = [], Decimal(0), Decimal(0)
    for taux in sorted(groups):
        ht_g, subj = groups[taux]
        f_g = r3(subj * fr / 100)
        t_g = r3((ht_g + f_g) * taux / 100)
        fodec += f_g
        tva += t_g
        recap.append({"taux_tva": taux, "base": r3(ht_g + f_g), "montant_tva": t_g})
    stamp = Decimal(0) if r.get("sans_timbre") else r3(timbre)
    # Header rate: the only one, else the one carrying the largest base
    main = max(recap, key=lambda x: x["base"])["taux_tva"] if recap else taux_ligne(r, None, taux_societe)
    return {
        "montant_ht": r3(total_ht), "montant_fodec": r3(fodec), "taux_tva": main,
        "montant_tva": r3(tva), "timbre": stamp, "montant_ttc": r3(total_ht + fodec + tva + stamp),
        "tva_recap": recap,
    }

# ── Tunisian tax id (matricule fiscal) ──────────────────────────────
import re as _re

MF_RE = _re.compile(r"^\d{6,9}[A-Z](?:/[A-Z]/[A-Z]/\d{3})?$")
CODES_TVA = {"A", "B", "P", "D", "N"}
CATEGORIES = {"M", "P", "C", "N", "E"}


def clean_matricule(mf, pays=None, what="client"):
    """Normalised tax id ('1234567 a / a / m / 000' -> '1234567A/A/M/000'). For a Tunisian
    party it must have the official shape: 7 digits + control letter, then VAT code
    (A, B, P, D, N), category (M, P, C, N, E) and establishment number. Others: free text."""
    if mf is None:
        return None
    v = _re.sub(r"\s+", "", str(mf)).upper()
    if not v:
        return None
    if (pays or "Tunisie").strip().lower() not in ("tunisie", "tunisia", "tn"):
        return v
    if not MF_RE.match(v):
        whose = what if what.startswith(("de ", "du ", "des ", "d'")) else f"du {what}"
        raise HTTPException(400, f"Matricule fiscal {whose} invalide : format attendu 1234567A/A/M/000 (7 chiffres, "
                                 "une lettre, puis code TVA / catégorie / n° d'établissement)")
    parts = v.split("/")
    if len(parts) == 4:
        if parts[1] not in CODES_TVA:
            raise HTTPException(400, f"Matricule fiscal : code TVA « {parts[1]} » inconnu (A, B, P, D ou N)")
        if parts[2] not in CATEGORIES:
            raise HTTPException(400, f"Matricule fiscal : catégorie « {parts[2]} » inconnue (M, P, C, N ou E)")
    return v


# ── Payroll: IRPP (annual scale) and CSS ────────────────────────────
# The annual scale and every amount below are dated financial parameters (payroll/catalogue.py,
# table parametres_financiers); the catalogue default is used only when a caller passes none.


def irpp_annuel(revenu_net_imposable: Decimal, bareme=None) -> Decimal:
    rev = max(D(revenu_net_imposable), Decimal(0))
    impot, prev = Decimal(0), Decimal(0)
    if not bareme:
        from payroll.catalogue import default_of
        bareme = default_of("bareme_irpp")
    for plafond, taux in bareme:
        haut = rev if plafond is None else min(rev, plafond)
        if haut > prev:
            impot += (haut - prev) * taux / 100
        if plafond is None or rev <= plafond:
            break
        prev = plafond
    return impot


def calcul_irpp_mensuel(brut_imposable_mois: Decimal, cnss_mois: Decimal, chef_famille: bool = False,
                        nb_enfants: int = 0, cfg: Optional[dict] = None, exceptionnel_mois: Decimal = 0) -> dict:
    """Monthly IRPP and CSS withheld on a salary, from the annualised taxable income:
        annual taxable = 12 × (gross − employee CNSS)
        − professional expenses (irpp_frais_pro_taux %, capped at irpp_frais_pro_plafond)
        − family deductions, for the head of family only (Code IRPP art. 40):
          irpp_deduction_chef_famille + irpp_deduction_enfant per dependent child (irpp_enfants_max at most)
        IRPP = scale(annual) / 12 ; CSS = annual × css_taux % / 12, nil when the annual taxable
        income is at most css_seuil_exoneration.
    ``cfg``: the parameters of the slip (payroll.params.slip_params), or the legacy settings; the
    scale is ``cfg['bareme_irpp']`` (default: the 2025 scale).
    ``exceptionnel_mois``: the part of the gross that is a one-off (bonus, 13th month). It is
    not multiplied by 12: it adds the tax it causes on top of the regular annual income
    (tax(12 × regular + one-off) − tax(12 × regular)), the annual regularisation method."""
    cfg = cfg or {}
    brut = max(D(brut_imposable_mois), Decimal(0))
    exc = min(max(D(exceptionnel_mois), Decimal(0)), brut)
    cnss = D(cnss_mois)
    cnss_exc = (cnss * exc / brut) if brut > 0 else Decimal(0)
    base_mois = max(brut - exc - (cnss - cnss_exc), Decimal(0))
    exc_net = max(exc - cnss_exc, Decimal(0))
    from payroll.catalogue import default_of   # the catalogue default, used only for a key cfg lacks

    def val(k):
        v = cfg.get(k)
        return default_of(k) if v is None or v == "" else v

    bareme = cfg.get("bareme_irpp") or default_of("bareme_irpp")
    ded = Decimal(0)
    if chef_famille:
        # Children are deducted only by the head of family (Code IRPP art. 40)
        ded += D(val("irpp_deduction_chef_famille"))
        n_max = int(D(val("irpp_enfants_max")))
        ded += D(val("irpp_deduction_enfant")) * min(max(int(nb_enfants or 0), 0), n_max)
    seuil = D(val("css_seuil_exoneration"))

    def taxable(annuel):
        frais = min(annuel * D(val("irpp_frais_pro_taux")) / 100, D(val("irpp_frais_pro_plafond")))
        return max(annuel - frais - ded, Decimal(0))

    def css_of(imposable):
        return imposable * D(val("css_taux")) / 100 if imposable > seuil else Decimal(0)

    reg = taxable(base_mois * 12)
    irpp = irpp_annuel(reg, bareme) / 12
    css = css_of(reg) / 12
    imposable = reg
    if exc_net > 0:
        imposable = taxable(base_mois * 12 + exc_net)
        irpp += irpp_annuel(imposable, bareme) - irpp_annuel(reg, bareme)
        css += css_of(imposable) - css_of(reg)
    return {"revenu_annuel_imposable": r3(imposable), "irpp": r3(irpp), "css": r3(css)}
