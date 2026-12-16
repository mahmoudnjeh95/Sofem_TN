"""TEIF (El Fatoora) export: identifiers and schema validity of generated invoices."""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
import xml.etree.ElementTree as etree  # noqa: E402

from efacture.teif import build_teif, identifier_type, normalize_identifier, validate  # noqa: E402

SELLER = {"identifier": "1234567AAM000", "nom": "SOFEM", "adresse": "Route Sidi Salem 2.5KM", "ville": "Sfax", "rc": "B0123"}
BUYER = {"identifier": "0914089JAM000", "nom": "Briqueterie & Fils <SA>", "adresse": "", "ville": "Tunis"}
FAC = {"numero": "FAC-2026-014", "date_facture": "2026-12-10", "date_echeance": "2027-01-09",
       "montant_ht": 450, "montant_fodec": 4.5, "montant_tva": 86.355, "timbre": 1, "montant_ttc": 541.855}
LIGNES = [
    {"designation": "Hélice de tête", "code": "SOFEM-12", "unite": "u", "quantite": 2, "prix_unitaire_ht": 200,
     "remise_pct": 0, "montant_ht": 400, "taux_tva": 19, "montant_fodec": 4, "montant_tva": 76.76},
    {"designation": "Transport", "code": None, "unite": "forfait", "quantite": 1, "prix_unitaire_ht": 55.556,
     "remise_pct": 10, "montant_ht": 50, "taux_tva": 19, "montant_fodec": 0.5, "montant_tva": 9.595},
]


def test_identifiers_are_normalized_and_typed():
    assert normalize_identifier("1234567/A/A/M/000") == "1234567AAM000"
    assert normalize_identifier(" 123456 a a m 000 ") == "0123456AAM000"
    assert identifier_type("1234567AAM000") == "I-01"
    assert identifier_type("04801333") == "I-02"
    assert identifier_type(normalize_identifier("1234567/A/M/000")) is None   # control key missing
    assert identifier_type(normalize_identifier("1234567/I/A/M/000")) is None  # I is not a control key
    assert identifier_type("") is None
    # TTN's schema assertion: category C/M/N/P and establishment 000 only
    assert identifier_type("1234567AAM001") is None
    assert identifier_type("1234567AAE000") is None


def test_generated_invoice_is_valid_teif():
    xml = build_teif(FAC, LIGNES, SELLER, BUYER, "cinq cent quarante et un dinars")
    assert validate(xml) == []
    doc = etree.fromstring(xml)
    assert doc.get("version") == "1.8.8" and doc.get("controlingAgency") == "TTN"
    assert doc.findtext("InvoiceHeader/MessageSenderIdentifier") == "1234567AAM000"
    assert doc.findtext("InvoiceBody/Bgm/DocumentIdentifier") == "FAC-2026-014"
    assert [d.text for d in doc.iterfind("InvoiceBody/Dtm/DateText")] == ["101226", "090127"]
    assert [p.get("functionCode") for p in doc.iterfind("InvoiceBody/PartnerSection/PartnerDetails")] == ["I-62", "I-64"]
    assert doc.findtext("InvoiceBody/PartnerSection/PartnerDetails[2]/Nad/PartnerName") == "Briqueterie & Fils <SA>"
    amounts = {m.get("amountTypeCode"): m.findtext("Amount") for m in doc.iterfind("InvoiceBody/InvoiceMoa/AmountDetails/Moa")}
    assert amounts == {"I-180": "541.855", "I-176": "450.000", "I-182": "454.500", "I-181": "90.855"}
    taxes = {t.get("code") for t in doc.iterfind("InvoiceBody/InvoiceTax/InvoiceTaxDetails/Tax/TaxTypeName")}
    assert taxes == {"I-1601", "I-162", "I-1602"}
    tva = doc.find("InvoiceBody/InvoiceTax/InvoiceTaxDetails[3]")
    assert {m.get("amountTypeCode"): m.findtext("Amount") for m in tva.iterfind("AmountDetails/Moa")} == {"I-177": "454.500", "I-178": "86.355"}
    assert doc.find("InvoiceBody/LinSection/Lin[2]/LinAlc/Pcd/Percentage").text == "10"
    assert doc.find("InvoiceBody/LinSection/Lin[1]/LinQty/Quantity").get("measurementUnit") == "UNIT"


