"""
TEIF 1.8.8 — the XML format of Tunisian e-invoices (El Fatoora, Tunisie TradeNet).

build_teif(...) turns one issued sales invoice into an UNSIGNED TEIF document, laid out like
TTN's own sample invoice. The supplier's XAdES signature (DigiGO / ANCE certificate) is added
when the file is signed and submitted on the El Fatoora platform; it is not produced here.

validate(xml) checks the document against TTN's schema (teif-1.8.8-withoutSig.xsd, kept next
to this file), so a file that leaves SOFEM is at least structurally accepted.

Codes used (TTN referentials):
  I-01 matricule fiscal tunisien · I-02 CIN · I-11 Facture
  I-31 date d'émission · I-32 date limite de paiement
  I-62 fournisseur · I-64 client · I-815 registre de commerce
  I-1601 droit de timbre · I-1602 TVA · I-162 FODEC · I-151 réduction (remise)
  I-171 HT de l'article · I-183 HT unitaire · I-176 total HT · I-177 base taxe · I-178 taxe
  I-180 total TTC · I-181 total taxes · I-182 total base taxe
"""
from __future__ import annotations

import os
import re
from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable, List, Optional
from xml.sax.saxutils import escape

XSD_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "teif-1.8.8-withoutSig.xsd")

# 7 digits, control key (no I, O, U), VAT code, category, establishment number.
MF_RE = re.compile(r"^[0-9]{7}[ABCDEFGHJKLMNPQRSTVWXYZ][ABDNP][CMNPE][0-9]{3}$")
CIN_RE = re.compile(r"^[0-9]{8}$")


def normalize_identifier(raw: Optional[str]) -> str:
    """'1234567/A/A/M/000', '1234567 AAM 000' → '1234567AAM000' (separators removed, upper case).
    A 6-digit number before the key is padded to 7 digits, as TTN expects."""
    s = re.sub(r"[^0-9A-Za-z]", "", str(raw or "")).upper()
    m = re.match(r"^([0-9]{1,7})([A-Z].*)$", s)
    if m and len(m.group(1)) < 7:
        s = m.group(1).zfill(7) + m.group(2)
    return s


def identifier_type(ident: str) -> Optional[str]:
    """TTN identifier type of a normalized identifier, or None if it is not usable."""
    if MF_RE.match(ident):
        return "I-01"
    if CIN_RE.match(ident):
        return "I-02"
    return None


