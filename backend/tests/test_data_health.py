"""Data-health helpers (pure) and the route's resilience (fake DB)."""
import routes.data_health as dh


def test_norm_name_ignores_accents_case_punctuation():
    assert dh.norm_name("  Société  S.A.R.L. Étoile ") == "societe s a r l etoile"
    assert dh.norm_name(None) == ""


def test_norm_mf():
    assert dh.norm_mf("1234567/a/m/000") == dh.norm_mf("1234567 A M 000") == "1234567AM000"


def test_find_duplicates_by_name_and_mf():
    rows = [
        {"id": 1, "nom": "Étoile SARL", "matricule_fiscal": "123/A"},
        {"id": 2, "nom": "etoile  sarl", "matricule_fiscal": ""},
        {"id": 3, "nom": "Autre", "matricule_fiscal": "123 a"},
        {"id": 4, "nom": "Unique", "matricule_fiscal": None},
    ]
    d = dh.find_duplicates(rows)
    assert {(g["motif"], tuple(g["ids"])) for g in d} == {("MATRICULE", (1, 3)), ("NOM", (1, 2))}
    assert dh.find_duplicates([{"id": 1, "nom": "", "matricule_fiscal": ""}, {"id": 2, "nom": "", "matricule_fiscal": ""}]) == []


def test_route_survives_failing_checks(monkeypatch):
    class Db:
        def rollback(self): pass

    def boom(*a, **k):
        raise RuntimeError("no such column")
    monkeypatch.setattr(dh, "q", boom)
    r = dh.data_health(db=Db())
    assert r["resume"]["problemes"] == 0
    assert "clients_doublons" in r["erreurs"] and "factures_sans_lignes" in r["erreurs"]
    assert "factures_numero_provisoire" in r["erreurs"] and "paiements_statut_incoherent" in r["erreurs"]


def test_route_reports_counts(monkeypatch):
    def fake_q(db, sql, params=None, fetch_one=False):
        if "COUNT(*)" in sql:
            return {"n": 2}
        if "matricule_fiscal FROM" in sql:
            return [{"id": 1, "nom": "A", "matricule_fiscal": "1"}, {"id": 2, "nom": "a", "matricule_fiscal": "1"}]
        return [{"id": 9, "nom": "x"}]
    monkeypatch.setattr(dh, "q", fake_q)
    r = dh.data_health(db=object())
    assert r["clients_doublons"]["total"] == 2          # by MF and by name
    assert r["clients_sans_mf"]["total"] == 2 and r["factures_sans_client"]["lignes"]
    assert r["factures_numero_provisoire"]["total"] == 2 and r["paiements_statut_incoherent"]["total"] == 2
    assert r["erreurs"] == []


def test_every_check_only_reads(monkeypatch):
    seen = []
    monkeypatch.setattr(dh, "q", lambda db, sql, params=None, fetch_one=False: seen.append(sql) or ({"n": 1} if fetch_one else []))
    dh.data_health(db=object())
    assert len(seen) >= 10 and all(s.lstrip().upper().startswith("SELECT") for s in seen)
