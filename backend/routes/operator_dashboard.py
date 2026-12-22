"""SOFEM MES v6.0 — Enhanced Operator Dashboard
Real-time alerts, task timelines, materials, and messaging for operators
"""

import logging
from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize
from auth import require_roles_decorator, get_current_user
from access_policy import own_operator_path
from datetime import datetime, timedelta

logger = logging.getLogger("sofem-operator-dashboard")
router = APIRouter(prefix="/api/dashboard/operator", tags=["operator-dashboard"])

OPERATOR_DASHBOARD_ROLES = ["ADMIN", "MANAGER", "CHEF_ATELIER", "SUPERVISOR", "OPERATOR"]


# ── ALERTS: Real-time critical information ────────────────
@router.get("/{opId}/alerts", dependencies=[Depends(require_roles_decorator(OPERATOR_DASHBOARD_ROLES)), Depends(own_operator_path)])
def get_operator_alerts(opId: int, db=Depends(get_db)):
    """
    Real-time alerts for operator:
    - Stock warnings (materials low/missing)
    - Schedule warnings (overdue tasks)
    - Machine issues (breakdowns)
    - Quality alerts (defects on recent work)
    """
    alerts = []

    try:
        # 1️⃣ STOCK ALERTS: Materials needed for my current tasks
        # Get current tasks assigned to this operator
        current_tasks = q(db, """
            SELECT o.id, o.numero, o.date_echeance, p.nom produit_nom
            FROM ordres_fabrication o
            JOIN produits p ON p.id = o.produit_id
            WHERE (o.operateur_id = %s OR EXISTS (
                    SELECT 1 FROM of_operations x JOIN op_operateurs oo ON oo.of_operation_id = x.id
                    WHERE x.of_id = o.id AND oo.operateur_id = %s AND x.statut IN ('PENDING', 'IN_PROGRESS')))
            AND o.statut = 'APPROVED'  -- once started, the materials have already left the stock
            ORDER BY o.date_echeance ASC
            LIMIT 5
        """, (opId, opId))

        for task in current_tasks or []:
            # Get materials needed for this order (from BOM)
            materials = q(db, """
                SELECT m.id, m.nom materiau_nom, m.unite, 
                       (b.quantite_par_unite * o.quantite) quantite_needed,
                       m.stock_actuel
                FROM bom b
                JOIN materiaux m ON m.id = b.materiau_id
                JOIN ordres_fabrication o ON o.produit_id = b.produit_id
                WHERE o.id = %s
            """, (task['id'],))

            for mat in materials or []:
                qty_available = mat.get('stock_actuel', 0) or 0
                qty_needed = mat.get('quantite_needed', 0) or 0

                if qty_available < qty_needed:
                    severity = 'CRITICAL' if qty_available == 0 else 'WARNING'
                    alerts.append({
                        'type': 'STOCK_WARNING',
                        'severity': severity,
                        'message': f"Stock insuffisant: {mat['materiau_nom']} ({qty_available:.1f}/{qty_needed:.1f} {mat['unite']})",
                        'params': {'name': mat['materiau_nom'], 'available': f"{qty_available:.1f}",
                                   'needed': f"{qty_needed:.1f}", 'unit': mat['unite'] or ''},
                        'task_numero': task['numero'],
                        'timestamp': datetime.now().isoformat()
                    })

        # 2️⃣ SCHEDULE ALERTS: Overdue or urgent tasks
        now = datetime.now()
        overdue_tasks = q(db, """
            SELECT o.numero, o.date_echeance, o.priorite
            FROM ordres_fabrication o
            WHERE (o.operateur_id = %s OR EXISTS (
                    SELECT 1 FROM of_operations x JOIN op_operateurs oo ON oo.of_operation_id = x.id
                    WHERE x.of_id = o.id AND oo.operateur_id = %s AND x.statut IN ('PENDING', 'IN_PROGRESS')))
            AND o.statut IN ('APPROVED', 'IN_PROGRESS')
            AND COALESCE(o.date_echeance::timestamp, NOW()) < NOW()
        """, (opId, opId))

        for task in overdue_tasks or []:
            due = task['date_echeance']
            if due is None:
                hours_overdue = 0
            else:
                # date_echeance is a DATE (or a timestamp): compare from the start of that day
                due_dt = due if isinstance(due, datetime) else datetime.combine(due, datetime.min.time())
                hours_overdue = (now - due_dt.replace(tzinfo=None)).total_seconds() / 3600
            alerts.append({
                'type': 'SCHEDULE_OVERDUE',
                'severity': 'CRITICAL' if hours_overdue > 2 else 'WARNING',
                'message': f"Tâche en retard: {task['numero']} ({int(hours_overdue)}h de retard)",
                'params': {'numero': task['numero'], 'hours': int(hours_overdue)},
                'task_numero': task['numero'],
                'timestamp': datetime.now().isoformat()
            })

        # 3️⃣ MATERIAL STOCK LOW (Global alerts)
        low_stock = q(db, """
            SELECT id, nom, code, stock_actuel, stock_minimum
            FROM materiaux
            WHERE stock_actuel < stock_minimum
            AND stock_actuel > 0
            LIMIT 3
        """)

        for mat in low_stock or []:
            alerts.append({
                'type': 'STOCK_LOW',
                'severity': 'WARNING',
                'message': f"Stock faible: {mat['nom']} ({mat['stock_actuel']:.1f} < {mat['stock_minimum']:.1f})",
                'params': {'name': mat['nom'], 'stock': f"{mat['stock_actuel']:.1f}", 'min': f"{mat['stock_minimum']:.1f}"},
                'timestamp': datetime.now().isoformat()
            })

        # 4️⃣ QUALITY ALERTS: Recent defects (placeholder - adjust based on your schema)
        # This requires a quality/defects table if it exists
        
    except Exception as e:
        logger.error(f"Error fetching alerts for operator {opId}: {e}", exc_info=True)

    return {
        'alerts': sorted(alerts, key=lambda x: {'CRITICAL': 0, 'WARNING': 1, 'INFO': 2}.get(x.get('severity', 'INFO')), reverse=True)[:10],
        'total': len(alerts),
        'timestamp': datetime.now().isoformat()
    }


