"""SOFEM MES v6.0 — Notifications & Activity Log Routes
Now reads from audit_log table with full ISO 9001 audit data
"""

import logging
from fastapi import APIRouter, Depends, HTTPException, Request, Response, Query
from database import get_db, q, exe, serialize, log_activity
from auth import require_any_role, require_manager_or_admin, get_current_user
from models import OFCreate, OFUpdate, BOMOverride, CancelRequest
from datetime import date, datetime
from typing import List
from pydantic import BaseModel, Field

from routes.of import workflow_rules as rules
from routes.of.access import chef_scope_sql
from safe import swallow

logger = logging.getLogger("sofem-notifications")


class _Skip(Exception):
    pass
from routes.pagination import escape_like
router = APIRouter(prefix="/api/notifications", tags=["notifications"])


# Which alerts each role receives: an alert is shown only to the roles whose pages handle it
# (nav.ts ROLE_PAGES). ADMIN and MANAGER receive every alert.
NOTIF_AUDIENCE = {
    "stock":       {"SUPERVISOR", "CHEF_ATELIER", "WAREHOUSE_MANAGER"},
    "retard":      {"SUPERVISOR", "CHEF_ATELIER", "QUALITY_MANAGER"},
    "soon":        {"SUPERVISOR", "CHEF_ATELIER"},
    "urgent":      {"SUPERVISOR", "CHEF_ATELIER"},
    "da":          {"CHEF_ATELIER", "WAREHOUSE_MANAGER"},
    "bc":          {"WAREHOUSE_MANAGER"},
    "br":          {"WAREHOUSE_MANAGER"},
    "nc":          {"SUPERVISOR", "QUALITY_MANAGER"},
    "maintenance": {"CHEF_ATELIER"},
    "atelier":     {"SUPERVISOR", "CHEF_ATELIER"},   # messages sent from the operator screen
    "charges":     {"FINANCE"},                      # recurring charges not yet generated this month
    "approbation": {"SUPERVISOR", "FINANCE"},        # requests above someone's ceiling
    "departs":     set(),                            # exit date passed, record still open (management closes it)
    "contrats":    {"FINANCE"},                      # fixed-term contracts ending within 30 days
    "suspension":  {"FINANCE"},                      # customers' VAT suspension certificate ending within 30 days
}


# A counted alert ("3 demandes…") is recognised by the items it counts, not by their number: once read, three OTHER
# requests are a new alert. ``ref`` is part of the key the app marks as read (useNotifRead.ts nKey).
_REF = "LEFT(MD5(STRING_AGG(id::text, ',' ORDER BY id)), 12) AS ref"


def notifications_for_role(items, role):
    if role in ("ADMIN", "MANAGER"):
        return list(items)
    return [n for n in items if role in NOTIF_AUDIENCE.get(n.get("type"), set())]


