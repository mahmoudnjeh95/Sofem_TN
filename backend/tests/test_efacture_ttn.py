"""TTN web-service client (saveEfact / consultEfact): requests sent and answers read."""
import base64
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
import pytest  # noqa: E402
from lxml import etree  # noqa: E402

from efacture import ttn  # noqa: E402

CFG = ttn.TtnConfig(url="http://ttn.test/EfactService", login="sofem<&>", password="p@ss", matricule="1234567AAM000")
ENV = ('<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>{}</soap:Body></soap:Envelope>')


def fake(monkeypatch, answer: str, status=200):
    sent = []

    def _post(url, data):
        sent.append((url, data))
        return status, answer.encode()
    monkeypatch.setattr(ttn, "_post", _post)
    return sent


def test_save_efact_sends_credentials_and_the_signed_file_in_base64(monkeypatch):
    sent = fake(monkeypatch, ENV.format('<ns2:saveEfactResponse xmlns:ns2="http://services.elfatoura.tradenet.com.tn/">'
                                        '<return>4521</return></ns2:saveEfactResponse>'))
    assert ttn.save_efact(CFG, b"<TEIF>x</TEIF>") == "4521"
    url, body = sent[0]
    doc = etree.fromstring(body)
    op = doc.find(".//{http://services.elfatoura.tradenet.com.tn/}saveEfact")
    assert url == CFG.url and op is not None
    assert op.findtext("login") == "sofem<&>" and op.findtext("password") == "p@ss"   # escaped, then read back
    assert op.findtext("matricule") == "1234567AAM000"
    assert base64.b64decode(op.findtext("documentEfact")) == b"<TEIF>x</TEIF>"


def test_soap_fault_is_an_error_with_ttn_message(monkeypatch):
    fake(monkeypatch, ENV.format("<soap:Fault><faultcode>soap:Server</faultcode><faultstring>Login ou mot de passe incorrect"
                                 "</faultstring></soap:Fault>"), status=500)
    with pytest.raises(ttn.TtnError, match="Login ou mot de passe incorrect"):
        ttn.save_efact(CFG, b"<TEIF/>")


def test_unreadable_or_failed_answers(monkeypatch):
    fake(monkeypatch, "<html>Bad gateway</html", status=502)
    with pytest.raises(ttn.TtnError, match="illisible"):
        ttn.save_efact(CFG, b"<TEIF/>")
    fake(monkeypatch, ENV.format(""), status=503)
    with pytest.raises(ttn.TtnError, match="HTTP 503"):
        ttn.save_efact(CFG, b"<TEIF/>")


def test_unreachable_ttn_is_reported(monkeypatch):
    monkeypatch.setattr(ttn, "TIMEOUT_S", 2)
    with pytest.raises(ttn.TtnError, match="injoignable"):
        ttn.save_efact(ttn.TtnConfig("http://127.0.0.1:9/EfactService", "a", "b", "c"), b"<TEIF/>")


TTN_XML = ('<TEIF><InvoiceBody/><RefTtnVal><ReferenceTTN refID="I-88">TTN-2026-0001234</ReferenceTTN>'
           '<ReferenceDate><DateText format="ddMMyyHHmm">1212260930</DateText></ReferenceDate></RefTtnVal></TEIF>')


def test_consult_reads_reference_ttn_file_and_rejections_most_recent_first(monkeypatch):
    sent = fake(monkeypatch, ENV.format(
        '<ns2:consultEfactResponse xmlns:ns2="http://services.elfatoura.tradenet.com.tn/"><return>'
        '<items><item><documentNumber>FAC-2026-014</documentNumber><idSaveEfact>11</idSaveEfact>'
        '<listAcknowlegments><acknowledgment><code>E-12</code><message>Matricule client inconnu</message></acknowledgment>'
        '</listAcknowlegments></item>'
        f'<item><documentNumber>FAC-2026-014</documentNumber><idSaveEfact>12</idSaveEfact><generatedRef>TTN-2026-0001234</generatedRef>'
        f'<xmlContent>{base64.b64encode(TTN_XML.encode()).decode()}</xmlContent></item></items>'
        '</return></ns2:consultEfactResponse>'))
    depots = ttn.consult_efact(CFG, "FAC-2026-014")
    assert [d.id for d in depots] == ["12", "11"]
    assert depots[0].reference == "TTN-2026-0001234" and "RefTtnVal" in depots[0].xml_ttn and not depots[0].rejets
    assert depots[1].rejets == ["E-12 : Matricule client inconnu"] and not depots[1].reference
    op = etree.fromstring(sent[0][1]).find(".//{http://services.elfatoura.tradenet.com.tn/}consultEfact")
    assert op.findtext("efactCriteria/documentNumber") == "FAC-2026-014"


def test_consult_reference_from_the_ttn_file_when_generated_ref_is_absent(monkeypatch):
    fake(monkeypatch, ENV.format(
        '<consultEfactResponse><efactCriteria><documentNumber>AV-1</documentNumber><idSaveEfact>3</idSaveEfact>'
        f'<xmlContent>{base64.b64encode(TTN_XML.encode()).decode()}</xmlContent></efactCriteria></consultEfactResponse>'))
    assert ttn.consult_efact(CFG, "AV-1")[0].reference == "TTN-2026-0001234"


def test_consult_with_nothing_found(monkeypatch):
    fake(monkeypatch, ENV.format('<consultEfactResponse><return/></consultEfactResponse>'))
    assert ttn.consult_efact(CFG, "X") == []
