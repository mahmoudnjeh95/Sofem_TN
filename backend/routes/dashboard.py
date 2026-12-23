"""SOFEM MES v6.0 — Dashboard Routes (patched)
Fix: 7 independent serial queries collapsed into 2 queries (one aggregated OF stats, one stock count).
"""

import logging
from fastapi import APIRouter, Depends
from database import get_db, q, serialize
from utils.chiffre_affaires import CA_MOUVEMENTS
from auth import require_any_role, require_roles_decorator
from access_policy import own_operator_path

logger = logging.getLogger("sofem-dashboard")

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("")
def dashboard(user=Depends(require_any_role), db=Depends(get_db)):
    # A workshop chief's figures cover the OFs of his list (his own + unassigned), not the whole plant
    from routes.of.access import chef_scope_sql
    scope, sp = chef_scope_sql(user, alias="ordres_fabrication")
    # ── Single aggregated query replaces 6 separate OF queries ──
    stats = q(db, """
        SELECT
            SUM(CASE WHEN statut IN ('DRAFT','APPROVED','IN_PROGRESS') THEN 1 ELSE 0 END)        AS ordres_actifs,
            SUM(CASE WHEN statut = 'IN_PROGRESS' THEN 1 ELSE 0 END)                             AS en_cours,
            SUM(CASE WHEN priorite='URGENT' AND statut NOT IN ('COMPLETED','CANCELLED') THEN 1 ELSE 0 END) AS urgents,
            SUM(CASE WHEN EXTRACT(MONTH FROM created_at)=EXTRACT(MONTH FROM NOW()) 
                      AND EXTRACT(YEAR FROM created_at)=EXTRACT(YEAR FROM NOW()) THEN 1 ELSE 0 END)  AS total_m,
            SUM(CASE WHEN statut='COMPLETED'
                      AND EXTRACT(MONTH FROM created_at)=EXTRACT(MONTH FROM NOW())
                      AND EXTRACT(YEAR FROM created_at)=EXTRACT(YEAR FROM NOW()) THEN 1 ELSE 0 END) AS comp_m,
            SUM(CASE WHEN date_echeance < CURRENT_DATE AND statut NOT IN ('COMPLETED','CANCELLED') THEN 1 ELSE 0 END) AS retard,
            SUM(CASE WHEN statut='DRAFT' THEN 1 ELSE 0 END) AS a_approuver
        FROM ordres_fabrication
        WHERE TRUE
    """ + scope, sp or None, fetch_one=True)

    # What needs attention first, chosen over ALL the orders: the latest ones, then the urgent ones
    scope_o, spo = chef_scope_sql(user)
    a_surveiller = q(db, """
        SELECT o.id, o.numero, o.statut, o.priorite, o.date_echeance, p.nom AS produit_nom, c.nom AS client_nom,
               COALESCE(o.date_echeance < CURRENT_DATE, FALSE) AS retard, COALESCE(o.priorite = 'URGENT', FALSE) AS urgent
        FROM ordres_fabrication o
        LEFT JOIN produits p ON p.id = o.produit_id
        LEFT JOIN clients c ON c.id = o.client_id
        WHERE o.statut NOT IN ('COMPLETED','CANCELLED')
          AND (o.date_echeance < CURRENT_DATE OR o.priorite = 'URGENT')
    """ + scope_o + " ORDER BY retard DESC, o.date_echeance ASC NULLS LAST, o.id LIMIT 8", spo or None)

    al_stock = q(db, "SELECT COUNT(*) n FROM materiaux WHERE stock_actuel < stock_minimum", fetch_one=True)["n"]

    actifs  = int(stats["ordres_actifs"] or 0)
    urgents = int(stats["urgents"]       or 0)
    total_m = int(stats["total_m"]       or 0)
    comp_m  = int(stats["comp_m"]        or 0)
    retard  = int(stats["retard"]        or 0)
    taux    = round(comp_m / total_m * 100, 1) if total_m > 0 else 0

    graphique = q(db, """
        SELECT TO_CHAR(MIN(created_at), 'Mon YYYY') mois, COUNT(*) total
        FROM ordres_fabrication
        WHERE created_at >= NOW() - INTERVAL '6 MONTH'""" + scope + """
        GROUP BY EXTRACT(YEAR FROM created_at), EXTRACT(MONTH FROM created_at)
        ORDER BY EXTRACT(YEAR FROM created_at), EXTRACT(MONTH FROM created_at)
    """, sp or None)

    return serialize({
        "ordres_actifs":    actifs,
        "urgents":          urgents,
        "taux_completion":  taux,
        "alertes_stock":    al_stock,
        "en_retard":        retard,
        "a_approuver":      int(stats["a_approuver"] or 0),
        "a_surveiller":     a_surveiller,
        "graphique":        graphique,
        # Aliases used by dashboard.js
        "total_ofs":              actifs,
        "in_progress":            int(stats["en_cours"] or 0),
        "completed_today":        comp_m,
        "stock_alerts":           al_stock,
        "production_par_semaine": graphique,
    })


