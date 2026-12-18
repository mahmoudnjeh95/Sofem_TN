"""Fixes asked by the accountant's review of payroll phase 0 (docs/payroll/REVIEW_PHASE0.md), on a
throwaway PostgreSQL with fictitious employees only."""
from datetime import date

import pytest

from paie_helpers import cancel_param, f3, new_employee, payer, reset, set_param, slip, valider

pytestmark = pytest.mark.usefixtures("pg_app")


@pytest.fixture(autouse=True)
def _clean(pg_app):
    reset(pg_app)
    yield
    reset(pg_app)


def _db():
    from database import get_db
    return next(get_db())


def _t_p0_2_1(app, prevue):
    """The T-P0.2-1 employee: base 1 500, 10 h of overtime at 75 %, 48 h, head of family + 2 children."""
    e = new_employee(app, base=1500, chef=True, enfants=2)
    return e, slip(app, e, "2026-12", prevue=prevue, hs_heures=10)


# ── R0.1 tax withheld at the payment date, no override ───────────────
def test_R0_1_paid_on_planned_date_no_recompute(pg_app):
    _e, s = _t_p0_2_1(pg_app, "2026-12-31")
    valider(pg_app, s["id"])
    r = payer(pg_app, s["id"], date_paiement="2026-12-31")
    assert r.status_code == 200, r.text
    after = pg_app.sql("SELECT * FROM salaires WHERE id=%s", (s["id"],), one=True)
    assert after["statut"] == "PAYE" and f3(after["css"]) == "6.401" and f3(after["net_a_payer"]) == "1288.158"


def test_R0_1_payment_in_2027_refused_then_recomputed(pg_app):
    _e, s = _t_p0_2_1(pg_app, "2026-12-31")
    valider(pg_app, s["id"])
    r = payer(pg_app, s["id"], date_paiement="2027-01-05", accepter_ecart_fiscal=True)   # no override any more
    assert r.status_code == 409, r.text
    d = r.json()["detail"]
    assert d["code"] == "RECALCUL_REQUIS" and d["fiches"][0]["id"] == s["id"]
    assert pg_app.sql("SELECT statut FROM salaires WHERE id=%s", (s["id"],), one=True)["statut"] == "VALIDE"
    # FINANCE cannot send a validated slip back to draft
    assert pg_app.post(f"/api/paie/salaires/{s['id']}/recalculer", {"date_paiement": "2027-01-05"}, role="FINANCE").status_code == 403
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/recalculer", {"date_paiement": "2027-01-05"})
    assert r.status_code == 200, r.text
    x = pg_app.sql("SELECT * FROM salaires WHERE id=%s", (s["id"],), one=True)
    assert x["statut"] == "BROUILLON" and str(x["date_paiement_prevue"]) == "2027-01-05"
    assert f3(x["css"]) == "12.802" and f3(x["net_a_payer"]) == "1281.757" and f3(x["irpp"]) == "174.227"
    assert pg_app.sql("SELECT 1 FROM audit_log WHERE action_type='SALAIRE_RECALCULE' AND entity_id=%s", (s["id"],))
    valider(pg_app, s["id"])
    r = payer(pg_app, s["id"], date_paiement="2027-01-05")
    assert r.status_code == 200, r.text
    assert pg_app.sql("SELECT statut FROM salaires WHERE id=%s", (s["id"],), one=True)["statut"] == "PAYE"


def test_R0_1_irrelevant_drift_is_paid(pg_app):
    """A drift that only touches the dependent-parent ceiling, for an employee with no dependent parent: paid."""
    _e, s = _t_p0_2_1(pg_app, "2027-01-02")
    valider(pg_app, s["id"])
    r = set_param(pg_app, "irpp_parent_plafond", "200", "2027-01-03", source="Test")
    assert r.status_code == 201, r.text
    try:
        before = pg_app.sql("SELECT * FROM salaires WHERE id=%s", (s["id"],), one=True)
        r = payer(pg_app, s["id"], date_paiement="2027-01-05")
        assert r.status_code == 200, r.text
        after = pg_app.sql("SELECT * FROM salaires WHERE id=%s", (s["id"],), one=True)
        assert after["statut"] == "PAYE"
        assert all(after[k] == before[k] for k in ("irpp", "css", "tfp", "foprolos", "net_a_payer"))
        assert str(after["date_reference_fiscale"]) == "2027-01-05"     # the snapshot records the payment date
    finally:
        reset(pg_app)
        cancel_param(pg_app, "irpp_parent_plafond", "2027-01-03")


