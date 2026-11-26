# Côté client : avoirs, retenue à la source, abandons, remboursements, soldes d'ouverture, plafond

Step 2 of bringing the Seafood distribution finance features into SOFEM (step 1: `VENTES_DEPUIS_STOCK.md`).
Payments with several means (cash + cheque + traite in one règlement) already existed
(`POST /api/encaissements/batch`).

## How an invoice is settled

`factures.montant_paye` is everything that settles the invoice:

```
montant_paye = cash payments (encaissements, chèques, traites, espèces)
             + credit notes allocated (avoir_affectations)
             + withholding made by the customer (retenues_clients, expected or received)
             + write-offs (abandons_creances)
```

The non-cash parts are also stored in `montant_avoir`, `montant_retenue`, `montant_abandon`.
`tresorerie._recompute_facture_paid` does the sum, so every screen that reads
"reste = TTC − payé" (créances, échéanciers, open invoices, statuses) stays right.
A draft invoice stays BROUILLON until cash arrives; issuing it (ENVOYEE) applies what is already recorded.
The "Total encaissé" card counts cash only, with credit notes / withholding / write-offs shown below it.

## Avoirs (credit notes) — `AV-YYYY-NNN`

| What | Screen | API |
|---|---|---|
| Create | Factures › ↩ on an issued invoice | `GET /api/avoirs/preparation/{facture_id}`, `POST /api/avoirs` |
| List, PDF | Factures › Avoirs tab | `GET /api/avoirs`, `GET /api/avoirs/{id}`, `GET /api/avoirs/{id}/pdf` |
| Use the credit on another invoice | Avoirs tab › Affecter, Créances detail | `POST /api/avoirs/{id}/affecter` |
| Cancel (managers) | Avoirs tab › ◌ | `POST /api/avoirs/{id}/annuler` |

- Invoice with lines: per line, quantity and unit price (≤ invoiced price) and what happens to the goods:
  **Remettre en stock** (ENTREE movements on the lots the BL line took, last taken first),
  **Perte** (came back, thrown away: no movement, cost kept), **Aucun retour** (price correction).
  Goods returned ≤ quantity invoiced; HT credited ≤ the line's HT.
- Invoice without lines (OF, opening balance): one amount HT + VAT rate.
- The timbre is never credited. The credit note settles its own invoice first; the rest is customer credit.
- An avoir is never edited. Cancelling takes returned goods out of stock again (refused if they were sold),
  and is refused once part of it was refunded.
- An invoice with valid credit notes or write-offs can't be cancelled.
- VAT return: credit notes of the month lower the VAT collected (negative rows in the detail).

## Retenue à la source (withholding made by the customer)

- Client flag **"Le client retient l'impôt à la source"** (`clients.soumis_retenue`).
- On an invoice for such a client with TTC (without timbre) ≥ threshold, the withholding expected is
  recorded automatically: rate × base. Settings: `retenue_source_taux` (default 1 %),
  `retenue_source_seuil` (default 1 000 DT). Rates to be confirmed with the accountant.
- It settles that part of the invoice at once (the customer pays the net). The invoice PDF shows
  "Retenue à la source" and "Net à payer".
- Factures › Retenues tab: **Certificat reçu** records the certificate number (→ RECU); amount can be corrected.
- API: `GET/POST /api/retenues`, `PUT /api/retenues/{id}`, `POST /api/retenues/{id}/annuler`.

## Abandon de créance (write-off) — `AB-YYYY-NNN`

Managers only, with a reason: Factures › ✂ (`POST /api/factures/{id}/abandon`), cancellable
(`POST /api/abandons/{id}/annuler`).

## Remboursements (refunds) — `RB-YYYY-NNN`

Give back money from a credit note's credit or from an advance (payment not allocated), never more than
what is left. Avoirs tab › Rembourser, Créances detail › Avances › Rembourser.
`POST /api/remboursements`, cancel `POST /api/remboursements/{id}/annuler` (managers).
Advances shown in Encaissements subtract refunds.

## Soldes d'ouverture — `OUV-YYYY-NNN`

Factures › "+ Solde d'ouverture" (managers): what a customer owed before SOFEM. An open item payments
and credit notes can settle; no VAT; left out of the VAT return. `POST /api/factures/ouverture`.

## Plafond de crédit (credit limit)

- Client fields: **Plafond de crédit** (empty = no limit) and **Délai de paiement** (empty = company
  default; used for the due date of invoices from BLs).
- **Encours** = what is left on issued invoices + drafts + delivered stock BLs not invoiced yet.
- Checked **on the server** when a stock BL is delivered: encours + this delivery > plafond → refused (409).
  An ADMIN/MANAGER can force it (`forcer: true`); the forced delivery is written in the activity log.
- The BL editor and the Créances detail show encours, plafond, customer credit and certificates expected
  (`GET /api/clients/{id}/situation`).

## Next steps

3. Supplier side: FA from several BRs with a due date, supplier payments and schedule, supplier credit
   notes and returns, supplier balance, BR contest and revisions, price requests, cash purchases.
4. Trésorerie: bank list, cash and bank accounts, movement ledger, transfers, cash count, journals,
   échéancier both ways, period lock.
5. Charges: expenses and salaries feeding the treasury ledger; month closing.
