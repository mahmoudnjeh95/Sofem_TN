# 5. Accounting, fixed assets, tax and month-end close

[← Finance guide](README.md) · Previous: [Expenses and payroll](04-expenses-payroll.md) · Next: [Roles, controls, troubleshooting](06-roles-controls-troubleshooting.md)

Menu: **Finance › Comptabilité & fiscalité**, four tabs: **Comptabilité générale**, **Immobilisations**, **Déclaration mensuelle**, **Clôture mensuelle**. E-invoices have their own menu entry: **Finance › E-Facture**.

Roles: Finance and Manager use everything here. 🔒 Closing a month is Manager; forcing a close and reopening it are Administrator. The company's tax identity, certificate and TTN connection are administrator-only settings.

---

## A1. Read the accounting

The accounting is **generated from your documents**. You never key an invoice twice: when an invoice, a payment, a payslip is saved, its entries appear in the right journal, always in step with the document.

![General accounting: journals](images/a01-journals.png)

| Journal | Contents |
|---|---|
| **VT** Ventes | Issued invoices: debit customers (411) TTC, credit sales (701) HT, VAT (4366), FODEC (4368), stamp (4371). Credit notes the other way round (709). |
| **AC** Achats | Supplier invoices: debit purchases (601) HT, deductible VAT (4364), stamp (637), credit suppliers (401). Approved expenses on their category's account. Fixed assets on their own account. |
| **BQ** Banque / **CA** Caisse | Every bank or cash movement of the treasury ledger. |
| **PA** Paie | Each validated slip: gross (640), CNSS (453), IRPP + CSS (4353), net payable (425); employer CNSS (647), TFP and FOPROLOS (661). |
| **RS** Retenues | Withholding suffered on customer invoices (4351…) and made on supplier payments (4353). |
| **OD** Opérations diverses | Write-offs (654), fixed-assets reclassification, and the entries typed by hand. |
| **AN** À-nouveaux | Opening balances (customer opening invoices, account opening balances). |

Customers and suppliers post to their own accounting account if they have one, otherwise to the collective account with their code as the sub-account.

Four views:

- **Journaux**: entries by journal, filterable (VT, AC, BQ…). The counters show how many entries each has.
- **Grand livre**: every line of the accounts starting with a number you type, with the opening balance and a running balance.

  ![General ledger](images/a02-ledger.png)

- **Balance**: the trial balance, general or by sub-account.

  ![Trial balance](images/a03-balance.png)

- **Plan comptable**: the chart of accounts; Finance can add or deactivate accounts.

  ![Chart of accounts](images/a05-plan.png)

**Exporter les écritures (CSV)** produces a file for the accountant's software: one row per line, a sequential entry number per journal. The trial balance has its own CSV.

---

## A2. Manual accounting entry (OD)

For things that are not documents: a provision, a reclassification, a correction.

**Where:** *Comptabilité générale › Écritures manuelles (OD) › Nouvelle écriture*.

![Manual entries](images/a04-od.png)

1. Date, label, optional piece reference, journal (OD).
2. Lines: **account** (must exist and be active in the chart), optional sub-account, label, **debit** or **credit**.
3. Total debit must equal total credit. Save (`OD-2026-0001`).

Example in the screenshot: a maintenance cost wrongly booked to the suspense account 471 is reclassified to 615: *debit 615 / credit 471, 600.000*.

An entry is **never edited**. To undo it, **Annuler** it with a motif.

---

## A3. Fixed assets and depreciation

A fixed asset (machine, vehicle, building works, IT…) is recorded **at its cost excluding deductible VAT** (non-deductible VAT is part of the cost) and depreciated **straight-line, pro rata of days**, from the day it is put into service, until it is fully depreciated or leaves.

![Asset register](images/a06-fixed-assets.png)

**Add an asset.** *Immobilisations › Nouvelle immobilisation*:

![New asset](images/a06b-new-asset.png)

1. **Désignation**, **Catégorie** (the account and the rate are proposed from the category, you can override the rate "Taux / an").
2. **Date d'acquisition** and **Mise en service** (depreciation starts on this day).
3. **Valeur d'acquisition HT**, **TVA**, whether the VAT is deductible, optional **valeur résiduelle** (what the asset is expected to be worth at the end, not depreciated), and the supplier invoice reference.
4. Optionally link it to a **machine** record. **Enregistrer** (`IMM-2026-0001`).

