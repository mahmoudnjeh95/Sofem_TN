"""Sofem Studio: profit and cash insight for owners (margin waterfall, client portfolio, actions).

One read-only endpoint, aggregated in SQL so the browser never receives raw rows.
Money figures: limited to the roles that already read revenue and cash (ADMIN, MANAGER, FINANCE).
"""

import logging

from fastapi import APIRouter, Depends, Query
from database import get_db, q, serialize
from auth import require_roles_decorator
from datetime import date
from utils.studio_insights import build_actions, build_capacity, pareto

logger = logging.getLogger("sofem-analytics")
router = APIRouter(prefix="/api/analytics/studio", tags=["analytics"])

_MONEY_DEPS = Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))
_LIVE = "f.statut NOT IN ('BROUILLON', 'ANNULEE') AND COALESCE(f.source, 'OF') <> 'OUVERTURE'"

_EMPTY = {"products": [], "clients": [], "totals": {"revenue": 0, "materials": 0, "labour": 0, "subcontracting": 0, "overhead": 0, "margin": 0, "margin_pct": None},
          "pareto_clients": [], "pareto_products": [], "actions": []}


@router.get("/profit", dependencies=[_MONEY_DEPS])
def studio_profit(db=Depends(get_db)):
    """Last 12 months: margin by product, portfolio by client, the 80/20 curves and the ranked actions."""
    try:
        # Margin by product: estimates saved on the work orders completed in the last 12 months.
        products = q(db, """
            SELECT ois.produit_nom AS nom,
                   COUNT(*) AS nb_ofs,
                   COALESCE(SUM(o.quantite), 0) AS qte,
                   ROUND(COALESCE(SUM(ois.montant_vente_ht), 0), 3) AS revenue,
                   ROUND(COALESCE(SUM(ois.cost_materiel_estime), 0), 3) AS materials,
                   ROUND(COALESCE(SUM(ois.cost_main_oeuvre_estime), 0), 3) AS labour,
                   ROUND(COALESCE(SUM(ois.cost_sous_traitance), 0), 3) AS subcontracting,
                   ROUND(COALESCE(SUM(ois.cost_overhead), 0), 3) AS overhead,
                   ROUND(COALESCE(SUM(ois.marge_brute_estime), 0), 3) AS margin
            FROM ordres_fabrication o
            JOIN of_invoice_snapshot ois ON ois.of_id = o.id
            WHERE o.statut = 'COMPLETED' AND o.date_echeance >= NOW() - INTERVAL '12 months'
            GROUP BY ois.produit_nom
            HAVING COALESCE(SUM(ois.montant_vente_ht), 0) > 0
            ORDER BY revenue DESC
            LIMIT 40
        """)
        for p in products:
            rev = float(p["revenue"] or 0)
            p["margin_pct"] = round(100 * float(p["margin"] or 0) / rev, 1) if rev > 0 else None

        # Portfolio by client: invoiced revenue, margin of their completed work orders,
        # average days to pay (weighted by amount), what they still owe and what is overdue.
        clients = q(db, f"""
            WITH rev AS (
                -- revenue counts the last 12 months; what a client still owes counts every open invoice, however old
                SELECT f.client_id, MAX(f.client_nom) AS nom,
                       COALESCE(SUM(f.montant_ht) FILTER (WHERE f.date_facture >= CURRENT_DATE - INTERVAL '12 months'), 0) AS revenue,
                       SUM(GREATEST(f.montant_ttc - f.montant_paye, 0)) FILTER (WHERE f.statut <> 'PAYEE') AS outstanding,
                       SUM(GREATEST(f.montant_ttc - f.montant_paye, 0)) FILTER (WHERE f.statut <> 'PAYEE' AND f.date_echeance < CURRENT_DATE) AS overdue
                FROM factures f
                WHERE {_LIVE} AND f.client_id IS NOT NULL
                GROUP BY f.client_id
            ), mar AS (
                SELECT o.client_id, SUM(ois.montant_vente_ht) AS sales, SUM(ois.marge_brute_estime) AS margin
                FROM ordres_fabrication o JOIN of_invoice_snapshot ois ON ois.of_id = o.id
                WHERE o.statut = 'COMPLETED' AND o.date_echeance >= NOW() - INTERVAL '12 months' AND o.client_id IS NOT NULL
                GROUP BY o.client_id
            ), pay AS (
                SELECT f.client_id,
                       SUM(a.montant_affecte * GREATEST(e.date_paiement - f.date_facture, 0)) / NULLIF(SUM(a.montant_affecte), 0) AS delay
                FROM encaissement_affectations a
                JOIN encaissements e ON e.id = a.encaissement_id AND e.statut IN ('RECU', 'ENCAISSE')
                JOIN factures f ON f.id = a.facture_id
                WHERE {_LIVE} AND f.client_id IS NOT NULL AND f.date_facture >= CURRENT_DATE - INTERVAL '12 months'
                GROUP BY f.client_id
            )
            SELECT rev.client_id AS id, COALESCE(rev.nom, c.nom) AS nom,
                   ROUND(rev.revenue, 3) AS revenue,
                   ROUND(COALESCE(rev.outstanding, 0), 3) AS outstanding,
                   ROUND(COALESCE(rev.overdue, 0), 3) AS overdue,
                   ROUND(mar.margin, 3) AS margin,
                   CASE WHEN mar.sales > 0 THEN ROUND(100 * mar.margin / mar.sales, 1) END AS margin_pct,
                   ROUND(pay.delay, 0) AS avg_delay_days
            FROM rev
            LEFT JOIN clients c ON c.id = rev.client_id
            LEFT JOIN mar ON mar.client_id = rev.client_id
            LEFT JOIN pay ON pay.client_id = rev.client_id
            WHERE rev.revenue > 0 OR COALESCE(rev.outstanding, 0) > 0
            ORDER BY rev.revenue DESC, rev.outstanding DESC NULLS LAST
            LIMIT 60
        """)

        sums = {k: sum(float(p[k] or 0) for p in products) for k in ("revenue", "materials", "labour", "subcontracting", "overhead", "margin")}
        sums["margin_pct"] = round(100 * sums["margin"] / sums["revenue"], 1) if sums["revenue"] > 0 else None

        return serialize({
            "products": products, "clients": clients, "totals": sums,
            "pareto_clients": [{"nom": r["nom"], "revenue": r["revenue"], "cum_pct": r["cum_pct"]} for r in pareto(clients)[:15]],
            "pareto_products": [{"nom": r["nom"], "revenue": r["revenue"], "cum_pct": r["cum_pct"]} for r in pareto(products)[:15]],
            "actions": build_actions(clients, products),
        })
    except Exception:
        logger.error("analytics_studio: SQL block failed, returning empty result", exc_info=True)
        return serialize(_EMPTY)


