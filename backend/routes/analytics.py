"""SOFEM MES v6.0 — Analytics Routes"""

import logging
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from database import get_db, q, serialize
from utils.chiffre_affaires import CA_MOUVEMENTS
from auth import require_roles_decorator, require_any_role

logger = logging.getLogger("sofem-analytics")
router = APIRouter(prefix="/api/analytics", tags=["analytics"])

# Who may read what. Operators (shop floor) read none of the company figures; money
# (revenue, cash, supplier spend, pay rates, cost prices) is limited to the roles that
# handle it. Mirrors frontend-v2 AnalyticsPage tab gates.
_OFFICE_DEPS = Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "CHEF_ATELIER", "WAREHOUSE_MANAGER",
                                           "QUALITY_MANAGER", "SUPERVISOR"]))
_MONEY_DEPS = Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE"]))
_SUPPLIERS_DEPS = Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))
_PAY_DEPS = Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "CHEF_ATELIER"]))
_COSTS_DEPS = Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER", "CHEF_ATELIER"]))



@router.get("/production", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "QUALITY_MANAGER"]))])
def analytics_production(db=Depends(get_db)):
    # OF par mois (12 derniers mois)
    par_mois = q(db, """
        SELECT TO_CHAR(created_at, 'YYYY-MM') mois,
               TO_CHAR(MIN(created_at), 'Mon YYYY') mois_label,
               COUNT(*) total,
               SUM(CASE WHEN statut='COMPLETED' THEN 1 ELSE 0 END) completes,
               SUM(CASE WHEN statut='CANCELLED' THEN 1 ELSE 0 END) annules,
               SUM(CASE WHEN priorite='URGENT' THEN 1 ELSE 0 END) urgents
        FROM ordres_fabrication
        WHERE created_at >= NOW() - INTERVAL '12 MONTH'
        GROUP BY TO_CHAR(created_at, 'YYYY-MM')
        ORDER BY mois
    """)

    # Statuts actuels
    statuts = q(db, """
        SELECT statut, COUNT(*) n FROM ordres_fabrication
        GROUP BY statut
    """)

    # OFs en retard
    retards = q(db, """
        SELECT o.id, o.numero, o.date_echeance, o.statut, o.priorite,
               p.nom produit_nom, c.nom client_nom,
               CAST(CURRENT_DATE - o.date_echeance::date AS INTEGER) jours_retard
        FROM ordres_fabrication o
        JOIN produits p ON p.id = o.produit_id
        LEFT JOIN clients c ON c.id = o.client_id
        WHERE o.date_echeance < CURRENT_DATE
          AND o.statut NOT IN ('COMPLETED','CANCELLED')
        ORDER BY jours_retard DESC
        LIMIT 10
    """)

    # Coût revient moyen par produit (top 5)
    try:
        couts = q(db, """
            SELECT p.nom produit_nom,
                   COUNT(o.id) nb_ofs,
                   ROUND(AVG(
                     (SELECT COALESCE(SUM(ob.quantite_planifiee * m.prix_unitaire),0)
                      FROM of_bom ob JOIN materiaux m ON m.id=ob.materiau_id
                      WHERE ob.of_id = o.id)
                   ), 3) cout_mat_moyen
            FROM ordres_fabrication o
            JOIN produits p ON p.id = o.produit_id
            WHERE o.statut = 'COMPLETED'
            GROUP BY p.id ORDER BY nb_ofs DESC LIMIT 5
        """)
    except Exception:
        logger.error("analytics_production: SQL block failed, returning empty result", exc_info=True)
        couts = []

    # OF actifs par atelier
    ateliers = q(db, """
        SELECT atelier, COUNT(*) n, SUM(CASE WHEN statut='IN_PROGRESS' THEN 1 ELSE 0 END) en_cours
        FROM ordres_fabrication
        WHERE statut NOT IN ('COMPLETED','CANCELLED')
        GROUP BY atelier ORDER BY n DESC
    """)

    # Price evolution per product — all catalogue products, enriched with OF/snapshot history
    try:
        price_history = q(db, """
            SELECT
                p.nom                                                  AS nom,
                p.code                                                 AS code,
                COUNT(ois.of_id)                                       AS nb_ofs,
                ROUND(MIN(ois.produit_prix_unitaire)::numeric, 3)      AS prix_min,
                ROUND(AVG(ois.produit_prix_unitaire)::numeric, 3)      AS prix_moyen,
                ROUND(MAX(ois.produit_prix_unitaire)::numeric, 3)      AS prix_max,
                COALESCE(
                    (SELECT ois2.produit_prix_unitaire
                     FROM of_invoice_snapshot ois2
                     JOIN ordres_fabrication o2 ON o2.id = ois2.of_id
                     WHERE ois2.produit_nom = p.nom
                       AND ois2.produit_prix_unitaire > 0
                     ORDER BY o2.created_at DESC LIMIT 1),
                    p.prix_vente_ht
                )                                                      AS dernier_prix
            FROM produits p
            LEFT JOIN of_invoice_snapshot ois
                   ON ois.produit_nom = p.nom
                  AND ois.produit_prix_unitaire > 0
            GROUP BY p.id, p.nom, p.code, p.prix_vente_ht
            ORDER BY nb_ofs DESC, p.nom ASC
            LIMIT 30
        """)
    except Exception:
        logger.error("analytics_production: SQL block failed, returning empty result", exc_info=True)
        price_history = []

    # Variant breakdown — production volume + estimated revenue per configured
    # variant (configure-to-order snapshot on the OF).
    try:
        variants = q(db, """
            SELECT p.nom AS produit_nom, p.code AS produit_code,
                   o.variant_key,
                   COUNT(o.id)        AS nb_ofs,
                   SUM(o.quantite)    AS qte_totale,
                   ROUND(AVG(o.variant_price_delta)::numeric, 3)            AS delta_moyen,
                   ROUND(SUM(o.quantite * o.produit_prix_snapshot)::numeric, 3) AS ca_estime
            FROM ordres_fabrication o
            JOIN produits p ON p.id = o.produit_id
            WHERE o.variant_key IS NOT NULL AND o.variant_key <> ''
            GROUP BY p.id, p.nom, p.code, o.variant_key
            ORDER BY nb_ofs DESC, qte_totale DESC
            LIMIT 50
        """)
    except Exception:
        logger.error("analytics_production: SQL block failed, returning empty result", exc_info=True)
        variants = []

    return serialize({
        "par_mois": par_mois,
        "statuts": statuts,
        "retards": retards,
        "couts_produits": couts,
        "ateliers": ateliers,
        "price_history": price_history or [],
        "variants": variants or [],
    })


@router.get("/price-history", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "QUALITY_MANAGER"]))])
def analytics_price_history_detail(produit_nom: str = Query(...), db=Depends(get_db)):
    """Return individual OF price points for a given product (for chart rendering)."""
    points = q(db, """
        SELECT
            o.numero,
            TO_CHAR(o.created_at, 'DD/MM/YY') AS date_label,
            o.created_at                        AS date_sort,
            ROUND(ois.produit_prix_unitaire::numeric, 3) AS prix,
            o.quantite,
            o.statut
        FROM of_invoice_snapshot ois
        JOIN ordres_fabrication o ON o.id = ois.of_id
        WHERE ois.produit_nom = %s
          AND ois.produit_prix_unitaire > 0
        ORDER BY o.created_at ASC
    """, (produit_nom,))
    return serialize(points or [])


