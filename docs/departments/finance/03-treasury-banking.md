# 3. Treasury: cash boxes, bank accounts and reconciliation

[← Finance guide](README.md) · Previous: [Suppliers](02-supplier-payables.md) · Next: [Expenses and payroll](04-expenses-payroll.md)

Menu: **Finance › Banque & caisse**, three tabs: **Comptes et caisse** (accounts, journals, transfers, cash counts, reconciliation), **Trésorerie** (cash flow charts and the cheque / cash registers), **Chèques et traites** (printing on the bank's form).

Roles: Finance and Manager read and record. 🔒 Creating or editing an account, cancelling a manual movement: Manager. 🔒 Locking a period: Administrator.

## How the treasury ledger works

The **journal of each account** (`mouvements_tresorerie`) is **append-only**. Most movements are **derived from documents** you already entered, so you never type a payment twice:

| Source document | Movement | Appears when |
|---|---|---|
| Customer transfer / cash | money in | the payment date |
| Customer cheque / traite | money in | when cashed (**Encaissé**); a later bounce is reversed |
| Customer refund | money out | the day |
| Supplier transfer / cash | money out | the payment date |
| Our cheque / traite | money out | when the bank **debits** it |
| Paid expense, salary advance, paid salary | money out | the payment date |
| Withholding at source | none | it is paid with the tax return, not from the bank |

A document that is later cancelled gets a **reversal line** (contre-passation), never a deletion. The balance of an account is:

> **opening balance + movements dated on or after the opening date**

So set the opening balance to the **real balance on the day you start using SOFEM**; older payments stay out.

![Accounts and cash boxes with balances and the count still to reconcile](images/t01-accounts.png)

---

## T1. Open a bank account or cash box

**Who:** 🔒 Manager. **Where:** *Comptes et caisse*, the **Nouveau compte** button (Managers only).

![New account](images/t10-new-account.png)

1. **Code** and **Nom** (e.g. `BQ1`, "BIAT, compte courant").
2. **Type**: *Banque* or *Caisse* (cash box). For a bank, choose the **Banque** (use *Nouvelle banque* to add it) and optionally the **RIB**.
3. **Solde d'ouverture** and **Date d'ouverture**: the true balance on that date.
4. Tick **Compte par défaut de son type** if payments entered without choosing an account should go there.
5. **Enregistrer**.

You can keep several cash boxes and banks. Every payment screen (customer, supplier, expense, salary) lets you choose the account the money goes through; when you do not, the type's default account is used. A payment posted to the wrong account can be moved from the journal while it is not yet reconciled.

---

## T2. Read an account journal

Click an account in the list. The drawer shows the **current balance**, the opening, and the number of **unreconciled** movements.

![Account journal: opening and closing balance, entries and exits, origin of each line](images/t02-account-journal.png)

- Choose the **period** (Du / Au); the screen gives opening balance, total in, total out and closing balance.
- Each line shows the date, the label and its origin ("Règlement client VIREMENT", "Frais bancaires"), the third party, the reference, the in/out amounts and a **Rapproché** flag.
- Filter by reconciliation status or direction. **Exporter (CSV)** produces a bank/cash journal for Excel (semicolons, decimal commas).

The **Trésorerie** tab gives the global picture: inflows, outflows, net balance, the pending supplier commitments, a chart over 30/90 days and the registers of cheques and cash.

![Cash flow](images/t05-treasury.png)

---

## T3. Transfer between accounts

**Who:** Finance, Manager. **Where:** *Comptes et caisse › Virement / versement*, or the *Virements internes* tab for the history.

Use it for **paying cash into the bank**, a cash withdrawal, or a transfer between two banks.

![New transfer](images/t03-transfer.png)

1. **De** (source account) and **Vers** (destination account). The screen shows the kind: *Versement espèces → banque*, *Retrait*, or *Virement*.
2. Amount, date, reference (e.g. the deposit slip number), optional label.
3. **Enregistrer le virement** (`VI-2026-001`).

A **cash box cannot go negative**: the transfer is refused if it would. Cancelling a transfer writes the reversing movements.

![History of internal transfers](images/t04-internal-transfers.png)

---

## T4. Count the cash box

**Who:** Finance, Manager. **Where:** click a **cash box** (type *Caisse*), tab **Arrêtés de caisse**.

![Cash count: denominations, book vs counted, gap and its justification](images/t08-cash-count.png)

1. The screen shows the **solde théorique** (book balance today).
2. Enter the **count by denomination** (50, 20, 10, 5, 2, 1 DT, 0.5, 0.2, 0.1, 0.05), or type the **total compté** directly.
3. If counted ≠ book, a **justification is mandatory**.
4. Click **Arrêter la caisse**.

The gap is **posted to the journal as an "écart de caisse"** and the count is numbered `AC-…` (here: book 2 000.000, counted 1 998.000, gap −2.000, "monnaie rendue en trop"). Count regularly: the monthly close warns about cash boxes with **no count in the month** ([A6](05-accounting-tax-closing.md#a6-close-the-month)).

![Account details: code, type, bank, opening date; only a Manager or Administrator can modify an account](images/t09-account-info.png)

---

## T5. Bank reconciliation

Goal: make sure what the bank says matches what SOFEM recorded. **Where:** click a **bank account**, tab **Rapprochement bancaire**.

![Import a statement; unmatched statement lines on the left, movements the bank has not shown yet on the right](images/t07-bank-reconciliation.png)

1. **Import the statement**: choose the CSV file, or paste the lines. Two layouts are accepted: `date;libellé;montant` (− debit, + credit) or `date;libellé;débit;crédit`. French dates (`14/12/2026`) and ISO dates, and decimal commas, are fine. Re-importing the same statement is harmless: duplicates are ignored.
2. Click **Importer et rapprocher**. SOFEM **matches automatically** each statement line to one movement of the same account, same direction, same amount, within **±7 days**. Matched movements become *Rapproché*.
3. Look at the two lists that remain:
   - **Lignes du relevé sans mouvement**: the bank has it, SOFEM does not. If it is something with no document behind it (bank charges, agios, interest), create the movement from the line ([T6](#t6-bank-charges-and-other-manual-movements)); if it is a payment you forgot, record it on its normal screen.
   - **Mouvements pas encore vus sur le relevé**: SOFEM has it, the bank does not (a cheque not yet debited, a deposit in transit). Wait, or match manually if the amounts differ (rounding, withholding).
4. To match by hand, select the statement line and the movement and validate. You can also **Marquer rapproché** on a single movement from the journal.

The "non rapprochés" count on each account card goes to zero when everything is matched.

---

## T6. Bank charges and other manual movements

For money moves with **no customer or supplier document**: bank charges, agios, interest, owner's contribution, cash found.

**Where:** the journal of the account, button **Nouveau mouvement**; or, from a statement line in reconciliation, the "create movement" action.

1. Choose the account, the date, the direction (**Entrée**/**Sortie**), the amount and a **category** (e.g. *Frais bancaires*, *Apport*).
2. Label and optional third party and reference.

Only **manual** movements can be cancelled here (with a reason, 🔒 Manager). A payment is cancelled on its own screen (encaissement, règlement, charge…), never from the journal.

---

## T7. Print a cheque or a traite

**Where:** *Banque & caisse › Chèques et traites*. **Who:** Finance, Manager.

![Cheques and traites to print, form layout and calibration](images/t06-effects-print.png)

**The list at the top** shows the cheques and traites you have issued to suppliers and not yet debited. Click **Préparer** on one: its payee, number, due date and amount fill the form below.

1. Choose **Chèque** or **Lettre de change (traite)** and the **gabarit** (layout) of your bank.
2. Check **Montant**, **À l'ordre de**, **Lieu** and **Date**.
3. **Aperçu PDF** to preview; **Imprimer** to print. Print at **100 % scale** ("sans réduire ni ajuster à la page"). The print is recorded in the history unless it is only a preview.

**Calibration (first time per printer).** Printers never feed a form at exactly the same spot. Print the **Feuille de calibrage** on plain paper (a millimetre grid with the field boxes), lay it over a real cheque, and note the offset. 🔒 An Administrator adjusts the layout (the position of each field in millimetres from the top-left corner, and the global offset) in the template settings. The form can be printed on a page of its own size, or at the top-left of an A4 sheet.

---

## T8. Forecast cash in and out

The **échéancier** forecast lives in the legacy admin interface (`/admin` › *Comptes & Caisse › Échéancier*, API `GET /api/tresorerie/echeancier?jours=`); the new interface shows the supplier-side schedule and the pending commitments on the Trésorerie tab. It lists, week by week:

- **Expected inflows**: customer invoices still to pay and customer cheques/traites not yet cashed (including the lines of instalment plans).
- **Expected outflows**: supplier invoices by due date, our cheques/traites not yet debited, approved expenses not yet paid, salaries not yet paid.
- A **projected balance** starting from today's total.

Use it before big payments and at month end to see whether the cash covers what is due.

---

## Locking a period

🔒 **Administrator.** At the bottom of *Comptes et caisse*, the **Période clôturée** panel ("Clôturer jusqu'au", then **Clôturer** and **Confirmer la clôture**; **Rouvrir** removes the lock). Setting a date refuses any invoice, credit note, delivery, payment, supplier invoice, transfer, cash count or movement dated **on or before** it. The monthly close sets this lock for you ([A6](05-accounting-tax-closing.md#a6-close-the-month)); to correct something in a locked month, an Administrator must reopen the last closed month.

---

## Quick reference: treasury

| Action | Finance | Manager | Admin |
|---|:--:|:--:|:--:|
| Read journals, balances, forecast | ✔ | ✔ | ✔ |
| Internal transfer, cash count, statement import, matching | ✔ | ✔ | ✔ |
| Create / edit an account, manual movement, cancel it | | ✔ | ✔ |
| Print cheques and traites | ✔ | ✔ | ✔ |
| Change cheque/traite layouts (gabarits) | | | ✔ |
| Lock a period | | | ✔ |

[← Finance guide](README.md) · Previous: [Suppliers](02-supplier-payables.md) · Next: [Expenses and payroll](04-expenses-payroll.md)
