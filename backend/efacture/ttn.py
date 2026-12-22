"""
Client of TTN's El Fatoora web service (SOAP 1.1, service EfactService, namespace
http://services.elfatoura.tradenet.com.tn/):

    saveEfact(login, password, matricule, documentEfact)        sends one SIGNED TEIF file (base64)
    consultEfact(login, password, matricule, efactCriteria)     what TTN did with it, by document number:
        idSaveEfact, generatedRef (TTN reference), xmlContent (the file signed by TTN, with RefTtnVal),
        listAcknowlegments (TTN's rejection reasons)

TTN gives the address, login and password when the company subscribes to the "Webservice" mode
(test platform first). TTN does not publish the answers' schema openly: they are read leniently,
by local element names, the way the open-source clients do (tekru-labs/elfatoora-middleware,
dammbil/Erp). Field names are confirmed against TTN's test platform before production.

Network access goes through `_post`, replaced in the tests by a fake TTN.
"""
from __future__ import annotations

import base64
import re
import urllib.error
import urllib.request
from urllib.parse import urlparse
from dataclasses import dataclass, field
from typing import List, Optional
from xml.sax.saxutils import escape

from lxml import etree

from resilience import CircuitOpenError, classify_network_error, get_breaker, retry

NS = "http://services.elfatoura.tradenet.com.tn/"
PRODUCTION_URL = "http://elfatoura.tradenet.com.tn/ElfatouraServices/EfactService"
TIMEOUT_S = 40


class TtnError(Exception):
    """TTN could not be reached or refused the request (message in French, shown to the user)."""


class TtnUnavailable(TtnError):
    """TTN did not answer usefully (down, timed out, gateway error): a problem of the SERVICE, not a refusal.
    `maybe_sent`: the request may have reached TTN (False: it provably did not leave)."""

    def __init__(self, message: str, maybe_sent: bool = True):
        super().__init__(message)
        self.maybe_sent = maybe_sent


# A read-only call (consultEfact) is simply repeated. A deposit (saveEfact) is only repeated when the request
# never left: after a time-out it may already be filed, and the sending code adopts what TTN holds instead.
RETRY_DELAYS = (0.5, 1.5)
BREAKER_THRESHOLD = 5          # consecutive service failures before calls fail at once
BREAKER_RESET_S = 60           # then one probe call every minute
_GATEWAY_ERRORS = (502, 503, 504)


@dataclass
class TtnConfig:
    url: str
    login: str
    password: str
    matricule: str


@dataclass
class Depot:
    """One deposit of a document, as consultEfact describes it."""
    id: str = ""
    numero: str = ""
    reference: str = ""                 # generatedRef: TTN's reference once the file is validated
    xml_ttn: str = ""                   # the file returned by TTN (signed by TTN, with RefTtnVal)
    rejets: List[str] = field(default_factory=list)   # listAcknowlegments


def _envelope(cfg: TtnConfig, operation: str, body: str) -> bytes:
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        f'<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="{NS}">'
        f"<soapenv:Header/><soapenv:Body><ser:{operation}>"
        f"<login>{escape(cfg.login)}</login><password>{escape(cfg.password)}</password>"
        f"<matricule>{escape(cfg.matricule)}</matricule>{body}</ser:{operation}>"
        "</soapenv:Body></soapenv:Envelope>"
    ).encode("utf-8")


def _post(url: str, data: bytes) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Content-Type": "text/xml; charset=utf-8", "SOAPAction": '""'})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as res:  # noqa: S310 (URL set by an administrator)
            return res.status, res.read()
    except urllib.error.HTTPError as e:      # SOAP faults come back as HTTP 500 with a body
        return e.code, e.read()
    except Exception as e:  # noqa: BLE001
        raise TtnUnavailable(f"TTN injoignable ({e.__class__.__name__}: {str(e)[:150]})",
                             maybe_sent=classify_network_error(e))


def _local(el) -> str:
    return etree.QName(el).localname if isinstance(el.tag, str) else ""


def _text(el, name: str) -> str:
    for c in el:
        if _local(c) == name:
            return (c.text or "").strip()
    return ""


