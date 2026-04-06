# Neon PostgreSQL Integration Guide - SOFEM MES
"""
## What is Neon?

**Neon** is serverless PostgreSQL hosting by the makers of Postgres.

**Benefits for SOFEM:**
- ✓ Serverless (scales automatically)
- ✓ Better performance than MySQL for complex queries
- ✓ Full Postgres power (native JSON, arrays, etc.)
- ✓ Free tier available
- ✓ Pay-as-you-go pricing
- ✓ Easy horizontal scaling

---

## STEP 1: Create Neon Project
""""""
1. Go to https://console.neon.tech
2. Sign up (GitHub or email)
3. Create new project:
   - **Database name:** sofem_mes
   - **Version:** Latest PostgreSQL
   - **Region:** Closest to users
4. Get connection string:
   ```
   postgresql://user:password@ep-xxxxx.neon.tech/sofem_mes
   ```

## STEP 2: Configure Backend for PostgreSQL

### Option A: Replace MySQL Entirely

#### Create `backend/database_postgres.py`:
<function_calls>
<invoke name="create_file">
<parameter name="content">
PostgreSQL Database (Neon) - Alternative to MySQL
Fully compatible with SOFEM MES v9
Features: Better performance, serverless scaling, JSON support
"""

import os
import psycopg2
from psycopg2 import pool, Error
from contextlib import contextmanager
import logging
from typing import List, Dict, Optional, Any

logger = logging.getLogger("sofem-postgres")

# Connection pool
connection_pool = None


def init_postgres():
    """Initialize PostgreSQL connection pool via Neon"""
    global connection_pool
    
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        logger.error("❌ DATABASE_URL not set")
        return False
    
    try:
        connection_pool = pool.SimpleConnectionPool(
            1,  # min connections
            20,  # max connections
            db_url,
            # Connection parameters
            connect_timeout=10,
            options="-c statement_timeout=30000"  # 30s timeout
        )
        
        # Test connection
        conn = connection_pool.getconn()
        cursor = conn.cursor()
        cursor.execute("SELECT version();")
        version = cursor.fetchone()
        cursor.close()
        connection_pool.putconn(conn)
        
        logger.info(f"✅ PostgreSQL connected ({version[0][:50]}...)")
        _ensure_tables()
        return True
        
    except Error as e:
        logger.error(f"❌ PostgreSQL error: {e}")
        return False


@contextmanager
def get_db():
    """Context manager for database connections"""
    conn = connection_pool.getconn()
    try:
        yield conn
    finally:
        connection_pool.putconn(conn)


def execute(conn, query: str, params: tuple = None) -> int:
    """Execute INSERT/UPDATE/DELETE and return affected rows"""
    cursor = conn.cursor()
    try:
        cursor.execute(query, params or ())
        conn.commit()
        return cursor.rowcount
    except Error as e:
        conn.rollback()
        logger.error(f"❌ Query error: {e}\nQuery: {query}")
        raise
    finally:
        cursor.close()


def query_one(conn, query: str, params: tuple = None) -> Optional[Dict]:
    """Execute SELECT and return single row"""
    cursor = conn.cursor()
    try:
        cursor.execute(query, params or ())
        row = cursor.fetchone()
        if not row:
            return None
        
        # Convert tuple to dict using column names
        cols = [desc[0] for desc in cursor.description]
        return dict(zip(cols, row))
    except Error as e:
        logger.error(f"❌ Query error: {e}")
        raise
    finally:
        cursor.close()


def query_all(conn, query: str, params: tuple = None) -> List[Dict]:
    """Execute SELECT and return all rows"""
    cursor = conn.cursor()
    try:
        cursor.execute(query, params or ())
        rows = cursor.fetchall()
        if not rows:
            return []
        
        # Convert tuples to dicts
        cols = [desc[0] for desc in cursor.description]
        return [dict(zip(cols, row)) for row in rows]
    except Error as e:
        logger.error(f"❌ Query error: {e}")
        raise
    finally:
        cursor.close()


def _ensure_tables():
    """Verify all tables exist (called on init)"""
    with get_db() as conn:
        cursor = conn.cursor()
        
        # Check if ordres_fabrication table exists
        cursor.execute("""
            SELECT EXISTS(
                SELECT 1 FROM information_schema.tables 
                WHERE table_name = 'ordres_fabrication'
            )
        """)
        
        exists = cursor.fetchone()[0]
        cursor.close()
        
        if exists:
            logger.info("✓ Database schema exists")
        else:
            logger.warning("⚠️  Schema not found, run migration")


# ── JSON support in PostgreSQL ────────────────────────────────────

def save_json_field(conn, table: str, id: int, field: str, data: dict):
    """Save JSON data to PostgreSQL (native support!)"""
    import json
    
    cursor = conn.cursor()
    try:
        cursor.execute(
            f"UPDATE {table} SET {field} = %s::jsonb WHERE id = %s",
            (json.dumps(data), id)
        )
        conn.commit()
    finally:
        cursor.close()


def get_json_field(conn, table: str, id: int, field: str) -> dict:
    """Retrieve JSON data from PostgreSQL"""
    import json
    
    cursor = conn.cursor()
    try:
        cursor.execute(f"SELECT {field} FROM {table} WHERE id = %s", (id,))
        result = cursor.fetchone()
        if not result:
            return {}
        
        return json.loads(result[0]) if result[0] else {}
    finally:
        cursor.close()


