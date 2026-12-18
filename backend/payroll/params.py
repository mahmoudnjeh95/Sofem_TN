"""Effective-dated financial parameters (spec D1, P0.1, P0.8).

``parametres_financiers(cle, date_effet, valeur, annule)``: the value of a key on a day is the
non-cancelled row with the greatest ``date_effet <= day``; a key with no row on that day falls back to
the catalogue default (``payroll/catalogue.py``) with a logged warning. A slip reads its *social*
parameters (CNSS, job-loss insurance, work accident, SMIG, hours, overtime majorations) on the last day
of its period and its *tax* parameters (``catalogue.FISCAL_KEYS``: IRPP scale and deductions, CSS, TFP,
FOPROLOS) on its payment date (or planned payment date while it is not paid).
"""
from __future__ import annotations

import json
import logging
import re
from calendar import monthrange
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from typing import Optional

from fastapi import HTTPException

from payroll import catalogue as cat
from payroll.catalogue import BY_KEY, FISCAL_KEYS, NUMERIC, parse_bareme as _parse_bareme

log = logging.getLogger("sofem.parametres")

# Keys that make up the parameter set of a pay slip (snapshotted on the slip, D3).
SLIP_SECTIONS = ("paie_cnss", "irpp_css", "taxes_employeur", "smig_smag", "heures_sup")
SLIP_TYPES = NUMERIC | {"BOOLEEN", "BAREME_JSON", "ENUM"}
# Settings of those sections that do not enter the computation of a slip (documents, printing, bank file,
# archiving): changing one must never make a validated slip look out of date.
NON_CALC_KEYS = frozenset({"attestation_salaire_nb_mois", "paie_impression_max_fiches", "archivage_paie_annees",
                           "cnss_ds_lignes_par_page", "cnss_tolerance_ecart", "virement_format", "virement_mouvement_groupe",
                           "certificat_libre_engagement", "prime_alerte_mois_consecutifs", "retenue_alerte_pct_net"})
SLIP_KEYS = tuple(p.cle for p in cat.CATALOGUE if p.ss in SLIP_SECTIONS and p.type in SLIP_TYPES and p.cle not in NON_CALC_KEYS)
# The slip cannot be computed without these.
REQUIRED = ("cnss_salarie", "cnss_patronal", "accident_travail", "tfp", "foprolos", "css_taux", "bareme_irpp")


def _day(v) -> date:
    if isinstance(v, date):
        return v
    return date.fromisoformat(str(v)[:10])


def month_bounds(periode: str) -> tuple[date, date]:
    y, m = (int(x) for x in periode.split("-"))
    return date(y, m, 1), date(y, m, monthrange(y, m)[1])


def parse_bareme(v) -> list:
    try:
        return _parse_bareme(v)
    except Exception:
        raise HTTPException(400, "Barème IRPP invalide : liste [[plafond, taux %], …, [null, taux %]] aux plafonds "
                                 "strictement croissants, taux entre 0 et 100")


def _num(v: str):
    try:
        n = Decimal(v.replace(",", ".").replace(" ", ""))
    except (InvalidOperation, ValueError, AttributeError):
        return None
    return n if n.is_finite() else None


def _fmt(n: Decimal) -> str:
    return format(n.normalize(), "f") if n == n.to_integral_value() else format(n, "f")