@router.get("/achats", dependencies=[Depends(require_roles_decorator(["ADMIN", "MANAGER", "FINANCE", "WAREHOUSE_MANAGER"]))])
def analytics_achats(db=Depends(get_db)):
    # Stock avec alertes
    stock = q(db, """
        SELECT nom, code, unite,
               stock_actuel, stock_minimum,
               ROUND(CASE WHEN stock_minimum>0
                     THEN stock_actuel/stock_minimum*100 ELSE 100 END, 0) pct,
               prix_unitaire,
               ROUND(GREATEST(stock_actuel, 0) * COALESCE(prix_wac, prix_unitaire, 0), 3) valeur_stock
        FROM materiaux
        ORDER BY
          CASE WHEN stock_minimum > 0
               THEN stock_actuel/stock_minimum ELSE 99 END ASC
    """)

    # Stock health distribution + total value
    stock_health = q(db, """
        SELECT
            COUNT(*) FILTER (WHERE stock_minimum > 0 AND stock_actuel <= stock_minimum)   AS critique,
            COUNT(*) FILTER (WHERE stock_minimum > 0 AND stock_actuel > stock_minimum
                                   AND stock_actuel < stock_minimum * 1.5)                AS bas,
            COUNT(*) FILTER (WHERE stock_minimum = 0 OR stock_actuel >= stock_minimum*1.5) AS ok,
            COUNT(*)                                                                        AS total,
            ROUND(COALESCE(SUM(GREATEST(stock_actuel, 0) * COALESCE(prix_wac, prix_unitaire, 0)), 0), 3)                        AS valeur_totale
        FROM materiaux
    """, fetch_one=True)

    # DAs par statut
    da_statuts = q(db, """
        SELECT statut, COUNT(*) n FROM demandes_achat GROUP BY statut
    """)

    # Open pipeline counts
    pipeline = q(db, """
        SELECT
            COUNT(*) FILTER (WHERE type='DA' AND statut IN ('PENDING','SOUMIS','CREATION')) AS da_pending,
            COUNT(*) FILTER (WHERE type='BC' AND statut='ENVOYE')                           AS bc_envoye,
            COUNT(*) FILTER (WHERE type='BR' AND statut='EN_ATTENTE')                       AS br_attente
        FROM (
            SELECT 'DA' type, statut FROM demandes_achat
            UNION ALL
            SELECT 'BC', statut FROM bons_commande
            UNION ALL
            SELECT 'BR', statut FROM bons_reception
        ) docs
    """, fetch_one=True)

    # Overdue BCs (past expected delivery date, not yet received)
    try:
        overdue = q(db, """
            SELECT COUNT(*) n FROM bons_commande
            WHERE date_livraison_prevue IS NOT NULL
              AND date_livraison_prevue < CURRENT_DATE
              AND statut NOT IN ('RECU','RECU_PARTIEL','ANNULE')
        """, fetch_one=True)
    except Exception:
        logger.error("analytics_achats: SQL block failed, returning empty result", exc_info=True)
        overdue = {"n": 0}

    # Monthly spend from confirmed BRs — last 12 months (FIXED: uses br_lignes prices, not bc_lignes)
    depenses_mensuelles = q(db, """
        SELECT TO_CHAR(br.date_reception, 'YYYY-MM')        AS mois,
               TO_CHAR(MIN(br.date_reception), 'Mon YYYY')  AS mois_label,
               COUNT(DISTINCT br.id)                         AS nb_brs,
               ROUND(COALESCE(SUM(brl.quantite_recue * brl.prix_unitaire_snapshot), 0), 3) AS montant
        FROM bons_reception br
        JOIN br_lignes brl ON brl.br_id = br.id
        WHERE br.statut IN ('COMPLET','PARTIEL')
          AND br.date_reception >= CURRENT_DATE - INTERVAL '12 MONTH'
        GROUP BY TO_CHAR(br.date_reception, 'YYYY-MM')
        ORDER BY mois
    """)

    # Top suppliers by actual spend (FIXED: uses br_lignes.prix_unitaire_snapshot)
    top_fournisseurs = q(db, """
        SELECT bc.fournisseur,
               COUNT(DISTINCT bc.id)                                                        AS nb_bc,
               ROUND(COALESCE(SUM(brl.quantite_recue * brl.prix_unitaire_snapshot), 0), 3) AS montant_total
        FROM bons_commande bc
        JOIN bons_reception br  ON br.bc_id  = bc.id
        JOIN br_lignes      brl ON brl.br_id = br.id
        WHERE br.statut IN ('COMPLET','PARTIEL')
        GROUP BY bc.fournisseur
        ORDER BY montant_total DESC
        LIMIT 8
    """)

    # Average delivery time in whole days (order date → reception date), last 90 days.
    # Both are dates: subtracting the order's creation time from a midnight reception date
    # gave negative delays for same-day receptions.
    try:
        delai = q(db, """
            SELECT ROUND(AVG(GREATEST(0,
                       br.date_reception::date - COALESCE(bc.date_commande, bc.created_at::date)
                   ))::numeric, 1) AS delai_moyen_jours,
                   COUNT(DISTINCT bc.id) AS nb_commandes
            FROM bons_commande bc
            JOIN bons_reception br ON br.bc_id = bc.id
            WHERE br.statut IN ('COMPLET','PARTIEL')
              AND br.date_reception IS NOT NULL
              AND bc.created_at >= NOW() - INTERVAL '90 DAYS'
        """, fetch_one=True)
    except Exception:
        logger.error("analytics_achats: SQL block failed, returning empty result", exc_info=True)
        delai = {"delai_moyen_jours": None, "nb_commandes": 0}

    # Recent stock movements
    mouvements = q(db, """
        SELECT ms.type, ms.quantite, ms.stock_avant, ms.stock_apres,
               ms.motif, ms.created_at,
               m.nom materiau_nom, m.unite,
               o.numero of_numero
        FROM mouvements_stock ms
        JOIN materiaux m ON m.id = ms.materiau_id
        LEFT JOIN ordres_fabrication o ON o.id = ms.of_id
        ORDER BY ms.created_at DESC LIMIT 15
    """)

    # BRs en attente
    try:
        brs_attente = q(db, """
            SELECT br.numero AS br_numero, br.created_at,
                   bc.numero AS bc_numero, bc.fournisseur,
                   da.numero da_numero
            FROM bons_reception br
            JOIN bons_commande bc ON bc.id = br.bc_id
            LEFT JOIN demandes_achat da ON da.id = bc.da_id
            WHERE br.statut = 'EN_ATTENTE'
            ORDER BY br.created_at DESC
        """)
    except Exception:
        logger.error("analytics_achats: SQL block failed, returning empty result", exc_info=True)
        brs_attente = []

    return serialize({
        "stock": stock,
        "stock_health": stock_health,
        "valeur_totale_stock": stock_health["valeur_totale"] if stock_health else 0,
        "da_statuts": da_statuts,
        "pipeline": pipeline,
        "overdue_bc": overdue["n"] if overdue else 0,
        "depenses_mensuelles": depenses_mensuelles,
        "top_fournisseurs": top_fournisseurs,
        "delai_livraison": delai,
        "mouvements": mouvements,
        "brs_attente": brs_attente,
    })


@router.get("/inventory", dependencies=[_OFFICE_DEPS])
def analytics_inventory(
    period: str = Query("month", pattern="^(week|month|year)$"),
    year: int | None = Query(None, ge=2000, le=2100),
    month: int | None = Query(None, ge=1, le=12),
    db=Depends(get_db)
):
    """Inventory movement timeline grouped by week, month, or year."""
    def next_month(value: date) -> date:
        anchor = value.replace(day=28) + timedelta(days=4)
        return anchor.replace(day=1)

    today = date.today()
    if period == "week":
        if year and month:
            start_date = date(year, month, 1)
            end_date = next_month(start_date)
            scope_label = f"{start_date.strftime('%B %Y')}"
        elif year:
            start_date = date(year, 1, 1)
            end_date = date(year + 1, 1, 1)
            scope_label = f"Année {year}"
        else:
            end_date = today + timedelta(days=1)
            start_date = end_date - timedelta(weeks=12)
            scope_label = "12 dernières semaines"
        date_trunc = "week"
        label_fmt = "IYYY-\"W\"IW"
    elif period == "month":
        if year:
            start_date = date(year, 1, 1)
            end_date = date(year + 1, 1, 1)
            scope_label = f"Année {year}"
        else:
            end_date = today + timedelta(days=1)
            start_date = end_date - timedelta(days=365)
            scope_label = "12 derniers mois"
        date_trunc = "month"
        label_fmt = "YYYY-MM"
    else:
        focus_year = year or today.year
        start_year = focus_year - 4
        start_date = date(start_year, 1, 1)
        end_date = date(focus_year + 1, 1, 1)
        scope_label = f"{start_year} - {focus_year}"
        date_trunc = "year"
        label_fmt = "YYYY"

    rows = q(db, """
        SELECT
            to_char(bucket_start, %s) AS period_label,
            bucket_start::date AS period_start,
            COUNT(*) AS mouvements,
            COUNT(DISTINCT materiau_id) AS materiaux,
            ROUND(SUM(CASE WHEN type='ENTREE' THEN quantite ELSE 0 END), 2) AS entree_qty,
            ROUND(SUM(CASE WHEN type='SORTIE' THEN quantite ELSE 0 END), 2) AS sortie_qty,
            ROUND(SUM(CASE
                WHEN type='ENTREE' THEN quantite
                WHEN type='SORTIE' THEN -quantite
                ELSE COALESCE(stock_apres - stock_avant, quantite)  -- AJUSTEMENT stores the counted stock, not the delta
            END), 2) AS net_qty
        FROM (
            SELECT
                date_trunc(%s, created_at) AS bucket_start,
                materiau_id,
                type,
                quantite,
                stock_avant,
                stock_apres
            FROM mouvements_stock
            WHERE created_at >= %s
              AND created_at < %s
        ) base
        GROUP BY bucket_start
        ORDER BY bucket_start ASC
    """, (label_fmt, date_trunc, start_date, end_date))

    summary = q(db, """
        SELECT
            COUNT(*) AS mouvements,
            COUNT(DISTINCT materiau_id) AS materiaux,
            ROUND(SUM(CASE WHEN type='ENTREE' THEN quantite ELSE 0 END), 2) AS entree_qty,
            ROUND(SUM(CASE WHEN type='SORTIE' THEN quantite ELSE 0 END), 2) AS sortie_qty,
            ROUND(SUM(CASE
                WHEN type='ENTREE' THEN quantite
                WHEN type='SORTIE' THEN -quantite
                ELSE COALESCE(stock_apres - stock_avant, quantite)  -- AJUSTEMENT stores the counted stock, not the delta
            END), 2) AS net_qty
        FROM mouvements_stock
        WHERE created_at >= %s
          AND created_at < %s
    """, (start_date, end_date), fetch_one=True)

    by_type = q(db, """
        SELECT type, COUNT(*) AS mouvements, ROUND(SUM(quantite), 2) AS quantite
        FROM mouvements_stock
        WHERE created_at >= %s
          AND created_at < %s
        GROUP BY type
        ORDER BY mouvements DESC
    """, (start_date, end_date))

    return serialize({
        "period": period,
        "year": year,
        "month": month,
        "scope_label": scope_label,
        "scope_start": start_date.isoformat(),
        "scope_end": end_date.isoformat(),
        "summary": summary,
        "timeline": rows,
        "by_type": by_type,
    })


