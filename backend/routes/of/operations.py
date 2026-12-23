"""SOFEM MES v6.0 — OF Operations (dynamic étapes)"""

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from typing import List, Optional
from datetime import datetime, date, timedelta
import logging
from database import get_db, q, exe, serialize, log_change, atomic
from auth import require_any_role, get_current_user
from routes.of.access import load_of_for, user_numeric_id, user_role
from models import OperationCreate, OperationUpdate
from routes.settings import get_all_settings
from routes.of import workflow_rules as rules
from routes.of.costs import marge_pct
from routes.of.snapshot_capture import capture_of_snapshot

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/of/{of_id}/operations", tags=["of-operations"])


def _get_op(db, of_id, op_id):
    op = q(db, "SELECT * FROM of_operations WHERE id=%s AND of_id=%s",
           (op_id, of_id), fetch_one=True)
    if not op: raise HTTPException(404, "Opération introuvable")
    return op


@router.get("")
def list_operations(of_id: int, user=Depends(require_any_role), db=Depends(get_db)):
    load_of_for(db, of_id, user)
    ops = q(db, """
        SELECT op.*, m.nom machine_nom,
               COALESCE(op.mode_calcul_mo, 'AUTO') AS mode_calcul_mo,
               op.montant_mo_pcs,
               op.montant_mo_heure
        FROM of_operations op
        LEFT JOIN machines m ON m.id = op.machine_id
        WHERE op.of_id = %s ORDER BY op.ordre, op.id
    """, (of_id,))
    for op in ops:
        op["operateurs"] = q(db, """
            SELECT o.id, o.nom, o.prenom, o.specialite,
                   o.taux_horaire, o.taux_piece, o.type_taux
            FROM op_operateurs oo
            JOIN operateurs o ON o.id = oo.operateur_id
            WHERE oo.of_operation_id = %s
        """, (op["id"],))
    return serialize(ops)


def check_machine_usable(db, machine_id):
    """A machine that is broken down, stopped or in maintenance takes no new work."""
    if not machine_id:
        return
    m = q(db, "SELECT nom, code, statut FROM machines WHERE id=%s", (machine_id,), fetch_one=True)
    if not m:
        raise HTTPException(400, "Machine introuvable")
    st = (m.get("statut") or "").upper()
    if st in ("EN_PANNE", "EN_MAINTENANCE", "ARRETEE"):
        label = {"EN_PANNE": "en panne", "EN_MAINTENANCE": "en maintenance", "ARRETEE": "arrêtée"}[st]
        raise HTTPException(409, f"Machine {m.get('code') or m.get('nom')} {label} : remettez-la en service ou choisissez une autre machine")


@router.post("", status_code=201)
@atomic
def add_operation(of_id: int, data: OperationCreate, user=Depends(get_current_user), db=Depends(get_db)):
    of = load_of_for(db, of_id, user, write=True)
    if of["statut"] in ("COMPLETED", "CANCELLED"):
        raise HTTPException(400, "OF terminé ou annulé : aucune opération ne peut être ajoutée")
    if not (data.operation_nom or "").strip():
        raise HTTPException(400, "Le nom de l'opération est obligatoire")
    # Auto-order: last + 1
    last = q(db, "SELECT MAX(ordre) mo FROM of_operations WHERE of_id=%s", (of_id,), fetch_one=True)
    ordre = (last["mo"] or 0) + 1 if data.ordre is None else data.ordre
    op_row = q(db, """
        INSERT INTO of_operations (of_id,ordre,nom,machine_id,statut)
        VALUES (%s,%s,%s,%s,'PENDING')
        RETURNING id
    """, (of_id, ordre, data.operation_nom, data.machine_id), fetch_one=True)
    op_id = op_row["id"] if op_row else None
    if op_id:
        for oper_id in data.operateur_ids:
            exe(db, "INSERT INTO op_operateurs (of_operation_id,operateur_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
                (op_id, oper_id))
    return {"id": op_id, "message": "Opération ajoutée"}


