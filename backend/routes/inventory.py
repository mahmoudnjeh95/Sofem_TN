"""SOFEM MES v6.0 — Inventory Routes"""

from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Query

from auth import require_any_role
from database import get_db, q, serialize

router = APIRouter(prefix="/api/inventory", tags=["inventory"])


def _next_month(value: date) -> date:
    anchor = value.replace(day=28) + timedelta(days=4)
    return anchor.replace(day=1)


def _resolve_scope(period: str, year: Optional[int], month: Optional[int]):
    today = date.today()

    if period == "week":
        if year and month:
            start_date = date(year, month, 1)
            end_date = _next_month(start_date)
            scope_label = f"Semaines de {start_date.strftime('%B %Y')}"
        elif year:
            start_date = date(year, 1, 1)
            end_date = date(year + 1, 1, 1)
            scope_label = f"Année {year}"
        else:
            end_date = today + timedelta(days=1)
            start_date = end_date - timedelta(weeks=12)
            scope_label = "12 dernières semaines"
        date_trunc = "week"
        label_fmt = 'IYYY-"W"IW'
    elif period == "month":
        if year and month:
            start_date = date(year, month, 1)
            end_date = _next_month(start_date)
            scope_label = f"{start_date.strftime('%B %Y')}"
        elif year:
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

    return {
        "period": period,
        "year": year,
        "month": month,
        "scope_label": scope_label,
        "start_date": start_date,
        "end_date": end_date,
        "date_trunc": date_trunc,
        "label_fmt": label_fmt,
    }


@router.get("/low-stock-count", dependencies=[Depends(require_any_role)])
def low_stock_count(db=Depends(get_db)):
    """Active materials below their minimum stock (menu badge). Same rule as `alerte` in /dashboard below."""
    row = q(db, """
        SELECT COUNT(*) AS n FROM materiaux
        WHERE (actif = TRUE OR actif IS NULL) AND stock_actuel < stock_minimum
    """, fetch_one=True)
    return {"count": int((row or {}).get("n") or 0)}


