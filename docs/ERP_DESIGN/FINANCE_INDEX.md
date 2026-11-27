# Module finance SOFEM — vue d'ensemble

Finance features brought from the Seafood distribution project into SOFEM, adapted to a metal-parts workshop
(construction de pièces métalliques). Five steps, each with its own note:

| Step | Note | Screens |
|---|---|---|
| 1. Ventes depuis le stock | `VENTES_DEPUIS_STOCK.md` | Bons de livraison (vente depuis le stock, lots), Factures vente (facturer des BL), Produits (article de stock, TVA, FODEC) |
| 2. Côté client | `CLIENTS_FINANCE.md` | Factures vente (avoirs, retenues, remboursements, abandons, soldes d'ouverture), Clients (plafond, délai, retenue), Créances |
| 3. Côté fournisseur | `ACHATS_FINANCE.md` | Bons de réception (par ligne, litige), Factures achat (depuis BR, régler, avoir), Règlements fournisseurs, Demandes de prix, Fournisseurs |
| 4. Trésorerie | `TRESORERIE.md` | Comptes & Caisse (comptes, journal, virements, arrêtés, rapprochement, échéancier, période clôturée) |
| 5. Charges, paie, clôture | `CHARGES_PAIE_CLOTURE.md` | Charges, Paie, Clôture mensuelle |

## How the pieces fit

```
Ventes ──► facture ──► règlement client ─┐
Achats ──► facture fournisseur ──► règlement fournisseur ─┤
Charges ──► paiement ─────────────────────┤──► journal de trésorerie (comptes, rapprochement, échéancier)
Paie ──► avances / salaires payés ────────┘
                         │
                         ▼
             Clôture mensuelle ──► période verrouillée
```

- Every amount is in TND with 3 decimals; documents are numbered PREFIX-YYYY-NNN.
- Corrections are new records (avoir, contrepassation, annulation with a reason), never edits of an issued document.
- Settings to confirm with the accountant are in **Paramètres › Finance** and **Paramètres › Paie**:
  withholding rates and threshold, cash-payment limit, supplier payment terms, expense approval threshold, CNSS rates.
- Before go-live: opening balance of each cash box / bank account, opening balances of customers (Factures vente ›
  "+ Solde d'ouverture"), product ↔ stock article links, employees' base salaries.