@router.get("", dependencies=[Depends(require_any_role)])
def get_notifications(db=Depends(get_db), user=Depends(get_current_user)):
    """Return the active alerts that concern the caller's role."""
    notifs = []
    settings = rules.load_settings(db)
    scope, sp = chef_scope_sql(user)          # a workshop chief: his orders and those nobody leads, as in the list
    raw = settings.get("retard_alerte_jours")
    try:
        soon_days = 3 if raw in (None, "") else max(0, int(float(raw)))
    except (TypeError, ValueError):
        soon_days = 3
    try:
        urgent_days = max(0, int(float(settings.get("urgent_auto_jours") or 0)))
    except (TypeError, ValueError):
        urgent_days = 0

    # "Passer en URGENT si le retard dépasse (jours)": late OFs past the threshold become URGENT
    if urgent_days > 0:
        try:
            late = q(db, """
                UPDATE ordres_fabrication SET priorite='URGENT'
                WHERE date_echeance IS NOT NULL
                  AND date_echeance::date < CURRENT_DATE - %s::int
                  AND statut NOT IN ('COMPLETED','CANCELLED')
                  AND COALESCE(priorite,'') <> 'URGENT'
                RETURNING id, numero
            """, (urgent_days,)) or []
            for o in late:
                log_activity(db, action="OF_AUTO_URGENT", entity_type="OF", entity_id=o["id"],
                             entity_numero=o["numero"], new_value={"priorite": "URGENT"},
                             changes_summary=f"OF {o['numero']} passé en URGENT: plus de {urgent_days} jour(s) de retard",
                             application_module="ordres_fabrication")
            if late:
                db.commit()
        except Exception as e:
            logger.error(f"auto urgent: {e}")
            try:
                db.rollback()
            except Exception:
                pass

    # Stock critique (setting "Alertes de stock automatiques")
    try:
        if not rules.setting_on(settings, "stock_alerte_auto"):
            raise _Skip()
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
                "params": {"name": s['nom'], "stock": f"{s['stock_actuel']} {s['unite']}", "min": f"{s['stock_minimum']} {s['unite']}"},
                "detail": f"Stock: {s['stock_actuel']} {s['unite']} / Min: {s['stock_minimum']} {s['unite']}",
            })
    except _Skip:
        pass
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
        """ + scope + " ORDER BY jours DESC LIMIT 6", sp or None)
        for r in retards:
            notifs.append({
                "type": "retard", "level": "danger", "icon": "retard",
                "doc_id": r['id'],
                "title": f"OF en retard — {r['numero']}",
                "params": {"numero": r['numero'], "product": r['produit_nom'], "days": r['jours']},
                "detail": f"{r['produit_nom']} · +{r['jours']} jour(s) de retard",
            })
    except Exception as e:
        logger.error(f"retard notifs: {e}")

    # OFs dont l'échéance approche (setting retard_alerte_jours, 3 jours par défaut)
    try:
        soon = q(db, """
            SELECT o.id, o.numero, p.nom produit_nom,
                   CAST(o.date_echeance::date - CURRENT_DATE AS INTEGER) jours
            FROM ordres_fabrication o JOIN produits p ON p.id=o.produit_id
            WHERE o.date_echeance::date BETWEEN CURRENT_DATE AND CURRENT_DATE + %s::int
              AND o.statut NOT IN ('COMPLETED','CANCELLED')
        """ + scope + " ORDER BY jours ASC LIMIT 4", [soon_days, *sp])
        for s in soon:
            notifs.append({
                "type": "soon", "level": "warning", "icon": "soon",
                "doc_id": s['id'],
                "title": f"OF echeance proche — {s['numero']}",
                "params": {"numero": s['numero'], "product": s['produit_nom'], "days": s['jours']},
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
        """ + scope + " ORDER BY o.date_echeance ASC LIMIT 3", sp or None)
        for u in urgents:
            notifs.append({
                "type": "urgent", "level": "danger", "icon": "urgent",
                "doc_id": u['id'],
                "title": f"OF URGENT — {u['numero']}",
                "params": {"numero": u['numero'], "product": u['produit_nom'], "date": str(u['date_echeance'] or '')[:10]},
                "detail": f"{u['produit_nom']} · Echeance {str(u['date_echeance'] or '')[:10]}",
            })
    except Exception as e:
        logger.error(f"urgent notifs: {e}")

    # DAs en attente d'approbation (the statuses the purchase requests page shows as open)
    try:
        das = q(db, f"SELECT COUNT(*) n, {_REF} FROM demandes_achat WHERE statut IN ('DRAFT','PENDING','EN_ATTENTE')", fetch_one=True)
        if das and das['n'] > 0:
            notifs.append({
                "type": "da", "level": "info", "icon": "da",
                "ref": das["ref"],
                "title": f"{das['n']} demande(s) d'achat a approuver",
                "params": {"n": das['n']},
                "detail": "En attente dans Achats > Demandes",
            })
    except Exception as e:
        logger.error(f"da notifs: {e}")

    # BCs en retard de livraison
    try:
        bc_late = q(db, f"""
            SELECT COUNT(*) n, {_REF} FROM bons_commande
            WHERE date_livraison_prevue IS NOT NULL
              AND date_livraison_prevue < CURRENT_DATE
              AND statut NOT IN ('RECU','ANNULE','CANCELLED')
        """, fetch_one=True)
        if bc_late and bc_late['n'] > 0:
            notifs.append({
                "type": "bc", "level": "warning", "icon": "bc",
                "ref": bc_late["ref"],
                "title": f"{bc_late['n']} bon(s) de commande en retard",
                "params": {"n": bc_late['n']},
                "detail": "Livraison depassee — verifier Achats > BCs",
            })
    except Exception as e:
        logger.error(f"bc notifs: {e}")

    # BRs en attente de confirmation
    try:
        brs = q(db, f"SELECT COUNT(*) n, {_REF} FROM bons_reception WHERE statut='EN_ATTENTE'", fetch_one=True)
        if brs and brs['n'] > 0:
            notifs.append({
                "type": "br", "level": "info", "icon": "br",
                "ref": brs["ref"],
                "title": f"{brs['n']} reception(s) a confirmer",
                "params": {"n": brs['n']},
                "detail": "En attente dans Achats > Receptions",
            })
    except Exception as e:
        logger.error(f"br notifs: {e}")

    # Non-conformites ouvertes
    try:
        ncs = q(db, f"""
            SELECT COUNT(*) n, {_REF},
                   COUNT(*) FILTER (WHERE severite='CRITIQUE') nc
            FROM non_conformites WHERE COALESCE(resultat,'OUVERTE') = 'OUVERTE'
        """, fetch_one=True)
        if ncs and ncs['n'] > 0:
            level = "danger" if (ncs.get('nc') or 0) > 0 else "warning"
            notifs.append({
                "type": "nc", "level": level, "icon": "nc",
                "ref": ncs["ref"],
                "title": f"{ncs['n']} non-conformite(s) ouverte(s)",
                "params": {"n": ncs['n'], "critical": ncs.get('nc', 0)},
                "detail": f"{ncs.get('nc',0)} critique(s) — Qualite > Non-Conformites",
            })
    except Exception as e:
        logger.error(f"nc notifs: {e}")

    # Maintenances planifiees cette semaine
    try:
        maint = q(db, f"""
            SELECT COUNT(*) n, {_REF} FROM ordres_maintenance
            WHERE statut IN ('PLANIFIE','EN_COURS')
              AND date_planifiee <= CURRENT_DATE + INTERVAL '7 days'
        """, fetch_one=True)
        if maint and maint['n'] > 0:
            notifs.append({
                "type": "maintenance", "level": "info", "icon": "maint",
                "ref": maint["ref"],
                "title": f"{maint['n']} maintenance(s) cette semaine",
                "params": {"n": maint['n']},
                "detail": "Planifiees dans Maintenance",
            })
    except Exception as e:
        logger.error(f"maint notifs: {e}")

    # Recurring charges due this month that nobody has generated yet (never generated behind the user's back)
    try:
        from routes.charges import est_due
        mois = datetime.now().strftime("%Y-%m")
        rows = q(db, """SELECT r.* FROM charges_recurrentes r WHERE r.actif AND NOT EXISTS
                        (SELECT 1 FROM charges c WHERE c.recurrente_id = r.id AND c.periode = %s AND c.statut <> 'ANNULEE')""",
                 (mois,)) or []
        dues = sorted(r["id"] for r in rows if est_due(r, mois))
        n = len(dues)
        if n:
            notifs.append({
                "type": "charges", "level": "warning", "icon": "charges",
                "ref": ",".join(map(str, dues))[:100],
                "title": f"{n} charge(s) recurrente(s) a generer pour {mois}",
                "params": {"n": n, "mois": mois},
                "detail": "Finance > Depenses > Charges recurrentes",
            })
    except Exception as e:
        logger.error(f"charges notifs: {e}")

    # Exit date reached and the record still open: the login still works
    try:
        dp = q(db, f"SELECT COUNT(*) n, {_REF} FROM employes WHERE actif AND date_sortie < CURRENT_DATE", fetch_one=True)
        if dp and dp["n"]:
            notifs.append({"type": "departs", "level": "warning", "icon": "contrats", "ref": dp["ref"],
                           "title": f"{dp['n']} départ(s) à clôturer", "params": {"n": dp["n"]},
                           "detail": "Personnel > Employes"})
    except Exception as e:
        logger.error(f"departs notifs: {e}")

    # Fixed-term contracts ending within 30 days (or already past with the person still active)
    try:
        ct = q(db, f"""SELECT COUNT(*) n, {_REF} FROM employes
                      WHERE actif AND type_contrat = 'CDD' AND date_fin_contrat <= CURRENT_DATE + 30""", fetch_one=True)
        if ct and ct["n"]:
            notifs.append({
                "type": "contrats", "level": "warning", "icon": "contrats",
                "ref": ct["ref"],
                "title": f"{ct['n']} contrat(s) a duree determinee arrivent a terme",
                "params": {"n": ct["n"]},
                "detail": "Personnel > Employes",
            })
    except Exception as e:
        logger.error(f"contrats notifs: {e}")

    # VAT suspension: past the end date of the certificate, the customer's invoices are refused (fiscal.py)
    try:
        sus = q(db, """SELECT id, nom, attestation_date_fin AS fin FROM clients
                       WHERE COALESCE(actif, TRUE) AND regime_tva = 'SUSPENSION' AND attestation_date_fin <= CURRENT_DATE + 30
                       ORDER BY attestation_date_fin, id LIMIT 20""") or []
        for c in sus:
            fin = c["fin"].strftime("%d/%m/%Y")
            notifs.append({"type": "suspension", "level": "danger" if c["fin"] < date.today() else "warning", "icon": "contrats",
                           "doc_id": c["id"], "doc_type": "CLIENT", "ref": str(c["fin"]),
                           "title": f"{c['nom']} : attestation de suspension de TVA jusqu'au {fin}", "params": {"name": c["nom"], "date": fin},
                           "detail": "Demandez la nouvelle attestation"})
    except Exception as e:
        logger.error(f"suspension notifs: {e}")

    # Shop-floor messages ("Signaler un problème" on the operator screen), last 3 days
    try:
        msgs = q(db, """
            SELECT id, user_nom, action_type, entity_numero, changes_summary
            FROM audit_log
            WHERE application_module = 'OPERATOR_MESSAGE'
              AND timestamp_utc >= NOW() - INTERVAL '3 days'
            ORDER BY timestamp_utc DESC LIMIT 20
        """) or []
        kinds = {"OPERATOR_ISSUE": "Problème", "OPERATOR_HELP": "Demande d'aide",
                 "OPERATOR_REQUEST": "Demande", "OPERATOR_OTHER": "Message"}
        for m in msgs:
            kind = kinds.get(m.get("action_type"), "Message")
            where = f" — {m['entity_numero']}" if m.get("entity_numero") else ""
            notifs.append({
                "type": "atelier", "level": "danger" if m.get("action_type") == "OPERATOR_ISSUE" else "warning",
                "icon": "atelier", "doc_id": m["id"],
                "title": f"{kind} de {m.get('user_nom') or 'un opérateur'}{where}",
                "params": {"kind": m.get("action_type") or "OPERATOR_OTHER", "who": m.get("user_nom") or "", "where": where},
                "detail": (m.get("changes_summary") or "")[:300],
            })
    except Exception as e:
        logger.error(f"operator message notifs: {e}")

    try:
        apv = q(db, f"SELECT COUNT(*) n, {_REF} FROM approval_requests WHERE statut='PENDING' AND requested_by IS DISTINCT FROM %s",
                ((user or {}).get("id"),), fetch_one=True)
        if apv and apv["n"] > 0:
            notifs.append({"type": "approbation", "level": "warning", "icon": "da", "ref": apv["ref"],
                           "title": f"{apv['n']} demande(s) d'approbation", "params": {"n": apv["n"]},
                           "detail": "Montant au-dessus du plafond du demandeur"})
    except Exception as e:
        logger.error(f"approval notifs: {e}")

    notifs = notifications_for_role(notifs, (user or {}).get("role"))

    # Answers to the caller's own requests: theirs alone, whatever the role. "Approved" stays until the action is done.
    try:
        for a in q(db, """SELECT id, document_type, document_id, document_numero, statut, decided_by_nom, motif
                          FROM approval_requests a
                          WHERE requested_by=%s AND decided_at > CURRENT_TIMESTAMP - INTERVAL '30 days'
                            AND (statut='APPROVED' OR statut='REJECTED')
                            AND NOT EXISTS (SELECT 1 FROM approval_requests n WHERE n.document_type=a.document_type
                                            AND n.document_id=a.document_id AND n.action=a.action AND n.id > a.id)
                          ORDER BY decided_at DESC LIMIT 10""", ((user or {}).get("id"),)) or []:
            ok = a["statut"] == "APPROVED"
            num = a["document_numero"] or f"{a['document_type']}#{a['document_id']}"
            notifs.insert(0, {
                "type": "approbation_ok" if ok else "approbation_non", "level": "info" if ok else "danger", "icon": "da",
                "doc_id": a["document_id"], "doc_type": a["document_type"], "ref": str(a["id"]),
                "title": f"{num} : approbation {'accordée' if ok else 'refusée'}",
                "params": {"numero": num, "who": a["decided_by_nom"] or "—", "motif": a["motif"] or "—"},
                "detail": f"Par {a['decided_by_nom'] or '—'}" + ("" if ok else f" : {a['motif'] or 'sans motif'}"),
            })
    except Exception as e:
        logger.error(f"approval answer notifs: {e}")
    return {
        "total":        len(notifs),
        "danger":       sum(1 for n in notifs if n['level'] == 'danger'),
        "warning":      sum(1 for n in notifs if n['level'] == 'warning'),
        "info":         sum(1 for n in notifs if n['level'] == 'info'),
        "items":        notifs,
        "refreshed_at": datetime.utcnow().strftime("%H:%M"),
    }


