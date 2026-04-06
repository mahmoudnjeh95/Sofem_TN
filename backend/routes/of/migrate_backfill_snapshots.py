"""
Migration Script: Backfill of_completed snapshots for existing COMPLETED OFs
Run this once after deploying schema_v9
"""

from database import get_db, q, begin, commit, rollback
from routes.of.of_completed import create_of_completed_snapshot
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("sofem-backfill")


def backfill_completed_ofs(dry_run: bool = True) -> dict:
    """
    Create snapshots for existing COMPLETED OFs that don't have one yet.
    
    Args:
        dry_run: If True, show what would be created without actually creating
    
    Returns:
        Summary dict with counts
    """
    db = get_db()
    
    try:
        # Find COMPLETED OFs without snapshots
        ofs_to_backfill = q(db, """
            SELECT o.id, o.numero, o.statut
            FROM ordres_fabrication o
            LEFT JOIN of_completed ofc ON ofc.of_id = o.id
            WHERE o.statut = 'COMPLETED' 
            AND ofc.id IS NULL
            ORDER BY o.id DESC
        """)
        
        total = len(ofs_to_backfill)
        successful = 0
        failed = 0
        errors = []
        
        logger.info(f"Found {total} COMPLETED OFs without snapshots")
        
        if dry_run:
            logger.info("DRY RUN MODE - No changes will be made")
            for of in ofs_to_backfill:
                logger.info(f"  Would create snapshot: OF {of['id']} ({of['numero']})")
            return {
                "total": total,
                "successful": -1,  # Indicates dry run
                "failed": 0,
                "dry_run": True
            }
        
        # Actually create snapshots
        for idx, of in enumerate(ofs_to_backfill, 1):
            try:
                logger.info(f"[{idx}/{total}] Creating snapshot for OF {of['id']} ({of['numero']})...")
                
                create_of_completed_snapshot(db, of['id'], created_by=1)  # 1 = system user
                successful += 1
                logger.info(f"  ✅ Success")
                
            except Exception as e:
                failed += 1
                error_msg = f"OF {of['id']}: {str(e)}"
                errors.append(error_msg)
                logger.error(f"  ❌ Failed: {e}")
        
        logger.info(f"\n{'='*60}")
        logger.info(f"BACKFILL COMPLETE")
        logger.info(f"  Total processed: {total}")
        logger.info(f"  Successful: {successful}")
        logger.info(f"  Failed: {failed}")
        if errors:
            logger.info(f"\nErrors:")
            for err in errors:
                logger.info(f"  - {err}")
        
        return {
            "total": total,
            "successful": successful,
            "failed": failed,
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
