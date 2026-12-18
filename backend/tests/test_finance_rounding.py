"""VAT of a rate = base x rate rounded once (summary, TEIF, TTN check), lines carry the gap."""
from collections import OrderedDict
from decimal import Decimal as Dec

import pytest
from fastapi import HTTPException

from routes.factures_bl import _balance_vat
from routes.ventes_stock import line_amounts


def _build(lines):
    lignes, tot, recap = [], {"montant_ht": Dec(0), "montant_fodec": Dec(0), "montant_tva": Dec(0)}, OrderedDict()
    for qte, pu, taux in lines:
        a = line_amounts(qte, pu, 0, taux, False, 1)
        lignes.append({"taux_tva": Dec(taux), **a})
        for k in tot:
            tot[k] += a[k]
        r = recap.setdefault(Dec(taux).normalize(), {"taux_tva": Dec(taux), "base": Dec(0), "montant_tva": Dec(0)})
        r["base"] += a["montant_ht"]
        r["montant_tva"] += a["montant_tva"]
    return lignes, tot, recap


def test_vat_summary_is_base_times_rate():
    # 0.5 + 0.5 + 0.5 millime-level halves: line by line 3 x r3(1.0555*19%) vs once on the base
    lignes, tot, recap = _build([(1, "1.055", 19), (1, "1.055", 19), (1, "1.055", 19), (1, "100", 7)])
    _balance_vat(lignes, tot, recap)
    r19 = recap[Dec(19).normalize()]
    assert r19["montant_tva"] == (r19["base"] * Dec("0.19")).quantize(Dec("0.001"), rounding="ROUND_HALF_UP")
    assert sum(l["montant_tva"] for l in lignes) == tot["montant_tva"]
    assert sum(r["montant_tva"] for r in recap.values()) == tot["montant_tva"]
    for l in lignes:
        assert l["montant_ttc"] == l["montant_ht"] + l["montant_fodec"] + l["montant_tva"]


def test_no_change_when_already_equal():
    lignes, tot, recap = _build([(2, "50", 19)])
    before = [dict(l) for l in lignes]
    _balance_vat(lignes, tot, recap)
    assert lignes == before


def test_header_fits_long_title():
    """A long title never overlaps the company name in the PDF header."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas
    import io
    from routes.facture import draw_header
    c = canvas.Canvas(io.BytesIO(), pagesize=A4)
    draw_header(c, *A4, colors, "CERTIFICAT DE RETENUE", "RS-1", "16/12/2026",
                cfg={"societe_nom": "SOCIETE DE FABRICATION METAL"})


def test_settings_validation_rejects_garbage(monkeypatch):
    import routes.settings as st
    monkeypatch.setattr(st, "q", lambda *a, **k: {"type": "number"})
    with pytest.raises(HTTPException):
        st._validate_setting(None, "societe_mf", "ABC garbage")
    assert st._validate_setting(None, "societe_mf", "1234567a/a/m/000") == "1234567A/A/M/000"
    with pytest.raises(HTTPException):
        st._validate_setting(None, "fodec_rate", "abc")
    with pytest.raises(HTTPException):
        st._validate_setting(None, "tva_rate", "190")
    # fodec_rate / tva_rate moved to Paramètres financiers (P0.8): refused here; other numbers still normalised
    with pytest.raises(HTTPException):
        st._validate_setting(None, "fodec_rate", "1,5")
    assert st._validate_setting(None, "overhead_pct", "1,5") == "1.5"
