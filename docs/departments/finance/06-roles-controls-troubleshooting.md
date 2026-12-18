# 6. Roles, approvals, controls and troubleshooting

[← Finance guide](README.md) · Previous: [Accounting, tax and closing](05-accounting-tax-closing.md) · Next: [Financial parameters](07-financial-parameters.md)

## Who can do what in Finance

The roles that work in the finance module are **Finance**, **Manager** and **Administrator**. A few other roles touch it at the edges.

| Capability | Finance | Manager | Admin | Others |
|---|:--:|:--:|:--:|---|
| Quotes, orders, invoices, credit notes, customers, pricing | ✔ | ✔ | ✔ | |
| Record customer payments, plans, withholdings, refunds, dunning | ✔ | ✔ | ✔ | |
| Cancel a credit note, refund or write-off | | ✔ | ✔ | |
| **Write off** a balance (abandon) | | ✔ | ✔ | |
| Delete a customer; force a delivery over the credit limit | | ✔ | ✔ | |
| Book and pay supplier invoices | ✔ | ✔ | ✔ | Warehouse manager sees them |
| Cancel a supplier payment or credit note | | ✔ | ✔ | |
| Bank and cash: record, transfer, count, import, match | ✔ | ✔ | ✔ | |
| Create or edit a bank account / cash box; manual movement | | ✔ | ✔ | |
| Print cheques and traites | ✔ | ✔ | ✔ | |
| **Enter** an expense | ✔ | ✔ | ✔ | Supervisor, workshop chief, warehouse manager |
| **Approve / refuse / cancel** an expense | | ✔ | ✔ | |
| Pay an expense | ✔ | ✔ | ✔ | |
| Payroll: prepare, edit, pay | ✔ | ✔ | ✔ | |
| Payroll: **validate**, cancel a slip | | ✔ | ✔ | |
| Accounting, fixed assets, tax return (read, export) | ✔ | ✔ | ✔ | |
| **File** a tax return (marquer déposée) | | ✔ | ✔ | |
| Undo the filing of the last return | | | ✔ | |
| E-invoices: export, mark submitted | ✔ | ✔ | ✔ | |
| E-invoice certificate and TTN connection | | | ✔ | |
| **Close** a month | | ✔ | ✔ | |
| Force a close despite blocking points; **reopen** the last month | | | ✔ | |
| Lock / unlock a period (treasury) | | | ✔ | |
| Cheque / traite print layouts | | | ✔ | |
| Company settings, rates, thresholds | | | ✔ | |
| Approval ceilings per role | | | ✔ | |
| Approve a parked document | ✔ (within its ceiling) | ✔ | ✔ | Supervisor |

> **Two locks.** Every request must pass **both**: an **access policy** (which roles may call which area at all, one reviewable table) and the **check on the action itself** (for instance "only a Manager may approve"). A role absent from the table is refused even on a screen it can see. An Administrator is allowed everywhere. The exact access of every role to every endpoint is listed in `docs/ACCESS_MATRIX.md`.

---

## Approvals: documents above a role's ceiling

An Administrator can set, for a role and a type of document, a **maximum amount** that the role may validate by itself. Types that can carry a ceiling: **purchase requests (DA)**, **purchase orders (BC)**, **sales invoices**, **instalment plans**, **customer payments**. No ceiling configured means **no limit**. Administrators are never limited. The ceilings are set in the legacy admin interface (*Paramètres*).

**What happens when a Finance user goes over the ceiling.** In the example below, Finance may issue invoices up to 3 000 TND; the draft invoice is for 5 356 TND TTC.

1. The user clicks **Émettre la facture**, confirms the date. The system does **not** issue it. It answers **"Approbation requise — votre demande a été soumise à un responsable"** and records a *pending approval request*.

   ![Finance tries to issue a 5 356 TND invoice: approval required](images/c23-invoice-needs-approval.png)

2. A Manager (or Supervisor, or Finance within their own ceiling) opens **Ma journée › Approbations**. The tab **En attente** lists the request: document, type, action, amount, requester, date.

   ![Pending approvals](images/a12-approvals.png)

3. Click the request: its detail shows who asked and what for, with **Ouvrir le document**, **Approuver** and **Refuser**. The approver must themselves be **within their own ceiling** for that amount (an Administrator always is).

   ![An approval request: open the document, approve or refuse](images/a12b-approvals-detail.png)

4. After **Approuver**, the requester **retries the action** (Émettre la facture again). The approval is **consumed**: it authorises that action **exactly once**.

The tabs **Historique** and **Toutes** keep the trace of who approved or refused what.

---

## Controls that protect the books

