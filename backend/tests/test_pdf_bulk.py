"""Bulk print: several documents merged into one PDF, with the same per-kind access as the single PDFs."""
import io

import pytest
from pypdf import PdfReader


@pytest.fixture(scope="module")
def docs(pg_app):
    cid = pg_app.sql("INSERT INTO clients (nom) VALUES ('Client bulk') RETURNING id", one=True)["id"]
    devis = [pg_app.sql("""INSERT INTO devis (numero, client_id, client_nom, date_devis, statut)
                           VALUES (%s, %s, 'Client bulk', CURRENT_DATE, 'BROUILLON') RETURNING id""",
                        (f"DEV-BULK-{i}", cid), one=True)["id"] for i in range(2)]
    fac = pg_app.sql("""INSERT INTO factures (numero, client_id, date_facture, statut)
                        VALUES ('FAC-BULK-1', %s, CURRENT_DATE, 'BROUILLON') RETURNING id""", (cid,), one=True)["id"]
    bl = pg_app.sql("""INSERT INTO bons_livraison (numero, type_bl, client_id, statut, date_livraison)
                       VALUES ('BL-BULK-1', 'STOCK', %s, 'DRAFT', CURRENT_DATE) RETURNING id""", (cid,), one=True)["id"]
    return {"devis": devis, "facture": fac, "bl": bl}


def _pages(resp):
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("application/pdf")
    return len(PdfReader(io.BytesIO(resp.content)).pages)


def test_merge_is_sum_of_singles(pg_app, docs):
    items = [{"kind": "devis", "id": docs["devis"][0]}, {"kind": "devis", "id": docs["devis"][1]},
             {"kind": "facture", "id": docs["facture"]}, {"kind": "bl", "id": docs["bl"]}]
    singles = 0
    for url in (f"/api/devis/{docs['devis'][0]}/pdf", f"/api/devis/{docs['devis'][1]}/pdf",
                f"/api/factures/{docs['facture']}/pdf", f"/api/bl/{docs['bl']}/pdf"):
        singles += _pages(pg_app.get(url))
    assert _pages(pg_app.post("/api/documents/pdf-bulk", {"items": items})) == singles


def test_duplicates_printed_once(pg_app, docs):
    one = _pages(pg_app.post("/api/documents/pdf-bulk", {"items": [{"kind": "devis", "id": docs["devis"][0]}]}))
    twice = _pages(pg_app.post("/api/documents/pdf-bulk", {"items": [{"kind": "devis", "id": docs["devis"][0]}] * 2}))
    assert one == twice


def test_cap_and_validation(pg_app, docs):
    many = [{"kind": "devis", "id": docs["devis"][0]}] * 51
    assert pg_app.post("/api/documents/pdf-bulk", {"items": many}).status_code == 400
    assert pg_app.post("/api/documents/pdf-bulk", {"items": []}).status_code == 422
    assert pg_app.post("/api/documents/pdf-bulk", {"items": [{"kind": "zzz", "id": 1}]}).status_code == 422


def test_missing_document_names_it(pg_app, docs):
    r = pg_app.post("/api/documents/pdf-bulk", {"items": [{"kind": "facture", "id": 99999999}]})
    assert r.status_code == 404 and "Facture #99999999" in r.json()["detail"]


def test_roles_checked_per_kind(pg_app, docs):
    # FINANCE may print everything here; the policy lets office roles in, the route re-checks each kind.
    ok = pg_app.post("/api/documents/pdf-bulk", {"items": [{"kind": "bl", "id": docs["bl"]}]}, role="FINANCE")
    assert ok.status_code == 200
    from routes.pdf_bulk import _roles
    assert "OPERATOR" not in _roles("bl") and "WAREHOUSE_MANAGER" not in _roles("facture")
    assert "WAREHOUSE_MANAGER" not in _roles("devis")


def test_requires_login(pg_app):
    assert pg_app.client.post("/api/documents/pdf-bulk", json={"items": []}).status_code in (401, 403)
