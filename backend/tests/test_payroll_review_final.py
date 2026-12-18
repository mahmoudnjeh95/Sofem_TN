"""Fixes asked by the accountant's final review of payroll phases 0-1 (docs/payroll/REVIEW_FINAL_PHASE0-1.md),
on a throwaway PostgreSQL with fictitious employees only."""
from pathlib import Path

import pytest

from paie_helpers import cancel_param, f3, new_employee, only_active, payer, pin_today, reset, set_param, slip, valider
from test_payroll_review1 import CNSS_EMPLOYEUR, RIB_OK, _e1, _row, _text

pytestmark = pytest.mark.usefixtures("pg_app")


@pytest.fixture(autouse=True)
def _clean(pg_app):
    reset(pg_app)
    if pg_app.sql("SELECT 1 AS x FROM parametres_financiers WHERE cle='employeur_cnss_numero' AND NOT annule"):
        pg_app.sql("UPDATE parametres_financiers SET valeur=%s WHERE cle='employeur_cnss_numero' AND NOT annule", (CNSS_EMPLOYEUR,))
    else:
        assert set_param(pg_app, "employeur_cnss_numero", CNSS_EMPLOYEUR).status_code == 201
    pin_today("2026-12-18")
    yield
    pin_today(None)
    reset(pg_app)


def _deposer(app, annee=2026, trimestre=4, date_depot="2027-01-15", role="FINANCE", **kw):
    return app.post("/api/paie/cnss/deposer", {"annee": annee, "trimestre": trimestre, "date_depot": date_depot, **kw}, role=role)


def _december_validated_unpaid(app):
    """Spec E1 slip of December 2026, validated for 31/12/2026 and not paid (the review's case)."""
    _e, s = _e1(app)
    valider(app, s["id"])
    return s


# ── RF.1 the CNSS quarterly filing is recorded and locks the quarter ──
def test_RF1_filing_locks_quarter_but_unpaid_december_slip_stays_payable(pg_app):
    s = _december_validated_unpaid(pg_app)
    before = _row(pg_app, s["id"])
    pin_today("2027-01-15")
    r = _deposer(pg_app, reference="DS-T4-2026")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["depot"]["statut"] == "DEPOSEE" and d["depot"]["date_depot"] == "2027-01-15" and d["depot"]["reference"] == "DS-T4-2026"
    assert d["livres_archives"] == ["2026-12"]
    assert pg_app.sql("SELECT statut FROM declarations_cnss WHERE annee=2026 AND trimestre=4", one=True)["statut"] == "DEPOSEE"
    doc = pg_app.sql("SELECT arrete_date, evenement FROM documents_paie WHERE type='LIVRE_PAIE' AND periode='2026-12'", one=True)
    assert str(doc["arrete_date"]) == "2027-01-15" and doc["evenement"] == "CNSS_TRIMESTRE"
    assert "Livre arrêté le 15/01/2027" in _text(pg_app.pdf_get("/api/paie/livre?periode=2026-12").content)
    # the quarter is locked: the slip cannot be cancelled any more
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/annuler", {"motif": "Essai d'annulation"})
    assert r.status_code == 409 and "Trimestre CNSS 4/2026" in r.text, r.text
    # paid in January: the CSS of the payment date asks for a recompute...
    r = payer(pg_app, s["id"], date_paiement="2027-01-20")
    assert r.status_code == 409 and r.json()["detail"]["code"] == "RECALCUL_REQUIS", r.text
    # ...which recomputes the tax only: the slip stays validated, what the CNSS declared is unchanged
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/recalculer", {"date_paiement": "2027-01-20"})
    assert r.status_code == 200 and r.json()["statut"] == "VALIDE", r.text
    after = _row(pg_app, s["id"])
    assert after["statut"] == "VALIDE"
    for k in ("brut", "base_cnss", "cnss_salarie", "perte_emploi_salarie", "cnss_patronal", "accident_travail"):
        assert f3(after[k]) == f3(before[k]), k
    assert f3(after["net_a_payer"]) == "1281.757" and f3(after["css"]) == "12.802"
    r = payer(pg_app, s["id"], date_paiement="2027-01-20")
    assert r.status_code == 200, r.text
    assert _row(pg_app, s["id"])["statut"] == "PAYE"
    # the declaration as filed is frozen
    d = pg_app.get("/api/paie/cnss", params={"annee": 2026, "trimestre": 4}).json()
    assert d["depot"]["statut"] == "DEPOSEE" and f3(d["totaux"]["base_trimestre"]) == f3(before["base_cnss"])
    raw = pg_app.pdf_get("/api/paie/cnss/pdf?annee=2026&trimestre=4").content
    assert "Déposée le 15/01/2027" in _text(raw)


