"""
SOFEM — Déclaration mensuelle des impôts (monthly tax return, Tunisia)

For a month, everything the company files and pays by the due day of the following month
(parameter declaration_mensuelle_jour):

  TVA
    collectée   by rate (19 / 13 / 7 %), with the exempt, suspended and export sales,
                from ISSUED sales invoices (drafts and cancelled excluded) minus credit notes
    déductible  supplier invoices (VAT on the invoice, stamp excluded) minus supplier credit
                notes, expenses of deductible categories, fixed assets bought in the month.
                Goods received without an invoice are NOT deductible (no invoice, no
                deduction): they are listed apart as "factures non parvenues".
    − crédit de TVA of the previous month (from its filed return)
    − TVA retenue à la source by public customers (certificates received in the month)
    = TVA à payer, or a credit carried forward
  FODEC collected (1 % on manufactured goods sold)
  Droit de timbre (one per issued invoice)
  Retenues à la source made by SOFEM: suppliers by nature, IRPP + CSS on salaries
  TFP and FOPROLOS on the month's salaries
  TCL (0.2 % of the local sales TTC)

A return is "filed" (POST …/deposer): its figures are frozen in declarations_mensuelles and
its VAT credit is what the next month starts from. The live figures stay visible, with the
gap if documents of the month changed after filing.
"""
import csv
import io
import json
import logging
import re
from calendar import monthrange
from datetime import date
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from auth import get_current_user, require_roles_decorator
from database import atomic, exe, get_db, log_activity, q, serialize
from safe import swallow_audit

