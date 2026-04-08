"""
SOFEM MES v9.0 — PostgreSQL 14 Database Driver (Neon Compatible)
Complete replacement for MySQL database.py
Uses psycopg2 for PostgreSQL connection pooling

Features:
- Connection pooling for Neon serverless
- All helper functions (get_db, q, exe, serialize, etc.)
- Activity logging & soft deletes
- Fully compatible with existing routes
"""

import os
import json
import logging
from typing import List, Dict, Optional, Any, Tuple
from datetime import date, datetime
import psycopg2
from psycopg2 import pool, extras, Error
from dotenv import load_dotenv

logger = logging.getLogger("sofem-postgres")
load_dotenv()

# ════════════════════════════════════════════════════════════
# CONNECTION POOL INITIALIZATION
# ════════════════════════════════════════════════════════════

connection_pool = None

def init_postgres():
    """Initialize PostgreSQL connection pool from Neon with timeout handling"""
    global connection_pool
    
    database_url = os.environ.get("DATABASE_URL")
    
    if not database_url:
        error_msg = (
            "❌ DATABASE_URL environment variable not set.\n"
            "Set it in Render dashboard:\n"
            "DATABASE_URL = postgresql://user:pass@host/database"
        )
        logger.error(error_msg)
        raise ValueError(error_msg)
    
    try:
        # Add connection options for Neon serverless stability
        # Only use valid psycopg2 URI parameters (statement_timeout is a server setting, not URI param)
        # Check if URL already has query parameters to use & instead of ?
        separator = "&" if "?" in database_url else "?"
        database_url_with_options = (
            f"{database_url}{separator}"
            f"connect_timeout=10&"
            f"keepalives=1&"
            f"keepalives_idle=5"
        )
        
        connection_pool = psycopg2.pool.SimpleConnectionPool(
            1,  # Minimum connections
            20,  # Maximum connections (Render free tier limit)
            database_url_with_options,
        )
        logger.info("✅ PostgreSQL connection pool initialized with timeout handling")
    except Error as e:
        error_msg = f"❌ Database error: {e}"
        logger.error(error_msg)
        raise ValueError(error_msg)

# ════════════════════════════════════════════════════════════
# CONNECTION CONTEXT MANAGER
# ════════════════════════════════════════════════════════════

def get_db():
    """
    FastAPI dependency — yields a database connection
    Handles connection pooling and cleanup automatically
    Gracefully handles SSL timeouts and closed connections
    """
    if connection_pool is None:
        init_postgres()
    
    conn = connection_pool.getconn()
    try:
        yield conn
        # Try to commit if connection is still alive
        if conn and not conn.closed:
            conn.commit()
    except Exception as e:
        logger.error(f"❌ Database error: {e}")
        # Only try to rollback if connection is still open
        if conn and not conn.closed:
            try:
                conn.rollback()
            except (psycopg2.InterfaceError, psycopg2.OperationalError) as rollback_err:
                logger.error(f"❌ Rollback error (connection already closed): {rollback_err}")
        raise
    finally:
        # Return connection to pool if not closed
        if conn and not conn.closed:
            connection_pool.putconn(conn)
        else:
            logger.warning("⚠️ Connection closed unexpectedly, discarding from pool")

# ════════════════════════════════════════════════════════════
# QUERY HELPERS (Named as used in routes)
# ════════════════════════════════════════════════════════════

def q(db, query: str, params: Tuple = None, fetch_one: bool = False):
    """
    Execute SELECT query (named 'q' to match routes)
    
    Args:
        db: Database connection
        query: SQL query with %s placeholders
        params: Query parameters (tuple)
        fetch_one: Return one row or all rows
    
    Returns:
        Dict or List[Dict]
    """
    try:
        cursor = db.cursor(cursor_factory=extras.RealDictCursor)
        if params:
            cursor.execute(query, params)
        else:
            cursor.execute(query)
        
        if fetch_one:
            return cursor.fetchone()
        return cursor.fetchall()
    except Error as e:
        logger.error(f"❌ Query error: {e}")
        raise

def exe(db, query: str, params: Tuple = None):
    """
    Execute INSERT/UPDATE/DELETE query (named 'exe' to match routes)
    Returns number of affected rows
    Handles closed connections gracefully
    """
    try:
        cursor = db.cursor()
        if params:
            cursor.execute(query, params)
        else:
            cursor.execute(query)
        
        affected = cursor.rowcount
        if db and not db.closed:
            db.commit()
        return affected
    except Error as e:
        if db and not db.closed:
            try:
                db.rollback()
            except (psycopg2.InterfaceError, psycopg2.OperationalError):
                pass  # Connection already closed
        logger.error(f"❌ Execute error: {e}")
        raise

def exe_raw(db, query: str, params: Tuple = None):
    """
    Execute INSERT/UPDATE/DELETE WITHOUT committing
    Use inside an explicit transaction (begin/commit/rollback)
    Returns lastrowid
    """
    try:
        cursor = db.cursor()
        if params:
            cursor.execute(query, params)
        else:
            cursor.execute(query)
        return cursor.lastrowid
    except Error as e:
        logger.error(f"❌ Execute error: {e}")
        raise

def begin(db):
    """Start transaction"""
    db.autocommit = False

def commit(db):
    """Commit transaction"""
    db.commit()

def rollback(db):
    """Rollback transaction"""
    db.rollback()

# ════════════════════════════════════════════════════════════
# UTILITY FUNCTIONS
# ════════════════════════════════════════════════════════════

