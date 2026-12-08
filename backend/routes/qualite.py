"""
SOFEM MES v4.0 — Contrôle Qualité & Non-Conformités
SMARTMOVE · Mahmoud Njeh
"""

from fastapi import APIRouter, Depends, HTTPException, Request
from database import get_db, q, exe, serialize, log_activity, exe_id, atomic
from auth import require_roles_decorator, require_manager_or_admin, get_current_user, require_any_role

# Who works on quality (nav.ts: quality / nonConformities pages). Anyone may REPORT a defect (POST /nc).
QUALITY_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "QUALITY_MANAGER"]
# The workshop chief also sees the planned controls on the calendar.
QUALITY_VIEW_ROLES = QUALITY_ROLES + ["CHEF_ATELIER"]
require_quality = require_roles_decorator(QUALITY_ROLES)
from models import CQCreate, CQUpdate, NCCreate, NCUpdate
from activity_logger import log_database_operation, log_with_data, log_status_transition
from datetime import date

router = APIRouter(prefix="/api/qualite", tags=["qualite"])


def _nc_columns(conn):
    rows = q(conn, """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'non_conformites'
    """)
    return {r["column_name"] for r in rows}


def _pick_col(cols, *candidates):
    for name in candidates:
        if name in cols:
            return name
    return None


# ── CONTRÔLES QUALITÉ ─────────────────────────────────────

@router.get("/controles", dependencies=[Depends(require_roles_decorator(QUALITY_VIEW_ROLES))])
def list_controles(conn=Depends(get_db), user=Depends(get_current_user)):
    rows = q(conn, """
        SELECT cq.*,
               of_.numero AS of_numero, of_.produit_id,
               p.nom as produit_nom,
               o.nom as operateur_nom, o.prenom as operateur_prenom
        FROM controles_qualite cq
        LEFT JOIN ordres_fabrication of_ ON of_.id = cq.of_id
        LEFT JOIN produits p ON p.id = of_.produit_id
        LEFT JOIN operateurs o ON o.id = cq.operateur_id
        ORDER BY cq.date_control DESC
    """)
    return serialize(rows)


