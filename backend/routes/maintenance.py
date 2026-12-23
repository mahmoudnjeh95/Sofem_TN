"""
SOFEM MES v4.0 — Maintenance
SMARTMOVE · Mahmoud Njeh
"""

import logging
from safe import swallow
logger = logging.getLogger("sofem-mes")
from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize, temp_numero, finalize_number, log_activity, exe_id, atomic
from auth import require_roles_decorator, get_current_user, require_any_role, require_manager_or_admin

# Maintenance page: workshop chief (nav.ts). The supervisor sees maintenance on the calendar.
MAINT_READ_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "CHEF_ATELIER"]
MAINT_WRITE_ROLES = ["ADMIN", "MANAGER", "CHEF_ATELIER"]
require_maintenance_write = require_roles_decorator(MAINT_WRITE_ROLES)
from routes.annulation import cancel_keeping_notes
from models import MaintenanceCreate, MaintenanceUpdate, CancelRequest
from activity_logger import log_database_operation, log_with_data, log_delete, log_status_transition
from datetime import date

router = APIRouter(prefix="/api/maintenance", tags=["maintenance"])


@router.get("", dependencies=[Depends(require_roles_decorator(MAINT_READ_ROLES))])
def list_maintenance(conn=Depends(get_db), user=Depends(get_current_user)):
    try:
        # Try full schema first
        try:
            rows = q(conn, """
                SELECT 
                    om.id, om.om_numero, om.type_maintenance, om.titre, om.description,
                    om.priorite, om.statut, om.date_planifiee, om.duree_estimee,
                    om.machine_id, om.technicien_id, om.created_at, om.updated_at,
                    m.nom as machine_nom, m.code as machine_code, m.atelier,
                    o.nom as technicien_nom, o.prenom as technicien_prenom
                FROM ordres_maintenance om
                LEFT JOIN machines m ON m.id = om.machine_id
                LEFT JOIN operateurs o ON o.id = om.technicien_id
                ORDER BY om.created_at DESC
            """)
            return serialize(rows)
        except Exception as schema_err:
            # Fallback to minimal schema (PostgreSQL deployment schema)
            logger.warning(f"⚠️  Using fallback schema (columns missing): {schema_err}")
            
            # First try simple query without JOINs to get the data
            try:
                rows = q(conn, """
                    SELECT 
                        om.id, 
                        COALESCE(om.om_numero, 'OM-' || EXTRACT(YEAR FROM CURRENT_DATE) || '-' || LPAD(om.id::text, 4, '0')) as om_numero,
                        om.type_maintenance, 
                        COALESCE(om.titre, om.description, 'Maintenance') as titre,
                        om.description,
                        'NORMAL' as priorite,
                        om.statut, 
                        om.date_planifiee, 
                        0 as duree_estimee,
                        om.machine_id, 
                        om.technicien_id, 
                        CURRENT_TIMESTAMP as created_at, 
                        CURRENT_TIMESTAMP as updated_at
                    FROM ordres_maintenance om
                    ORDER BY om.id DESC LIMIT 100
                """)
                
                # Now try to enrich with machine/operator names
                try:
                    enriched = []
                    for row in rows:
                        machine_info = q(conn, "SELECT nom, code, atelier FROM machines WHERE id=%s", (row['machine_id'],), fetch_one=True) if row['machine_id'] else None
                        op_info = q(conn, "SELECT nom, prenom FROM operateurs WHERE id=%s", (row['technicien_id'],), fetch_one=True) if row['technicien_id'] else None
                        
                        row['machine_nom'] = machine_info['nom'] if machine_info else None
                        row['machine_code'] = machine_info['code'] if machine_info else None
                        row['atelier'] = machine_info['atelier'] if machine_info else None
                        row['technicien_nom'] = op_info['nom'] if op_info else None
                        row['technicien_prenom'] = op_info['prenom'] if op_info else None
                        enriched.append(row)
                    rows = enriched
                except Exception as e:
                    logger.warning(f"⚠️  Could not enrich with machine/operator info: {e}")
                    # Return rows as-is without enrichment
                    pass
                
                return serialize(rows)
            except Exception as fallback_err:
                logger.warning(f"❌ Fallback query also failed: {fallback_err}")
                import traceback
                traceback.print_exc()
                # Return empty list
                return []
                
    except Exception as e:
        logger.warning(f"❌ Maintenance list error: {e}")
        import traceback
        traceback.print_exc()
        return {"error": str(e), "data": []}


