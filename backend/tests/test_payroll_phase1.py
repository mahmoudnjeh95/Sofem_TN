"""Payroll phase 1 (docs/payroll/ACCOUNTANT_SPEC.md P1.1-P1.8) on a throwaway PostgreSQL.

Every acceptance example of the spec is a test here (T-P1.x-y); fictitious employees only.
"""
import io
import re
import zipfile
from datetime import date
from decimal import Decimal

import pytest

from paie_helpers import at_least_today, f3, new_employee, only_active, payer, reset, set_param, slip, valider

pytestmark = pytest.mark.usefixtures("pg_app")

CNSS_EMPLOYEUR = "12345678-12"


def _set_cnss(app, value):
    if app.sql("SELECT 1 AS x FROM parametres_financiers WHERE cle='employeur_cnss_numero' AND NOT annule"):
        app.sql("UPDATE parametres_financiers SET valeur=%s WHERE cle='employeur_cnss_numero' AND NOT annule", (value,))
    else:
        assert set_param(app, "employeur_cnss_numero", value).status_code == 201


@pytest.fixture(autouse=True)
def _clean(pg_app):
    reset(pg_app)
    _set_cnss(pg_app, CNSS_EMPLOYEUR)
    yield
    reset(pg_app)


def _text(raw: bytes) -> str:
    """Text of a ReportLab PDF with the octal escapes of accented characters decoded (cp1252)."""
    from usertest_regressions_check import _pdf_text
    t = _pdf_text(raw)
    t = re.sub(r"\\([0-7]{3})", lambda m: bytes([int(m.group(1), 8)]).decode("cp1252", "replace"), t)
    return t.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")


def _pages(raw: bytes) -> int:
    return len(re.findall(rb"/Type /Page[^s]", raw))


def _pay_at(app, sid, d):
    r = payer(app, sid, date_paiement=d, mode_paiement="VIREMENT")
    assert r.status_code == 200, r.text


# ── P1.1 employee master data ────────────────────────────────────────
def test_T_P1_1_1_identity_document(pg_app):
    r = pg_app.post("/api/paie/employes", {"nom": "FICTIF", "salaire_base": 1000, "type_piece": "CIN", "numero_piece": "1234567"})
    assert r.status_code == 400
    r = pg_app.post("/api/paie/employes", {"nom": "FICTIF", "salaire_base": 1000, "type_piece": "PASSEPORT", "numero_piece": "AB123456"})
    assert r.status_code in (200, 201), r.text
    row = pg_app.sql("SELECT type_piece, numero_piece, cin FROM employes WHERE id=%s", (r.json()["id"],), one=True)
    assert row["type_piece"] == "PASSEPORT" and row["numero_piece"] == "AB123456" and row["cin"] is None


def test_T_P1_1_2_children_counted_on_reference_date(pg_app):
    kids = [{"prenom": "Aya", "date_naissance": "2015-03-01"},
            {"prenom": "Sami", "date_naissance": "2003-05-01", "date_fin_charge": "2026-06-30"},   # out of charge in 2026
            {"prenom": "Lina", "date_naissance": "2018-01-01", "a_charge": False}]
    e = new_employee(pg_app, base=1500, chef=True, enfants=0)
    r = pg_app.put(f"/api/paie/employes/{e}", {"nom": "TESTEUR", "salaire_base": 1500, "chef_famille": True,
                                                "date_embauche": "2020-01-01", "enfants": kids})
    assert r.status_code == 200, r.text
    assert pg_app.sql("SELECT nb_enfants FROM employes WHERE id=%s", (e,), one=True)["nb_enfants"] == 1
    # 2026 slip: on 1 January 2026 Sami was still in charge → 2; 2027 slip: only Aya → 1
    s26 = slip(pg_app, e, "2026-11", prevue="2026-11-30")
    s27 = slip(pg_app, e, "2027-01", prevue="2027-01-31")
    n = lambda sid: int(pg_app.sql("SELECT parametres->>'nb_enfants' AS n FROM salaires WHERE id=%s", (sid,), one=True)["n"])
    assert n(s26["id"]) == 2
    assert n(s27["id"]) == 1