| Control | What it does |
|---|---|
| **No edit after issue** | An issued invoice, credit note, payment or accounting entry is corrected by a new document (credit note, reversal, cancellation with a reason), never altered. |
| **Mandatory reasons** | Cancelling, refusing an expense, writing off, reopening a month, a cash-count gap: a reason is required. |
| **Chronological invoice numbering** | An invoice cannot be dated before the last issued invoice of the series; a numbered invoice is never deleted. |
| **Period lock** | After a month is closed, nothing dated in it can be created, changed or cancelled. |
| **Audit trail** | Every action is recorded with who, when, from which address, and what changed. Administrators read it in *Administration › Activité*; each document keeps its own history (see the invoice's "Historique"). |
| **Amount ceilings and approvals** | See above. |
| **Duplicate guards** | The same cheque number for the same customer and bank is refused unless confirmed. A supplier invoice is created once per receipt. Recurring expenses are generated once per month. |
| **Credit limit** | Stock deliveries over a customer's credit limit are refused unless a Manager forces them (traced). |
| **Cash box cannot go negative** | Transfers out of a cash box are refused beyond its balance. |
| **Signing keys never shown** | The e-invoice certificate private key and the TTN password are never displayed. |

---

## Troubleshooting: messages you will meet

| Message (shortened) | Where | Why | What to do |
|---|---|---|---|
| "la numérotation doit rester chronologique… choisissez une date au … ou après" | Issuing an invoice | Its date is before the last issued invoice | Issue with today's date or the date quoted; issue invoices in date order |
| "impossible d'affecter un paiement à une facture brouillon" | Recording a payment | The invoice is still a draft (`PROV-`) | Issue the invoice first, then record the payment |
| "déjà couverts par un paiement en attente d'encaissement… ne peut pas être affecté une seconde fois" | Payment drawer | A cheque/traite already covers that amount | Mark the instrument **Encaissé** when cashed, or cancel it, instead of paying twice |
| "Le total affecté dépasse le montant" | New payment | You allocated more than the payment | Lower the **Affecté** amounts; the excess would be an advance |
| "Avoir impossible sur une facture brouillon ou annulée" | Credit note | Only issued invoices can be credited | Issue the invoice, or cancel the draft |
| "Facture introuvable, brouillon ou annulée" | Write-off | Same: only an issued, open invoice | Choose an issued invoice with a balance |
| "Approbation requise — votre demande a été soumise à un responsable" | Issuing, paying, … | The amount is above your role's ceiling | Ask a Manager to approve in **Approbations**, then retry |
| "Cette charge n'attend pas d'approbation" | Expense approval | It was already approved (amount under the threshold, or entered by a Manager) | Go straight to **Payer** |
| "Ligne 2 : montant invalide" | Supplier payment | A means line has no amount (a cheque or transfer needs an amount; only the withholding is computed) | Enter the amount of every means line |
| "Seul un mouvement manuel s'annule ici" | Treasury journal | You tried to cancel a movement coming from a document | Cancel the document itself (payment, expense, salary…) |
| "…dans la période clôturée jusqu'au JJ/MM/AAAA" | Any document | Its date is inside a closed month | Use a date after the lock, or ask an Administrator to reopen the last closed month |
| "On ne clôture qu'un mois terminé" | Monthly close | The month is not over | Close after the last day of the month |
| Close button disabled / "Corrigez les points bloquants" | Monthly close | A blocking check is red | Fix it (drafts, expenses to approve, slips not validated, employees without a slip). Only an Administrator can force |
| "Matricule fiscal … invalide : format attendu 1234567A/A/M/000" | Customers, E-Facture | Tax id not 7 digits + letter + `/A/M/000` | Correct the tax id; for the company's own, an Administrator edits it in *Paramètres › Informations société* |
| E-invoice documents "bloquées" | E-Facture | Missing or invalid data TTN requires (tax id, address…) | Open the reason shown on the document and correct it at its source |
| A cheque appears twice in the receipts | Encaissements | The same cheque was entered twice | Cancel the duplicate with a reason, never delete it |
| An invoice stays "En règlement" | Invoice list | It is covered by an instalment plan | Cash each instalment ("Encaisser") in the plan |
| Cash box shows a negative gap at count | Cash count | Counted < book balance | Enter the justification; the gap is posted as an *écart de caisse* |
| Bank line not matched | Reconciliation | No movement with the same amount, direction and a date within ±7 days (e.g. the cheque not yet debited) | Wait, match manually, or create the movement from the line |

---

## Settings Finance depends on

Company information, approval ceilings and the session timeout are changed by an **Administrator** in *Administration › Paramétrage › Paramètres*. Every rate, tax, threshold and payroll value is a **dated financial parameter**, changed by Finance or an Administrator in **Comptabilité & fiscalité › Paramètres financiers** ([07](07-financial-parameters.md)); the old settings page shows them read-only.

![Settings: company information and taxes](images/a13-settings.png)

| Setting | Default | Where | Used for |
|---|---|---|---|
| Company tax id (matricule fiscal) | to fill in | Settings | Invoice header, e-invoices |
| VAT, FODEC, stamp duty | 19 %, 1 %, 1.000 TND | Financial parameters | Invoices, quotes |
| Customer withholding rate / threshold | 1 % / 1 000 TND | Financial parameters | Customers that withhold at source |
| Supplier withholding rate / threshold | 1 % / 1 000 TND | Financial parameters | Supplier payments |
| Cash payment to a supplier, confirmation from | 5 000 TND | Financial parameters | Supplier payment |
| Expense approval threshold | 500 TND TTC | Financial parameters | Expenses |
| CNSS, IRPP scale, CSS, TFP, FOPROLOS, SMIG (40 h / 48 h), overtime | dated values, see the tabs | Financial parameters | Payroll |
| Approval ceilings per role and document type | none | Settings | Approvals |
| Session inactivity timeout | company value | Settings | Automatic sign-out |

[← Finance guide](README.md) · Previous: [Accounting, tax and closing](05-accounting-tax-closing.md) · Next: [Financial parameters](07-financial-parameters.md)
