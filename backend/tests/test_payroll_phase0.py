"""Payroll phase 0 (docs/payroll/ACCOUNTANT_SPEC.md P0.1-P0.8) on a throwaway PostgreSQL.

Every acceptance example of the spec is a test here (T-P0.x-y); fictitious employees only.
"""
import re
from datetime import date

import pytest

from paie_helpers import cancel_param, f3, new_employee, only_active, payer, reset, set_param, slip, valider

pytestmark = pytest.mark.usefixtures("pg_app")


@pytest.fixture(autouse=True)
def _clean(pg_app):
    reset(pg_app)
    yield
    reset(pg_app)


def _param(app, cle, jour):
    from payroll.params import ParamStore
    import psycopg2
    import psycopg2.extras
    c = psycopg2.connect(app.uri, cursor_factory=psycopg2.extras.RealDictCursor)
    try:
        cur = c.cursor()
        cur.execute("SELECT cle, date_effet, valeur FROM parametres_financiers WHERE NOT annule")
        return ParamStore(cur.fetchall()).get(cle, jour)
    finally:
        c.close()


# ── P0.1 / P0.8 dated parameters ─────────────────────────────────────
def test_T_P0_1_1_css_by_date(pg_app):
    assert str(_param(pg_app, "css_taux", date(2026, 12, 31))) == "0.5"
    assert str(_param(pg_app, "css_taux", date(2027, 1, 1))) == "1.0"


def test_T_P0_1_2_smig_by_date(pg_app):
    assert str(_param(pg_app, "smig_mensuel_48", date(2026, 6, 30))) == "554.736"
    assert str(_param(pg_app, "smig_mensuel_48", date(2025, 12, 31))) == "528.320"


def test_T_P0_1_3_value_in_declared_month_refused(pg_app):
    pg_app.sql("INSERT INTO declarations_mensuelles (periode) VALUES ('2026-11')")
    r = set_param(pg_app, "css_taux", "0.7", "2026-11-01")
    assert r.status_code == 409, r.text
    assert "2026-11" in r.json()["detail"]


def test_T_P0_8_1_css_dated_change_by_payment_date(pg_app):
    cancel_param(pg_app, "css_taux", "2027-01-01")
    try:
        r = set_param(pg_app, "css_taux", "1.0", "2027-01-01", source="LF 2027 (test)")
        assert r.status_code == 201, r.text
        e1 = new_employee(pg_app, base=1500, chef=True, enfants=2)
        s1 = slip(pg_app, e1, "2026-12", prevue="2026-12-31", hs_heures=10)
        e2 = new_employee(pg_app, base=1500, chef=True, enfants=2)
        s2 = slip(pg_app, e2, "2026-12", prevue="2027-01-05", hs_heures=10)
        assert f3(s1["taux_css"]) == "0.500" and f3(s1["css"]) == "6.401"
        assert f3(s2["taux_css"]) == "1.000" and f3(s2["css"]) == "12.802"
        valider(pg_app, s1["id"], s2["id"])
        assert payer(pg_app, s1["id"], date_paiement="2026-12-31").status_code == 200
        assert payer(pg_app, s2["id"], date_paiement="2027-01-05").status_code == 200
        h = pg_app.get("/api/parametres-financiers/css_taux/historique").json()["lignes"]
        actifs = {(x["date_effet"][:10], float(x["valeur"])) for x in h if not x["annule"]}
        assert ("2025-01-01", 0.5) in actifs and ("2027-01-01", 1.0) in actifs
    finally:
        reset(pg_app)
        pg_app.sql("""UPDATE parametres_financiers SET source='Reprise initiale', a_confirmer=TRUE
                      WHERE cle='css_taux' AND date_effet='2027-01-01' AND NOT annule""")


def test_dated_change_affects_new_slips_not_validated(pg_app):
    """A value added later never changes a validated slip (snapshot, D3/P0.4)."""
    e = new_employee(pg_app, base=1500)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    before = pg_app.sql("SELECT * FROM salaires WHERE id=%s", (s["id"],), one=True)
    # a later-dated value is accepted; the validated slip keeps its figures
    r = set_param(pg_app, "cnss_salarie", "9.5", "2027-02-01", source="Test")
    assert r.status_code == 201, r.text
    try:
        after = pg_app.sql("SELECT * FROM salaires WHERE id=%s", (s["id"],), one=True)
        assert (before["cnss_salarie"], before["net_a_payer"], before["taux_cnss_salarie"]) == \
               (after["cnss_salarie"], after["net_a_payer"], after["taux_cnss_salarie"])
        e2 = new_employee(pg_app, base=1500)
        s2 = slip(pg_app, e2, "2027-02", prevue="2027-02-28")
        assert f3(s2["taux_cnss_salarie"]) == "9.500"
        # a value dated in (or before) a validated period is refused
        r = set_param(pg_app, "cnss_salarie", "9.6", "2026-12-01", source="Test")
        assert r.status_code == 409
    finally:
        cancel_param(pg_app, "cnss_salarie", "2027-02-01")