An asset bought through a supplier invoice already entered is **reclassified** in the accounting rather than counted twice, and its VAT goes into the *deductible VAT - fixed assets* line of the monthly return.

**Depreciation.** *cumulative depreciation to day D = base × rate × days in service to D ÷ days of the year*, year by year, capped at the depreciable base. The register shows the cumulated depreciation and the **net book value**; the **Tableau annuel** tab gives the annual statement (opening, additions, disposals, depreciation, closing) by account for the year. The monthly depreciation entry (debit 681 / credit 28xx) is generated automatically.

**Disposal.** Open the asset and use its disposal section: choose *Cession* (sale, with the sale price), *Rebut* (scrapped) or *Annulation* (entered by mistake). The asset leaves its accounts with the gain or loss.

---

## A4. Monthly tax return

Everything the company declares and pays by the **28th of the following month**, in one screen, computed from the month's documents.

![Monthly return: VAT collected and deductible, VAT payable, taxes and withholdings to pay](images/a08-vat.png)

Choose the **Année** and **Mois**. The page shows:

**VAT**

- **Collected**, by rate (19 / 13 / 7 %), plus the exempt, suspended and export sales, from **issued** invoices (drafts and cancelled ones are excluded) **minus credit notes**.
- **Deductible**: supplier invoices (the VAT on the invoice, stamp excluded) minus supplier credit notes, deductible expenses, and fixed assets bought in the month. Goods received **without an invoice** are **not** deductible ("no invoice, no deduction"): a line warns you about them ("factures non parvenues").
- **Minus** the previous month's **VAT credit** (from its filed return), and the VAT withheld by public customers (certificates **received** in the month).
- **= VAT to pay**, or a credit carried forward.

**Other taxes in the same return**

| Line | Basis |
|---|---|
| **FODEC** | 1 % collected on manufactured goods sold |
| **Droit de timbre** | one per issued invoice |
| **Withholding on suppliers** | by nature (goods and services, fees, rents, non-residents) |
| **Withholding on salaries** | IRPP + CSS |
| **TFP** and **FOPROLOS** | % of the month's salaries |
| **TCL** | 0.2 % of local sales TTC |

![Detail of VAT collected, invoice by invoice, with the credit note as a negative line](images/a08b-vat-detail.png)

**Buttons**

- **Exporter (CSV)**: the figures and the detail.
- **Fichier TEJ (XML)**: the month's withholding certificates as the XML file imported on the **TEJ** platform. A check first says whether the file can be built (how many certificates, total withheld, **problems** to fix, such as a missing tax id).
- **Marquer déposée** (🔒 Manager): once you have filed, this **freezes the figures** of the month and carries its VAT credit forward to the next month. The live figures stay visible with the gap if documents changed afterwards. To file a corrected return, an Administrator uses **Annuler le dépôt** on the **last** filed month.

A **tax calendar** gives the deadlines around today.

> The rates come from the settings. Confirm them with the accountant each finance law.

---

## A5. E-invoices for El Fatoora

Issued sales invoices **and their credit notes** can be exported as **TEIF 1.8.8** XML files, to be signed and uploaded on the **El Fatoora** (Tunisie TradeNet, TTN) platform. SOFEM keeps track of what was submitted, so what remains is always visible.

**Where:** *Finance › E-Facture*.

![E-invoice: what to submit, blocked, submitted](images/a11b-e-invoice-ready.png)

The three counters: **À soumettre**, **Bloquées (à corriger)**, **Soumises**. Filter by *Factures et avoirs / Factures / Avoirs* and by date.

**Blocked documents.** A document is blocked when data TTN requires is missing or invalid. The page lists the reason on the document and a banner at the top. Typical cases: **the company's tax id is invalid** (an Administrator corrects it in *Paramètres*: 13 characters such as `1234567A/A/M/000`), or **a customer's tax id** is missing.