def _call(cfg: TtnConfig, operation: str, body: str, repeatable: bool = True):
    """One SOAP call with a circuit breaker per TTN host and bounded retries (see RETRY_DELAYS)."""
    envelope = _envelope(cfg, operation, body)
    breaker = get_breaker(f"ttn:{urlparse(cfg.url).hostname}", BREAKER_THRESHOLD, BREAKER_RESET_S)

    def once():
        status, raw = _post(cfg.url, envelope)
        try:
            doc = etree.fromstring(raw, parser=etree.XMLParser(resolve_entities=False, no_network=True))
        except Exception:  # noqa: BLE001
            text = re.sub(r"<[^>]+>", " ", raw.decode("utf-8", "replace"))
            msg = f"Réponse de TTN illisible (HTTP {status}) : {' '.join(text.split())[:200]}"
            raise (TtnUnavailable(msg) if status in _GATEWAY_ERRORS else TtnError(msg))
        fault = next((e for e in doc.iter() if _local(e) == "Fault"), None)
        if fault is not None:
            msg = next(((e.text or "").strip() for e in fault.iter() if _local(e) in ("faultstring", "Text") and (e.text or "").strip()), "")
            raise TtnError("TTN a refusé la demande : " + (msg or "erreur SOAP"))   # TTN answered: it is up
        if status >= 400:
            msg = f"Erreur HTTP {status} de TTN"
            raise (TtnUnavailable(msg) if status in _GATEWAY_ERRORS else TtnError(msg))
        return doc

    try:
        return retry(lambda: breaker.call(once, counts_as_failure=lambda e: isinstance(e, TtnUnavailable)),
                     delays=RETRY_DELAYS,
                     should_retry=lambda e: isinstance(e, TtnUnavailable) and (repeatable or not e.maybe_sent))
    except CircuitOpenError as e:
        raise TtnUnavailable(f"TTN indisponible : trop d'échecs récents, nouvel essai possible dans {e.retry_after} s",
                             maybe_sent=False)


def save_efact(cfg: TtnConfig, signed_xml: bytes) -> str:
    """Send one signed TEIF file. Returns TTN's answer text (often an id or a message)."""
    doc = _call(cfg, "saveEfact", f"<documentEfact>{base64.b64encode(signed_xml).decode()}</documentEfact>", repeatable=False)
    resp = next((e for e in doc.iter() if _local(e) == "saveEfactResponse"), None)
    if resp is None:
        return ""
    ret = next((c for c in resp if _local(c) == "return"), resp)
    return " ".join("".join(ret.itertext()).split())[:500]


def consult_efact(cfg: TtnConfig, numero: str) -> List[Depot]:
    """Deposits of a document by its number, most recent first."""
    doc = _call(cfg, "consultEfact", f"<efactCriteria><documentNumber>{escape(numero)}</documentNumber></efactCriteria>")
    resp = next((e for e in doc.iter() if _local(e) == "consultEfactResponse"), None)
    if resp is None:
        return []
    out = []
    for n in resp.iter():
        names = {_local(c) for c in n}
        if not names & {"documentNumber", "idSaveEfact"}:
            continue
        rejets = []
        for lst in (c for c in n if _local(c) == "listAcknowlegments"):
            for a in [lst, *lst.iter()]:
                msg = _text(a, "message")
                if msg:
                    code = _text(a, "code")
                    rejets.append(f"{code} : {msg}" if code else msg)
        xml_ttn = ""
        if _text(n, "xmlContent"):
            try:
                xml_ttn = base64.b64decode(_text(n, "xmlContent")).decode("utf-8")
            except Exception:  # noqa: BLE001
                xml_ttn = ""
        out.append(Depot(id=_text(n, "idSaveEfact"), numero=_text(n, "documentNumber"),
                         reference=_text(n, "generatedRef") or reference_in(xml_ttn), xml_ttn=xml_ttn,
                         rejets=list(dict.fromkeys(rejets))))
    return sorted(out, key=lambda d: int(d.id) if d.id.isdigit() else 0, reverse=True)


def reference_in(xml_ttn: str) -> str:
    """ReferenceTTN of the RefTtnVal block TTN adds to a validated file."""
    m = re.search(r"<(?:\w+:)?ReferenceTTN[^>]*>\s*([^<\s]+)\s*<", xml_ttn or "")
    return m.group(1) if m else ""


def check_connection(cfg: TtnConfig) -> None:
    """A harmless call (consult an unknown number): raises TtnError when the address or the
    credentials are wrong."""
    consult_efact(cfg, "SOFEM-TEST-CONNEXION")