@router.get("/operateurs", dependencies=[_PAY_DEPS])
def analytics_operateurs(db=Depends(get_db)):
    # Performance par opérateur
    try:
        perf = q(db, """
            SELECT o.id, o.nom, o.prenom, o.specialite,
                   COALESCE(o.role,'OPERATEUR') role,
                   o.taux_horaire, o.taux_piece, o.type_taux,
                   COUNT(DISTINCT oo.of_operation_id) total_ops,
                   SUM(CASE WHEN op.statut='COMPLETED' THEN 1 ELSE 0 END) ops_terminees,
                   SUM(op.duree_reelle) duree_totale_min,
                   COUNT(DISTINCT of2.id) ofs_impliques
            FROM operateurs o
            LEFT JOIN op_operateurs oo ON oo.operateur_id = o.id
            LEFT JOIN of_operations op ON op.id = oo.of_operation_id
            LEFT JOIN ordres_fabrication of2 ON of2.id = op.of_id
            WHERE o.actif = TRUE
            GROUP BY o.id ORDER BY ops_terminees DESC
        """)
    except Exception:
        logger.error("analytics_operateurs: SQL block failed, returning empty result", exc_info=True)
        perf = q(db, """
            SELECT o.id, o.nom, o.prenom, o.specialite,
                   'OPERATEUR' role,
                   o.taux_horaire, o.taux_piece, o.type_taux,
                   0 total_ops, 0 ops_terminees,
                   0 duree_totale_min, 0 ofs_impliques
            FROM operateurs o WHERE o.actif = TRUE ORDER BY o.nom
        """)

    # Répartition par spécialité
    specialites = q(db, """
        SELECT specialite, COUNT(*) n FROM operateurs
        WHERE actif = TRUE GROUP BY specialite ORDER BY n DESC
    """)

    # Coût MO par type opération
    try:
        cout_ops = q(db, """
            SELECT op.nom operation_nom,
                   COUNT(*) nb,
                   ROUND(AVG(op.duree_reelle),0) duree_moy_min,
                   ROUND(SUM(
                     CASE o2.type_taux
                       WHEN 'HORAIRE' THEN (op.duree_reelle/60) * o2.taux_horaire
                       WHEN 'PIECE'   THEN o2.taux_piece
                       ELSE (op.duree_reelle/60)*o2.taux_horaire + o2.taux_piece
                     END
                   ), 3) cout_total
            FROM of_operations op
            JOIN op_operateurs oo ON oo.of_operation_id = op.id
            JOIN operateurs o2 ON o2.id = oo.operateur_id
            WHERE op.statut = 'COMPLETED' AND op.duree_reelle > 0
            GROUP BY op.nom ORDER BY cout_total DESC LIMIT 8
        """)
    except Exception:
        logger.error("analytics_operateurs: SQL block failed, returning empty result", exc_info=True)
        cout_ops = []

    return serialize({
        "performance": perf,
        "specialites": specialites,
        "cout_par_operation": cout_ops
    })


@router.get("/business", dependencies=[_MONEY_DEPS])
def analytics_business(db=Depends(get_db)):
    """Business intelligence dashboard — revenue, costs, margins, projections."""
    try:
        # Revenue (CA): issued sales invoices minus validated credit notes, before tax
        # (utils/chiffre_affaires.py), the same rule as the dashboard and the month-end closing.
        revenue_mensuel = q(db, f"""
            SELECT TO_CHAR(DATE_TRUNC('month', m.d), 'YYYY-MM') AS mois,
                   TO_CHAR(MIN(m.d), 'Mon YY') AS mois_label,
                   ROUND(COALESCE(SUM(m.ht), 0), 3) AS montant,
                   SUM(m.facture) AS nb_factures, SUM(m.avoir) AS nb_avoirs
            FROM {CA_MOUVEMENTS} m
            WHERE m.d >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months'
            GROUP BY 1 ORDER BY 1
        """)
        ca = q(db, f"""
            SELECT COALESCE(SUM(ht) FILTER (WHERE DATE_TRUNC('year', d) = DATE_TRUNC('year', CURRENT_DATE)), 0) AS ytd,
                   COALESCE(SUM(facture) FILTER (WHERE DATE_TRUNC('year', d) = DATE_TRUNC('year', CURRENT_DATE)), 0) AS nb_ytd,
                   COALESCE(SUM(avoir) FILTER (WHERE DATE_TRUNC('year', d) = DATE_TRUNC('year', CURRENT_DATE)), 0) AS nb_av_ytd,
                   COALESCE(SUM(ht) FILTER (WHERE DATE_TRUNC('month', d) = DATE_TRUNC('month', CURRENT_DATE)), 0) AS mois,
                   COALESCE(SUM(facture) FILTER (WHERE DATE_TRUNC('month', d) = DATE_TRUNC('month', CURRENT_DATE)), 0) AS nb_mois,
                   COALESCE(SUM(avoir) FILTER (WHERE DATE_TRUNC('month', d) = DATE_TRUNC('month', CURRENT_DATE)), 0) AS nb_av_mois
            FROM {CA_MOUVEMENTS} m
        """, fetch_one=True) or {}

        # Material costs by month (BR receptions)
        depenses_mensuel = q(db, """
            SELECT TO_CHAR(DATE_TRUNC('month', br.date_reception), 'YYYY-MM') AS mois,
                   TO_CHAR(MIN(br.date_reception), 'Mon YY') AS mois_label,
                   ROUND(COALESCE(SUM(brl.quantite_recue * brl.prix_unitaire_snapshot), 0), 3) AS montant
            FROM bons_reception br
            JOIN br_lignes brl ON brl.br_id = br.id
            WHERE br.statut IN ('COMPLET','PARTIEL')
              AND br.date_reception >= NOW() - INTERVAL '12 months'
              AND brl.prix_unitaire_snapshot > 0
            GROUP BY 1 ORDER BY 1
        """)

        # Margin and cost: estimates saved on the work orders completed this year (sale value
        # minus estimated cost), so they cover manufactured orders only, not every invoice.
        ytd = q(db, """
            SELECT ROUND(COALESCE(SUM(ois.marge_brute_estime), 0), 3) AS marge_ytd,
                   ROUND(COALESCE(AVG(ois.marge_pourcentage), 0), 1)  AS marge_pct_ytd,
                   ROUND(COALESCE(SUM(ois.cost_total_estime), 0), 3)  AS cout_ytd,
                   COUNT(*) AS nb_ofs_ytd
            FROM ordres_fabrication o
            JOIN of_invoice_snapshot ois ON ois.of_id = o.id
            WHERE o.statut = 'COMPLETED'
              AND EXTRACT(YEAR FROM o.date_echeance) = EXTRACT(YEAR FROM NOW())
        """, fetch_one=True)

        # YTD material purchases
        achats_ytd = q(db, """
            SELECT ROUND(COALESCE(SUM(brl.quantite_recue * COALESCE(NULLIF(brl.prix_unitaire_snapshot, 0), brl.prix_unitaire, 0)), 0), 3) AS depenses_ytd
            FROM bons_reception br
            JOIN br_lignes brl ON brl.br_id = br.id
            WHERE br.statut IN ('COMPLET','PARTIEL')
              AND EXTRACT(YEAR FROM br.date_reception) = EXTRACT(YEAR FROM NOW())
        """, fetch_one=True)

        # Pipeline backlog (OFs in progress/approved)
        pipeline = q(db, """
            SELECT ROUND(COALESCE(SUM(ois.montant_vente_ht), 0), 3)   AS backlog_value,
                   ROUND(COALESCE(SUM(ois.marge_brute_estime), 0), 3) AS backlog_marge,
                   COUNT(*) AS of_count
            FROM ordres_fabrication o
            JOIN of_invoice_snapshot ois ON ois.of_id = o.id
            WHERE o.statut IN ('IN_PROGRESS','APPROVED','DRAFT')
        """, fetch_one=True)

        # Top products by revenue (last 12 months)
        top_produits = q(db, """
            SELECT p.nom,
                   COUNT(*) AS nb_ofs,
                   SUM(o.quantite) AS qte_totale,
                   ROUND(SUM(ois.montant_vente_ht), 3) AS ca_total,
                   ROUND(AVG(ois.marge_pourcentage), 1) AS marge_moy_pct
            FROM ordres_fabrication o
            JOIN produits p ON p.id = o.produit_id
            JOIN of_invoice_snapshot ois ON ois.of_id = o.id
            WHERE o.statut = 'COMPLETED'
              AND o.date_echeance >= NOW() - INTERVAL '12 months'
            GROUP BY p.nom
            ORDER BY ca_total DESC
            LIMIT 6
        """)

        # Projections: average invoiced per month over the last 3 complete months (the current month is partial)
        this_month = date.today().strftime("%Y-%m")
        recent3 = sorted([r for r in revenue_mensuel if r.get("mois") and r["mois"] < this_month], key=lambda x: x["mois"])[-3:]
        avg_mensuel = sum(float(r.get("montant") or 0) for r in recent3) / max(len(recent3), 1)

        revenue_ytd    = float(ca.get("ytd") or 0)
        depenses_ytd   = float((achats_ytd or {}).get("depenses_ytd") or 0)
        marge_ytd      = float((ytd or {}).get("marge_ytd") or 0)
        marge_pct      = float((ytd or {}).get("marge_pct_ytd") or 0)
        cout_ytd       = float((ytd or {}).get("cout_ytd") or 0)

        return serialize({
            "revenue_mensuel":     revenue_mensuel,
            "depenses_mensuel":    depenses_mensuel,
            "revenue_ytd":         revenue_ytd,
            "depenses_ytd":        depenses_ytd,
            "marge_ytd":           marge_ytd,
            "marge_pct_ytd":       marge_pct,
            "cout_ytd":            cout_ytd,
            "nb_ofs_ytd":          int((ytd or {}).get("nb_ofs_ytd") or 0),
            "nb_factures_ytd":     int(ca.get("nb_ytd") or 0),
            "revenue_mois":        float(ca.get("mois") or 0),
            "nb_factures_mois":    int(ca.get("nb_mois") or 0),
            "nb_avoirs_ytd":       int(ca.get("nb_av_ytd") or 0),
            "nb_avoirs_mois":      int(ca.get("nb_av_mois") or 0),
            "pipeline_value":      float((pipeline or {}).get("backlog_value") or 0),
            "pipeline_marge":      float((pipeline or {}).get("backlog_marge") or 0),
            "pipeline_count":      int((pipeline or {}).get("of_count") or 0),
            "top_produits":        top_produits,
            "projection_hebdo":    round(avg_mensuel / 4.33, 3),
            "projection_mensuelle": round(avg_mensuel, 3),
            "projection_annuelle": round(avg_mensuel * 12, 3),
        })
    except Exception as e:
        logger.error("analytics_business: SQL block failed, returning empty result", exc_info=True)
        return serialize({
            "revenue_mensuel":[], "depenses_mensuel":[], "revenue_ytd":0,
            "depenses_ytd":0, "marge_ytd":0, "marge_pct_ytd":0, "cout_ytd":0,
            "nb_ofs_ytd":0, "nb_factures_ytd":0, "revenue_mois":0, "nb_factures_mois":0, "nb_avoirs_ytd":0, "nb_avoirs_mois":0,
            "pipeline_value":0, "pipeline_marge":0, "pipeline_count":0,
            "top_produits":[], "projection_hebdo":0,
            "projection_mensuelle":0, "projection_annuelle":0,
        })