def test_exempt_invoice_without_stamp_or_fodec_is_valid():
    fac = dict(FAC, montant_fodec=0, montant_tva=0, timbre=0, montant_ttc=450, date_echeance=None)
    lignes = [dict(l, taux_tva=0, montant_fodec=0, montant_tva=0) for l in LIGNES]
    xml = build_teif(fac, lignes, SELLER, dict(BUYER, identifier="04801333"))
    assert validate(xml) == []
    doc = etree.fromstring(xml)
    assert doc.find("InvoiceHeader/MessageRecieverIdentifier").get("type") == "I-02"
    assert [t.get("code") for t in doc.iterfind("InvoiceBody/InvoiceTax/InvoiceTaxDetails/Tax/TaxTypeName")] == ["I-1602"]


def test_schema_rejects_a_broken_file():
    bad = build_teif(FAC, LIGNES, dict(SELLER, identifier="BAD"), BUYER)
    assert validate(bad)


def test_inconsistent_amounts_are_refused():
    bad = build_teif(dict(FAC, montant_ttc=600), LIGNES, SELLER, BUYER)
    assert any("TTC" in e for e in validate(bad))
    bad = build_teif(dict(FAC, montant_ht=460, montant_ttc=551.855), LIGNES, SELLER, BUYER)
    assert any("lignes" in e for e in validate(bad))


def test_credit_note_is_an_i12_document_referring_to_its_invoice():
    av = dict(FAC, numero="AV-2026-003", date_facture="2026-12-15", date_echeance=None, timbre=0, montant_ttc=540.855,
              avoir_de={"numero": "FAC-2026-014", "date": "2026-12-10"})
    xml = build_teif(av, LIGNES, SELLER, BUYER)
    assert validate(xml) == []
    doc = etree.fromstring(xml)
    assert doc.find("InvoiceBody/Bgm/DocumentType").get("code") == "I-12"
    ref = doc.find("InvoiceBody/Bgm/DocumentReferences/DocumentReference")
    assert ref.find("Reference").get("refID") == "I-89" and ref.findtext("Reference") == "FAC-2026-014"
    assert ref.findtext("ReferenceDate/DateText") == "101226"
    assert [d.get("functionCode") for d in doc.iterfind("InvoiceBody/Dtm/DateText")] == ["I-31"]
    assert "I-1601" not in {t.get("code") for t in doc.iterfind("InvoiceBody/InvoiceTax/InvoiceTaxDetails/Tax/TaxTypeName")}


def test_awkward_text_and_full_discount_stay_valid():
    """Control characters pasted from a spreadsheet, Arabic, emoji, a code of spaces, a 100 % discount."""
    lignes = [dict(LIGNES[0], designation="Pièce\x01\x0b copiée 🔧 قطعة", code="   "),
              dict(LIGNES[1], remise_pct=100)]
    xml = build_teif(FAC, lignes, SELLER, dict(BUYER, nom="شركة\x02 & Fils"), "x￿")
    doc = etree.fromstring(xml)
    assert doc.findtext("InvoiceBody/LinSection/Lin[1]/LinImd/ItemDescription") == "Pièce copiée 🔧 قطعة"
    assert doc.findtext("InvoiceBody/LinSection/Lin[1]/LinImd/ItemCode") == "ART1"
    assert doc.find("InvoiceBody/LinSection/Lin[2]/LinAlc/Pcd/Percentage").text == "100"
    errors = [e for e in validate(xml) if "Somme" not in e and "Total" not in e]   # amounts of the sample unchanged
    assert errors == [], errors


def test_final_invoice_refers_to_the_down_payments_it_deducts():
    deduction = {"designation": "Déduction acompte FAC-2026-009", "code": None, "unite": "forfait", "quantite": 1,
                 "prix_unitaire_ht": -100, "remise_pct": 0, "montant_ht": -100, "taux_tva": 19,
                 "montant_fodec": 0, "montant_tva": -19}
    fac = dict(FAC, montant_ht=350, montant_tva=67.355, montant_ttc=422.855,
               references=[{"numero": "FAC-2026-009", "date": "2026-11-20"}])
    xml = build_teif(fac, LIGNES + [deduction], SELLER, BUYER)
    assert validate(xml) == []
    doc = etree.fromstring(xml)
    assert doc.find("InvoiceBody/Bgm/DocumentType").get("code") == "I-11"
    refs = list(doc.iterfind("InvoiceBody/Bgm/DocumentReferences/DocumentReference"))
    assert [r.findtext("Reference") for r in refs] == ["FAC-2026-009"]
    assert refs[0].findtext("ReferenceDate/DateText") == "201126"
    # an ordinary invoice carries no reference block
    assert etree.fromstring(build_teif(FAC, LIGNES, SELLER, BUYER)).find("InvoiceBody/Bgm/DocumentReferences") is None
