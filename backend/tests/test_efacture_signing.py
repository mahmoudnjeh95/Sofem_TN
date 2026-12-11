"""E-Facture signing (XAdES-B, TTN's signature specification) and the certificate import checks."""
import base64
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
import pytest  # noqa: E402
from cryptography import x509  # noqa: E402
from cryptography.hazmat.primitives import hashes, serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec, rsa  # noqa: E402
from cryptography.hazmat.primitives.serialization import pkcs12  # noqa: E402
from lxml import etree  # noqa: E402

from efacture.signing import (CertificateError, certificate_info, load_p12, sign_teif,  # noqa: E402
                              validity_problem, verify)
from efacture.teif import build_teif, validate_signed  # noqa: E402
from tests.test_efacture import BUYER, FAC, LIGNES, SELLER  # noqa: E402

NS = {"ds": "http://www.w3.org/2000/09/xmldsig#", "xades": "http://uri.etsi.org/01903/v1.3.2#"}


def _cert(key, days=(-1, 365), cn="Signataire Test"):
    now = datetime.now(timezone.utc)
    name = x509.Name([x509.NameAttribute(x509.NameOID.COUNTRY_NAME, "TN"),
                      x509.NameAttribute(x509.NameOID.COMMON_NAME, cn)])
    return (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(0x1A2B3C).not_valid_before(now + timedelta(days=days[0]))
            .not_valid_after(now + timedelta(days=days[1])).sign(key, hashes.SHA256()))


def _p12(key, cert, password=b"secret"):
    enc = serialization.BestAvailableEncryption(password) if password else serialization.NoEncryption()
    return pkcs12.serialize_key_and_certificates(b"t", key, cert, None, enc)


KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
CERT = _cert(KEY)


def _signed():
    xml = build_teif(FAC, LIGNES, SELLER, BUYER, "cinq cent quarante et un dinars")
    return sign_teif(xml, KEY, CERT, [], "Gérant", datetime(2026, 12, 11, 10, 0, tzinfo=timezone.utc))


def test_signed_file_has_ttn_structure_and_verifies():
    out = _signed()
    assert validate_signed(out) == []
    assert verify(out) == (True, [])
    doc = etree.fromstring(out)
    sig = doc[-1]
    assert sig.tag == "{%s}Signature" % NS["ds"] and sig.get("Id") == "SigFrs"
    si = sig.find("ds:SignedInfo", NS)
    assert si.find("ds:CanonicalizationMethod", NS).get("Algorithm") == "http://www.w3.org/2001/10/xml-exc-c14n#"
    assert si.find("ds:SignatureMethod", NS).get("Algorithm") == "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"
    ref = si.find("ds:Reference[@Id='r-id-frs']", NS)
    assert [x.text for x in ref.iterfind(".//ds:XPath", NS)] == [
        "not(ancestor-or-self::ds:Signature)", "not(ancestor-or-self::RefTtnVal)"]
    assert si.find("ds:Reference[@URI='#xades-SigFrs']", NS) is not None
    assert sig.findtext(".//xades:SigningTime", namespaces=NS) == "2026-12-11T10:00:00Z"
    assert sig.findtext(".//xades:ClaimedRole", namespaces=NS) == "Gérant"
    assert sig.findtext(".//xades:Identifier", namespaces=NS) == "urn:2.16.788.1.2.1"
    der = base64.b64decode(sig.findtext(".//ds:X509Certificate", namespaces=NS))
    assert x509.load_der_x509_certificate(der) == CERT
    assert out.startswith(b"<?xml")


def test_any_change_after_signing_is_detected():
    out = _signed()
    ok, errors = verify(out.replace(b"<Amount currencyIdentifier=\"TND\">450.000</Amount>",
                                    b"<Amount currencyIdentifier=\"TND\">451.000</Amount>", 1))
    assert not ok and "Empreinte de la facture incorrecte" in errors
    ok, errors = verify(out.replace("Gérant".encode(), b"Directeur"))
    assert not ok and "Empreinte des propriétés signées incorrecte" in errors


def test_a_ttn_reference_added_later_does_not_break_the_signature():
    # TTN adds <RefTtnVal> to the signed file: the second XPath transform leaves it out of the digest.
    doc = etree.fromstring(_signed())
    ref = etree.Element("RefTtnVal")
    ref.text = "TTN-123"
    doc.insert(len(doc) - 1, ref)
    assert verify(etree.tostring(doc, xml_declaration=True, encoding="UTF-8"))[0]


def test_already_signed_file_is_not_signed_twice():
    with pytest.raises(ValueError):
        sign_teif(_signed(), KEY, CERT)


def test_p12_import_checks():
    key, cert, chain = load_p12(_p12(KEY, CERT), "secret")
    assert cert == CERT and chain == []
    assert certificate_info(cert)["titulaire"] == "Signataire Test"
    assert certificate_info(cert)["numero_serie"] == "1A2B3C"
    with pytest.raises(CertificateError, match="mot de passe"):
        load_p12(_p12(KEY, CERT), "wrong")
    with pytest.raises(CertificateError, match="mot de passe"):
        load_p12(b"not a p12 file", "secret")
    cert_only = pkcs12.serialize_key_and_certificates(b"t", None, CERT, None,
                                                       serialization.BestAvailableEncryption(b"secret"))
    with pytest.raises(CertificateError, match="clé privée"):
        load_p12(cert_only, "secret")
    ec_key = ec.generate_private_key(ec.SECP256R1())
    with pytest.raises(CertificateError, match="RSA"):
        load_p12(_p12(ec_key, _cert(ec_key)), "secret")


def test_validity_window():
    assert validity_problem(CERT) is None
    assert "expiré" in validity_problem(_cert(KEY, days=(-30, -1)))
    assert "pas encore" in validity_problem(_cert(KEY, days=(2, 30)))


def test_stored_certificate_is_encrypted(monkeypatch):
    from efacture import certificat
    monkeypatch.setenv("SECRET_KEY", "k1")
    blob = certificat._encrypt(b"PKCS12-BYTES")
    assert b"PKCS12-BYTES" not in blob and certificat._decrypt(blob) == b"PKCS12-BYTES"
    assert certificat._encrypt(b"PKCS12-BYTES") != blob  # fresh nonce each time
    monkeypatch.setenv("SECRET_KEY", "k2")
    with pytest.raises(Exception):
        certificat._decrypt(blob)
