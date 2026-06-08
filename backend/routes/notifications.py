"""SOFEM MES v6.0 — Notifications & Activity Log Routes
Now reads from audit_log table with full ISO 9001 audit data
"""

import logging
from fastapi import APIRouter, Depends
from database import get_db, q, exe, serialize, log_activity
from auth import require_any_role, require_manager_or_admin, get_current_user
from models import OFCreate, OFUpdate, BOMOverride, CancelRequest
from datetime import datetime

logger = logging.getLogger("sofem-notifications")
router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("", dependencies=[Depends(require_any_role)])
def get_notifications(db=Depends(get_db)):
    """Return all active alerts grouped by type"""
    notifs = []

    # Stock critique
    try:
        stock = q(db, """
            SELECT id, nom, stock_actuel, stock_minimum, unite
            FROM materiaux
            WHERE stock_actuel <= stock_minimum AND stock_minimum > 0
              AND (actif = TRUE OR actif IS NULL)
            ORDER BY (stock_actuel::float / NULLIF(stock_minimum, 0)) ASC
            LIMIT 8
        """)
        for s in stock:
            notifs.append({
                "type": "stock", "level": "danger", "icon": "stock",
                "doc_id": s['id'],
                "title": f"Stock critique — {s['nom']}",
                "detail": f"Stock: {s['stock_actuel']} {s['unite']} / Min: {s['stock_minimum']} {s['unite']}",
            })
    except Exception as e:
        logger.error(f"stock notifs: {e}")

    # OFs en retard
    try:
        retards = q(db, """
            SELECT o.id, o.numero, p.nom produit_nom,
                   CAST(CURRENT_DATE - o.date_echeance::date AS INTEGER) jours
            FROM ordres_fabrication o JOIN produits p ON p.id=o.produit_id
            WHERE o.date_echeance::date < CURRENT_DATE
              AND o.statut NOT IN ('COMPLETED','CANCELLED')
            ORDER BY jours DESC LIMIT 6
        """)
        for r in retards:
            notifs.append({
                "type": "retard", "level": "danger", "icon": "retard",
                "doc_id": r['id'],
                "title": f"OF en retard — {r['numero']}",
                "detail": f"{r['produit_nom']} · +{r['jours']} jour(s) de retard",
            })
    except Exception as e:
        logger.error(f"retard notifs: {e}")

    # OFs echeance dans les 3 prochains jours
    try:
        soon = q(db, """
            SELECT o.id, o.numero, p.nom produit_nom,
                   CAST(o.date_echeance::date - CURRENT_DATE AS INTEGER) jours
            FROM ordres_fabrication o JOIN produits p ON p.id=o.produit_id
            WHERE o.date_echeance::date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '3 days'
              AND o.statut NOT IN ('COMPLETED','CANCELLED')
            ORDER BY jours ASC LIMIT 4
        """)
        for s in soon:
            notifs.append({
                "type": "soon", "level": "warning", "icon": "soon",
                "doc_id": s['id'],
                "title": f"OF echeance proche — {s['numero']}",
                "detail": f"{s['produit_nom']} · Dans {s['jours']} jour(s)",
            })
    except Exception as e:
        logger.error(f"soon notifs: {e}")

    # OFs urgents actifs
    try:
        urgents = q(db, """
            SELECT o.id, o.numero, p.nom produit_nom, o.date_echeance
            FROM ordres_fabrication o JOIN produits p ON p.id=o.produit_id
            WHERE o.priorite='URGENT' AND o.statut NOT IN ('COMPLETED','CANCELLED')
            ORDER BY o.date_echeance ASC LIMIT 3
        """)
        for u in urgents:
            notifs.append({
                "type": "urgent", "level": "danger", "icon": "urgent",
                "doc_id": u['id'],
                "title": f"OF URGENT — {u['numero']}",
                "detail": f"{u['produit_nom']} · Echeance {str(u['date_echeance'] or '')[:10]}",
            })
    except Exception as e:
        logger.error(f"urgent notifs: {e}")

    # DAs en attente d'approbation (correct status: EN_ATTENTE)
    try:
        das = q(db, "SELECT COUNT(*) n FROM demandes_achat WHERE statut='EN_ATTENTE'", fetch_one=True)
        if das and das['n'] > 0:
            notifs.append({
                "type": "da", "level": "info", "icon": "da",
                "title": f"{das['n']} demande(s) d'achat a approuver",
                "detail": "En attente dans Achats > Demandes",
            })
    except Exception as e:
        logger.error(f"da notifs: {e}")

    # BCs en retard de livraison
    try:
        bc_late = q(db, """
            SELECT COUNT(*) n FROM bons_commande
            WHERE date_livraison_prevue IS NOT NULL
              AND date_livraison_prevue < CURRENT_DATE
              AND statut NOT IN ('RECU','ANNULE','CANCELLED')
        """, fetch_one=True)
        if bc_late and bc_late['n'] > 0:
            notifs.append({
                "type": "bc", "level": "warning", "icon": "bc",
                "title": f"{bc_late['n']} bon(s) de commande en retard",
                "detail": "Livraison depassee — verifier Achats > BCs",
            })
    except Exception as e:
        logger.error(f"bc notifs: {e}")

    # BRs en attente de confirmation
    try:
        brs = q(db, "SELECT COUNT(*) n FROM bons_reception WHERE statut='EN_ATTENTE'", fetch_one=True)
        if brs and brs['n'] > 0:
            notifs.append({
                "type": "br", "level": "info", "icon": "br",
                "title": f"{brs['n']} reception(s) a confirmer",
                "detail": "En attente dans Achats > Receptions",
            })
    except Exception as e:
        logger.error(f"br notifs: {e}")

    # Non-conformites ouvertes
    try:
        ncs = q(db, """
            SELECT COUNT(*) n,
                   COUNT(*) FILTER (WHERE severite='CRITIQUE') nc
            FROM non_conformites WHERE COALESCE(resultat,'OUVERTE') = 'OUVERTE'
        """, fetch_one=True)
        if ncs and ncs['n'] > 0:
            level = "danger" if (ncs.get('nc') or 0) > 0 else "warning"
            notifs.append({
                "type": "nc", "level": level, "icon": "nc",
                "title": f"{ncs['n']} non-conformite(s) ouverte(s)",
                "detail": f"{ncs.get('nc',0)} critique(s) — Qualite > Non-Conformites",
            })
    except Exception as e:
        logger.error(f"nc notifs: {e}")

    # Maintenances planifiees cette semaine
    try:
        maint = q(db, """
            SELECT COUNT(*) n FROM ordres_maintenance
            WHERE statut IN ('PLANIFIE','EN_COURS')
              AND date_planifiee <= CURRENT_DATE + INTERVAL '7 days'
        """, fetch_one=True)
        if maint and maint['n'] > 0:
            notifs.append({
                "type": "maintenance", "level": "info", "icon": "maint",
                "title": f"{maint['n']} maintenance(s) cette semaine",
                "detail": "Planifiees dans Maintenance",
            })
    except Exception as e:
        logger.error(f"maint notifs: {e}")

    return {
        "total":        len(notifs),
        "danger":       sum(1 for n in notifs if n['level'] == 'danger'),
        "warning":      sum(1 for n in notifs if n['level'] == 'warning'),
        "info":         sum(1 for n in notifs if n['level'] == 'info'),
        "items":        notifs,
        "refreshed_at": datetime.utcnow().strftime("%H:%M"),
    }


