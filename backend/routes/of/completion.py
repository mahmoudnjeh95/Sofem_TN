"""
OF Completion API Routes
Integrates of_completed snapshot creation into OF workflow
"""

from fastapi import APIRouter, Depends, HTTPException, status
from datetime import datetime
from database import get_db, q, exe, serialize, log_activity, temp_numero, finalize_number
from auth import require_manager_or_admin, get_current_user
from routes.of.of_completed import (
    create_of_completed_snapshot, 
    get_of_completed,
    get_facture_data_from_snapshot,
    get_fiche_data_from_snapshot
)
import logging

logger = logging.getLogger("sofem-of-completion")
router = APIRouter(prefix="/api/of", tags=["of-completion"])


def _get_snapshot_statistics(db, of_id):
    """Get detailed statistics about what was snapshotted"""
    stats = {
        "materials_count": 0,
        "operations_count": 0,
        "materials": None,
        "operations": None
    }
    
    try:
        materials = q(db, """
            SELECT COUNT(*) as count FROM of_completed_materials WHERE of_id=%s
        """, (of_id,), fetch_one=True)
        if materials:
            stats["materials_count"] = materials.get("count", 0)
        
        operations = q(db, """
            SELECT COUNT(*) as count FROM of_completed_operations WHERE of_id=%s
        """, (of_id,), fetch_one=True)
        if operations:
            stats["operations_count"] = operations.get("count", 0)
        
        # Get detailed material data
        stats["materials"] = serialize(q(db, """
            SELECT materiau_nom, materiau_code, quantite_consommée, montant_achat_ht
            FROM of_completed_materials WHERE of_id=%s
            ORDER BY materiau_nom
        """, (of_id,)))
        
        # Get detailed operation data
        stats["operations"] = serialize(q(db, """
            SELECT machine_nom, duree_reelle_heures, cout_operation_total
            FROM of_completed_operations WHERE of_id=%s
            ORDER BY machine_nom
        """, (of_id,)))
    
    except Exception as e:
        logger.warning(f"Error gathering snapshot statistics: {e}")
    
    return stats


