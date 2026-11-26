# Côté fournisseur : factures depuis les réceptions, règlements, avoirs, demandes de prix

Step 3 of bringing the Seafood distribution finance features into SOFEM, adapted to a metal-parts
workshop (steel sheets, profiles, consumables, sub-contracting). Steps 1–2: `VENTES_DEPUIS_STOCK.md`,
`CLIENTS_FINANCE.md`. Seafood-only items (port / fish-market purchases) were left out; small cash purchases
are a direct supplier invoice ("+ Facture Achat › Directe") paid in cash.

## Flow

```
Demande de prix (DP-) ──► offres ──► BC (prix convenus) ──► BR (réception par ligne, coulée/lot)
                                                              │  litige possible (non facturable)
                                                              ▼
                              Facture fournisseur depuis 1..n BR (n° fournisseur, total papier)
                                                              ▼
              Règlement (PF-): espèces / virement / chèque / traite / retenue à la source (RS-)
                              Avoir fournisseur (AVF-): retour de marchandise ou remise
```

## What each screen does

| Screen | What | API |
|---|---|---|
| Bons de réception › ✓ Réceptionner | A BC with several materials: quantity, unit price and heat/lot number **per line** (single-line BRs unchanged). The price agreed on the BC is proposed. | `PUT /api/achats/br/{id}/confirmer` (`lignes`) |
| Bons de réception › ⚠ Contester | Dispute with the supplier (grade, thickness, bent bars, short weight): the BR can't be invoiced until the dispute is lifted. Stock unchanged. | `POST/DELETE /api/achats/br/{id}/litige` |
| Factures achat › Facturer des réceptions | One supplier invoice for one or several confirmed BRs of a supplier: supplier's invoice number, total on the paper (gap shown), VAT per line (supplier default or company rate), timbre, due date = date + supplier's payment terms (30 days by default). A BR is invoiced once. | `GET /api/achats/br-a-facturer`, `POST /api/achats/fa/from-brs` |
| Factures achat › 💶 Régler / ↩ | Payment window / supplier credit note for that invoice. The old "Payer" is kept for invoices without a supplier record and now records a real payment. | `PUT /api/achats/fa/{id}/payer` |
| Règlement fournisseur (window) | Several means in one payment, split over invoices (empty = oldest due first). "À régler" on an invoice is what the payment settles on it, **withholding included**; the transfer proposed is the net. Cash ≥ `plafond_especes_fournisseur` (default 5 000 TND) asks for confirmation. Unallocated = advance. | `POST /api/achats/paiements` |
| Règlements fournisseurs › Échéancier | Invoices to pay by due date (90 days, overdue first) and cheques/traites issued not yet debited, grouped by week. | `GET /api/achats/echeancier` |
| › Règlements | List, use an advance on an invoice, cancel (managers). | `GET /api/achats/paiements`, `POST …/{id}/affecter`, `POST …/{id}/annuler` |
| › Effets émis | Cheques/traites issued: **Débité** or **Rejeté** (the rejected amount is taken back off the invoices: the supplier is owed again). | `GET /api/achats/effets`, `PUT /api/achats/paiements/lignes/{id}/effet` |
| › Avoirs fournisseurs | Goods sent back (stock out, from a lot) or price reduction; settles its invoice, the rest is credit with the supplier; cancel puts the goods back (managers). | `POST/GET /api/achats/avoirs`, `…/{id}/affecter`, `…/{id}/annuler` |
| › Retenues à la source | Withholding SOFEM made on its payments, by month (to declare), with the certificate PDF for the supplier. | `GET /api/achats/retenues`, `GET /api/achats/retenues/{id}/certificat` |
| › Balance fournisseurs | What SOFEM owes per supplier by age past due; Relevé = statement with running balance. | `GET /api/achats/balance-fournisseurs`, `GET /api/fournisseurs/{id}/releve`, `…/situation` |
| Demandes de prix | Materials + quantities asked to several suppliers; PDF request per supplier; type each offer (price, lead time); cheapest per line highlighted next to the last price paid; "Passer les commandes" makes one draft BC per chosen supplier with the agreed prices. | `/api/achats/demandes-prix` |
| Fournisseurs (form) | Payment terms (days), default VAT, "retenue à la source sur nos paiements" and its rate. | `PUT /api/fournisseurs/{id}` |

## Rules

- `factures_achat.montant_paye` = payment allocations (valid payments, the withholding included) + supplier
  credit notes allocated; breakdown in `montant_avoir`, `montant_retenue`. Status NEW → PARTIELLE → PAYEE is
  derived (`achats_finance.recompute_fa`).
- Withholding (RETENUE line): rate = supplier's rate, else setting `retenue_fournisseur_taux` (default 1 %),
  base = invoice TTC. One per invoice. **Rates and threshold to confirm with the accountant.**
- An issued cheque/traite settles the invoice when issued; cash flow counts it when the bank debits it.
- Cash flow (`/api/analytics/cashflow`): outflows are the supplier payment lines (cash/transfer on the day,
  cheques/traites when debited, not the withholding); old invoices marked paid without payment records still
  count as before. Pending = what is left on invoices + effets not debited.
- VAT return: invoices from receptions use their own VAT (their TTC also holds the timbre); supplier credit
  notes lower deductible VAT; receptions already invoiced are not counted again.
- Amounts in millimes (`NUMERIC(15,3)`); numbers PF-, RS-, AVF-, DP- per year.

## Next steps

4. Trésorerie: bank list, cash and bank accounts, movement ledger (customer and supplier payments feed it),
   transfers, cash count, bank and cash journals, échéancier both ways, period lock.
5. Charges: expenses and salaries feeding the treasury ledger; month closing.
