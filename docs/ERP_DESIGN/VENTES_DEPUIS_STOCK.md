# Ventes depuis le stock (négoce / distribution)

Step 1 of bringing the Seafood distribution finance features into SOFEM. Before this,
every BL and invoice had to come from a production order (OF). Now a sale can be made
straight from stock.

## Flow

```
Commande client ──► BL "STOCK" (brouillon) ──► Valider = sortie de stock par lot ──► Facture (1..n BL)
Vente directe  ──┘
```

| Step | Screen | API |
|---|---|---|
| Link a product to the stocked article it sells, set its VAT % and FODEC | Produits › ✎ ("Vente depuis le stock") | `PUT /api/produits/{id}` (`materiau_id`, `taux_tva`, `soumis_fodec`) |
| Stock by lot, in exit order | BL editor, BL detail | `GET /api/bl/stock/disponible?produit_id=` |
| Direct sale (draft BL) | Bons de livraison › "+ Vente depuis le stock" | `POST /api/bl/stock` |
| BL with what is left on a commande | Commandes client › "🚚 Livrer du stock" | `POST /api/bl/from-commande/{id}`, `GET /api/bl/commande/{id}/restes` |
| Edit a draft | BL detail › Modifier | `PUT /api/bl/{id}/lignes` |
| Deliver (in full or in part) | BL detail › "Valider la livraison" | `POST /api/bl/{id}/valider` |
| Cancel (stock goes back to the same lots) | BL detail › "Annuler le BL" | `POST /api/bl/{id}/annuler-stock` (also `PUT /api/bl/{id}/cancel`) |
| Invoice one or several BLs of a customer | Factures vente › "Facturer des bons de livraison" | `GET /api/factures/bl-a-facturer`, `POST /api/factures/estimate-bls`, `POST /api/factures/from-bls` |
| PDFs | BL: PDF / PDF avec prix · Facture: 🖨 | `GET /api/bl/{id}/pdf[?avec_prix=1]`, `GET /api/factures/{id}/pdf` |

## Rules

- **Lots, first to expire leaves first (FEFO).** Lot stock = ENTREE − SORTIE per (article, lot) in
  `mouvements_stock`. Expired lots are never sold. Stock without a lot (older movements) is the
  "sans lot" bucket, taken after the lots. The user may also choose the lots of a line.
- **One transaction per delivery.** Validation locks the articles, takes the lots, writes one SORTIE
  movement and one `bl_ligne_lots` row per lot taken, and stores the cost of each line (margin).
  If one line is short of stock, nothing is posted.
- **Partial delivery.** A delivered quantity below the BL quantity gives `LIVRE_PARTIEL`; the rest
  stays to deliver on the commande (a new BL from the commande proposes it).
- **A draft BL reserves** its quantities against the commande, so two drafts can't both take the rest.
- **Validated BLs are not edited.** Cancelling one puts the same lots back (ENTREE movements). A BL on
  an active invoice can't be cancelled: cancel the invoice first (credit notes come in step 2).
- **VAT per line.** Each line carries the product's VAT % (company default when empty) and FODEC flag.
  An invoice can mix rates; the PDF prints a VAT recap per rate. TVA = (HT + FODEC) × rate. The timbre
  is added once per invoice.
- **A BL is invoiced at most once.** Deleting a draft invoice or cancelling an invoice frees its BLs.
- **Commande status** (production / facturation / paiement) counts stock deliveries and BL invoices
  as well as OFs.
- OF-based BLs and invoices are unchanged.

## Tables

`bl_lignes`, `bl_ligne_lots`, `facture_lignes`; new columns on `produits` (`materiau_id`, `taux_tva`,
`soumis_fodec`), `bons_livraison` (`type_bl`, `commande_id`, `facture_id`, amounts, `cout_total`,
`valide_le`, `valide_par`), `factures.source` ('OF' | 'BL'), `mouvements_stock.date_expiration`
(also written by BR confirmation). All created by the idempotent migrations in `backend/main.py`.

## Next steps (from the gap analysis against Seafood_distrubion)

2. ~~Customer side~~ — done, see `CLIENTS_FINANCE.md`. (Was: credit notes, withholding tax, payments with several
   means, credit limit, write-offs and refunds, opening balances.
3. Supplier side: FA from several BRs with a due date, supplier payments and schedule, supplier credit
   notes and returns, supplier balance, BR contest and revisions, price requests, cash purchases.
4. Trésorerie: bank list, cash and bank accounts, movement ledger, transfers, cash count, journals,
   échéancier both ways, period lock.
5. Charges: expenses and salaries feeding the treasury ledger; month closing.
