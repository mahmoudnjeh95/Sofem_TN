"""Lists are bounded by default (X-Truncated says when), purchase lists page, BR list has no per-row queries."""
import pytest

import routes.achats.br as br_routes


def rows_and_headers(app, path, role="ADMIN"):
    r = app.get(path, role=role)
    assert r.status_code == 200, r.text
    return r.json(), r.headers


@pytest.fixture(scope="module")
def many_devis(pg_app):
    cid = pg_app.post("/api/clients", {"nom": "Pagination SA"}).json()["id"]
    for i in range(5):
        r = pg_app.post("/api/devis", {"client_id": cid, "lignes": [{"designation": f"L{i}", "quantite": 1, "prix_unitaire_ht": 10}]})
        assert r.status_code in (200, 201), r.text
    return pg_app.sql("SELECT COUNT(*) AS n FROM devis", one=True)["n"]


# ── the default cap ──────────────────────────────────────────────────────────────────────────

def test_without_a_limit_the_list_is_cut_at_the_default_and_says_so(pg_app, many_devis, monkeypatch):
    monkeypatch.setenv("LIST_DEFAULT_LIMIT", "2")
    rows, h = rows_and_headers(pg_app, "/api/devis")
    assert len(rows) == 2
    assert h["x-truncated"] == "true" and int(h["x-total-count"]) == many_devis


def test_a_list_under_the_cap_is_complete_and_unflagged(pg_app, many_devis, monkeypatch):
    monkeypatch.setenv("LIST_DEFAULT_LIMIT", str(many_devis + 10))
    rows, h = rows_and_headers(pg_app, "/api/devis")
    assert len(rows) == many_devis and "x-truncated" not in h and int(h["x-total-count"]) == many_devis


def test_a_caller_that_asks_for_its_own_page_is_never_flagged(pg_app, many_devis, monkeypatch):
    monkeypatch.setenv("LIST_DEFAULT_LIMIT", "2")
    rows, h = rows_and_headers(pg_app, "/api/devis?limit=4")
    assert len(rows) == 4 and "x-truncated" not in h and int(h["x-total-count"]) == many_devis


def test_offset_without_limit_is_still_one_bounded_page(pg_app, many_devis, monkeypatch):
    monkeypatch.setenv("LIST_DEFAULT_LIMIT", "2")
    rows, h = rows_and_headers(pg_app, "/api/devis?offset=1")
    assert len(rows) == 2 and h["x-truncated"] == "true"
    rows, h = rows_and_headers(pg_app, f"/api/devis?offset={many_devis - 1}")
    assert len(rows) == 1 and "x-truncated" not in h                       # the last page: nothing left behind


@pytest.mark.parametrize("off", ["0", "off"])
def test_the_cap_can_be_switched_off(pg_app, many_devis, monkeypatch, off):
    monkeypatch.setenv("LIST_DEFAULT_LIMIT", off)
    rows, h = rows_and_headers(pg_app, "/api/devis")
    assert len(rows) == many_devis and "x-truncated" not in h


def test_pages_do_not_overlap_or_skip(pg_app, many_devis):
    ids = []
    for off in range(0, many_devis, 2):
        rows, _ = rows_and_headers(pg_app, f"/api/devis?limit=2&offset={off}&sort=numero&dir=asc")
        ids += [r["id"] for r in rows]
    assert len(ids) == many_devis == len(set(ids))


def test_the_default_is_a_thousand(monkeypatch):
    from routes.pagination import default_limit
    monkeypatch.delenv("LIST_DEFAULT_LIMIT", raising=False)
    assert default_limit() == 1000
    monkeypatch.setenv("LIST_DEFAULT_LIMIT", "250")
    assert default_limit() == 250
    for junk in ("", "abc", "-5", "0", "off"):
        monkeypatch.setenv("LIST_DEFAULT_LIMIT", junk)
        assert default_limit() is None