@router.get("/dashboard", dependencies=[Depends(require_any_role)])
def inventory_dashboard(
    period: str = Query("month", pattern="^(week|month|year)$"),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    month: Optional[int] = Query(None, ge=1, le=12),
    search: str | None = None,
    show_inactive: bool = False,
    db=Depends(get_db),
):
    scope = _resolve_scope(period, year, month)

    where_conditions = []
    params = []
    if not show_inactive:
        where_conditions.append("(actif = TRUE OR actif IS NULL)")
    if search:
        where_conditions.append("(nom ILIKE %s OR code ILIKE %s OR COALESCE(fournisseur, '') ILIKE %s)")
        term = f"%{search}%"
        params.extend([term, term, term])
    where_clause = " AND ".join(where_conditions) if where_conditions else "1=1"

    materials = q(db, f"""
        SELECT
            id, code, nom, unite, fournisseur, prix_unitaire,
            COALESCE(prix_wac, prix_unitaire, 0) AS prix_wac,
            stock_actuel, stock_minimum,
            ROUND(CASE WHEN stock_minimum > 0
                THEN stock_actuel / stock_minimum * 100 ELSE 100 END, 0) AS pct_stock,
            ROUND(GREATEST(stock_actuel, 0) * COALESCE(prix_wac, prix_unitaire, 0), 3) AS valeur_stock,
            (stock_actuel < stock_minimum) AS alerte
        FROM materiaux
        WHERE {where_clause}
        ORDER BY
            CASE WHEN stock_minimum > 0 THEN stock_actuel / stock_minimum ELSE 99 END ASC,
            nom ASC
    """, tuple(params))

    movements = q(db, """
        SELECT ms.id, ms.type, ms.quantite, ms.stock_avant, ms.stock_apres,
               ms.motif, ms.created_at,
               m.id materiau_id, m.nom materiau_nom, m.code materiau_code, m.unite,
               o.numero of_numero
        FROM mouvements_stock ms
        JOIN materiaux m ON m.id = ms.materiau_id
        LEFT JOIN ordres_fabrication o ON o.id = ms.of_id
        WHERE ms.created_at >= %s
          AND ms.created_at < %s
        ORDER BY ms.created_at DESC
        LIMIT 25
    """, (scope["start_date"], scope["end_date"]))

    summary = q(db, """
        SELECT
            COUNT(*) AS mouvements,
            COUNT(DISTINCT materiau_id) AS materiaux,
            ROUND(SUM(CASE WHEN type = 'ENTREE' THEN quantite ELSE 0 END), 2) AS entree_qty,
            ROUND(SUM(CASE WHEN type = 'SORTIE' THEN quantite ELSE 0 END), 2) AS sortie_qty,
            ROUND(SUM(CASE WHEN type = 'AJUSTEMENT' THEN COALESCE(stock_apres - stock_avant, 0) ELSE 0 END), 2) AS ajustement_qty,
            ROUND(SUM(CASE
                WHEN type = 'ENTREE' THEN quantite
                WHEN type = 'SORTIE' THEN -quantite
                ELSE COALESCE(stock_apres - stock_avant, quantite)  -- AJUSTEMENT stores the counted stock, not the delta
            END), 2) AS net_qty
        FROM mouvements_stock
        WHERE created_at >= %s
          AND created_at < %s
    """, (scope["start_date"], scope["end_date"]), fetch_one=True)

    timeline = q(db, """
        SELECT
            to_char(bucket_start, %s) AS period_label,
            bucket_start::date AS period_start,
            COUNT(*) AS mouvements,
            COUNT(DISTINCT materiau_id) AS materiaux,
            ROUND(SUM(CASE WHEN type = 'ENTREE' THEN quantite ELSE 0 END), 2) AS entree_qty,
            ROUND(SUM(CASE WHEN type = 'SORTIE' THEN quantite ELSE 0 END), 2) AS sortie_qty,
            ROUND(SUM(CASE
                WHEN type = 'ENTREE' THEN quantite
                WHEN type = 'SORTIE' THEN -quantite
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
    """, (scope["label_fmt"], scope["date_trunc"], scope["start_date"], scope["end_date"]))

    alerts = [m for m in materials if float(m.get("pct_stock") or 0) <= 100]
    low_stock = [m for m in materials if 100 < float(m.get("pct_stock") or 0) < 150]
    current_value = sum(float(m.get("valeur_stock") or 0) for m in materials)

    by_type = q(db, """
        SELECT type, COUNT(*) AS mouvements, ROUND(SUM(quantite), 2) AS quantite
        FROM mouvements_stock
        WHERE created_at >= %s
          AND created_at < %s
        GROUP BY type
        ORDER BY mouvements DESC
    """, (scope["start_date"], scope["end_date"]))

    top_movers = q(db, """
        SELECT m.id, m.code, m.nom, m.unite,
               COUNT(*) AS mouvements,
               ROUND(SUM(ms.quantite), 2) AS quantite_totale
        FROM mouvements_stock ms
        JOIN materiaux m ON m.id = ms.materiau_id
        WHERE ms.created_at >= %s
          AND ms.created_at < %s
        GROUP BY m.id
        ORDER BY mouvements DESC, quantite_totale DESC
        LIMIT 10
    """, (scope["start_date"], scope["end_date"]))

    return serialize({
        "period": scope["period"],
        "year": scope["year"],
        "month": scope["month"],
        "scope_label": scope["scope_label"],
        "scope_start": scope["start_date"].isoformat(),
        "scope_end": scope["end_date"].isoformat(),
        "summary": {
            "materials": len(materials),
            "alerts": len(alerts),
            "low_stock": len(low_stock),
            "value_total": round(current_value, 3),
            "mouvements": summary.get("mouvements") if summary else 0,
            "materiaux_mouvements": summary.get("materiaux") if summary else 0,
            "entree_qty": summary.get("entree_qty") if summary else 0,
            "sortie_qty": summary.get("sortie_qty") if summary else 0,
            "ajustement_qty": summary.get("ajustement_qty") if summary else 0,
            "net_qty": summary.get("net_qty") if summary else 0,
        },
        "materials": materials,
        "movements": movements,
        "timeline": timeline,
        "by_type": by_type,
        "top_movers": top_movers,
        "alerts_list": alerts[:10],
    })