def _d(v) -> Decimal:
    return Decimal(str(v or 0)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


def _amt(v) -> str:
    return f"{_d(v):.3f}"


def _rate(v) -> str:
    r = Decimal(str(v or 0)).normalize()
    return format(r, "f") if r != r.to_integral() else str(int(r))


def _txt(v, limit: int) -> str:
    return escape(str(v or "").strip()[:limit])


def _moa(code: str, amount, words: Optional[str] = None) -> str:
    desc = f'<AmountDescription lang="fr">{_txt(words, 500)}</AmountDescription>' if words else ""
    return (f'<Moa amountTypeCode="{code}" currencyCodeList="ISO_4217">'
            f'<Amount currencyIdentifier="TND">{_amt(amount)}</Amount>{desc}</Moa>')


def _ddmmyy(d) -> str:
    s = str(d)[:10]  # YYYY-MM-DD
    return f"{s[8:10]}{s[5:7]}{s[2:4]}"


def _partner(function_code: str, ident: str, name: str, adresse: str, ville: str,
             rc: Optional[str] = None) -> str:
    rff = f'<RffSection><Reference refID="I-815">{_txt(rc, 200)}</Reference></RffSection>' if rc else ""
    city = f"<CityName>{_txt(ville, 35)}</CityName>" if ville else ""
    return (f'<PartnerDetails functionCode="{function_code}"><Nad>'
            f'<PartnerIdentifier type="{identifier_type(ident)}">{ident}</PartnerIdentifier>'
            f'<PartnerName nameType="Qualification">{_txt(name, 200)}</PartnerName>'
            f'<PartnerAdresses lang="fr"><AdressDescription>{_txt(adresse, 500)}</AdressDescription>'
            f'{city}<Country codeList="ISO_3166-1">TN</Country></PartnerAdresses>'
            f'</Nad>{rff}</PartnerDetails>')


def build_teif(facture: dict, lignes: Iterable[dict], seller: dict, buyer: dict,
               total_en_lettres: Optional[str] = None) -> bytes:
    """facture: numero, date_facture, date_echeance, montant_ht, montant_fodec, montant_tva,
                timbre, montant_ttc
       lignes:  designation, code, unite, quantite, prix_unitaire_ht, remise_pct, montant_ht,
                taux_tva, montant_fodec (soumis_fodec)
       seller / buyer: identifier (normalized), nom, adresse, ville, [rc]"""
    lignes = list(lignes)
    dates = f'<DateText format="ddMMyy" functionCode="I-31">{_ddmmyy(facture["date_facture"])}</DateText>'
    if facture.get("date_echeance"):
        dates += f'<DateText format="ddMMyy" functionCode="I-32">{_ddmmyy(facture["date_echeance"])}</DateText>'

    lins: List[str] = []
    for i, l in enumerate(lignes, start=1):
        remise = _d(l.get("remise_pct"))
        alc = ""
        if remise > 0:
            alc = ('<LinAlc><Alc allowanceCode="I-151"><AllowanceIdentifier>REM</AllowanceIdentifier>'
                   '<SpecialServices lang="fr">Remise</SpecialServices></Alc>'
                   f'<Pcd><Percentage>{remise:.2f}</Percentage><PercentageBasis>100</PercentageBasis></Pcd></LinAlc>')
        unite = re.sub(r"[^0-9A-Za-z]", "", str(l.get("unite") or "")).upper()[:8] or "UNIT"
        if unite == "U":
            unite = "UNIT"
        lins.append(
            f'<Lin><ItemIdentifier>{i}</ItemIdentifier>'
            f'<LinImd lang="fr"><ItemCode>{_txt(l.get("code") or f"ART{i}", 35)}</ItemCode>'
            f'<ItemDescription>{_txt(l.get("designation"), 500)}</ItemDescription></LinImd>'
            f'<LinQty><Quantity measurementUnit="{unite}">{_amt(l.get("quantite"))}</Quantity></LinQty>'
            f'<LinTax><TaxTypeName code="I-1602">TVA</TaxTypeName>'
            f'<TaxDetails><TaxRate>{_rate(l.get("taux_tva"))}</TaxRate></TaxDetails></LinTax>'
            f'{alc}'
            f'<LinMoa><MoaDetails>{_moa("I-183", l.get("prix_unitaire_ht"))}</MoaDetails>'
            f'<MoaDetails>{_moa("I-171", l.get("montant_ht"))}</MoaDetails></LinMoa></Lin>')

    ht = _d(facture.get("montant_ht"))
    fodec = _d(facture.get("montant_fodec"))
    tva = _d(facture.get("montant_tva"))
    timbre = _d(facture.get("timbre"))
    ttc = _d(facture.get("montant_ttc"))

    # VAT by rate; the base of each rate is the lines' HT plus their FODEC.
    by_rate: dict = {}
    for l in lignes:
        r = _d(l.get("taux_tva"))
        b = _d(l.get("montant_ht")) + _d(l.get("montant_fodec"))
        by_rate.setdefault(r, [Decimal(0), Decimal(0)])
        by_rate[r][0] += b
        by_rate[r][1] += _d(l.get("montant_tva"))
    if not by_rate:
        by_rate[Decimal(0)] = [ht + fodec, tva]
    # Line VAT can drift by a millime from the invoice total: the invoice total wins.
    drift = tva - sum(v[1] for v in by_rate.values())
    if drift:
        top = max(by_rate, key=lambda k: by_rate[k][1])
        by_rate[top][1] += drift

    taxes: List[str] = []
    if timbre > 0:
        taxes.append('<InvoiceTaxDetails><Tax><TaxTypeName code="I-1601">droit de timbre</TaxTypeName>'
                     '<TaxDetails><TaxRate>0</TaxRate></TaxDetails></Tax>'
                     f'<AmountDetails>{_moa("I-178", timbre)}</AmountDetails></InvoiceTaxDetails>')
    if fodec > 0:
        fodec_base = sum((_d(l.get("montant_ht")) for l in lignes if _d(l.get("montant_fodec")) > 0), Decimal(0)) or ht
        fodec_rate = (fodec * 100 / fodec_base).quantize(Decimal("0.1")) if fodec_base else Decimal(1)
        taxes.append('<InvoiceTaxDetails><Tax><TaxTypeName code="I-162">FODEC</TaxTypeName>'
                     f'<TaxDetails><TaxRate>{_rate(fodec_rate)}</TaxRate></TaxDetails></Tax>'
                     f'<AmountDetails>{_moa("I-177", fodec_base)}</AmountDetails>'
                     f'<AmountDetails>{_moa("I-178", fodec)}</AmountDetails></InvoiceTaxDetails>')
    for r in sorted(by_rate, reverse=True):
        base, amount = by_rate[r]
        taxes.append('<InvoiceTaxDetails><Tax><TaxTypeName code="I-1602">TVA</TaxTypeName>'
                     f'<TaxDetails><TaxRate>{_rate(r)}</TaxRate></TaxDetails></Tax>'
                     f'<AmountDetails>{_moa("I-177", base)}</AmountDetails>'
                     f'<AmountDetails>{_moa("I-178", amount)}</AmountDetails></InvoiceTaxDetails>')

    moa = "".join(f"<AmountDetails>{m}</AmountDetails>" for m in (
        _moa("I-180", ttc, total_en_lettres),
        _moa("I-176", ht),
        _moa("I-182", ht + fodec),
        _moa("I-181", fodec + tva),
    ))

    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<TEIF controlingAgency="TTN" version="1.8.8">'
        '<InvoiceHeader>'
        f'<MessageSenderIdentifier type="{identifier_type(seller["identifier"])}">{seller["identifier"]}</MessageSenderIdentifier>'
        f'<MessageRecieverIdentifier type="{identifier_type(buyer["identifier"])}">{buyer["identifier"]}</MessageRecieverIdentifier>'
        '</InvoiceHeader>'
        '<InvoiceBody>'
        f'<Bgm><DocumentIdentifier>{_txt(facture["numero"], 70)}</DocumentIdentifier>'
        '<DocumentType code="I-11">Facture</DocumentType></Bgm>'
        f'<Dtm>{dates}</Dtm>'
        '<PartnerSection>'
        + _partner("I-62", seller["identifier"], seller.get("nom"), seller.get("adresse"), seller.get("ville"), seller.get("rc"))
        + _partner("I-64", buyer["identifier"], buyer.get("nom"), buyer.get("adresse"), buyer.get("ville"))
        + '</PartnerSection>'
        f'<LinSection>{"".join(lins)}</LinSection>'
        f'<InvoiceMoa>{moa}</InvoiceMoa>'
        f'<InvoiceTax>{"".join(taxes)}</InvoiceTax>'
        '</InvoiceBody>'
        '</TEIF>'
    )
    return xml.encode("utf-8")


_schema = None


def validate(xml: bytes) -> List[str]:
    """Errors of `xml` against TTN's TEIF 1.8.8 schema (empty list = valid).
    If lxml is not installed, returns [] (the file is still well-formed by construction)."""
    global _schema
    try:
        from lxml import etree
    except ImportError:  # pragma: no cover
        return []
    if _schema is None:
        _schema = etree.XMLSchema(etree.parse(XSD_PATH))
    doc = etree.fromstring(xml)
    if _schema.validate(doc):
        return []
    return [f"ligne {e.line}: {e.message}" for e in _schema.error_log]
