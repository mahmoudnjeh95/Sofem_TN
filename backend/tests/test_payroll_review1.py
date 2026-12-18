"""Fixes asked by the accountant's review of payroll phase 1 (docs/payroll/REVIEW_PHASE1.md) and the user's
decisions that followed (both working-time regimes, bank list, payroll set-up checklist), on a throwaway
PostgreSQL with fictitious employees only."""
import re
from datetime import date

import pytest

from paie_helpers import at_least_today, cancel_param, f3, new_employee, only_active, payer, pin_today, reset, set_param, slip, valider

pytestmark = pytest.mark.usefixtures("pg_app")

RIB_OK = "07012345678901234520"   # valid key, bank code 07
CNSS_EMPLOYEUR = "12345678-12"


@pytest.fixture(autouse=True)
def _clean(pg_app):
    reset(pg_app)
    if pg_app.sql("SELECT 1 AS x FROM parametres_financiers WHERE cle='employeur_cnss_numero' AND NOT annule"):
        pg_app.sql("UPDATE parametres_financiers SET valeur=%s WHERE cle='employeur_cnss_numero' AND NOT annule", (CNSS_EMPLOYEUR,))
    else:
        assert set_param(pg_app, "employeur_cnss_numero", CNSS_EMPLOYEUR).status_code == 201
    pin_today("2026-12-18")          # the day of the review: every date rule below is relative to it
    yield
    pin_today(None)
    reset(pg_app)


def _text(raw: bytes) -> str:
    from usertest_regressions_check import _pdf_text
    t = _pdf_text(raw)
    t = re.sub(r"\\([0-7]{3})", lambda m: bytes([int(m.group(1), 8)]).decode("cp1252", "replace"), t)
    # the text shown, line after line (a wrapped sentence reads as one)
    parts = re.findall(r"\(((?:[^()\\]|\\.)*)\) Tj", t)
    t = " ".join(parts) if parts else t
    return re.sub(r"\s+", " ", t.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\"))


def _db():
    from database import get_db
    return next(get_db())


def _banque(app):
    return app.sql("SELECT id FROM comptes_tresorerie WHERE type='BANQUE' AND actif ORDER BY id LIMIT 1", one=True)["id"]


def _e1(app, prevue="2026-12-31"):
    """Spec example E1: base 1 500, 10 h of overtime at 75 %, head of family with 2 children, 48 h, paid by transfer."""
    e = new_employee(app, base=1500, chef=True, enfants=2, rib=RIB_OK)
    return e, slip(app, e, "2026-12", prevue=prevue, hs_heures=10)


def _row(app, sid):
    return app.sql("SELECT * FROM salaires WHERE id=%s", (sid,), one=True)


# ── R1.1 transfer order checked at the execution date ───────────────
def test_R1_1_order_rejects_slip_changed_at_execution_then_recomputed(pg_app):
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])
    assert f3(_row(pg_app, s["id"])["net_a_payer"]) == "1288.158"
    b = _banque(pg_app)
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": b, "date_execution": "2027-01-05"})
    assert r.status_code == 409, r.text
    d = r.json()["detail"]
    assert d["code"] == "RECALCUL_REQUIS" and d["fiches"][0]["id"] == s["id"]
    rej = d["rejets"][0]
    assert rej["code"] == "RECALCUL_REQUIS" and "05/01/2027" in rej["motif"]
    assert [f3(x) for x in rej["ecarts"]["net_a_payer"]] == ["1288.158", "1281.757"]
    assert not pg_app.sql("SELECT 1 FROM ordres_virement", one=True)
    # "Recalculer à la date de paiement", validate, prepare again
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/recalculer", {"date_paiement": "2027-01-05"})
    assert r.status_code == 200, r.text
    valider(pg_app, s["id"])
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": b, "date_execution": "2027-01-05"})
    assert r.status_code == 201, r.text
    o = r.json()
    assert f3(o["total"]) == "1281.757" and o["rejets"] == []
    lettre = _text(pg_app.pdf_get(f"/api/paie/virements/{o['id']}/lettre.pdf").content)
    assert "mille deux cent quatre-vingt-un dinars et sept cent cinquante-sept millimes" in lettre
    assert pg_app.post(f"/api/paie/virements/{o['id']}/envoyer", {}).status_code == 200
    # the bank executes on 05/01/2027
    assert pg_app.post(f"/api/paie/virements/{o['id']}/executer", {}).status_code == 400   # not yet: today is 18/12/2026
    pin_today("2027-01-05")
    r = pg_app.post(f"/api/paie/virements/{o['id']}/executer", {})
    assert r.status_code == 200, r.text
    from routes.tva import compute
    jan = compute(_db(), 2027, 1)
    lig = lambda c: next(l["montant"] for l in jan["lignes"] if l["code"] == c)
    assert f3(lig("RS_SALAIRES")) == "174.227" and f3(lig("CSS_SALAIRES")) == "12.802"
    assert f3(lig("TFP")) == "16.262" and f3(lig("FOPROLOS")) == "16.262"


