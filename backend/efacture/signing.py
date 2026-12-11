"""
XAdES-B signature of TEIF files, as TTN asks for it ("Spécifications Techniques Signature
Fournisseur V3.0" §5): one enveloped `ds:Signature Id="SigFrs"` at the end of <TEIF>,
exclusive canonicalisation, RSA-SHA256, SHA-256 digests.

    reference r-id-frs (URI="")   the invoice, minus any ds:Signature and RefTtnVal (two XPath
                                  transforms), exclusive-canonicalised
    reference #xades-SigFrs       the xades:SignedProperties (signing time, signer certificate,
                                  TTN's signature policy, claimed role)

The certificate comes from a PKCS#12 file (.p12 / .pfx) the administrator imports in
Paramètres. `verify` recomputes both digests and checks the signature value: it is what the
tests run on TTN's own signed sample, so the canonicalisation here is the one TTN uses.
"""
from __future__ import annotations

import base64
import hashlib
from datetime import datetime, timezone
from typing import List, Optional, Tuple

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.serialization import pkcs12
from lxml import etree

DS = "http://www.w3.org/2000/09/xmldsig#"
XADES = "http://uri.etsi.org/01903/v1.3.2#"
EXC_C14N = "http://www.w3.org/2001/10/xml-exc-c14n#"
RSA_SHA256 = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"
SHA256 = "http://www.w3.org/2001/04/xmlenc#sha256"
SHA1 = "http://www.w3.org/2000/09/xmldsig#sha1"
XPATH = "http://www.w3.org/TR/1999/REC-xpath-19991116"
# TTN's signature policy, as in TTN's signed sample.
POLICY_ID = "urn:2.16.788.1.2.1"
POLICY_DESCRIPTION = "Politique de signature de la facture electronique"
POLICY_HASH = "3J1oMkha+OAlm9hBNCcAS+/nbKokG8Gf9N3XPipP7yg="
POLICY_URI = ("http://www.tradenet.com.tn/portal/telechargerTelechargement?"
              "lien=Politique_de_Signature_de_la_facture_electronique.pdf")
SIG_ID = "SigFrs"
NS = {"ds": DS, "xades": XADES}


class CertificateError(ValueError):
    """The file or password cannot be used to sign (message in French, shown to the user)."""


# ── Certificate ─────────────────────────────────────────────────────────

def load_p12(data: bytes, password: str):
    """(private key, certificate, chain) of a .p12/.pfx file; CertificateError when unusable."""
    try:
        key, cert, chain = pkcs12.load_key_and_certificates(data, (password or "").encode() or None)
    except ValueError:
        raise CertificateError("Fichier illisible ou mot de passe incorrect (un fichier .p12 ou .pfx est attendu)")
    if key is None or cert is None:
        raise CertificateError("Le fichier ne contient pas de clé privée : exportez le certificat AVEC sa clé privée")
    if not isinstance(key, rsa.RSAPrivateKey):
        raise CertificateError("Clé non RSA : TTN demande une signature RSA-SHA256")
    pub = cert.public_key()
    if not isinstance(pub, rsa.RSAPublicKey) or pub.public_numbers() != key.public_key().public_numbers():
        raise CertificateError("La clé privée ne correspond pas au certificat")
    return key, cert, list(chain or [])


def _name(n: x509.Name) -> str:
    for oid in (x509.NameOID.COMMON_NAME, x509.NameOID.ORGANIZATION_NAME):
        v = n.get_attributes_for_oid(oid)
        if v:
            return str(v[0].value)
    return n.rfc4514_string()


def certificate_info(cert: x509.Certificate) -> dict:
    """What the settings page shows: holder, issuer, serial and validity (dates in UTC)."""
    return {
        "titulaire": _name(cert.subject),
        "sujet": cert.subject.rfc4514_string(),
        "emetteur": _name(cert.issuer),
        "numero_serie": format(cert.serial_number, "X"),
        "valide_du": cert.not_valid_before_utc.isoformat(),
        "valide_au": cert.not_valid_after_utc.isoformat(),
        "empreinte_sha256": cert.fingerprint(hashes.SHA256()).hex().upper(),
    }