# ── P1.2 employer CNSS number required ───────────────────────────────
def test_P1_2_validated_slip_needs_employer_cnss(pg_app):
    e = new_employee(pg_app, base=1500)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    pg_app.sql("UPDATE salaires SET snapshot = jsonb_set(snapshot, '{employeur,cnss_numero}', '\"\"') WHERE id=%s", (s["id"],))
    _set_cnss(pg_app, "")
    r = pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche")
    assert r.status_code == 409 and "CNSS" in r.text
    r = pg_app.post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": e})
    assert r.status_code == 409
    _set_cnss(pg_app, CNSS_EMPLOYEUR)
    assert pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche").status_code == 200


# ── P1.3 payslip v2 ──────────────────────────────────────────────────
def test_T_P1_3_1_cumuls(pg_app):
    e = new_employee(pg_app, base=1000)
    ids = []
    for per, primes, irpp in (("2026-01", 0, 40), ("2026-02", 100, 50), ("2026-03", 0, 40)):
        s = slip(pg_app, e, per, prevue=f"{per}-28", primes=primes, irpp=irpp, irpp_manuel=True)
        assert f3(s["brut"]) == f3(1000 + primes) and f3(s["irpp"]) == f3(irpp)
        ids.append(s["id"])
    valider(pg_app, *ids)
    c = pg_app.sql("SELECT cumuls FROM salaires WHERE id=%s", (ids[2],), one=True)["cumuls"]
    assert f3(c["brut"]) == "3100.000" and f3(c["irpp"]) == "130.000"
    r = pg_app.post(f"/api/paie/salaires/{ids[1]}/annuler", {"motif": "Erreur de saisie"})
    assert r.status_code == 200, r.text
    c = pg_app.sql("SELECT cumuls FROM salaires WHERE id=%s", (ids[2],), one=True)["cumuls"]
    assert f3(c["brut"]) == "2000.000" and f3(c["irpp"]) == "80.000"
    txt = _text(pg_app.pdf_get(f"/api/paie/salaires/{ids[2]}/fiche").content)
    assert "2 000,000" in txt and "80,000" in txt


def test_T_P1_3_2_mandatory_mentions(pg_app):
    from payroll.labels import L, MENTIONS
    e = new_employee(pg_app, base=1500, cin="01234567", cnss="1234567890", rib="07012345678901234567", categorie="B",
                     echelon="3", poste="Soudeur", type_contrat="CDI")
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    raw = pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche").content
    txt = _text(raw)
    missing = [(item, L[k]) for item, keys in MENTIONS.items() for k in keys if L[k] not in txt]
    assert not missing, missing
    assert CNSS_EMPLOYEUR in txt and "NET À PAYER" in txt and "en lettres" in txt
    assert "SAL-2026-12-" in txt and _pages(raw) == 1
    # bilingual variant renders too
    assert pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche?lang=FR_AR").status_code == 200
    assert pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche?lang=XX").status_code == 400