def test_R1_1_order_keeps_unchanged_slips_and_rejects_the_others(pg_app):
    _e, s = _e1(pg_app)
    e2 = new_employee(pg_app, base=1000, rib=RIB_OK)
    only_active(pg_app, e2)
    pg_app.post("/api/paie/salaires/preparer", {"periode": "2026-12", "date_paiement_prevue": "2027-01-05"})
    s2 = pg_app.sql("SELECT id FROM salaires WHERE employe_id=%s AND periode='2026-12'", (e2,), one=True)["id"]
    valider(pg_app, s["id"], s2)
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": _banque(pg_app), "date_execution": "2027-01-05"})
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["nb"] == 1 and [x["salaire_id"] for x in o["rejets"]] == [s["id"]]
    assert o["a_recalculer"][0]["id"] == s["id"]


def test_R1_1_marking_sent_rechecks(pg_app):
    _e, s = _e1(pg_app, prevue="2027-01-04")
    valider(pg_app, s["id"])
    o = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": _banque(pg_app), "date_execution": "2027-01-04"}).json()
    # a new CSS rate is entered after the order was prepared, in force on the execution date
    # (entered straight in the table: the parameter page itself refuses a value that a validated slip already
    # used — the check at "envoyé" is the last guard before the letter leaves)
    pg_app.sql("INSERT INTO parametres_financiers (cle, date_effet, valeur, source) VALUES ('css_taux', '2027-01-02', '2', 'Test')")
    try:
        r = pg_app.post(f"/api/paie/virements/{o['id']}/envoyer", {})
        assert r.status_code == 409, r.text
        assert r.json()["detail"]["code"] == "RECALCUL_REQUIS"
        assert pg_app.sql("SELECT statut FROM ordres_virement WHERE id=%s", (o["id"],), one=True)["statut"] == "PREPARE"
    finally:
        reset(pg_app)
        cancel_param(pg_app, "css_taux", "2027-01-02")


# ── R1.2 the monthly return locks by payment month ──────────────────
def test_R1_2_unpaid_slip_of_declared_month_stays_recomputable_and_payable(pg_app):
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])
    pin_today("2027-01-15")
    r = pg_app.post("/api/tva/declaration/2026-12/deposer", {"date_depot": "2027-01-15"})
    assert r.status_code == 200, r.text
    from routes.tva import compute
    dec_before = pg_app.sql("SELECT total_a_payer FROM declarations_mensuelles WHERE periode='2026-12'", one=True)
    # the dead end the accountant reproduced: paying on 25/01 asks for a recompute, which used to be refused
    pin_today("2027-01-25")
    assert payer(pg_app, s["id"], date_paiement="2027-01-25").status_code == 409
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/recalculer", {"date_paiement": "2027-01-25"})
    assert r.status_code == 200, r.text
    x = _row(pg_app, s["id"])
    assert f3(x["css"]) == "12.802" and f3(x["net_a_payer"]) == "1281.757" and f3(x["irpp"]) == "174.227"
    valider(pg_app, s["id"])
    assert payer(pg_app, s["id"], date_paiement="2027-01-25").status_code == 200
    jan = compute(_db(), 2027, 1)
    lig = lambda c: next(l["montant"] for l in jan["lignes"] if l["code"] == c)
    assert f3(lig("RS_SALAIRES")) == "174.227" and f3(lig("CSS_SALAIRES")) == "12.802"
    assert f3(lig("TFP")) == "16.262" and f3(lig("FOPROLOS")) == "16.262"
    assert pg_app.sql("SELECT total_a_payer FROM declarations_mensuelles WHERE periode='2026-12'", one=True) == dec_before


