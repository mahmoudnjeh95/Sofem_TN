"""
SOFEM MES — Créances clients (Accounts Receivable)

Reads the factures (sales invoices) register and reports, per client:
outstanding balance and an aging breakdown by due date (date_echeance).
Payments attached to invoices (cheques / lettres, see tresorerie) have already
reduced montant_paye, so the remaining balance is montant_ttc - montant_paye.
"""
import logging
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, serialize
from auth import require_roles_decorator

logger = logging.getLogger("sofem-creances")
router = APIRouter(prefix="/api/creances", tags=["creances"])

FINANCE_ROLES = ["ADMIN", "MANAGER", "FINANCE"]


def _serialize_list(rows):
    rows = serialize(rows)
    if rows is None:
        return []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


# Outstanding amount expression (reused across queries)
_RESTE = "(f.montant_ttc - f.montant_paye)"


@router.get("/summary", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def creances_summary(db=Depends(get_db)):
    """Per-client outstanding balance with aging buckets, plus grand totals."""
    rows = _serialize_list(q(db, f"""
        SELECT
            c.id  AS client_id,
            COALESCE(c.nom, f.client_nom, 'Inconnu') AS client_nom,
            COUNT(*)                          AS nb_factures,
            COALESCE(SUM(f.montant_ttc), 0)   AS total_facture,
            COALESCE(SUM(f.montant_paye), 0)  AS total_paye,
            COALESCE(SUM({_RESTE}), 0)        AS total_du,
            COALESCE(SUM(CASE WHEN f.date_echeance IS NULL OR f.date_echeance >= CURRENT_DATE
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS non_echu,
            COALESCE(SUM(CASE WHEN (CURRENT_DATE - f.date_echeance) BETWEEN 1 AND 30
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS j_1_30,
            COALESCE(SUM(CASE WHEN (CURRENT_DATE - f.date_echeance) BETWEEN 31 AND 60
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS j_31_60,
            COALESCE(SUM(CASE WHEN (CURRENT_DATE - f.date_echeance) BETWEEN 61 AND 90
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS j_61_90,
            COALESCE(SUM(CASE WHEN (CURRENT_DATE - f.date_echeance) > 90
                              THEN {_RESTE} ELSE 0 END), 0)                                   AS j_90_plus
        FROM factures f
        LEFT JOIN clients c ON c.id = f.client_id
        WHERE f.statut <> 'ANNULEE' AND {_RESTE} > 0.001
        GROUP BY c.id, COALESCE(c.nom, f.client_nom, 'Inconnu')
        ORDER BY total_du DESC
    """))

    def _f(v):
        try:
            return float(v or 0)
        except Exception:
            return 0.0

    totals = {
        "total_facture": round(sum(_f(r["total_facture"]) for r in rows), 3),
        "total_paye":    round(sum(_f(r["total_paye"]) for r in rows), 3),
        "total_du":      round(sum(_f(r["total_du"]) for r in rows), 3),
        "non_echu":      round(sum(_f(r["non_echu"]) for r in rows), 3),
        "j_1_30":        round(sum(_f(r["j_1_30"]) for r in rows), 3),
        "j_31_60":       round(sum(_f(r["j_31_60"]) for r in rows), 3),
        "j_61_90":       round(sum(_f(r["j_61_90"]) for r in rows), 3),
        "j_90_plus":     round(sum(_f(r["j_90_plus"]) for r in rows), 3),
        "nb_clients":    len(rows),
    }
    return {"clients": rows, "totals": totals}


@router.get("/client/{client_id}", dependencies=[Depends(require_roles_decorator(FINANCE_ROLES))])
def creances_client(client_id: int, db=Depends(get_db)):
    """Open invoices and received payments for one client."""
    client = q(db, "SELECT id, nom FROM clients WHERE id=%s", (client_id,), fetch_one=True)
    factures = _serialize_list(q(db, f"""
        SELECT f.id, f.numero, f.date_facture, f.date_echeance,
               f.montant_ttc, f.montant_paye, {_RESTE} AS reste, f.statut,
               o.numero AS of_numero, cc.numero AS commande_numero,
               CASE WHEN f.date_echeance < CURRENT_DATE
                    THEN (CURRENT_DATE - f.date_echeance) ELSE 0 END AS jours_retard
        FROM factures f
        LEFT JOIN ordres_fabrication o ON o.id = f.of_id
        LEFT JOIN commandes_client cc ON cc.id = o.commande_id
        WHERE f.client_id = %s AND f.statut <> 'ANNULEE' AND {_RESTE} > 0.001
        ORDER BY f.date_echeance NULLS LAST, f.id
    """, (client_id,)))
    paiements = _serialize_list(q(db, """
        SELECT 'CHEQUE' AS type, numero, montant, date_recu, statut, facture_id
        FROM cheques WHERE client_id = %s
        UNION ALL
        SELECT 'LETTRE' AS type, numero, montant, date_recu, statut, facture_id
        FROM lettres_change WHERE client_id = %s
        UNION ALL
        SELECT 'ESPECES' AS type, numero, montant, date_recu, 'ENCAISSE' AS statut, facture_id
        FROM encaissements_especes WHERE client_id = %s
        ORDER BY date_recu DESC
    """, (client_id, client_id, client_id)))
    return {
        "client": serialize(client) if client else {"id": client_id, "nom": "Inconnu"},
        "factures": factures,
        "paiements": paiements,
    }