def test_RF1_recompute_that_would_change_declared_cnss_is_refused(pg_app):
    s = _december_validated_unpaid(pg_app)
    pin_today("2027-01-15")
    assert _deposer(pg_app).status_code == 200
    # a social parameter dated in the quarter cannot be entered any more, so simulate a changed CNSS rate on the slip
    pg_app.sql("UPDATE salaires SET cnss_salarie = cnss_salarie + 1 WHERE id=%s", (s["id"],))
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/recalculer", {"date_paiement": "2027-01-20"})
    assert r.status_code == 409 and "régularisation" in r.text, r.text


def test_RF1_filing_rules_and_roles(pg_app):
    e = new_employee(pg_app, base=1000)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    pin_today("2027-01-15")
    r = _deposer(pg_app)
    assert r.status_code == 409 and "brouillon" in r.text, r.text            # a draft would be locked for ever
    valider(pg_app, s["id"])
    assert _deposer(pg_app, date_depot="2026-12-31").status_code == 400      # before the quarter ended
    assert _deposer(pg_app, date_depot="2027-01-16").status_code == 400      # after today
    assert _deposer(pg_app, role="MANAGER").status_code == 403               # ADMIN + FINANCE
    assert _deposer(pg_app, role="ADMIN").status_code == 200
    assert _deposer(pg_app).status_code == 409                               # already filed
    d = pg_app.get("/api/paie/cnss", params={"annee": 2026, "trimestre": 4}, role="MANAGER").json()
    assert d["peut_deposer"] is False and d["depot"]["statut"] == "DEPOSEE"


def test_RF1_cancel_filing_unlocks_and_drops_archives(pg_app):
    s = _december_validated_unpaid(pg_app)
    pin_today("2027-01-15")
    assert _deposer(pg_app).status_code == 200
    r = pg_app.post("/api/paie/cnss/annuler-depot", {"annee": 2026, "trimestre": 4, "motif": "x"}, role="FINANCE")
    assert r.status_code == 400                                               # a reason is required
    r = pg_app.post("/api/paie/cnss/annuler-depot", {"annee": 2026, "trimestre": 4, "motif": "Déclaration rectifiée"},
                    role="FINANCE")
    assert r.status_code == 200 and r.json()["depot"] is None, r.text
    assert not pg_app.sql("SELECT 1 AS x FROM documents_paie WHERE type IN ('DECLARATION_CNSS','LIVRE_PAIE')", one=True)
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/annuler", {"motif": "Erreur de saisie"})
    assert r.status_code == 200, r.text
    audit = pg_app.sql("SELECT string_agg(action_type, ',') AS a FROM audit_log WHERE action_type LIKE 'CNSS%%'", one=True)
    assert "CNSS_DEPOSEE" in (audit["a"] or "") and "CNSS_DEPOT_ANNULE" in (audit["a"] or "")


def test_RF1_cancel_only_the_last_filed_quarter(pg_app):
    e = new_employee(pg_app, base=1000)
    s3 = slip(pg_app, e, "2026-09", prevue="2026-09-30")
    valider(pg_app, s3["id"])
    s4 = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s4["id"])
    pin_today("2027-01-15")
    assert _deposer(pg_app, trimestre=3, date_depot="2026-10-15").status_code == 200
    assert _deposer(pg_app, trimestre=4).status_code == 200
    r = pg_app.post("/api/paie/cnss/annuler-depot", {"annee": 2026, "trimestre": 3, "motif": "Correction"}, role="FINANCE")
    assert r.status_code == 409 and "plus récent" in r.text


