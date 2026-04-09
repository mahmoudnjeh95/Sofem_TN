"""
OF Completion API Routes
Integrates of_completed snapshot creation into OF workflow
"""

from fastapi import APIRouter, Depends, HTTPException, status
from datetime import datetime
from database import get_db, q, exe, log_activity, temp_numero, finalize_number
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
        - of_completed snapshot data
        - Confirmation message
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
        
        # 6. Return snapshot
        snapshot = get_of_completed(db, of_id)
        
        return {
            "success": True,
            "message": f"OF #{of['numero']} completed with immutable snapshot",
            "bl_created": bl_message,
            "snapshot": snapshot,
            "timestamp": datetime.now().isoformat()
        }
        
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