def test_R1_2_paid_slip_and_payment_dates_in_declared_month_are_locked(pg_app):
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])
    pin_today("2026-12-31")
    assert payer(pg_app, s["id"], date_paiement="2026-12-31").status_code == 200
    e2 = new_employee(pg_app, base=1000)
    s2 = slip(pg_app, e2, "2026-12", prevue="2027-01-10")
    pin_today("2027-01-15")
    assert pg_app.post("/api/tva/declaration/2026-12/deposer", {"date_depot": "2027-01-15"}).status_code == 200
    # (a) the slip PAID in December is locked
    r = pg_app.post(f"/api/paie/salaires/{s['id']}/annuler", {"motif": "Erreur de saisie"})
    assert r.status_code == 409 and "régularisation" in r.text
    # a late-hire draft of December created after the filing is accepted, and payable in January
    valider(pg_app, s2["id"])
    # (b) no new payment dated in December
    r = payer(pg_app, s2["id"], date_paiement="2026-12-30")
    assert r.status_code == 409 and "Mois déclaré" in r.text
    assert payer(pg_app, s2["id"], date_paiement="2027-01-10").status_code == 200


def test_R1_2_cnss_quarter_still_locks_the_period(pg_app):
    _e, s = _e1(pg_app)
    pg_app.sql("INSERT INTO declarations_cnss (annee, trimestre, statut) VALUES (2026, 4, 'DEPOSEE')")
    r = pg_app.post("/api/paie/salaires/valider", {"ids": [s["id"]]})
    assert r.status_code == 409 and "Trimestre CNSS" in r.text


# ── R1.3 livre archived at the filing, dated with the filing date ────
def test_R1_3_livre_archived_at_filing_when_month_is_closed(pg_app):
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])
    pin_today("2026-12-31")
    assert payer(pg_app, s["id"], date_paiement="2026-12-31").status_code == 200
    pin_today("2027-01-20")
    assert pg_app.post("/api/tva/declaration/2026-12/deposer", {"date_depot": "2027-01-15"}).status_code == 200
    row = pg_app.sql("SELECT arrete_date, evenement FROM documents_paie WHERE type='LIVRE_PAIE' AND periode='2026-12'", one=True)
    assert row and str(row["arrete_date"]) == "2027-01-15" and row["evenement"] == "DECLARATION"
    txt = _text(pg_app.pdf_get("/api/paie/livre?periode=2026-12").content)
    assert "Livre arrêté le 15/01/2027" in txt
    # undoing the filing drops the copy archived by it
    assert pg_app.post("/api/tva/declaration/2026-12/annuler-depot", {"motif": "Dépôt rectificatif"}).status_code == 200
    assert not pg_app.sql("SELECT 1 FROM documents_paie WHERE type='LIVRE_PAIE' AND periode='2026-12'", one=True)


def test_R1_3_open_slip_waits_for_the_cnss_quarter(pg_app):
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])                     # validated, unpaid at the filing
    pin_today("2027-01-15")
    assert pg_app.post("/api/tva/declaration/2026-12/deposer", {"date_depot": "2027-01-15"}).status_code == 200
    assert not pg_app.sql("SELECT 1 FROM documents_paie WHERE type='LIVRE_PAIE' AND periode='2026-12'", one=True)
    assert "Livre arrêté" not in _text(pg_app.pdf_get("/api/paie/livre?periode=2026-12").content)
    from routes.paie_documents import archive_livres_trimestre
    assert archive_livres_trimestre(_db(), 2026, 4, date(2027, 1, 28)) == ["2026-12"]
    txt = _text(pg_app.pdf_get("/api/paie/livre?periode=2026-12").content)
    assert "Livre arrêté le 28/01/2027" in txt