# ── RF.2 CNSS declaration: due day parameter, job-loss apart, CNSS base ──
def test_RF2_declaration_due_day_job_loss_and_base(pg_app):
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])
    row = _row(pg_app, s["id"])
    d = pg_app.get("/api/paie/cnss", params={"annee": 2026, "trimestre": 4}).json()
    assert d["echeance"] == "2027-01-15"
    l = d["lignes"][0]
    assert f3(l["perte_emploi_salarie"]) == f3(row["perte_emploi_salarie"]) and float(l["perte_emploi_salarie"]) > 0
    assert f3(l["cnss_salarie_seul"] + l["perte_emploi_salarie"]) == f3(row["cnss_salarie"])
    assert f3(l["cnss_patronal_seul"] + l["perte_emploi_patronal"]) == f3(row["cnss_patronal"])
    assert f3(l["base_trimestre"]) == f3(row["base_cnss"])
    # the base declared is base_cnss, not the gross
    pg_app.sql("UPDATE salaires SET base_cnss = brut - 100 WHERE id=%s", (s["id"],))
    d = pg_app.get("/api/paie/cnss", params={"annee": 2026, "trimestre": 4}).json()
    assert f3(d["lignes"][0]["base_trimestre"]) == f3(float(row["brut"]) - 100)
    assert f3(d["lignes"][0]["brut_trimestre"]) == f3(row["brut"])
    # due day read from the parameter
    pg_app.sql("UPDATE salaires SET statut='BROUILLON' WHERE id=%s", (s["id"],))
    pg_app.sql("DELETE FROM salaires")
    assert set_param(pg_app, "cnss_echeance_jour", "25", date_effet="2026-12-31").status_code == 201
    try:
        d = pg_app.get("/api/paie/cnss", params={"annee": 2026, "trimestre": 4}).json()
        assert d["echeance"] == "2027-01-25"
    finally:
        cancel_param(pg_app, "cnss_echeance_jour", "2026-12-31")
    pg_app.sql("UPDATE parametres_financiers SET valeur='' WHERE cle='employeur_cnss_numero' AND NOT annule")
    d = pg_app.get("/api/paie/cnss", params={"annee": 2026, "trimestre": 4}).json()
    assert any("Paramètres financiers › Paie & CNSS" in a for a in d["alertes"]), d["alertes"]


# ── RF.3 bank of an RIB already on file ──────────────────────────────
def test_RF3_migration_backfills_bank_from_rib(pg_app):
    e = new_employee(pg_app, base=1000, rib=RIB_OK)
    pg_app.sql("UPDATE employes SET banque_id=NULL, banque=NULL WHERE id=%s", (e,))
    sql = (Path(__file__).resolve().parent.parent / "migrations" / "0038_paie_revue_finale.sql").read_text(encoding="utf-8")
    start = sql.index("UPDATE employes e SET banque_id")
    pg_app.sql(sql[start:sql.index(";", start)])
    r = pg_app.sql("SELECT e.banque, b.code_rib FROM employes e JOIN banques b ON b.id = e.banque_id WHERE e.id=%s", (e,), one=True)
    assert r and r["code_rib"] == RIB_OK[:2] and r["banque"]


# ── RF.5 working days by regime ──────────────────────────────────────
@pytest.mark.parametrize("regime,taux,expected", [("48", 100, "26.00"), ("40", 100, "21.67"), ("PARTIEL", 50, "13.00")])
def test_RF5_days_worked_follow_the_regime(pg_app, regime, taux, expected):
    extra = {"taux_temps_partiel": taux} if regime == "PARTIEL" else {}
    e = new_employee(pg_app, base=1000, regime=regime, **extra)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    from payroll.documents import temps
    t = temps(_row(pg_app, s["id"]), {"employe": {"date_embauche": "2020-01-01"}})
    assert f"{t['jours_travailles']:.2f}" == expected


