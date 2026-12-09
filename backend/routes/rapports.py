"""SOFEM MES v2.0 — Rapports Routes"""

from fastapi import APIRouter, Depends
from database import get_db, q, serialize
from auth import require_manager_or_admin, require_roles_decorator

# Reports page (nav.ts): management, quality manager, finance.
REPORT_ROLES = ["ADMIN", "MANAGER", "QUALITY_MANAGER", "FINANCE"]

router = APIRouter(prefix="/api/rapports", tags=["rapports"])

@router.get("/production-mensuelle", dependencies=[Depends(require_roles_decorator(REPORT_ROLES))])
def rapport_mensuel(db=Depends(get_db)):
    return serialize(q(db, """SELECT TO_CHAR(created_at, 'YYYY-MM') mois,
        COUNT(*) total, SUM(CASE WHEN statut='COMPLETED' THEN 1 ELSE 0 END) completes
        FROM ordres_fabrication
        WHERE created_at >= NOW() - INTERVAL '12 MONTH'
        GROUP BY TO_CHAR(created_at, 'YYYY-MM') ORDER BY mois"""))

@router.get("/operateurs", dependencies=[Depends(require_roles_decorator(REPORT_ROLES))])
def rapport_operateurs(db=Depends(get_db)):
    return serialize(q(db, """SELECT (o.prenom||' '||o.nom) operateur, o.specialite,
        COUNT(DISTINCT oo.of_operation_id) total_ops,
        SUM(CASE WHEN ep.statut='COMPLETED' THEN 1 ELSE 0 END) etapes_completes,
        ROUND(AVG(EXTRACT(EPOCH FROM (ep.fin - ep.debut))/60),0) duree_moy_min
        FROM operateurs o
        LEFT JOIN op_operateurs oo ON oo.operateur_id = o.id
        LEFT JOIN of_operations ep ON ep.id = oo.of_operation_id
        WHERE o.actif=TRUE GROUP BY o.id ORDER BY etapes_completes DESC"""))

@router.get("/stock-alertes", dependencies=[Depends(require_roles_decorator(REPORT_ROLES))])
def rapport_stock(db=Depends(get_db)):
    # A minimum of 0 must not divide (negative stock is allowed): such an article counts as 0 %.
    return serialize(q(db, """SELECT *, ROUND(CASE WHEN stock_minimum > 0
                                  THEN stock_actuel/stock_minimum*100 ELSE 0 END, 0) pct
        FROM materiaux WHERE stock_actuel < stock_minimum
        ORDER BY CASE WHEN stock_minimum > 0 THEN stock_actuel/stock_minimum ELSE -1 END ASC, stock_actuel ASC"""))
