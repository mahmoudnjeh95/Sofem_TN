"""
SOFEM MES — Déclaration TVA (monthly VAT return)

Computes, for a given month:
  • TVA collectée  (output VAT)   = sum of montant_tva on sales invoices (factures)
  • TVA déductible (input VAT)    = sum of (montant_ttc - montant_ht) on purchase
                                    invoices (factures_achat) — the unambiguous tax
                                    portion, robust to how the tva column is stored
  • TVA à payer    = collectée - déductible  (negative = crédit reportable)

This is the periodic figure Tunisian businesses must file monthly.
"""
import logging
from datetime import date
from calendar import monthrange

from fastapi import APIRouter, Depends
from database import get_db, q, serialize
from auth import require_roles_decorator

logger = logging.getLogger("sofem-tva")
router = APIRouter(prefix="/api/tva", tags=["tva"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]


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


@router.get("/declaration", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def tva_declaration(year: int = None, month: int = None, db=Depends(get_db)):
    """Monthly VAT return: collectée (sales) vs déductible (purchases)."""
    today = date.today()
    year = year or today.year
    month = month or today.month
    start, end = _month_range(year, month)

    # ── Sales (TVA collectée) ──
    ventes = q(db, """
        SELECT COALESCE(SUM(montant_ht), 0)  AS base_ht,
               COALESCE(SUM(montant_tva), 0) AS tva,
               COUNT(*)                      AS nb
        FROM factures
        WHERE statut <> 'ANNULEE' AND date_facture BETWEEN %s AND %s
    """, (start, end), fetch_one=True) or {}

    # ── Purchases (TVA déductible) — tax portion = TTC - HT ──
    try:
        achats = q(db, """
            SELECT COALESCE(SUM(montant_ht), 0)                                AS base_ht,
                   COALESCE(SUM(GREATEST(COALESCE(montant_ttc,0) - COALESCE(montant_ht,0), 0)), 0) AS tva,
                   COUNT(*)                                                    AS nb
            FROM factures_achat
            WHERE COALESCE(statut,'') <> 'ANNULEE' AND date_facture BETWEEN %s AND %s
        """, (start, end), fetch_one=True) or {}
    except Exception as e:
        logger.warning(f"TVA déductible query failed: {e}")
        achats = {"base_ht": 0, "tva": 0, "nb": 0}

    def _f(d, k):
        try:
            return round(float((d or {}).get(k) or 0), 3)
        except Exception:
            return 0.0

    tva_collectee = _f(ventes, "tva")
    tva_deductible = _f(achats, "tva")
    tva_due = round(tva_collectee - tva_deductible, 3)

    # ── Detail lines for drill-down ──
    detail_ventes = _serialize_list(q(db, """
        SELECT f.numero, f.date_facture, COALESCE(c.nom, f.client_nom, 'Inconnu') AS tiers,
               f.montant_ht, f.montant_tva, f.montant_ttc
        FROM factures f
        LEFT JOIN clients c ON c.id = f.client_id
        WHERE f.statut <> 'ANNULEE' AND f.date_facture BETWEEN %s AND %s
        ORDER BY f.date_facture, f.id
    """, (start, end)))

    try:
        detail_achats = _serialize_list(q(db, """
            SELECT fa.numero, fa.date_facture,
                   COALESCE(f.nom, '—') AS tiers,
                   fa.montant_ht,
                   GREATEST(COALESCE(fa.montant_ttc,0) - COALESCE(fa.montant_ht,0), 0) AS montant_tva,
                   fa.montant_ttc
            FROM factures_achat fa
            LEFT JOIN fournisseurs f ON f.id = fa.fournisseur_id
            WHERE COALESCE(fa.statut,'') <> 'ANNULEE' AND fa.date_facture BETWEEN %s AND %s
            ORDER BY fa.date_facture, fa.id
        """, (start, end)))
    except Exception as e:
        logger.warning(f"TVA détail achats failed: {e}")
        detail_achats = []

    return {
        "periode": {"year": year, "month": month, "start": start, "end": end},
        "ventes":  {"base_ht": _f(ventes, "base_ht"), "tva": tva_collectee, "nb": int((ventes or {}).get("nb") or 0)},
        "achats":  {"base_ht": _f(achats, "base_ht"), "tva": tva_deductible, "nb": int((achats or {}).get("nb") or 0)},
        "tva_collectee": tva_collectee,
        "tva_deductible": tva_deductible,
        "tva_due": tva_due,
        "credit_reportable": round(-tva_due, 3) if tva_due < 0 else 0,
        "detail_ventes": detail_ventes,
        "detail_achats": detail_achats,
    }