def test_T_P1_3_3_rib_masked(pg_app):
    e = new_employee(pg_app, base=1500, rib="07012345678901234567")
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    txt = _text(pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche").content)
    assert "**** **** **** **** 4567" in txt and "07012345678901234567" not in txt


def test_P1_3_snapshot_frozen(pg_app):
    """D3: editing the employee after validation does not change the printed slip."""
    e = new_employee(pg_app, base=1500, poste="Soudeur", categorie="B")
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    r = pg_app.put(f"/api/paie/employes/{e}", {"nom": "RENOMME", "salaire_base": 1500, "poste": "Chef d'atelier",
                                                "date_embauche": "2020-01-01", "categorie": "A"})
    assert r.status_code == 200, r.text
    txt = _text(pg_app.pdf_get(f"/api/paie/salaires/{s['id']}/fiche").content)
    assert "Soudeur" in txt and "Chef d'atelier" not in txt and "RENOMME" not in txt


# ── P1.4 bulk print ──────────────────────────────────────────────────
def test_T_P1_4_1_bulk_three_pages(pg_app):
    es = [new_employee(pg_app, base=1000 + 100 * i) for i in range(3)]
    only_active(pg_app, *es)
    assert pg_app.post("/api/paie/salaires/preparer", {"periode": "2026-12", "date_paiement_prevue": "2026-12-31"}).status_code == 200
    ids = [r["id"] for r in pg_app.sql("SELECT id FROM salaires WHERE periode='2026-12' AND statut <> 'ANNULE'")]
    assert len(ids) == 3
    # drafts need brouillons=1
    assert pg_app.pdf_get("/api/paie/salaires/fiches.pdf?periode=2026-12&statut=BROUILLON").status_code == 400
    r = pg_app.pdf_get("/api/paie/salaires/fiches.pdf?periode=2026-12&brouillons=1")
    assert r.status_code == 200 and _pages(r.content) == 3
    valider(pg_app, *ids)
    r = pg_app.pdf_get("/api/paie/salaires/fiches.pdf?periode=2026-12&ordre=nom")
    assert r.status_code == 200 and _pages(r.content) == 3
    assert b"/Outlines" in r.content
    z = pg_app.pdf_get("/api/paie/salaires/fiches.zip?periode=2026-12")
    assert z.status_code == 200
    names = zipfile.ZipFile(io.BytesIO(z.content)).namelist()
    assert len(names) == 3 and all(re.fullmatch(r"SAL-2026-12-[A-Za-z0-9-]+_[A-Za-z0-9_]+\.pdf", n) for n in names)
    assert pg_app.sql("SELECT COUNT(*) AS n FROM journal_activite WHERE action='PAIE_IMPRESSION'", one=True)["n"] >= 2 \
        if pg_app.sql("SELECT to_regclass('journal_activite') AS t", one=True)["t"] else True


def test_T_P1_4_2_ids_of_other_period_ignored(pg_app):
    e1, e2 = new_employee(pg_app, base=1000), new_employee(pg_app, base=1200)
    s_nov = slip(pg_app, e1, "2026-11", prevue="2026-11-30")
    s_dec = slip(pg_app, e2, "2026-12", prevue="2026-12-31")
    valider(pg_app, s_nov["id"], s_dec["id"])
    r = pg_app.pdf_get(f"/api/paie/salaires/fiches.pdf?periode=2026-12&ids={s_nov['id']},{s_dec['id']}")
    assert r.status_code == 200 and _pages(r.content) == 1
    r = pg_app.pdf_get(f"/api/paie/salaires/fiches.pdf?periode=2026-12&ids={s_nov['id']}")
    assert r.status_code == 404


def test_P1_4_limit_setting(pg_app):
    e1, e2 = new_employee(pg_app, base=1000), new_employee(pg_app, base=1200)
    only_active(pg_app, e1, e2)
    pg_app.post("/api/paie/salaires/preparer", {"periode": "2026-12", "date_paiement_prevue": "2026-12-31"})
    old = pg_app.sql("SELECT valeur FROM parametres_financiers WHERE cle='paie_impression_max_fiches' AND NOT annule", one=True)
    try:
        if old:
            pg_app.sql("UPDATE parametres_financiers SET valeur='1' WHERE cle='paie_impression_max_fiches' AND NOT annule")
        else:
            assert set_param(pg_app, "paie_impression_max_fiches", "1").status_code == 201
        r = pg_app.pdf_get("/api/paie/salaires/fiches.pdf?periode=2026-12&brouillons=1")
        assert r.status_code == 400 and "paie_impression_max_fiches" in r.text
    finally:
        pg_app.sql("UPDATE parametres_financiers SET valeur=%s WHERE cle='paie_impression_max_fiches' AND NOT annule",
                   ((old or {}).get("valeur") or "500",))


# ── P1.5 livre de paie ───────────────────────────────────────────────
def _month(app, *bases, periode="2026-12"):
    es = [new_employee(app, base=b) for b in bases]
    only_active(app, *es)
    r = app.post("/api/paie/salaires/preparer", {"periode": periode, "date_paiement_prevue": f"{periode}-28"})
    assert r.status_code == 200, r.text
    ids = [x["id"] for x in app.sql("SELECT id FROM salaires WHERE periode=%s AND statut <> 'ANNULE'", (periode,))]
    valider(app, *ids)
    return es, ids


def test_T_P1_5_1_livre_totals_equal_list(pg_app):
    _month(pg_app, 1000, 1500, 2300)
    liv = pg_app.get("/api/paie/livre?periode=2026-12&format=json").json()
    tot = pg_app.get("/api/paie/salaires?periode=2026-12").json()["totaux"]
    t = liv["totaux"]
    for k in ("brut", "cnss_salarie", "irpp", "css", "net_a_payer", "cnss_patronal", "accident_travail", "tfp", "foprolos", "cout_total"):
        assert f3(t[k]) == f3(tot[k]), k
    assert len(liv["lignes"]) == 3
    for fmt, ctype in (("pdf", "application/pdf"), ("xlsx", "spreadsheetml"), ("csv", "text/csv")):
        r = pg_app.pdf_get(f"/api/paie/livre?periode=2026-12&format={fmt}")
        assert r.status_code == 200 and ctype in r.headers["content-type"], fmt
    csv = pg_app.pdf_get("/api/paie/livre?periode=2026-12&format=csv").content
    assert csv.startswith(b"\xef\xbb\xbf") and b";" in csv and b"," in csv
    xl = zipfile.ZipFile(io.BytesIO(pg_app.pdf_get("/api/paie/livre?periode=2026-12&format=xlsx").content))
    assert "xl/workbook.xml" in xl.namelist()
    txt = _text(pg_app.pdf_get("/api/paie/livre?periode=2026-12").content)
    assert "LIVRE DE PAIE" in txt and CNSS_EMPLOYEUR in txt and "Page 1 / 2" in txt and "Page 2 / 2" in txt and "TOTAL" in txt
    assert "Partie salarié" in txt and "Partie employeur" in txt
    annual = pg_app.get("/api/paie/livre?annee=2026&format=json").json()
    assert len(annual["lignes"]) == 3 and f3(annual["totaux"]["m12"]) == f3(tot["brut"])


def test_T_P1_5_2_livre_equals_payroll_journal(pg_app):
    _month(pg_app, 1000, 1800)
    t = pg_app.get("/api/paie/livre?periode=2026-12&format=json").json()["totaux"]
    from database import get_db
    from routes.comptabilite import generer
    db = next(get_db())
    lines = [l for x in generer(db, date(2026, 12, 1), date(2026, 12, 31), sync=False) if x.get("journal") == "PA" for l in x["lignes"]]
    s = lambda c, side: sum((Decimal(str(l[side])) for l in lines if l["compte"] == c), Decimal(0))
    assert f3(s("640", "debit")) == f3(t["brut"])
    assert f3(s("453", "credit")) == f3(Decimal(str(t["cnss_salarie"])) + Decimal(str(t["cnss_patronal"])) + Decimal(str(t["accident_travail"])))
    assert f3(s("4353", "credit")) == f3(Decimal(str(t["irpp"])) + Decimal(str(t["css"])))


def test_P1_5_long_register_carries_totals(pg_app):
    _month(pg_app, *[1000 + 10 * i for i in range(40)])
    raw = pg_app.pdf_get("/api/paie/livre?periode=2026-12").content
    txt = _text(raw)
    assert _pages(raw) >= 2 and "À reporter" in txt and "Report" in txt and f"Page 1 / {_pages(raw)}" in txt


def test_P1_5_download_never_archives(pg_app):
    """Review R1.3: the livre is archived at the filing (see test_payroll_review1), never at a download."""
    _month(pg_app, 1000)
    pg_app.sql("INSERT INTO declarations_mensuelles (periode) VALUES ('2026-12')")
    a = pg_app.pdf_get("/api/paie/livre?periode=2026-12")
    assert a.status_code == 200 and "Livre arrêté le" not in _text(a.content)
    assert not pg_app.sql("SELECT 1 FROM documents_paie WHERE type='LIVRE_PAIE' AND periode='2026-12'", one=True)


# ── P1.6 salary transfer order ───────────────────────────────────────
RIB1 = "07012345678901234520"   # valid key
RIB2 = "08012345678901234599"


def _three_slips(app):
    e1 = new_employee(app, base=1000, rib=RIB1)
    e2 = new_employee(app, base=1000, rib=RIB2)
    e3 = new_employee(app, base=1000, mode_paiement="ESPECES")
    only_active(app, e1, e2, e3)
    app.post("/api/paie/salaires/preparer", {"periode": "2026-12", "date_paiement_prevue": "2026-12-31"})
    ids = {}
    for e, net in ((e1, "1288.158"), (e2, "950.000"), (e3, "700.000")):
        sid = app.sql("SELECT id FROM salaires WHERE employe_id=%s AND periode='2026-12' AND statut <> 'ANNULE'", (e,), one=True)["id"]
        app.sql("UPDATE salaires SET net_a_payer=%s WHERE id=%s", (net, sid))
        ids[e] = sid
    valider(app, *ids.values())
    for e, net in ((e1, "1288.158"), (e2, "950.000"), (e3, "700.000")):
        app.sql("UPDATE salaires SET net_a_payer=%s WHERE id=%s", (net, ids[e]))
    return ids, (e1, e2, e3)


def _banque(app):
    return app.sql("SELECT id FROM comptes_tresorerie WHERE type='BANQUE' AND actif ORDER BY id LIMIT 1", one=True)["id"]


def test_T_P1_6_1_order_total_and_words(pg_app):
    ids, (e1, e2, e3) = _three_slips(pg_app)
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": _banque(pg_app), "date_execution": "2026-12-31"})
    assert r.status_code == 201, r.text
    o = r.json()
    assert f3(o["total"]) == "2238.158" and o["nb"] == 2
    assert re.fullmatch(r"OV-2026-\d{4}", o["numero"])
    assert any("clé du RIB" in a for a in o["alertes"])          # RIB2 key mismatch → warning only
    d = pg_app.get(f"/api/paie/virements/{o['id']}").json()
    assert d["total_lettres"] == "deux mille deux cent trente-huit dinars et cent cinquante-huit millimes"
    txt = _text(pg_app.pdf_get(f"/api/paie/virements/{o['id']}/lettre.pdf").content)
    assert "deux mille deux cent trente-huit dinars et cent cinquante-huit millimes" in txt
    assert RIB1 in txt and "2 238,158" in txt and "Veuillez virer" in txt
    f = pg_app.pdf_get(f"/api/paie/virements/{o['id']}/fichier")
    body = f.content.decode("utf-8").splitlines()
    assert body[0] == "nom;rib;montant;libelle" and len(body) == 3 and body[1].split(";")[2] == "1288,158"


def test_T_P1_6_2_slip_in_order_excluded(pg_app):
    ids, (e1, e2, e3) = _three_slips(pg_app)
    b = _banque(pg_app)
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "ids": [ids[e1]], "compte_id": b, "date_execution": "2026-12-31"})
    assert r.status_code == 201 and r.json()["nb"] == 1
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": b, "date_execution": "2026-12-31"})
    assert r.status_code == 201 and r.json()["nb"] == 1 and f3(r.json()["total"]) == "950.000"
    assert pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": b, "date_execution": "2026-12-31"}).status_code == 409
    # a slip in an order is paid only by that order
    assert payer(pg_app, ids[e1], date_paiement="2026-12-31", mode_paiement="VIREMENT", compte_id=b).status_code == 409


