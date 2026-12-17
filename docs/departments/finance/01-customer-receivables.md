# 1. Customers: invoicing, payments and receivables

[← Finance guide](README.md) · Next: [Suppliers](02-supplier-payables.md)

Roles: **Finance** and **Manager** do everything below, with a few actions reserved for Managers (marked 🔒). Administrators can do everything.

## How an invoice gets settled

An invoice is "paid" when four things add up to its total (TTC):

```
paid = money received (transfer, cash, cheque cleared, traite cleared)
     + credit notes applied to it
     + withholding tax the customer kept
     + amounts written off
```

The invoice screen breaks the total down, and keeps **pending cheques and traites apart**: they reduce the balance only when they are cashed.

![Invoice detail: totals, VAT summary, what is still pending cashing, history](images/c03-invoice-detail.png)

*Here FAC-2026-003 has one cheque cashed (1 269.667 paid) and two instruments waiting (a cheque not yet due and a bill of exchange): "dont en attente d'encaissement" shows the 2 539.333 TND that is promised but not yet money.*

The invoice list (**Ventes › Factures & avoirs**) gives the same picture for all invoices, with totals at the top:

![Invoice list with totals](images/c01-invoices-list.png)

---

## C1. Issue a sales invoice

**Who:** Finance, Manager. **Where:** *Ventes › Factures & avoirs*, or from the order.

There are four ways to create an invoice. Pick the one that matches how the goods or service were delivered.

| You want to invoice… | Do this |
|---|---|
| **A whole order** (finished work orders and service lines) | *Ventes › Commandes client*, open the order, click **Facturer la commande**. One invoice (one stamp) for everything finished and not yet invoiced. |
| **Delivered delivery notes** (BL) | *Factures & avoirs › Nouvelle facture*, source **Depuis des bons de livraison**, choose the customer, tick the delivered BLs, check the preview, **Créer la facture**. |
| **One finished work order** | *Nouvelle facture*, source **Depuis un ordre de fabrication**, choose the finished work order. If its price is zero the screen asks you to fix the unit price first ("Fixer le prix sur l'ordre"). |
| **A down payment (acompte)** | On the order page, section **Acomptes › Facture d'acompte**: a percentage of the order or a fixed HT amount, an invoice date and a due date. It creates a draft. The final invoice later shows "Acomptes à déduire". |

![New invoice form: choose a customer and the delivered BLs to invoice](images/c02-invoice-new.png)

Then **issue** the invoice:

1. Open the draft (numbered `PROV-…`).
2. Click **Émettre la facture**, confirm the date, click **Oui, émettre la facture**.
3. It receives its final number (`FAC-2026-008`), and cannot be edited any more.

**What the system does for you**