@router.get("/qualite", dependencies=[_OFFICE_DEPS])
def analytics_qualite(db=Depends(get_db)):
    # ── Contrôles qualité (par_mois) ─────────────────────────
    par_mois = []
    try:
        rows = q(db, """
            SELECT TO_CHAR(date_control, 'YYYY-MM') mois,
                   TO_CHAR(MIN(date_control), 'Mon YYYY') mois_label,
                   COUNT(*) total,
                   SUM(CASE WHEN statut='CONFORME' THEN 1 ELSE 0 END) conformes,
                   SUM(COALESCE(quantite_rebut, 0)) total_rebut,
                   SUM(COALESCE(quantite_controlée, 0)) total_controlees,
                   ROUND(SUM(CASE WHEN statut='CONFORME' THEN 1 ELSE 0 END)::NUMERIC
                         / NULLIF(COUNT(*), 0) * 100, 1) taux
            FROM controles_qualite
            WHERE date_control >= CURRENT_DATE - INTERVAL '6 MONTH'
            GROUP BY TO_CHAR(date_control, 'YYYY-MM')
            ORDER BY mois
        """)
        if rows is None:           par_mois = []
        elif isinstance(rows, dict): par_mois = [rows]
        else:                        par_mois = rows
    except Exception as e:
        logger.error("analytics_qualite: SQL block failed, returning empty result", exc_info=True)
        par_mois = []

    # ── KPIs contrôles ───────────────────────────────────────
    kpis = {}
    try:
        kpis = q(db, """
            SELECT
              COUNT(*) total_cq,
              SUM(CASE WHEN statut='CONFORME' THEN 1 ELSE 0 END) conformes,
              SUM(CASE WHEN statut='NON_CONFORME' THEN 1 ELSE 0 END) non_conformes,
              ROUND(SUM(CASE WHEN statut='CONFORME' THEN 1 ELSE 0 END)::NUMERIC
                    / NULLIF(COUNT(*), 0) * 100, 1) taux_global,
              SUM(COALESCE(quantite_rebut, 0)) total_rebut,
              SUM(COALESCE(quantite_controlée, 0)) total_controlees
            FROM controles_qualite
        """, fetch_one=True) or {}
    except Exception:
        logger.error("analytics_qualite: SQL block failed, returning empty result", exc_info=True)
        kpis = {}

    # ── NC KPIs ──────────────────────────────────────────────
    nc_kpis = {}
    try:
        nc_kpis = q(db, """
            SELECT
              COUNT(*) total_nc,
              SUM(CASE WHEN resultat IS NULL THEN 1 ELSE 0 END) ouvertes,
              SUM(CASE WHEN severite='CRITIQUE' AND date_resolution IS NULL THEN 1 ELSE 0 END) critiques,
              SUM(CASE WHEN severite='MAJEURE'  AND resultat IS NULL THEN 1 ELSE 0 END) majeures,
              SUM(CASE WHEN severite='MINEURE'  AND resultat IS NULL THEN 1 ELSE 0 END) mineures,
              ROUND(AVG(CASE WHEN date_resolution IS NOT NULL
                THEN EXTRACT(EPOCH FROM (date_resolution - date_detection)) / 86400 END), 1) delai_moy_jours
            FROM non_conformites
        """, fetch_one=True) or {}
    except Exception:
        logger.error("analytics_qualite: SQL block failed, returning empty result", exc_info=True)
        nc_kpis = {}

    # ── NC par sévérité ──────────────────────────────────────
    nc_par_severite = []
    try:
        rows = q(db, """
            SELECT severite, COUNT(*) n,
                   SUM(CASE WHEN resultat IS NULL THEN 1 ELSE 0 END) ouvertes
            FROM non_conformites
            GROUP BY severite ORDER BY
              CASE severite WHEN 'CRITIQUE' THEN 1 WHEN 'MAJEURE' THEN 2 ELSE 3 END
        """)
        if rows is None:           nc_par_severite = []
        elif isinstance(rows, dict): nc_par_severite = [rows]
        else:                        nc_par_severite = rows
    except Exception:
        logger.error("analytics_qualite: SQL block failed, returning empty result", exc_info=True)
        nc_par_severite = []

    # ── Types de défauts ─────────────────────────────────────
    defauts = []
    try:
        rows = q(db, """
            SELECT COALESCE(type_defaut,'Non précisé') type_defaut, COUNT(*) n
            FROM non_conformites
            GROUP BY type_defaut ORDER BY n DESC LIMIT 10
        """)
        if rows is None:           defauts = []
        elif isinstance(rows, dict): defauts = [rows]
        else:                        defauts = rows
    except Exception:
        logger.error("analytics_qualite: SQL block failed, returning empty result", exc_info=True)
        defauts = []

    # ── NCs ouvertes détaillées ──────────────────────────────
    nc_ouvertes = []
    try:
        rows = q(db, """
            SELECT nc.id, nc.nc_numero, nc.type_defaut, nc.description,
                   nc.severite AS gravite,
                   nc.action_corrective, nc.date_detection AS created_at,
                   of2.numero of_numero, p.nom produit_nom,
                   o.nom resp_nom, o.prenom resp_prenom,
                   CAST(CURRENT_DATE - nc.date_detection::date AS INTEGER) age_jours,
                   CASE nc.severite WHEN 'CRITIQUE' THEN 3 WHEN 'MAJEURE' THEN 7 ELSE 14 END sla_target,
                   CASE WHEN CAST(CURRENT_DATE - nc.date_detection::date AS INTEGER) >
                        CASE nc.severite WHEN 'CRITIQUE' THEN 3 WHEN 'MAJEURE' THEN 7 ELSE 14 END
                   THEN TRUE ELSE FALSE END sla_overdue
            FROM non_conformites nc
            LEFT JOIN ordres_fabrication of2 ON of2.id = nc.of_id
            LEFT JOIN produits p ON p.id = of2.produit_id
            LEFT JOIN operateurs o ON o.id = nc.responsable_id
            WHERE nc.resultat IS NULL
            ORDER BY
              CASE nc.severite WHEN 'CRITIQUE' THEN 1 WHEN 'MAJEURE' THEN 2 ELSE 3 END,
              nc.date_detection
        """)
        if rows is None:           nc_ouvertes = []
        elif isinstance(rows, dict): nc_ouvertes = [rows]
        else:                        nc_ouvertes = rows
    except Exception:
        logger.error("analytics_qualite: SQL block failed, returning empty result", exc_info=True)
        nc_ouvertes = []

    # ── Rebuts par produit (top 8) ───────────────────────────
    rebuts_produit = []
    try:
        rows = q(db, """
            SELECT p.nom produit_nom, SUM(cq.quantite_rebut) total_rebut, COUNT(cq.id) nb_cq
            FROM controles_qualite cq
            JOIN ordres_fabrication of_ ON of_.id = cq.of_id
            JOIN produits p ON p.id = of_.produit_id
            WHERE cq.quantite_rebut > 0
            GROUP BY p.nom ORDER BY total_rebut DESC LIMIT 8
        """)
        if rows is None:             rebuts_produit = []
        elif isinstance(rows, dict): rebuts_produit = [rows]
        else:                        rebuts_produit = rows
    except Exception:
        logger.error("analytics_qualite: SQL block failed, returning empty result", exc_info=True)
        rebuts_produit = []

    return {
        "par_mois":        par_mois,
        "defauts":         defauts,
        "nc_ouvertes":     nc_ouvertes,
        "nc_par_severite": nc_par_severite,
        "rebuts_produit":  rebuts_produit,
        "kpis":            dict(kpis)   if kpis   else {},
        "nc_kpis":         dict(nc_kpis) if nc_kpis else {},
    }


# ── Matériaux — prix WAC & historique ─────────────────────────────────────────

@router.get("/materiaux", dependencies=[_COSTS_DEPS])
def analytics_materiaux_list(db=Depends(get_db)):
    mats = q(db, """
        SELECT id, code, nom, unite, stock_actuel, stock_minimum,
               prix_unitaire,
               COALESCE(prix_wac, prix_unitaire, 0) AS prix_wac,
               stock_actuel * COALESCE(prix_wac, prix_unitaire, 0) AS stock_value
        FROM materiaux
        WHERE actif = TRUE OR actif IS NULL
        ORDER BY nom
    """)
    if mats is None:           return []
    if isinstance(mats, dict): return [mats]
    return mats


