#!/usr/bin/env python3
"""
Migration runner for database schema updates
Handles:
1. Cancellation tracking columns (bons_livraison, demandes_achat, bons_commande, planning_production)
2. Users table schema normalization (username, email, pin_hash, operateur_id)
"""
import sys
import os
sys.path.insert(0, os.path.dirname(__file__))

from backend.database import get_db
from sqlalchemy import text

def run_migration():
    """Apply all pending database migrations"""
    db = next(get_db())
    
    migration_sql = """
    -- ========== PHASE 1: Cancellation Tracking Columns ==========
    
    ALTER TABLE IF EXISTS bons_livraison
    ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

    ALTER TABLE IF EXISTS demandes_achat
    ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

    ALTER TABLE IF EXISTS bons_commande
    ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;

    ALTER TABLE IF EXISTS planning_production
    ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(500) NULL,
    ADD COLUMN IF NOT EXISTS cancelled_by INT NULL,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP NULL;
    
    -- ========== PHASE 1B: Planning Production Status Column ==========
    -- Add statut column (required by planification.py and of.py cancel logic)
    ALTER TABLE IF EXISTS planning_production
    ADD COLUMN IF NOT EXISTS statut VARCHAR(50) DEFAULT 'PLANIFIE';
    
    -- Update existing rows to have a valid status
    UPDATE planning_production
    SET statut = 'PLANIFIE'
    WHERE statut IS NULL;
    
    -- ========== PHASE 2: Users Table Schema Normalization ==========
    
    ALTER TABLE IF EXISTS users
    ADD COLUMN IF NOT EXISTS email VARCHAR(200) NULL,
    ADD COLUMN IF NOT EXISTS pin_hash VARCHAR(255) NULL,
    ADD COLUMN IF NOT EXISTS operateur_id BIGINT NULL;
    
    -- Ensure username is properly set (if new rows exist without username)
    UPDATE users SET username = 'user_' || id WHERE username IS NULL;
    """
    
    try:
        # Split by semicolon and execute each statement
        statements = [s.strip() for s in migration_sql.split(';') if s.strip()]
        count = 0
        for stmt in statements:
            db.execute(text(stmt))
            count += 1
        
        db.commit()
        print("✅ All migrations completed successfully!")
        print(f"✅ Executed {count} migration statements")
        print("\n📋 Migration Summary:")
        print("  ✓ Cancellation tracking (4 tables): cancel_reason, cancelled_by, cancelled_at")
        print("    - bons_livraison")
        print("    - demandes_achat")
        print("    - bons_commande")
        print("    - planning_production")
        print("  ✓ Planning production status: statut column (default: 'PLANIFIE')")
        print("  ✓ Users schema (users table): email, pin_hash, operateur_id")
        print("  ✓ Username defaults applied to existing rows without usernames")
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
