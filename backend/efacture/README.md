# E-Facture (El Fatoora / TTN)

- `teif.py` builds unsigned TEIF 1.8.8 XML for issued sales invoices and validates it.
- `teif-1.8.8-withoutSig.xsd11.xsd` is TTN's TEIF 1.8.8 schema (without signature, XSD 1.1 with its assertions), as distributed with
  the MIT-licensed validator https://github.com/ayoubgaouet/tn-einvoice-validator. Generated files are
  checked against it before download.
- Signing (XAdES, DigiGO / ANCE certificate) and upload happen on the El Fatoora platform.