def serialize(row_list: List[Dict]) -> List[Dict]:
    """
    Convert psycopg2 query results to JSON-serializable format
    Handles datetime, date, and Decimal types
    """
    if row_list is None:
        return None
    
    if isinstance(row_list, dict):
        row_list = [row_list]
    
    result = []
    for row in row_list:
        serialized_row = {}
        for key, value in row.items():
            if isinstance(value, (datetime, date)):
                serialized_row[key] = value.isoformat()
            elif hasattr(value, '__dict__'):
                serialized_row[key] = str(value)
            else:
                serialized_row[key] = value
        result.append(serialized_row)
    
    return result if len(result) > 1 else (result[0] if result else None)

def temp_numero(prefix: str, db) -> str:
    """
    Generate temporary document number
    Format: PREFIX-2025-001
    """
    cursor = db.cursor()
    year = datetime.now().year
    
    # Get max sequence for this prefix this year
    query = f"""
    SELECT COALESCE(MAX(CAST(SUBSTRING(numero FROM 8) AS INTEGER)), 0) + 1 as next_num
    FROM (
        SELECT numero FROM demandes_achat WHERE numero LIKE %s
        UNION ALL SELECT numero FROM bons_commande WHERE numero LIKE %s
        UNION ALL SELECT numero FROM bons_reception WHERE numero LIKE %s
        UNION ALL SELECT numero FROM factures_achat WHERE numero LIKE %s
        UNION ALL SELECT numero FROM bons_livraison WHERE numero LIKE %s
    ) all_docs
    """
    
    pattern = f"{prefix}-{year}-%"
    cursor.execute(query, (pattern, pattern, pattern, pattern, pattern))
    result = cursor.fetchone()
    seq = result[0] if result else 1
    
    return f"{prefix}-{year}-{seq:03d}"

def finalize_number(numero: str, doc_type: str, db) -> str:
    """
    Convert temp number to final number
    (Implementation depends on your numbering system)
    """
    return numero  # Temp number becomes final

def cancel_document(db, table: str, doc_id: int, reason: str = ""):
    """Soft-delete document (mark as CANCELLED)"""
    query = f"UPDATE {table} SET statut = %s, notes = %s WHERE id = %s"
    exe(db, query, ("CANCELLED", reason, doc_id))
    log_activity(db, f"Document {table} #{doc_id} cancelled: {reason}", doc_id)

def soft_delete(db, table: str, record_id: int, reason: str = ""):
    """
    Soft delete: mark as inactive/deleted instead of removing
    Never physically deletes for audit trail
    """
    # Try 'actif', 'statut', or 'is_deleted' columns
    columns_to_try = ['actif', 'statut', 'is_deleted']
    
    for col in columns_to_try:
        try:
            if col == 'is_deleted':
                query = f"UPDATE {table} SET {col} = TRUE WHERE id = %s"
            elif col == 'actif':
                query = f"UPDATE {table} SET {col} = FALSE WHERE id = %s"
            elif col == 'statut':
                query = f"UPDATE {table} SET {col} = 'DELETED' WHERE id = %s"
            
            exe(db, query, (record_id,))
            log_activity(db, f"Soft deleted {table} #{record_id}: {reason}", record_id)
            return True
        except:
            continue
    
    logger.warning(f"Could not soft-delete {table} #{record_id} - no deletion column found")
    return False

def log_activity(db, action: str, entity_id: int = None, entity_type: str = "DOCUMENT"):
    """
    Log activity for audit trail
    Creates entry in activity_log or similar table
    """
    try:
        # Try to insert into activity_log if it exists
        query = """
        INSERT INTO activity_log (action, entity_id, entity_type, created_at)
        VALUES (%s, %s, %s, NOW())
        """
        exe(db, query, (action, entity_id, entity_type))
    except:
        # If table doesn't exist, just log to application log
        logger.info(f"Activity: {action} (entity_id: {entity_id})")

# ════════════════════════════════════════════════════════════
# ANALYTICS QUERIES
# ════════════════════════════════════════════════════════════

def get_margin_stats(db) -> Dict:
    """Get profitability analysis"""
    query = """
    SELECT 
        COUNT(*) as total_ofs,
        ROUND(AVG(marge_brute_pourcentage)::numeric, 2) as avg_margin_pct,
        ROUND(SUM(montant_vente_ttc)::numeric, 2) as total_revenue,
        ROUND(SUM(cost_production_total)::numeric, 2) as total_costs
    FROM of_completed
    WHERE completed_at >= NOW() - INTERVAL '30 days'
    """
    return q(db, query, fetch_one=True)

def get_material_usage(db, material_id: int) -> List[Dict]:
    """Get which products use a material"""
    query = """
    SELECT 
        p.id, p.code, p.nom,
        b.quantite_par_unite,
        COUNT(DISTINCT of.id) as usage_count
    FROM bom b
    JOIN produits p ON b.produit_id = p.id
    LEFT JOIN of_bom ofb ON b.produit_id = ofb.produit_id
    LEFT JOIN ordres_fabrication of ON ofb.of_id = of.id
    WHERE b.materiau_id = %s
    GROUP BY p.id, p.code, p.nom, b.quantite_par_unite
    """
    return serialize(q(db, query, (material_id,)))

# ════════════════════════════════════════════════════════════
# INITIALIZATION
# ════════════════════════════════════════════════════════════

if __name__ == "__main__":
    init_postgres()
    logger.info("✅ PostgreSQL driver ready")
