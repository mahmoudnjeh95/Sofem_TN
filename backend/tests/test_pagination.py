"""Opt-in pagination on list endpoints: default unchanged, limit/offset page, X-Total-Count header."""
import pytest

ENDPOINTS = ["/api/factures", "/api/bl", "/api/devis", "/api/commandes-client",
             "/api/materiaux/mouvements", "/api/notifications/activity"]


@pytest.fixture(scope="module")
def seeded(pg_app):
    for i in range(5):
        pg_app.sql("""INSERT INTO devis (numero, client_nom, date_devis, statut)
                      VALUES (%s, 'Client pagination', CURRENT_DATE, 'BROUILLON')""", (f"DEV-PGN-{i}",))
    return pg_app


@pytest.mark.parametrize("path", ENDPOINTS)
def test_default_unchanged_and_total_header(seeded, path):
    r = seeded.get(path)
    assert r.status_code == 200, r.text
    assert int(r.headers["X-Total-Count"]) >= len(r.json())


@pytest.mark.parametrize("path", ["/api/factures", "/api/bl", "/api/devis", "/api/commandes-client"])
def test_limit_offset_validation(seeded, path):
    assert seeded.get(f"{path}?limit=0").status_code == 422
    assert seeded.get(f"{path}?limit=501").status_code == 422
    assert seeded.get(f"{path}?offset=-1").status_code == 422


def test_devis_pages(seeded):
    full = seeded.get("/api/devis").json()
    assert len(full) >= 5
    p1 = seeded.get("/api/devis?limit=2&offset=0")
    p2 = seeded.get("/api/devis?limit=2&offset=2")
    assert len(p1.json()) == 2 and len(p2.json()) == 2
    assert int(p1.headers["X-Total-Count"]) == len(full)
    assert [d["id"] for d in p1.json() + p2.json()] == [d["id"] for d in full[:4]]


def test_commandes_pages(seeded):
    full = seeded.get("/api/commandes-client").json()
    page = seeded.get("/api/commandes-client?limit=1&offset=0")
    assert len(page.json()) == min(1, len(full))
    assert int(page.headers["X-Total-Count"]) == len(full)


def test_cors_exposes_total_count(seeded):
    import main
    cors = [m for m in main.app.user_middleware if m.cls.__name__ == "CORSMiddleware"][0]
    assert "X-Total-Count" in cors.kwargs["expose_headers"]


# ── server-side search / sort (whitelisted, parametrised) ──

@pytest.fixture(scope="module")
def searchable(seeded):
    for i, (nom, d) in enumerate([("Zeta Alpha", "2026-01-01"), ("Beta 100%", "2026-02-01"), ("Beta 100X", "2026-03-01")]):
        seeded.sql("""INSERT INTO devis (numero, client_nom, date_devis, statut, montant_ttc)
                      VALUES (%s, %s, %s, 'BROUILLON', %s)""", (f"DEV-SRCH-{i}", nom, d, (i + 1) * 100))
    return seeded


def test_search_filters_and_total_matches(searchable):
    r = searchable.get("/api/devis?search=DEV-SRCH&limit=2")
    assert r.status_code == 200
    assert int(r.headers["X-Total-Count"]) == 3 and len(r.json()) == 2


def test_search_treats_wildcards_literally(searchable):
    r = searchable.get("/api/devis?search=100%25")  # "100%" must not match "100X"
    assert [d["numero"] for d in r.json()] == ["DEV-SRCH-1"]
    assert searchable.get("/api/devis?search=DEV-SRCH-_").json() == []


def test_sort_whitelist_asc_desc_and_unknown_key(searchable):
    asc = [d["numero"] for d in searchable.get("/api/devis?search=DEV-SRCH&sort=ttc&dir=asc").json()]
    desc = [d["numero"] for d in searchable.get("/api/devis?search=DEV-SRCH&sort=ttc&dir=desc").json()]
    assert asc == ["DEV-SRCH-0", "DEV-SRCH-1", "DEV-SRCH-2"] and desc == asc[::-1]
    # unknown key: ignored (default order), never interpolated into SQL
    r = searchable.get("/api/devis?search=DEV-SRCH&sort=1;DROP TABLE devis;--&dir=asc")
    assert r.status_code == 200 and len(r.json()) == 3
    assert searchable.get("/api/devis?sort=ttc&dir=sideways").status_code == 422


def test_sorted_pages_are_stable_and_cover_all(searchable):
    p1 = searchable.get("/api/devis?search=DEV-SRCH&sort=client&dir=asc&limit=2&offset=0").json()
    p2 = searchable.get("/api/devis?search=DEV-SRCH&sort=client&dir=asc&limit=2&offset=2").json()
    assert [d["client_nom"] for d in p1 + p2] == ["Beta 100%", "Beta 100X", "Zeta Alpha"]


@pytest.mark.parametrize("path", ["/api/factures", "/api/bl", "/api/commandes-client", "/api/materiaux/mouvements"])
def test_other_lists_accept_search_and_sort(seeded, path):
    for qs in ("search=zzzz-nothing", "sort=numero&dir=asc", "sort=date&dir=desc&limit=5", "sort=nope"):
        r = seeded.get(f"{path}?{qs}")
        assert r.status_code == 200, (path, qs, r.text)
    r = seeded.get(f"{path}?search=zzzz-nothing")
    assert r.json() == [] and r.headers["X-Total-Count"] == "0"


def test_bl_status_and_type_filters(seeded):
    assert seeded.get("/api/bl?statut=NOPE").json() == []
    assert seeded.get("/api/bl?type_bl=STOCK").status_code == 200
    r = seeded.get("/api/materiaux/mouvements?type=NOPE")
    assert r.json() == [] and r.headers["X-Total-Count"] == "0"


def test_activity_search(seeded):
    r = seeded.get("/api/notifications/activity?search=zzzz-nothing")
    assert r.status_code == 200 and r.json() == [] and r.headers["X-Total-Count"] == "0"