# ── TASK TIMELINE: Smart task organization ────────────────
@router.get("/{opId}/tasks-timeline", dependencies=[Depends(require_roles_decorator(OPERATOR_DASHBOARD_ROLES)), Depends(own_operator_path)])
def get_operator_tasks_timeline(opId: int, db=Depends(get_db)):
    """
    Tasks organized by: URGENCY (< 2h, TODAY, THIS WEEK) → then by STATUS
    """
    now = datetime.now()
    now_plus_2h = now + timedelta(hours=2)
    today_end = now.replace(hour=23, minute=59, second=59)
    week_end = now + timedelta(days=7)

    tasks = q(db, """
        SELECT o.id, o.numero, o.date_echeance, o.priorite, p.nom produit_nom,
               o.quantite,
               COUNT(ep.id)::int total_steps,
               SUM(CASE WHEN ep.statut = 'COMPLETED' THEN 1 ELSE 0 END)::int done_steps
        FROM ordres_fabrication o
        JOIN produits p ON p.id = o.produit_id
        LEFT JOIN etapes_production ep ON ep.of_id = o.id
        WHERE o.operateur_id = %s
        AND o.statut IN ('APPROVED', 'IN_PROGRESS')
        GROUP BY o.id, o.numero, o.date_echeance, o.priorite, p.nom, o.quantite
        ORDER BY o.date_echeance ASC, o.priorite = 'URGENT' DESC
    """, (opId,))

    urgent, today, week = [], [], []

    for task in tasks or []:
        due = task['date_echeance']
        total = task['total_steps'] or 1
        done = task['done_steps'] or 0
        pct = int((done / total * 100)) if total > 0 else 0
        
        task_obj = {
            'id': task['id'],
            'numero': task['numero'],
            'product': task['produit_nom'],
            'due_at': due.isoformat() if due else datetime.now().isoformat(),
            'priority': task['priorite'],
            'progress': f"{done}/{total}",
            'progress_pct': pct,
            'status': 'IN_PROGRESS' if done > 0 else 'PENDING'
        }

        if due and due <= now_plus_2h:
            urgent.append(task_obj)
        elif due and due <= today_end:
            today.append(task_obj)
        elif due and due <= week_end:
            week.append(task_obj)

    return {
        'urgent': urgent,
        'today': today,
        'this_week': week,
        'timestamp': datetime.now().isoformat()
    }