# ── Utility functions ─────────────────────────────────────────────

def bulk_insert(conn, table: str, rows: List[Dict]) -> int:
    """Bulk insert multiple rows (PostgreSQL optimized)"""
    if not rows:
        return 0
    
    columns = list(rows[0].keys())
    placeholders = ",".join(["%s"] * len(columns))
    col_list = ",".join(columns)
    
    query = f"INSERT INTO {table} ({col_list}) VALUES ({placeholders})"
    
    cursor = conn.cursor()
    try:
        for row in rows:
            values = tuple(row[col] for col in columns)
            cursor.execute(query, values)
        conn.commit()
        return len(rows)
    except Error as e:
        conn.rollback()
        logger.error(f"Bulk insert failed: {e}")
        raise
    finally:
        cursor.close()


def get_last_insert_id(conn) -> int:
    """Get last inserted ID (lastval in PostgreSQL)"""
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT lastval()")
        return cursor.fetchone()[0]
    finally:
        cursor.close()


# ── Full-text search (PostgreSQL feature) ────────────────────────

def search_products(conn, search_term: str) -> List[Dict]:
    """Full-text search on products (PostgreSQL tsvector)"""
    query = """
        SELECT id, code, nom
        FROM produits
        WHERE to_tsvector('french', nom || ' ' || code) @@ 
              plainto_tsquery('french', %s)
        LIMIT 20
    """
    return query_all(conn, query, (search_term,))


def search_ofs(conn, search_term: str) -> List[Dict]:
    """Full-text search on OF numbers & clients"""
    query = """
        SELECT o.id, o.numero, c.nom client_nom
        FROM ordres_fabrication o
        LEFT JOIN clients c ON c.id = o.client_id
        WHERE to_tsvector('french', o.numero || ' ' || COALESCE(c.nom, '')) @@ 
              plainto_tsquery('french', %s)
        LIMIT 20
    """
    return query_all(conn, query, (search_term,))


# ── Analytics queries (optimized for PostgreSQL) ──────────────────

def get_margin_stats_by_period(conn) -> List[Dict]:
    """Monthly margin analysis (PostgreSQL window functions)"""
    query = """
        SELECT 
            DATE_TRUNC('month', completed_at)::date as month,
            COUNT(*) as nb_ofs,
            AVG(marge_brute_pourcentage) as avg_margin,
            MIN(marge_brute_pourcentage) as min_margin,
            MAX(marge_brute_pourcentage) as max_margin,
            SUM(montant_vente_ttc) as total_revenue
        FROM of_completed
        GROUP BY DATE_TRUNC('month', completed_at)
        ORDER BY month DESC
        LIMIT 12
    """
    return query_all(conn, query)


def get_product_profitability(conn) -> List[Dict]:
    """Product profitability ranking (aggregate)"""
    query = """
        SELECT 
            produit_nom,
            COUNT(*) as nb_ofs,
            AVG(marge_brute_pourcentage) as avg_margin,
            SUM(montant_vente_ttc) as total_revenue,
            SUM(cost_production_total) as total_cost
        FROM of_completed
        GROUP BY produit_nom
        ORDER BY total_revenue DESC
    """
    return query_all(conn, query)


def get_material_cost_trends(conn) -> List[Dict]:
    """Material cost evolution over time"""
    query = """
        SELECT 
            ocm.materiau_nom,
            DATE_TRUNC('month', ofc.completed_at)::date as month,
            AVG(ocm.prix_unitaire_achat_ht) as avg_price,
            SUM(ocm.quantite_consommée) as total_quantity,
            SUM(ocm.montant_achat_ttc) as total_cost
        FROM of_completed_materials ocm
        JOIN of_completed ofc ON ofc.id = ocm.of_completed_id
        GROUP BY ocm.materiau_nom, DATE_TRUNC('month', ofc.completed_at)
        ORDER BY month DESC, materiau_nom
    """
    return query_all(conn, query)


# ── Advanced: Window functions ────────────────────────────────────

def get_of_ranked_by_margin(conn, limit: int = 20) -> List[Dict]:
    """Rank OFs by margin with percentile"""
    query = """
        SELECT 
            of_numero,
            montant_vente_ttc,
            marge_brute_pourcentage,
            PERCENT_RANK() OVER (ORDER BY marge_brute_pourcentage) as percentile,
            ROW_NUMBER() OVER (ORDER BY marge_brute_pourcentage DESC) as rank
        FROM of_completed
        LIMIT %s
    """
    return query_all(conn, query, (limit,))


# ── Admin utilities ───────────────────────────────────────────────

def backup_to_csv(conn, table: str, filename: str):
    """Export table to CSV (PostgreSQL COPY)"""
    cursor = conn.cursor()
    try:
        with open(filename, 'w') as f:
            cursor.execute(f"COPY {table} TO STDOUT WITH CSV HEADER")
            f.write(cursor.fetchall())
            logger.info(f"✓ Exported {table} to {filename}")
    finally:
        cursor.close()


def get_table_stats(conn) -> List[Dict]:
    """Database statistics (size, row count, etc.)"""
    query = """
        SELECT 
            schemaname,
            tablename,
            pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) as size,
            n_live_tup as row_count
        FROM pg_stat_user_tables
        ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC
    """
    return query_all(conn, query)
