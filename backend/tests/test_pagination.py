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
