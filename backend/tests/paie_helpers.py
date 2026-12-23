"""Helpers of the database-backed payroll tests (fictitious employees only)."""
import itertools

_n = itertools.count(1)


def new_employee(app, base=1500, chef=False, enfants=0, regime="48", **extra):
    """An active employee (created through the API), returned as its id."""
    k = next(_n)
    body = {"nom": extra.pop("nom", f"TESTEUR{k}"), "prenom": extra.pop("prenom", "Fictif"), "salaire_base": base,
            "chef_famille": chef, "nb_enfants": enfants, "regime_horaire": regime, "mode_paiement": "VIREMENT",
            "date_embauche": "2020-01-01", **extra}
    r = app.post("/api/paie/employes", body)
    assert r.status_code in (200, 201), r.text
    return r.json()["id"]


def only_active(app, *ids):
    """Deactivate every employee except ``ids`` (preparing a month makes a slip per active employee, and a last one
    for whoever left during it: the others' exit dates are cleared)."""
    app.sql("UPDATE employes SET actif = (id = ANY(%s)), date_sortie = CASE WHEN id = ANY(%s) THEN date_sortie END",
            (list(ids), list(ids)))


def slip(app, eid, periode, prevue=None, **edit):
    """Prepare ``periode`` for this employee only and return the slip (after the optional edit)."""
    only_active(app, eid)
    body = {"periode": periode}
    if prevue:
        body["date_paiement_prevue"] = prevue
    r = app.post("/api/paie/salaires/preparer", body)
    assert r.status_code == 200, r.text
    s = app.sql("SELECT * FROM salaires WHERE employe_id=%s AND periode=%s AND statut <> 'ANNULE'", (eid, periode), one=True)
    assert s, "slip not created"
    if edit:
        r = app.put(f"/api/paie/salaires/{s['id']}", edit)
        assert r.status_code == 200, r.text
        s = app.sql("SELECT * FROM salaires WHERE id=%s", (s["id"],), one=True)
    return s


def valider(app, *sids):
    r = app.post("/api/paie/salaires/valider", {"ids": list(sids)})
    assert r.status_code == 200, r.text
    return r.json()


def payer(app, *sids, date_paiement=None, **kw):
    """Pay on ``date_paiement``. A payment records a fact (review R1.5: never after today), so a test that pays
    on a future date is run as if that day had come: ``today`` is pinned to it (reset after each test)."""
    body = {"ids": list(sids), **kw}
    if date_paiement:
        body["date_paiement"] = date_paiement
        at_least_today(date_paiement)
    return app.post("/api/paie/salaires/payer", body)


def at_least_today(d):
    """Pin payroll's "today" to ``d`` when ``d`` is later than the real date (tests that act in the future)."""
    from datetime import date as _date
    from payroll import clock
    d = _date.fromisoformat(str(d)[:10])
    if d > clock.today():
        clock.set_today(d)


def pin_today(d):
    from datetime import date as _date
    from payroll import clock
    clock.set_today(_date.fromisoformat(str(d)[:10]) if d else None)


def set_param(app, cle, valeur, date_effet=None, role="ADMIN", source="Test"):
    body = {"cle": cle, "valeur": valeur, "source": source}
    if date_effet:
        body["date_effet"] = date_effet
    return app.post("/api/parametres-financiers", body, role=role)


def cancel_param(app, cle, date_effet):
    app.sql("UPDATE parametres_financiers SET annule=TRUE WHERE cle=%s AND date_effet=%s AND NOT annule", (cle, date_effet))


def f3(x):
    return f"{float(x):.3f}"


def reset(app):
    """Forget every slip, declaration and closing of the throwaway database (tests stay independent)."""
    for t in ("ordres_virement_lignes", "ordres_virement", "attestations", "documents_paie"):
        if app.sql("SELECT to_regclass(%s) AS t", (t,), one=True)["t"]:
            app.sql(f"DELETE FROM {t}")
    for sql in ("DELETE FROM avances_deductions", "DELETE FROM salaires", "DELETE FROM declarations_mensuelles",
                "DELETE FROM declarations_cnss", "DELETE FROM settings WHERE cle='periode_cloturee_au'"):
        app.sql(sql)
