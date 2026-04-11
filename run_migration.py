#!/usr/bin/env python3
"""
Migration runner for adding cancellation columns to database
"""
import sys
import os
sys.path.insert(0, os.path.dirname(__file__))

from backend.database import get_db
from sqlalchemy import text

def run_migration():
    """Add cancellation tracking columns to all relevant tables"""
    db = next(get_db())
    
    migration_sql = """
    -- Add cancellation columns to bons_livraison
    ALTER TABLE IF EXISTS bons_livraison
    ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

    -- Add cancellation columns to demandes_achat
    ALTER TABLE IF EXISTS demandes_achat
    ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

    -- Add cancellation columns to bons_commande
    ALTER TABLE IF EXISTS bons_commande
    ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

    -- Add cancellation columns to planning_production
    ALTER TABLE IF EXISTS planning_production
    ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;
    """
    
    try:
        # Split by semicolon and execute each statement
        statements = [s.strip() for s in migration_sql.split(';') if s.strip()]
        for stmt in statements:
            db.execute(text(stmt))
        
        db.commit()
        print("✅ Migration completed successfully")
        print("✅ Added cancellation_tracking columns to:")
        print("   - bons_livraison")
        print("   - demandes_achat")
        print("   - bons_commande")
        print("   - planning_production")
        return True
        
    except Exception as e:
        db.rollback()
        print(f"❌ Migration failed: {e}")
        return False
    finally:
        db.close()

if __name__ == "__main__":
    success = run_migration()
    sys.exit(0 if success else 1)
