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


def sort_param():
    return Query(None, max_length=32, description="Sort key (whitelisted per endpoint; unknown keys are ignored)")


def dir_param():
    return Query("desc", pattern="^(asc|desc|ASC|DESC)$", description="Sort direction: asc or desc")


def escape_like(term: str) -> str:
    """``%term%`` for ILIKE with the user's own % _ \\ taken literally."""
    esc = term.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{esc}%"


def order_by(sort, direction, allowed: dict, default: str) -> str:
    """Build an ORDER BY clause from a WHITELIST (``key -> SQL expression``). The user's text is only ever used as a
    dict key, never put in the SQL; an unknown key falls back to ``default`` (a trusted literal clause). The ``default``
    ordering is appended as a tiebreaker so pages stay stable."""
    expr = allowed.get(sort or "")
    if not expr:
        return f" ORDER BY {default}"
    d = "ASC" if str(direction).lower() == "asc" else "DESC"
    return f" ORDER BY {expr} {d} NULLS LAST, {default}"
