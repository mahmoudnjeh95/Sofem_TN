"""SOFEM MES v6.0 — OF Operations (dynamic étapes)"""

from fastapi import APIRouter, Depends, HTTPException
from typing import List
from datetime import datetime, date
import logging
from database import get_db, q, exe, serialize
from auth import require_any_role, require_manager_or_admin
from models import OperationCreate, OperationUpdate
from routes.settings import get_all_settings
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


@router.post("", status_code=201, dependencies=[Depends(require_manager_or_admin)])
def add_operation(of_id: int, data: OperationCreate, db=Depends(get_db)):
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


@router.put("/{op_id}")
def update_operation(of_id: int, op_id: int, data: OperationUpdate,
                     user=Depends(require_any_role), db=Depends(get_db)):
    op = _get_op(db, of_id, op_id)

    role = user.get("role") if user else None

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

    fields, params = [], []

    if data.operation_nom is not None and role != "OPERATOR":
        fields.append("nom=%s"); params.append(data.operation_nom)
    if data.machine_id    is not None and role != "OPERATOR":
        fields.append("machine_id=%s"); params.append(data.machine_id)
    if data.notes         is not None: fields.append("notes=%s");         params.append(data.notes)
    if data.duree_reelle  is not None: fields.append("duree_reelle=%s");  params.append(data.duree_reelle)

    if data.statut is not None:
        fields.append("statut=%s"); params.append(data.statut)
        if data.statut == "IN_PROGRESS":
            fields.append("debut=%s"); params.append(datetime.now())
        elif data.statut == "COMPLETED":
            fields.append("fin=%s"); params.append(datetime.now())
            # Auto-calc duration if not overridden
            if data.duree_reelle is None and op.get("debut"):
                try:
                    dur = int((datetime.now() - op["debut"]).total_seconds() / 60)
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

    # Auto-update OF status
    ops = q(db, "SELECT statut FROM of_operations WHERE of_id=%s", (of_id,))
    statuts = [o["statut"] for o in ops]
    
    # Get settings before any transaction (to avoid "transaction aborted" errors)
    settings = None
    try:
        settings = get_all_settings(db)
    except Exception as e:
        logger.warning(f"Failed to get settings: {e}")
        settings = {}
    
    if statuts:
        if all(s == "COMPLETED" for s in statuts):
            exe(db, "UPDATE ordres_fabrication SET statut='COMPLETED' WHERE id=%s", (of_id,))
            
            # ─── CAPTURE SNAPSHOT ──────────────────────────────────
            # Create immutable backup with all OF data when completion done
            capture_of_snapshot(db, of_id, user_id=None)
            
            # Finalize invoice snapshot with actual costs (material + labor)
            try:
                # Get actual material cost from BOM (materials consumed)
                bom_cost = q(db, """
                    SELECT COALESCE(SUM(ob.quantite_requise * m.prix_unitaire), 0) as total
                    FROM of_bom ob
                    JOIN materiaux m ON m.id = ob.materiau_id
                    WHERE ob.of_id = %s
                """, (of_id,), fetch_one=True)
                actual_material_cost = float(bom_cost.get("total") or 0)
                
                # Get actual labor cost from completed operations
                ops_data = q(db, """
                    SELECT o.id, o.nom AS operation_nom, o.duree_reelle,
                           o.mode_calcul_mo, o.montant_mo_pcs, o.montant_mo_heure
                    FROM of_operations o
                    WHERE o.of_id = %s AND o.statut = 'COMPLETED'
                    ORDER BY o.ordre, o.id
                """, (of_id,))

                if ops_data is None:
                    ops_data = []
                elif isinstance(ops_data, dict):
                    ops_data = [ops_data]
                elif not isinstance(ops_data, list):
                    ops_data = []

                actual_labor_cost = 0
                of_info = q(db, "SELECT quantite FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
                qty = float(of_info.get("quantite", 1)) if of_info else 1

                for op_rec in ops_data:
                    if not isinstance(op_rec, dict):
                        continue
                    mode = op_rec.get("mode_calcul_mo") or "AUTO"

                    if mode == "MANUEL_PCS":
                        # Manual rate per piece × OF quantity
                        rate = float(op_rec.get("montant_mo_pcs") or 0)
                        actual_labor_cost += rate * qty

                    elif mode == "MANUEL_HEURE":
                        # Manual rate per hour × actual duration
                        rate = float(op_rec.get("montant_mo_heure") or 0)
                        duration_hours = (float(op_rec.get("duree_reelle") or 60)) / 60
                        actual_labor_cost += rate * duration_hours

                    else:
                        # AUTO — use operator's configured taux (legacy behaviour)
                        operateurs = q(db, """
                            SELECT DISTINCT o.taux_horaire, o.taux_piece, o.type_taux
                            FROM op_operateurs oo
                            JOIN operateurs o ON o.id = oo.operateur_id
                            WHERE oo.of_operation_id = %s
                        """, (op_rec["id"],))

                        if not operateurs:
                            operateurs = []
                        elif isinstance(operateurs, dict):
                            operateurs = [operateurs]

                        is_autocad = "autocad" in str(op_rec.get("operation_nom", "")).lower()
                        for oper in operateurs:
                            if not isinstance(oper, dict):
                                continue
                            if is_autocad:
                                if oper.get("type_taux") == "PIECE":
                                    actual_labor_cost += float(oper.get("taux_piece", 0))
                            else:
                                if oper.get("type_taux") == "PIECE":
                                    actual_labor_cost += qty * float(oper.get("taux_piece", 0))
                                elif oper.get("type_taux") == "HORAIRE":
                                    duration_hours = (float(op_rec.get("duree_reelle") or 60)) / 60
                                    actual_labor_cost += duration_hours * float(oper.get("taux_horaire", 0))
                
                # Get snapshot to calculate margins
                snapshot = q(db, """
                    SELECT montant_vente_ht, cost_sous_traitance, cost_main_oeuvre_estime
                    FROM of_invoice_snapshot
                    WHERE of_id = %s
                """, (of_id,), fetch_one=True)
                
                montant_ht = float(snapshot.get("montant_vente_ht", 0)) if snapshot else 0
                sous_traitance = float(snapshot.get("cost_sous_traitance", 0)) if snapshot else 0
                
                actual_total_cost = actual_material_cost + actual_labor_cost + sous_traitance
                actual_margin = montant_ht - actual_total_cost
                margin_pct = (actual_margin / montant_ht * 100) if montant_ht > 0 else 0
                
                # Update invoice snapshot with actual costs
                exe(db, """
                    UPDATE of_invoice_snapshot
                    SET cost_materiel_reel = %s,
                        cost_main_oeuvre_reel = %s,
                        cost_total_reel = %s,
                        marge_brute_reel = %s,
                        marge_pourcentage_reel = %s,
                        snapshot_at_completion = NOW(),
                        updated_by = %s
                    WHERE of_id = %s
                """, (actual_material_cost, actual_labor_cost, actual_total_cost, 
                      actual_margin, margin_pct, None, of_id))
                
                logger.info(f"OF {of_id} completed: Material={actual_material_cost}, Labor={actual_labor_cost}, Total={actual_total_cost}, Margin={actual_margin} ({margin_pct:.1f}%)")
            except Exception as e:
                logger.warning(f"Failed to finalize invoice snapshot for OF {of_id}: {e}")
                import traceback
                traceback.print_exc()
            
            # Auto-create quality ticket if setting enabled
            if settings.get("cq_auto_creation"):
                try:
                    of_data = q(db, "SELECT id, numero, quantite, produit_id FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
                    if of_data and not q(db, "SELECT id FROM controles_qualite WHERE of_id=%s", (of_id,), fetch_one=True):
                        count = q(db, "SELECT COUNT(*) as c FROM controles_qualite", fetch_one=True)["c"]
                        cq_num = f"CQ-{date.today().year}-{count+1:04d}"
                        exe(db, """
                            INSERT INTO controles_qualite
                            (cq_numero, of_id, type_controle, date_control, statut, quantite_controlée)
                            VALUES (%s, %s, 'FINAL', %s, 'EN_ATTENTE', %s)
                        """, (cq_num, of_id, date.today(), of_data["quantite"]))
                except Exception as e:
                    logger.warning(f"Failed to auto-create quality ticket for OF {of_id}: {e}")
        elif any(s == "IN_PROGRESS" for s in statuts):
            exe(db, "UPDATE ordres_fabrication SET statut='IN_PROGRESS' WHERE id=%s", (of_id,))

    return {"message": f"Opération → {data.statut or 'mis à jour'}"}


@router.delete("/{op_id}", dependencies=[Depends(require_manager_or_admin)])
def delete_operation(of_id: int, op_id: int, db=Depends(get_db)):
    _get_op(db, of_id, op_id)
    exe(db, "DELETE FROM of_operations WHERE id=%s", (op_id,))
    return {"message": "Opération supprimée"}


@router.put("/{op_id}/operateurs")
def set_operateurs(of_id: int, op_id: int, operateur_ids: List[int],
                   user=Depends(require_manager_or_admin), db=Depends(get_db)):
    _get_op(db, of_id, op_id)
    exe(db, "DELETE FROM op_operateurs WHERE of_operation_id=%s", (op_id,))
    for oid in operateur_ids:
        exe(db, "INSERT INTO op_operateurs (of_operation_id,operateur_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
            (op_id, oid))
    return {"message": f"{len(operateur_ids)} opérateur(s) assigné(s)"}