# ── Activity Log ───────────────────────────────────────────

@router.get("/activity", dependencies=[Depends(require_any_role)])
def get_activity(
    limit:       int = 100,
    entity_type: str = None,
    entity_id:   int = None,
    action:      str = None,
    user_id:     int = None,
    db=Depends(get_db)
):
    """
    ISO 9001 compliant audit trail.
    Queries from audit_log table. Supports filtering by entity_type, entity_id, action, user_id.
    """
    try:
        where_clauses = []
        params = []

        if entity_type:
            where_clauses.append("action_type = %s")
            params.append(entity_type.upper())
        if entity_id:
            where_clauses.append("entity_id = %s")
            params.append(entity_id)
        if action:
            where_clauses.append("action_type = %s")
            params.append(action.upper())
        if user_id:
            where_clauses.append("user_id = %s")
            params.append(user_id)

        where = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
        params.append(limit)

        logs = q(db, f"""
            SELECT
                id, timestamp_utc as created_at, user_id, user_nom as user_nom,
                action_type as action, entity_type, entity_id,
                entity_numero, reason, changes_summary as detail,
                old_value, new_value, user_email, user_role,
                application_module, ip_address
            FROM audit_log
            {where}
            ORDER BY timestamp_utc DESC
            LIMIT %s
        """, params or (limit,))
        return serialize(logs)

    except Exception as e:
        logger.warning(f"Error fetching audit_log: {e}")
        # Fallback to old activity_log table if audit_log doesn't exist
        try:
            logs = q(db, """
                SELECT al.*, u.prenom, u.nom
                FROM activity_log al
                LEFT JOIN users u ON u.id = al.user_id
                ORDER BY al.created_at DESC
                LIMIT %s
            """, (limit,))
            return serialize(logs)
        except:
            return []


@router.get("/activity/entity/{entity_type}/{entity_id}",
            dependencies=[Depends(require_any_role)])
def get_entity_history(entity_type: str, entity_id: int, db=Depends(get_db)):
    """
    Get complete history for a specific document from audit_log table.
    Used to show audit trail directly on an OF, BL, NC, etc.
    """
    try:
        logs = q(db, """
            SELECT
                id, timestamp_utc as created_at, user_id, user_nom,
                action_type as action, entity_numero, reason, 
                changes_summary as detail, old_value, new_value,
                user_email, user_role, application_module
            FROM audit_log
            WHERE entity_type = %s AND entity_id = %s
            ORDER BY timestamp_utc ASC
        """, (entity_type.upper(), entity_id))
        return serialize(logs)
    except Exception as e:
        logger.warning(f"Error fetching entity history: {e}")
        return []


@router.post("/activity", dependencies=[Depends(require_any_role)])
def log_activity_endpoint(
    data: dict,
    user=Depends(get_current_user),
    db=Depends(get_db)
):
    """Frontend can log actions (PDF prints, page views, etc.)"""
    try:
        log_activity(
            db,
            action        = data.get('action', 'VIEW'),
            entity_type   = data.get('entity_type', 'UNKNOWN'),
            entity_id     = data.get('entity_id'),
            entity_numero = data.get('entity_numero'),
            user_id       = user.get('id'),
            user_nom      = f"{user.get('prenom','')} {user.get('nom','')}".strip(),
            reason        = data.get('reason'),
            detail        = data.get('detail'),
        )
    except Exception as e:
        logger.error(f"Error logging activity: {e}")
    return {"ok": True}
