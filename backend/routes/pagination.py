"""Opt-in pagination helpers for list endpoints.

Without ``limit`` the endpoint behaves exactly as before (full list). With
``limit`` (1..MAX_LIMIT) and optional ``offset``, only that page is returned.
The total number of matching rows is always sent in the ``X-Total-Count``
response header (CORS-exposed in main.py).
"""
from fastapi import Query, Response
from database import q

MAX_LIMIT = 500


def limit_param():
    return Query(None, ge=1, le=MAX_LIMIT, description=f"Opt-in page size (1..{MAX_LIMIT}); omit for the full list")


def offset_param():
    return Query(0, ge=0, description="Rows to skip (used with limit)")


def paged_query(db, query, params, limit, offset, response: Response):
    """Run ``query`` (ending in its ORDER BY); paginate in SQL when ``limit`` is given."""
    params = list(params or [])
    if limit is None and not offset:
        rows = q(db, query, params)
        response.headers["X-Total-Count"] = str(len(rows or []))
        return rows
    total = q(db, f"SELECT COUNT(*) AS n FROM ({query}) _t", params, fetch_one=True)["n"]
    response.headers["X-Total-Count"] = str(total)
    sql = query + (" LIMIT %s OFFSET %s" if limit is not None else " OFFSET %s")
    extra = [limit, offset] if limit is not None else [offset]
    return q(db, sql, params + extra)


def paged_list(rows, limit, offset, response: Response):
    """Slice an already-built in-memory list (when filtering happens in Python)."""
    response.headers["X-Total-Count"] = str(len(rows))
    if limit is None and not offset:
        return rows
    return rows[offset: offset + limit if limit is not None else None]