@router.get("/materiaux/{mat_id}", dependencies=[_COSTS_DEPS])
def analytics_materiau_detail(mat_id: int, db=Depends(get_db)):
    try:
        mat = q(db, """
            SELECT id, code, nom, unite, stock_actuel, stock_minimum,
                   prix_unitaire,
                   COALESCE(prix_wac, prix_unitaire, 0) AS prix_wac
            FROM materiaux WHERE id=%s
        """, (mat_id,), fetch_one=True)
        if not mat:
            return {"error": "Matériau non trouvé", "materiau": None, "mouvements": [], "stats": {}}

        rows = q(db, """
            SELECT type, quantite, stock_avant, stock_apres,
                   unit_cost, motif, document_type, reference,
                   created_at::date AS date, created_at
            FROM mouvements_stock
            WHERE materiau_id = %s
            ORDER BY created_at ASC
        """, (mat_id,))
        if rows is None:           rows = []
        elif isinstance(rows, dict): rows = [rows]

        wac = 0.0
        mouvements = []
        for mv in rows:
            qty     = float(mv.get('quantite') or 0)
            prix    = float(mv.get('unit_cost') or 0)
            s_avant = float(mv.get('stock_avant') or 0)
            s_apres = float(mv.get('stock_apres') or 0)

            if mv.get('type') == 'ENTREE' and prix > 0:
                new_stock = s_avant + qty
                wac = round((s_avant * wac + qty * prix) / new_stock, 4) if new_stock > 0 else prix

            mouvements.append({
                "date":          str(mv.get('date') or '')[:10],
                "created_at":    str(mv.get('created_at') or '')[:16],
                "type":          mv.get('type'),
                "quantite":      qty,
                "prix_unitaire": prix,
                "wac":           wac,
                "stock":         s_apres,
                "stock_value":   round(s_apres * wac, 3),
                "document_type": mv.get('document_type'),
                "reference":     mv.get('reference'),
                "motif":         mv.get('motif'),
            })

        entrees   = [m for m in mouvements if m['type'] == 'ENTREE' and m['prix_unitaire'] > 0]
        prix_min  = min((m['prix_unitaire'] for m in entrees), default=0)
        prix_max  = max((m['prix_unitaire'] for m in entrees), default=0)
        prix_last = entrees[-1]['prix_unitaire'] if entrees else 0
        stock_val = round(float(mat.get('stock_actuel') or 0) * wac, 3)

        return {
            "materiau":  dict(mat),
            "mouvements": mouvements,
            "stats": {
                "prix_min":    prix_min,
                "prix_max":    prix_max,
                "prix_last":   prix_last,
                "wac_actuel":  wac,
                "stock_value": stock_val,
                "nb_entrees":  len(entrees),
                "nb_sorties":  len([m for m in mouvements if m['type'] == 'SORTIE']),
            }
        }
    except Exception as e:
        logger.error("analytics_materiau_detail: SQL block failed, returning empty result", exc_info=True)
        return {"error": str(e), "materiau": None, "mouvements": [], "stats": {}}


# ── Supplier Scorecard ─────────────────────────────────────
@router.get("/fournisseurs", dependencies=[_SUPPLIERS_DEPS])
def analytics_fournisseurs(db=Depends(get_db), periode: str = "365"):
    """Supplier performance. periode = days (7/30/90/365)."""
    try:
        days = int(periode)
    except Exception:
        days = 365

    delivery = []
    try:
        rows = q(db, f"""
            SELECT
                bc.fournisseur,
                COUNT(DISTINCT bc.id) AS nb_commandes,
                COUNT(DISTINCT br.id) AS nb_receptions,
                ROUND(COALESCE(AVG(
                    CASE WHEN br.date_reception IS NOT NULL
                    THEN GREATEST(0, br.date_reception::date - COALESCE(bc.date_commande, bc.created_at::date))
                    END
                ), 0)::NUMERIC, 1) AS delai_moyen_jours,
                ROUND(100.0 * COUNT(DISTINCT CASE WHEN br.statut = 'COMPLET' THEN br.id END)
                    / NULLIF(COUNT(DISTINCT br.id), 0), 1) AS taux_reception_pct,
                SUM(CASE WHEN bc.date_livraison_prevue IS NOT NULL
                          AND br.date_reception IS NOT NULL
                          AND br.date_reception > bc.date_livraison_prevue THEN 1 ELSE 0 END) AS livraisons_en_retard
            FROM bons_commande bc
            LEFT JOIN bons_reception br ON br.bc_id = bc.id
            WHERE bc.statut NOT IN ('ANNULE','CANCELLED')
              AND bc.created_at >= NOW() - INTERVAL '{days} days'
            GROUP BY bc.fournisseur
            HAVING COUNT(DISTINCT bc.id) > 0
            ORDER BY nb_commandes DESC
            LIMIT 30
        """)
        delivery = rows if rows else []
    except Exception as e:
        logger.error(f"analytics_fournisseurs delivery error: {e}", exc_info=True)

    price_var = []
    try:
        rows = q(db, f"""
            SELECT
                bc.fournisseur,
                ROUND(AVG(brl.prix_unitaire)::NUMERIC, 3) AS prix_moyen_br,
                ROUND(100.0 * (AVG(brl.prix_unitaire) - AVG(COALESCE(m.prix_wac, m.prix_unitaire, 0)))
                    / NULLIF(AVG(COALESCE(m.prix_wac, m.prix_unitaire, 0)), 0), 1) AS variance_pct
            FROM bons_reception br
            JOIN bons_commande bc ON br.bc_id = bc.id
            JOIN br_lignes brl ON brl.br_id = br.id
            JOIN bc_lignes bcl ON brl.bc_ligne_id = bcl.id
            JOIN materiaux m ON bcl.materiau_id = m.id
            WHERE br.date_reception >= NOW() - INTERVAL '{days} days'
              AND brl.prix_unitaire > 0
            GROUP BY bc.fournisseur
        """)
        price_var = rows if rows else []
    except Exception as e:
        logger.error(f"analytics_fournisseurs price_var error: {e}", exc_info=True)

    nc_rate = []
    try:
        rows = q(db, f"""
            SELECT bc.fournisseur, COUNT(*) AS nb_nc
            FROM non_conformites nc
            JOIN ordres_fabrication of2 ON nc.of_id = of2.id
            JOIN bons_commande bc ON bc.fournisseur IS NOT NULL
            WHERE nc.date_detection >= NOW() - INTERVAL '{days} days'
              AND bc.created_at >= NOW() - INTERVAL '{days} days'
            GROUP BY bc.fournisseur
            LIMIT 15
        """)
        nc_rate = rows if rows else []
    except Exception as e:
        logger.error(f"analytics_fournisseurs nc_rate error: {e}", exc_info=True)

    pv_map = {r["fournisseur"]: r for r in price_var}
    nc_map = {r["fournisseur"]: r for r in nc_rate}
    merged = []
    for d in delivery:
        fname = d.get("fournisseur") or ""
        pv = pv_map.get(fname, {})
        nc = nc_map.get(fname, {})
        nb_cmds = int(d.get("nb_commandes") or 0)
        taux = float(d.get("taux_reception_pct") or 0)
        nb_nc = int(nc.get("nb_nc") or 0)
        taux_nc = round(nb_nc / nb_cmds * 100, 1) if nb_cmds else 0
        var_prix = float(pv.get("variance_pct") or 0)
        score = round(taux * 0.6 + max(0, 100 - abs(var_prix)) * 0.25 + max(0, 100 - taux_nc * 5) * 0.15, 1)
        merged.append({
            "fournisseur":        fname,
            "nb_commandes":       nb_cmds,
            "taux_livraison_pct": taux,
            "delai_moyen_jours":  float(d.get("delai_moyen_jours") or 0),
            "variance_prix_pct":  var_prix,
            "taux_nc_pct":        taux_nc,
            "score":              score,
        })
    merged.sort(key=lambda x: x["score"], reverse=True)
    return merged


