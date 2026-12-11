# E-Facture (El Fatoora / TTN)

- `teif.py` builds unsigned TEIF 1.8.8 XML for issued sales invoices and validates it.
- `teif-1.8.8-withoutSig.xsd11.xsd` is TTN's TEIF 1.8.8 schema (without signature, XSD 1.1 with its assertions), as distributed with
  the MIT-licensed validator https://github.com/ayoubgaouet/tn-einvoice-validator. Generated files are
  checked against it before download.
- Signing (XAdES, DigiGO / ANCE certificate) and upload happen on the El Fatoora platform.

## Signature (XAdES-B)

An administrator can import the company's signing certificate (`.p12` / `.pfx` with its private
key) in Paramètres. From then on every TEIF file is signed before it is handed out
(`signing.py`), following TTN's *Spécifications Techniques Signature Fournisseur V3.0*: one
`ds:Signature Id="SigFrs"`, exclusive c14n, RSA-SHA256, the `r-id-frs` reference with the two
XPath transforms (signature and `RefTtnVal` left out), the `xades:SignedProperties` with TTN's
signature policy. Each signed file is checked against `teif-1.8.8-withSig.xsd11.xsd` and its
signature is verified again before it leaves the server. The signing was also checked with
`xmlsec1 --verify` (both references valid).

The certificate and its password are stored encrypted (AES-256-GCM, key derived from
`SECRET_KEY`) in `efacture_certificat` and never returned by the API. A DigiGo certificate
(remote signing, key held by TunTrust) cannot be exported, so it cannot be imported here.

`xmldsig-core-schema.xsd` is the W3C XML Signature schema, referenced locally by the signed
TEIF schema so validation never downloads anything.