@router.get("/operator/{operateur_id}", dependencies=[Depends(require_any_role), Depends(own_operator_path)])
def dashboard_operator(operateur_id: int, db=Depends(get_db)):
    """Dashboard for a specific operator."""
    # Compute operator-specific dashboard values.
    # - mes_ofs_actifs: number of distinct OFs that are "active" for this operator
    #   (an OF is considered active if its overall statut is APPROVED or IN_PROGRESS
    #    and the operator is assigned to at least one operation of that OF).
    # - etapes_en_cours: number of operations assigned to this operator that are IN_PROGRESS
    # - ofs_termines: number of completed operations assigned to this operator

    row = q(db, """
        SELECT
            -- distinct active OFs for this operator (OF statut APPROVED or IN_PROGRESS)
            COALESCE(
              (SELECT COUNT(DISTINCT o2.id)
               FROM op_operateurs oo2
               JOIN of_operations op2 ON op2.id = oo2.of_operation_id
               JOIN ordres_fabrication o2 ON o2.id = op2.of_id
               WHERE oo2.operateur_id = %s AND o2.statut IN ('APPROVED','IN_PROGRESS')
              ), 0) AS mes_ofs_actifs,

            -- operations assigned to this operator that are currently IN_PROGRESS
            COALESCE(SUM(CASE WHEN op.statut = 'IN_PROGRESS' THEN 1 ELSE 0 END), 0) AS etapes_en_cours,

            -- completed operations assigned to this operator
            COALESCE(SUM(CASE WHEN op.statut = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS ops_termines
        FROM op_operateurs oo
        JOIN of_operations op ON op.id = oo.of_operation_id
        JOIN ordres_fabrication o ON o.id = op.of_id
        WHERE oo.operateur_id = %s
    """, (operateur_id, operateur_id), fetch_one=True)

    mes_ofs_actifs = int(row.get("mes_ofs_actifs", 0) or 0)
    etapes_en_cours = int(row.get("etapes_en_cours", 0) or 0)
    ops_termines = int(row.get("ops_termines", 0) or 0)

    # For performance, use ratio of completed assigned ops vs total assigned ops
    total_assigned = q(db, """
        SELECT COUNT(*) AS n FROM op_operateurs WHERE operateur_id = %s
    """, (operateur_id,), fetch_one=True)["n"]
    total_assigned = int(total_assigned or 0)
    performance = round(ops_termines / total_assigned * 100, 1) if total_assigned > 0 else 0

    return {
        "mes_ofs_actifs": mes_ofs_actifs,
        "ofs_termines":   ops_termines,
        "etapes_en_cours": etapes_en_cours,
        "performance":    performance,
    }


@router.get("/finance", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))])
def dashboard_finance(db=Depends(get_db)):
    """Money at a glance for the home page: revenue this month (HT, net of credit notes) vs last month,
    cash collected this month, and the treasury balance (all accounts)."""
    row = q(db, f"""
        SELECT
          COALESCE(SUM(ht) FILTER (WHERE date_trunc('month', d) = date_trunc('month', CURRENT_DATE)), 0) AS ca_mois,
          COALESCE(SUM(ht) FILTER (WHERE date_trunc('month', d) = date_trunc('month', CURRENT_DATE) - INTERVAL '1 month'), 0) AS ca_mois_prec,
          COALESCE(SUM(ht) FILTER (WHERE date_trunc('year', d) = date_trunc('year', CURRENT_DATE)), 0) AS ca_annee,
          COALESCE(-SUM(ht) FILTER (WHERE avoir = 1 AND date_trunc('month', d) = date_trunc('month', CURRENT_DATE)), 0) AS avoirs_mois,
          COALESCE(SUM(avoir) FILTER (WHERE date_trunc('month', d) = date_trunc('month', CURRENT_DATE)), 0) AS nb_avoirs_mois
        FROM {CA_MOUVEMENTS} m
    """, fetch_one=True) or {}
    enc = q(db, """
        SELECT COALESCE(SUM(montant), 0) AS s FROM encaissements
        WHERE statut IN ('RECU', 'ENCAISSE') AND date_trunc('month', date_paiement) = date_trunc('month', CURRENT_DATE)
    """, fetch_one=True) or {}
    tresorerie = None
    try:
        from routes.tresorerie_comptes import soldes, sync_ledger
        sync_ledger(db)   # the same balance as the treasury page, payments recorded a minute ago included
        comptes = [r for r in (soldes(db) or []) if r.get("actif")]
        tresorerie = round(sum(float(r["solde"] or 0) for r in comptes), 3) if comptes else None
    except Exception as e:  # treasury accounts not set up: show the other figures anyway
        logger.warning(f"dashboard finance: treasury balance unavailable ({e})")
    f = lambda v: round(float(v or 0), 3)
    return {"ca_mois": f(row.get("ca_mois")), "ca_mois_prec": f(row.get("ca_mois_prec")), "ca_annee": f(row.get("ca_annee")),
            "avoirs_mois": f(row.get("avoirs_mois")), "nb_avoirs_mois": int(row.get("nb_avoirs_mois") or 0),
            "encaisse_mois": f(enc.get("s")), "tresorerie": tresorerie}
