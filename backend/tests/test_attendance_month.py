"""Attendance by month: days present, hours of closed shifts, forgotten ends of shift."""
from test_production_purchasing_fixes import ok, refused


def test_month_totals(pg_app):
    a = pg_app
    uid = a.sql("INSERT INTO users (username, password_hash, nom, prenom, role, actif) VALUES ('att.month','x','Mois','Test','OPERATOR',TRUE) RETURNING id", (), one=True)["id"]
    for d, end in (("2025-03-03", "2025-03-03 15:30+01"), ("2025-03-04", None), ("2025-04-01", "2025-04-01 16:00+01")):
        a.sql("INSERT INTO shifts (user_id, date, start_time, end_time) VALUES (%s,%s,%s,%s) RETURNING id", (uid, d, f"{d} 07:00+01", end), one=True)
    r = next(x for x in ok(a.get("/api/shifts/attendance-month?mois=2025-03")) if x["user_id"] == uid)
    assert (int(r["jours"]), float(r["heures"]), r["non_clotures"]) == (2, 8.5, ["2025-03-04"])
    a.sql("UPDATE users SET actif=FALSE WHERE id=%s RETURNING id", (uid,), one=True)
    assert uid not in [x["user_id"] for x in ok(a.get("/api/shifts/attendance-month?mois=2025-05"))]   # left, nothing that month
    refused(a.get("/api/shifts/attendance-month?mois=2025-13"), 400)
