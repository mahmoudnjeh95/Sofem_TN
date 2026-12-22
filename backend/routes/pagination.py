"""Pagination helpers for list endpoints.

With ``limit`` (1..MAX_LIMIT) and optional ``offset`` only that page is returned. Without ``limit`` the list is
still BOUNDED: the first DEFAULT_LIMIT rows (env ``LIST_DEFAULT_LIMIT``, default 1000; ``0`` or ``off`` = no cap).
The number of matching rows is always sent in ``X-Total-Count``, and ``X-Truncated: true`` says the default cap cut
the answer, so a screen that needs more can page (``limit`` / ``offset``) or filter, and one that does not look
is warned (frontend-v2 shows a notice). A caller that asks for its own ``limit`` is never flagged: it knows.
"""
import os

from fastapi import Query, Response
from database import q

MAX_LIMIT = 500


def default_limit():
    """Rows returned when the caller sends no ``limit``; None = unlimited (LIST_DEFAULT_LIMIT=0 / off)."""
    raw = os.environ.get("LIST_DEFAULT_LIMIT", "1000").strip().lower()
    return int(raw) if raw.isdigit() and int(raw) > 0 else None


def limit_param():
    return Query(None, ge=1, le=MAX_LIMIT, description=f"Page size (1..{MAX_LIMIT}); omit for the first {default_limit() or 'all'} rows (see X-Truncated)")


def offset_param():
    return Query(0, ge=0, description="Rows to skip (used with limit)")


def paged_query(db, query, params, limit, offset, response: Response):
    """Run ``query`` (ending in its ORDER BY); paginate in SQL. Without ``limit`` the default cap applies."""
    params = list(params or [])
    cap = default_limit()
    if limit is None and not offset:
        if cap is None:
            rows = q(db, query, params)
            response.headers["X-Total-Count"] = str(len(rows or []))
            return rows
        rows = q(db, query + " LIMIT %s", params + [cap + 1]) or []      # one extra row tells whether it was cut
        if len(rows) <= cap:
            response.headers["X-Total-Count"] = str(len(rows))
            return rows
        response.headers["X-Total-Count"] = str(q(db, f"SELECT COUNT(*) AS n FROM ({query}) _t", params, fetch_one=True)["n"])
        response.headers["X-Truncated"] = "true"
        return rows[:cap]
    capped = limit is None and cap is not None                               # offset without limit: still one bounded page
    page = cap if capped else limit
    total = q(db, f"SELECT COUNT(*) AS n FROM ({query}) _t", params, fetch_one=True)["n"]
    response.headers["X-Total-Count"] = str(total)
    sql = query + (" LIMIT %s OFFSET %s" if page is not None else " OFFSET %s")
    rows = q(db, sql, params + ([page, offset] if page is not None else [offset]))
    if capped and offset + len(rows or []) < total:
        response.headers["X-Truncated"] = "true"
    return rows


def paged_list(rows, limit, offset, response: Response):
    """Slice an already-built in-memory list (when filtering happens in Python). Same rules as paged_query."""
    response.headers["X-Total-Count"] = str(len(rows))
    cap = default_limit()
    if limit is None and not offset:
        if cap is not None and len(rows) > cap:
            response.headers["X-Truncated"] = "true"
            return rows[:cap]
        return rows
    if limit is None and cap is not None:
        end = offset + cap
        if end < len(rows):
            response.headers["X-Truncated"] = "true"
        return rows[offset:end]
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