# ── R0.2 monthly return by payment month ─────────────────────────────
def test_R0_2_return_by_payment_month(pg_app):
    from routes.tva import compute
    _e, s = _t_p0_2_1(pg_app, "2027-01-05")
    valider(pg_app, s["id"])
    db = _db()
    dec_valide = compute(db, 2026, 12)
    assert dec_valide["salaires_valides_non_payes"]["nb"] >= 1        # informative only
    assert payer(pg_app, s["id"], date_paiement="2027-01-05").status_code == 200
    dec, jan = compute(db, 2026, 12), compute(db, 2027, 1)
    lig = lambda d, c: next(l["montant"] for l in d["lignes"] if l["code"] == c)
    for c in ("RS_SALAIRES", "CSS_SALAIRES", "TFP", "FOPROLOS"):
        assert lig(dec, c) == 0, c
    assert f3(lig(jan, "RS_SALAIRES")) == "174.227"
    assert f3(lig(jan, "CSS_SALAIRES")) == "12.802"
    assert f3(lig(jan, "TFP")) == "16.262" and f3(lig(jan, "FOPROLOS")) == "16.262"
    assert dec["salaires_valides_non_payes"]["nb"] == 0
    assert jan["salaires"]["nb"] == 1 and f3(jan["salaires"]["brut"]) == "1626.202"


# ── R0.3 job-loss insurance shortfall (read-only) ────────────────────
def test_R0_3_shortfall_report(pg_app):
    e = new_employee(pg_app, base=1500, chef=True, enfants=2)
    ids = []
    for m in range(1, 13):
        per = f"2026-{m:02d}"
        ids.append(slip(pg_app, e, per, prevue=f"{per}-28", hs_heures=10)["id"])
    valider(pg_app, *ids)
    # slips computed before migration 0034 did not apply the job-loss insurance
    pg_app.sql("""UPDATE salaires SET perte_emploi_salarie=0, perte_emploi_patronal=0, taux_perte_emploi_salarie=0,
                  taux_perte_emploi_patronal=0 WHERE id = ANY(%s)""", (ids,))
    n_audit = pg_app.sql("SELECT COUNT(*) AS n FROM audit_log", one=True)["n"]
    r = pg_app.get("/api/paie/rattrapage-perte-emploi", params={"annee": 2026})
    assert r.status_code == 200, r.text
    j = r.json()
    emp = next(x for x in j["employes"] if x["employe_id"] == e)
    assert f3(emp["part_salariale"]) == "97.572" and f3(emp["part_patronale"]) == "97.572"
    assert [x["trimestre"] for x in j["lignes"] if x["employe_id"] == e] == [1, 2, 3, 4]
    assert j["lecture_seule"] is True
    # read-only: nothing written
    assert pg_app.sql("SELECT COUNT(*) AS n FROM salaires WHERE employe_id=%s", (e,), one=True)["n"] == 12
    assert pg_app.sql("SELECT COUNT(*) AS n FROM audit_log", one=True)["n"] == n_audit


# ── R0.4 2027 hourly SMIG ────────────────────────────────────────────
def test_R0_4_smig_horaire_2027(pg_app):
    row = pg_app.sql("""SELECT valeur, a_confirmer FROM parametres_financiers WHERE cle='smig_horaire_48'
                        AND date_effet='2027-01-01' AND NOT annule""", one=True)
    assert row and float(row["valeur"]) == 2.8 and row["a_confirmer"] is True


# ── R0.5 / Q-DEV-4 each deadline read on its own date ────────────────
def _store(rows):
    from payroll.params import ParamStore
    return ParamStore([{"cle": k, "date_effet": date.fromisoformat(d), "valeur": v} for k, d, v in rows])


def test_R0_5_deadline_read_on_its_own_date():
    from routes.tva import echeances_config
    ech = echeances_config(_store([("declaration_mensuelle_jour", "1900-01-01", "20"),
                                   ("declaration_mensuelle_jour", "2027-02-01", "15"),
                                   ("cnss_echeance_jour", "1900-01-01", "15"),
                                   ("cnss_echeance_jour", "2027-04-01", "10"),
                                   ("declaration_employeur_date", "1900-01-01", "30-04"),
                                   ("declaration_employeur_date", "2027-06-01", "15-05")]))
    assert ech["mensuelle"](2026, 12) == 20 and ech["mensuelle"](2027, 1) == 20 and ech["mensuelle"](2027, 2) == 15
    assert ech["cnss"](2027, 1) == 15 and ech["cnss"](2027, 2) == 10
    assert ech["employeur"](2027) == date(2027, 4, 30) and ech["employeur"](2028) == date(2028, 5, 15)


