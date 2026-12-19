"""Pro-forma, down-payment deduction, invoice templates / designer, cheque & bill printing."""
from decimal import Decimal

import pytest
from fastapi import HTTPException

from pdf_branding import apply_template, branding, columns, label
from pdf_facture import DEFAULT_LAYOUT, clean_layout, proforma_from, render, sample_facture
from routes.effets import (DEFAULTS, EffetPrint, _montant, clean_gabarit, render_effets, values_for)
from routes.factures_bl import _build_lines

S = {"nom": "SOFEM", "tag": "t", "addr": "a", "ville": "Sfax", "web": "w", "mf": "mf", "pied": "p"}


def _pdf(buf):
    data = buf.read()
    assert data.startswith(b"%PDF")
    return data


# ── columns / labels ───────────────────────────────────────────────────

def test_columns_keep_order_and_drop_unknown():
    assert columns("total_ttc,ref,xx,qte,ref") == ["total_ttc", "ref", "qte"]
    assert columns("") == ["qte", "unite", "pu", "remise", "tva", "total_ht"]
    assert "remise" not in columns("", afficher_remise="false")      # older switch honoured


def test_bilingual_labels():
    assert label(branding({"facture_langue": "FR_AR"}), "total_ht").startswith("Total HT / ")
    assert label(branding({}), "total_ht") == "Total HT"


# ── rendering ──────────────────────────────────────────────────────────

@pytest.mark.parametrize("cfg", [{}, {"facture_langue": "FR_AR", "facture_colonnes": "ref,qte,pu,total_ttc"},
                                 {"_layout": DEFAULT_LAYOUT}])
def test_render_modes(cfg):
    _pdf(render(sample_facture(3), cfg, S))


def _pages(data: bytes) -> int:
    import re
    return len(re.findall(rb"/Type /Page[^s]", data))


def test_layout_flows_over_pages():
    assert _pages(_pdf(render(sample_facture(3), {"_layout": DEFAULT_LAYOUT}, S))) == 1
    assert _pages(_pdf(render(sample_facture(60), {"_layout": DEFAULT_LAYOUT}, S))) >= 3


def test_clean_layout_checks_blocks():
    lay = clean_layout({"blocks": [{"id": "l", "type": "lignes", "x": -5, "y": 400, "w": 1000, "h": 50},
                                   {"id": "bad", "type": "script"},
                                   {"id": "t", "type": "texte", "text": "Réf {numero}", "page": "weird"}]})
    types = [b["type"] for b in lay["blocks"]]
    assert types == ["lignes", "texte"]
    l = lay["blocks"][0]
    assert l["x"] == 0 and l["y"] == 297 and l["w"] == 210
    assert lay["blocks"][1]["page"] == "first"
    with pytest.raises(ValueError):
        clean_layout({"blocks": [{"type": "titre"}]})          # no lines table


def test_bad_layout_falls_back_to_standard():
    _pdf(render(sample_facture(2), {"_layout": {"blocks": [{"type": "titre"}]}}, S))


def test_apply_template_given_model():
    cfg = apply_template(None, {"facture_titre": "FACTURE"},
                         modele={"nom": "Export", "parametres": {"facture_titre": "INVOICE", "evil": "x"},
                                 "mise_en_page": DEFAULT_LAYOUT})
    assert cfg["facture_titre"] == "INVOICE" and "evil" not in cfg
    assert cfg["_layout"]["blocks"] and cfg["_modele"] == "Export"


# ── pro-forma ──────────────────────────────────────────────────────────

def test_proforma_from_quote():
    doc = {"numero": "DEV-1", "client_name": "X", "montant_ht": 1000, "montant_fodec": 10, "taux_tva": 19,
           "montant_tva": 191.9, "timbre": 1, "montant_ttc": 1202.9}
    f = proforma_from(doc, [{"designation": "A", "quantite": 2, "prix_unitaire_ht": 500, "montant_ht": 1000}],
                      "Devis : DEV-1", "2026-12-16")
    assert f["numero"] == "PRO-DEV-1" and f["_titre"] == "FACTURE PROFORMA"
    assert f["tva_recap"] == [{"taux_tva": 19.0, "base": 1010.0, "montant_tva": 191.9}]
    assert f["lignes"][0]["montant_fodec"] == 10.0
    assert _pages(_pdf(render(f, {}, S))) == 1


# ── down-payment deduction ─────────────────────────────────────────────

class _Cur:
    def __init__(self, rows):
        self.rows = rows

    def execute(self, *_a, **_k):
        pass

    def fetchall(self):
        return self.rows


def _bl_line(**kw):
    l = {"id": 1, "bl_id": 7, "produit_id": 3, "designation": "Axe", "unite": "pcs", "prix_unitaire_ht": Decimal("100"),
         "remise_pct": Decimal(0), "taux_tva": Decimal(19), "soumis_fodec": False, "quantite_livree": Decimal(10)}
    l.update(kw)
    return l