_EMPTY_OPS = {"ageing": [], "delivery": {"on_time_pct": None, "completed_90d": 0, "late_open": 0, "late_open_value": 0, "late_list": []}, "machines": []}


@router.get("/operations", dependencies=[_MONEY_DEPS])
def studio_operations(db=Depends(get_db)):
    """Receivables ageing, delivery reliability and the machine park (feeds the 3D workshop)."""
    try:
        ageing = q(db, f"""
            SELECT bucket, ROUND(COALESCE(SUM(due), 0), 3) AS amount, COUNT(*) AS nb
            FROM (
                SELECT GREATEST(f.montant_ttc - f.montant_paye, 0) AS due,
                       CASE WHEN f.date_echeance IS NULL OR f.date_echeance >= CURRENT_DATE THEN 'current'
                            WHEN CURRENT_DATE - f.date_echeance <= 30 THEN 'd30'
                            WHEN CURRENT_DATE - f.date_echeance <= 60 THEN 'd60'
                            WHEN CURRENT_DATE - f.date_echeance <= 90 THEN 'd90'
                            ELSE 'd90plus' END AS bucket
                FROM factures f
                WHERE {_LIVE} AND f.statut <> 'PAYEE' AND f.montant_ttc - f.montant_paye > 0
            ) x GROUP BY bucket
        """)
        order = ["current", "d30", "d60", "d90", "d90plus"]
        by = {r["bucket"]: r for r in ageing}
        ageing = [{"bucket": b, "amount": by.get(b, {}).get("amount", 0), "nb": by.get(b, {}).get("nb", 0)} for b in order]

        done = q(db, """
            SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE updated_at::date <= date_echeance) AS on_time
            FROM ordres_fabrication
            WHERE statut = 'COMPLETED' AND updated_at >= NOW() - INTERVAL '90 days'
        """, fetch_one=True) or {}
        late = q(db, """
            SELECT o.numero, COALESCE(p.nom, '') AS produit, COALESCE(c.nom, '') AS client, o.date_echeance,
                   (CURRENT_DATE - o.date_echeance) AS days_late, COALESCE(ois.montant_vente_ht, o.montant_vente_ht, 0) AS value
            FROM ordres_fabrication o
            LEFT JOIN produits p ON p.id = o.produit_id
            LEFT JOIN clients c ON c.id = o.client_id
            LEFT JOIN of_invoice_snapshot ois ON ois.of_id = o.id
            WHERE o.statut IN ('DRAFT', 'APPROVED', 'IN_PROGRESS') AND o.date_echeance < CURRENT_DATE
            ORDER BY value DESC, days_late DESC
        """)
        n = int(done.get("n") or 0)

        machines = q(db, """
            SELECT m.id, m.code, m.nom, COALESCE(m.atelier, '') AS atelier, COALESCE(m.etat, 'OPERATIONNEL') AS etat,
                   (SELECT COUNT(*) FROM of_operations oo WHERE oo.machine_id = m.id AND oo.statut = 'COMPLETED'
                      AND COALESCE(oo.fin, oo.debut) >= NOW() - INTERVAL '30 days') AS ops_30d,
                   (SELECT COUNT(*) FROM of_operations oo WHERE oo.machine_id = m.id AND oo.statut = 'IN_PROGRESS') AS ops_running,
                   (SELECT COUNT(*) FROM ordres_maintenance om WHERE om.machine_id = m.id
                      AND om.type_maintenance IN ('CORRECTIVE', 'URGENCE') AND om.date_planifiee >= NOW() - INTERVAL '90 days') AS breakdowns_90d
            FROM machines m
            WHERE m.actif = TRUE OR m.actif IS NULL
            ORDER BY m.atelier, m.nom
            LIMIT 60
        """)
        return serialize({
            "ageing": ageing,
            "delivery": {"on_time_pct": round(100 * int(done.get("on_time") or 0) / n, 1) if n else None, "completed_90d": n,
                         "late_open": len(late), "late_open_value": round(sum(float(r["value"] or 0) for r in late), 3), "late_list": late[:8]},
            "machines": machines,
        })
    except Exception:
        logger.error("analytics_studio operations: SQL block failed, returning empty result", exc_info=True)
        return serialize(_EMPTY_OPS)


