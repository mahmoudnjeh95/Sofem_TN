"""Payroll calculation engine: pure functions, no database (spec D4).

``compute_slip`` is the reference; ``frontend-v2/src/features/finance/payroll/payrollMath.ts``
mirrors it for the live preview and both are run on ``frontend-v2/src/features/finance/payroll/fixtures/payroll_cases.json``.

Rounding: each printed or stored amount is rounded half-up to the millime once, at the line
(fiscal.r3); hourly rates, annualised income and annual tax stay unrounded.
"""
from __future__ import annotations

from decimal import Decimal
from typing import Optional

from fiscal import D, r3, calcul_irpp_mensuel
from payroll.catalogue import default_of

ZERO = Decimal(0)
REGIMES = ("48", "40", "PARTIEL")


def pv(p: dict, cle: str):
    """A parameter of the slip; the catalogue default only when the set lacks it (never a literal)."""
    v = p.get(cle)
    return default_of(cle) if v is None or v == "" else v


def regime_of(emp_regime, defaut=None) -> str:
    r = str(emp_regime or "").strip().upper()
    if r not in REGIMES:
        r = str(defaut or "48").strip().upper()
    return r if r in REGIMES else "48"


def reference_regime(regime: str, defaut="48") -> str:
    """The full-time regime a part-time contract refers to (the company default; 48 if unset)."""
    if regime in ("48", "40"):
        return regime
    d = str(defaut or "48").strip()
    return d if d in ("48", "40") else "48"


def heures_mensuelles(p: dict, regime: str, taux_temps_partiel=100, defaut="48") -> Decimal:
    ref = reference_regime(regime, defaut)
    h = D(pv(p, f"heures_mensuelles_{ref}"))
    if regime == "PARTIEL":
        h = h * D(taux_temps_partiel, "100") / 100
    return h


def taux_horaire(base_contrat, p: dict, regime: str, taux_temps_partiel=100, defaut="48") -> Decimal:
    """Hourly rate = contractual monthly base / monthly hours of the regime (unrounded)."""
    h = heures_mensuelles(p, regime, taux_temps_partiel, defaut)
    return D(base_contrat) / h if h > 0 else ZERO


def majoration_hs(p: dict, regime: str) -> Decimal:
    """Default overtime majoration of the regime (single band until phase 2 splits by week)."""
    if regime == "48":
        return D(pv(p, "maj_hs_48"))
    if regime == "40":
        return D(pv(p, "maj_hs_40_tranche1"))
    return D(pv(p, "maj_hs_temps_partiel"))


def montant_hs(heures, taux_h, majoration) -> Decimal:
    return r3(D(heures) * D(taux_h) * (1 + D(majoration) / 100))


def compute_slip(s: dict, p: dict, chef_famille: bool = False, nb_enfants: int = 0, irpp_auto: bool = True) -> dict:
    """One pay slip.

    s: salaire_base, heures_sup (amount), primes, indemnites, absences, autres_retenues, avances,
       optional hs_heures + taux_horaire + hs_majoration (overtime typed in hours: the amount is
       hours × hourly rate × (1 + majoration %)), irpp_manuel + irpp + css (typed IRPP/CSS).
    p: the slip's parameters (payroll.params.slip_params): rates in %, the IRPP scale…
    Returns every amount of the slip, rounded to the millime, or raises ValueError('negBrut'/'negNet').
    """
    hs_h = D(s.get("hs_heures"))
    heures_sup = D(s.get("heures_sup"))
    if hs_h > 0:
        heures_sup = montant_hs(hs_h, s.get("taux_horaire"), s.get("hs_majoration"))
    brut = r3(D(s.get("salaire_base")) + heures_sup + D(s.get("primes")) + D(s.get("indemnites")) - D(s.get("absences")))
    if brut < 0:
        raise ValueError("negBrut")
    plafond = p.get("cnss_plafond_mensuel")          # empty = no ceiling
    base_cnss = min(brut, r3(plafond)) if plafond not in (None, "") else brut
    base_tfp = brut
    cnss = r3(base_cnss * D(pv(p, "cnss_salarie")) / 100)
    perte = r3(base_cnss * D(pv(p, "perte_emploi_salarie")) / 100)
    cnss_total = cnss + perte
    deductible = cnss_total if pv(p, "irpp_perte_emploi_deductible") else cnss
    manuel = bool(s.get("irpp_manuel")) or not irpp_auto
    if manuel:
        irpp, css = r3(D(s.get("irpp"))), r3(D(s.get("css")))
        annuel = None
    else:
        # one-off bonuses (13th month, premiums) are taxed by annual regularisation, not x 12
        k = calcul_irpp_mensuel(brut, deductible, chef_famille, nb_enfants, p, exceptionnel_mois=D(s.get("primes")))
        irpp, css, annuel = k["irpp"], k["css"], k["revenu_annuel_imposable"]
    net = r3(brut - cnss_total - irpp - css - D(s.get("autres_retenues")) - D(s.get("avances")))
    if net < 0:
        raise ValueError("negNet", net)
    cnss_p = r3(base_cnss * D(pv(p, "cnss_patronal")) / 100)
    perte_p = r3(base_cnss * D(pv(p, "perte_emploi_patronal")) / 100)
    at = r3(base_cnss * D(pv(p, "accident_travail")) / 100)
    tfp = ZERO if pv(p, "tfp_exoneree") else r3(base_tfp * D(pv(p, "tfp")) / 100)
    foprolos = r3(base_tfp * D(pv(p, "foprolos")) / 100)
    return {
        "heures_sup": r3(heures_sup), "brut": brut, "base_cnss": base_cnss, "base_tfp": base_tfp,
        "cnss": cnss, "perte_emploi_salarie": perte, "cnss_salarie": r3(cnss_total),
        "salaire_imposable": r3(brut - deductible), "revenu_annuel_imposable": annuel,
        "irpp": irpp, "css": css, "net_a_payer": net,
        "cnss_patronal_seul": cnss_p, "perte_emploi_patronal": perte_p, "cnss_patronal": r3(cnss_p + perte_p),
        "accident_travail": at, "tfp": tfp, "foprolos": foprolos,
        "cout_total": r3(brut + cnss_p + perte_p + at + tfp + foprolos),
    }


