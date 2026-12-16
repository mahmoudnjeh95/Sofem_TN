"""TEJ withholding XML (efacture/tej.py) and El Fatoora QR code on printed invoices (efacture/qr.py)."""
import base64
import io

from lxml import etree

from efacture import qr, tej

CFG = {"societe_mf": "1234567A/A/M/000", "tej_code_achats": "RS7_000001", "tej_acte_depot": "0"}
ROW = {
    "id": 7, "numero_certificat": "RS-2026-0007", "montant": "11.912", "taux": "1", "base": "1191.200",
    "date_paiement": "2026-11-05", "nature": "ACHATS", "montant_ht": "1000.000", "montant_tva": "190.200",
    "date_facture": "2026-10-28", "taux_tva_fa": "19", "fournisseur_nom": "Aciers & Co", "matricule_fiscal": "7654321B/A/P/000",
    "pays": None, "adresse": "Rue 1", "ville": "Sfax", "email": "a@b.tn", "telephone": "",
}


def _parse(data: bytes):
    return etree.fromstring(data)


def test_tej_file_structure_and_millimes():
    data, name = tej.build(2026, 11, [ROW], CFG)
    assert name == "1234567AAM000-2026-11-0.xml"
    doc = _parse(data)
    assert doc.tag == "DeclarationsRS" and doc.get("VersionSchema") == "1.0"
    assert doc.findtext("Declarant/Identifiant") == "1234567AAM000"
    assert doc.findtext("Declarant/CategorieContribuable") == "PM"
    assert doc.findtext("ReferenceDeclaration/MoisDepot") == "11"
    cert = doc.find("AjouterCertificats/Certificat")
    assert cert.findtext("Beneficiaire/IdTaxpayer/MatriculeFiscal/Identifiant") == "7654321BAP000"
    assert cert.findtext("Beneficiaire/IdTaxpayer/MatriculeFiscal/CategorieContribuable") == "PP"
    assert cert.findtext("Beneficiaire/Resident") == "1"
    assert cert.findtext("DatePayement") == "05/11/2026"
    assert cert.findtext("Ref_certif_chez_declarant") == "RS-2026-0007"
    op = cert.find("ListeOperations/Operation")
    assert op.get("IdTypeOperation") == "RS7_000001"
    vals = {e.tag: e.text for e in op}
    assert vals["MontantHT"] == "1000000" and vals["MontantTVA"] == "190200" and vals["MontantTTC"] == "1190200"
    assert vals["MontantRS"] == "11912" and vals["MontantNetServi"] == str(1190200 - 11912)
    assert vals["TauxRS"] == "1" and vals["TauxTVA"] == "19" and vals["AnneeFacturation"] == "2026"
    assert cert.findtext("TotalPayement/TotalMontantRS") == "11912"
    # No InfosContact child for an empty phone
    assert cert.find("Beneficiaire/InfosContact/NumTel") is None


def test_tej_escapes_and_non_resident():
    row = dict(ROW, fournisseur_nom="A <b> & \"c\"", nature="NON_RESIDENT", matricule_fiscal="FR123")
    data, _ = tej.build(2026, 1, [row], dict(CFG, tej_code_non_resident="RS7_000009"))
    cert = _parse(data).find("AjouterCertificats/Certificat")
    assert cert.findtext("Beneficiaire/NometprenonOuRaisonsociale") == 'A <b> & "c"'
    assert cert.findtext("Beneficiaire/Resident") == "0"
    assert cert.findtext("Beneficiaire/IdTaxpayer/AutreIdentifiantFiscal/TypeIdentifiant") == "5"


def test_tej_check_lists_what_is_missing():
    problems = tej.check([dict(ROW, nature="LOYERS", matricule_fiscal=None)], {"societe_mf": ""})
    assert any("Matricule fiscal de la société" in p for p in problems)
    assert any("LOYERS" in p for p in problems)
    assert any("matricule fiscal du fournisseur" in p for p in problems)
    assert tej.check([ROW], CFG) == []


PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==")


def test_cev_image_is_read_from_ttn_file():
    xml = ("<TEIF><RefTtnVal><ReferenceTTN refID='I-88'>0736202612345</ReferenceTTN>"
           f"<ReferenceCEV>{base64.b64encode(PNG).decode()}</ReferenceCEV></RefTtnVal></TEIF>")
    assert qr.cev_image(xml) == PNG
    assert qr.cev_text(xml) is None
    assert qr.cev_image("<TEIF/>") is None
    assert qr.cev_text("<ReferenceCEV>not-an-image</ReferenceCEV>") == "not-an-image"


def test_qr_drawn_from_image_or_reference():
    from reportlab.pdfgen import canvas
    for ref, xml in (("0736202612345", None),
                     ("0736202612345", f"<ReferenceCEV>{base64.b64encode(PNG).decode()}</ReferenceCEV>")):
        buf = io.BytesIO()
        c = canvas.Canvas(buf)
        assert qr.draw_ttn_qr(c, 40, 40, 80, ref, xml) is True
        c.save()
        assert buf.getvalue().startswith(b"%PDF")
    c = canvas.Canvas(io.BytesIO())
    assert qr.draw_ttn_qr(c, 40, 40, 80, "", None) is False


def test_period_helpers_do_not_shadow_each_other():
    from routes import tva
    assert tva._periode(2026, 12) == "2026-12"            # used by the monthly VAT return
    assert tva._parse_periode("2026-12") == (2026, 12)    # used by the TEJ export
