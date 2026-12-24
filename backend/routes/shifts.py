"""SOFEM MES — Shifts / Présence des opérateurs"""

import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from database import get_db, q, exe, serialize, log_activity
from auth import require_any_role, require_manager_or_admin, get_current_user
from datetime import date, datetime, timedelta

router = APIRouter(prefix="/api/shifts", tags=["shifts"])


def _ensure_table(db):
    """No-op: this schema is created by backend/migrations (see migrate.py). Kept so existing callers still work."""
    return None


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
    """, (d,)) or []
    # Who was expected on the shop floor and never signed in that day.
    absent = q(db, """
        SELECT NULL AS id, u.id AS user_id, %s AS date, NULL AS start_time, NULL AS end_time, NULL AS last_ping,
               u.prenom, u.nom, u.role, NULL AS hours_worked
        FROM users u
        WHERE u.actif = TRUE AND u.role = 'OPERATOR'
          AND NOT EXISTS (SELECT 1 FROM shifts s WHERE s.user_id = u.id AND s.date = %s)
        ORDER BY u.nom, u.prenom
    """, (d, d)) or []
    return serialize(list(rows) + list(absent))


@router.get("/attendance-month", dependencies=[Depends(require_manager_or_admin)])
def get_attendance_month(mois: str, db=Depends(get_db)):
    """One line per person for a month (YYYY-MM): days present, hours of the closed shifts, days whose end was forgotten.
    Hours of a shift without an end are not counted: nobody knows when the person left."""
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", mois or ""):
        raise HTTPException(400, "Mois invalide (AAAA-MM)")
    first = date.fromisoformat(f"{mois}-01")
    rows = q(db, """
        SELECT u.id AS user_id, u.prenom, u.nom, u.role, COUNT(s.id) AS jours,
               COALESCE(ROUND(SUM(EXTRACT(EPOCH FROM s.end_time - s.start_time) / 3600)::numeric, 2), 0) AS heures,
               COALESCE(ARRAY_AGG(s.date::text ORDER BY s.date) FILTER (WHERE s.id IS NOT NULL AND s.end_time IS NULL AND s.date < %s), '{}') AS non_clotures
        FROM users u
        LEFT JOIN shifts s ON s.user_id = u.id AND s.date >= %s AND s.date < (%s::date + INTERVAL '1 month')
        GROUP BY u.id, u.prenom, u.nom, u.role, u.actif
        HAVING COUNT(s.id) > 0 OR (u.actif = TRUE AND u.role = 'OPERATOR')
        ORDER BY u.nom, u.prenom
    """, (date.today(), first, first)) or []
    return serialize(rows)


class ShiftEnd(BaseModel):
    time: str   # HH:MM, Tunis time, on the day of the shift


@router.put("/{shift_id}/end", dependencies=[Depends(require_manager_or_admin)])
def set_shift_end(shift_id: int, data: ShiftEnd, user=Depends(get_current_user), db=Depends(get_db)):
    """Close a shift the operator forgot to end (or fix a wrong end time)."""
    if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", data.time):
        raise HTTPException(400, "Heure invalide (HH:MM)")
    row = q(db, """SELECT id, user_id, date,
                          ((date + %s::time) AT TIME ZONE 'Africa/Tunis') AS fin,
                          ((date + %s::time) AT TIME ZONE 'Africa/Tunis') > start_time AS after_start,
                          ((date + %s::time) AT TIME ZONE 'Africa/Tunis') <= NOW() AS past
                   FROM shifts WHERE id = %s""", (data.time, data.time, data.time, shift_id), fetch_one=True)
    if not row:
        raise HTTPException(404, "Poste introuvable")
    if not row["after_start"]:
        raise HTTPException(400, "La fin doit être après le début du poste.")
    if not row["past"]:
        raise HTTPException(400, "La fin ne peut pas être dans le futur.")
    exe(db, "UPDATE shifts SET end_time=%s WHERE id=%s", (row["fin"], shift_id))
    log_activity(db, action="SHIFT_CORRECT", entity_type="SHIFT", entity_id=shift_id, entity_numero=str(row["date"]),
                 user_id=user.get("id"), user_nom=f"{user.get('prenom','')} {user.get('nom','')}".strip(),
                 user_role=user.get("role"), changes_summary=f"Fin de poste corrigée à {data.time}")
    return {"ok": True}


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