# ── MATERIALS: For current task ────────────────────────────
@router.get("/{opId}/material-status", dependencies=[Depends(require_roles_decorator(OPERATOR_DASHBOARD_ROLES)), Depends(own_operator_path)])
def get_operator_materials(opId: int, db=Depends(get_db)):
    """
    Materials needed for operator's current task (most urgent)
    """
    # The OF of the operation he is working on (IN_PROGRESS first), else his next one.
    # Operators are assigned per operation (op_operateurs), not on the OF itself.
    current_task = q(db, """
        SELECT o.id, o.numero, o.produit_id, o.statut
        FROM ordres_fabrication o
        JOIN of_operations op ON op.of_id = o.id
        JOIN op_operateurs oo ON oo.of_operation_id = op.id
        WHERE oo.operateur_id = %s
          AND o.statut IN ('APPROVED', 'IN_PROGRESS')
          AND op.statut IN ('PENDING', 'IN_PROGRESS')
        ORDER BY (op.statut = 'IN_PROGRESS') DESC, o.date_echeance ASC NULLS LAST, op.ordre
        LIMIT 1
    """, (opId,), fetch_one=True)

    materials = []
    if current_task:
        # The OF's own material list (edited quantities included), not the product's default BOM
        mats = q(db, """
            SELECT m.id, m.nom, m.unite, ob.quantite_planifiee quantite_needed, m.stock_actuel
            FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
            WHERE ob.of_id = %s ORDER BY m.nom
        """, (current_task['id'],))
        started = current_task.get('statut') == 'IN_PROGRESS'

        for mat in mats or []:
            available = float(mat.get('stock_actuel', 0) or 0)
            needed = float(mat.get('quantite_needed', 0) or 0)
            if started:
                status = 'OK'   # already taken out of stock for this OF at production start
            else:
                status = 'OK' if available >= needed else ('LOW' if available > 0 else 'MISSING')

            materials.append({
                'name': mat['nom'],
                'unit': mat['unite'],
                'needed': f"{needed:.1f}",
                'available': f"{available:.1f}",
                'status': status
            })

    return {
        'current_task': current_task['numero'] if current_task else None,
        'materials': materials,
        'timestamp': datetime.now().isoformat()
    }


# ── MESSAGES: Task comments and communications ─────────────
@router.get("/{opId}/messages", dependencies=[Depends(require_roles_decorator(OPERATOR_DASHBOARD_ROLES)), Depends(own_operator_path)])
def get_operator_messages(opId: int, db=Depends(get_db)):
    """
    Recent comments, messages, and task handover notes from audit log
    """
    # Using audit_log if available, otherwise return empty
    try:
        msgs = q(db, """
            SELECT id, timestamp_utc as created_at, user_nom, action_type,
                   entity_numero, changes_summary
            FROM audit_log
            WHERE application_module = 'OPERATOR_MESSAGE'
              AND user_id IN (SELECT id FROM users WHERE operateur_id = %s)
            ORDER BY timestamp_utc DESC
            LIMIT 20
        """, (opId,))
        # Only this operator's own messages: the audit trail of managers (invoices, payroll…)
        # is not shop-floor information.
    except Exception:
        logger.exception("operator messages")
        msgs = []

    messages = []
    for msg in msgs or []:
        messages.append({
            'id': msg.get('id', 0),
            'from': msg.get('user_nom', 'System'),
            'type': msg.get('action_type', 'INFO'),
            'task': msg.get('entity_numero', 'N/A'),
            'message': msg.get('changes_summary') or '',
            'timestamp': msg.get('created_at').isoformat() if msg.get('created_at') else datetime.now().isoformat()
        })

    return {
        'messages': messages,
        'total': len(messages),
        'timestamp': datetime.now().isoformat()
    }


# ── POST MESSAGE: Operator can send messages/requests ──────
@router.post("/{opId}/message", dependencies=[Depends(require_roles_decorator(OPERATOR_DASHBOARD_ROLES)), Depends(own_operator_path)])
def post_operator_message(opId: int, data: dict, user=Depends(get_current_user), db=Depends(get_db)):
    """
    Operator sends message: help request, issue report, etc.
    """
    try:
        msg_type = str(data.get('type', 'REQUEST')).upper()  # REQUEST, ISSUE, HELP, OTHER
        if msg_type not in {'REQUEST', 'ISSUE', 'HELP', 'OTHER'}:
            msg_type = 'OTHER'
        if not str(data.get('message', '')).strip():
            raise HTTPException(400, "Message vide")
        content = data.get('message', '')
        task_id = data.get('task_id')
        numero = None   # the work order concerned, so the chief sees where the problem is
        try:
            if task_id:
                row = q(db, """SELECT o.numero FROM of_operations op JOIN ordres_fabrication o ON o.id = op.of_id
                               WHERE op.id=%s""", (int(task_id),), fetch_one=True)
                numero = (row or {}).get("numero")
        except (TypeError, ValueError):
            numero = None

        exe(db, """
            INSERT INTO audit_log (user_id, user_nom, user_role, action_type, entity_type, entity_numero,
                                   changes_summary, application_module)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """, (user.get('id'), f"{user.get('prenom', '')} {user.get('nom', '')}".strip() or 'Unknown',
              user.get('role'), f'OPERATOR_{msg_type}', 'OPERATOR', numero, str(content)[:2000], 'OPERATOR_MESSAGE'))

        # Delivered to the workshop chief and supervisor through their notifications (Mon espace)
        return {'status': 'sent', 'message': 'Message envoyé au chef d\'atelier'}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error posting message: {e}")
        raise HTTPException(500, "Message non envoyé")