logger = logging.getLogger("sofem-tva")
router = APIRouter(prefix="/api/tva", tags=["tva"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]
CHIEF_ROLES = ["ADMIN", "MANAGER"]


def _serialize_list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


def _month_range(year: int, month: int):
    start = date(year, month, 1)
    end = date(year, month, monthrange(year, month)[1])  # last day inclusive
    return start.isoformat(), end.isoformat()


def _f(v) -> float:
    try:
        return round(float(v or 0), 3)
    except Exception:
        return 0.0


def _one(db, sql, params):
    try:
        return q(db, sql, params, fetch_one=True) or {}
    except Exception as e:
        logger.warning(f"tva query failed: {e}")
        try:
            db.rollback()
        except Exception:
            pass
        return {}


def _all(db, sql, params):
    try:
        return _serialize_list(q(db, sql, params))
    except Exception as e:
        logger.warning(f"tva query failed: {e}")
        try:
            db.rollback()
        except Exception:
            pass
        return []


def _prev(year, month):
    return (year - 1, 12) if month == 1 else (year, month - 1)


def _periode(year, month):
    return f"{year:04d}-{month:02d}"


# Issued sales invoices of the month (drafts, cancelled and opening balances excluded)
_FACT_EMISES = """f.statut NOT IN ('ANNULEE','BROUILLON') AND COALESCE(f.source,'OF') <> 'OUVERTURE'
                  AND f.date_facture BETWEEN %(start)s AND %(end)s"""


def _ventes_par_taux(db, p):
    """Sales by VAT rate and category, credit notes deducted. Invoices with lines are split
    per line; older invoices without lines use their header rate."""
    rows = _all(db, f"""
        WITH lignes AS (
            SELECT COALESCE(f.regime_tva, 'ASSUJETTI') AS regime, fl.taux_tva AS taux,
                   fl.montant_ht + fl.montant_fodec AS base, fl.montant_tva AS tva
            FROM factures f JOIN facture_lignes fl ON fl.facture_id = f.id
            WHERE {_FACT_EMISES}
            UNION ALL
            SELECT COALESCE(f.regime_tva, 'ASSUJETTI'), f.taux_tva, f.montant_ht + COALESCE(f.montant_fodec,0), f.montant_tva
            FROM factures f
            WHERE {_FACT_EMISES} AND NOT EXISTS (SELECT 1 FROM facture_lignes fl WHERE fl.facture_id = f.id)
            UNION ALL
            SELECT COALESCE(f.regime_tva, 'ASSUJETTI'), al.taux_tva, -(al.montant_ht + al.montant_fodec), -al.montant_tva
            FROM avoirs av JOIN avoir_lignes al ON al.avoir_id = av.id JOIN factures f ON f.id = av.facture_id
            WHERE av.statut = 'VALIDE' AND av.date_avoir BETWEEN %(start)s AND %(end)s
            UNION ALL
            SELECT COALESCE(f.regime_tva, 'ASSUJETTI'), f.taux_tva, -(av.montant_ht + av.montant_fodec), -av.montant_tva
            FROM avoirs av JOIN factures f ON f.id = av.facture_id
            WHERE av.statut = 'VALIDE' AND av.date_avoir BETWEEN %(start)s AND %(end)s
              AND NOT EXISTS (SELECT 1 FROM avoir_lignes al WHERE al.avoir_id = av.id)
        )
        SELECT CASE WHEN COALESCE(taux,0) > 0 THEN 'TAXABLE'
                    WHEN regime IN ('EXPORT','SUSPENSION','EXONERE') THEN regime ELSE 'EXONERE' END AS categorie,
               COALESCE(taux,0) AS taux, SUM(base) AS base, SUM(tva) AS tva
        FROM lignes GROUP BY 1, 2 ORDER BY 1 DESC, 2 DESC
    """, p)
    return [{"categorie": r["categorie"], "taux": _f(r["taux"]), "base": _f(r["base"]), "tva": _f(r["tva"])} for r in rows]


def compute(db, year: int, month: int, credit_anterieur: Optional[float] = None) -> dict:
    """The monthly return, from the documents of the month (never stored here)."""
    from routes.settings import get_all_settings
    from routes.ventes_stock import D
    cfg = get_all_settings(db)
    start, end = _month_range(year, month)
    p = {"start": start, "end": end, "per": _periode(year, month)}

    # ── Sales ───────────────────────────────────────────────────────
    par_taux = _ventes_par_taux(db, p)
    tva_collectee = _f(sum(r["tva"] for r in par_taux))
    base_ventes = _f(sum(r["base"] for r in par_taux))
    v = _one(db, f"""SELECT COUNT(*) AS nb, COALESCE(SUM(f.montant_fodec),0) AS fodec,
                            COALESCE(SUM(CASE WHEN f.timbre > 0 THEN 1 ELSE 0 END),0) AS nb_timbre,
                            COALESCE(SUM(f.timbre),0) AS timbre,
                            COALESCE(SUM(CASE WHEN COALESCE(f.regime_tva,'ASSUJETTI') <> 'EXPORT'
                                              THEN f.montant_ttc - f.timbre ELSE 0 END),0) AS ttc_local
                     FROM factures f WHERE {_FACT_EMISES}""", p)
    av = _one(db, """SELECT COALESCE(SUM(av.montant_fodec),0) AS fodec,
                            COALESCE(SUM(CASE WHEN COALESCE(f.regime_tva,'ASSUJETTI') <> 'EXPORT' THEN av.montant_ttc ELSE 0 END),0) AS ttc_local,
                            COUNT(*) AS nb
                     FROM avoirs av JOIN factures f ON f.id = av.facture_id
                     WHERE av.statut='VALIDE' AND av.date_avoir BETWEEN %(start)s AND %(end)s""", p)
    fodec = _f(D(v.get("fodec")) - D(av.get("fodec")))
    ca_local_ttc = _f(D(v.get("ttc_local")) - D(av.get("ttc_local")))

    # ── Purchases: deductible VAT ───────────────────────────────────
    fa = _one(db, """SELECT COUNT(*) AS nb, COALESCE(SUM(montant_ht),0) AS ht,
                            COALESCE(SUM(CASE WHEN COALESCE(source,'BC') = 'BR' THEN COALESCE(montant_tva,0)
                                              ELSE GREATEST(COALESCE(montant_ttc,0) - COALESCE(montant_ht,0) - COALESCE(timbre,0), 0) END),0) AS tva
                     FROM factures_achat
                     WHERE COALESCE(statut,'') NOT IN ('ANNULEE','ANNULE') AND date_facture BETWEEN %(start)s AND %(end)s""", p)
    avf = _one(db, """SELECT COUNT(*) AS nb, COALESCE(SUM(montant_ht),0) AS ht, COALESCE(SUM(montant_tva),0) AS tva
                      FROM avoirs_fournisseurs WHERE statut='VALIDE' AND date_avoir BETWEEN %(start)s AND %(end)s""", p)
    chg = _one(db, """SELECT COUNT(*) AS nb, COALESCE(SUM(c.montant_ht),0) AS ht, COALESCE(SUM(c.montant_tva),0) AS tva
                      FROM charges c JOIN categories_charges k ON k.id = c.categorie_id
                      WHERE c.statut IN ('APPROUVEE','PAYEE') AND k.tva_deductible AND c.montant_tva > 0
                        AND c.date_charge BETWEEN %(start)s AND %(end)s""", p)
    immo = _one(db, """SELECT COUNT(*) AS nb, COALESCE(SUM(valeur_ht),0) AS ht, COALESCE(SUM(montant_tva),0) AS tva
                       FROM immobilisations WHERE statut <> 'ANNULEE' AND tva_deductible AND fa_id IS NULL
                         AND date_acquisition BETWEEN %(start)s AND %(end)s""", p)
    deductible_biens = _f(D(fa.get("tva")) - D(avf.get("tva")) + D(chg.get("tva")))
    deductible_immo = _f(immo.get("tva"))
    tva_deductible = _f(deductible_biens + deductible_immo)
    base_achats = _f(D(fa.get("ht")) - D(avf.get("ht")) + D(chg.get("ht")) + D(immo.get("ht")))

    # Received, not invoiced: information only (no deduction without an invoice)
    rec = _one(db, """SELECT COUNT(*) AS nb, COALESCE(SUM(br_ht),0) AS ht FROM (
                          SELECT br.id, (SELECT COALESCE(SUM(COALESCE(brl.quantite_recue,0) *
                                         COALESCE(brl.prix_unitaire_snapshot, brl.prix_unitaire, 0)),0)
                                         FROM br_lignes brl WHERE brl.br_id = br.id) AS br_ht
                          FROM bons_reception br
                          WHERE br.date_reception BETWEEN %(start)s AND %(end)s AND br.fa_id IS NULL
                            AND NOT EXISTS (SELECT 1 FROM factures_achat x WHERE x.bc_id = br.bc_id
                                            AND COALESCE(x.statut,'') NOT IN ('ANNULEE','ANNULE'))) z
                      WHERE br_ht > 0""", p)

    # ── Credit of the previous month and VAT withheld by customers ──
    py, pm = _prev(year, month)
    prev = _one(db, "SELECT credit_a_reporter FROM declarations_mensuelles WHERE periode=%s AND statut='DEPOSEE'",
                (_periode(py, pm),))
    if credit_anterieur is not None:
        credit_ant, credit_src = _f(credit_anterieur), "SAISI"
    elif prev:
        credit_ant, credit_src = _f(prev.get("credit_a_reporter")), "DECLARATION"
    else:
        credit_ant, credit_src = 0.0, "AUCUNE"
    ras_tva = _one(db, """SELECT COUNT(*) AS nb, COALESCE(SUM(montant_tva_retenue),0) AS m FROM retenues_clients
                          WHERE statut='RECU' AND montant_tva_retenue > 0
                            AND date_certificat BETWEEN %(start)s AND %(end)s""", p)
    tva_retenue_subie = _f(ras_tva.get("m"))

    tva_brute = _f(tva_collectee - tva_deductible)
    solde = _f(tva_brute - credit_ant - tva_retenue_subie)
    tva_a_payer = solde if solde > 0 else 0.0
    credit_a_reporter = _f(-solde) if solde < 0 else 0.0

    # ── Withholding made by SOFEM ───────────────────────────────────
    from fiscal import NATURES_RETENUE
    ras_f = _all(db, """SELECT COALESCE(l.nature_retenue, f.nature_retenue, 'ACHATS') AS nature, COUNT(*) AS nb,
                               COALESCE(SUM(l.base),0) AS base, COALESCE(SUM(l.montant),0) AS montant
                        FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
                        LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
                        WHERE l.methode='RETENUE' AND p.statut='VALIDE' AND p.date_paiement BETWEEN %(start)s AND %(end)s
                        GROUP BY 1
                        UNION ALL
                        SELECT c.retenue_nature, COUNT(*), COALESCE(SUM(c.retenue_base),0), COALESCE(SUM(c.retenue_montant),0)
                        FROM charges c
                        WHERE c.statut='PAYEE' AND c.retenue_montant > 0 AND c.date_paiement BETWEEN %(start)s AND %(end)s
                        GROUP BY 1""", p)
    merged = {}
    for r in ras_f:   # supplier payments and paid expenses, one row per nature
        m = merged.setdefault(r["nature"], {"nature": r["nature"], "nb": 0, "base": Decimal(0), "montant": Decimal(0)})
        m["nb"] += int(r["nb"] or 0); m["base"] += D(r["base"]); m["montant"] += D(r["montant"])
    ras_f = [merged[k] for k in sorted(merged)]
    ras_fournisseurs = [{"nature": r["nature"], "libelle": NATURES_RETENUE.get(r["nature"], (r["nature"],))[0],
                         "nb": int(r["nb"] or 0), "base": _f(r["base"]), "montant": _f(r["montant"])} for r in ras_f]
    # Payroll withholdings and taxes are declared in the month the salaries are PAID (review R0.2, spec
    # P4.2): IRPP and CSS are withheld, and TFP/FOPROLOS due, on salaries paid in the month.
    paie = _one(db, """SELECT COUNT(*) AS nb, COALESCE(SUM(brut),0) AS brut, COALESCE(SUM(COALESCE(base_tfp, brut)),0) AS base_tfp,
                              COALESCE(SUM(irpp),0) AS irpp, COALESCE(SUM(css),0) AS css, COALESCE(SUM(tfp),0) AS tfp,
                              COALESCE(SUM(foprolos),0) AS foprolos
                       FROM salaires WHERE statut = 'PAYE' AND date_paiement BETWEEN %(start)s AND %(end)s""", p)
    non_payes = _one(db, """SELECT COUNT(*) AS nb, COALESCE(SUM(brut),0) AS brut, COALESCE(SUM(irpp),0) AS irpp,
                                   COALESCE(SUM(css),0) AS css
                            FROM salaires WHERE statut = 'VALIDE' AND periode <= %(per)s""", p)
    irpp_sal, css_sal = _f(paie.get("irpp")), _f(paie.get("css"))
    tfp, foprolos = _f(paie.get("tfp")), _f(paie.get("foprolos"))
    tcl = _f(max(D(ca_local_ttc), Decimal(0)) * D(cfg.get("tcl_taux", "0.2"), "0.2") / 100)
    timbre = _f(v.get("timbre"))

    lignes = [
        {"code": "TVA", "libelle": "TVA à payer", "montant": tva_a_payer},
        {"code": "FODEC", "libelle": "FODEC (1 % des ventes de produits fabriqués)", "montant": fodec},
        {"code": "TIMBRE", "libelle": f"Droit de timbre ({int(v.get('nb_timbre') or 0)} facture(s))", "montant": timbre},
        {"code": "RS_FOURNISSEURS", "libelle": "Retenues à la source sur fournisseurs",
         "montant": _f(sum(r["montant"] for r in ras_fournisseurs))},
        {"code": "RS_SALAIRES", "libelle": "Retenues sur salaires (IRPP) — salaires payés dans le mois", "montant": irpp_sal},
        {"code": "CSS_SALAIRES", "libelle": "Contribution sociale de solidarité retenue sur salaires", "montant": css_sal},
        {"code": "TFP", "libelle": "Taxe de formation professionnelle", "montant": tfp},
        {"code": "FOPROLOS", "libelle": "FOPROLOS", "montant": foprolos},
        {"code": "TCL", "libelle": "TCL (taxe sur les établissements)", "montant": tcl},
    ]
    total = _f(sum(l["montant"] for l in lignes))

    # ── Detail lines for drill-down ─────────────────────────────────
    detail_ventes = _all(db, f"""
        SELECT f.numero, f.date_facture, COALESCE(c.nom, f.client_nom, 'Inconnu') AS tiers,
               f.montant_ht, f.montant_fodec, f.montant_tva, f.montant_ttc, COALESCE(f.regime_tva,'ASSUJETTI') AS regime
        FROM factures f LEFT JOIN clients c ON c.id = f.client_id WHERE {_FACT_EMISES}
        UNION ALL
        SELECT av.numero, av.date_avoir, COALESCE(c.nom, 'Inconnu') || ' (avoir)', -av.montant_ht, -av.montant_fodec,
               -av.montant_tva, -av.montant_ttc, COALESCE(f.regime_tva,'ASSUJETTI')
        FROM avoirs av JOIN factures f ON f.id = av.facture_id LEFT JOIN clients c ON c.id = av.client_id
        WHERE av.statut = 'VALIDE' AND av.date_avoir BETWEEN %(start)s AND %(end)s
        ORDER BY 2, 1""", p)
    detail_achats = _all(db, """
        SELECT fa.numero, fa.date_facture, COALESCE(f.nom, fa.fournisseur, '—') AS tiers, fa.montant_ht,
               CASE WHEN COALESCE(fa.source,'BC') = 'BR' THEN COALESCE(fa.montant_tva,0)
                    ELSE GREATEST(COALESCE(fa.montant_ttc,0) - COALESCE(fa.montant_ht,0) - COALESCE(fa.timbre,0), 0) END AS montant_tva,
               fa.montant_ttc, 'FACTURE' AS source
        FROM factures_achat fa LEFT JOIN fournisseurs f ON f.id = fa.fournisseur_id
        WHERE COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE') AND fa.date_facture BETWEEN %(start)s AND %(end)s
        UNION ALL
        SELECT a.numero, a.date_avoir, COALESCE(f.nom, '—') || ' (avoir)', -a.montant_ht, -a.montant_tva, -a.montant_ttc, 'AVOIR'
        FROM avoirs_fournisseurs a LEFT JOIN fournisseurs f ON f.id = a.fournisseur_id
        WHERE a.statut = 'VALIDE' AND a.date_avoir BETWEEN %(start)s AND %(end)s
        UNION ALL
        SELECT c.numero, c.date_charge, COALESCE(c.fournisseur_nom, k.nom) || ' (charge)', c.montant_ht, c.montant_tva,
               c.montant_ttc, 'CHARGE'
        FROM charges c JOIN categories_charges k ON k.id = c.categorie_id
        WHERE c.statut IN ('APPROUVEE','PAYEE') AND k.tva_deductible AND c.montant_tva > 0
          AND c.date_charge BETWEEN %(start)s AND %(end)s
        ORDER BY 2, 1""", p)
    detail_achats += _all(db, """
        SELECT i.code AS numero, i.date_acquisition AS date_facture, i.designation || ' (immobilisation)' AS tiers,
               i.valeur_ht AS montant_ht, i.montant_tva, i.valeur_ht + i.montant_tva AS montant_ttc, 'IMMOBILISATION' AS source
        FROM immobilisations i WHERE i.statut <> 'ANNULEE' AND i.tva_deductible
          AND i.date_acquisition BETWEEN %(start)s AND %(end)s ORDER BY i.date_acquisition""", p)
    non_parvenues = _all(db, """
        SELECT br.numero, br.date_reception, bc.fournisseur AS tiers, v.br_ht AS montant_ht
        FROM bons_reception br JOIN bons_commande bc ON bc.id = br.bc_id
        JOIN LATERAL (SELECT COALESCE(SUM(COALESCE(brl.quantite_recue,0) *
                             COALESCE(brl.prix_unitaire_snapshot, brl.prix_unitaire, 0)),0) AS br_ht
                      FROM br_lignes brl WHERE brl.br_id = br.id) v ON TRUE
        WHERE br.date_reception BETWEEN %(start)s AND %(end)s AND v.br_ht > 0 AND br.fa_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM factures_achat fa WHERE fa.bc_id = br.bc_id AND COALESCE(fa.statut,'') NOT IN ('ANNULEE','ANNULE'))
        ORDER BY br.date_reception, br.id""", p)

    return {
        "periode": {"year": year, "month": month, "start": start, "end": end},
        # Summary (names kept for the closing and older screens)
        "ventes": {"base_ht": base_ventes, "tva": tva_collectee, "nb": int(v.get("nb") or 0), "nb_avoirs": int(av.get("nb") or 0)},
        "achats": {"base_ht": base_achats, "tva": tva_deductible,
                   "nb": int(fa.get("nb") or 0) + int(chg.get("nb") or 0) + int(immo.get("nb") or 0)},
        "tva_collectee": tva_collectee,
        "tva_deductible": tva_deductible,
        "tva_deductible_biens_services": deductible_biens,
        "tva_deductible_immobilisations": deductible_immo,
        "tva_due": tva_brute,
        "credit_anterieur": credit_ant,
        "credit_anterieur_source": credit_src,
        "tva_retenue_source_subie": tva_retenue_subie,
        "tva_a_payer": tva_a_payer,
        "credit_reportable": credit_a_reporter,
        "ventes_par_taux": par_taux,
        "fodec": fodec,
        "droit_timbre": {"nb": int(v.get("nb_timbre") or 0), "montant": timbre},
        "retenues_fournisseurs": ras_fournisseurs,
        "salaires": {"nb": int(paie.get("nb") or 0), "brut": _f(paie.get("brut")), "base_tfp": _f(paie.get("base_tfp")),
                     "irpp": irpp_sal, "css": css_sal, "tfp": tfp, "foprolos": foprolos, "critere": "date_paiement"},
        # informative: validated slips not paid yet (nothing withheld, nothing declared)
        "salaires_valides_non_payes": {"nb": int(non_payes.get("nb") or 0), "brut": _f(non_payes.get("brut")),
                                       "irpp": _f(non_payes.get("irpp")), "css": _f(non_payes.get("css"))},
        "tcl": {"base_ttc": ca_local_ttc, "taux": _f(cfg.get("tcl_taux", 0.2)), "montant": tcl},
        "lignes": lignes,
        "total_a_payer": total,
        "receptions_non_facturees": {"nb": int(rec.get("nb") or 0), "base_ht": _f(rec.get("ht"))},
        "detail_ventes": detail_ventes,
        "detail_achats": detail_achats,
        "detail_non_parvenues": non_parvenues,
    }


def _depot(db, periode):
    return q(db, "SELECT * FROM declarations_mensuelles WHERE periode=%s", (periode,), fetch_one=True)


def paiement_fiscal(db, code, periode):
    """The payment recorded for a return, or None. A movement reversed in Comptes is not a payment any more."""
    return serialize(q(db, """
        SELECT m.id, m.date_mvt, m.montant, m.reference, c.nom AS compte
        FROM paiements_fiscaux p JOIN mouvements_tresorerie m ON m.id = p.mouvement_id
        LEFT JOIN comptes_tresorerie c ON c.id = m.compte_id
        WHERE p.code=%s AND p.periode=%s
          AND NOT EXISTS (SELECT 1 FROM mouvements_tresorerie x WHERE x.contrepasse_de = m.id)
        ORDER BY p.id DESC LIMIT 1""", (code, periode), fetch_one=True))


class PaiementFiscal(BaseModel):
    code: str                                # DECLARATION | CNSS
    periode: str                             # 2026-11 | 2026-T4
    compte_id: int
    montant: Optional[float] = None          # default: the amount due (a late payment may add penalties)
    date_paiement: Optional[date] = None
    reference: Optional[str] = None


@router.post("/paiements", status_code=201, dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
@atomic
def payer_declaration(data: PaiementFiscal, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Record that a filed monthly return, or a CNSS quarter, was paid: one bank movement, once per period."""
    from routes.tresorerie_comptes import MouvementIn, check_not_future, create_mouvement
    code, per = data.code.upper(), data.periode.upper()
    q(db, "SELECT pg_advisory_xact_lock(hashtext(%s))", (f"paiement_fiscal:{code}:{per}",), fetch_one=True)
    if code == "DECLARATION" and re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", per):
        d = _depot(db, per)
        if not d:
            raise HTTPException(409, "Déposez d'abord la déclaration de ce mois")
        du, lib, cat, tiers = float(d.get("total_a_payer") or 0), f"Déclaration mensuelle {per[5:]}/{per[:4]}", "IMPOTS", "Recette des finances"
    elif code == "CNSS" and re.fullmatch(r"\d{4}-T[1-4]", per):
        from routes.paie import _cnss_declaration
        du = float(_cnss_declaration(db, int(per[:4]), int(per[-1]))["totaux"]["cotisations"])
        lib, cat, tiers = f"CNSS trimestre {per[-1]}/{per[:4]}", "CNSS", "CNSS"
    else:
        raise HTTPException(400, "Période au format AAAA-MM (déclaration) ou AAAA-T1 à T4 (CNSS)")
    deja = paiement_fiscal(db, code, per)
    if deja:
        raise HTTPException(409, f"Déjà payé le {date.fromisoformat(str(deja['date_mvt'])[:10]):%d/%m/%Y}")
    montant = round(data.montant if data.montant is not None else du, 3)
    if montant <= 0:
        raise HTTPException(400, "Rien à payer pour cette période")
    jour = data.date_paiement or date.today()
    check_not_future(jour, "Le paiement")
    m = create_mouvement(MouvementIn(compte_id=data.compte_id, date_mvt=jour, sens="SORTIE", montant=montant, categorie=cat, libelle=lib,
                                     tiers=tiers, reference=(data.reference or "").strip() or None), request, user, db)
    exe(db, "INSERT INTO paiements_fiscaux (code, periode, mouvement_id, created_by) VALUES (%s,%s,%s,%s)", (code, per, m["id"], user.get("id")))
    return paiement_fiscal(db, code, per)


@router.get("/declaration", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def tva_declaration(year: int = None, month: int = None, db=Depends(get_db)):
    """The return of a month: live figures, and the filed figures when it was filed."""
    today = date.today()
    year = year or today.year
    month = month or today.month
    if not 1 <= int(month) <= 12:
        raise HTTPException(400, "Mois invalide")
    out = compute(db, year, month)
    d = None
    try:
        d = _depot(db, _periode(year, month))
    except Exception as e:
        logger.warning(f"declarations_mensuelles: {e}")
        try:
            db.rollback()
        except Exception:
            pass
    if d:
        snap = d.get("donnees") or {}
        if isinstance(snap, str):
            snap = json.loads(snap)
        # the filed credit is the one used: recompute the live figures from it
        out = compute(db, year, month, credit_anterieur=snap.get("credit_anterieur"))
        out["depot"] = serialize({k: d.get(k) for k in ("periode", "statut", "date_depot", "reference", "total_a_payer",
                                                         "credit_a_reporter", "created_at")})
        ecart = round(float(out["total_a_payer"]) - float(d.get("total_a_payer") or 0), 3)
        out["depot"]["ecart_total"] = ecart
        out["depot"]["ecart_credit"] = round(float(out["credit_reportable"]) - float(d.get("credit_a_reporter") or 0), 3)
    else:
        out["depot"] = None
    out["paiement"] = paiement_fiscal(db, "DECLARATION", _periode(year, month))
    return out


class Depot(BaseModel):
    reference: Optional[str] = None          # n° de quittance / de dépôt
    date_depot: Optional[date] = None
    credit_anterieur: Optional[float] = None  # override (first month in the app, or correction)


@router.post("/declaration/{periode}/deposer", dependencies=[Depends(require_roles_decorator(CHIEF_ROLES))])
def deposer(periode: str, data: Depot, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """File the return of a month: its figures are frozen and its VAT credit carries forward."""
    try:
        year, month = (int(x) for x in periode.split("-"))
        assert 1 <= month <= 12
    except Exception:
        raise HTTPException(400, "Période au format AAAA-MM")
    if _depot(db, periode):
        raise HTTPException(409, "Déclaration déjà déposée : annulez le dépôt pour la refaire")
    py, pm = _prev(year, month)
    prev_filed = _depot(db, _periode(py, pm))
    has_older = q(db, "SELECT 1 FROM declarations_mensuelles WHERE periode < %s LIMIT 1", (periode,), fetch_one=True)
    if has_older and not prev_filed:
        raise HTTPException(409, f"Déposez d'abord la déclaration de {_periode(py, pm)} (le crédit de TVA se reporte de mois en mois)")
    out = compute(db, year, month, credit_anterieur=data.credit_anterieur)
    snap = {k: out[k] for k in ("tva_collectee", "tva_deductible", "tva_deductible_biens_services", "tva_deductible_immobilisations",
                                "tva_due", "credit_anterieur", "tva_retenue_source_subie", "tva_a_payer", "credit_reportable",
                                "ventes_par_taux", "fodec", "droit_timbre", "retenues_fournisseurs", "salaires", "tcl", "lignes",
                                "total_a_payer")}
    exe(db, """INSERT INTO declarations_mensuelles (periode, statut, date_depot, reference, total_a_payer, credit_a_reporter,
                                                    donnees, created_by)
               VALUES (%s,'DEPOSEE',%s,%s,%s,%s,%s::jsonb,%s)""",
        (periode, data.date_depot or date.today(), (data.reference or "").strip() or None, out["total_a_payer"],
         out["credit_reportable"], json.dumps(snap, default=str), user.get("id")))
    try:
        log_activity(db, action="DECLARATION_DEPOSEE", entity_type="DECLARATION", entity_id=None, entity_numero=periode,
                     user_id=user.get("id"), user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                     user_role=user.get("role"), ip_address=request.client.host if request.client else None,
                     changes_summary=f"Déclaration {periode} déposée — {out['total_a_payer']:.3f} TND, crédit reporté "
                                     f"{out['credit_reportable']:.3f}")
    except Exception:
        swallow_audit()
    try:  # R1.3: the livre de paie of the month is archived at the filing when the month has no open slip left
        from routes.paie_documents import archive_livre_if_due
        archive_livre_if_due(db, periode, "DECLARATION", user.get("id"))
    except Exception as e:
        logger.warning(f"archive du livre de paie {periode}: {e}")
    return tva_declaration(year=year, month=month, db=db)


class Annulation(BaseModel):
    motif: str


@router.post("/declaration/{periode}/annuler-depot", dependencies=[Depends(require_roles_decorator(["ADMIN"]))])
def annuler_depot(periode: str, data: Annulation, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """Undo the filing of the LAST filed month (e.g. to file a corrected return)."""
    if len((data.motif or "").strip()) < 3:
        raise HTTPException(400, "Motif obligatoire")
    if not _depot(db, periode):
        raise HTTPException(404, "Aucun dépôt pour ce mois")
    if q(db, "SELECT 1 FROM declarations_mensuelles WHERE periode > %s LIMIT 1", (periode,), fetch_one=True):
        raise HTTPException(409, "Un mois suivant est déjà déposé : annulez d'abord le plus récent")
    exe(db, "DELETE FROM declarations_mensuelles WHERE periode=%s", (periode,))
    try:
        from routes.paie_documents import drop_livre_archive
        drop_livre_archive(db, periode, "DECLARATION")
    except Exception as e:
        logger.warning(f"archive du livre de paie {periode}: {e}")
    try:
        log_activity(db, action="DECLARATION_DEPOT_ANNULE", entity_type="DECLARATION", entity_id=None, entity_numero=periode,
                     user_id=user.get("id"), user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                     user_role=user.get("role"), ip_address=request.client.host if request.client else None,
                     changes_summary=f"Dépôt de la déclaration {periode} annulé : {data.motif.strip()}")
    except Exception:
        swallow_audit()
    return {"ok": True}


@router.get("/declarations", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def list_declarations(db=Depends(get_db)):
    return _serialize_list(q(db, """SELECT periode, statut, date_depot, reference, total_a_payer, credit_a_reporter, created_at
                                    FROM declarations_mensuelles ORDER BY periode DESC"""))


@router.get("/declaration/{periode}/export.csv", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def export_csv(periode: str, db=Depends(get_db)):
    try:
        year, month = (int(x) for x in periode.split("-"))
    except Exception:
        raise HTTPException(400, "Période au format AAAA-MM")
    d = tva_declaration(year=year, month=month, db=db)
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow(["Déclaration mensuelle", periode])
    w.writerow([])
    w.writerow(["TVA collectée par taux", "Catégorie", "Taux %", "Base", "TVA"])
    for r in d["ventes_par_taux"]:
        w.writerow(["", r["categorie"], f"{r['taux']:g}", f"{r['base']:.3f}", f"{r['tva']:.3f}"])
    w.writerow(["TVA collectée", "", "", "", f"{d['tva_collectee']:.3f}"])
    w.writerow(["TVA déductible — biens et services", "", "", "", f"{d['tva_deductible_biens_services']:.3f}"])
    w.writerow(["TVA déductible — immobilisations", "", "", "", f"{d['tva_deductible_immobilisations']:.3f}"])
    w.writerow(["Crédit de TVA du mois précédent", "", "", "", f"{d['credit_anterieur']:.3f}"])
    w.writerow(["TVA retenue à la source (clients publics)", "", "", "", f"{d['tva_retenue_source_subie']:.3f}"])
    w.writerow(["Crédit de TVA à reporter", "", "", "", f"{d['credit_reportable']:.3f}"])
    w.writerow([])
    w.writerow(["Impôt / taxe", "Montant"])
    for l in d["lignes"]:
        w.writerow([l["libelle"], f"{l['montant']:.3f}"])
    w.writerow(["TOTAL À PAYER", f"{d['total_a_payer']:.3f}"])
    w.writerow([])
    w.writerow(["Retenues fournisseurs par nature", "Nombre", "Base", "Retenue"])
    for r in d["retenues_fournisseurs"]:
        w.writerow([r["libelle"], r["nb"], f"{r['base']:.3f}", f"{r['montant']:.3f}"])
    data = buf.getvalue().encode("utf-8-sig")
    return StreamingResponse(io.BytesIO(data), media_type="text/csv; charset=utf-8",
                             headers={"Content-Disposition": f'attachment; filename="declaration-{periode}.csv"'})


def _parse_periode(periode: str):
    try:
        year, month = (int(x) for x in periode.split("-"))
        assert 1 <= month <= 12
        return year, month
    except Exception:
        raise HTTPException(400, "Période au format AAAA-MM")


def tej_rows(db, year: int, month: int):
    """Withholding SOFEM made on supplier payments in the month, with what TEJ needs."""
    return serialize(q(db, """
        SELECT l.id, l.numero_certificat, l.montant, l.taux, l.base, p.date_paiement,
               COALESCE(l.nature_retenue, f.nature_retenue, 'ACHATS') AS nature,
               fa.montant_ht, fa.montant_tva, fa.date_facture,
               (SELECT fl.taux_tva FROM fa_lignes fl WHERE fl.fa_id = fa.id AND fl.taux_tva IS NOT NULL
                ORDER BY fl.montant DESC NULLS LAST LIMIT 1) AS taux_tva_fa,
               f.nom AS fournisseur_nom, f.matricule_fiscal, NULL::text AS pays, f.adresse, f.ville, f.email, f.telephone
        FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
        LEFT JOIN factures_achat fa ON fa.id = l.fa_id LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
        WHERE l.methode = 'RETENUE' AND p.statut = 'VALIDE'
          AND EXTRACT(YEAR FROM p.date_paiement) = %s AND EXTRACT(MONTH FROM p.date_paiement) = %s
        UNION ALL
        -- withholding made when paying an expense (fees, rents, services)
        SELECT -c.id, c.retenue_certificat, c.retenue_montant, c.retenue_taux, c.retenue_base, c.date_paiement,
               c.retenue_nature, c.montant_ht, c.montant_tva, c.date_charge, c.taux_tva,
               COALESCE(f.nom, c.fournisseur_nom), f.matricule_fiscal, NULL::text, f.adresse, f.ville, f.email, f.telephone
        FROM charges c LEFT JOIN fournisseurs f ON f.id = c.fournisseur_id
        WHERE c.statut = 'PAYEE' AND c.retenue_montant > 0
          AND EXTRACT(YEAR FROM c.date_paiement) = %s AND EXTRACT(MONTH FROM c.date_paiement) = %s
        ORDER BY 6, 1""", (year, month, year, month))) or []


@router.get("/declaration/{periode}/tej", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def tej_status(periode: str, db=Depends(get_db)):
    """Can the TEJ file of the month be built? {nb, total_rs, problemes}."""
    from efacture.tej import check
    from routes.settings import get_all_settings
    year, month = _parse_periode(periode)
    rows = tej_rows(db, year, month)
    return {"nb": len(rows), "total_rs": round(sum(float(r["montant"] or 0) for r in rows), 3),
            "problemes": check(rows, get_all_settings(db))}


@router.get("/declaration/{periode}/tej.xml", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def tej_xml(periode: str, request: Request, user=Depends(get_current_user), db=Depends(get_db)):
    """The month's withholding certificates as the XML file imported on the TEJ platform."""
    from efacture.tej import build, check
    from routes.settings import get_all_settings
    year, month = _parse_periode(periode)
    cfg = get_all_settings(db)
    rows = tej_rows(db, year, month)
    if not rows:
        raise HTTPException(404, "Aucune retenue à la source sur les paiements fournisseurs de ce mois")
    problems = check(rows, cfg)
    if problems:
        raise HTTPException(400, "Fichier TEJ impossible : " + " ; ".join(problems[:8])
                            + (f" (et {len(problems) - 8} autre(s))" if len(problems) > 8 else ""))
    data, name = build(year, month, rows, cfg)
    log_activity(db, action="EXPORT", entity_type="DECLARATION", entity_numero=f"TEJ {periode}",
                 user_id=user.get("id"), user_nom=f"{user.get('prenom', '')} {user.get('nom', '')}".strip(),
                 ip_address=request.client.host if request.client else None,
                 changes_summary=f"Fichier TEJ {periode} : {len(rows)} certificat(s)")
    return StreamingResponse(io.BytesIO(data), media_type="application/xml",
                             headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ════════════════════════════════════════════════════════════════
#  Fiscal calendar (dashboard)
# ════════════════════════════════════════════════════════════════

def echeances_config(store) -> dict:
    """Due dates of the declarations (Finance › Paramètres financiers, spec C.8). Each deadline is read
    on the day it applies to (review R0.5), so a dated change never moves a past deadline:
    the monthly return of month M on the last day of M (20th for e-filers, the
    ``declaration_mensuelle_jour_non_teledeclarant`` day otherwise), the CNSS of a quarter on the
    quarter's last day, the employer and corporate-tax returns of year N−1 on 31/12/N−1, the
    instalments of year N on 01/01/N."""
    from payroll.params import jj_mm, month_bounds

    def _int(k, jour):
        v = store.get(k, jour)
        return min(max(int(v), 1), 28)

    def mensuelle(y, m):
        fin = month_bounds(f"{y:04d}-{m:02d}")[1]
        tele = store.get("teledeclaration_adherent", fin)
        return _int("declaration_mensuelle_jour" if tele is None or bool(tele) else
                    "declaration_mensuelle_jour_non_teledeclarant", fin)

    def cnss(qy, qn):
        m = qn * 3
        return _int("cnss_echeance_jour", month_bounds(f"{qy:04d}-{m:02d}")[1])

    def acomptes(yr):
        jour = date(yr, 1, 1)
        return [d for d in (jj_mm(a, yr) for a in (store.get("is_acomptes_dates", jour) or [])) if d]

    return {"mensuelle": mensuelle, "cnss": cnss,
            "employeur": lambda yr: jj_mm(store.raw("declaration_employeur_date", date(yr - 1, 12, 31)), yr),
            "is": lambda yr: jj_mm(store.raw("is_declaration_date", date(yr - 1, 12, 31)), yr),
            "acomptes": acomptes}


def _next_month(year, month):
    return (year + 1, 1) if month == 12 else (year, month + 1)


@router.get("/calendrier", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def calendrier(jours: int = 75, aujourdhui: Optional[date] = None, db=Depends(get_db)):
    """Tax deadlines of a company (personne morale) around today: the monthly return of each
    month (VAT, withholding, TFP/FOPROLOS, TCL, stamp), the quarterly CNSS, the corporate-tax
    instalments and return and the employer's annual return. Every due day is a financial parameter
    (section "Échéances déclaratives"). A monthly return not filed stays listed, late, until it is."""
    from payroll.params import ParamStore
    today = aujourdhui or date.today()
    ech = echeances_config(ParamStore.load(db))
    horizon = date.fromordinal(today.toordinal() + max(1, min(jours, 366)))
    since = date.fromordinal(today.toordinal() - 31)
    items = []
    filed = {r["periode"]: r for r in _all(db, "SELECT periode, statut, date_depot, total_a_payer FROM declarations_mensuelles", {})}
    # Monthly returns: the last 6 months still unfiled, and the ones falling due in the horizon.
    # Months before the company's first activity in the application are not "late".
    first = _one(db, """SELECT LEAST(
                            (SELECT MIN(date_facture) FROM factures WHERE statut NOT IN ('BROUILLON','ANNULEE')
                                AND COALESCE(source,'OF') <> 'OUVERTURE'),
                            (SELECT MIN(date_facture) FROM factures_achat WHERE COALESCE(statut,'') NOT IN ('ANNULEE','ANNULE')),
                            (SELECT MIN(TO_DATE(periode || '-01', 'YYYY-MM-DD')) FROM salaires WHERE statut IN ('VALIDE','PAYE')),
                            (SELECT MIN(TO_DATE(periode || '-01', 'YYYY-MM-DD')) FROM declarations_mensuelles)) AS d""", {})
    debut = first.get("d")
    debut = date.fromisoformat(str(debut)[:10]) if debut else None
    y, m = today.year, today.month
    for _ in range(7):
        y, m = _prev(y, m)
    for _ in range(9):
        ny, nm = _next_month(y, m)
        due = date(ny, nm, ech["mensuelle"](y, m))
        per = _periode(y, m)
        f = filed.get(per)
        month_over = date(y, m, monthrange(y, m)[1]) < today
        active = debut is not None and date(y, m, monthrange(y, m)[1]) >= debut
        if due <= horizon and (since <= due or (not f and month_over and active)) and (active or due >= today):
            item = {"date": str(due), "code": "DECLARATION_MENSUELLE", "periode": per,
                    "libelle": f"Déclaration mensuelle {m:02d}/{y} (TVA, retenues, TFP, FOPROLOS, TCL, timbre)",
                    "lien": "/finance/vat"}
            if f:
                item.update(statut="FAITE", montant=_f(f.get("total_a_payer")), date_depot=str(f.get("date_depot")),
                            paye=_f(f.get("total_a_payer")) <= 0 or bool(paiement_fiscal(db, "DECLARATION", per)))
            else:
                item["statut"] = "EN_RETARD" if due < today else "A_VENIR"
                if month_over or (y, m) == (today.year, today.month):
                    try:
                        item["montant"] = compute(db, y, m)["total_a_payer"]
                        item["estime"] = (y, m) == (today.year, today.month)
                    except Exception:
                        logger.exception("calendar: return of %s", per)
            items.append(item)
        y, m = ny, nm
    # Quarterly CNSS, corporate tax, employer return
    for yr in (today.year - 1, today.year, today.year + 1):
        for qn, (dm, months) in enumerate(((1, (10, 11, 12)), (4, (1, 2, 3)), (7, (4, 5, 6)), (10, (7, 8, 9)))):
            qy = yr - 1 if dm == 1 else yr
            due = date(yr, dm, ech["cnss"](qy, months[-1] // 3))
            if not (since <= due <= horizon):
                continue
            pers = [_periode(qy, mm) for mm in months]
            c = _one(db, """SELECT COALESCE(SUM(cnss_salarie + cnss_patronal + COALESCE(accident_travail,0)),0) AS m
                            FROM salaires WHERE periode = ANY(%s) AND statut IN ('VALIDE','PAYE')""", (pers,))
            items.append({"date": str(due), "code": "CNSS", "libelle": f"CNSS — déclaration et paiement du trimestre {months[0]:02d}-{months[-1]:02d}/{qy}",
                          "montant": _f(c.get("m")), "statut": "FAITE" if paiement_fiscal(db, "CNSS", f"{qy}-T{months[-1] // 3}") else "A_VENIR" if due >= today else "PASSEE",
                          "lien": "/finance/payroll?tab=cnss"})
        ordinal = ("1er", "2e", "3e", "4e", "5e", "6e")
        fixed = [(ech["employeur"](yr), "DECLARATION_EMPLOYEUR", f"Déclaration annuelle de l'employeur {yr - 1}"),
                 (ech["is"](yr), "IS_ANNUEL", f"Déclaration de l'impôt sur les sociétés {yr - 1}")]
        fixed += [(d, "ACOMPTE_IS", f"{ordinal[min(i, 5)]} acompte provisionnel IS {yr}") for i, d in enumerate(ech["acomptes"](yr))]
        for due, code, lib in [x for x in fixed if x[0]]:
            if since <= due <= horizon:
                items.append({"date": str(due), "code": code, "libelle": lib, "statut": "A_VENIR" if due >= today else "PASSEE"})
    items.sort(key=lambda x: (x["date"], x["code"]))
    return {"aujourdhui": str(today), "echeances": items}