def test_T_P0_8_2_value_in_declared_cnss_quarter_refused(pg_app):
    pg_app.sql("INSERT INTO declarations_cnss (annee, trimestre, statut) VALUES (2026, 4, 'DEPOSEE')")
    r = set_param(pg_app, "cnss_salarie", "9.30", "2026-11-01")
    assert r.status_code == 409 and "CNSS" in r.json()["detail"]


def test_T_P0_8_3_roles(pg_app):
    """MANAGER reads only; FINANCE edits every parameter (decision on open question 23), legal ones included."""
    assert pg_app.get("/api/parametres-financiers", role="MANAGER").status_code == 200
    r = set_param(pg_app, "tfp", "2", "2030-01-01", role="MANAGER")
    assert r.status_code == 403
    r = pg_app.post("/api/parametres-financiers/tfp/confirmer", role="MANAGER")
    assert r.status_code == 403
    for cle, val in (("tfp", "2"), ("bareme_irpp", "[[5000,0],[10000,15],[20000,25],[30000,30],[40000,33],[50000,36],[70000,38],[null,40]]"),
                     ("smig_mensuel_48", "600"), ("maj_hs_48", "80"), ("conge_max_jours", "20")):
        r = set_param(pg_app, cle, val, "2030-01-01", role="FINANCE", source="Test")
        assert r.status_code == 201, (cle, r.text)
        cancel_param(pg_app, cle, "2030-01-01")
    r = set_param(pg_app, "employeur_activite", "Mécanique (test)", role="FINANCE")
    assert r.status_code == 201
    assert pg_app.post("/api/parametres-financiers/tfp/confirmer", role="FINANCE").status_code == 200


def test_T_P0_8_4_scale_must_increase(pg_app):
    r = set_param(pg_app, "bareme_irpp", "[[5000,0],[4000,15],[null,40]]", "2030-01-01")
    assert r.status_code == 400
    r = set_param(pg_app, "bareme_irpp", "[[5000,0],[10000,15]]", "2030-01-01")
    assert r.status_code == 400
    r = set_param(pg_app, "css_taux", "120", "2030-01-01")
    assert r.status_code == 400
    r = set_param(pg_app, "compte_salaires", "999999", "2030-01-01")
    assert r.status_code == 400 and "plan comptable" in r.json()["detail"]
    r = set_param(pg_app, "declaration_employeur_date", "31-02")
    assert r.status_code == 400


def test_source_required_and_future_value_cancellable(pg_app):
    r = pg_app.post("/api/parametres-financiers", {"cle": "tfp", "valeur": "2", "date_effet": "2030-01-01"})
    assert r.status_code == 400 and "Source" in r.json()["detail"]
    r = set_param(pg_app, "tfp", "2", "2030-01-01")
    assert r.status_code == 201
    vid = r.json()["id"]
    assert set_param(pg_app, "tfp", "3", "2030-01-01").status_code == 409     # never overwritten
    assert pg_app.post(f"/api/parametres-financiers/valeur/{vid}/annuler").status_code == 200
    past = pg_app.sql("SELECT id FROM parametres_financiers WHERE cle='tfp' AND NOT annule ORDER BY date_effet LIMIT 1", one=True)
    assert pg_app.post(f"/api/parametres-financiers/valeur/{past['id']}/annuler").status_code == 409


def test_undated_edit_keeps_history_and_audit(pg_app):
    r = set_param(pg_app, "paie_jour_paiement", "5")
    assert r.status_code == 201
    r = set_param(pg_app, "paie_jour_paiement", "0")
    assert r.status_code == 201
    rows = pg_app.get("/api/parametres-financiers/paie_jour_paiement/historique").json()["lignes"]
    assert [x["valeur"] for x in rows if not x["annule"]] == ["0"]
    assert {"5", "0"} <= {x["valeur"] for x in rows}
    log = pg_app.sql("SELECT count(*) AS n FROM audit_log WHERE entity_type='PARAMETRE_FINANCIER' AND entity_numero='paie_jour_paiement'",
                     one=True)
    assert log["n"] >= 2