def validity_problem(cert: x509.Certificate, now: Optional[datetime] = None) -> Optional[str]:
    now = now or datetime.now(timezone.utc)
    if now < cert.not_valid_before_utc:
        return "Le certificat n'est pas encore valide"
    if now > cert.not_valid_after_utc:
        return f"Le certificat a expiré le {cert.not_valid_after_utc:%d/%m/%Y} : importez le nouveau"
    return None


# ── Canonicalisation and digests ───────────────────────────────────────

def _c14n(node) -> bytes:
    return etree.tostring(node, method="c14n", exclusive=True, with_comments=False)


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def _invoice_digest(root) -> str:
    """Digest of reference r-id-frs: the document without ds:Signature and RefTtnVal elements."""
    copy = etree.fromstring(etree.tostring(root))
    for el in copy.xpath("//ds:Signature | //RefTtnVal", namespaces=NS):
        # The XPath transforms drop the element, not the text that follows it (its tail).
        parent, tail = el.getparent(), el.tail
        prev = el.getprevious()
        if tail:
            if prev is not None:
                prev.tail = (prev.tail or "") + tail
            else:
                parent.text = (parent.text or "") + tail
        parent.remove(el)
    return _b64(hashlib.sha256(_c14n(copy)).digest())


def _der_len(n: int) -> bytes:
    if n < 0x80:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(b)]) + b


def _der(tag: int, body: bytes) -> bytes:
    return bytes([tag]) + _der_len(len(body)) + body