# An action typed offline may be sent much later: beyond one day its time is no longer trusted.
_DIFFERE_MAX = timedelta(hours=24)


def moment_action(op: dict, differe_secondes=None, now: datetime = None) -> datetime:
    """When the action happened. `differe_secondes`: how long it waited on the phone before being sent (an age, so a
    phone set to a wrong hour changes nothing). Used only if recent, not in the future and not before the
    operation's previous event; otherwise the server's time."""
    now = now or datetime.now()
    if not differe_secondes or not 0 < differe_secondes <= _DIFFERE_MAX.total_seconds():
        return now
    quand = now - timedelta(seconds=differe_secondes)
    avant = [op[k] for k in ("debut", "fin", "pause_debut", "dernier_evenement") if op.get(k)]
    return now if avant and quand < max(avant) else quand


def _first_time(db, user, action: str, of_id: int, op_id: int) -> bool:
    """Remember an action (with the update itself: a refused one may be sent again). False when already done,
    e.g. the answer was lost and the phone sends it again after someone else moved the operation on.
    Kept with the Idempotency-Keys of the POST requests, which are cleaned after 48 h."""
    return bool(q(db, """
        INSERT INTO idempotency_keys (user_id, idem_key, method, path, request_hash, state)
        VALUES (%s, %s, 'PUT', %s, '', 'done') ON CONFLICT DO NOTHING RETURNING 1 AS ok
    """, (user_numeric_id(user) or 0, f"op:{action}", f"/api/of/{of_id}/operations/{op_id}"), fetch_one=True))


