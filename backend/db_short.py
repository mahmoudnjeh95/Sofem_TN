"""One short database transaction on a pooled connection, for middleware and background code that
has no FastAPI `get_db` dependency (idempotency keys, rate limits, the job worker)."""
import psycopg2.extras


def with_conn(fn):
    """Run ``fn(cursor)`` (DictCursor) in one transaction: commit on success, roll back on error.
    The connection always goes back to the pool."""
    import database_postgres as dbp
    if dbp.connection_pool is None:
        dbp.init_postgres()
    conn = dbp.getconn_waiting(timeout=5)
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.DictCursor)
        try:
            result = fn(cur)
            conn.commit()
            return result
        finally:
            cur.close()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        dbp.release(conn)
