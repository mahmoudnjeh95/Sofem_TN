"""
Migration Script: Verify of_invoice_snapshot records for all COMPLETED OFs
Run this to check if snapshots exist and have actual costs populated
"""

from database import get_db, q, exe
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("sofem-backfill-verify")


def verify_completed_ofs_snapshots(dry_run: bool = True) -> dict:
    """
    Verify that all COMPLETED OFs have proper of_invoice_snapshot records.
    If missing actual costs, populate them from of_completed_* tables.
    
    Args:
        dry_run: If True, show what would be updated without actually updating
    
    Returns:
        Summary dict with counts
    """
    db = get_db()
    
    try:
        # Find COMPLETED OFs without of_invoice_snapshot records
        ofs_missing_snapshot = q(db, """
            SELECT o.id, o.numero, o.statut
            FROM ordres_fabrication o
            LEFT JOIN of_invoice_snapshot ois ON ois.of_id = o.id
            WHERE o.statut = 'COMPLETED' 
            AND ois.id IS NULL
            ORDER BY o.id DESC
        """)
        
        # Find COMPLETED OFs with snapshots but missing actual costs
        ofs_missing_costs = q(db, """
            SELECT ois.of_id, o.numero, ois.id
            FROM of_invoice_snapshot ois
            JOIN ordres_fabrication o ON o.id = ois.of_id
            WHERE o.statut = 'COMPLETED'
            AND ois.cost_materiel_reel IS NULL
            AND ois.snapshot_at_completion IS NULL
            ORDER BY ois.of_id DESC
        """)
        
        total_missing_snapshot = len(ofs_missing_snapshot) if ofs_missing_snapshot else 0
        total_missing_costs = len(ofs_missing_costs) if ofs_missing_costs else 0
        
        logger.info(f"Found {total_missing_snapshot} COMPLETED OFs without snapshots")
        logger.info(f"Found {total_missing_costs} COMPLETED OFs with snapshots but missing actual costs")
        
        if dry_run:
            logger.info("\nDRY RUN MODE - No changes will be made\n")
            
            if ofs_missing_snapshot:
                logger.info("OFs MISSING SNAPSHOT RECORDS:")
                for of in ofs_missing_snapshot:
                    logger.info(f"  OF {of['id']} ({of['numero']})")
            
            if ofs_missing_costs:
                logger.info("\nOFs MISSING ACTUAL COSTS:")
                for of in ofs_missing_costs:
                    logger.info(f"  OF {of['of_id']} ({of['numero']})")
            
            return {
                "total_missing_snapshot": total_missing_snapshot,
                "total_missing_costs": total_missing_costs,
                "updated": -1,  # Indicates dry run
                "dry_run": True
            }
        
        # Update missing costs from of_completed_* tables
        updated_count = 0
        failed_count = 0
        errors = []
        
        for idx, of in enumerate(ofs_missing_costs or [], 1):
            try:
                of_id = of['of_id']
                logger.info(f"[{idx}/{total_missing_costs}] Updating actual costs for OF {of_id} ({of['numero']})...")
                
                # Calculate actual costs
                material_costs = q(db, """
                    SELECT COALESCE(SUM(quantite_consommee * prix_unitaire_ht), 0) as total
                    FROM of_completed_materials WHERE of_id=%s
                """, (of_id,), fetch_one=True)
                actual_material = material_costs.get("total", 0) if material_costs else 0
                
                labor_costs = q(db, """
                    SELECT COALESCE(SUM(cout_reel), 0) as total
                    FROM of_completed_operations WHERE of_id=%s
                """, (of_id,), fetch_one=True)
                actual_labor = labor_costs.get("total", 0) if labor_costs else 0
                
                # Get snapshot to calculate margin
                snapshot = q(db, """
                    SELECT montant_vente_ht, cost_sous_traitance
                    FROM of_invoice_snapshot WHERE of_id=%s
                """, (of_id,), fetch_one=True)
                
                if snapshot:
                    montant_ht = snapshot.get("montant_vente_ht", 0)
                    sous_traitance = snapshot.get("cost_sous_traitance", 0)
                    total_cost = actual_material + actual_labor + sous_traitance
                    margin = montant_ht - total_cost
                    margin_pct = (margin / montant_ht * 100) if montant_ht > 0 else 0
                    
                    # UPDATE snapshot
                    exe(db, """
                        UPDATE of_invoice_snapshot
                        SET cost_materiel_reel = %s,
                            cost_main_oeuvre_reel = %s,
                            cost_total_reel = %s,
                            marge_brute_reel = %s,
                            marge_pourcentage_reel = %s,
                            snapshot_at_completion = NOW()
                        WHERE of_id = %s
                    """, (actual_material, actual_labor, total_cost, margin, margin_pct, of_id))
                    
                    updated_count += 1
                    logger.info(f"  ✅ Updated - Material: {actual_material}, Labor: {actual_labor}, Total: {total_cost}")
                else:
                    logger.warning(f"  ⚠️ Snapshot record not found")
                
            except Exception as e:
                failed_count += 1
                error_msg = f"OF {of_id}: {str(e)}"
                errors.append(error_msg)
                logger.error(f"  ❌ Failed: {e}")
        
        logger.info(f"\n{'='*60}")
        logger.info(f"VERIFICATION COMPLETE")
        logger.info(f"  OFs missing snapshots: {total_missing_snapshot}")
        logger.info(f"  OFs missing costs: {total_missing_costs}")
        logger.info(f"  Successfully updated: {updated_count}")
        logger.info(f"  Failed: {failed_count}")
        if errors:
            logger.info(f"\nErrors:")
            for err in errors:
                logger.info(f"  - {err}")
        
        return {
            "total_missing_snapshot": total_missing_snapshot,
            "total_missing_costs": total_missing_costs,
            "updated": updated_count,
            "failed": failed_count,
            "errors": errors,
            "dry_run": False
        }
        
    finally:
        if db:
            db.close()


if __name__ == "__main__":
    import sys
    
    # Check command line args
    dry_run = True
    if len(sys.argv) > 1 and sys.argv[1] == "--execute":
        dry_run = False
        logger.warning("⚠️  EXECUTING REAL MIGRATION (not dry-run)")
    else:
        logger.info("DRY RUN MODE - Add --execute flag to actually create snapshots")
    
    # Run backfill
    result = backfill_completed_ofs(dry_run=dry_run)
    
    # Exit with status
    sys.exit(0 if result['failed'] == 0 else 1)