def validate_value(cle: str, valeur, db=None) -> str:
    """The value as stored (normalised text); 400 if it does not fit the key's type and bounds."""
    p = BY_KEY.get(cle)
    if not p:
        raise HTTPException(400, f"Paramètre inconnu : {cle}")
    lab = p.libelle
    if p.type == "BAREME_JSON":
        b = parse_bareme(valeur)
        return json.dumps([[None if a is None else (int(a) if a == int(a) else float(a)),
                            int(t) if t == int(t) else float(t)] for a, t in b])
    v = "" if valeur is None else str(valeur).strip()
    if p.type == "LISTE_JSON":
        try:
            lst = json.loads(v) if v else []
            assert isinstance(lst, list)
        except Exception:
            raise HTTPException(400, f"« {lab} » : une liste JSON est attendue, ex. [\"A\",\"B\"]")
        if cle == "is_acomptes_dates":
            for x in lst:
                _jj_mm(str(x), lab)
        return json.dumps(lst, ensure_ascii=False)
    if p.type == "BOOLEEN":
        if v.lower() in ("1", "true", "oui", "yes"):
            return "true"
        if v.lower() in ("0", "false", "non", "no"):
            return "false"
        raise HTTPException(400, f"« {lab} » : oui ou non attendu")
    if p.type == "ENUM":
        if v not in (p.enum or ()):
            raise HTTPException(400, f"« {lab} » : valeur attendue parmi {', '.join(p.enum or ())}")
        return v
    if p.type == "DATE_JJ_MM":
        return _jj_mm(v, lab)
    if p.type == "COMPTE":
        if not re.fullmatch(r"\d{2,12}", v):
            raise HTTPException(400, f"« {lab} » : numéro de compte attendu (chiffres)")
        if db is not None:
            from database import q
            if not q(db, "SELECT 1 FROM plan_comptable WHERE numero=%s", (v,), fetch_one=True):
                raise HTTPException(400, f"« {lab} » : le compte {v} n'existe pas dans le plan comptable")
        return v
    if p.type == "TEXTE":
        if len(v) > 500:
            raise HTTPException(400, f"« {lab} » : texte trop long")
        if cle == "paie_compte_virement_id" and v:
            # review R0.9: an active bank account of the treasury
            if not re.fullmatch(r"\d{1,9}", v):
                raise HTTPException(400, f"« {lab} » : identifiant d'un compte de trésorerie attendu")
            if db is not None:
                from database import q
                if not q(db, "SELECT 1 FROM comptes_tresorerie WHERE id=%s AND type='BANQUE' AND actif", (int(v),),
                         fetch_one=True):
                    raise HTTPException(400, f"« {lab} » : le compte {v} n'est pas un compte bancaire actif de la trésorerie")
            return v
        if cle == "paie_signataire_civilite" and v not in ("", "M.", "Mme"):
            raise HTTPException(400, f"« {lab} » : M. ou Mme attendu (ou vide)")
        if cle == "employeur_cnss_numero" and v:
            d = re.sub(r"\D", "", v)
            if not re.fullmatch(r"\d{10}", d):
                raise HTTPException(400, "N° d'affiliation CNSS employeur : 8 chiffres + clé de 2 chiffres (ex. 12345678-12)")
            return f"{d[:8]}-{d[8:]}"
        return v
    # numeric types
    if v == "" and p.defaut == "":
        return ""        # optional numeric parameter left empty (e.g. no CNSS ceiling)
    n = _num(v)
    if n is None:
        raise HTTPException(400, f"« {lab} » : un nombre est attendu")
    lo = Decimal(p.min) if p.min not in (None, "") else Decimal(0)
    hi = Decimal(p.max) if p.max not in (None, "") else None
    if p.type == "POURCENT" and hi is None:
        hi = Decimal(100)
    if n < lo or (hi is not None and n > hi):
        borne = f"entre {_fmt(lo)} et {_fmt(hi)}" if hi is not None else f"au moins {_fmt(lo)}"
        raise HTTPException(400, f"« {lab} » : valeur {borne} attendue")
    if p.type in ("NOMBRE", "MOIS", "JOUR_DU_MOIS") and n != n.to_integral_value():
        raise HTTPException(400, f"« {lab} » : un nombre entier est attendu")
    return _fmt(n)


def _jj_mm(v: str, lab: str) -> str:
    m = re.fullmatch(r"(\d{1,2})-(\d{1,2})", v or "")
    if not m:
        raise HTTPException(400, f"« {lab} » : date JJ-MM attendue (ex. 30-04)")
    d, mo = int(m.group(1)), int(m.group(2))
    try:
        date(2024, mo, d)          # leap year: 29-02 accepted
    except ValueError:
        raise HTTPException(400, f"« {lab} » : {v} n'est pas une date valide")
    return f"{d:02d}-{mo:02d}"