# ── Cash Flow Projection ───────────────────────────────────
@router.get("/cashflow", dependencies=[_MONEY_DEPS])
def analytics_cashflow(db=Depends(get_db), periode: str = "90"):
    """Cash flow. periode = days (7/30/90/365)."""
    try:
        days = int(periode)
    except Exception:
        days = 90

    # ── Actual inflows: client payments received in the period ──
    # Unified encaissements (virement/chèque/espèces/traite), counted only when
    # not still pending/bounced, + facture-level cash receipts.
    entrees_rows = []
    try:
        entrees_rows += q(db, f"""
            SELECT DATE(date_paiement) AS d, SUM(COALESCE(montant,0)) AS m, COUNT(*) AS n
            FROM encaissements
            WHERE statut NOT IN ('EN_ATTENTE','REFUSE','ANNULE')
              AND date_paiement >= NOW() - INTERVAL '{days} days'
            GROUP BY DATE(date_paiement)
        """) or []
    except Exception as e:
        logger.error(f"analytics_cashflow entrees (enc): {e}", exc_info=True)
    try:
        entrees_rows += q(db, f"""
            SELECT DATE(date_recu) AS d, SUM(COALESCE(montant,0)) AS m, COUNT(*) AS n
            FROM encaissements_especes
            WHERE date_recu >= NOW() - INTERVAL '{days} days'
            GROUP BY DATE(date_recu)
        """) or []
    except Exception as e:
        logger.error(f"analytics_cashflow entrees (especes): {e}", exc_info=True)

    # ── Actual outflows (décaissements) in the period ──
    sorties_rows = []
    # (a) Supplier invoices actually paid (statut PAYEE, by real payment date)
    try:
        sorties_rows += q(db, f"""
            SELECT COALESCE(date_paiement, DATE(updated_at), date_facture) AS d,
                   SUM(COALESCE(montant_ttc,0)) AS m, COUNT(*) AS n,
                   COALESCE(fournisseur,'') AS tiers, 'FA' AS src
            FROM factures_achat fa
            WHERE statut = 'PAYEE'
              AND COALESCE(date_paiement, DATE(updated_at), date_facture) >= (NOW() - INTERVAL '{days} days')::date
              -- invoices settled through recorded supplier payments are counted by (c)
              AND NOT EXISTS (SELECT 1 FROM paiement_fournisseur_affectations a WHERE a.fa_id = fa.id)
              AND NOT EXISTS (SELECT 1 FROM avoir_fournisseur_affectations a WHERE a.fa_id = fa.id)
            GROUP BY COALESCE(date_paiement, DATE(updated_at), date_facture), fournisseur
        """) or []
    except Exception as e:
        logger.error(f"analytics_cashflow sorties (fa): {e}", exc_info=True)
        try: db.rollback()
        except Exception: pass
    # (c) Supplier payments actually out: cash/transfer on the payment day, cheques and
    #     traites when the bank debited them. Withholding (RETENUE) goes to the tax office, not here.
    try:
        sorties_rows += q(db, f"""
            SELECT COALESCE(l.date_debit, p.date_paiement) AS d, SUM(l.montant - l.montant_rejete) AS m, COUNT(*) AS n,
                   COALESCE(f.nom, '') AS tiers, 'PF' AS src
            FROM paiement_fournisseur_lignes l JOIN paiements_fournisseurs p ON p.id = l.paiement_id
            LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
            WHERE p.statut = 'VALIDE' AND l.methode IN ('ESPECES','VIREMENT','CHEQUE','TRAITE')
              AND l.statut = 'DEBITE'
              AND COALESCE(l.date_debit, p.date_paiement) >= (NOW() - INTERVAL '{days} days')::date
            GROUP BY COALESCE(l.date_debit, p.date_paiement), f.nom
        """) or []
    except Exception as e:
        logger.error(f"analytics_cashflow sorties (paiements fournisseurs): {e}", exc_info=True)
    # (b) Supplier bills of exchange (traites) honored — real cash out.
    #     A traite linked to an FA already marked PAYEE is skipped (FA counts it) → no double-count.
    try:
        sorties_rows += q(db, f"""
            SELECT COALESCE(l.date_encaisse, l.date_recu) AS d,
                   SUM(COALESCE(l.montant,0)) AS m, COUNT(*) AS n,
                   COALESCE(f.nom, l.destination_name, '') AS tiers, 'LC' AS src
            FROM lettres_change l
            LEFT JOIN fournisseurs f ON f.id = l.fournisseur_id
            WHERE (l.fournisseur_id IS NOT NULL OR l.destination_type = 'SUPPLIER' OR l.fa_id IS NOT NULL)
              AND l.statut IN ('ENCAISSE','PAYEE')
              AND COALESCE(l.date_encaisse, l.date_recu) >= (NOW() - INTERVAL '{days} days')::date
              AND NOT (l.fa_id IS NOT NULL AND EXISTS (
                    SELECT 1 FROM factures_achat fa WHERE fa.id = l.fa_id AND fa.statut = 'PAYEE'))
            GROUP BY COALESCE(l.date_encaisse, l.date_recu), COALESCE(f.nom, l.destination_name, '')
        """) or []
    except Exception as e:
        logger.error(f"analytics_cashflow sorties (lc): {e}", exc_info=True)

    # ── Pending outflows (commitments): open BCs + unpaid supplier invoices ──
    pending = 0.0
    try:
        r = q(db, """SELECT COALESCE(SUM(montant_total),0) AS m FROM bons_commande
                     WHERE statut NOT IN ('RECU','RECU_PARTIEL','ANNULE','CANCELLED')""", fetch_one=True)
        pending += float((r or {}).get("m") or 0)
    except Exception as e:
        logger.error(f"analytics_cashflow pending bc: {e}", exc_info=True)
    try:
        r = q(db, """SELECT COALESCE(SUM(montant_ttc - COALESCE(montant_paye,0)),0) AS m FROM factures_achat
                     WHERE statut NOT IN ('PAYEE','ANNULEE','ANNULE')""", fetch_one=True)
        # + cheques/traites issued but not debited yet
        r2 = q(db, """SELECT COALESCE(SUM(l.montant),0) AS m FROM paiement_fournisseur_lignes l
                      JOIN paiements_fournisseurs p ON p.id = l.paiement_id
                      WHERE p.statut='VALIDE' AND l.statut='EMIS'""", fetch_one=True)
        pending += float((r2 or {}).get("m") or 0)
        pending += float((r or {}).get("m") or 0)
    except Exception as e:
        logger.error(f"analytics_cashflow pending fa: {e}", exc_info=True)

    total_entrees = sum(float(r.get("m") or 0) for r in entrees_rows)
    total_sorties = sum(float(r.get("m") or 0) for r in sorties_rows)
    en_attente    = round(pending, 3)

    flux = []
    for r in entrees_rows:
        flux.append({
            "date": str(r.get("d") or ""), "type": "ENTREE", "numero": "ENC",
            "tiers": "Encaissement client", "montant": float(r.get("m") or 0),
            "statut": "Reçu", "mois": str(r.get("d") or "")[:7],
        })
    for r in sorties_rows:
        flux.append({
            "date": str(r.get("d") or ""), "type": "SORTIE", "numero": r.get("src") or "FA",
            "tiers": r.get("tiers") or "", "montant": float(r.get("m") or 0),
            "statut": "Payée", "mois": str(r.get("d") or "")[:7],
        })
    flux.sort(key=lambda x: x["date"])

    return {
        "summary": {
            "total_sorties": round(total_sorties, 3),
            "total_entrees": round(total_entrees, 3),
            "solde_net":     round(total_entrees - total_sorties, 3),
            "en_attente":    round(en_attente, 3),
        },
        "flux": flux,
    }


# ── OEE (Overall Equipment Effectiveness) ─────────────────
@router.get("/oee", dependencies=[_OFFICE_DEPS])
def analytics_oee(db=Depends(get_db), periode: str = "30"):
    """OEE per machine. periode = days (7/30/90/365)."""
    try:
        days = int(periode)
    except Exception:
        days = 30

    machines = []
    try:
        rows = q(db, f"""
            SELECT
                m.id, m.code, m.nom, m.atelier,
                ROUND(100.0 - COALESCE(
                    (SELECT SUM(COALESCE(om.duree_estimee, 8))
                     FROM ordres_maintenance om
                     WHERE om.machine_id = m.id
                       AND om.statut IN ('EN_COURS','PLANIFIE','TERMINE')
                       AND om.date_planifiee >= NOW() - INTERVAL '{days} days')
                     / NULLIF({days}.0 * 8, 0) * 100,
                0), 1) AS disponibilite_pct,
                (SELECT COUNT(*) FROM ordres_maintenance om
                 WHERE om.machine_id = m.id
                   AND om.date_planifiee >= NOW() - INTERVAL '{days} days') AS nb_maintenances,
                (SELECT COUNT(*) FROM of_operations oo
                 WHERE oo.machine_id = m.id
                   AND oo.statut = 'COMPLETED'
                   AND COALESCE(oo.fin, oo.debut) >= NOW() - INTERVAL '{days} days') AS ops_completes,
                (SELECT COUNT(*) FROM ordres_maintenance om
                 WHERE om.machine_id = m.id
                   AND om.type_maintenance IN ('CORRECTIVE','URGENCE')
                   AND om.date_planifiee >= NOW() - INTERVAL '{days} days') AS pannes
            FROM machines m
            WHERE m.actif = TRUE OR m.actif IS NULL
            ORDER BY m.atelier, m.nom
        """)
        machines = rows if rows else []
        for m in machines:
            if m:
                m["oee_pct"] = m.get("disponibilite_pct") or 0
    except Exception as e:
        logger.error(f"analytics_oee machines error: {e}", exc_info=True)

    trend = []
    try:
        rows = q(db, f"""
            SELECT
                TO_CHAR(date_planifiee, 'YYYY-MM') AS mois,
                type_maintenance,
                COUNT(*) AS n,
                SUM(COALESCE(duree_estimee, 0)) AS heures
            FROM ordres_maintenance
            WHERE date_planifiee >= NOW() - INTERVAL '{max(days, 90)} days'
            GROUP BY 1, 2 ORDER BY 1, 2
        """)
        trend = rows if rows else []
    except Exception as e:
        logger.error(f"analytics_oee trend error: {e}", exc_info=True)

    return {"machines": machines, "trend": trend}


# ── Fournisseur Drill-Down ────────────────────────────────
@router.get("/fournisseurs/{fournisseur}/bcs", dependencies=[_SUPPLIERS_DEPS])
def fournisseur_bcs(fournisseur: str, db=Depends(get_db)):
    """All BCs + BRs for a given supplier, newest first."""
    bcs = q(db, """
        SELECT
            bc.id, bc.numero AS bc_numero, bc.statut AS bc_statut,
            bc.created_at, bc.date_livraison_prevue,
            bc.notes,
            COALESCE(
                (SELECT SUM(brl.prix_unitaire * brl.quantite_recue)
                 FROM br_lignes brl
                 JOIN bons_reception br ON br.id = brl.br_id
                 WHERE br.bc_id = bc.id), 0
            ) AS montant_recu,
            (SELECT COUNT(*) FROM bons_reception WHERE bc_id = bc.id) AS nb_br,
            (SELECT COUNT(*) FROM bons_reception WHERE bc_id = bc.id AND statut = 'COMPLET') AS nb_br_complet,
            (SELECT json_agg(json_build_object(
                'id', br.id, 'numero', br.numero, 'statut', br.statut,
                'date_reception', br.date_reception
            ) ORDER BY br.date_reception DESC)
             FROM bons_reception br WHERE br.bc_id = bc.id) AS receptions
        FROM bons_commande bc
        WHERE bc.fournisseur = %s
        ORDER BY bc.created_at DESC
        LIMIT 50
    """, (fournisseur,)) or []

    lignes = q(db, """
        SELECT bcl.bc_id, bcl.description, bcl.unite, bcl.quantite,
               m.nom AS materiau_nom
        FROM bc_lignes bcl
        LEFT JOIN materiaux m ON m.id = bcl.materiau_id
        WHERE bcl.bc_id IN (
            SELECT id FROM bons_commande WHERE fournisseur = %s LIMIT 50
        )
        ORDER BY bcl.bc_id, bcl.id
    """, (fournisseur,)) or []

    lignes_by_bc = {}
    for l in lignes:
        lignes_by_bc.setdefault(l["bc_id"], []).append(l)

    result = []
    for bc in bcs:
        bc = dict(bc)
        bc["lignes"] = lignes_by_bc.get(bc["id"], [])
        result.append(bc)

    return result