def test_listing_shows_sections_badges_and_next_value(pg_app):
    j = pg_app.get("/api/parametres-financiers?date=2026-12-18").json()
    css = next(p for p in j["parametres"] if p["cle"] == "css_taux")
    assert float(css["valeur"]) == 0.5 and css["prochaine"]["date_effet"] == "2027-01-01"
    assert float(css["prochaine"]["valeur"]) == 1.0
    assert "perte_emploi_salarie" in j["a_confirmer"]
    assert {s["id"] for s in j["sous_sections"]} >= {"paie_cnss", "irpp_css", "taxes_employeur", "smig_smag", "heures_sup",
                                                     "conges", "rubriques", "echeances", "comptes"}
    j2 = pg_app.get("/api/parametres-financiers?date=2027-01-02").json()
    assert float(next(p for p in j2["parametres"] if p["cle"] == "css_taux")["valeur"]) == 1.0


def test_settings_moved_keys_read_only(pg_app):
    flat = pg_app.get("/api/settings/flat").json()
    assert float(flat["taux_cnss_salarie"]) == 9.18 and float(flat["css_taux"]) == 0.5
    r = pg_app.put("/api/settings/bulk", {"settings": {"taux_cnss_salarie": "10"}})
    assert r.status_code == 400 and "Paramètres financiers" in r.json()["detail"]
    groups = pg_app.get("/api/settings").json()
    row = next(x for g in groups.values() for x in g if x["cle"] == "taux_cnss_salarie")
    assert row.get("readonly") and row.get("deplace") == "parametres_financiers"


# ── P0.2 / P0.3 engine through the API ───────────────────────────────
def test_T_P0_2_1_full_slip(pg_app):
    e = new_employee(pg_app, base=1500, chef=True, enfants=2)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31", hs_heures=10)
    got = {k: f3(s[k]) for k in ("heures_sup", "brut", "cnss_salarie", "perte_emploi_salarie", "irpp", "css", "net_a_payer",
                                  "cnss_patronal", "perte_emploi_patronal", "accident_travail", "tfp", "foprolos",
                                  "revenu_annuel_imposable")}
    assert got == {"heures_sup": "126.202", "brut": "1626.202", "cnss_salarie": "157.416", "perte_emploi_salarie": "8.131",
                   "irpp": "174.227", "css": "6.401", "net_a_payer": "1288.158", "cnss_patronal": "277.593",
                   "perte_emploi_patronal": "8.131", "accident_travail": "8.131", "tfp": "16.262", "foprolos": "16.262",
                   "revenu_annuel_imposable": "15362.889"}
    cout = sum(float(s[k]) for k in ("brut", "cnss_patronal", "accident_travail", "tfp", "foprolos"))
    assert f3(cout) == "1944.450"


def test_T_P0_2_2_css_2027(pg_app):
    e = new_employee(pg_app, base=1500, chef=True, enfants=2)
    s = slip(pg_app, e, "2026-12", prevue="2027-01-31", hs_heures=10)
    assert (f3(s["css"]), f3(s["net_a_payer"]), f3(s["irpp"])) == ("12.802", "1281.757", "174.227")


def test_T_P0_2_3_no_job_loss_insurance(pg_app):
    for k in ("perte_emploi_salarie", "perte_emploi_patronal"):
        assert set_param(pg_app, k, "0", "2026-12-01", source="Test").status_code == 201
    try:
        e = new_employee(pg_app, base=1500, chef=True, enfants=2)
        s = slip(pg_app, e, "2026-12", prevue="2026-12-31", hs_heures=10)
        assert (f3(s["cnss_salarie"]), f3(s["irpp"]), f3(s["css"])) == ("149.285", "176.056", "6.438")
    finally:
        for k in ("perte_emploi_salarie", "perte_emploi_patronal"):
            cancel_param(pg_app, k, "2026-12-01")


def test_T_P0_3_1_children_only_for_head_of_family(pg_app):
    e = new_employee(pg_app, base=2000, chef=False, enfants=3)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    assert (f3(s["cnss_salarie"]), f3(s["irpp"]), f3(s["css"])) == ("193.600", "264.100", "8.199")
    r = pg_app.put(f"/api/paie/employes/{e}", {"nom": "TESTEUR", "salaire_base": 2000, "nb_enfants": 3, "chef_famille": False,
                                               "regime_horaire": "48"})
    assert any("chef de famille" in w for w in r.json()["warnings"])