def test_the_in_memory_variant_follows_the_same_rules(monkeypatch):
    from fastapi import Response
    from routes.pagination import paged_list
    monkeypatch.setenv("LIST_DEFAULT_LIMIT", "3")
    data = list(range(10))
    r = Response(); assert paged_list(data, None, 0, r) == [0, 1, 2] and r.headers["x-truncated"] == "true" and r.headers["x-total-count"] == "10"
    r = Response(); assert paged_list(data, 4, 0, r) == [0, 1, 2, 3] and "x-truncated" not in r.headers
    r = Response(); assert paged_list(data, None, 8, r) == [8, 9] and "x-truncated" not in r.headers
    r = Response(); assert paged_list(data, None, 2, r) == [2, 3, 4] and r.headers["x-truncated"] == "true"


# ── purchase lists ───────────────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def receptions(pg_app):
    assert pg_app.post("/api/fournisseurs", {"nom": "Fournisseur Pages"}).status_code in (200, 201)
    made = []
    for i in range(4):
        bc = pg_app.post("/api/achats/bc", {"fournisseur": "Fournisseur Pages", "lignes": [
            {"description": f"Acier {i}", "quantite": 10, "unite": "kg"}, {"description": f"Vis {i}", "quantite": 5, "unite": "pcs"}]})
        assert bc.status_code == 201, bc.text
        bc_id = bc.json()["id"]
        lignes = pg_app.get(f"/api/achats/bc/{bc_id}").json()["lignes"]
        br = pg_app.post("/api/achats/br", {"bc_id": bc_id, "date_reception": "2026-12-01", "statut": "EN_ATTENTE", "notes": f"n{i}",
                                            "lignes": [{"bc_ligne_id": l["id"], "quantite_recue": 2, "prix_unitaire": 3} for l in lignes]})
        assert br.status_code == 201, br.text
        made.append(br.json()["id"])
    return made


def test_the_reception_list_loads_all_lines_with_one_query(pg_app, receptions, monkeypatch):
    calls = []
    real = br_routes.q
    monkeypatch.setattr(br_routes, "q", lambda *a, **k: (calls.append(a[1][:40]), real(*a, **k))[1])
    rows, _ = rows_and_headers(pg_app, "/api/achats/br")
    ours = [r for r in rows if r["id"] in receptions]
    assert len(ours) == 4 and all(len(r["lignes"]) == 2 for r in ours)
    assert all(r["montant_ht"] == 12.0 for r in ours)                       # 2 lines x 2 received x 3
    assert len(calls) <= 3, calls                                          # was 1 + one per reception


def test_the_reception_list_pages(pg_app, receptions):
    rows, h = rows_and_headers(pg_app, "/api/achats/br?limit=2")
    assert len(rows) == 2 and int(h["x-total-count"]) >= 4 and "x-truncated" not in h
    first = [r["id"] for r in rows]
    rows, _ = rows_and_headers(pg_app, "/api/achats/br?limit=2&offset=2")
    assert not set(first) & {r["id"] for r in rows}


def test_one_reception_has_its_own_endpoint(pg_app, receptions):
    one, _ = rows_and_headers(pg_app, f"/api/achats/br/{receptions[0]}")
    listed = next(r for r in rows_and_headers(pg_app, "/api/achats/br")[0] if r["id"] == receptions[0])
    assert one == listed                                                    # same shape the screen already reads
    assert pg_app.get("/api/achats/br/99999999").status_code == 404


def test_purchase_orders_and_requests_page_too(pg_app, receptions):
    for path in ("/api/achats/bc", "/api/achats/da"):
        rows, h = rows_and_headers(pg_app, path + "?limit=1")
        assert len(rows) <= 1 and "x-total-count" in h
    bc, h = rows_and_headers(pg_app, "/api/achats/bc")
    assert all("lignes" in b for b in bc) and int(h["x-total-count"]) == len(bc)
