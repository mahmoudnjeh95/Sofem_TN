#!/usr/bin/env python3
"""
Migration Runner - Apply SQL migrations to PostgreSQL database
Applies: ADD_MAINTENANCE_COST_COLUMNS.sql
"""

import os
import sys
from pathlib import Path
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

def apply_migration():
    """Apply the maintenance cost columns migration"""
    try:
        import psycopg2
        from psycopg2 import Error
    except ImportError:
        print("❌ psycopg2 not installed. Install with: pip install psycopg2-binary")
        return False

    # Read migration file
    migration_path = Path(__file__).parent / "sql" / "legacy" / "ADD_MAINTENANCE_COST_COLUMNS.sql"
    if not migration_path.exists():
        print(f"❌ Migration file not found: {migration_path}")
        return False

    with open(migration_path, 'r') as f:
        migration_sql = f.read()

    # Get database connection string
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        # Try local PostgreSQL default
        database_url = "postgresql://postgres:postgres@localhost/sofem_db"
        print(f"⚠️  DATABASE_URL not set, trying local: {database_url}")

    # Execute migration
    try:
        print(f"🔄 Connecting to database...")
        conn = psycopg2.connect(database_url)
        cursor = conn.cursor()
        
        print(f"📋 Applying migration: ADD_MAINTENANCE_COST_COLUMNS.sql")
        cursor.execute(migration_sql)
        conn.commit()
        
        print("✅ Migration applied successfully!")
        
        # Verify columns were added
        cursor.execute("""
            SELECT column_name, data_type 
            FROM information_schema.columns 
            WHERE table_name='ordres_maintenance' 
            AND column_name IN ('cout_estime', 'cout_reel')
            ORDER BY column_name
        """)
        
        columns = cursor.fetchall()
        print("\n📊 Verified columns:")
        for col_name, col_type in columns:
            print(f"   ✓ {col_name}: {col_type}")
        
        cursor.close()
        conn.close()
        return True
        
    except Error as e:
        print(f"❌ Database error: {e}")
        return False
    except Exception as e:
        print(f"❌ Error: {e}")
        return False

if __name__ == "__main__":
    success = apply_migration()
    sys.exit(0 if success else 1)