![A blocked state: the company's tax id is invalid, so all documents are blocked](images/a11-e-invoice-blocked.png)

**Submit manually (most common)**

1. Tick the documents (or **Tout sélectionner**), click **Télécharger les XML (ZIP)**: one XML file per document.
2. Sign them (with your DigiGo / USB key) and upload them on El Fatoora, unless a signing certificate is installed in SOFEM, in which case the files are already signed (XAdES-B).
3. Come back, select the documents, optionally type the TTN **reference**, and click **Marquer soumises**. They move to **Soumises**. **Marquer non soumises** reverses it.

**Direct sending to TTN (optional).** When an Administrator has installed the **signing certificate** (.p12/.pfx) and configured the **TTN connection** (environment, address, login, password), a document can be sent straight from SOFEM: it is signed and sent, then TTN's answer is requested. A document TTN **validates** receives TTN's reference and is marked submitted; a **rejected** one shows TTN's reasons and can be fixed and sent again; documents still being processed can be refreshed. The certificate's private key and the TTN password are never displayed.

---

## A6. Close the month

At month end, the close **checks**, **freezes the figures** and **locks the period**, so nothing dated in the month can be created, edited or cancelled any more.

**Where:** *Comptabilité & fiscalité › Clôture mensuelle*. The **Mois** list offers the **completed** months (the current month cannot be closed yet).

![Monthly close: history, blocking points, warnings](images/a09-closing.png)

**1. Look at the checks** ("Contrôles avant clôture")

| Type | Checks |
|---|---|
| **Blocking** (red): the close is refused | Invoices still in **draft**; expenses **waiting for approval** or in draft; payslips **not validated**; active employees **without a payslip** this month |
| **Warnings** (amber): you may close, but look | Delivered delivery notes **not invoiced**; **unreconciled** bank movements; cash boxes with **no cash count** in the month; overdue supplier invoices |

Fix them where they live (issue or cancel the draft, approve the expense, validate and pay the slips, count the cash…). In the screenshot, November is blocked by *4 active employees with no payslip this month* and warned about *2 cash boxes without a count*.

**2. Check the figures** ("Chiffres actuels (recalculés)")

![The month's figures: result, VAT, treasury at month end, exposures](images/a09c-closing-figures.png)

- **Management result** = sales HT − credit notes − purchases HT (supplier invoices + receptions not yet invoiced − supplier credit notes) − expenses HT − payroll (gross + employer CNSS) − depreciation. *Stock variation is not included*: it is a management figure to compare with the accounting result, not the accounting result itself. The margin on goods sold from stock is shown separately.
- The month's VAT, the **treasury balance of each account at month end**, and the **customer and supplier balances** at closing time.

**3. Close.** Click **Clôturer le mois**. 🔒 A Manager can close when there is no blocking point; only an **Administrator** can force it despite blocking points (the forced close is traced). The figures are **stored** (the page then shows "Chiffres figés à la clôture"), and the period lock moves to the **last day of the month**.

**4. Reopen** (🔒 Administrator): only the **last closed month**, with a **reason**; the lock goes back to the previous closed month. The history table shows who closed and reopened which month, and why.

CSV export of the figures (the stored ones for a closed month).

---

## Order of work at month end (suggested)

1. Issue or cancel every draft invoice; deliver and invoice what was delivered.
2. Book the month's supplier invoices ([S2](02-supplier-payables.md#s2-book-a-supplier-invoice-from-receipts)).
3. Approve, then pay, the expenses; generate the recurring ones ([E4](04-expenses-payroll.md#e4-recurring-expenses)).
4. Run the payroll: prepare, edit, validate, pay ([P4](04-expenses-payroll.md#p4-prepare-the-month-and-edit-the-drafts)–[P6](04-expenses-payroll.md#p6-pay-the-slips)).
5. Count the cash boxes ([T4](03-treasury-banking.md#t4-count-the-cash-box)); import and reconcile the bank statements ([T5](03-treasury-banking.md#t5-bank-reconciliation)).
6. Review the accounting, post manual entries ([A2](#a2-manual-accounting-entry-od)), check the asset depreciation.
7. Open the **monthly return** ([A4](#a4-monthly-tax-return)), check it, export the TEJ file, file it and click **Marquer déposée**.
8. Submit the e-invoices ([A5](#a5-e-invoices-for-el-fatoora)).
9. **Close the month** ([A6](#a6-close-the-month)).

[← Finance guide](README.md) · Previous: [Expenses and payroll](04-expenses-payroll.md) · Next: [Roles, controls, troubleshooting](06-roles-controls-troubleshooting.md)