def test_T_P1_6_3_execute_pays_slips(pg_app):
    ids, (e1, e2, e3) = _three_slips(pg_app)
    o = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": _banque(pg_app), "date_execution": "2026-12-31"}).json()
    assert pg_app.post(f"/api/paie/virements/{o['id']}/envoyer").status_code == 200
    at_least_today("2026-12-31")
    r = pg_app.post(f"/api/paie/virements/{o['id']}/executer", {})
    assert r.status_code == 200, r.text
    rows = pg_app.sql("SELECT statut, date_paiement, reference FROM salaires WHERE id = ANY(%s)", ([ids[e1], ids[e2]],))
    assert all(x["statut"] == "PAYE" and str(x["date_paiement"]) == "2026-12-31" and x["reference"] == o["numero"] for x in rows)
    assert pg_app.sql("SELECT statut FROM salaires WHERE id=%s", (ids[e3],), one=True)["statut"] == "VALIDE"
    assert pg_app.sql("SELECT statut FROM ordres_virement WHERE id=%s", (o["id"],), one=True)["statut"] == "EXECUTE"
    assert pg_app.post(f"/api/paie/virements/{o['id']}/annuler", {"motif": "trop tard"}).status_code == 409


def test_P1_6_order_rejects_missing_rib(pg_app):
    e = new_employee(pg_app, base=1000, rib=None)
    s = slip(pg_app, e, "2026-12", prevue="2026-12-31")
    valider(pg_app, s["id"])
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": _banque(pg_app), "date_execution": "2026-12-31"})
    assert r.status_code == 409 and r.json()["detail"]["rejets"][0]["motif"].startswith("RIB")