@router.get("/{oid}", dependencies=[Depends(require_roles_decorator(MAINT_READ_ROLES))])
def get_ordre(oid: int, conn=Depends(get_db), user=Depends(get_current_user)):
    try:
        # Try full schema first
        try:
            row = q(conn, """
                SELECT om.*,
                       m.nom as machine_nom, m.code as machine_code,
                       o.nom as technicien_nom, o.prenom as technicien_prenom
                FROM ordres_maintenance om
                LEFT JOIN machines m ON m.id = om.machine_id
                LEFT JOIN operateurs o ON o.id = om.technicien_id
                WHERE om.id=%s
            """, (oid,), fetch_one=True)
        except:
            # Fallback to minimal columns
            row = q(conn, """
                SELECT 
                    om.id, om.type_maintenance, om.description, om.statut, 
                    om.date_planifiee, om.machine_id, om.technicien_id, om.cout,
                    'OM-' || EXTRACT(YEAR FROM CURRENT_DATE) || '-' || LPAD(om.id::text, 4, '0') as om_numero,
                    COALESCE(om.titre, 'Maintenance') as titre,
                    'NORMAL' as priorite,
                    0 as duree_estimee,
                    om.cout as cout_estime,
                    m.nom as machine_nom, m.code as machine_code,
                    o.nom as technicien_nom, o.prenom as technicien_prenom
                FROM ordres_maintenance om
                LEFT JOIN machines m ON m.id = om.machine_id
                LEFT JOIN operateurs o ON o.id = om.technicien_id
                WHERE om.id=%s
            """, (oid,), fetch_one=True)
        
        if not row:
            raise HTTPException(404, "Ordre introuvable")
        return serialize(row)
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"❌ Get ordre error: {e}")
        raise HTTPException(500, str(e))


def _next_om_numero(conn) -> str:
    """OM-YYYY-NNNN: one more than the highest number of the year (and than any number
    already handed out), under the series lock. COUNT(*)+1 gave a deleted order's
    successor the number of an existing one."""
    from database_postgres import _next_in_series
    year = date.today().year
    cur = conn.cursor()
    cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"numero:OM:{year}",))
    cur.execute("""SELECT COALESCE(MAX(CAST(SPLIT_PART(om_numero, '-', 3) AS INTEGER)), 0) + 1
                   FROM ordres_maintenance WHERE om_numero ~ %s""", (f"^OM-{year}-[0-9]+$",))
    floor = cur.fetchone()[0]
    return f"OM-{year}-{_next_in_series(cur, 'OM', year, floor):04d}"


def _check_technicien(conn, technicien_id):
    """The technician is an active operator (Production › Opérateurs)."""
    if technicien_id is None:
        return
    row = q(conn, "SELECT actif FROM operateurs WHERE id=%s", (technicien_id,), fetch_one=True)
    if not row:
        raise HTTPException(400, "Technicien introuvable : choisissez un opérateur de la liste")
    if row.get("actif") is False:
        raise HTTPException(400, "Ce technicien est désactivé : choisissez un opérateur actif")


