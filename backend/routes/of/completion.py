"""
OF Completion API Routes
Updates of_invoice_snapshot with actual costs when OF transitions to COMPLETED
"""

from fastapi import APIRouter, Depends, HTTPException, status
from datetime import datetime
from database import get_db, q, exe, serialize, log_activity, temp_numero, finalize_number, atomic
from auth import require_manager_or_admin, get_current_user
from routes.of.of_completed import (
    get_of_completed,
    get_facture_data_from_snapshot,
    get_fiche_data_from_snapshot
)
import logging

logger = logging.getLogger("sofem-of-completion")
router = APIRouter(prefix="/api/of", tags=["of-completion"])


def _get_snapshot_statistics(db, of_id):
    """Get detailed statistics about what was captured in snapshot"""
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
            SELECT materiau_nom, materiau_code, quantite_consommee, montant
            FROM of_completed_materials WHERE of_id=%s
            ORDER BY materiau_nom
        """, (of_id,)))
        
        # Get detailed operation data
        stats["operations"] = serialize(q(db, """
            SELECT machine_nom, duree_reelle_heures, cout_reel
            FROM of_completed_operations WHERE of_id=%s
            ORDER BY machine_nom
        """, (of_id,)))
    
    except Exception as e:
        logger.warning(f"Error gathering snapshot statistics: {e}")
    
    return stats


@router.post("/{of_id}/complete")
@atomic
def complete_of(
    of_id: int,
    user=Depends(require_manager_or_admin),
    db=Depends(get_db)
):
    """
    Mark OF as COMPLETED and update of_invoice_snapshot with actual costs.
    
    Timeline:
    1. Verify OF exists and is IN_PROGRESS
    2. Calculate actual costs from of_completed_* tables
    3. UPDATE of_invoice_snapshot with real costs (cost_materiel_reel, cost_main_oeuvre_reel)
    4. Update OF status to COMPLETED
    5. Log activity
    
    Returns:
        - Updated snapshot data with frozen and actual costs
        - Database table information
        - Completion summary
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
        
        # 2. Check if snapshot exists (it should - created at OF creation)
        snapshot = q(db, "SELECT * FROM of_invoice_snapshot WHERE of_id=%s", (of_id,), fetch_one=True)
        if not snapshot:
            raise HTTPException(status_code=400, detail="Snapshot not found - OF may not be properly created")
        
        # 3. Calculate actual material and labor costs from of_completed_* tables
        material_costs = q(db, """
            SELECT COALESCE(SUM(quantite_consommee * prix_unitaire), 0) as total
            FROM of_completed_materials WHERE of_id=%s
        """, (of_id,), fetch_one=True)
        actual_material_cost = material_costs.get("total", 0) if material_costs else 0
        
        labor_costs = q(db, """
            SELECT COALESCE(SUM(cout_reel), 0) as total
            FROM of_completed_operations WHERE of_id=%s
        """, (of_id,), fetch_one=True)
        actual_labor_cost = labor_costs.get("total", 0) if labor_costs else 0
        
        # Calculate total and margin
        montant_vente_ht = snapshot.get("montant_vente_ht", 0)
        sous_traitance = snapshot.get("cost_sous_traitance", 0)
        total_actual_cost = actual_material_cost + actual_labor_cost + sous_traitance
        actual_margin = montant_vente_ht - total_actual_cost
        actual_margin_pct = (actual_margin / montant_vente_ht * 100) if montant_vente_ht > 0 else 0
        
        # 4. UPDATE of_invoice_snapshot with actual costs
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
        """, (actual_material_cost, actual_labor_cost, total_actual_cost,
              actual_margin, actual_margin_pct, user['id'], of_id))
        
        # 5. Update OF status
        exe(db, 
            "UPDATE ordres_fabrication SET statut='COMPLETED', updated_at=NOW() WHERE id=%s",
            (of_id,)
        )
        
        # 6. Log activity
        log_activity(
            db, user['id'], 'OF_COMPLETED',
            f"OF #{of['numero']} completed, snapshot updated with actual costs",
            of_id
        )
        
        # 7. Auto-create BL (Bon de Livraison)
        bl_message = "BL auto-creation skipped"
        try:
            bl_year = datetime.now().year
            bl_tmp = temp_numero("BL", db)
            logger.info(f"Creating BL with temp_numero: {bl_tmp}")
            
            bl_row = q(db, """
                INSERT INTO bons_livraison (numero, of_id, quantite, date_livraison, destinataire, adresse, notes, statut)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'DRAFT')
                RETURNING id
            """, (bl_tmp, of_id, of.get("quantite"), datetime.now().date(), 'SOFEM', 'Route Sidi Salem 2.5KM, Sfax',
                   f'Auto-créé à la fin de OF #{of["numero"]}'), fetch_one=True)
            bl_id = bl_row["id"] if bl_row else None
            if bl_id:
                bl_numero = finalize_number(db, "bons_livraison", "numero", bl_id, "BL", bl_year)
                logger.info(f"Auto-created BL {bl_numero} (id={bl_id}) for completed OF {of_id}")
                
                # ── VALIDATION: Verify BL numero is properly set in database ──
                verify = q(db, "SELECT numero FROM bons_livraison WHERE id=%s", (bl_id,), fetch_one=True)
                if verify and verify.get("numero"):
                    logger.info(f"✓ BL numero verified in database: {verify['numero']}")
                else:
                    logger.error(f"✗ CRITICAL: BL {bl_id} has missing/null numero after finalize_number!")
                    
                log_activity(
                    db, user['id'], 'BL_AUTO_CREATED',
                    f"BL #{bl_numero} automatically created for OF #{of['numero']}",
                    bl_id
                )
                bl_message = f"BL #{bl_numero} automatically created"
            else:
                logger.error(f"BL INSERT failed: no id returned for OF {of_id}")
                bl_message = "BL auto-creation failed (no ID returned)"
        except Exception as e:
            logger.error(f"Failed to auto-create BL for OF {of_id}: {type(e).__name__}: {str(e)}", exc_info=True)
            bl_message = f"BL auto-creation failed: {str(e)[:60]}"
        
        # 8. Retrieve updated snapshot
        updated_snapshot = get_of_completed(db, of_id)
        snapshot_stats = _get_snapshot_statistics(db, of_id)
        
        # 9. Build notification response
        return {
            "success": True,
            "message": f"OF #{of['numero']} completed with updated snapshot (actual costs)",
            "notification": {
                "type": "snapshot",
                "level": "success",
                "icon": "📸",
                "title": f"✅ OF #{of['numero']} complétée",
                "timestamp": datetime.now().isoformat(),
                "summary": f"Snapshot updated: {snapshot_stats['materials_count']} materials + {snapshot_stats['operations_count']} operations with actual costs",
                "data": {
                    "of_numero": of['numero'],
                    "snapshot_updated_at_completion": True,
                    "actual_costs": {
                        "materials": float(actual_material_cost),
                        "labor": float(actual_labor_cost),
                        "subcontracting": float(sous_traitance),
                        "total": float(total_actual_cost),
                        "margin": float(actual_margin),
                        "margin_percent": float(actual_margin_pct)
                    },
                    "snapshot_table": "of_invoice_snapshot",
                    "detail_tables": {
                        "materials": "of_completed_materials",
                        "operations": "of_completed_operations"
                    }
                }
            },
            "bl_message": bl_message,
        }
        
    except HTTPException as e:
        raise e
    except Exception as e:
        logger.error(f"Error completing OF {of_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Error completing OF: {str(e)}")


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
