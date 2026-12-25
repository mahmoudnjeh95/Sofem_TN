"""Paying a filed monthly return or a CNSS quarter: one bank movement, once per period, posted to the right account."""
import datetime
import json

from test_production_purchasing_fixes import ok

TODAY = datetime.date.today().isoformat()


def test_pay_once(pg_app):
    a = pg_app
    bank = a.sql("INSERT INTO comptes_tresorerie (code, nom, type, date_ouverture) VALUES ('TAX','Banque TAX','BANQUE','2020-01-01') RETURNING id", one=True)["id"]
    pay = lambda role="ADMIN", **k: a.post("/api/tva/paiements", {"compte_id": bank, "date_paiement": TODAY, **k}, role)
    r = pay(code="DECLARATION", periode="2015-03")
    assert r.status_code == 409 and "Déposez" in r.text
    a.sql("INSERT INTO declarations_mensuelles (periode, statut, date_depot, total_a_payer, credit_a_reporter, donnees) VALUES ('2015-03','DEPOSEE','2015-04-20',812.4,0,%s)", (json.dumps({}),))
    try:
        assert pay("FINANCE", code="DECLARATION", periode="2015-03").status_code == 403
        assert float(ok(pay(code="DECLARATION", periode="2015-03", reference="Q-77"))["montant"]) == 812.4
        assert pay(code="DECLARATION", periode="2015-03").status_code == 409                 # not twice
        d = ok(a.get("/api/tva/declaration?year=2015&month=3"))["paiement"]
        assert (d["compte"], d["reference"]) == ("Banque TAX", "Q-77")
        ok(a.post(f"/api/tresorerie/mouvements/{d['id']}/annuler", {"motif": "erreur de compte"}))
        assert ok(a.get("/api/tva/declaration?year=2015&month=3"))["paiement"] is None       # reversed: to pay again
    finally:
        a.sql("DELETE FROM declarations_mensuelles WHERE periode='2015-03'")
    assert pay(code="CNSS", periode="2015-T1").status_code == 400                            # nothing due
    m = ok(pay(code="CNSS", periode="2015-T1", montant=95.5))
    assert a.sql("SELECT categorie FROM mouvements_tresorerie WHERE id=%s", (m["id"],), one=True)["categorie"] == "CNSS"
    assert ok(a.get("/api/paie/cnss?annee=2015&trimestre=1"))["paiement"]["id"] == m["id"]
    assert pay(code="CNSS", periode="2015-T5").status_code == 400
