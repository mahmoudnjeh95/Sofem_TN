"""A customer's VAT suspension certificate that ends soon is announced; one that is far away is not."""
from datetime import date, timedelta

from test_production_purchasing_fixes import ok


def test_certificate_ending_soon(pg_app):
    a, ids = pg_app, {}
    for name, days in (("Susp bientot", 10), ("Susp passee", -3), ("Susp loin", 90)):
        ids[name] = a.sql("""INSERT INTO clients (code, nom, regime_tva, attestation_numero, attestation_date_fin, actif)
                             VALUES (%s,%s,'SUSPENSION','A-1',%s,TRUE) RETURNING id""", (f"SU{days}", name, date.today() + timedelta(days=days)), one=True)["id"]
    for role in ("ADMIN", "FINANCE"):
        got = {n["doc_id"]: n["level"] for n in ok(a.get("/api/notifications", role=role))["items"] if n["type"] == "suspension"}
        assert got.get(ids["Susp bientot"]) == "warning" and got.get(ids["Susp passee"]) == "danger" and ids["Susp loin"] not in got