@router.put("/{op_id}")
@atomic
def update_operation(of_id: int, op_id: int, data: OperationUpdate,
                     user=Depends(require_any_role), db=Depends(get_db),
                     action: Optional[str] = Query(None, max_length=100), request: Request = None):
    """`action`: the client's id for this action, the same on every retry: it is then carried out once."""
    q(db, "SELECT id FROM of_operations WHERE id=%s AND of_id=%s FOR UPDATE", (op_id, of_id))
    op = _get_op(db, of_id, op_id)
    before_op = serialize(dict(op))  # snapshot for the audit trail
    quand = moment_action(op, data.differe_secondes)
    if data.statut is not None and data.statut != op.get("statut"):
        of_statut = (q(db, "SELECT statut FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True) or {}).get("statut")
        if of_statut == "DRAFT":
            raise HTTPException(400, "Approuvez l'OF avant de démarrer ses opérations")
        if of_statut == "CANCELLED":
            raise HTTPException(400, "OF annulé : ses opérations ne peuvent plus être démarrées ni terminées")

    role = user.get("role") if user else None
    if role != "OPERATOR":
        # Office roles: same scope as the OF itself (a chief only on the OFs he may open)
        load_of_for(db, of_id, user, write=data.statut is not None or data.operation_nom is not None
                    or data.machine_id is not None)
    if data.statut == "IN_PROGRESS" and op.get("statut") != "IN_PROGRESS":
        check_machine_usable(db, data.machine_id or op.get("machine_id"))

    if role == "OPERATOR":
        operateur_id = user.get("operateur_id")
        if not operateur_id:
            # JWT pre-dates the auto-link fix — resolve from DB in real time
            user_id = int(user["sub"])
            user_row = q(db, "SELECT operateur_id, prenom, nom FROM users WHERE id=%s",
                         (user_id,), fetch_one=True)
            operateur_id = user_row.get("operateur_id") if user_row else None
            if not operateur_id and user_row:
                oper = q(db,
                    "SELECT id FROM operateurs WHERE LOWER(prenom)=%s AND LOWER(nom)=%s AND actif=TRUE LIMIT 1",
                    (user_row["prenom"].lower().strip(), user_row["nom"].lower().strip()),
                    fetch_one=True)
                if oper:
                    operateur_id = oper["id"]
                    exe(db, "UPDATE users SET operateur_id=%s WHERE id=%s", (operateur_id, user_id))
                    from auth import forget_user
                    forget_user(user_id, db)                    # the operator link is part of the cached account state
        if not operateur_id:
            raise HTTPException(403, "Opérateur non associé au compte")
        linked = q(db, "SELECT 1 FROM op_operateurs WHERE of_operation_id=%s AND operateur_id=%s LIMIT 1",
                   (op_id, operateur_id), fetch_one=True)
        if not linked:
            raise HTTPException(403, "Accès refusé — cette opération ne vous est pas assignée")

        # Time-only edits (duree_reelle without statut change) are always allowed for own op
        # For statut changes, enforce sequential rule
        if data.statut == "IN_PROGRESS":
            prev = q(db, """
                SELECT id, statut FROM of_operations
                WHERE of_id=%s AND ordre < %s
                ORDER BY ordre DESC LIMIT 1
            """, (of_id, op.get("ordre", 0)), fetch_one=True)
            if prev and prev["statut"] not in ("IN_PROGRESS", "COMPLETED"):
                raise HTTPException(409,
                    "L'opération précédente doit être démarrée avant de démarrer celle-ci")

    if action and not _first_time(db, user, action, of_id, op_id):
        return {"message": "Action déjà enregistrée"}

    fields, params = [], []

    if data.pause is not None:
        if op.get("statut") != "IN_PROGRESS":
            raise HTTPException(400, "Seule une opération en cours peut être mise en pause")
        if data.pause and not op.get("pause_debut"):
            fields.append("pause_debut=%s"); params.append(quand)
            fields.append("dernier_evenement=%s"); params.append(quand)
        elif not data.pause and op.get("pause_debut"):
            secs = max(0, int((quand - op["pause_debut"]).total_seconds()))
            fields.append("pause_debut=NULL")
            fields.append("pause_secondes=%s"); params.append(int(op.get("pause_secondes") or 0) + secs)
            fields.append("dernier_evenement=%s"); params.append(quand)

    if data.operation_nom is not None and role != "OPERATOR":
        fields.append("nom=%s"); params.append(data.operation_nom)
    if data.machine_id    is not None and role != "OPERATOR":
        fields.append("machine_id=%s"); params.append(data.machine_id)
    if data.notes         is not None: fields.append("notes=%s");         params.append(data.notes)
    if data.duree_reelle  is not None: fields.append("duree_reelle=%s");  params.append(data.duree_reelle)
    if data.quantite_rebut is not None:
        of_qty = (q(db, "SELECT quantite FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True) or {}).get("quantite")
        if of_qty is not None and data.quantite_rebut > float(of_qty):
            raise HTTPException(400, "Les pièces rebutées dépassent la quantité de l'OF")
        fields.append("quantite_rebut=%s"); params.append(data.quantite_rebut)

    # The same status sent again (a retry, a double tap) leaves the recorded times alone
    if data.statut is not None and data.statut != op.get("statut"):
        fields.append("statut=%s"); params.append(data.statut)
        if data.statut in ("IN_PROGRESS", "COMPLETED"):
            fields.append("dernier_evenement=%s"); params.append(quand)
        if data.statut == "IN_PROGRESS":
            fields.append("debut=%s"); params.append(quand)
            fields.append("pause_debut=NULL"); fields.append("pause_secondes=0")   # a new run counts its own pauses
        elif data.statut == "COMPLETED":
            fields.append("fin=%s"); params.append(quand)
            # Auto-calc duration if not overridden
            fields.append("pause_debut=NULL")
            if data.duree_reelle is None and op.get("debut"):
                try:
                    paused = int(op.get("pause_secondes") or 0)
                    if op.get("pause_debut"):
                        paused += int((quand - op["pause_debut"]).total_seconds())
                    dur = max(0, int(((quand - op["debut"]).total_seconds() - paused) / 60))
                    fields.append("duree_reelle=%s"); params.append(dur)
                except (TypeError, AttributeError) as e:
                    logger.warning(f"Error calculating operation duration: {e}")

    # Manual labor-cost mode fields (non-OPERATOR roles only)
    if role != "OPERATOR":
        if data.mode_calcul_mo is not None:
            fields.append("mode_calcul_mo=%s"); params.append(data.mode_calcul_mo)
        if data.montant_mo_pcs is not None:
            fields.append("montant_mo_pcs=%s"); params.append(data.montant_mo_pcs)
        if data.montant_mo_heure is not None:
            fields.append("montant_mo_heure=%s"); params.append(data.montant_mo_heure)

    if fields:
        params.append(op_id)
        exe(db, f"UPDATE of_operations SET {','.join(fields)} WHERE id=%s", params)

    # Propagate manual rate back to operator profile(s) assigned to this operation
    if role != "OPERATOR" and data.mode_calcul_mo in ("MANUEL_PCS", "MANUEL_HEURE"):
        assigned_ops = q(db, """
            SELECT operateur_id FROM op_operateurs WHERE of_operation_id=%s
        """, (op_id,))
        for row in (assigned_ops or []):
            oper_id = row.get("operateur_id")
            if not oper_id:
                continue
            if data.mode_calcul_mo == "MANUEL_PCS" and data.montant_mo_pcs is not None:
                exe(db, """
                    UPDATE operateurs
                    SET taux_piece=%s, type_taux='PIECE'
                    WHERE id=%s
                """, (data.montant_mo_pcs, oper_id))
            elif data.mode_calcul_mo == "MANUEL_HEURE" and data.montant_mo_heure is not None:
                exe(db, """
                    UPDATE operateurs
                    SET taux_horaire=%s, type_taux='HORAIRE'
                    WHERE id=%s
                """, (data.montant_mo_heure, oper_id))

    # ── Audit trail: record field-level before/after on the OF history ──────
    try:
        _LOG_FIELDS = ["statut", "duree_reelle", "quantite_rebut", "mode_calcul_mo",
                       "montant_mo_pcs", "montant_mo_heure", "nom", "machine_id", "notes"]
        after_op = serialize(_get_op(db, of_id, op_id))
        before_subset = {f: before_op.get(f) for f in _LOG_FIELDS}
        after_subset  = {f: after_op.get(f)  for f in _LOG_FIELDS}
        of_row = q(db, "SELECT numero FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
        log_change(
            db, user=user, entity_type="OF", entity_id=of_id,
            entity_numero=(of_row or {}).get("numero"),
            before=before_subset, after=after_subset,
            action="UPDATE", module="OF_OPERATIONS", request=request,
            reason=f"Opération « {op.get('nom','—')} »",
        )
    except Exception as e:
        logger.warning(f"Failed to log operation change (of={of_id}, op={op_id}): {e}")

    # ── Sync OF status & snapshot after every operation save ────────────────
    # A correction that does not change the operation's status (time, notes, rates)
    # only recomputes the costs: the OF keeps its status (finished, cancelled...).
    _sync_of_after_op_change(db, of_id, status_changed=data.statut is not None)

    return {"message": f"Opération → {data.statut or 'mis à jour'}"}


def op_labour_cost(db, op_rec: dict, qty: float, default_minutes: float = 60) -> float:
    """Labour cost of one OF operation. The actual time (duree_reelle, minutes) is the time of the
    operation for the whole OF, not per piece; a piece rate is paid per piece. Every operator on the
    operation is paid. The OF page, the actual costs and the reports all use this."""
    minutes = float(op_rec.get("duree_reelle") or 0) or default_minutes
    mode = op_rec.get("mode_calcul_mo") or "AUTO"
    if mode == "MANUEL_PCS":
        return float(op_rec.get("montant_mo_pcs") or 0) * qty
    if mode == "MANUEL_HEURE":
        return float(op_rec.get("montant_mo_heure") or 0) * minutes / 60
    operateurs = q(db, """
        SELECT DISTINCT o.id, o.taux_horaire, o.taux_piece, o.type_taux
        FROM op_operateurs oo JOIN operateurs o ON o.id = oo.operateur_id
        WHERE oo.of_operation_id = %s
    """, (op_rec["id"],))
    operateurs = operateurs if isinstance(operateurs, list) else ([operateurs] if isinstance(operateurs, dict) else [])
    is_autocad = "autocad" in str(op_rec.get("operation_nom", "")).lower()
    cost = 0.0
    for oper in operateurs:
        if not isinstance(oper, dict):
            continue
        if is_autocad:
            if oper.get("type_taux") == "PIECE":
                cost += float(oper.get("taux_piece") or 0)
        elif oper.get("type_taux") == "PIECE":
            cost += qty * float(oper.get("taux_piece") or 0)
        elif oper.get("type_taux") == "HORAIRE":
            cost += minutes / 60 * float(oper.get("taux_horaire") or 0)
    return cost


def recompute_actual_costs(db, of_id: int):
    """Actual costs of the OF from its BOM and COMPLETED operations, written to of_invoice_snapshot.

    Used after every operation change and when the OF is completed by its status.
    """
    try:
        bom_cost = q(db, """
            SELECT COALESCE(SUM(ob.quantite_requise * m.prix_unitaire), 0) AS total
            FROM of_bom ob JOIN materiaux m ON m.id = ob.materiau_id
            WHERE ob.of_id = %s
        """, (of_id,), fetch_one=True)
        actual_material_cost = float(bom_cost.get("total") or 0)

        ops_done = q(db, """
            SELECT o.id, o.nom AS operation_nom, o.duree_reelle,
                   o.mode_calcul_mo, o.montant_mo_pcs, o.montant_mo_heure
            FROM of_operations o
            WHERE o.of_id = %s AND o.statut = 'COMPLETED'
            ORDER BY o.ordre, o.id
        """, (of_id,))
        ops_done = ops_done if isinstance(ops_done, list) else ([ops_done] if isinstance(ops_done, dict) else [])

        of_info = q(db, "SELECT quantite FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
        qty = float((of_info or {}).get("quantite") or 1)
        actual_labor_cost = 0.0

        for op_rec in ops_done:
            if isinstance(op_rec, dict):
                actual_labor_cost += op_labour_cost(db, op_rec, qty)

        snap = q(db, """
            SELECT montant_vente_ht, cost_sous_traitance
            FROM of_invoice_snapshot WHERE of_id = %s
        """, (of_id,), fetch_one=True)
        montant_ht     = float((snap or {}).get("montant_vente_ht") or 0)
        sous_traitance = float((snap or {}).get("cost_sous_traitance") or 0)
        try:   # Paramètres > Finance: overhead (frais généraux) on materials and labour
            overhead_pct = max(0.0, float(get_all_settings(db).get("overhead_pct") or 0))
        except (TypeError, ValueError):
            overhead_pct = 0.0
        actual_total   = round((actual_material_cost + actual_labor_cost) * (1 + overhead_pct / 100), 3) + sous_traitance
        margin         = montant_ht - actual_total
        margin_pct     = marge_pct(margin, montant_ht)

        exe(db, """
            UPDATE of_invoice_snapshot
            SET cost_materiel_reel       = %s,
                cost_main_oeuvre_reel    = %s,
                cost_total_reel          = %s,
                marge_brute_reel         = %s,
                marge_pourcentage_reel   = %s,
                snapshot_at_completion   = NOW()
            WHERE of_id = %s
        """, (actual_material_cost, actual_labor_cost, actual_total, margin, margin_pct, of_id))

        logger.info(f"OF {of_id} snapshot updated: mat={actual_material_cost:.3f} mo={actual_labor_cost:.3f} total={actual_total:.3f} marge={margin:.3f} ({margin_pct:.1f}%)")
    except Exception as e:
        logger.warning(f"Failed to update invoice snapshot for OF {of_id}: {e}")
        import traceback; traceback.print_exc()


def _sync_of_after_op_change(db, of_id: int, status_changed: bool = True):
    """Re-evaluate OF status and update snapshot/costs after any operation change."""
    ops_all = q(db, "SELECT statut FROM of_operations WHERE of_id=%s", (of_id,))
    statuts = [o["statut"] for o in (ops_all or [])]
    if not statuts:
        return
    if not status_changed or (q(db, "SELECT statut FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True) or {}).get("statut") == "CANCELLED":
        try:
            capture_of_snapshot(db, of_id, user_id=None)
        except Exception as e:
            logger.warning(f"capture_of_snapshot failed for OF {of_id}: {e}")
        recompute_actual_costs(db, of_id)
        return

    settings = {}
    try:
        settings = get_all_settings(db)
    except Exception as e:
        logger.warning(f"Failed to get settings: {e}")

    of_row = q(db, "SELECT id, numero, statut, quantite FROM ordres_fabrication WHERE id=%s",
               (of_id,), fetch_one=True) or {"id": of_id, "statut": None}
    all_done = all(s == "COMPLETED" for s in statuts)
    target = None
    if all_done:
        # With "contrôle qualité avant de terminer", the OF waits IN_PROGRESS for a CONFORME control
        target = "IN_PROGRESS" if rules.quality_block(db, of_row, settings) else "COMPLETED"
    elif any(s in ("IN_PROGRESS", "COMPLETED") for s in statuts):
        target = "IN_PROGRESS"
    if target and of_row.get("statut") == "APPROVED":
        # The first operation starts the OF: same condition as starting the OF itself
        block = rules.pending_da_block(db, of_id, settings)
        if block:
            raise HTTPException(409, block["message"])
    if target:
        exe(db, "UPDATE ordres_fabrication SET statut=%s WHERE id=%s", (target, of_id))
        if of_row.get("statut") not in ("IN_PROGRESS", "COMPLETED"):
            # production has started: materials leave the stock (setting stock_deduction_auto)
            rules.deduct_stock_at_start(db, of_row, None, settings)
    else:
        # All PENDING — revert OF to approved/draft if it was completed
        exe(db, """
            UPDATE ordres_fabrication
            SET statut = CASE WHEN statut='COMPLETED' THEN 'APPROVED' ELSE statut END
            WHERE id=%s
        """, (of_id,))

    # Always re-capture snapshot so fiche/intern PDFs reflect latest operation state
    try:
        capture_of_snapshot(db, of_id, user_id=None)
    except Exception as e:
        logger.warning(f"capture_of_snapshot failed for OF {of_id}: {e}")

    recompute_actual_costs(db, of_id)

    # Quality control created when the OF is completed (setting cq_auto_creation)
    if target == "COMPLETED":
        try:
            rules.create_auto_bl(db, of_id, of_row.get("quantite"), settings=settings,
                                 notes=f"Auto-créé à la fin de OF #{of_row.get('numero') or of_id}")
        except Exception as e:
            logger.warning(f"Failed to auto-create BL for OF {of_id}: {e}")
        try:
            rules.on_completed(db, of_row, settings)
        except Exception as e:
            logger.warning(f"Failed to auto-create quality ticket for OF {of_id}: {e}")


@router.delete("/{op_id}")
def delete_operation(of_id: int, op_id: int, user=Depends(get_current_user), db=Depends(get_db)):
    load_of_for(db, of_id, user, write=True)
    op = _get_op(db, of_id, op_id)
    if op.get("statut") in ("IN_PROGRESS", "COMPLETED"):
        raise HTTPException(409, "Une opération démarrée ou terminée porte des temps réels : elle ne peut pas être supprimée")
    exe(db, "DELETE FROM of_operations WHERE id=%s", (op_id,))
    return {"message": "Opération supprimée"}


@router.put("/{op_id}/operateurs")
@atomic
def set_operateurs(of_id: int, op_id: int, operateur_ids: List[int],
                   user=Depends(get_current_user), db=Depends(get_db)):
    load_of_for(db, of_id, user, write=True)
    _get_op(db, of_id, op_id)
    exe(db, "DELETE FROM op_operateurs WHERE of_operation_id=%s", (op_id,))
    for oid in operateur_ids:
        exe(db, "INSERT INTO op_operateurs (of_operation_id,operateur_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
            (op_id, oid))
    return {"message": f"{len(operateur_ids)} opérateur(s) assigné(s)"}
