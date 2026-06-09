"""SOFEM MES — Shifts / Présence des opérateurs"""

from fastapi import APIRouter, Depends, HTTPException
from database import get_db, q, exe, serialize
from auth import require_any_role, require_manager_or_admin, get_current_user
from datetime import date, datetime, timedelta

router = APIRouter(prefix="/api/shifts", tags=["shifts"])


def _ensure_table(db):
    exe(db, """
        CREATE TABLE IF NOT EXISTS shifts (
            id          SERIAL PRIMARY KEY,
            user_id     INTEGER REFERENCES users(id),
            date        DATE    NOT NULL DEFAULT CURRENT_DATE,
            start_time  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            end_time    TIMESTAMPTZ,
            last_ping   TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE(user_id, date)
        )
    """)


@router.post("/start", dependencies=[Depends(require_any_role)])
def start_shift(user=Depends(require_any_role), db=Depends(get_db)):
    """Record first login of the day — idempotent."""
    _ensure_table(db)
    uid  = int(user["sub"])
    today = date.today()
    existing = q(db,
        "SELECT id, start_time FROM shifts WHERE user_id=%s AND date=%s",
        (uid, today), fetch_one=True)
    if existing:
        # already clocked in today — just return existing
        return serialize({"already_started": True, **existing})
    row = q(db,
        "INSERT INTO shifts (user_id, date) VALUES (%s, %s) RETURNING *",
        (uid, today), fetch_one=True)
    return serialize({"already_started": False, **row})


@router.post("/ping", dependencies=[Depends(require_any_role)])
def ping_shift(user=Depends(require_any_role), db=Depends(get_db)):
    """Heartbeat — update last_ping so we know the operator is still active."""
    _ensure_table(db)
    uid   = int(user["sub"])
    today = date.today()
    exe(db, """
        UPDATE shifts SET last_ping = NOW()
        WHERE user_id=%s AND date=%s AND end_time IS NULL
    """, (uid, today))
    return {"ok": True}


@router.post("/end", dependencies=[Depends(require_any_role)])
def end_shift(user=Depends(require_any_role), db=Depends(get_db)):
    """Operator explicitly clocks out."""
    _ensure_table(db)
    uid   = int(user["sub"])
    today = date.today()
    row = q(db,
        "UPDATE shifts SET end_time=NOW(), last_ping=NOW() WHERE user_id=%s AND date=%s AND end_time IS NULL RETURNING *",
        (uid, today), fetch_one=True)
    if not row:
        return {"ok": False, "message": "Aucun shift actif"}
    return serialize({"ok": True, **row})


@router.get("/today", dependencies=[Depends(require_any_role)])
def get_today_shift(user=Depends(require_any_role), db=Depends(get_db)):
    """Get current user's shift for today."""
    _ensure_table(db)
    uid   = int(user["sub"])
    today = date.today()
    row = q(db,
        "SELECT * FROM shifts WHERE user_id=%s AND date=%s",
        (uid, today), fetch_one=True)
    if not row:
        return {"shift": None}
    return {"shift": serialize(row)}


@router.get("/attendance", dependencies=[Depends(require_manager_or_admin)])
def get_attendance(
    target_date: str = None,
    db=Depends(get_db)
):
    """Chef/Admin: all operators' attendance for a given day (default: today)."""
    _ensure_table(db)
    d = date.today()
    if target_date:
        try:
            d = date.fromisoformat(target_date)
        except ValueError:
            raise HTTPException(400, "Format date invalide (YYYY-MM-DD)")

    rows = q(db, """
        SELECT
            s.id, s.user_id, s.date, s.start_time, s.end_time, s.last_ping,
            u.prenom, u.nom, u.role,
            EXTRACT(EPOCH FROM COALESCE(s.end_time, s.last_ping) - s.start_time) / 3600 AS hours_worked
        FROM shifts s
        JOIN users u ON u.id = s.user_id
        WHERE s.date = %s
        ORDER BY s.start_time
    """, (d,))
    return serialize(rows or [])


@router.get("/kpis", dependencies=[Depends(require_manager_or_admin)])
def get_discipline_kpis(db=Depends(get_db)):
    """Discipline KPIs: punctuality, attendance rate, avg hours — last 30 days."""
    _ensure_table(db)
    thirty_ago = date.today() - timedelta(days=30)
    rows = q(db, """
        SELECT
            u.id, u.prenom, u.nom,
            COUNT(s.id)                                                    AS jours_presents,
            ROUND(AVG(EXTRACT(EPOCH FROM COALESCE(s.end_time,s.last_ping) - s.start_time)/3600)::numeric, 2)
                                                                           AS avg_heures,
            COUNT(CASE WHEN EXTRACT(HOUR FROM s.start_time) >= 9 THEN 1 END) AS retards,
            MAX(s.start_time)                                              AS derniere_presence
        FROM users u
        LEFT JOIN shifts s ON s.user_id = u.id AND s.date >= %s
        WHERE u.actif = TRUE AND u.role = 'OPERATOR'
        GROUP BY u.id, u.prenom, u.nom
        ORDER BY jours_presents DESC
    """, (thirty_ago,))
    return serialize(rows or [])


@router.get("/history", dependencies=[Depends(require_any_role)])
def get_shift_history(
    days: int = 7,
    user=Depends(require_any_role),
    db=Depends(get_db)
):
    """Current user's shift history for the last N days."""
    _ensure_table(db)
    uid = int(user["sub"])
    since = date.today() - timedelta(days=days)
    rows = q(db, """
        SELECT
            s.*,
            EXTRACT(EPOCH FROM COALESCE(s.end_time, s.last_ping) - s.start_time) / 3600 AS hours_worked
        FROM shifts s
        WHERE s.user_id = %s AND s.date >= %s
        ORDER BY s.date DESC
    """, (uid, since))
    return serialize(rows or [])
