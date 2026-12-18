# Finance department: user guide

[← All departments](../README.md)

How the Finance department uses SOFEM, case by case, with screenshots and step-by-step instructions.

> **About the screenshots.** They come from a demo database (fictitious customers, suppliers and amounts), signed in as the role that normally does the job (Finance, or a Manager when the action is manager-only). The interface is French by default; the **FR / EN** switch on the welcome page changes the language. Menu names below are the French ones, with the English meaning in brackets the first time.

## Where Finance lives in the menu

| Menu group | Screen (tab) | What it is for | Guide |
|---|---|---|---|
| **Ventes** (Sales) | Factures & avoirs (Factures, Avoirs) | Issue sales invoices and credit notes | [01](01-customer-receivables.md) |
| **Finance › Comptes clients** | Créances, Encaissements, Échéanciers, Retenues à la source, Abandons, Remboursements | Everything customers owe and pay | [01](01-customer-receivables.md) |
| **Achats** (Purchasing) | Factures d'achat | Book supplier invoices | [02](02-supplier-payables.md) |
| **Finance › Règlements fournisseurs** | list + "Nouveau règlement" | Pay suppliers | [02](02-supplier-payables.md) |
| **Finance › Banque & caisse** | Comptes et caisse, Trésorerie, Chèques et traites | Cash boxes, bank accounts, reconciliation, printing cheques | [03](03-treasury-banking.md) |
| **Finance › Charges & paie** | Charges, Paie (Salaires du mois, Avances, Livre & états, Virements, Attestations) | Running expenses, salaries, payslips, payroll register, transfer orders, attestations | [04](04-expenses-payroll.md) |
| **Personnel › Employés** | Employés | The employee file (identity, contract, regime, bank, family) | [04](04-expenses-payroll.md#p2-the-employee-file) |
| **Finance › Comptabilité & fiscalité** | Comptabilité générale, Immobilisations, Déclaration mensuelle, Clôture mensuelle | Ledger, fixed assets, monthly tax return, month-end close | [05](05-accounting-tax-closing.md) |
| **Finance › Comptabilité & fiscalité** | Paramètres financiers (Financial parameters) | Every dated rate, scale, due date and payroll account; the bank list | [07](07-financial-parameters.md) |
| **Finance › E-Facture** | one page | Electronic invoices for the El Fatoora (TTN) platform | [05](05-accounting-tax-closing.md) |
| **Ma journée › Approbations** | one page | Documents waiting for a higher approval | [06](06-roles-controls-troubleshooting.md) |

Who may do what, the controls that protect the books, and a troubleshooting table are in [06](06-roles-controls-troubleshooting.md).

## Every case, at a glance

| # | Case | Guide |
|---|---|---|
| **Customers** | | |
| C1 | Issue a sales invoice (from an order, from delivery notes, down-payment, opening balance) | [01](01-customer-receivables.md#c1-issue-a-sales-invoice) |
| C2 | Customer pays by transfer or cash | [01](01-customer-receivables.md#c2-customer-pays-by-transfer-or-cash) |
| C3 | Customer pays by cheque | [01](01-customer-receivables.md#c3-customer-pays-by-cheque) |
| C4 | Customer pays by bill of exchange (traite) | [01](01-customer-receivables.md#c4-customer-pays-by-bill-of-exchange-traite) |
| C5 | One payment, several means (cash + cheque…) | [01](01-customer-receivables.md#c5-one-payment-several-means) |
| C6 | Advance payment (money received before the invoice) | [01](01-customer-receivables.md#c6-advance-payment) |
| C7 | Instalment plan (échéancier) | [01](01-customer-receivables.md#c7-instalment-plan-échéancier) |
| C8 | Credit note (avoir) | [01](01-customer-receivables.md#c8-credit-note-avoir) |
| C9 | Refund to a customer | [01](01-customer-receivables.md#c9-refund-a-customer) |
| C10 | Customer withholding tax (retenue à la source) | [01](01-customer-receivables.md#c10-customer-withholding-tax-retenue-à-la-source) |
| C11 | Write off a small unpaid balance (abandon de créance) | [01](01-customer-receivables.md#c11-write-off-a-balance-abandon-de-créance) |
| C12 | Chase late payers (relance) and watch the credit limit | [01](01-customer-receivables.md#c12-chase-late-payers-and-credit-limit) |
| C13 | Opening balances (reprise of what customers owed before SOFEM) | [01](01-customer-receivables.md#c13-opening-balances) |
| **Suppliers** | | |
| S1 | Contest a goods receipt (litige) | [02](02-supplier-payables.md#s1-contest-a-goods-receipt-litige) |
| S2 | Book a supplier invoice from receipts | [02](02-supplier-payables.md#s2-book-a-supplier-invoice-from-receipts) |
| S3 | Book a direct supplier invoice (service, tool) | [02](02-supplier-payables.md#s3-book-a-direct-supplier-invoice) |
| S4 | Pay a supplier (transfer, cash, cheque, traite, withholding) | [02](02-supplier-payables.md#s4-pay-a-supplier) |
| S5 | Issued cheque cashed or bounced | [02](02-supplier-payables.md#s5-an-issued-cheque-or-traite-is-debited-or-rejected) |
| S6 | Supplier credit note | [02](02-supplier-payables.md#s6-supplier-credit-note) |
| S7 | What do we owe, and when | [02](02-supplier-payables.md#s7-what-do-we-owe-and-when) |
| **Treasury** | | |
| T1 | Open a bank account or a cash box | [03](03-treasury-banking.md#t1-open-a-bank-account-or-cash-box) |
| T2 | Read the account journal | [03](03-treasury-banking.md#t2-read-an-account-journal) |
| T3 | Transfer between accounts / pay cash into the bank | [03](03-treasury-banking.md#t3-transfer-between-accounts) |
| T4 | Count the cash box (arrêté de caisse) | [03](03-treasury-banking.md#t4-count-the-cash-box) |
| T5 | Bank reconciliation | [03](03-treasury-banking.md#t5-bank-reconciliation) |
| T6 | Bank charges and other manual movements | [03](03-treasury-banking.md#t6-bank-charges-and-other-manual-movements) |
| T7 | Print a cheque or a traite on the bank's form | [03](03-treasury-banking.md#t7-print-a-cheque-or-a-traite) |
| T8 | Forecast cash in and out | [03](03-treasury-banking.md#t8-forecast-cash-in-and-out) |
| **Expenses and payroll** | | |
| E1 | Record an expense | [04](04-expenses-payroll.md#e1-record-an-expense) |
| E2 | Approve or refuse an expense | [04](04-expenses-payroll.md#e2-approve-or-refuse-an-expense) |
| E3 | Pay an expense | [04](04-expenses-payroll.md#e3-pay-an-expense) |
| E4 | Recurring expenses (rent…) | [04](04-expenses-payroll.md#e4-recurring-expenses) |
| P1 | Before your first payroll: the set-up checklist (40 h / 48 h, employer CNSS, signatories…) | [04](04-expenses-payroll.md#p1-before-your-first-payroll-the-set-up-checklist) |
| P2 | The employee file (contract, children, regime, bank and RIB) | [04](04-expenses-payroll.md#p2-the-employee-file) |
| P3 | Salary advance | [04](04-expenses-payroll.md#p3-salary-advance) |
| P4 | Prepare the month and edit the drafts (overtime in hours, exceptional bonuses) | [04](04-expenses-payroll.md#p4-prepare-the-month-and-edit-the-drafts) |
| P5 | Validate the slips 🔒 | [04](04-expenses-payroll.md#p5-validate-the-slips) |
| P6 | Pay the slips (tax at the payment date, recompute) | [04](04-expenses-payroll.md#p6-pay-the-slips) |
| P7 | Cancel a slip 🔒 | [04](04-expenses-payroll.md#p7-cancel-a-slip) |
| P8 | Print payslips (French, French + Arabic, bulk PDF / ZIP) | [04](04-expenses-payroll.md#p8-print-payslips) |
| P9 | Livre de paie (PDF / Excel / CSV) and état mensuel | [04](04-expenses-payroll.md#p9-livre-de-paie-and-état-mensuel) |
| P10 | Transfer order to the bank | [04](04-expenses-payroll.md#p10-transfer-order-to-the-bank) |
| P11 | Attestations (employment, salary, work certificate) | [04](04-expenses-payroll.md#p11-attestations) |
| P12 | Job-loss insurance shortfall report | [04](04-expenses-payroll.md#p12-job-loss-insurance-shortfall-report) |
| P13 | December 2026 salaries | [04](04-expenses-payroll.md#p13-december-2026-salaries) |
| P14 | Locks: declared months and closed periods | [04](04-expenses-payroll.md#p14-locks-declared-months-and-closed-periods) |
| P15 | Quarterly CNSS declaration (Excel, PDF, deadline) | [04](04-expenses-payroll.md#p15-quarterly-cnss-declaration) |
| **Accounting, tax, close** | | |
| A1 | Read the accounting (journals, ledger, trial balance) | [05](05-accounting-tax-closing.md#a1-read-the-accounting) |
| A2 | Manual accounting entry (OD) | [05](05-accounting-tax-closing.md#a2-manual-accounting-entry-od) |
| A3 | Fixed assets and depreciation | [05](05-accounting-tax-closing.md#a3-fixed-assets-and-depreciation) |
| A4 | Monthly tax return (VAT, FODEC, stamp, withholding…) | [05](05-accounting-tax-closing.md#a4-monthly-tax-return) |
| A5 | E-invoices for El Fatoora | [05](05-accounting-tax-closing.md#a5-e-invoices-for-el-fatoora) |
| A6 | Close the month (and reopen it) | [05](05-accounting-tax-closing.md#a6-close-the-month) |
| **Financial parameters** | | |
| F1 | Read the values in force on a date | [07](07-financial-parameters.md#f1-read-the-values-in-force-on-a-date) |
| F2 | The "À CONFIRMER" badge | [07](07-financial-parameters.md#f2-the-à-confirmer-badge) |
| F3 | See the history of a value | [07](07-financial-parameters.md#f3-see-the-history-of-a-value) |
| F4 | Add a new dated value | [07](07-financial-parameters.md#f4-add-a-new-dated-value) |
| F5 | Locks | [07](07-financial-parameters.md#f5-locks) |
| F6 | Settings that moved here | [07](07-financial-parameters.md#f6-settings-that-moved-here) |
| F7 | Banks (Banques) | [07](07-financial-parameters.md#f7-banks-banques) |
| F8 | The payroll set-up checklist | [07](07-financial-parameters.md#f8-the-payroll-set-up-checklist) |

## How the money flows

```
Quote ─► Order ─► Work order ─► Delivery note ─► SALES INVOICE ─► Customer payment ─┐
                                                       │   credit note / refund /    │
                                                       │   withholding / write-off   │
Purchase request ─► Purchase order ─► Goods receipt ─► SUPPLIER INVOICE ─► Payment ─┤
Expenses ─► approval ─► payment ──────────────────────────────────────────────────┤
Payroll: advance / salary slip ─► payment ─────────────────────────────────────────┤
                                                                                   ▼
                                         TREASURY LEDGER (cash boxes, bank accounts) ─► reconciliation
                                                                                   │
                       Accounting entries are generated from every document above ┘
                                                                                   ▼
                                  Monthly tax return ─► Month-end close (locks the month)
```

Three principles run through the whole module:

1. **Nothing is edited after the fact, it is corrected.** An issued invoice is never altered: you issue a credit note. A payment is cancelled with a reason, and the cancellation is a reversing entry, not a deletion.
2. **Everything is in TND with three decimals** (millimes), numbered `PREFIX-YEAR-NUMBER` (`FAC-2026-001`, `ENC-2026-004`…).
3. **Closed months are locked.** Once a month is closed, no document dated in it can be created, changed or cancelled (see [A6](05-accounting-tax-closing.md#a6-close-the-month)).

### Document numbers you will see

| Prefix | Document | Prefix | Document |
|---|---|---|---|
| `PROV-` | Invoice still in draft (provisional) | `PF-` | Supplier payment |
| `FAC-` | Issued sales invoice | `RS-` | Withholding made on a supplier payment |
| `AV-` | Customer credit note | `AVF-` | Supplier credit note |
| `ENC-` | Customer payment | `DEP-` | Expense |
| `ECH-` | Instalment plan | `AVS-` | Salary advance |
| `RB-` | Customer refund | `SAL-` | Salary slip |
| `AB-` | Write-off | `VI-` | Internal transfer |
| `OUV-` | Opening balance | `AC-` | Cash count |
| `FA-` | Supplier invoice | `OD-` | Manual accounting entry |
| `IMM-` | Fixed asset | `OV-` | Salary transfer order |
| `ATT-` | Attestation (employment, salary, work certificate) | | |

### Default tax and rate settings

Rates, taxes and thresholds are **dated financial parameters** in **Comptabilité & fiscalité › Paramètres financiers**, changed by Finance or an Administrator with an effective date and a source ([07](07-financial-parameters.md)). Confirm them with the accountant after each finance law. Defaults delivered with the application:

| Setting | Default | Tab |
|---|---|---|
| VAT rates | 19 % (also 13 % and 7 % per product/line) | Fiscalité ventes / achats |
| FODEC | 1 % on manufactured goods (not on services, not on exports) | Fiscalité ventes / achats |
| Stamp duty (timbre) | 1.000 TND per invoice (not on exports) | Fiscalité ventes / achats |
| Customer withholding at source | 1 % when the invoice (TTC, excluding stamp) is at least 1 000 TND | Fiscalité ventes / achats |
| Withholding we make on suppliers | 1 % on purchases ≥ 1 000 TND; 10 % fees and commissions; 10 % rents; 15 % non-residents | Fiscalité ventes / achats |
| Supplier payment in cash | confirmation requested from 5 000 TND | Fiscalité ventes / achats |
| Expense approval threshold | 500 TND TTC | Fiscalité ventes / achats |
| Payroll: CNSS, IRPP scale, CSS, TFP, FOPROLOS, SMIG (40 h and 48 h), overtime | dated values: read them on the screen, at the date you need | Paie & CNSS, IRPP & CSS, Taxes employeur, SMIG-SMAG, Heures sup & majorations |