# ── RF.6 Arabic wording ──────────────────────────────────────────────
def test_RF6_arabic_amount_words_and_retenue():
    from payroll import labels as LB
    from payroll.documents import montant_en_lettres_ar, nombre_en_lettres_ar
    assert LB.AR["col_retenue"] == "الاقتطاعات"
    assert montant_en_lettres_ar(1281.757) == "ألف ومائتان وواحد وثمانون دينارا وسبعمائة وسبعة وخمسون مليما"
    assert " و " not in montant_en_lettres_ar(1392.545)
    assert nombre_en_lettres_ar(21000) == "واحد وعشرون ألفا" and nombre_en_lettres_ar(3000) == "ثلاثة آلاف"
    assert nombre_en_lettres_ar(100000) == "مائة ألف" and nombre_en_lettres_ar(2000) == "ألفان"


def test_RF6_net_in_words_label_first(pg_app, monkeypatch):
    from reportlab.pdfgen import canvas as rl_canvas
    from payroll import labels as LB
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])
    seen = []
    orig = rl_canvas.Canvas.drawRightString

    def rec(self, x, y, text, *a, **k):
        seen.append(text)
        return orig(self, x, y, text, *a, **k)
    monkeypatch.setattr(rl_canvas.Canvas, "drawRightString", rec)
    assert pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche?lang=FR_AR").status_code == 200
    line = next(t for t in seen if LB.AR["net_lettres"] in t)
    assert line.startswith(LB.AR["net_lettres"] + ": ") and line.endswith("مليما")


# ── Q-DEV-14 signatory's civility ────────────────────────────────────
@pytest.mark.parametrize("civ,expected", [("Mme", "Je soussignée,"), ("M.", "Je soussigné,"), ("", "Je soussigné(e),")])
def test_QDEV14_signatory_civility(pg_app, civ, expected):
    assert set_param(pg_app, "paie_signataire_civilite", civ).status_code == 201
    try:
        e = new_employee(pg_app, base=1000)
        r = pg_app.post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": e})
        assert r.status_code == 201, r.text
        assert expected in _text(pg_app.pdf_get(f"/api/paie/attestations/{r.json()['id']}/pdf").content)
    finally:
        pg_app.sql("UPDATE parametres_financiers SET annule=TRUE WHERE cle='paie_signataire_civilite' AND NOT annule")


def test_QDEV14_civility_values(pg_app):
    assert set_param(pg_app, "paie_signataire_civilite", "Mlle").status_code == 400


# ── RF.7 bank data proposed by the review, still À CONFIRMER ─────────
def test_RF7_bank_seeds(pg_app):
    b = {r["code"]: r for r in pg_app.sql("SELECT code, code_rib, bic, a_confirmer FROM banques")}
    assert b["ALBARAKA"]["code_rib"] == "32" and b["ALBARAKA"]["bic"] == "BEITTNTT" and b["ALBARAKA"]["a_confirmer"]
    assert b["QNB"]["bic"] == "BTQITNTT" and b["QNB"]["code_rib"] == "23" and b["QNB"]["a_confirmer"]
    assert b["ABC"]["code_rib"] == "28" and b["ABC"]["bic"] == "ABCOTNTT" and b["ABC"]["a_confirmer"]
    assert not b["WIFAK"]["code_rib"]


def test_payslip_quantities_never_in_exponent_form():
    """10 overtime hours printed "1E+1" on the slip (Nombre column and year-to-date): quantities are plain French numbers."""
    from payroll.documents import fr_qty
    assert fr_qty(10) == "10"
    assert fr_qty("10.00") == "10"
    assert fr_qty("21.67") == "21,67"
    assert fr_qty("100") == "100"
    assert fr_qty(None) == "0"