def _issuer_serial_v2(cert: x509.Certificate) -> str:
    """IssuerSerial ::= SEQUENCE { issuer GeneralNames (directoryName [4]), serialNumber INTEGER }."""
    issuer = cert.issuer.public_bytes()
    serial = cert.serial_number
    s = serial.to_bytes((serial.bit_length() + 8) // 8 or 1, "big", signed=False)
    general_names = _der(0x30, _der(0xA4, issuer))
    return _b64(_der(0x30, general_names + _der(0x02, s)))


# ── Signing ─────────────────────────────────────────────────────────────

def _el(parent, ns, tag, text=None, **attrs):
    e = etree.SubElement(parent, f"{{{ns}}}{tag}", **attrs)
    if text is not None:
        e.text = text
    return e


def sign_teif(xml: bytes, key, cert: x509.Certificate, chain: List[x509.Certificate] = (),
              role: str = "CEO", signing_time: Optional[datetime] = None) -> bytes:
    """The TEIF file with its XAdES-B signature (UTF-8, XML declaration kept)."""
    root = etree.fromstring(xml)
    if root.xpath("//ds:Signature", namespaces=NS):
        raise ValueError("Le fichier est déjà signé")
    signing_time = (signing_time or datetime.now(timezone.utc)).astimezone(timezone.utc)

    sig = etree.SubElement(root, f"{{{DS}}}Signature", nsmap={"ds": DS}, Id=SIG_ID)
    si = _el(sig, DS, "SignedInfo")
    _el(si, DS, "CanonicalizationMethod", Algorithm=EXC_C14N)
    _el(si, DS, "SignatureMethod", Algorithm=RSA_SHA256)
    ref = _el(si, DS, "Reference", Id="r-id-frs", Type="", URI="")
    tr = _el(ref, DS, "Transforms")
    _el(_el(tr, DS, "Transform", Algorithm=XPATH), DS, "XPath", "not(ancestor-or-self::ds:Signature)")
    _el(_el(tr, DS, "Transform", Algorithm=XPATH), DS, "XPath", "not(ancestor-or-self::RefTtnVal)")
    _el(tr, DS, "Transform", Algorithm=EXC_C14N)
    _el(ref, DS, "DigestMethod", Algorithm=SHA256)
    doc_digest = _el(ref, DS, "DigestValue")
    pref = _el(si, DS, "Reference", Type="http://uri.etsi.org/01903#SignedProperties", URI=f"#xades-{SIG_ID}")
    _el(_el(pref, DS, "Transforms"), DS, "Transform", Algorithm=EXC_C14N)
    _el(pref, DS, "DigestMethod", Algorithm=SHA256)
    props_digest = _el(pref, DS, "DigestValue")
    value = _el(sig, DS, "SignatureValue", Id=f"value-{SIG_ID}")
    x509data = _el(_el(sig, DS, "KeyInfo"), DS, "X509Data")
    for c in [cert, *chain]:
        _el(x509data, DS, "X509Certificate", _b64(c.public_bytes(serialization.Encoding.DER)))

    obj = _el(sig, DS, "Object")
    qp = etree.SubElement(obj, f"{{{XADES}}}QualifyingProperties", nsmap={"xades": XADES}, Target=f"#{SIG_ID}")
    sp = _el(qp, XADES, "SignedProperties", Id=f"xades-{SIG_ID}")
    ssp = _el(sp, XADES, "SignedSignatureProperties")
    _el(ssp, XADES, "SigningTime", signing_time.strftime("%Y-%m-%dT%H:%M:%SZ"))
    c = _el(_el(_el(ssp, XADES, "SigningCertificateV2"), XADES, "Cert"), XADES, "CertDigest")
    _el(c, DS, "DigestMethod", Algorithm=SHA1)
    _el(c, DS, "DigestValue", _b64(hashlib.sha1(cert.public_bytes(serialization.Encoding.DER)).digest()))
    _el(c.getparent(), XADES, "IssuerSerialV2", _issuer_serial_v2(cert))
    pid = _el(_el(ssp, XADES, "SignaturePolicyIdentifier"), XADES, "SignaturePolicyId")
    sid = _el(pid, XADES, "SigPolicyId")
    _el(sid, XADES, "Identifier", POLICY_ID, Qualifier="OIDasURN")
    _el(sid, XADES, "Description", POLICY_DESCRIPTION)
    ph = _el(pid, XADES, "SigPolicyHash")
    _el(ph, DS, "DigestMethod", Algorithm=SHA256)
    _el(ph, DS, "DigestValue", POLICY_HASH)
    _el(_el(_el(pid, XADES, "SigPolicyQualifiers"), XADES, "SigPolicyQualifier"), XADES, "SPURI", POLICY_URI)
    _el(_el(_el(ssp, XADES, "SignerRoleV2"), XADES, "ClaimedRoles"), XADES, "ClaimedRole", (role or "CEO").strip()[:100])
    dof = _el(_el(sp, XADES, "SignedDataObjectProperties"), XADES, "DataObjectFormat", ObjectReference="#r-id-frs")
    _el(dof, XADES, "MimeType", "application/octet-stream")

    doc_digest.text = _invoice_digest(root)
    props_digest.text = _b64(hashlib.sha256(_c14n(sp)).digest())
    value.text = _b64(key.sign(_c14n(si), padding.PKCS1v15(), hashes.SHA256()))
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8")


# ── Verification ────────────────────────────────────────────────────────

def verify(xml: bytes) -> Tuple[bool, List[str]]:
    """Recompute both digests and check the signature value with the first certificate of KeyInfo."""
    root = etree.fromstring(xml)
    sigs = root.xpath("/TEIF/ds:Signature", namespaces=NS)
    if len(sigs) != 1:
        return False, [f"{len(sigs)} signature(s) : une seule attendue"]
    sig, errors = sigs[0], []
    if sig.get("Id") != SIG_ID:
        errors.append("Id de signature différent de SigFrs")
    si = sig.find("ds:SignedInfo", NS)
    doc_ref = si.find("ds:Reference[@URI='']", NS)
    if doc_ref is None or doc_ref.findtext("ds:DigestValue", namespaces=NS) != _invoice_digest(root):
        errors.append("Empreinte de la facture incorrecte")
    sp = sig.find(f".//xades:SignedProperties[@Id='xades-{SIG_ID}']", NS)
    prop_ref = si.find(f"ds:Reference[@URI='#xades-{SIG_ID}']", NS)
    if sp is None or prop_ref is None or \
            prop_ref.findtext("ds:DigestValue", namespaces=NS) != _b64(hashlib.sha256(_c14n(sp)).digest()):
        errors.append("Empreinte des propriétés signées incorrecte")
    der = base64.b64decode(sig.findtext(".//ds:X509Certificate", namespaces=NS) or "")
    try:
        cert = x509.load_der_x509_certificate(der)
        cert.public_key().verify(base64.b64decode(sig.findtext("ds:SignatureValue", namespaces=NS) or ""),
                                 _c14n(si), padding.PKCS1v15(), hashes.SHA256())
    except Exception:
        errors.append("Valeur de signature invalide")
    return not errors, errors