def test_P1_6_cancelled_order_frees_slips(pg_app):
    ids, (e1, e2, e3) = _three_slips(pg_app)
    b = _banque(pg_app)
    o = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": b, "date_execution": "2026-12-31"}).json()
    assert pg_app.post(f"/api/paie/virements/{o['id']}/annuler", {"motif": "Erreur de compte"}).status_code == 200
    r = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": b, "date_execution": "2026-12-31"})
    assert r.status_code == 201 and r.json()["nb"] == 2


# ── P1.7 attestations ────────────────────────────────────────────────
def test_T_P1_7_1_certificate_needs_exit_date(pg_app):
    e = new_employee(pg_app, base=1000)
    r = pg_app.post("/api/paie/attestations", {"type": "CERTIFICAT_TRAVAIL", "employe_id": e})
    assert r.status_code == 409
    r = pg_app.post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": e, "objet": "Dossier de prêt"})
    assert r.status_code == 201, r.text
    txt = _text(pg_app.pdf_get(f"/api/paie/attestations/{r.json()['id']}/pdf").content)
    flat = re.sub(r"\s+", " ", txt)
    assert "est employé(e) au sein de notre" in flat and "01/01/2020" in txt and CNSS_EMPLOYEUR in txt
    pg_app.sql("UPDATE employes SET date_sortie='2026-11-30' WHERE id=%s", (e,))
    r = pg_app.post("/api/paie/attestations", {"type": "CERTIFICAT_TRAVAIL", "employe_id": e})
    assert r.status_code == 201, r.text
    txt = _text(pg_app.pdf_get(f"/api/paie/attestations/{r.json()['id']}/pdf").content)
    assert "30/11/2026" in txt and "libre de tout engagement" in txt
    assert pg_app.post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": e}).status_code == 409