# ── Document Traceability ─────────────────────────────────
@router.get("/traceabilite/{entity_type}/{entity_id}", dependencies=[_OFFICE_DEPS])
def get_traceabilite(entity_type: str, entity_id: int, db=Depends(get_db)):
    """Get all linked documents for any entity (OF, DA, BC, BR, FA, BL, NC)."""
    links = []
    entity_type = entity_type.upper()

    try:
        if entity_type == "OF":
            rows = q(db, """
                SELECT 'DA' type, da.id, da.numero, da.statut, da.created_at
                FROM demandes_achat da WHERE da.of_id = %s
                UNION ALL
                SELECT 'BL', bl.id, bl.numero, bl.statut, bl.created_at
                FROM bons_livraison bl WHERE bl.of_id = %s
                UNION ALL
                SELECT 'NC', nc.id, nc.nc_numero, COALESCE(nc.resultat,'OUVERTE'), nc.date_detection
                FROM non_conformites nc WHERE nc.of_id = %s
                ORDER BY created_at
            """, (entity_id, entity_id, entity_id))
            links = rows if rows else []

        elif entity_type == "DA":
            rows = q(db, """
                SELECT 'BC' type, bc.id, bc.numero, bc.statut, bc.created_at
                FROM bons_commande bc WHERE bc.da_id = %s
                UNION ALL
                SELECT 'BR', br.id, br.numero, br.statut, br.created_at
                FROM bons_reception br
                JOIN bons_commande bc ON br.bc_id = bc.id
                WHERE bc.da_id = %s
                ORDER BY created_at
            """, (entity_id, entity_id))
            links = rows if rows else []

        elif entity_type == "BC":
            rows = q(db, """
                SELECT 'BR' type, br.id, br.numero, br.statut, br.created_at
                FROM bons_reception br WHERE br.bc_id = %s
                UNION ALL
                SELECT 'FA', fa.id, fa.numero, fa.statut, fa.created_at
                FROM factures_achat fa WHERE fa.bc_id = %s
                ORDER BY created_at
            """, (entity_id, entity_id))
            links = rows if rows else []

        elif entity_type == "BR":
            rows = q(db, """
                SELECT 'FA' type, fa.id, fa.numero, fa.statut, fa.created_at
                FROM factures_achat fa
                JOIN bons_commande bc ON fa.bc_id = bc.id
                JOIN bons_reception br ON br.bc_id = bc.id
                WHERE br.id = %s
                ORDER BY created_at
            """, (entity_id,))
            links = rows if rows else []

        elif entity_type == "FA":
            rows = q(db, """
                SELECT 'BC' AS type, bc.id, bc.numero, bc.statut, bc.created_at
                FROM bons_commande bc
                JOIN factures_achat fa ON fa.bc_id = bc.id
                WHERE fa.id = %s
                UNION ALL
                SELECT 'BR', br.id, br.numero, br.statut, br.created_at
                FROM bons_reception br
                JOIN bons_commande bc ON br.bc_id = bc.id
                JOIN factures_achat fa ON fa.bc_id = bc.id
                WHERE fa.id = %s
                UNION ALL
                SELECT 'LC', lc.id, COALESCE(lc.numero, 'LC-' || lc.id::text),
                       lc.statut, lc.created_at
                FROM lettres_change lc
                WHERE lc.fa_id = %s
                ORDER BY created_at
            """, (entity_id, entity_id, entity_id))
            links = rows if rows else []

    except Exception as e:
        logger.error("get_traceabilite: SQL block failed, returning empty result", exc_info=True)
        return {"links": [], "error": str(e)}

    result = []
    for r in links:
        d = dict(r)
        if hasattr(d.get('created_at'), 'isoformat'):
            d['created_at'] = d['created_at'].isoformat()
        result.append(d)

    return {"entity_type": entity_type, "entity_id": entity_id, "links": result}


# ── Smart Alerts Center ────────────────────────────────────────────────────────
@router.get("/alerts", dependencies=[_OFFICE_DEPS])
def analytics_alerts(db=Depends(get_db)):
    """Aggregate critical signals from all modules into a ranked alert list."""
    alerts = []

    def _add(category, level, title, message, action, link):
        alerts.append({"category": category, "level": level, "title": title,
                        "message": message, "action": action, "action_link": link})

    # 1. Predictive stock depletion (avg daily consumption last 30 days)
    try:
        stocks = q(db, """
            WITH daily_out AS (
                SELECT materiau_id,
                       SUM(quantite) / NULLIF(COUNT(DISTINCT DATE(created_at)), 0) AS avg_daily
                FROM mouvements_stock
                WHERE type = 'SORTIE' AND created_at >= NOW() - INTERVAL '30 days'
                GROUP BY materiau_id
            )
            SELECT m.id, m.nom, m.code, m.unite,
                   m.stock_actuel, m.stock_minimum,
                   COALESCE(d.avg_daily, 0) AS avg_daily_consumption,
                   CASE WHEN COALESCE(d.avg_daily, 0) > 0
                        THEN ROUND(m.stock_actuel / d.avg_daily)
                        ELSE NULL END AS days_remaining
            FROM materiaux m
            LEFT JOIN daily_out d ON d.materiau_id = m.id
            WHERE (m.actif = TRUE OR m.actif IS NULL) AND m.stock_minimum > 0
              AND (m.stock_actuel <= m.stock_minimum
                   OR (COALESCE(d.avg_daily,0) > 0 AND m.stock_actuel / d.avg_daily < 14))
            ORDER BY days_remaining ASC NULLS LAST
            LIMIT 20
        """)
        for s in (stocks or []):
            days = s.get("days_remaining")
            stock_act = float(s.get("stock_actuel") or 0)
            stock_min = float(s.get("stock_minimum") or 0)
            if days is not None and float(days) <= 3:
                level, msg = "CRITIQUE", f"Rupture dans {int(float(days))} jour(s)"
            elif days is not None and float(days) <= 7:
                level, msg = "ATTENTION", f"Stock épuisé dans {int(float(days))} jours"
            elif days is not None and float(days) <= 14:
                level, msg = "INFO", f"À commander dans {int(float(days))} jours"
            elif stock_act <= stock_min:
                level, msg = "CRITIQUE", f"Stock sous minimum ({stock_act}/{stock_min} {s.get('unite','')})"
            else:
                continue
            avg = float(s.get("avg_daily_consumption") or 0)
            _add("STOCK", level, s.get("nom", "—"), f"{msg} · Conso moy: {round(avg,2)}/j", "Créer une DA", "achats")
    except Exception as e:
        logger.error(f"alerts/stock: {e}", exc_info=True)

    # 2. OFs en retard
    try:
        retards = q(db, """
            SELECT o.numero, o.priorite, c.nom client_nom,
                   CAST(CURRENT_DATE - o.date_echeance::date AS INTEGER) jours_retard
            FROM ordres_fabrication o
            LEFT JOIN clients c ON c.id = o.client_id
            WHERE o.date_echeance < CURRENT_DATE AND o.statut NOT IN ('COMPLETED','CANCELLED')
            ORDER BY jours_retard DESC LIMIT 10
        """)
        for r in (retards or []):
            j = int(r.get("jours_retard") or 0)
            lv = "CRITIQUE" if j > 7 or r.get("priorite") == "URGENT" else "ATTENTION"
            _add("PRODUCTION", lv,
                 f"OF {r.get('numero')} — {j}j de retard",
                 f"Client: {r.get('client_nom') or 'Interne'} · Priorité: {r.get('priorite','NORMAL')}",
                 "Voir les OFs", "production")
    except Exception as e:
        logger.error(f"alerts/retards: {e}", exc_info=True)

    # 3. NCs critiques/majeures ouvertes hors SLA
    try:
        ncs = q(db, """
            SELECT nc_numero, severite, type_defaut,
                   CAST(CURRENT_DATE - COALESCE(date_detection, date_resolution, NOW())::date AS INTEGER) age_jours
            FROM non_conformites
            WHERE resultat IS NULL AND severite IN ('CRITIQUE','MAJEURE')
            ORDER BY CASE severite WHEN 'CRITIQUE' THEN 1 ELSE 2 END, age_jours DESC
            LIMIT 10
        """)
        for nc in (ncs or []):
            age = int(nc.get("age_jours") or 0)
            sev = nc.get("severite")
            sla = 3 if sev == "CRITIQUE" else 7
            lv = "CRITIQUE" if age > sla else "ATTENTION"
            _add("QUALITE", lv,
                 f"NC {nc.get('nc_numero')} — {sev}",
                 f"{nc.get('type_defaut') or 'Sans type'} · Ouverte depuis {age}j (SLA: {sla}j)",
                 "Voir qualité", "analytics-qualite")
    except Exception as e:
        logger.error(f"alerts/nc: {e}", exc_info=True)

    # 4. BCs en retard de livraison
    try:
        bcs = q(db, """
            SELECT numero, fournisseur,
                   CAST(CURRENT_DATE - date_livraison_prevue::date AS INTEGER) jours_retard
            FROM bons_commande
            WHERE date_livraison_prevue IS NOT NULL AND date_livraison_prevue < CURRENT_DATE
              AND statut NOT IN ('RECU','RECU_PARTIEL','ANNULE','CANCELLED')
            ORDER BY jours_retard DESC LIMIT 10
        """)
        for bc in (bcs or []):
            j = int(bc.get("jours_retard") or 0)
            lv = "CRITIQUE" if j >= 7 else "ATTENTION"
            _add("ACHATS", lv,
                 f"BC {bc.get('numero')} — {j}j de retard",
                 f"Fournisseur: {bc.get('fournisseur') or '—'}",
                 "Voir achats", "achats")
    except Exception as e:
        logger.error(f"alerts/bcs: {e}", exc_info=True)

    # 5. Taux conformité ce mois vs mois dernier (chute > 5 pts)
    try:
        qm = q(db, """
            SELECT
                ROUND(AVG(CASE WHEN date_control >= DATE_TRUNC('month', NOW())
                          THEN CASE WHEN statut='CONFORME' THEN 100.0 ELSE 0 END END), 1) cur,
                ROUND(AVG(CASE WHEN date_control >= DATE_TRUNC('month', NOW()) - INTERVAL '1 month'
                               AND date_control < DATE_TRUNC('month', NOW())
                          THEN CASE WHEN statut='CONFORME' THEN 100.0 ELSE 0 END END), 1) prev
            FROM controles_qualite
        """, fetch_one=True)
        if qm:
            cur, prev = float(qm.get("cur") or 0), float(qm.get("prev") or 0)
            if prev > 0 and cur < prev - 5:
                _add("QUALITE", "ATTENTION",
                     f"Conformité en baisse: {cur}% vs {prev}% (M-1)",
                     f"Chute de {round(prev - cur, 1)} points ce mois",
                     "Voir qualité", "analytics-qualite")
    except Exception as e:
        logger.error(f"alerts/qc_mom: {e}", exc_info=True)

    # 6. Fournisseurs avec taux livraison < 60% (≥3 commandes sur 90j)
    try:
        low = q(db, """
            SELECT bc.fournisseur,
                   COUNT(DISTINCT bc.id) nb_bc,
                   ROUND(100.0 * COUNT(DISTINCT CASE WHEN br.statut='COMPLET' THEN br.id END)
                       / NULLIF(COUNT(DISTINCT br.id), 0), 1) taux
            FROM bons_commande bc
            LEFT JOIN bons_reception br ON br.bc_id = bc.id
            WHERE bc.created_at >= NOW() - INTERVAL '90 days'
              AND bc.statut NOT IN ('ANNULE','CANCELLED')
            GROUP BY bc.fournisseur
            HAVING COUNT(DISTINCT bc.id) >= 3
               AND ROUND(100.0 * COUNT(DISTINCT CASE WHEN br.statut='COMPLET' THEN br.id END)
                       / NULLIF(COUNT(DISTINCT br.id), 0), 1) < 60
        """)
        for s in (low or []):
            _add("FOURNISSEUR", "ATTENTION",
                 f"{s.get('fournisseur')} — performance faible",
                 f"Taux livraison: {s.get('taux')}% sur {s.get('nb_bc')} commandes (90j)",
                 "Voir scorecard", "analytics-fournisseurs")
    except Exception as e:
        logger.error(f"alerts/suppliers: {e}", exc_info=True)

    order = {"CRITIQUE": 0, "ATTENTION": 1, "INFO": 2}
    alerts.sort(key=lambda x: order.get(x.get("level", "INFO"), 3))

    # Full predictive stock table
    stock_predictions = []
    try:
        preds = q(db, """
            WITH daily_out AS (
                SELECT materiau_id,
                       SUM(quantite) / NULLIF(COUNT(DISTINCT DATE(created_at)), 0) AS avg_daily
                FROM mouvements_stock
                WHERE type='SORTIE' AND created_at >= NOW() - INTERVAL '30 days'
                GROUP BY materiau_id
            )
            SELECT m.id, m.nom, m.code, m.unite,
                   ROUND(m.stock_actuel::numeric, 2) AS stock_actuel,
                   ROUND(m.stock_minimum::numeric, 2) AS stock_minimum,
                   ROUND(COALESCE(d.avg_daily, 0)::numeric, 2) AS avg_daily_consumption,
                   CASE WHEN COALESCE(d.avg_daily, 0) > 0
                        THEN ROUND(m.stock_actuel / d.avg_daily)
                        ELSE NULL END AS days_remaining,
                   ROUND((m.stock_actuel * COALESCE(m.prix_wac, m.prix_unitaire, 0))::numeric, 3) AS stock_value
            FROM materiaux m
            LEFT JOIN daily_out d ON d.materiau_id = m.id
            WHERE (m.actif = TRUE OR m.actif IS NULL) AND m.stock_minimum > 0
            ORDER BY days_remaining ASC NULLS LAST
            LIMIT 30
        """)
        stock_predictions = [dict(r) for r in (preds or [])]
    except Exception as e:
        logger.error(f"alerts/predictions: {e}", exc_info=True)

    return serialize({
        "alerts": alerts,
        "total": len(alerts),
        "critique": sum(1 for a in alerts if a.get("level") == "CRITIQUE"),
        "attention": sum(1 for a in alerts if a.get("level") == "ATTENTION"),
        "info": sum(1 for a in alerts if a.get("level") == "INFO"),
        "stock_predictions": stock_predictions,
    })