- Computes VAT per line (a product's own rate, else the company rate), FODEC (1 % on manufactured goods only) and the stamp duty (1.000 TND).
- Applies the customer's regime: *exempt*, *VAT suspension* (the attestation number and validity must cover the invoice date), *export* (no VAT, no FODEC, no stamp) and *non-registered* (VAT but never withholds).
- Due date = invoice date + the customer's payment terms (or the company default).
- If the customer withholds tax at source, the expected withholding is recorded automatically (see [C10](#c10-customer-withholding-tax-retenue-à-la-source)).

**Watch out**

- **Numbering is chronological.** An invoice cannot be issued with a date earlier than the last issued invoice. If you try, the message reads "la numérotation doit rester chronologique: choisissez une date au … ou après". Issue invoices in date order, or use today's date.
- **An issued invoice is never deleted or edited.** A draft can be cancelled ("Annuler le brouillon"). An issued one is corrected with a credit note ([C8](#c8-credit-note-avoir)).
- A month that is already closed refuses new invoices dated in it.

---

## C2. Customer pays by transfer or cash

**Who:** Finance, Manager. **Where:** *Finance › Comptes clients › Encaissements*.

![Payments list](images/c05-collections.png)

1. Click **Nouvel encaissement**.
2. Choose the **Client**. Its open invoices appear in the table below.
3. Set the **Mode de règlement** (Virement / Espèces), the **Montant**, the **Date**, and a **Référence** (transfer reference).
4. The amount is spread automatically on the oldest invoices first. Edit the **Affecté** column if the customer told you which invoices it pays.
5. **Enregistrer**.

![New payment: choose the customer, see the invoices to settle](images/c06b-collection-selected.png)

*Result:* the invoices' balances drop, the invoice status becomes *Partiellement payée* or *Payée*, and the money appears in the treasury journal on the payment date (a transfer or cash counts at once).

**Shortcut for one invoice:** on the invoice page, **Enregistrer un paiement** opens the same drawer already tied to that invoice.

![Payment drawer opened from an invoice](images/c04-record-payment-dialog.png)

> The drawer warns you when part of the invoice is already covered by a cheque or traite waiting to be cashed ("ce montant ne peut pas être affecté une seconde fois"). Confirm that instrument when it is cashed, or cancel it in *Encaissements*, instead of recording the same money twice.

**Cash.** Cash you receive sits in the cash box. When you later pay it into the bank, record it as an internal transfer, see [T3](03-treasury-banking.md#t3-transfer-between-accounts).

**Reconciling.** Once the money shows on the bank statement, click the payment in *Encaissements* and **Marquer rapproché** (or let the bank-statement import match it, see [T5](03-treasury-banking.md#t5-bank-reconciliation)).

![Payment detail: change the status, mark reconciled, allocate an advance, cancel](images/c06c-payment-detail.png)

---

## C3. Customer pays by cheque

**Where:** *Comptes clients › Encaissements › Nouvel encaissement*, mode **Chèque**.

1. Fill client, amount, **Référence** = the cheque number, **Banque** = the customer's bank, and the **Date d'échéance** (the date written on the cheque, for post-dated ones).
2. Enter the allocation as in C2 and save.

A cheque is first **En attente** (pending): it is in your hands but not yet money. The invoice shows the amount as "en attente d'encaissement" and the balance does not drop yet.

**When the bank credits it**, click the payment in *Encaissements*, choose the status **Encaissé** (cashed) and click **Appliquer**. From that day the invoice balance drops and the money counts in the treasury.

**If the cheque bounces**, apply the status **Refusé** (unpaid; the screen asks you to confirm). The invoice goes back to owing the amount, and if it had already been counted, a reversal is written in the treasury journal.

| Status | Meaning | Counts as paid? |
|---|---|---|
| En attente | Received, not yet cleared | No |
| Reçu | Received (transfers and cash are immediately here) | Yes |
| Encaissé | Cleared by the bank | Yes |
| Refusé | Unpaid / bounced | No |
| Annulé | Cancelled with a reason | No |

A duplicate guard stops you entering the same cheque number twice for the same customer and bank (you can confirm if it is deliberate).

---

## C4. Customer pays by bill of exchange (traite)

Same as a cheque, mode **Traite**: the reference is the traite number, and the due date is the date it matures.

For several traites agreed in advance, use an **instalment plan** ([C7](#c7-instalment-plan-échéancier)) rather than entering each one.

---

## C5. One payment, several means

**Where:** *Encaissements* (the composite payment), or *Créances* › customer › **Encaisser**.

Use it when a customer settles one invoice with, say, **cash 300 + cheque 500**:

1. Add one line per means (cash, cheque with its number and due date, transfer…).
2. Allocate the total across the invoices.

Each line becomes its own payment (`ENC-2026-010` cash, `ENC-2026-011` cheque). Money that is already confirmed (cash, transfer) is applied first; the cheque portion counts once cleared.

---

## C6. Advance payment

Money received **before** there is an invoice, or more than the invoices due.

1. Record the payment as in C2 but **leave the allocation empty** (or allocate less than the amount).
2. The rest is an **avance** (advance). It is shown on the customer's page ("Avance (non affecté)") and in the *Encaissements* list in the *Avance* column.

To use it later: click the payment in *Encaissements* and use **Affecter l'avance à des factures** ("lettrage d'une avance"). To give it back, see [C9](#c9-refund-a-customer).

![Receivables by customer](images/c07-receivables.png)

*The Créances screen: total owed, what is not yet due, and ageing buckets (1–30, 31–60, 61–90, 90+ days) for each customer.*

---

## C7. Instalment plan (échéancier)

**Where:** *Comptes clients › Échéanciers*. For a customer who negotiates to pay in several instalments, with traites or cheques.

![Plans list](images/c09-plans.png)

1. Click **Nouvel échéancier**, choose the **Client** (its total owed is shown).
2. Set the **Montant du plan**, an optional **Acompte** (first payment), the **Première échéance**, the number of instalments and the interval in months (or a fixed amount per instalment), and the default instrument (Traite / Chèque / Virement / Espèces) and bank.
3. Click **Générer les échéances**: the schedule appears. **Edit** any date, amount, number or bank. Cheque and traite lines require their number.
4. The total of the lines must equal the plan amount. **Enregistrer**.

![New plan: customer, amount, number of instalments, instrument](images/c10b-plan-selected.png)

*What happens:* each line is saved as a *Placé* line and also registered as a pending payment (like a cheque in C3) so it is visible in the treasury forecast. The covered invoices become **En règlement** (being settled). Nothing is counted as paid yet.

![A plan with three monthly traites](images/c11-plan-detail.png)

When an instalment is paid, open the plan and click **Encaisser** on that line: the money is applied to the covered invoices, oldest first. You can still edit a line that is not yet cashed. **Annuler cet échéancier** cancels the plan; payments already cashed stay valid.

---

## C8. Credit note (avoir)

**Who:** Finance, Manager (cancelling is 🔒 Manager). **Where:** the invoice page.

Use a credit note to correct an **issued** invoice: goods returned, a discount, a price error. It cannot be used on a draft.

1. Open the invoice, click **Créer un avoir**.
2. For each line, enter the **quantity** and **price** to credit, and what happens to the goods:
   - **Remettre en stock**: goods come back into stock on the lots they left from.
   - **Perte**: goods came back but are scrapped (no stock movement, cost kept).
   - **Sans mouvement de stock**: no goods, just a price correction or discount.
3. Fill the **Motif de l'avoir** (reason) and the date. **Enregistrer l'avoir**.

![Credit note drawer: quantities, price, and goods destination per line](images/c18-new-credit-note.png)

Rules:

- You cannot credit more goods than were invoiced, nor more HT than the line's.
- The **stamp is never credited**.
- The credit note first settles its own invoice. If anything is left, it becomes **customer credit** that you can apply to another invoice of the same customer ("Affecter") or refund ([C9](#c9-refund-a-customer)).
- A credit note is never edited. 🔒 A Manager can cancel it: goods put back in stock are taken out again (refused if they were already sold).
- Credit notes lower the VAT collected in the monthly return.
- An invoice with valid credit notes cannot be cancelled.

The list of all credit notes is the **Avoirs** tab of *Factures & avoirs*:

![Credit notes list](images/c17-credit-notes.png)

---

## C9. Refund a customer

Give money back from a **credit note's balance** or from an **advance**, never more than what is left.

1. *Comptes clients › Remboursements › Nouveau remboursement* (or **Rembourser** in the customer's drawer on *Créances*).
2. Choose the customer, **Rembourser depuis** = *un avoir* or *une avance*, then the source document.
3. Amount, method (transfer, cheque, cash), date, reference, and the **treasury account** the money leaves from. **Rembourser**.

![New refund](images/c16b-refund-selected.png)

![Refunds list](images/c15-refunds.png)

The refund appears as an outflow in the treasury journal. 🔒 A Manager can cancel a refund.

---

## C10. Customer withholding tax (retenue à la source)

Some customers (typically public bodies) keep a share of each invoice and pay it to the tax office, then give you a **certificate**. SOFEM tracks the withholding and the certificate.

**Set-up (once per customer).** In *Ventes › Clients*, tick **Le client retient l'impôt à la source**.

**Automatic part.** When you issue an invoice to such a customer whose TTC (excluding stamp) is at or above the threshold (1 000 TND by default), the expected withholding is recorded (1 % by default). The customer then pays the **net**, and the invoice PDF shows "Retenue à la source" and "Net à payer". That part of the invoice is considered settled at once.

![Withholdings by month and certificate status](images/c12-withholdings.png)

**When the certificate arrives**, open *Comptes clients › Retenues à la source*, find the line (status **Certificat attendu**), and record the **certificate number and date** (status becomes *Reçu*). You may correct the amount if the customer withheld a different one.

**Manual withholding** (the automatic rule did not apply): **Nouvelle retenue à la source** (or **Retenue** in the customer's drawer), choose the invoice, rate or amount, and optionally the certificate.

![New withholding: choose the invoice](images/c13b-withholding-selected.png)

> Without a certificate number the line stays "Certificat attendu" and reduces what the customer must pay on the invoice immediately. Chase the missing certificates: the withholding VAT part is subtracted in your monthly return only when the certificate is received (see [A4](05-accounting-tax-closing.md#a4-monthly-tax-return)).

---

## C11. Write off a balance (abandon de créance)

🔒 **Manager only.** For a small gap (rounding, an agreed discount, an unrecoverable amount) that you decide to stop chasing.

1. *Comptes clients › Créances*, click the customer row, then **Abandon**. (The button appears only for Managers and Administrators.)
2. Choose the **invoice**, the amount (empty = the whole remaining balance), and the **Motif** (mandatory).
3. **Abandonner la créance**.

![Write-off drawer](images/c20-abandon-dialog.png)

The write-off is numbered `AB-…`, appears in *Comptes clients › Abandons*, the invoice history, and is posted to the losses account in the accounting. A Manager can cancel it.

![Write-offs list](images/c14-writeoffs.png)

---

## C12. Chase late payers and credit limit

### Dunning (relance)

1. *Créances*: customers are sorted with their ageing. The **suggested dunning level** follows the oldest bucket: level 1 (1–30 days late), 2 (31–60), 3 (61–90), 4 (over 90).
2. Click the customer row, then **Enregistrer une relance**, choose the **level**, the **channel** (e-mail, phone, letter…), add notes, and save.

![Record a dunning](images/c21-dunning-dialog.png)

The customer's drawer lists all past reminders, so the next person knows what was said.

![Customer drawer: open invoices, payments received, quick actions](images/c08-customer-drawer.png)

### Credit limit (plafond de crédit)

- In *Ventes › Clients* set the customer's **Plafond de crédit** (empty = no limit) and **Délai de paiement**.
- **Encours** (exposure) = what is left on issued invoices, plus drafts, plus delivered stock delivery notes not yet invoiced.
- The limit is enforced **on the server when a stock delivery note is delivered**: if encours + this delivery exceeds the limit, the delivery is refused (HTTP 409). A Manager or Administrator can force it; the forced delivery is recorded in the activity log.

---

## C13. Opening balances

At go-live, what each customer already owed under the previous system is entered as an **opening invoice** (`OUV-YYYY-NNN`): a single open item that payments and credit notes can settle. It carries no VAT and is left out of the VAT return.

- It is created through the API (`POST /api/factures/ouverture`, Manager) or the legacy admin screen (*Factures › + Solde d'ouverture*). The new interface lists it in *Factures & avoirs* like any other invoice (see `OUV-2026-001` in the list above) but has no creation button yet.
- Enter it **before** the first real payments, with the old invoice date and the due date.
- Opening balances of cash boxes and bank accounts are set when creating the account ([T1](03-treasury-banking.md#t1-open-a-bank-account-or-cash-box)).

---

## Quick reference: who can do what (customer side)

| Action | Finance | Manager | Admin |
|---|:--:|:--:|:--:|
| Create / issue invoices, credit notes | ✔ | ✔ | ✔ |
| Record payments, plans, withholdings, refunds, dunning | ✔ | ✔ | ✔ |
| Cancel a credit note, refund, write-off | | ✔ | ✔ |
| Write off a balance (abandon) | | ✔ | ✔ |
| Force a delivery over the credit limit | | ✔ | ✔ |
| Opening balances | | ✔ | ✔ |

Amount ceilings may also apply: see *Approvals* in [guide 6](06-roles-controls-troubleshooting.md).

[← Finance guide](README.md) · Next: [Suppliers](02-supplier-payables.md)