def test_T_P1_7_2_salary_average(pg_app):
    e = new_employee(pg_app, base=1000)
    for per, primes in (("2026-09", 0), ("2026-10", 100), ("2026-11", 200)):
        s = slip(pg_app, e, per, prevue=f"{per}-28", primes=primes)
        valider(pg_app, s["id"])
        _pay_at(pg_app, s["id"], f"{per}-28")
    r = pg_app.post("/api/paie/attestations", {"type": "ATTESTATION_SALAIRE", "employe_id": e})
    assert r.status_code == 201, r.text
    k = r.json()["contenu"]
    assert k["brut_moyen"] == "1100.000" and k["nb_mois"] == 3 and k["mois"] == ["2026-09", "2026-10", "2026-11"]
    txt = _text(pg_app.pdf_get(f"/api/paie/attestations/{r.json()['id']}/pdf").content)
    assert "1 100,000" in txt


def test_T_P1_7_3_numbering_continuous(pg_app):
    e = new_employee(pg_app, base=1000)
    nums = [pg_app.post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": e}).json()["numero"] for _ in range(3)]
    y = date.today().year
    n0 = int(nums[0].rsplit("-", 1)[1])
    assert nums == [f"ATT-{y}-{n0 + i:04d}" for i in range(3)]
    aid = pg_app.sql("SELECT id FROM attestations WHERE numero=%s", (nums[1],), one=True)["id"]
    assert pg_app.post(f"/api/paie/attestations/{aid}/annuler", {"motif": "Erreur"}, role="FINANCE").status_code == 403
    assert pg_app.post(f"/api/paie/attestations/{aid}/annuler", {"motif": "Erreur"}).status_code == 200
    nxt = pg_app.post("/api/paie/attestations", {"type": "ATTESTATION_TRAVAIL", "employe_id": e}).json()["numero"]
    assert nxt == f"ATT-{y}-{n0 + 3:04d}"
    assert len(pg_app.get(f"/api/paie/attestations?employe_id={e}").json()["attestations"]) == 4


# ── P1.8 monthly recap ───────────────────────────────────────────────
def test_P1_8_recap(pg_app):
    _month(pg_app, 1000, 2000)
    tot = pg_app.get("/api/paie/salaires?periode=2026-12").json()["totaux"]
    r = pg_app.get("/api/paie/recap?periode=2026-12&format=json").json()
    rub = {x["libelle"]: x["montant"] for x in r["rubriques"]}
    assert f3(rub["SALAIRE BRUT"]) == f3(tot["brut"]) and f3(rub["NET À PAYER"]) == f3(tot["net_a_payer"])
    assert f3(rub["COÛT TOTAL EMPLOYEUR"]) == f3(tot["cout_total"])
    assert r["effectif"] == 2
    ap = {x["libelle"]: x for x in r["a_payer"]}
    assert ap["IRPP à retenir"]["echeance"] and ap["IRPP à retenir"]["echeance"].startswith("2027-01")
    assert any(x["libelle"].startswith("CNSS") and x["echeance"] for x in r["a_payer"])
    assert pg_app.pdf_get("/api/paie/recap?periode=2026-12").status_code == 200
    assert pg_app.pdf_get("/api/paie/recap?periode=2026-12&format=xlsx").status_code == 200


def test_P1_roles(pg_app):
    import auth
    r = pg_app.sql("""INSERT INTO users (username, nom, prenom, role, actif) VALUES ('pytest_operator_p1', 'Op', 'Test', 'OPERATOR', TRUE)
                      ON CONFLICT (username) DO UPDATE SET role='OPERATOR' RETURNING id""", one=True)
    pg_app.tokens["OPERATOR"] = auth.create_token(r["id"], "OPERATOR", "Op", "Test", mfa_verified=True)
    for path in ("/api/paie/livre?periode=2026-12&format=json", "/api/paie/recap?periode=2026-12&format=json",
                 "/api/paie/virements", "/api/paie/attestations"):
        assert pg_app.pdf_get(path, role="OPERATOR").status_code in (401, 403), path
    # MANAGER reads; cancelling an attestation is ADMIN/MANAGER only (FINANCE refused, see T-P1.7-3)
    assert pg_app.get("/api/paie/virements", role="MANAGER").status_code == 200


def test_P1_6_grouped_movement_keeps_subledger(pg_app):
    ids, (e1, e2, e3) = _three_slips(pg_app)
    old = pg_app.sql("SELECT valeur FROM parametres_financiers WHERE cle='virement_mouvement_groupe' AND NOT annule", one=True)
    try:
        if old:
            pg_app.sql("UPDATE parametres_financiers SET valeur='true' WHERE cle='virement_mouvement_groupe' AND NOT annule")
        else:
            assert set_param(pg_app, "virement_mouvement_groupe", "true").status_code == 201
        o = pg_app.post("/api/paie/virements", {"periode": "2026-12", "compte_id": _banque(pg_app), "date_execution": "2026-12-31"}).json()
        at_least_today("2026-12-31")
        r = pg_app.post(f"/api/paie/virements/{o['id']}/executer", {})
        assert r.status_code == 200 and r.json()["mouvement_groupe"] is True, r.text
        from database import get_db
        from routes.tresorerie_comptes import sync_ledger
        from routes.comptabilite import generer
        db = next(get_db())
        sync_ledger(db)
        mv = pg_app.sql("""SELECT source_type, montant FROM mouvements_tresorerie WHERE reference=%s
                           OR source_id = ANY(%s) AND source_type='SAL'""", (o["numero"], [ids[e1], ids[e2]]))
        assert [(m["source_type"], f3(m["montant"])) for m in mv] == [("OV", "2238.158")]
        bq = [x for x in generer(db, date(2026, 12, 1), date(2026, 12, 31), sync=False) if x.get("piece") == o["numero"]]
        assert len(bq) == 1
        deb = sorted(f3(l["debit"]) for l in bq[0]["lignes"] if Decimal(str(l["debit"])) > 0)
        assert deb == ["1288.158", "950.000"]
        assert all(l["auxiliaire"] for l in bq[0]["lignes"] if Decimal(str(l["debit"])) > 0)
    finally:
        pg_app.sql("UPDATE parametres_financiers SET valeur=%s WHERE cle='virement_mouvement_groupe' AND NOT annule",
                   ((old or {}).get("valeur") or "false",))
