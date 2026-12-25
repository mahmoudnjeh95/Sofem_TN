"""Each person's language, and the date of the last nightly backup."""
from test_production_purchasing_fixes import ok


def test_language(pg_app):
    a = pg_app
    ok(a.put("/api/auth/langue", {"langue": "ar"}, "FINANCE"))
    got = lambda r: a.sql("SELECT langue FROM users WHERE id=%s", (a.user_ids[r],), one=True)["langue"]
    assert got("FINANCE") == "ar" and got("ADMIN") is None                       # only one's own
    assert a.put("/api/auth/langue", {"langue": "xx"}).status_code == 422
    a.sql("UPDATE users SET langue=NULL")


def test_backup_status(pg_app):
    a = pg_app
    st = lambda: ok(a.get("/api/admin/backups/status"))
    assert (st()["faite_le"], st()["en_retard"]) == (None, False)
    a.sql("INSERT INTO sauvegardes (nom, faite_le) VALUES ('old', CURRENT_TIMESTAMP - INTERVAL '3 days')")
    assert st()["en_retard"] is True
    a.sql("INSERT INTO sauvegardes (nom) VALUES ('new')")
    assert (st()["nom"], st()["en_retard"]) == ("new", False)
    assert a.get("/api/admin/backups/status", "FINANCE").status_code == 403
    a.sql("DELETE FROM sauvegardes")