def test_acompte_deducted_as_negative_line():
    cfg = {"tva_rate": 19, "fodec_rate": 1, "timbre_fiscal": 1}
    acompte = {"id": 55, "numero": "FAC-2026-010", "date_facture": "2026-11-02", "montant_ht": Decimal("300"),
               "taux_tva": Decimal(19), "commande_numero": "CMD-1"}
    lignes, tot, recap = _build_lines(_Cur([_bl_line()]), [{"id": 7}], cfg, {}, [acompte])
    ded = lignes[-1]
    assert ded["acompte_facture_id"] == 55 and ded["montant_ht"] == Decimal("-300.000")
    assert ded["montant_tva"] == Decimal("-57.000") and ded["montant_fodec"] == 0
    assert tot["montant_ht"] == Decimal("700.000")
    assert tot["montant_tva"] == Decimal("133.000")
    assert [r["base"] for r in recap] == [Decimal("700.000")]


def test_acompte_larger_than_bls_refused():
    cfg = {"tva_rate": 19, "fodec_rate": 1, "timbre_fiscal": 1}
    acompte = {"id": 1, "numero": "A", "date_facture": "2026-11-02", "montant_ht": Decimal("5000"),
               "taux_tva": Decimal(19)}
    with pytest.raises(HTTPException):
        _build_lines(_Cur([_bl_line()]), [{"id": 7}], cfg, {}, [acompte])


# ── cheques and bills ──────────────────────────────────────────────────

def test_gabarit_cleaned_and_completed():
    g = clean_gabarit("CHEQUE", {"decalage_x": 99, "champs": {"date": {"x": 500, "y": 5, "w": 20}}})
    assert g["decalage_x"] == 30
    assert g["champs"]["date"]["x"] == g["largeur"]
    assert set(g["champs"]) == set(DEFAULTS["CHEQUE"]["champs"])
    with pytest.raises(HTTPException):
        clean_gabarit("BILLET", {})


def test_amount_format_and_values():
    assert _montant(1234.5) == "1 234,500"
    v = values_for("TRAITE", EffetPrint(type_effet="TRAITE", montant=10, echeance="2027-01-31", beneficiaire="B"))
    assert v["echeance"] == "31/01/2027" and v["montant_chiffres"] == "#10,000#"
    assert "dix dinars" in v["montant_lettres"]


@pytest.mark.parametrize("t", ["CHEQUE", "TRAITE"])
def test_render_effets(t):
    g = clean_gabarit(t, {"support": "A4"})
    _pdf(render_effets(t, g, [values_for(t, EffetPrint(type_effet=t, montant=99.5, echeance="2027-01-01"))]))
    _pdf(render_effets(t, g, [{}], calibrage=True))


# ── OF invoices ────────────────────────────────────────────────────────

def test_of_invoice_uses_the_shared_renderer(monkeypatch):
    import pdf_branding
    import pdf_facture
    from routes.facture import of_invoice_pdf
    seen = {}
    monkeypatch.setattr(pdf_branding, "apply_template", lambda db, cfg, client_id=None, **k: dict(cfg, _cid=client_id))

    def fake_render(f, cfg, s):
        seen.update(f=f, cfg=cfg)
        return render(f, cfg, s)
    monkeypatch.setattr(pdf_facture, "render", fake_render)
    ofs = [{"numero": "OF-1", "produit_nom": "Hélice", "quantite": 2, "prix_vente_ht": 100, "client_nom": "Brique SA"},
           {"numero": "OF-2", "produit_nom": "Vis", "quantite": 1, "prix_vente_ht": 50, "client_nom": "Brique SA"}]
    cfg = {"tva_rate": "19", "fodec_rate": "1", "timbre_fiscal": "1"}
    _pdf(of_invoice_pdf(None, ofs, "APERÇU", cfg))
    f = seen["f"]
    assert [l["designation"] for l in f["lignes"]] == ["Hélice — OF-1", "Vis — OF-2"]
    assert f["montant_ht"] == 250 and f["statut"] == "BROUILLON" and f["client_name"] == "Brique SA"
    assert f["montant_ttc"] == round(f["montant_ht"] + f["montant_fodec"] + f["montant_tva"] + f["timbre"], 3)
    assert f["_ref"] == "OF : OF-1, OF-2"


def test_invoice_without_lines_prints_one_line_from_its_header(monkeypatch):
    import routes.factures_bl as fbl
    monkeypatch.setattr(fbl, "q", lambda *a, **k: {"numero": "OF-7", "quantite": 4, "produit_nom": "Hélice",
                                                    "produit_code": "H-1"})
    lignes, recap = fbl._header_only_lines(None, {"of_id": 7, "montant_ht": 400, "montant_fodec": 4,
                                                  "montant_tva": 76.76, "taux_tva": 19})
    assert lignes[0]["designation"] == "Hélice — OF-7" and lignes[0]["prix_unitaire_ht"] == 100
    assert recap == [{"taux_tva": 19.0, "base": 404.0, "montant_tva": 76.76}]


def test_invoice_title_marks_duplicata_without_changing_number():
    import sys, os
    sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
    from pdf_facture import title_of
    b = {"titre": "FACTURE"}
    assert title_of({"statut": "ENVOYEE", "numero": "F-1"}, b) == "FACTURE"
    assert title_of({"statut": "ENVOYEE", "_duplicata": True}, b) == "FACTURE - DUPLICATA"