# ── R1.4 état mensuel: tax lines by payment month ───────────────────
def test_R1_4_recap_splits_taxes_by_payment_month(pg_app):
    e1 = new_employee(pg_app, base=2000)
    e2 = new_employee(pg_app, base=1000)
    e3 = new_employee(pg_app, base=1200)
    only_active(pg_app, e1, e2, e3)
    pg_app.post("/api/paie/salaires/preparer", {"periode": "2026-11", "date_paiement_prevue": "2026-11-30"})
    ids = {e: pg_app.sql("SELECT id FROM salaires WHERE employe_id=%s AND periode='2026-11'", (e,), one=True)["id"] for e in (e1, e2, e3)}
    valider(pg_app, ids[e1], ids[e3])
    pin_today("2026-11-30")
    assert payer(pg_app, ids[e1], date_paiement="2026-11-30").status_code == 200
    pin_today("2026-12-18")
    r = pg_app.get("/api/paie/recap?periode=2026-11&format=json").json()
    ap = {x["libelle"]: x for x in r["a_payer"]}
    nov, dec = "paiements de 11/2026", "paiements de 12/2026"
    paid, rest = _row(pg_app, ids[e1]), [_row(pg_app, ids[e]) for e in (e2, e3)]
    assert ap[f"IRPP à retenir — {nov}"]["echeance"] == "2026-12-20"
    assert f3(ap[f"IRPP à retenir — {nov}"]["montant"]) == f3(paid["irpp"])
    assert ap[f"CSS à retenir — {dec}"]["echeance"] == "2027-01-20"
    assert f3(ap[f"IRPP à retenir — {dec}"]["montant"]) == f3(sum(float(x["irpp"]) for x in rest))
    assert f3(ap[f"TFP — {dec}"]["montant"]) == f3(sum(float(x["tfp"]) for x in rest))
    assert r["brouillons"] == 1
    assert "Provisoire — contient 1 brouillon(s)" in _text(pg_app.pdf_get("/api/paie/recap?periode=2026-11").content)


# ── R1.5 dates against today ────────────────────────────────────────
def test_R1_5_dates_against_today(pg_app):
    _e, s = _e1(pg_app, prevue="2026-12-15")
    valider(pg_app, s["id"])
    b = _banque(pg_app)
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": b, "date_execution": "2026-12-17"})
    assert r.status_code == 400 and "passée" in r.text
    r = pg_app.post("/api/paie/salaires/payer", {"ids": [s["id"]], "date_paiement": "2026-12-19"})
    assert r.status_code == 400 and "après aujourd'hui" in r.text
    pg_app.sql("UPDATE salaires SET valide_le='2026-12-16' WHERE id=%s", (s["id"],))
    r = pg_app.post("/api/paie/salaires/payer", {"ids": [s["id"]], "date_paiement": "2026-12-15"})
    assert r.status_code == 200, r.text
    assert any("validation" in a for a in r.json()["alertes"])


# ── R1.6 job-loss cumul printed on its own ──────────────────────────
def test_R1_6_payslip_cumul_splits_job_loss(pg_app):
    e = new_employee(pg_app, base=1500)
    s1 = slip(pg_app, e, "2026-11", prevue="2026-11-30")
    valider(pg_app, s1["id"])
    s2 = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s2["id"])
    txt = _text(pg_app.pdf_get(f"/api/paie/salaires/{s2['id']}/fiche").content)
    assert "Perte d'emploi" in txt and "CNSS y c. perte" not in txt


# ── R1.7 attestation wording ────────────────────────────────────────
@pytest.mark.parametrize("sexe,piece,expected,absent", [
    ("F", "PASSEPORT", ["titulaire du passeport n°", "immatriculée", "est employée", "l'intéressée"], ["(e) à la CNSS", "de la Passeport"]),
    ("M", "CIN", ["titulaire de la CIN n°", "immatriculé à", "est employé au", "l'intéressé pour"], ["employé(e)"]),
    ("", "CARTE_SEJOUR", ["titulaire de la carte de séjour n°", "immatriculé(e)", "employé(e)"], []),
])
def test_R1_7_attestation_agreement_and_article(pg_app, sexe, piece, expected, absent):
    pg_app.sql("UPDATE employes SET numero_piece=NULL, cin=NULL WHERE numero_piece IN ('87654321','RV700001','RV700002')")
    extra = {"type_piece": piece, "numero_piece": {"CIN": "87654321", "PASSEPORT": "RV700001"}.get(piece, "RV700002")}
    if sexe:
        extra["sexe"] = sexe
    e = new_employee(pg_app, base=1000, **extra)
    r = pg_app.post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": e})
    assert r.status_code == 201, r.text
    txt = _text(pg_app.pdf_get(f"/api/paie/attestations/{r.json()['id']}/pdf").content)
    for x in expected:
        assert x in txt, (x, txt[txt.find("soussign"):txt.find("soussign")+600])
    for x in absent:
        assert x not in txt, x