# ── Read state (per user, server side) ─────────────────────

LUES_RETENTION_DAYS = 90
MAX_KEYS = 500
MAX_KEY_LEN = 300


class LuesBody(BaseModel):
    keys: List[str] = Field(default_factory=list, max_length=MAX_KEYS)


def _uid(user) -> int:
    uid = (user or {}).get("id")
    if not isinstance(uid, int):
        raise HTTPException(401, "Token invalide")
    return uid


@router.get("/lues", dependencies=[Depends(require_any_role)])
def get_lues(db=Depends(get_db), user=Depends(get_current_user)):
    """Keys of the notifications the caller already read (own rows only)."""
    rows = q(db, "SELECT notif_key FROM notification_lues WHERE user_id = %s", (_uid(user),)) or []
    return {"keys": [r["notif_key"] for r in rows]}


@router.post("/lues", dependencies=[Depends(require_any_role)])
def mark_lues(body: LuesBody, db=Depends(get_db), user=Depends(get_current_user)):
    """Mark one or many notifications read for the caller. Idempotent; never touches another user's rows."""
    uid = _uid(user)
    keys = list(dict.fromkeys(k for k in body.keys if isinstance(k, str) and 0 < len(k) <= MAX_KEY_LEN))
    for k in keys:
        exe(db, """INSERT INTO notification_lues (user_id, notif_key) VALUES (%s, %s)
                   ON CONFLICT (user_id, notif_key) DO UPDATE SET lu_at = NOW()""", (uid, k))
    # opportunistic pruning of old rows
    exe(db, "DELETE FROM notification_lues WHERE lu_at < NOW() - (%s * INTERVAL '1 day')", (LUES_RETENTION_DAYS,))
    return {"ok": True, "marked": len(keys)}