def test_Q_DEV_4_non_teledeclarant_day():
    from routes.tva import echeances_config
    ech = echeances_config(_store([("declaration_mensuelle_jour", "1900-01-01", "20"),
                                   ("declaration_mensuelle_jour_non_teledeclarant", "1900-01-01", "28"),
                                   ("teledeclaration_adherent", "1900-01-01", "true"),
                                   ("teledeclaration_adherent", "2027-03-01", "false")]))
    assert ech["mensuelle"](2027, 2) == 20 and ech["mensuelle"](2027, 3) == 28


def test_Q_DEV_4_parameter_seeded(pg_app):
    row = pg_app.sql("""SELECT valeur FROM parametres_financiers WHERE cle='declaration_mensuelle_jour_non_teledeclarant'
                        AND NOT annule""", one=True)
    assert row and row["valeur"] == "28"


# ── R0.6 lock scoped by sub-section ──────────────────────────────────
def test_R0_6_lock_by_subsection(pg_app):
    e = new_employee(pg_app, base=1500)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    try:
        assert set_param(pg_app, "cnss_salarie", "9.40", "2026-12-01", source="Test").status_code == 409   # payroll: locked
        r = set_param(pg_app, "cnss_echeance_jour", "14", "2026-12-01", source="Test")                     # informative
        assert r.status_code == 201, r.text
        r = set_param(pg_app, "compte_salaires", "640", "2026-12-01", source="Test")                       # no closed period
        assert r.status_code == 201, r.text
        pg_app.sql("INSERT INTO declarations_mensuelles (periode) VALUES ('2026-12')")
        assert set_param(pg_app, "retenue_loyers_taux", "10", "2026-12-01", source="Test").status_code == 409  # fiscal: return filed
    finally:
        cancel_param(pg_app, "cnss_echeance_jour", "2026-12-01")
        cancel_param(pg_app, "compte_salaires", "2026-12-01")


# ── R0.7 dated default regime ────────────────────────────────────────
def test_R0_7_regime_defaut_dated(pg_app):
    from payroll import catalogue as cat
    assert cat.BY_KEY["paie_regime_horaire_defaut"].dated
    r = set_param(pg_app, "paie_regime_horaire_defaut", "40", "2027-02-01", source="Test")
    assert r.status_code == 201, r.text
    try:
        e = new_employee(pg_app, base=1500, regime=None)
        jan = slip(pg_app, e, "2027-01", prevue="2027-01-31")
        feb = slip(pg_app, e, "2027-02", prevue="2027-02-28")
        assert jan["regime_horaire"] == "48" and f3(jan["heures_mensuelles"]) == "208.000"
        assert feb["regime_horaire"] == "40" and f3(feb["heures_mensuelles"]) == "173.333"
    finally:
        reset(pg_app)
        cancel_param(pg_app, "paie_regime_horaire_defaut", "2027-02-01")


# ── R0.8 C.11 constants shown read-only ──────────────────────────────
def test_R0_8_system_constants_read_only(pg_app):
    rows = {p["cle"]: p for p in pg_app.get("/api/parametres-financiers").json()["parametres"]}
    for k in ("precision_monetaire", "arrondi", "facteur_annualisation", "methode_css"):
        assert rows[k]["systeme"] and not rows[k]["editable"]
    assert rows["facteur_annualisation"]["valeur"] == "12" and rows["precision_monetaire"]["valeur"] == "3"
    assert pg_app.post("/api/parametres-financiers", {"cle": "facteur_annualisation", "valeur": "13"}).status_code == 403


# ── R0.9 transfer account = an active bank account of the treasury ───
def test_R0_9_compte_virement(pg_app):
    caisse = pg_app.sql("SELECT id FROM comptes_tresorerie WHERE type='CAISSE' AND actif LIMIT 1", one=True)["id"]
    banque = pg_app.sql("SELECT id FROM comptes_tresorerie WHERE type='BANQUE' AND actif LIMIT 1", one=True)["id"]
    assert set_param(pg_app, "paie_compte_virement_id", str(caisse)).status_code == 400
    assert set_param(pg_app, "paie_compte_virement_id", "999999").status_code == 400
    assert set_param(pg_app, "paie_compte_virement_id", "abc").status_code == 400
    assert set_param(pg_app, "paie_compte_virement_id", str(banque)).status_code == 201
    assert set_param(pg_app, "paie_compte_virement_id", "").status_code == 201


# ── Q-DEV-3 no future value for sales/purchase rates ─────────────────
def test_Q_DEV_3_no_future_vat_value(pg_app):
    r = set_param(pg_app, "tva_rate", "20", "2099-01-01", source="Test")
    assert r.status_code == 409 and "ventes/achats" in r.json()["detail"]
    r = set_param(pg_app, "timbre_montant", "2", "2099-01-01", source="Test")
    assert r.status_code == 409