@router.post("", status_code=201, dependencies=[Depends(require_maintenance_write)])
@log_database_operation(action="CREATE", entity_type="MAINTENANCE")
@atomic
def create_maintenance(data: MaintenanceCreate, conn=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    _check_technicien(conn, data.technicien_id)
    try:
        om_num = _next_om_numero(conn)
        oid = exe_id(conn, """
            INSERT INTO ordres_maintenance
            (om_numero,machine_id,type_maintenance,titre,description,priorite,statut,
             technicien_id,date_planifiee,duree_estimee,cout_estime,notes)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        """, (om_num, data.machine_id, data.type_maintenance, data.titre, data.description,
              data.priorite, data.statut, data.technicien_id, data.date_planifiee,
              data.duree_estimee, data.cout_estime, data.notes))

        # Update machine status if maintenance starts
        if data.statut in ("EN_COURS",):
            exe(conn, "UPDATE machines SET statut='EN_MAINTENANCE' WHERE id=%s", (data.machine_id,))
        
        # Log the activity - ALWAYS log, even if earlier steps failed
        try:
            user_id = user.get("id") if user else None
            user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
            log_activity(
                conn, "CREATE", "MAINTENANCE", oid, om_num,
                user_id, user_nom,
                new_value={
                    "type_maintenance": data.type_maintenance,
                    "machine_id": data.machine_id,
                    "titre": data.titre,
                    "priorite": data.priorite,
                    "statut": data.statut,
                    "technicien_id": data.technicien_id,
                    "date_planifiee": str(data.date_planifiee) if data.date_planifiee else None,
                    "duree_estimee": data.duree_estimee,
                    "cout_estime": data.cout_estime
                },
                changes_summary=f"Ordre de maintenance {om_num} créé - Priorité: {data.priorite}, Type: {data.type_maintenance}"
            )
            logger.info(f"✓ [Maintenance] Activity logged for OM creation: {om_num}")
        except Exception as log_err:
            logger.warning(f"⚠️  [Maintenance] Failed to log activity: {log_err}")
            import traceback
            traceback.print_exc()
        
        # ── OF conflict detection ───────────────────────────
        of_conflicts = []
        if data.machine_id and data.date_planifiee:
            try:
                conflicts = q(conn, """
                    SELECT DISTINCT o.id, o.numero, o.statut, p.nom produit_nom
                    FROM ordres_fabrication o
                    JOIN produits p ON p.id = o.produit_id
                    JOIN of_operations oo ON oo.of_id = o.id
                    WHERE oo.machine_id = %s
                      AND o.statut IN ('APPROVED','IN_PROGRESS')
                      AND (oo.debut IS NULL OR oo.debut::date <= %s)
                      AND (oo.fin IS NULL OR oo.fin::date >= %s)
                """, (data.machine_id, data.date_planifiee, data.date_planifiee))
                if conflicts:
                    of_conflicts = [{"of_numero": c["numero"], "statut": c["statut"],
                                     "produit": c["produit_nom"]} for c in conflicts]
            except Exception:
                swallow()

        result = {"id": oid, "om_numero": om_num, "message": "Ordre de maintenance créé"}
        if of_conflicts:
            result["warning"] = f"⚠ {len(of_conflicts)} OF actif(s) sur cette machine à cette date"
            result["of_conflicts"] = of_conflicts
        return result
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"❌ Create maintenance error: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(500, f"Erreur création maintenance: {str(e)}")


def _changes(data: MaintenanceUpdate) -> dict:
    """The fields to write: those sent with a value, and those sent empty that may be empty."""
    vidables = {"technicien_id", "date_planifiee", "description", "notes"}
    return {k: v for k, v in data.dict(exclude_unset=True).items() if v is not None or k in vidables}


@router.put("/{oid}", dependencies=[Depends(require_maintenance_write)])
@log_with_data(action="UPDATE", entity_type="MAINTENANCE", entity_id_param="oid")
@atomic
def update_maintenance(oid: int, data: MaintenanceUpdate, conn=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    # Get old values for logging
    old_om = q(conn, "SELECT om_numero, machine_id, statut, priorite, type_maintenance FROM ordres_maintenance WHERE id=%s FOR UPDATE", (oid,), fetch_one=True)
    if not old_om:
        raise HTTPException(404, "OM non trouvée")
    if data.technicien_id is not None:
        _check_technicien(conn, data.technicien_id)

    fields, vals = [], []
    changes = _changes(data)
    for f, v in changes.items():
        fields.append(f"{f}=%s")
        vals.append(v)
    if not fields:
        raise HTTPException(400, "Aucune donnée")
    vals.append(oid)
    exe(conn, f"UPDATE ordres_maintenance SET {','.join(fields)} WHERE id=%s", vals)
    
    # The machine follows only when this save changes the status (adding a cost to an old order must not put a
    # broken-down machine back in service), and returns to service only once no other order is running on it.
    if data.statut is not None and data.statut != old_om["statut"] and old_om.get("machine_id"):
        mid = old_om["machine_id"]
        q(conn, "SELECT id FROM machines WHERE id=%s FOR UPDATE", (mid,))
        if data.statut == "EN_COURS":
            exe(conn, "UPDATE machines SET statut='EN_MAINTENANCE' WHERE id=%s", (mid,))
        elif data.statut == "TERMINE" and not q(
                conn, "SELECT 1 FROM ordres_maintenance WHERE machine_id=%s AND id<>%s AND statut='EN_COURS' LIMIT 1",
                (mid, oid), fetch_one=True):
            exe(conn, "UPDATE machines SET statut='OPERATIONNELLE' WHERE id=%s", (mid,))
        # The planned service is done: the hours to the next one start again (a repair does not count as a service).
        if data.statut == "TERMINE" and (changes.get("type_maintenance") or old_om["type_maintenance"]) == "PREVENTIVE":
            from routes.machines import _AUTO_HOURS
            entretien = q(conn, f"""UPDATE machines m SET dernier_entretien_heures = ROUND((m.compteur_heures + {_AUTO_HOURS})::numeric, 1)
                                    WHERE m.id=%s AND COALESCE(m.intervalle_heures, 0) > 0
                                    RETURNING dernier_entretien_heures AS h""", (mid,), fetch_one=True)
            if entretien:
                changes["dernier_entretien_heures"] = float(entretien["h"])

    # Log the activity
    user_id = user.get("id") if user else None
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
    log_activity(
        conn, "UPDATE", "MAINTENANCE", oid, old_om.get("om_numero"),
        user_id, user_nom,
        old_value={"statut": old_om.get("statut"), "priorite": old_om.get("priorite")},
        new_value=changes,
        changes_summary=f"OM {old_om.get('om_numero')} mise à jour"
    )
    
    return {"message": "Ordre mis à jour", "entretien_heures": changes.get("dernier_entretien_heures")}


@router.delete("/{oid}", dependencies=[Depends(require_maintenance_write)])
@log_delete(entity_type="MAINTENANCE")
def delete_maintenance(oid: int, conn=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    exe(conn, "DELETE FROM ordres_maintenance WHERE id=%s", (oid,))
    return {"message": "Ordre supprimé"}


@router.get("/stats/overview", dependencies=[Depends(require_maintenance_write)])
def maintenance_stats(conn=Depends(get_db), user=Depends(get_current_user)):
    try:
        total = q(conn, "SELECT COUNT(*) as c FROM ordres_maintenance", fetch_one=True)["c"]
        en_cours = q(conn, "SELECT COUNT(*) as c FROM ordres_maintenance WHERE statut='EN_COURS'", fetch_one=True)["c"]
        planifies = q(conn, "SELECT COUNT(*) as c FROM ordres_maintenance WHERE statut='PLANIFIE'", fetch_one=True)["c"]
        urgences = q(conn, "SELECT COUNT(*) as c FROM ordres_maintenance WHERE type_maintenance='URGENCE' AND statut!='TERMINE'", fetch_one=True)["c"]
        by_type = q(conn, "SELECT type_maintenance, COUNT(*) as c FROM ordres_maintenance GROUP BY type_maintenance")
        
        # Handle missing cost columns gracefully
        try:
            cout_total = q(conn, "SELECT SUM(cout_reel) as total FROM ordres_maintenance WHERE statut='TERMINE'", fetch_one=True)["total"] or 0
        except Exception as e:
            # If cout_reel column doesn't exist, use 0
            logger.warning(f"⚠️  Note: cout_reel column not available ({e}). Migration pending.")
            cout_total = 0
        
        return serialize({
            "total": total,
            "en_cours": en_cours,
            "planifies": planifies,
            "urgences": urgences,
            "by_type": by_type,
            "cout_total": cout_total
        })
    except Exception as e:
        logger.warning(f"❌ Maintenance stats error: {e}")
        # Return default stats instead of crashing
        return serialize({
            "total": 0,
            "en_cours": 0,
            "planifies": 0,
            "urgences": 0,
            "by_type": [],
            "cout_total": 0,
            "error": "Stats data temporarily unavailable"
        })


@router.put("/{oid}/cancel", dependencies=[Depends(require_maintenance_write)])
@log_status_transition(entity_type="MAINTENANCE")
@atomic
def cancel_maintenance(
        oid: int,
        data: CancelRequest,
        user=Depends(get_current_user),
        conn=Depends(get_db),
        request: Request = None
):
    """
    ISO 9001 — Cancel a maintenance order with mandatory reason.
    TERMINE orders cannot be cancelled.
    When cancelled, machine status is restored to OPERATIONNELLE.
    """
    om = q(conn, """
        SELECT om.*, m.statut machine_statut
        FROM ordres_maintenance om
        LEFT JOIN machines m ON m.id = om.machine_id
        WHERE om.id=%s
    """, (oid,), fetch_one=True)

    if not om:
        raise HTTPException(404, "Ordre de maintenance introuvable")
    if om["statut"] == "ANNULE":
        raise HTTPException(400, "Ordre déjà annulé")
    if om["statut"] == "TERMINE":
        raise HTTPException(400,
                            "Un ordre de maintenance terminé ne peut pas être annulé.")

    user_id = user.get("id")
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip()

    numero = cancel_keeping_notes(conn, "ordres_maintenance", oid, data.reason)

    # Log the OM cancellation
    log_activity(
        conn, "CANCEL", "MAINTENANCE", oid, numero,
        user_id, user_nom,
        old_value={"statut": om.get("statut")},
        new_value={"statut": "ANNULE"},
        changes_summary=f"OM {numero} annulé - Raison: {data.reason}"
    )

    # If machine was in maintenance because of this order,
    # restore it to OPERATIONNELLE
    if om["statut"] == "EN_COURS" and om.get("machine_id"):
        # Check no other active maintenance orders for this machine
        other_active = q(conn, """
            SELECT COUNT(*) n FROM ordres_maintenance
            WHERE machine_id=%s
              AND id != %s
              AND statut = 'EN_COURS'
        """, (om["machine_id"], oid), fetch_one=True)

        if not other_active or other_active["n"] == 0:
            exe(conn,
                "UPDATE machines SET statut='OPERATIONNELLE' WHERE id=%s",
                (om["machine_id"],))
            log_activity(
                conn, "UPDATE", "MACHINE", om["machine_id"], None,
                user_id, user_nom,
                old_value={"statut": "EN_MAINTENANCE"},
                new_value={"statut": "OPERATIONNELLE"},
                changes_summary=f"Machine restaurée à OPERATIONNELLE — OM {numero} annulé"
            )

    return {"message": f"Ordre {numero} annulé", "numero": numero}
