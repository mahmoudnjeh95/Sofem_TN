"""The service layer (backend/services): it must stay free of routing, and keep the old import paths alive."""
import ast
import pathlib

import pytest
from fastapi import HTTPException

from services import sales_docs

SERVICES = pathlib.Path(__file__).resolve().parent.parent / "services"


def imported_modules(path):
    mods = set()
    for node in ast.walk(ast.parse(path.read_text())):
        if isinstance(node, ast.Import):
            mods |= {a.name for a in node.names}
        elif isinstance(node, ast.ImportFrom) and node.module:
            mods.add(node.module)
    return mods


@pytest.mark.parametrize("path", sorted(SERVICES.glob("*.py")), ids=lambda p: p.name)
def test_services_never_import_routes_or_main(path):
    bad = {m for m in imported_modules(path) if m == "main" or m == "routes" or m.startswith("routes.")}
    assert not bad, f"{path.name} imports {bad}: services sit below the routes"


def test_the_old_import_paths_still_work():
    from routes import devis
    for name in ("_load_cfg", "_pdf_colors", "_fr_date", "_draw_client_block", "_draw_notes", "_draw_signature", "_rates",
                 "_doc_totals", "_clean_lignes", "_iso_date", "_derive_statuses", "DEVIS_TRANSITIONS", "CMD_TRANSITIONS"):
        assert hasattr(devis, name), name


def test_clean_lignes_skips_blank_rows_and_rejects_bad_ones():
    lignes, total = sales_docs._clean_lignes([{"designation": " "}, {"designation": "Brique", "quantite": 2, "prix_unitaire_ht": 1.5}])
    assert len(lignes) == 1 and total == 3.0 and lignes[0]["montant_ht"] == 3.0
    for bad in ([{"designation": "x", "quantite": 0, "prix_unitaire_ht": 1}], "nope", [3]):
        with pytest.raises(HTTPException) as e:
            sales_docs._clean_lignes(bad)
        assert e.value.status_code == 400


def test_derived_statuses_follow_quantities_and_money():
    d = sales_docs._derive_statuses
    assert d("CONFIRMEE", {}) == ("NON_PRODUIT", "NON_FACTURE", "NON_PAYE", "CONFIRMEE")
    assert d("ANNULEE", {"qty_ordered": 5}) == ("ANNULEE", "NON_FACTURE", "NON_PAYE", "ANNULEE")
    full = {"qty_ordered": 10, "qty_delivered": 10, "qty_invoiced": 10, "invoiced_ttc": 100, "paid_amount": 100}
    assert d("CONFIRMEE", full) == ("LIVRE", "FACTURE", "PAYE", "PAYEE")
    part = {"qty_ordered": 10, "qty_delivered": 4, "qty_started": 6}
    assert d("CONFIRMEE", part)[0] == "PARTIELLEMENT_LIVRE"
    # a paid down payment on a not-yet-fully-invoiced order is a partial payment
    assert d("CONFIRMEE", {"qty_ordered": 10, "qty_invoiced": 5, "invoiced_ttc": 50, "paid_amount": 50})[2] == "PARTIELLEMENT_PAYE"


def test_iso_date_accepts_dates_and_refuses_garbage():
    assert sales_docs._iso_date("2026-03-04T10:00:00", "date") == "2026-03-04"
    assert sales_docs._iso_date("", "date", default="x") == "x"
    with pytest.raises(HTTPException):
        sales_docs._iso_date("04/03/2026", "date")