def jj_mm(v, annee: int, defaut: str = "") -> Optional[date]:
    """'30-04' in a given year (29-02 becomes 28-02 in a common year)."""
    m = re.fullmatch(r"(\d{1,2})-(\d{1,2})", str(v or defaut or ""))
    if not m:
        return None
    d, mo = int(m.group(1)), int(m.group(2))
    return date(annee, mo, min(d, monthrange(annee, mo)[1]))


class ParamStore:
    """Every non-cancelled row of parametres_financiers, loaded once per request: ``get(cle, jour)``."""

    def __init__(self, rows):
        self._h: dict[str, list[tuple[date, str]]] = {}
        for r in rows or []:
            self._h.setdefault(r["cle"], []).append((_day(r["date_effet"]), r["valeur"]))
        for v in self._h.values():
            v.sort()

    @classmethod
    def load(cls, db) -> "ParamStore":
        from database import q
        return cls(q(db, "SELECT cle, date_effet, valeur FROM parametres_financiers WHERE NOT annule"))

    def raw(self, cle: str, jour) -> Optional[str]:
        d = _day(jour)
        val = None
        for de, v in self._h.get(cle, ()):
            if de <= d:
                val = v
            else:
                break
        if val is None:
            p = BY_KEY.get(cle)
            if p is None:
                return None
            val = cat.default_text(p)
            if val != "" and cle in self._h:
                log.warning("paramètre %s : aucune valeur au %s, valeur par défaut du catalogue %s", cle, d, val)
        return val

    def get(self, cle: str, jour):
        return cat.typed(cle, self.raw(cle, jour))

    def history(self) -> dict:
        return {k: list(v) for k, v in self._h.items()}


def param(db, cle: str, jour):
    """Value of ``cle`` on ``jour`` (Decimal, bool, scale, list, text) or None."""
    return ParamStore.load(db).get(cle, jour)


def params_at(db_or_store, jour, keys=None) -> dict:
    """Every catalogue key (or ``keys``) at ``jour``; empty ones omitted."""
    st = db_or_store if isinstance(db_or_store, ParamStore) else ParamStore.load(db_or_store)
    out = {}
    for k in keys or BY_KEY:
        v = st.get(k, jour)
        if v is not None:
            out[k] = v
    return out


def planned_payment_date(periode: str, jour_paiement) -> date:
    """Planned payment day of a period (parameter paie_jour_paiement): 0 or empty = last day of the
    period; N (1-31) = day N of the month FOLLOWING the period (capped at its last day)."""
    _first, last = month_bounds(periode)
    try:
        n = int(float(jour_paiement or 0))
    except (TypeError, ValueError):
        n = 0
    if n <= 0:
        return last
    nxt = last + timedelta(days=1)
    return date(nxt.year, nxt.month, min(n, monthrange(nxt.year, nxt.month)[1]))


def slip_params(store: ParamStore, periode: str, date_fiscale) -> dict:
    """Parameters of one slip: social keys at the last day of the period, tax keys at ``date_fiscale``.
    Raises 409 if a required rate is missing."""
    _first, last = month_bounds(periode)
    dfis = _day(date_fiscale)
    out = {}
    for k in SLIP_KEYS:
        v = store.get(k, dfis if k in FISCAL_KEYS else last)
        if v is not None:
            out[k] = v
    missing = [k for k in REQUIRED if k not in out]
    if missing:
        raise HTTPException(409, f"Paramètres financiers manquants à cette date : {', '.join(missing)}")
    out["_date_sociale"] = last
    out["_date_fiscale"] = dfis
    return out


def to_json(p: dict) -> dict:
    """A parameter set as stored on the slip (JSON): decimals as strings, the scale as a list."""
    out = {}
    for k, v in p.items():
        if k == "bareme_irpp":
            out[k] = [[None if a is None else str(a), str(b)] for a, b in v]
        elif isinstance(v, (bool, list, dict)):
            out[k] = v
        elif isinstance(v, date):
            out[k] = v.isoformat()
        else:
            out[k] = str(v)
    return out


