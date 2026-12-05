"""
SOFEM MES v9.0 — Database Compatibility Layer
Forwards all calls to PostgreSQL driver (database_postgres.py)
This allows existing routes to use PostgreSQL without code changes
"""

# Import everything from PostgreSQL driver
from database_postgres import (
    init_postgres,
    get_db,
    q,
    exe,
    exe_id,
    exe_raw,
    begin,
    transaction,
    atomic,
    preview_rollback,
    in_transaction,
    commit,
    rollback,
    serialize,
    temp_numero,
    invoice_numero,
    finalize_number,
    cancel_document,
    log_id_allocation,
    soft_delete,
    log_activity,
    log_change,
    log_price_change,
    create_document_snapshot,
    get_price_at_date,
    lock_document,
    check_document_locked,
    get_margin_stats,
    get_material_usage,
    get_next_id,
    validate_and_get_id,
)

# Import activity logging utilities
try:
    from activity_logger import ActivityLogger, log_event
except ImportError:
    # Graceful fallback if activity_logger module not found
    ActivityLogger = None
    log_event = None

# Alias init_db to init_postgres for compatibility with existing code
def init_db():
    """Compatibility wrapper — calls PostgreSQL driver initialization"""
    return init_postgres()

__all__ = [
    'init_db',
    'get_db',
    'q',
    'exe',
    'exe_id',
    'exe_raw',
    'begin',
    'transaction',
    'atomic',
    'in_transaction',
    'commit',
    'rollback',
    'serialize',
    'temp_numero',
    'invoice_numero',
    'finalize_number',
    'cancel_document',
    'log_id_allocation',
    'soft_delete',
    'log_activity',
    'log_change',
    'log_price_change',
    'create_document_snapshot',
    'get_price_at_date',
    'lock_document',
    'check_document_locked',
    'get_margin_stats',
    'get_material_usage',
    'get_next_id',
    'validate_and_get_id',
    'ActivityLogger',
    'log_event',
]