def fr_amount(v) -> str:
    """1234.567 -> '1 234,567' (French display, 3 decimals)."""
    return f"{r3(v):,.3f}".replace(",", " ").replace(".", ",")


def fr_rate(v) -> str:
    """12.5 -> '12,50' ; 0.5 -> '0,50' ; 1 -> '1,00' ; 0.625 -> '0,625' (at least 2 decimals)."""
    d = D(v)
    txt = format(d.normalize(), "f")
    if "." not in txt:
        txt += ".00"
    elif len(txt.split(".")[1]) < 2:
        txt += "0"
    return txt.replace(".", ",")


def smig_alertes(base_contrat, regime: str, taux_temps_partiel, p: dict, defaut="48") -> list:
    """SMIG check by regime (P0.7): full-time equivalent monthly base and hourly rate."""
    out = []
    base = D(base_contrat)
    if base <= 0:
        return out
    ref = reference_regime(regime, defaut)
    tp = D(taux_temps_partiel, "100") if regime == "PARTIEL" else Decimal(100)
    if tp <= 0:
        tp = Decimal(100)
    smig_m = p.get(f"smig_mensuel_{ref}")
    if smig_m is not None and base * 100 / tp < D(smig_m):
        out.append(f"Salaire de base inférieur au SMIG du régime {ref} h ({fr_amount(smig_m)} TND par mois"
                   + (f", rapporté à un temps partiel de {fr_rate(tp)} %" if regime == "PARTIEL" else "") + ")")
    smig_h = p.get(f"smig_horaire_{ref}")
    th = taux_horaire(base, p, regime, taux_temps_partiel, defaut)
    if smig_h is not None and th > 0 and th < D(smig_h):
        out.append(f"Taux horaire {fr_amount(th)} TND inférieur au SMIG horaire du régime {ref} h ({fr_amount(smig_h)} TND)")
    return out


def cumuls(slips: list, upto_periode: str) -> dict:
    """Year-to-date totals of an employee (P1.3 item 15): slips VALIDE/PAYE of the same calendar
    year up to and including ``upto_periode`` (régularisation and solde slips included)."""
    keys = ("brut", "base_cnss", "cnss_salarie", "perte_emploi_salarie", "salaire_imposable", "irpp", "css", "net_a_payer",
            "hs_heures")
    tot = {k: ZERO for k in keys}
    year = str(upto_periode)[:4]
    n = 0
    for s in slips:
        per = str(s.get("periode") or "")
        if s.get("statut") not in ("VALIDE", "PAYE") or per[:4] != year or per > upto_periode:
            continue
        n += 1
        for k in keys:
            v = s.get(k)
            if v is None and k == "base_cnss":
                v = s.get("brut")
            if v is None and k == "salaire_imposable":
                v = D(s.get("brut")) - D(s.get("cnss_salarie"))
            tot[k] += D(v)
    out = {k: r3(v) for k, v in tot.items()}
    out["nb_fiches"] = n
    return out


def mask_rib(rib: Optional[str]) -> str:
    """'07012345678901234567' -> '**** **** **** **** 4567' (P1.3 item 13)."""
    import re
    d = re.sub(r"\D", "", str(rib or ""))
    if not d:
        return "—"
    if len(d) <= 4:
        return d
    masked = "*" * (len(d) - 4) + d[-4:]
    return " ".join(masked[i:i + 4] for i in range(0, len(masked), 4))


def rib_cle_ok(rib: Optional[str]) -> Optional[bool]:
    """Tunisian RIB key: 97 − ((first 18 digits × 100) mod 97) must equal the last 2 digits
    (À CONFIRMER — a mismatch is a warning, never a block). None if not 20 digits."""
    import re
    d = re.sub(r"\D", "", str(rib or ""))
    if len(d) != 20:
        return None
    return 97 - ((int(d[:18]) * 100) % 97) == int(d[18:])