def from_json(j: dict) -> dict:
    out = {}
    for k, v in (j or {}).items():
        if k == "bareme_irpp":
            out[k] = [(None if a is None else Decimal(str(a)), Decimal(str(b))) for a, b in v]
        elif isinstance(v, (bool, list, dict)):
            out[k] = v
        elif k.startswith("_date"):
            out[k] = _day(v)
        else:
            try:
                out[k] = Decimal(str(v))
            except Exception:
                out[k] = v
    return out


def blocking_declaration(db, jour, cle: Optional[str] = None) -> Optional[str]:
    """Why a value of ``cle`` dated ``jour`` may not be added/cancelled (P0.8 rule 4), or None.
    The lock depends on the key (review R0.6, ``catalogue.lock_scope``):
      PAIE    — a closed period, a filed monthly return of that month or later, a filed CNSS quarter
                covering that day or later, or a VALIDE/PAYE slip of that period or later;
      FISCAL  — a closed period or a filed monthly return of that month or later;
      COMPTES — a closed period;
      AUCUN   — informative keys (due dates, alert delays…): never locked.
    Without ``cle`` every lock applies (the most conservative)."""
    from database import q
    scope = cat.lock_scope(cle) if cle else "PAIE"
    if scope == "AUCUN":
        return None
    d = _day(jour)
    per = f"{d.year:04d}-{d.month:02d}"
    try:
        r = q(db, "SELECT valeur FROM settings WHERE cle='periode_cloturee_au'", fetch_one=True)
        if r and r.get("valeur") and d <= _day(r["valeur"]):
            return f"période clôturée jusqu'au {_day(r['valeur']):%d/%m/%Y}"
    except Exception:
        pass
    if scope == "COMPTES":
        return None
    try:
        r = q(db, "SELECT periode FROM declarations_mensuelles WHERE periode >= %s ORDER BY periode LIMIT 1",
              (per,), fetch_one=True)
        if r:
            return f"déclaration mensuelle {r['periode']} déposée"
    except Exception:
        pass
    if scope == "FISCAL":
        return None
    try:
        r = q(db, """SELECT annee, trimestre FROM declarations_cnss WHERE statut='DEPOSEE'
                      AND (annee > %s OR (annee = %s AND trimestre >= %s)) ORDER BY annee, trimestre LIMIT 1""",
              (d.year, d.year, (d.month - 1) // 3 + 1), fetch_one=True)
        if r:
            return f"déclaration CNSS T{r['trimestre']} {r['annee']} déposée"
    except Exception:
        pass
    r = q(db, """SELECT periode, numero FROM salaires WHERE statut IN ('VALIDE','PAYE')
                   AND (periode >= %s OR date_reference_fiscale >= %s OR date_paiement >= %s)
                 ORDER BY periode LIMIT 1""", (per, d, d), fetch_one=True)
    if r:
        return f"fiche de paie {r.get('numero') or ''} ({r['periode']}) validée".replace("  ", " ")
    return None


def last_declared_day(db) -> Optional[date]:
    """Last day covered by a filed declaration (monthly return or CNSS quarter), or None."""
    from database import q
    last = None
    try:
        r = q(db, "SELECT MAX(periode) AS p FROM declarations_mensuelles", fetch_one=True)
        if r and r.get("p"):
            last = month_bounds(str(r["p"]).strip())[1]
    except Exception:
        pass
    try:
        r = q(db, """SELECT annee, trimestre FROM declarations_cnss WHERE statut='DEPOSEE'
                     ORDER BY annee DESC, trimestre DESC LIMIT 1""", fetch_one=True)
        if r:
            m = int(r["trimestre"]) * 3
            d = date(int(r["annee"]), m, monthrange(int(r["annee"]), m)[1])
            last = max(last, d) if last else d
    except Exception:
        pass
    return last