@router.get("/capacity", dependencies=[_MONEY_DEPS])
def studio_capacity(weeks: int = Query(8, ge=4, le=12), heures: float = Query(40, ge=1, le=168), db=Depends(get_db)):
    """Machine load by week for the open work orders, and the work orders an overloaded machine puts at risk."""
    empty = build_capacity([], [], [], date.today(), weeks, heures)
    try:
        machines = q(db, "SELECT id, nom, atelier FROM machines WHERE actif = TRUE OR actif IS NULL ORDER BY atelier, nom LIMIT 60")
        ops = q(db, """
            SELECT oo.machine_id, o.numero, COALESCE(p.nom, '') AS produit, COALESCE(c.nom, '') AS client, o.date_echeance,
                   GREATEST(COALESCE(oo.duree_estimee_heures, 0) - COALESCE(oo.duree_reelle_heures, oo.duree_reelle, 0), 0) AS remaining,
                   COALESCE(ois.montant_vente_ht, o.montant_vente_ht, 0) AS value
            FROM of_operations oo
            JOIN ordres_fabrication o ON o.id = oo.of_id
            LEFT JOIN produits p ON p.id = o.produit_id
            LEFT JOIN clients c ON c.id = o.client_id
            LEFT JOIN of_invoice_snapshot ois ON ois.of_id = o.id
            WHERE o.statut IN ('DRAFT', 'APPROVED', 'IN_PROGRESS') AND oo.machine_id IS NOT NULL
              AND COALESCE(oo.statut, 'PENDING') NOT IN ('COMPLETED', 'CANCELLED')
        """)
        maintenance = q(db, """
            SELECT machine_id, date_planifiee, COALESCE(duree_estimee, 0) / 60.0 AS heures
            FROM ordres_maintenance
            WHERE date_planifiee IS NOT NULL AND COALESCE(statut, 'PLANIFIEE') NOT IN ('TERMINE', 'TERMINEE', 'ANNULEE', 'ANNULE')
        """)
        return serialize(build_capacity(machines, ops, maintenance, date.today(), weeks, heures))
    except Exception:
        logger.error("analytics_studio capacity: SQL block failed, returning empty result", exc_info=True)
        return serialize(empty)