@router.post("/controles", status_code=201, dependencies=[Depends(require_quality)])
@log_database_operation(action="CREATE", entity_type="CONTROLE_QC")
def create_controle(data: CQCreate, conn=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    count = q(conn, "SELECT COUNT(*) as c FROM controles_qualite", fetch_one=True)["c"]
    cq_num = f"CQ-{date.today().year}-{count+1:04d}"
    cid = exe_id(conn, """
        INSERT INTO controles_qualite
        (cq_numero,of_id,type_controle,operateur_id,date_control,statut,
         quantite_controlée,quantite_conforme,quantite_rebut,notes)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (cq_num, data.of_id, data.type_controle, data.operateur_id,
          data.date_controle, data.statut, data.quantite_controlee,
          data.quantite_conforme, data.quantite_rebut, data.notes))
    
    # Log the activity
    user_id = user.get("id") if user else None
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
    log_activity(
        conn, "CREATE", "CONTROLE_QC", cid, cq_num,
        user_id, user_nom,
        new_value={
            "type_controle": data.type_controle,
            "operateur_id": data.operateur_id,
            "of_id": data.of_id,
            "statut": data.statut,
            "quantite_controlée": data.quantite_controlee,
            "quantite_conforme": data.quantite_conforme,
            "quantite_rebut": data.quantite_rebut
        },
        changes_summary=f"Contrôle qualité {cq_num} créé"
    )
    
    return {"id": cid, "cq_numero": cq_num, "message": "Contrôle créé"}


@router.put("/controles/{cid}", dependencies=[Depends(require_quality)])
@log_with_data(action="UPDATE", entity_type="CONTROLE_QC", entity_id_param="cid")
def update_controle(cid: int, data: CQUpdate, conn=Depends(get_db), user=Depends(get_current_user), request: Request = None):
    # Map Pydantic field names to actual DB column names (accent in DB column)
    FIELD_MAP = {"quantite_controlee": "quantite_controlée"}
    
    # Get old values for logging
    old_cq = q(conn, "SELECT cq_numero, statut, quantite_controlée, quantite_conforme, quantite_rebut FROM controles_qualite WHERE id=%s", (cid,), fetch_one=True)
    if not old_cq:
        raise HTTPException(404, "Contrôle non trouvé")
    
    fields, vals = [], []
    for f, v in data.dict(exclude_none=True).items():
        db_col = FIELD_MAP.get(f, f)
        fields.append(f"{db_col}=%s")
        vals.append(v)
    if not fields:
        raise HTTPException(400, "Aucune donnée")
    vals.append(cid)
    exe(conn, f"UPDATE controles_qualite SET {','.join(fields)} WHERE id=%s", vals)
    
    # Log the activity
    user_id = user.get("id") if user else None
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
    log_activity(
        conn, "UPDATE", "CONTROLE_QC", cid, old_cq.get("cq_numero"),
        user_id, user_nom,
        old_value={"statut": old_cq.get("statut"), "quantite_controlée": old_cq.get("quantite_controlée"), "quantite_conforme": old_cq.get("quantite_conforme")},
        new_value=data.dict(exclude_none=True),
        changes_summary=f"Contrôle qualité {old_cq.get('cq_numero')} mis à jour"
    )
    
    return {"message": "Contrôle mis à jour"}


# ── NON-CONFORMITÉS ───────────────────────────────────────

@router.get("/nc", dependencies=[Depends(require_quality)])
def list_nc(conn=Depends(get_db), user=Depends(get_current_user)):
    cols = _nc_columns(conn)
    status_col = _pick_col(cols, "statut", "resultat") or "resultat"
    severity_col = _pick_col(cols, "gravite", "severite") or "severite"
    detected_col = _pick_col(cols, "created_at", "date_detection") or "date_detection"

    rows = q(conn, f"""
        SELECT nc.*,
               cq.cq_numero,
               of_.numero AS of_numero,
               o.nom as responsable_nom, o.prenom as responsable_prenom,
               nc.{severity_col} AS gravite,
               COALESCE(nc.{status_col}, 'OUVERTE') AS statut,
               nc.{detected_col} AS detected_at,
               GREATEST(0, CAST(EXTRACT(EPOCH FROM (NOW() - nc.{detected_col})) / 86400 AS INTEGER)) AS sla_age_days,
               CASE
                   WHEN nc.{severity_col} = 'CRITIQUE' THEN 3
                   WHEN nc.{severity_col} = 'MAJEURE' THEN 7
                   ELSE 14
               END AS sla_target_days,
               CASE
                   WHEN GREATEST(0, CAST(EXTRACT(EPOCH FROM (NOW() - nc.{detected_col})) / 86400 AS INTEGER)) >
                        CASE
                            WHEN nc.{severity_col} = 'CRITIQUE' THEN 3
                            WHEN nc.{severity_col} = 'MAJEURE' THEN 7
                            ELSE 14
                        END
                   THEN TRUE ELSE FALSE
               END AS sla_overdue
        FROM non_conformites nc
        LEFT JOIN controles_qualite cq ON cq.id = nc.cq_id
        LEFT JOIN ordres_fabrication of_ ON of_.id = nc.of_id
        LEFT JOIN operateurs o ON o.id = nc.responsable_id
        ORDER BY nc.{detected_col} DESC
    """)
    return serialize(rows)


@router.get("/nc/open-count", dependencies=[Depends(require_quality)])
def open_nc_count(conn=Depends(get_db)):
    """Non-conformities not yet closed (OUVERTE or EN_COURS), for the menu badge. Same status reading as list_nc;
    declared before "/nc/{nid}", which would otherwise capture "open-count"."""
    status_col = _pick_col(_nc_columns(conn), "statut", "resultat") or "resultat"
    row = q(conn, f"SELECT COUNT(*) AS n FROM non_conformites WHERE COALESCE({status_col}, 'OUVERTE') <> 'CLOTUREE'", fetch_one=True)
    return {"count": int((row or {}).get("n") or 0)}


@router.get("/nc/{nid}/timeline")
def get_nc_timeline(nid: int, conn=Depends(get_db), user=Depends(require_quality)):
    rows = q(conn, """
        SELECT id, timestamp_utc, action_type, entity_type, entity_id, entity_numero,
               user_id, user_nom, user_role, changes_summary, reason, old_value, new_value
        FROM audit_log
        WHERE entity_type = 'NON_CONFORMITE' AND entity_id = %s
        ORDER BY timestamp_utc DESC
    """, (nid,))
    return serialize(rows)


@router.get("/nc/{nid}")
def get_nc_details(nid: int, conn=Depends(get_db), user=Depends(require_quality)):
    cols = _nc_columns(conn)
    status_col = _pick_col(cols, "statut", "resultat") or "resultat"
    severity_col = _pick_col(cols, "gravite", "severite") or "severite"
    detected_col = _pick_col(cols, "created_at", "date_detection") or "date_detection"

    row = q(conn, f"""
        SELECT nc.*,
               cq.cq_numero,
               of_.numero AS of_numero,
               o.nom as responsable_nom, o.prenom as responsable_prenom,
               nc.{severity_col} AS gravite,
               COALESCE(nc.{status_col}, 'OUVERTE') AS statut,
               nc.{detected_col} AS detected_at,
               GREATEST(0, CAST(EXTRACT(EPOCH FROM (NOW() - nc.{detected_col})) / 86400 AS INTEGER)) AS sla_age_days,
               CASE
                   WHEN nc.{severity_col} = 'CRITIQUE' THEN 3
                   WHEN nc.{severity_col} = 'MAJEURE' THEN 7
                   ELSE 14
               END AS sla_target_days,
               CASE
                   WHEN GREATEST(0, CAST(EXTRACT(EPOCH FROM (NOW() - nc.{detected_col})) / 86400 AS INTEGER)) >
                        CASE
                            WHEN nc.{severity_col} = 'CRITIQUE' THEN 3
                            WHEN nc.{severity_col} = 'MAJEURE' THEN 7
                            ELSE 14
                        END
                   THEN TRUE ELSE FALSE
               END AS sla_overdue
        FROM non_conformites nc
        LEFT JOIN controles_qualite cq ON cq.id = nc.cq_id
        LEFT JOIN ordres_fabrication of_ ON of_.id = nc.of_id
        LEFT JOIN operateurs o ON o.id = nc.responsable_id
        WHERE nc.id = %s
    """, (nid,), fetch_one=True)

    if not row:
        raise HTTPException(404, "Non-conformité non trouvée")
    return serialize(row)


@router.post("/nc", status_code=201)
@log_database_operation(action="CREATE", entity_type="NON_CONFORMITE")
def create_nc(data: NCCreate, conn=Depends(get_db), user=Depends(require_any_role), request: Request = None):
    cols = _nc_columns(conn)
    status_col = _pick_col(cols, "statut", "resultat") or "resultat"
    severity_col = _pick_col(cols, "gravite", "severite") or "severite"

    if data.cq_id and not data.confirm_duplicate:
        existing = q(conn, f"""
            SELECT id, nc_numero, COALESCE({status_col}, 'OUVERTE') AS statut
            FROM non_conformites
            WHERE cq_id = %s
              AND COALESCE({status_col}, 'OUVERTE') != 'CLOTUREE'
            ORDER BY id DESC
            LIMIT 1
        """, (data.cq_id,), fetch_one=True)
        if existing:
            raise HTTPException(
                status_code=409,
                detail={
                    "message": f"Une NC est déjà ouverte pour ce CQ ({existing['nc_numero']}).",
                    "existing_nc_id": existing["id"],
                    "existing_nc_numero": existing["nc_numero"]
                }
            )

    count = q(conn, "SELECT COUNT(*) as c FROM non_conformites", fetch_one=True)["c"]
    nc_num = f"NC-{date.today().year}-{count+1:04d}"
    description = data.description if data.description else data.type_defaut
    nid = exe_id(conn, f"""
        INSERT INTO non_conformites
        (nc_numero,cq_id,of_id,type_defaut,description,{severity_col},{status_col},action_corrective,responsable_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
    """, (nc_num, data.cq_id, data.of_id, data.type_defaut, description,
          data.gravite, data.statut or 'OUVERTE', data.action_corrective, data.responsable_id))
    
    # Log the activity
    user_id = user.get("id") if user else None
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
    log_activity(
        conn, "CREATE", "NON_CONFORMITE", nid, nc_num,
        user_id, user_nom,
        new_value={
            "type_defaut": data.type_defaut,
            "description": data.description,
            "severite": data.gravite,
            "cq_id": data.cq_id,
            "of_id": data.of_id,
            "responsable_id": data.responsable_id
        },
        changes_summary=f"Non-conformité {nc_num} créée - Sévérité: {data.gravite}"
    )
    
    return {"id": nid, "nc_numero": nc_num, "message": "Non-conformité créée"}


@router.put("/nc/{nid}")
@log_with_data(action="UPDATE", entity_type="NON_CONFORMITE", entity_id_param="nid")
@atomic
def update_nc(nid: int, data: NCUpdate, conn=Depends(get_db), user=Depends(require_quality), request: Request = None):
    cols = _nc_columns(conn)
    status_col = _pick_col(cols, "statut", "resultat") or "resultat"
    severity_col = _pick_col(cols, "gravite", "severite") or "severite"
    closure_col = _pick_col(cols, "date_cloture", "date_resolution")

    # Map Pydantic field names to DB columns
    FIELD_MAP = {"gravite": severity_col, "statut": status_col}
    
    # Get old values for logging
    old_nc = q(conn, f"""
        SELECT nc_numero, {severity_col} as severite, COALESCE({status_col}, 'OUVERTE') as statut, action_corrective
        FROM non_conformites
        WHERE id=%s
    """, (nid,), fetch_one=True)
    if not old_nc:
        raise HTTPException(404, "NC non trouvée")

    payload = data.dict(exclude_none=True)

    requested_status = payload.get("statut")
    if requested_status:
        old_status = old_nc.get("statut") or "OUVERTE"
        allowed = {
            "OUVERTE": {"EN_COURS", "CLOTUREE"},
            "EN_COURS": {"CLOTUREE"},
            "CLOTUREE": set(),
        }
        if requested_status not in allowed.get(old_status, set()):
            raise HTTPException(400, f"Transition invalide: {old_status} → {requested_status}")

        if requested_status == "CLOTUREE":
            checklist = payload.get("closure_checklist") or {}
            required_checks = [
                "root_cause_identified",
                "corrective_action_implemented",
                "effectiveness_verified",
            ]
            missing = [k for k in required_checks if checklist.get(k) is not True]
            closure_reason = (payload.get("closure_reason") or "").strip()
            final_action = (payload.get("action_corrective") or old_nc.get("action_corrective") or "").strip()
            if missing:
                raise HTTPException(400, f"Checklist de clôture incomplète: {', '.join(missing)}")
            if not final_action:
                raise HTTPException(400, "Action corrective obligatoire avant clôture")
            if len(closure_reason) < 5:
                raise HTTPException(400, "Motif de clôture obligatoire (min 5 caractères)")

            if closure_col and "date_cloture" not in payload:
                payload["date_cloture"] = date.today()
    
    fields, vals = [], []
    for f, v in payload.items():
        if f in ("closure_reason", "closure_checklist", "transition_note"):
            continue
        if f == "date_cloture" and closure_col:
            fields.append(f"{closure_col}=%s")
            vals.append(v)
            continue
        db_col = FIELD_MAP.get(f, f)
        fields.append(f"{db_col}=%s")
        vals.append(v)
    if not fields:
        raise HTTPException(400, "Aucune donnée")
    vals.append(nid)
    exe(conn, f"UPDATE non_conformites SET {','.join(fields)} WHERE id=%s", vals)
    
    # Log the activity
    user_id = user.get("id") if user else None
    user_nom = f"{user.get('prenom', '')} {user.get('nom', '')}".strip() if user else "Système"
    log_activity(
        conn, "UPDATE", "NON_CONFORMITE", nid, old_nc.get("nc_numero"),
        user_id, user_nom,
        old_value={"severite": old_nc.get("severite"), "statut": old_nc.get("statut")},
        new_value=payload,
        changes_summary=f"NC {old_nc.get('nc_numero')} mise à jour"
    )

    if requested_status:
        reason = payload.get("transition_note") or payload.get("closure_reason")
        log_activity(
            conn,
            action="STATUS_CHANGED",
            entity_type="NON_CONFORMITE",
            entity_id=nid,
            entity_numero=old_nc.get("nc_numero"),
            user_id=user_id,
            user_nom=user_nom,
            old_value={"statut": old_nc.get("statut")},
            new_value={"statut": requested_status, "closure_checklist": payload.get("closure_checklist")},
            changes_summary=f"NC {old_nc.get('nc_numero')} statut: {old_nc.get('statut')} → {requested_status}",
            reason=reason,
            application_module="qualite"
        )
        
        # Auto-close CQ when NC is closed to CLOTUREE
        if requested_status == "CLOTUREE":
            nc_with_cq = q(conn, "SELECT cq_id FROM non_conformites WHERE id=%s", (nid,), fetch_one=True)
            if nc_with_cq and nc_with_cq.get("cq_id"):
                cq_id = nc_with_cq["cq_id"]
                # Check if all NCs for this CQ are now closed
                open_ncs = q(conn, f"""
                    SELECT COUNT(*) as c FROM non_conformites
                    WHERE cq_id = %s AND COALESCE({status_col}, 'OUVERTE') != 'CLOTUREE'
                """, (cq_id,), fetch_one=True)
                if open_ncs and open_ncs["c"] == 0:
                    # All NCs closed, auto-close CQ to CONFORME
                    exe(conn, "UPDATE controles_qualite SET statut=%s WHERE id=%s", ("CONFORME", cq_id))
                    cq_numero = q(conn, "SELECT cq_numero FROM controles_qualite WHERE id=%s", (cq_id,), fetch_one=True)
                    if cq_numero:
                        log_activity(
                            conn,
                            action="STATUS_CHANGED",
                            entity_type="CONTROLE_QC",
                            entity_id=cq_id,
                            entity_numero=cq_numero.get("cq_numero"),
                            user_id=user_id,
                            user_nom=user_nom,
                            old_value={"statut": "NON_CONFORME"},
                            new_value={"statut": "CONFORME"},
                            changes_summary=f"CQ {cq_numero.get('cq_numero')} auto-fermée → CONFORME (tous les NC fermés)",
                            reason="Toutes les non-conformités liées sont fermées",
                            application_module="qualite"
                        )
    
    return {"message": "NC mise à jour"}


# ── CQ DÉTAILS & HISTORIQUE ──────────────────────────────

@router.get("/cq/{cqId}")
def get_cq_details(cqId: int, conn=Depends(get_db), user=Depends(require_quality)):
    # Get CQ details
    cq = q(conn, """
        SELECT cq.*,
               of_.numero AS of_numero, of_.produit_id,
               p.nom as produit_nom,
               o.nom as operateur_nom, o.prenom as operateur_prenom
        FROM controles_qualite cq
        LEFT JOIN ordres_fabrication of_ ON of_.id = cq.of_id
        LEFT JOIN produits p ON p.id = of_.produit_id
        LEFT JOIN operateurs o ON o.id = cq.operateur_id
        WHERE cq.id = %s
    """, (cqId,), fetch_one=True)
    
    if not cq:
        raise HTTPException(404, "Contrôle de qualité non trouvé")

    if not isinstance(cq, dict):
        cq = dict(cq)
    
    # Get all NCs for this CQ
    cols = _nc_columns(conn)
    status_col = _pick_col(cols, "statut", "resultat") or "resultat"
    severity_col = _pick_col(cols, "gravite", "severite") or "severite"
    detected_col = _pick_col(cols, "created_at", "date_detection") or "date_detection"
    
    ncs = q(conn, f"""
        SELECT nc.*,
               nc.{severity_col} AS gravite,
               COALESCE(nc.{status_col}, 'OUVERTE') AS statut,
               nc.{detected_col} AS detected_at,
               GREATEST(0, CAST(EXTRACT(EPOCH FROM (NOW() - nc.{detected_col})) / 86400 AS INTEGER)) AS sla_age_days,
               CASE
                   WHEN nc.{severity_col} = 'CRITIQUE' THEN 3
                   WHEN nc.{severity_col} = 'MAJEURE' THEN 7
                   ELSE 14
               END AS sla_target_days,
               CASE
                   WHEN GREATEST(0, CAST(EXTRACT(EPOCH FROM (NOW() - nc.{detected_col})) / 86400 AS INTEGER)) >
                        CASE
                            WHEN nc.{severity_col} = 'CRITIQUE' THEN 3
                            WHEN nc.{severity_col} = 'MAJEURE' THEN 7
                            ELSE 14
                        END
                   THEN TRUE ELSE FALSE
               END AS sla_overdue
        FROM non_conformites nc
        WHERE nc.cq_id = %s
        ORDER BY nc.{detected_col} DESC
    """, (cqId,))
    
    # Get complete activity log for CQ and all its NCs
    cq_activity = q(conn, """
        SELECT id, timestamp_utc, action_type, entity_type, entity_id, entity_numero,
               user_id, user_nom, user_role, changes_summary, reason, old_value, new_value
        FROM audit_log
        WHERE entity_type = 'CONTROLE_QC' AND entity_id = %s
        ORDER BY timestamp_utc DESC
    """, (cqId,))
    
    nc_activity = []
    if ncs:
        nc_ids = tuple(nc["id"] for nc in ncs)
        nc_activity = q(conn, f"""
            SELECT id, timestamp_utc, action_type, entity_type, entity_id, entity_numero,
                   user_id, user_nom, user_role, changes_summary, reason, old_value, new_value
            FROM audit_log
            WHERE entity_type = 'NON_CONFORMITE' AND entity_id IN {str(nc_ids).replace('(', '(').replace(')', ')')}
            ORDER BY timestamp_utc DESC
        """)
    
    # Merge and sort all activities by timestamp
    all_activities = sorted(
        [(a, 'cq') for a in cq_activity] + [(a, 'nc') for a in nc_activity],
        key=lambda x: x[0].get('timestamp_utc') or '',
        reverse=True
    )
    
    return serialize({
        "cq": cq,
        "ncs": ncs,
        "cq_activity": cq_activity,
        "all_activities": all_activities
    })


# ── STATS QUALITÉ ─────────────────────────────────────────

@router.get("/stats")
def qualite_stats(conn=Depends(get_db), user=Depends(require_quality)):
    total_cq = q(conn, "SELECT COUNT(*) as c FROM controles_qualite", fetch_one=True)["c"]
    conformes = q(conn, "SELECT COUNT(*) as c FROM controles_qualite WHERE statut='CONFORME'", fetch_one=True)["c"]
    nc_ouvertes = q(conn, "SELECT COUNT(*) as c FROM non_conformites WHERE resultat IS NULL", fetch_one=True)["c"]
    nc_critiques = q(conn, "SELECT COUNT(*) as c FROM non_conformites WHERE severite='CRITIQUE' AND date_resolution IS NULL", fetch_one=True)["c"]
    taux_conformite = round((conformes / total_cq * 100), 1) if total_cq else 0
    nc_by_severite = q(conn, "SELECT severite, COUNT(*) as c FROM non_conformites GROUP BY severite")
    return serialize({
        "total_controles": total_cq,
        "conformes": conformes,
        "taux_conformite": taux_conformite,
        "nc_ouvertes": nc_ouvertes,
        "nc_critiques": nc_critiques,
        "nc_by_severite": nc_by_severite
    })