@router.post("/{of_id}/complete")
def complete_of(
    of_id: int,
    user=Depends(require_manager_or_admin),
    db=Depends(get_db)
):
    """
    Mark OF as COMPLETED and create immutable snapshot.
    
    Timeline:
    1. Verify OF exists and is IN_PROGRESS
    2. Create snapshot (captures all costs, materials, operations at completion)
    3. Update OF status to COMPLETED
    4. Log activity
    
    Returns:
        - of_completed snapshot data with detailed notification
        - Database table information
        - Frozen data summary
    """
    try:
        # 1. Fetch OF
        of = q(db, "SELECT * FROM ordres_fabrication WHERE id=%s", (of_id,), fetch_one=True)
        if not of:
            raise HTTPException(status_code=404, detail=f"OF {of_id} not found")
        
        if of['statut'] != 'IN_PROGRESS':
            raise HTTPException(
                status_code=400,
                detail=f"OF {of_id} status is {of['statut']}, cannot complete. Must be IN_PROGRESS."
            )
        
        # 2. Create immutable snapshot (THIS IS THE KEY STEP)
        snapshot_created = create_of_completed_snapshot(db, of_id, user['id'])
        if not snapshot_created:
            raise HTTPException(status_code=400, detail="Snapshot already exists")
        
        # 3. Update OF status
        exe(db, 
            "UPDATE ordres_fabrication SET statut='COMPLETED', updated_at=NOW() WHERE id=%s",
            (of_id,)
        )
        
        # 4. Log activity
        log_activity(
            db, user['id'], 'OF_COMPLETED',
            f"OF #{of['numero']} completed, snapshot created",
            of_id
        )
        
        # 5. Auto-create BL (Bon de Livraison)
        try:
            bl_year = datetime.now().year
            bl_tmp = temp_numero("BL", db)
            
            # ── CRITICAL VALIDATION: Ensure of_id is valid ──
            if not of_id or of_id <= 0:
                raise ValueError(f"Invalid OF ID for BL creation: {of_id}")
            logger.debug(f"Auto-creating BL for completed OF {of_id}")
            
            bl_row = q(db, """
                INSERT INTO bons_livraison (numero, of_id, date_livraison, destinataire, adresse, notes, statut)
                VALUES (%s, %s, %s, %s, %s, %s, 'DRAFT')
                RETURNING id
            """, (bl_tmp, of_id, datetime.now().date(), 'SOFEM', 'Route Sidi Salem 2.5KM, Sfax', 
                   f'Auto-créé à la fin de OF #{of["numero"]}'), fetch_one=True)
            bl_id = bl_row["id"] if bl_row else None
            if not bl_id:
                raise ValueError("Failed to auto-create BL record")
            bl_numero = finalize_number(db, "bons_livraison", "numero", bl_id, "BL", bl_year)
            logger.info(f"Auto-created BL {bl_numero} for completed OF {of_id}")
            log_activity(
                db, user['id'], 'BL_AUTO_CREATED',
                f"BL #{bl_numero} automatically created for OF #{of['numero']}",
                bl_id
            )
            bl_message = f"BL #{bl_numero} automatically created"
        except Exception as e:
            logger.warning(f"Failed to auto-create BL for OF {of_id}: {e}")
            bl_message = "BL auto-creation failed (can be created manually)"
        
        # 6. Retrieve snapshot with detailed breakdown
        snapshot = get_of_completed(db, of_id)
        snapshot_stats = _get_snapshot_statistics(db, of_id)
        
        # 7. Build detailed snapshot notification with database table info
        snapshot_notification = {
            "success": True,
            "message": f"OF #{of['numero']} completed with immutable snapshot",
            "notification": {
                "type": "snapshot",
                "level": "success",
                "icon": "📸",
                "title": f"✅ Snapshot créé pour OF #{of['numero']}",
                "timestamp": datetime.now().isoformat(),
                "summary": f"Snapshot captured: {snapshot_stats['materials_count']} materials + {snapshot_stats['operations_count']} operations",
                "data": {
                    "of_numero": of['numero'],
                    "captured_at_completion": True,
                    "tables_updated": [
                        {
                            "table": "of_completed",
                            "action": "INSERT",
                            "description": "Main snapshot record with frozen pricing & costs",
                            "records_inserted": 1,
                            "key_fields": [
                                "of_id", "of_numero", "client_nom", "produit_nom", "produit_code",
                                "prix_unitaire_vente_ht", "montant_vente_ht", "tva_pourcentage",
                                "cost_materiau_total_ht", "cost_main_oeuvre_total", "cost_production_total",
                                "marge_brute_montant", "marge_brute_pourcentage", "created_by", "completed_at"
                            ],
                            "note": "✅ All pricing & costs FROZEN at completion (immutable)"
                        },
                        {
                            "table": "of_completed_materials",
                            "action": "INSERT",
                            "description": "Snapshot of materials consumed",
                            "records_inserted": snapshot_stats["materials_count"],
                            "examples": snapshot_stats["materials"][:3] if snapshot_stats["materials"] else None,
                            "key_fields": [
                                "materiau_nom", "materiau_code", "quantite_consommée",
                                "prix_unitaire_achat_ht", "montant_achat_ht", "taux_rendement"
                            ],
                            "note": "✅ Actual consumed materials with historical prices"
                        },
                        {
                            "table": "of_completed_operations",
                            "action": "INSERT",
                            "description": "Snapshot of operations performed",
                            "records_inserted": snapshot_stats["operations_count"],
                            "examples": snapshot_stats["operations"][:3] if snapshot_stats["operations"] else None,
                            "key_fields": [
                                "machine_nom", "duree_reelle_heures",
                                "taux_horaire_operation", "cout_operation_total"
                            ],
                            "note": "✅ Actual performed operations with real durations & costs"
                        }
                    ],
                    "frozen_data": {
                        "product": {
                            "name": snapshot.get("produit_nom", "—"),
                            "code": snapshot.get("produit_code", "—"),
                            "unit_price_ht": f"{float(snapshot.get('prix_unitaire_vente_ht', 0)):.3f} DT",
                            "total_ht": f"{float(snapshot.get('montant_vente_ht', 0)):.3f} DT"
                        },
                        "client": {
                            "name": snapshot.get("client_nom", "—"),
                            "tax_id": snapshot.get("client_matricule_fiscal", "—"),
                            "address": snapshot.get("client_adresse", "—"),
                            "city": snapshot.get("client_ville", "—")
                        },
                        "quantities": {
                            "ordered": snapshot.get("quantite_commandee", 0),
                            "realized": snapshot.get("quantite_realisee", 0),
                            "scrapped": snapshot.get("quantite_rebutee", 0)
                        },
                        "costs_breakdown": {
                            "materials_ht": f"{float(snapshot.get('cost_materiau_total_ht', 0)):.3f} DT",
                            "labor": f"{float(snapshot.get('cost_main_oeuvre_total', 0)):.3f} DT",
                            "total_production_cost": f"{float(snapshot.get('cost_production_total', 0)):.3f} DT"
                        },
                        "pricing": {
                            "sale_unit_price_ht": f"{float(snapshot.get('prix_unitaire_vente_ht', 0)):.3f} DT",
                            "tva_rate": f"{snapshot.get('tva_pourcentage', 0)}%",
                            "tva_amount": f"{float(snapshot.get('tva_montant', 0)):.3f} DT",
                            "total_ttc": f"{float(snapshot.get('montant_vente_ttc', 0)):.3f} DT",
                            "gross_margin": f"{float(snapshot.get('marge_brute_montant', 0)):.3f} DT ({float(snapshot.get('marge_brute_pourcentage', 0)):.2f}%)"
                        }
                    },
                    "access_snapshots": {
                        "main_record": f"SELECT * FROM of_completed WHERE of_id = {of_id}",
                        "materials_consumed": f"SELECT * FROM of_completed_materials WHERE of_id = {of_id}",
                        "operations_performed": f"SELECT * FROM of_completed_operations WHERE of_id = {of_id}",
                        "audit_log": f"SELECT * FROM activity_log_v2 WHERE reference_id = {of_id} AND action = 'OF_COMPLETED'"
                    },
                    "snapshot_preview": {
                        "materials_captured": snapshot_stats["materials_count"],
                        "operations_captured": snapshot_stats["operations_count"],
                        "created_by_user_id": user['id'],
                        "created_at": datetime.now().isoformat(),
                        "immutable": True
                    }
                }
            },
            "bl_created": bl_message,
            "snapshot": snapshot,
            "timestamp": datetime.now().isoformat()
        }
        
        return snapshot_notification
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error completing OF {of_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{of_id}/snapshot")
def get_of_snapshot(
    of_id: int,
    user=Depends(require_manager_or_admin),
    db=Depends(get_db)
):
    """
    Retrieve immutable snapshot for a completed OF.
    Used by facture/fiche printing to get frozen data.
    """
    snapshot = get_of_completed(db, of_id)
    if not snapshot:
        raise HTTPException(status_code=404, detail=f"No snapshot found for OF {of_id}")
    
    return snapshot


@router.get("/{of_id}/facture-data")
def get_facture_data(
    of_id: int,
    user=Depends(require_manager_or_admin),
    db=Depends(get_db)
):
    """
    Get all data needed to print a facture from immutable snapshot.
    
    Instead of recalculating from current prices, this returns:
    - Frozen revenue (qty × price at completion)
    - Frozen costs (materials + labor)
    - Frozen margin %
    
    This ensures old invoices always print the same way.
    """
    data = get_facture_data_from_snapshot(db, of_id)
    if not data:
        raise HTTPException(status_code=404, detail=f"No snapshot found for OF {of_id}")
    
    return {
        "success": True,
        "data": data,
        "message": "Data frozen at OF completion time"
    }


@router.get("/{of_id}/fiche-data")
def get_fiche_data(
    of_id: int,
    user=Depends(require_manager_or_admin),
    db=Depends(get_db)
):
    """
    Get all data needed to print a fiche (worksheet) from immutable snapshot.
    
    Includes:
    - Actual materials consumed (with yields/waste)
    - Actual operations performed (with durations)
    - Quality metrics
    """
    data = get_fiche_data_from_snapshot(db, of_id)
    if not data:
        raise HTTPException(status_code=404, detail=f"No snapshot found for OF {of_id}")
    
    return {
        "success": True,
        "data": data,
        "message": "Data frozen at OF completion time"
    }


@router.get("/stats/margin-analysis")
def margin_analysis(
    limit: int = 30,
    user=Depends(require_manager_or_admin),
    db=Depends(get_db)
):
    """
    Dashboard: Profitability analysis using frozen snapshots.
    
    Shows:
    - Margin per product
    - Margin per client
    - Cost breakdown (materials vs labor)
    - Trends over time
    """
    results = q(db, """
        SELECT 
            ofc.produit_nom,
            ofc.client_nom,
            COUNT(*) nb_of_completed,
            SUM(ofc.quantite_realisee) total_qty,
            SUM(ofc.montant_vente_ttc) total_revenue,
            SUM(ofc.cost_production_total) total_cost,
            AVG(ofc.marge_brute_pourcentage) avg_margin_percent,
            SUM(ofc.cost_materiau_ttc) cost_materials,
            SUM(ofc.cost_main_oeuvre_total) cost_labor,
            MAX(ofc.completed_at) last_completed
        FROM of_completed ofc
        GROUP BY ofc.produit_nom, ofc.client_nom
        ORDER BY SUM(ofc.montant_vente_ttc) DESC
        LIMIT %s
    """, (limit,))
    
    return {
        "success": True,
        "data": results,
        "message": "Analysis based on frozen snapshot data (immutable)"
    }