# ── R1.8 livre subtitle / Q-DEV-11 two bands ────────────────────────
def test_R1_8_and_QDEV11_livre_subtitle_and_bands(pg_app):
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])
    raw = pg_app.pdf_get("/api/paie/livre?periode=2026-12").content
    txt = _text(raw)
    assert "Période du 01/12/2026 au 31/12/2026 — 1 bulletin(s) validé(s) ou payé(s)" in txt
    assert txt.index("Partie salarié") < txt.index("Partie employeur")
    assert "Page 1 / 2" in txt and "Page 2 / 2" in txt
    from usertest_regressions_check import _pdf_text
    sizes = [float(x) for x in re.findall(r"/F\d+ ([\d.]+) Tf", _pdf_text(raw))]
    assert sizes and min(sizes) >= 6.0, min(sizes)
    xl = pg_app.pdf_get("/api/paie/livre?periode=2026-12&format=csv").content.decode("utf-8-sig").splitlines()
    assert "Net" in xl[0] and "Coût total" in xl[0]           # one complete sheet


# ── R1.9 Arabic ─────────────────────────────────────────────────────
def test_R1_9_arabic_labels():
    from payroll import labels as LB
    for k in ("titre", "jours_travailles", "jours_payes", "heures_normales", "heures_absence", "net_lettres", "l_BASE", "l_HS",
              "l_IRPP", "l_CSS"):
        assert LB.AR.get(k), k
    assert LB.AR["matricule"] == "الرقم الداخلي" and LB.AR["piece"] == "وثيقة الهوية"
    assert LB.AR["patronal"] == "الأعباء الاجتماعية المحمولة على المؤجر"
    from payroll.documents import montant_en_lettres_ar
    assert "دينار" in montant_en_lettres_ar(1281.757) and "مليم" in montant_en_lettres_ar(1281.757)


def test_R1_9_fr_ar_payslip_prints(pg_app):
    _e, s = _e1(pg_app)
    valider(pg_app, s["id"])
    r = pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche?lang=FR_AR")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")


# ── Q-DEV-8 / Q-DEV-9 ───────────────────────────────────────────────
def test_QDEV8_paid_slip_keeps_printed_cumuls(pg_app):
    e = new_employee(pg_app, base=1500)
    s1 = slip(pg_app, e, "2026-10", prevue="2026-10-31")
    valider(pg_app, s1["id"])
    s2 = slip(pg_app, e, "2026-11", prevue="2026-11-30")
    valider(pg_app, s2["id"])
    pin_today("2026-11-30")
    assert payer(pg_app, s2["id"], date_paiement="2026-11-30").status_code == 200
    s3 = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s3["id"])
    before2, before3 = _row(pg_app, s2["id"])["cumuls"], _row(pg_app, s3["id"])["cumuls"]
    r = pg_app.post(f"/api/paie/salaires/{s1['id']}/annuler", {"motif": "Erreur de période"})
    assert r.status_code == 200, r.text
    assert _row(pg_app, s2["id"])["cumuls"] == before2           # PAYE: as printed
    assert _row(pg_app, s3["id"])["cumuls"] != before3           # VALIDE unpaid: refreshed
    assert pg_app.sql("SELECT 1 FROM audit_log WHERE action_type='CUMULS_RECALCULES'", one=True)