# ── Month-over-Month Deltas ────────────────────────────────────────────────────
@router.get("/mom", dependencies=[_MONEY_DEPS])
def analytics_mom(db=Depends(get_db)):
    """Month-over-month percentage deltas for all key metrics."""

    def pct(cur, prev):
        c, p = float(cur or 0), float(prev or 0)
        if p == 0:
            return None
        return round((c - p) / p * 100, 1)

    result = {}

    try:
        r = q(db, """
            SELECT
                SUM(CASE WHEN DATE_TRUNC('month',created_at)=DATE_TRUNC('month',NOW()) THEN 1 ELSE 0 END) tc,
                SUM(CASE WHEN DATE_TRUNC('month',created_at)=DATE_TRUNC('month',NOW())-INTERVAL'1 month' THEN 1 ELSE 0 END) tp,
                SUM(CASE WHEN DATE_TRUNC('month',created_at)=DATE_TRUNC('month',NOW()) AND statut='COMPLETED' THEN 1 ELSE 0 END) cc,
                SUM(CASE WHEN DATE_TRUNC('month',created_at)=DATE_TRUNC('month',NOW())-INTERVAL'1 month' AND statut='COMPLETED' THEN 1 ELSE 0 END) cp,
                SUM(CASE WHEN DATE_TRUNC('month',created_at)=DATE_TRUNC('month',NOW()) AND statut NOT IN ('COMPLETED','CANCELLED')
                         AND date_echeance < CURRENT_DATE THEN 1 ELSE 0 END) rc,
                SUM(CASE WHEN DATE_TRUNC('month',created_at)=DATE_TRUNC('month',NOW())-INTERVAL'1 month' AND statut NOT IN ('COMPLETED','CANCELLED')
                         AND date_echeance < CURRENT_DATE THEN 1 ELSE 0 END) rp
            FROM ordres_fabrication
        """, fetch_one=True) or {}
        result["production"] = {
            "total_delta": pct(r.get("tc"), r.get("tp")),
            "completes_delta": pct(r.get("cc"), r.get("cp")),
            "retards_delta": pct(r.get("rc"), r.get("rp")),
            "total_cur": int(r.get("tc") or 0),
            "completes_cur": int(r.get("cc") or 0),
        }
    except Exception:
        logger.error("analytics_mom: SQL block failed, returning empty result", exc_info=True)
        result["production"] = {}

    try:
        r = q(db, """
            SELECT
                SUM(CASE WHEN DATE_TRUNC('month',br.date_reception)=DATE_TRUNC('month',NOW())
                         THEN brl.quantite_recue*brl.prix_unitaire_snapshot ELSE 0 END) dep_c,
                SUM(CASE WHEN DATE_TRUNC('month',br.date_reception)=DATE_TRUNC('month',NOW())-INTERVAL'1 month'
                         THEN brl.quantite_recue*brl.prix_unitaire_snapshot ELSE 0 END) dep_p
            FROM bons_reception br
            JOIN br_lignes brl ON brl.br_id=br.id
            WHERE br.statut IN ('COMPLET','PARTIEL')
        """, fetch_one=True) or {}
        result["achats"] = {
            "depenses_delta": pct(r.get("dep_c"), r.get("dep_p")),
            "dep_cur": round(float(r.get("dep_c") or 0), 2),
        }
    except Exception:
        logger.error("analytics_mom: SQL block failed, returning empty result", exc_info=True)
        result["achats"] = {}

    try:
        r = q(db, """
            SELECT
                ROUND(AVG(CASE WHEN date_control>=DATE_TRUNC('month',NOW())
                          THEN CASE WHEN statut='CONFORME' THEN 100.0 ELSE 0 END END),1) tc,
                ROUND(AVG(CASE WHEN date_control>=DATE_TRUNC('month',NOW())-INTERVAL'1 month'
                               AND date_control<DATE_TRUNC('month',NOW())
                          THEN CASE WHEN statut='CONFORME' THEN 100.0 ELSE 0 END END),1) tp,
                SUM(CASE WHEN date_control>=DATE_TRUNC('month',NOW()) THEN COALESCE(quantite_rebut,0) ELSE 0 END) rc,
                SUM(CASE WHEN date_control>=DATE_TRUNC('month',NOW())-INTERVAL'1 month'
                         AND date_control<DATE_TRUNC('month',NOW()) THEN COALESCE(quantite_rebut,0) ELSE 0 END) rp
            FROM controles_qualite
        """, fetch_one=True) or {}
        tc, tp = float(r.get("tc") or 0), float(r.get("tp") or 0)
        result["qualite"] = {
            "taux_delta": round(tc - tp, 1) if tp > 0 else None,
            "rebuts_delta": pct(r.get("rc"), r.get("rp")),
            "taux_cur": tc,
        }
    except Exception:
        logger.error("analytics_mom: SQL block failed, returning empty result", exc_info=True)
        result["qualite"] = {}

    try:
        r = q(db, """
            SELECT
                SUM(CASE WHEN DATE_TRUNC('month',COALESCE(op.fin, op.debut))=DATE_TRUNC('month',NOW()) AND op.statut='COMPLETED' THEN 1 ELSE 0 END) oc,
                SUM(CASE WHEN DATE_TRUNC('month',COALESCE(op.fin, op.debut))=DATE_TRUNC('month',NOW())-INTERVAL'1 month' AND op.statut='COMPLETED' THEN 1 ELSE 0 END) op2
            FROM of_operations op
        """, fetch_one=True) or {}
        result["operateurs"] = {
            "ops_delta": pct(r.get("oc"), r.get("op2")),
            "ops_cur": int(r.get("oc") or 0),
        }
    except Exception:
        logger.error("analytics_mom: SQL block failed, returning empty result", exc_info=True)
        result["operateurs"] = {}

    return result