# ── Activity Log ───────────────────────────────────────────

@router.get("/activity", dependencies=[Depends(require_any_role)])
def get_activity(
    response:    Response = None,
    limit:       int = Query(100, ge=1),
    offset:      int = Query(0, ge=0),
    entity_type: str = None,
    entity_id:   int = None,
    action:      str = None,
    user_id:     int = None,
    search:      str = None,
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
            where_clauses.append("entity_type = %s")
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

        if search and search.strip():
            where_clauses.append("(entity_numero ILIKE %s OR user_nom ILIKE %s OR changes_summary ILIKE %s)")
            params.extend([escape_like(search)] * 3)

        where = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
        response.headers["X-Total-Count"] = str(q(db, f"SELECT COUNT(*) AS n FROM audit_log {where}", params, fetch_one=True)["n"])
        params = params + [limit, offset]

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
            LIMIT %s OFFSET %s
        """, params)
        return serialize(logs)

    except Exception:
        logger.error("Error fetching audit_log, returning empty list", exc_info=True)
        return []


@router.get("/activity/stats", dependencies=[Depends(require_any_role)])
def get_activity_stats(days: int = 7, db=Depends(get_db)):
    """Activity statistics: daily breakdown, action types, top users, anomaly count."""
    try:
        # Daily activity by action type (last N days)
        daily = []
        try:
            rows = q(db, """
                SELECT DATE(timestamp_utc) AS date,
                       action_type,
                       COUNT(*) n
                FROM audit_log
                WHERE timestamp_utc >= NOW() - (%s * INTERVAL '1 day')
                GROUP BY DATE(timestamp_utc), action_type
                ORDER BY date, action_type
            """, (days,))
            if rows is None:             daily = []
            elif isinstance(rows, dict): daily = [rows]
            else:                        daily = rows
        except Exception:
            swallow()

        # Action breakdown (last 24h)
        by_action = []
        try:
            rows = q(db, """
                SELECT action_type, COUNT(*) n
                FROM audit_log
                WHERE timestamp_utc >= NOW() - INTERVAL '24 hours'
                GROUP BY action_type ORDER BY n DESC
            """)
            if rows is None:             by_action = []
            elif isinstance(rows, dict): by_action = [rows]
            else:                        by_action = rows
        except Exception:
            swallow()

        # Top users (last 24h)
        top_users = []
        try:
            rows = q(db, """
                SELECT user_nom, COUNT(*) n
                FROM audit_log
                WHERE timestamp_utc >= NOW() - INTERVAL '24 hours'
                  AND user_nom IS NOT NULL
                GROUP BY user_nom ORDER BY n DESC LIMIT 6
            """)
            if rows is None:             top_users = []
            elif isinstance(rows, dict): top_users = [rows]
            else:                        top_users = rows
        except Exception:
            swallow()

        # Today's KPI totals
        today = {}
        try:
            row = q(db, """
                SELECT
                  COUNT(*) total,
                  COUNT(*) FILTER (WHERE action_type='CREATE') creates,
                  COUNT(*) FILTER (WHERE action_type IN ('UPDATE','MODIFY')) updates,
                  COUNT(*) FILTER (WHERE action_type='DELETE') deletes,
                  COUNT(*) FILTER (WHERE action_type='LOGIN') logins
                FROM audit_log
                WHERE DATE(timestamp_utc) = CURRENT_DATE
            """, fetch_one=True)
            today = dict(row) if row else {}
        except Exception:
            swallow()

        # Anomalies: off-hours activity (outside 06:00–22:00) in last 7 days
        offhours = 0
        try:
            row = q(db, """
                SELECT COUNT(*) n FROM audit_log
                WHERE timestamp_utc >= NOW() - INTERVAL '7 days'
                  AND EXTRACT(HOUR FROM timestamp_utc) NOT BETWEEN 6 AND 21
                  AND action_type NOT IN ('LOGIN','LOGOUT')
            """, fetch_one=True)
            offhours = int((row or {}).get('n', 0))
        except Exception:
            swallow()

        # Anomalies: bulk deletes (>3 DELETEs by same user in one hour)
        bulk_deletes = 0
        try:
            row = q(db, """
                SELECT COUNT(*) n FROM (
                    SELECT user_id
                    FROM audit_log
                    WHERE action_type = 'DELETE'
                      AND timestamp_utc >= NOW() - INTERVAL '7 days'
                    GROUP BY user_id, DATE_TRUNC('hour', timestamp_utc)
                    HAVING COUNT(*) > 3
                ) x
            """, fetch_one=True)
            bulk_deletes = int((row or {}).get('n', 0))
        except Exception:
            swallow()

        return {
            "daily":         daily,
            "by_action":     by_action,
            "top_users":     top_users,
            "today":         today,
            "anomaly_count": offhours + bulk_deletes,
            "anomaly_detail": {"off_hours": offhours, "bulk_deletes": bulk_deletes},
        }
    except Exception as e:
        logger.warning(f"Error fetching activity stats: {e}")
        return {"daily": [], "by_action": [], "top_users": [], "today": {}, "anomaly_count": 0}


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


CLIENT_ACTIONS = {"VIEW", "PRINT", "EXPORT", "DOWNLOAD", "EMAIL"}


@router.post("/activity", dependencies=[Depends(require_any_role)])
def log_activity_endpoint(
    request: Request,
    data: dict,
    user=Depends(get_current_user),
    db=Depends(get_db)
):
    """Frontend can log actions (PDF prints, page views, etc.). Only these harmless actions:
    a client must never be able to write CREATE / DELETE / LOGIN… lines into the audit trail."""
    action = str(data.get('action') or 'VIEW').upper()
    if action not in CLIENT_ACTIONS:
        raise HTTPException(400, f"Action non autorisée. Valeurs: {', '.join(sorted(CLIENT_ACTIONS))}")
    try:
        log_activity(
            db,
            action        = action,
            entity_type   = data.get('entity_type', 'UNKNOWN'),
            entity_id     = data.get('entity_id'),
            entity_numero = data.get('entity_numero'),
            user_id       = user.get('id'),
            user_nom      = f"{user.get('prenom','')} {user.get('nom','')}".strip(),
            user_role     = user.get('role'),
            ip_address    = request.client.host if request.client else None,
            reason        = data.get('reason'),
            detail        = data.get('detail'),
        )
    except Exception as e:
        logger.error(f"Error logging activity: {e}")
    return {"ok": True}
