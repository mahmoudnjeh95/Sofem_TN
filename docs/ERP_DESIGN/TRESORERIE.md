# Trésorerie : comptes, journal, virements, arrêtés de caisse, rapprochement, échéancier, période clôturée

Step 4 of bringing the Seafood distribution finance features into SOFEM (steps 1–3:
`VENTES_DEPUIS_STOCK.md`, `CLIENTS_FINANCE.md`, `ACHATS_FINANCE.md`). The existing Trésorerie page
(chèques, traites, espèces, bordereaux de remise, scan) is unchanged; the new page **Finance › Comptes & Caisse**
adds the accounts and their balances.

## How the ledger is fed

`mouvements_tresorerie` is append-only. Payment movements are **derived** from the documents that already
exist, by `tresorerie_comptes.sync_ledger()` (idempotent, run when the page or a statement is opened):

| Source | Movement | When |
|---|---|---|
| Encaissement client virement / espèces | entrée | on the payment day |
| Chèque / traite client (portfolio) | entrée | when cashed (ENCAISSE); an "impayé" after cashing is reversed |
| Espèces sur facture | entrée caisse | on the day |
| Remboursement client | sortie | on the day |
| Règlement fournisseur virement / espèces | sortie | on the payment day |
| Chèque / traite émis | sortie | when the bank debits it (Effets émis › Débité) |
| Traite fournisseur (ancien écran) | sortie | when paid |
| Facture achat marquée payée à l'ancienne | sortie | on its payment date |
| Retenue à la source | — | not a bank/cash movement (paid with the tax return) |

A document that is cancelled, rejected or deleted gets a **reversal** (contrepassation), never an edit.
The account is the one chosen at entry (supplier payment lines, encaissements with `compte_id`, refunds,
remittance slips) or the default account of its type; an unreconciled movement can be moved to another
account from the journal (⇄).

## Screens (Finance › Comptes & Caisse)

| Tab | What | API |
|---|---|---|
| Comptes | Cards per cash box / bank account (bank, RIB, balance, unreconciled count, last cash count); total available. New / edit account (opening balance and date, default of its type). | `GET/POST /api/tresorerie/comptes`, `PUT …/{id}`, `GET /api/tresorerie/banques` |
| Journal | Movements of an account between two dates with running balance, origin, reconciled flag; Excel (CSV) export; manual movement (bank charges, agios, interest, owner's contribution…); reversal of a manual movement. | `GET …/comptes/{id}/releve`, `…/releve.csv`, `POST /api/tresorerie/mouvements`, `…/{id}/annuler`, `PUT …/{id}/compte`, `PUT …/{id}/rapprocher` |
| Virements internes | Versement espèces → banque, retrait, virement between banks (VI-); a cash box can't go negative; cancel = reversal. | `GET/POST /api/tresorerie/virements`, `…/{id}/annuler` |
| Arrêtés de caisse | Count by denomination (or total), book vs counted, the gap is posted as "écart de caisse" with a required justification (AC-). | `GET/POST /api/tresorerie/arretes` |
| Rapprochement bancaire | Import the bank statement (CSV `date;libellé;montant` or `date;libellé;débit;crédit`, French or ISO dates, decimal commas), automatic matching (same amount and direction, ±7 days), manual match, create the movement from a line (agios, commissions…), re-imports ignored. | `POST …/comptes/{id}/releve-import`, `GET …/rapprochement`, `POST /api/tresorerie/rapprochement/match`, `POST /api/tresorerie/releve-lignes/{id}/creer-mouvement` |
| Échéancier | Expected inflows (customer invoices left to pay, customer cheques/traites not cashed) and outflows (supplier invoices, our cheques/traites not debited, supplier traites) per week, with the projected balance from today's total. | `GET /api/tresorerie/echeancier?jours=` |
| Période clôturée | ADMIN closes the books up to a past date: invoices, credit notes, deliveries, payments, supplier invoices/payments, transfers, cash counts and movements dated on/before it are refused. | `GET/PUT /api/tresorerie/periode` |

Also: the supplier payment window has an account column; the remittance slip API accepts `compte_id`.
The withholding rates, threshold, cash-payment limit and supplier terms of steps 2–3 are now editable in
**Paramètres › Finance**.

## Rules

- Account balance = opening balance + movements dated on/after the opening date. Set the opening balance to
  the real balance at go-live; older payments stay out of the balance.
- Amounts in millimes; numbers VI-, AC- per year.
- Roles: ADMIN/MANAGER/FINANCE read and record; accounts, manual movements, cancellations: ADMIN/MANAGER;
  period lock: ADMIN.

## Next step

5. Charges, paie, clôture — done, see `CHARGES_PAIE_CLOTURE.md` (paid expenses, salary advances and salaries also feed
   the ledger; approved unpaid expenses and unpaid salaries appear in the échéancier).