def test_QDEV9_legacy_slip_reprint(pg_app):
    e = new_employee(pg_app, base=1500, categorie="CAT-FICTIVE")
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    pg_app.sql("UPDATE salaires SET snapshot=NULL WHERE id=%s", (s["id"],))
    txt = _text(pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche").content)
    assert "Duplicata" in txt and "CAT-FICTIVE" not in txt


# ── Q-DEV-5 / user decision 1: both regimes; SMIG of the year missing ─
def test_regimes_40_and_48_in_the_same_month(pg_app):
    e48 = new_employee(pg_app, base=1000, regime="48")
    e40 = new_employee(pg_app, base=1000, regime="40")
    only_active(pg_app, e48, e40)
    pg_app.post("/api/paie/salaires/preparer", {"periode": "2026-12", "date_paiement_prevue": "2026-12-31"})
    s48 = pg_app.sql("SELECT * FROM salaires WHERE employe_id=%s AND periode='2026-12'", (e48,), one=True)
    s40 = pg_app.sql("SELECT * FROM salaires WHERE employe_id=%s AND periode='2026-12'", (e40,), one=True)
    assert s48["regime_horaire"] == "48" and s40["regime_horaire"] == "40"
    # hourly rate = base / monthly hours of the regime (208 h and 173.333 h)
    assert f3(s48["taux_horaire"]) == f3(1000 / 208) and f3(s40["taux_horaire"]) == f3(1000 / 173.333)
    r = pg_app.put(f"/api/paie/salaires/{s40['id']}", {"hs_heures": 4})
    assert r.status_code == 200, r.text
    r = pg_app.put(f"/api/paie/salaires/{s48['id']}", {"hs_heures": 4})
    assert r.status_code == 200, r.text
    a, b = _row(pg_app, s48["id"]), _row(pg_app, s40["id"])
    assert D_(a["heures_sup"]) != D_(b["heures_sup"])


def D_(v):
    from decimal import Decimal
    return Decimal(str(v))


def test_smig_of_the_year_missing_warning(pg_app):
    new_employee(pg_app, base=1000, regime="40")
    pin_today("2026-12-18")
    assert not pg_app.get("/api/paie/configuration").json()["smig_manquants"]
    pin_today("2027-01-02")
    w = pg_app.get("/api/paie/configuration").json()["smig_manquants"]
    assert {x["cle"] for x in w} >= {"smig_mensuel_40"} and "SMIG 40 h 2027 non saisi" in w[0]["message"]
    assert all(x["regime"] == "40" for x in w)   # the 48-hour 2027 value is seeded


# ── user decision 2: bank list ──────────────────────────────────────
def test_banks_list_and_rib_check(pg_app):
    j = pg_app.get("/api/parametres-financiers/banques").json()
    codes = {b["code"]: b for b in j["banques"]}
    assert {"BIAT", "STB", "BNA", "AMEN", "POSTE", "TSB", "BTL"} <= set(codes)
    assert codes["AMEN"]["code_rib"] == "07" and codes["AMEN"]["a_confirmer"]
    assert any(f["code"] == "GENERIC_CSV" and "contrôle" in f["libelle"] for f in j["formats"])
    assert pg_app.post("/api/parametres-financiers/banques", {"code": "TSTBK", "nom": "Banque fictive"}, role="MANAGER").status_code == 403
    r = pg_app.post("/api/parametres-financiers/banques", {"code": "TSTBK", "nom": "Banque fictive", "code_rib": "99", "bic": "TSTBTNTT"}, role="FINANCE")
    assert r.status_code == 201, r.text
    bid = r.json()["id"]
    assert pg_app.post("/api/parametres-financiers/banques", {"code": "TSTBK", "nom": "Doublon"}).status_code == 409
    assert pg_app.put(f"/api/parametres-financiers/banques/{bid}", {"code": "TSTBK", "nom": "Banque fictive", "code_rib": "9"}).status_code == 400
    # employee: the bank chosen in the list; a RIB of another bank is flagged
    r = pg_app.post("/api/paie/employes", {"nom": "FICTIVE", "salaire_base": 1000, "banque_id": bid, "rib": RIB_OK})
    assert r.status_code in (200, 201), r.text
    assert any("RIB commence par 07" in w for w in r.json().get("warnings", []))
    row = pg_app.sql("SELECT banque, banque_id FROM employes WHERE id=%s", (r.json()["id"],), one=True)
    assert row["banque"] == "Banque fictive" and row["banque_id"] == bid
    r = pg_app.post("/api/paie/employes", {"nom": "FICTIVE2", "salaire_base": 1000, "banque_id": codes["AMEN"]["id"], "rib": RIB_OK})
    assert not any("RIB commence" in w for w in r.json().get("warnings", []))
    pg_app.sql("DELETE FROM employes WHERE banque_id=%s", (bid,))
    pg_app.sql("DELETE FROM banques WHERE id=%s", (bid,))


# ── user decision 3: payroll set-up checklist ───────────────────────
def test_configuration_checklist(pg_app):
    c = pg_app.get("/api/paie/configuration").json()
    codes = {i["code"]: i for i in c["items"]}
    for k in ("cnss_employeur", "code_exploitation", "convention", "signataire_attestations", "signataires_virement",
              "lieu_edition", "compte_virement", "a_confirmer", "regime_employes", "banque_employes"):
        assert k in codes, k
    assert codes["code_exploitation"]["lien"].startswith("/finance/parameters?tab=paie_cnss&cle=employeur_cnss_code_exploitation")
    assert pg_app.get("/api/paie/configuration", role="FINANCE").status_code == 200
