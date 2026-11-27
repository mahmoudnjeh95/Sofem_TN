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
        WHERE statut <> 'ANNULEE' AND COALESCE(source, 'OF') <> 'OUVERTURE'
          AND date_facture BETWEEN %s AND %s
    """, (start, end), fetch_one=True) or {}
    # Credit notes of the month lower the VAT collected
    try:
        av = q(db, """SELECT COALESCE(SUM(montant_ht + montant_fodec), 0) AS base_ht,
                             COALESCE(SUM(montant_tva), 0) AS tva, COUNT(*) AS nb
                      FROM avoirs WHERE statut = 'VALIDE' AND date_avoir BETWEEN %s AND %s""",
               (start, end), fetch_one=True) or {}
        ventes = dict(ventes)
        ventes["base_ht"] = float(ventes.get("base_ht") or 0) - float(av.get("base_ht") or 0)
        ventes["tva"] = float(ventes.get("tva") or 0) - float(av.get("tva") or 0)
    except Exception as e:
        logger.warning(f"TVA avoirs failed: {e}")
        av = {}

    def _f(d, k):
        try:
            return round(float((d or {}).get(k) or 0), 3)
        except Exception:
            return 0.0

    # VAT rate from settings (bons_commande has no tva_rate column)
    try:
        from routes.settings import get_all_settings
        tva_rate = float(get_all_settings(db).get("tva_rate", 19) or 19)
    except Exception:
        tva_rate = 19.0

    # ── Purchases (TVA déductible) ──
    # (a) Formal supplier invoices (factures_achat) — tax = TTC - HT
    try:
        achats_fa = q(db, """
            SELECT COALESCE(SUM(montant_ht), 0)                                AS base_ht,
                   -- invoices from receptions carry their VAT (their TTC also holds the timbre)
                   COALESCE(SUM(CASE WHEN COALESCE(source,'BC') = 'BR' THEN COALESCE(montant_tva,0) ELSE GREATEST(COALESCE(montant_ttc,0) - COALESCE(montant_ht,0), 0) END), 0) AS tva,
                   COUNT(*)                                                    AS nb
            FROM factures_achat
            WHERE COALESCE(statut,'') <> 'ANNULEE' AND date_facture BETWEEN %s AND %s
        """, (start, end), fetch_one=True) or {}
        # Supplier credit notes of the month lower the deductible VAT
        avf = q(db, """SELECT COALESCE(SUM(montant_ht),0) AS b, COALESCE(SUM(montant_tva),0) AS t
                       FROM avoirs_fournisseurs WHERE statut='VALIDE' AND date_avoir BETWEEN %s AND %s""",
                (start, end), fetch_one=True) or {}
        # General expenses (Charges) whose category allows VAT deduction
        chg = q(db, """SELECT COALESCE(SUM(c.montant_ht),0) AS b, COALESCE(SUM(c.montant_tva),0) AS t, COUNT(*) AS n
                       FROM charges c JOIN categories_charges k ON k.id = c.categorie_id
                       WHERE c.statut IN ('APPROUVEE','PAYEE') AND k.tva_deductible AND c.montant_tva > 0
                         AND c.date_charge BETWEEN %s AND %s""", (start, end), fetch_one=True) or {}
        achats_fa = dict(achats_fa)
        achats_fa["base_ht"] = float(achats_fa.get("base_ht") or 0) - float(avf.get("b") or 0) + float(chg.get("b") or 0)
        achats_fa["tva"] = float(achats_fa.get("tva") or 0) - float(avf.get("t") or 0) + float(chg.get("t") or 0)
        achats_fa["nb"] = int(achats_fa.get("nb") or 0) + int(chg.get("n") or 0)
    except Exception as e:
        logger.warning(f"TVA déductible (FA) query failed: {e}")
        try: db.rollback()
        except Exception: pass
        achats_fa = {"base_ht": 0, "tva": 0, "nb": 0}

    # (b) Received purchases not yet invoiced — déductible recognised at reception.
    # HT is the received quantity × receipt price (br_lignes); excluded once an FA
    # exists for the BC, so there is never double counting. TVA uses the settings rate.
    try:
        achats_rec = q(db, """
            SELECT COALESCE(SUM(br_ht), 0) AS base_ht, COUNT(*) AS nb
            FROM (
                SELECT br.id,
                       (SELECT COALESCE(SUM(COALESCE(brl.quantite_recue,0) *
                                  COALESCE(brl.prix_unitaire_snapshot, brl.prix_unitaire, 0)), 0)
                        FROM br_lignes brl WHERE brl.br_id = br.id) AS br_ht
                FROM bons_reception br
                WHERE br.date_reception BETWEEN %s AND %s
                  AND br.fa_id IS NULL
                  AND NOT EXISTS (SELECT 1 FROM factures_achat fa
                                  WHERE fa.bc_id = br.bc_id AND COALESCE(fa.statut,'') <> 'ANNULEE')
            ) x
            WHERE br_ht > 0
        """, (start, end), fetch_one=True) or {}
    except Exception as e:
        logger.warning(f"TVA déductible (réceptions) query failed: {e}")
        try: db.rollback()
        except Exception: pass
        achats_rec = {"base_ht": 0, "tva": 0, "nb": 0}

    base_rec = _f(achats_rec, "base_ht")
    tva_rec = round(base_rec * tva_rate / 100, 3)
    achats = {
        "base_ht": round(_f(achats_fa, "base_ht") + base_rec, 3),
        "tva":     round(_f(achats_fa, "tva") + tva_rec, 3),
        "nb":      int((achats_fa or {}).get("nb") or 0) + int((achats_rec or {}).get("nb") or 0),
    }

    tva_collectee = _f(ventes, "tva")
    tva_deductible = _f(achats, "tva")
    tva_due = round(tva_collectee - tva_deductible, 3)

    # ── Detail lines for drill-down ──
    detail_ventes = _serialize_list(q(db, """
        SELECT f.numero, f.date_facture, COALESCE(c.nom, f.client_nom, 'Inconnu') AS tiers,
               f.montant_ht, f.montant_tva, f.montant_ttc
        FROM factures f
        LEFT JOIN clients c ON c.id = f.client_id
        WHERE f.statut <> 'ANNULEE' AND COALESCE(f.source, 'OF') <> 'OUVERTURE'
          AND f.date_facture BETWEEN %s AND %s
        UNION ALL
        SELECT av.numero, av.date_avoir, COALESCE(c.nom, 'Inconnu') || ' (avoir)',
               -(av.montant_ht + av.montant_fodec), -av.montant_tva, -av.montant_ttc
        FROM avoirs av LEFT JOIN clients c ON c.id = av.client_id
        WHERE av.statut = 'VALIDE' AND av.date_avoir BETWEEN %s AND %s
        ORDER BY 2, 1
    """, (start, end, start, end)))

    try:
        detail_achats = _serialize_list(q(db, """
            SELECT fa.numero, fa.date_facture,
                   COALESCE(f.nom, fa.fournisseur, '—') AS tiers,
                   fa.montant_ht,
                   CASE WHEN COALESCE(fa.source,'BC') = 'BR' THEN COALESCE(fa.montant_tva,0)
                        ELSE GREATEST(COALESCE(fa.montant_ttc,0) - COALESCE(fa.montant_ht,0), 0) END AS montant_tva,
                   fa.montant_ttc,
                   'FACTURE' AS source
            FROM factures_achat fa
            LEFT JOIN fournisseurs f ON f.id = fa.fournisseur_id
            WHERE COALESCE(fa.statut,'') <> 'ANNULEE' AND fa.date_facture BETWEEN %s AND %s
            UNION ALL
            SELECT a.numero, a.date_avoir, COALESCE(f.nom, '—') || ' (avoir)', -a.montant_ht, -a.montant_tva,
                   -a.montant_ttc, 'AVOIR' AS source
            FROM avoirs_fournisseurs a LEFT JOIN fournisseurs f ON f.id = a.fournisseur_id
            WHERE a.statut = 'VALIDE' AND a.date_avoir BETWEEN %s AND %s
            UNION ALL
            SELECT c.numero, c.date_charge, COALESCE(c.fournisseur_nom, k.nom) || ' (charge)', c.montant_ht, c.montant_tva,
                   c.montant_ttc, 'CHARGE' AS source
            FROM charges c JOIN categories_charges k ON k.id = c.categorie_id
            WHERE c.statut IN ('APPROUVEE','PAYEE') AND k.tva_deductible AND c.montant_tva > 0 AND c.date_charge BETWEEN %s AND %s
            ORDER BY 2, 1
        """, (start, end, start, end, start, end)))
    except Exception as e:
        logger.warning(f"TVA détail achats (FA) failed: {e}")
        try: db.rollback()
        except Exception: pass
        detail_achats = []

    # Received-but-not-invoiced purchases (déductible at reception)
    try:
        detail_recep = _serialize_list(q(db, """
            SELECT br.numero, br.date_reception AS date_facture, bc.fournisseur AS tiers,
                   v.br_ht AS montant_ht,
                   ROUND(v.br_ht * %s / 100, 3) AS montant_tva,
                   ROUND(v.br_ht * (1 + %s / 100), 3) AS montant_ttc,
                   'RECEPTION' AS source
            FROM bons_reception br
            JOIN bons_commande bc ON bc.id = br.bc_id
            JOIN LATERAL (
                SELECT COALESCE(SUM(COALESCE(brl.quantite_recue,0) *
                          COALESCE(brl.prix_unitaire_snapshot, brl.prix_unitaire, 0)), 0) AS br_ht
                FROM br_lignes brl WHERE brl.br_id = br.id
            ) v ON TRUE
            WHERE br.date_reception BETWEEN %s AND %s
              AND v.br_ht > 0
              AND br.fa_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM factures_achat fa
                              WHERE fa.bc_id = br.bc_id AND COALESCE(fa.statut,'') <> 'ANNULEE')
            ORDER BY br.date_reception, br.id
        """, (tva_rate, tva_rate, start, end)))
        detail_achats = (detail_achats or []) + (detail_recep or [])
    except Exception as e:
        logger.warning(f"TVA détail achats (réceptions) failed: {e}")
        try: db.rollback()
        except Exception: pass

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
