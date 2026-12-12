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

## Sending to TTN (web service)

With the connection set in Paramètres (environment, address, login and password TTN gives at
subscription in "Webservice" mode), the E-Facture page sends documents straight to TTN
(`ttn.py`): `saveEfact` with the signed file in base64, then `consultEfact` by document number.
TTN's reference (`generatedRef`, or `ReferenceTTN` of the `RefTtnVal` block) marks the document
submitted and TTN's returned file is kept; `listAcknowlegments` are TTN's rejection reasons. A
document still being processed is refreshed later. At most 20 documents per sending; the batch
stops at the first connection or credential error.

Never filed twice, never lost:
- a document is claimed atomically before it is sent (`efacture_ttn_statut = 'ENVOI'`): two
  clicks or two users at once deposit it once;
- after an error (TTN's answer lost, time-out) or a sending interrupted for over 10 minutes, TTN
  is asked first: a deposit it already holds (accepted or in progress) is adopted, not re-sent;
- once TTN gave a deposit id, only that deposit speaks for the document;
- a document validated or in progress at TTN cannot be put back "to submit", and a credit note
  submitted to El Fatoora cannot be cancelled (a new invoice corrects it).

TEIF text is cleaned of characters XML forbids (control characters pasted from a spreadsheet);
`tests/test_efacture_fuzz.py` checks random invoices built with the app's own line arithmetic.

TTN does not publish the answers' schema openly; the client reads them by local element names,
following open-source clients (tekru-labs/elfatoora-middleware, Apache-2.0; dammbil/Erp). Field
names must be confirmed on TTN's test platform before production.