# ── P0.4 / P0.5 PDF ──────────────────────────────────────────────────
def _pdf_text(raw: bytes) -> str:
    from usertest_regressions_check import _pdf_text as t
    return t(raw)


def test_T_P0_4_1_reprint_keeps_rates(pg_app):
    pg_app.sql("UPDATE parametres_financiers SET valeur='12345678-12' WHERE cle='employeur_cnss_numero' AND NOT annule")
    if not pg_app.sql("SELECT 1 FROM parametres_financiers WHERE cle='employeur_cnss_numero' AND NOT annule"):
        set_param(pg_app, "employeur_cnss_numero", "12345678-12")
    e = new_employee(pg_app, base=1500)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    assert set_param(pg_app, "cnss_salarie", "9.50", "2027-02-01", source="Test").status_code == 201
    try:
        pg_app.sql("UPDATE salaires SET parametres = parametres WHERE id=%s", (s["id"],))
        txt = _pdf_text(pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche").content)
        assert "9,18 %" in txt and "0,50 %" in txt and "9,50" not in txt
        assert "137,700" in txt or "137.700" in txt
    finally:
        cancel_param(pg_app, "cnss_salarie", "2027-02-01")


def test_T_P0_5_1_draft_watermark(pg_app):
    e = new_employee(pg_app, base=1500)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    txt = _pdf_text(pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche").content)
    assert "PROJET" in txt


# ── P0.6 lock ────────────────────────────────────────────────────────
def test_T_P0_6_1_declared_month_locked(pg_app):
    e = new_employee(pg_app, base=1500)
    s = slip(pg_app, e, "2026-11", prevue="2026-11-30")
    valider(pg_app, s["id"])
    assert payer(pg_app, s["id"], date_paiement="2026-11-30").status_code == 200
    pg_app.sql("INSERT INTO declarations_mensuelles (periode) VALUES ('2026-11')")
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/annuler", {"motif": "test"})
    assert r.status_code == 409 and "régularisation" in r.json()["detail"]


# ── P0.7 SMIG ────────────────────────────────────────────────────────
def test_T_P0_7_1_smig_warning(pg_app):
    e = new_employee(pg_app, base=540)
    only_active(pg_app, e)
    r = pg_app.post("/api/paie/salaires/preparer", {"periode": "2026-03", "date_paiement_prevue": "2026-03-31"})
    assert r.status_code == 200
    assert any("554,736" in a for a in r.json()["alertes"])


# ── P0.8-6 dated accounts in the payroll journal ─────────────────────
def test_T_P0_8_6_dated_irpp_account(pg_app):
    pg_app.sql("INSERT INTO plan_comptable (numero, libelle) VALUES ('43531', 'IRPP salaires (test)') ON CONFLICT DO NOTHING")
    cancel_param(pg_app, "compte_irpp_salaires", "2027-01-01")
    pg_app.sql("UPDATE parametres_financiers SET valeur='4353' WHERE cle='compte_irpp_salaires' AND NOT annule")
    r = set_param(pg_app, "compte_irpp_salaires", "43531", "2027-01-01", source="Test")
    assert r.status_code == 201, r.text
    try:
        e = new_employee(pg_app, base=2000)
        s12 = slip(pg_app, e, "2026-12", prevue="2026-12-31")
        s01 = slip(pg_app, e, "2027-01", prevue="2027-01-31")
        valider(pg_app, s12["id"], s01["id"])
        from database import get_db
        from routes.comptabilite import generer
        db = next(get_db())
        ent = [x for x in generer(db, date(2026, 12, 1), date(2027, 1, 31), sync=False) if x.get("journal") == "PA"]
        comptes = {m: {l["compte"] for x in ent if str(x["date"])[:7] == m for l in x["lignes"]} for m in ("2026-12", "2027-01")}
        assert "4353" in comptes["2026-12"] and "43531" not in comptes["2026-12"]
        irpp_jan = {l["compte"] for x in ent if str(x["date"])[:7] == "2027-01" for l in x["lignes"] if l["libelle"] == "IRPP retenu"}
        assert irpp_jan == {"43531"}
    finally:
        cancel_param(pg_app, "compte_irpp_salaires", "2027-01-01")