_EMPTY_SCRAP = {"total_cost": 0, "scrap_rate_pct": None, "scrap_units": 0, "by_product": [], "by_month": [], "by_defect": []}


@router.get("/scrap", dependencies=[_MONEY_DEPS])
def studio_scrap(db=Depends(get_db)):
    """What rejected parts cost over the last 12 months: by product, by month, and the defect types behind them.

    Cost of a rejected part = the work order's estimated unit cost (estimated total cost / quantity ordered).
    """
    try:
        base = """
            FROM ordres_fabrication o
            JOIN of_invoice_snapshot ois ON ois.of_id = o.id
            WHERE o.statut IN ('COMPLETED', 'IN_PROGRESS') AND COALESCE(o.quantite_rebutee, 0) > 0
              AND o.date_echeance >= NOW() - INTERVAL '12 months' AND COALESCE(ois.quantite_of, 0) > 0
        """
        cost = "o.quantite_rebutee * ois.cost_total_estime / ois.quantite_of"
        by_product = q(db, f"""
            SELECT ois.produit_nom AS nom, ROUND(SUM(o.quantite_rebutee), 2) AS units, ROUND(SUM({cost}), 3) AS cost,
                   ROUND(100 * SUM(o.quantite_rebutee) / NULLIF(SUM(COALESCE(o.quantite_realisee, 0) + o.quantite_rebutee), 0), 1) AS rate_pct
            {base} GROUP BY ois.produit_nom ORDER BY cost DESC LIMIT 8
        """)
        by_month = q(db, f"""
            SELECT TO_CHAR(DATE_TRUNC('month', o.date_echeance), 'YYYY-MM') AS mois, ROUND(SUM({cost}), 3) AS cost
            {base} GROUP BY 1 ORDER BY 1
        """)
        tot = q(db, f"""
            SELECT ROUND(COALESCE(SUM({cost}), 0), 3) AS cost, COALESCE(SUM(o.quantite_rebutee), 0) AS units,
                   ROUND(100 * SUM(o.quantite_rebutee) / NULLIF(SUM(COALESCE(o.quantite_realisee, 0) + o.quantite_rebutee), 0), 1) AS rate_pct
            {base}
        """, fetch_one=True) or {}
        by_defect = q(db, """
            SELECT COALESCE(NULLIF(type_defaut, ''), '—') AS defect, COUNT(*) AS n
            FROM non_conformites WHERE date_detection >= NOW() - INTERVAL '12 months'
            GROUP BY 1 ORDER BY n DESC LIMIT 8
        """)
        return serialize({"total_cost": tot.get("cost") or 0, "scrap_rate_pct": tot.get("rate_pct"), "scrap_units": tot.get("units") or 0,
                          "by_product": by_product, "by_month": by_month, "by_defect": by_defect})
    except Exception:
        logger.error("analytics_studio scrap: SQL block failed, returning empty result", exc_info=True)
        return serialize(_EMPTY_SCRAP)
