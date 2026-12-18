# 4. Expenses and payroll

[← Finance guide](README.md) · Previous: [Treasury](03-treasury-banking.md) · Next: [Accounting, tax and closing](05-accounting-tax-closing.md)

Menu: **Finance › Charges & paie**, two tabs: **Charges** (expenses) and **Paie** (payroll). Employees are managed from **Personnel › Employés** (or **Gérer les employés** on the Paie tab).

Roles:

| | Enter | Approve / refuse / cancel | Pay | Payroll |
|---|:--:|:--:|:--:|:--:|
| Finance | ✔ | | ✔ | prepare, edit, pay |
| Manager / Admin | ✔ | ✔ | ✔ | + validate, cancel a slip |
| Supervisor, Workshop chief, Warehouse manager | ✔ (enter only) | | | |

The workshop chief, supervisor and warehouse manager can **declare** an expense (a purchase at the counter, a repair) so it enters the books, but they cannot approve or pay.

---

# Expenses (charges)

An expense is any cost that is not a purchase order: electricity, fuel, gas, repairs, small supplies, rent, fees. Each belongs to a **category** with an accounting code and a flag "TVA déductible". Categories are pre-loaded for a metal workshop (STEG, SONEDE, gas/oxygen/argon, fuel, machine maintenance, sub-contracting, transport, protective equipment, rent, insurance, fees, taxes…).

![Expenses: committed, paid, waiting for approval, and the approval threshold](images/e01-expenses.png)

The three tiles give the amount **engaged** (approved or paid), the amount **paid**, and how many wait for approval. The line below states the **approval threshold** (500 TND TTC by default, a company setting).

## E1. Record an expense

**Where:** *Charges & paie › Charges › Nouvelle charge*.

![New expense drawer](images/e02b-new-expense-filled.png)

1. **Catégorie** and **Date**.
2. **Libellé** (what it is), **Fournisseur / bénéficiaire**, and the **N° de pièce** (invoice or receipt number).
3. **Montant HT**, **TVA** (rate), **Timbre**. The **TTC** is computed.
4. **Imputer à un OF** (a work order, for job costing: sub-contracting, transport) **or a machine** (maintenance cost). Optional.
5. **Échéance** (when it must be paid, if paid later) and the **justificatif** (a photo or PDF, up to 5 MB).
6. **Payée maintenant ?**: choose *Non, à payer plus tard*, or pay immediately (see E3).
7. **Enregistrer**, or **Brouillon** to keep it unsent.

What happens next depends on the amount:

| Case | Result |
|---|---|
| TTC **up to the threshold** (500 by default), or entered by a Manager/Admin | **Approuvée** straight away |
| TTC **above the threshold**, entered by anyone else | **À approuver**: it waits for a Manager |
| Saved as draft | **Brouillon**: nothing happens until you submit it |

The drawer says it explicitly: "Au-dessus de 500,000 TND TTC, la charge attend la validation d'un responsable avant d'être payée."

## E2. Approve or refuse an expense

🔒 **Manager / Admin.** The **À approuver** tile counts the waiting ones. Click the expense in the list:

![An expense waiting for approval: Approuver, Refuser, Annuler la charge](images/e06-approve-expense.png)

- **Approuver**: it becomes *Approuvée* and can be paid.
- **Refuser**: a **reason is mandatory** (at least three characters). It becomes *Refusée*.
- **Annuler la charge**: cancels it, with a reason. A cancelled paid expense is reversed in the treasury.

## E3. Pay an expense

Only an **approved** expense can be paid. Either say so at entry ("Payée maintenant ?"), or later click the expense, then **Payer**:

![An approved expense, ready to pay](images/e07-pay-expense.png)

Choose the **mode** (cash from a cash box, transfer or cheque from a bank), the **account**, the **date** and the **reference**. If the supplier is subject to withholding, choose the **nature** and rate. The payment goes to the treasury journal on that date ([Treasury](03-treasury-banking.md)).

Statuses: **Brouillon → À approuver → Approuvée → Payée**, or **Refusée** / **Annulée**.

## E4. Recurring expenses

Rent, internet, leasing, insurance: things that come back every period.

**Where:** *Charges › Charges fixes*.

![Recurring expenses: generate the month and see the templates](images/e03-recurring.png)

1. Create a **template**: label, category, supplier, HT, VAT, **day of the month it is due**, periodicity (every 1 month, 3 months…), start and end month.
2. Each month, choose the **Mois** and click **Générer**. One expense is created for every template due that month, **at most once** (running it twice does nothing new). They are created **approved**, ready to pay.
3. Deleting a template keeps the expenses already generated.

Approved unpaid expenses appear in the cash forecast.

**Deductible VAT** of approved or paid expenses whose category allows it goes into the monthly tax return ([A4](05-accounting-tax-closing.md#a4-monthly-tax-return)).

---

# Payroll (paie)

The payroll is a simplified, month-by-month cycle:

```
Employee ─► (advance, paid at once) ─┐
                                      ▼
   Prepare the month ─► Edit drafts ─► Validate ─► Pay ─► treasury + accounting
```

## P1. Add an employee

**Where:** *Personnel › Employés › Nouvel employé* (or *Paie › Gérer les employés*).

![Employees](images/p03-employees.png)

Fields: matricule, name, job title, **CIN**, **CNSS number**, **hiring date**, **base salary**, payment mode (transfer, cash, cheque), **RIB**, **head of family** and **number of children** (these two change the income tax computation), and whether the employee is active.

**Shop-floor operators:** **Importer depuis les opérateurs** creates one employee for every active operator who has none yet, with the base salary left to fill in. An employee can be linked to an operator.

Before the first payroll, every active employee needs a base salary. Employees hired during a month are paid **pro rata**; nobody hired after the month is prepared.

## P2. Salary advance

**Where:** *Paie › Avances › Nouvelle avance*.

![Advances](images/p02-advances.png)

Choose the employee, the **amount**, the date, the mode (cash from a cash box or a bank) and notes. The advance (`AVS-…`) is **paid at once** and leaves the treasury on that date. It is **deducted automatically from the next payslips, oldest first**; a partly deducted advance keeps its remainder for the following month. In a draft slip, the amount deducted cannot exceed the advances in progress.

An advance not yet deducted can be cancelled (with a reason). Once deducted, cancel the salary slip first.

## P3. Run the month's payroll

**Where:** *Paie › Salaires du mois*.

![Payroll: totals of the month and draft slips](images/p01-payroll.png)

**1. Prepare.** Pick the **Mois** and click **Préparer le mois**. One **draft slip** is created for every active employee who has none this month; advances in progress are deducted. The tiles show the month's brut, CNSS, IRPP, advances deducted, net to pay, **employer CNSS** and the **total employer cost**.

**2. Edit the drafts.** In the draft table you can enter, per employee: **overtime**, **bonuses**, **allowances**, **absences**, other deductions, and adjust the advance deducted or the base salary. Click **Enregistrer les modifications**.

How a slip is computed:

```
brut         = base + overtime + bonuses + allowances − absences
CNSS employee = brut × 9.18 %            (Paramètres › Paie)
net          = brut − CNSS − IRPP − other deductions − advances
CNSS employer = brut × 16.57 %           (cost to the company, not paid to the employee)
```

**IRPP and CSS are computed automatically** from the annual scale, after a 10 % professional-expenses deduction and the family deductions (head of family, children). To override it on one slip, type the IRPP by hand: the slip is then marked as manual. The employer charges (CNSS, work accident, TFP, FOPROLOS) are company settings in % of brut.

**3. Validate.** 🔒 **Manager / Admin**: **Valider les brouillons**. Validated slips can **no longer be edited**, and their advances are recorded as deducted.

**4. Pay.** **Payer les fiches validées**: choose each employee's own mode or one mode for all, and the account. The payment goes to the treasury and the slip becomes **Payée**. Payslips are available as **PDF**.

![The manager's view adds "Valider les brouillons"](images/p05-payroll-manager.png)

**Cancel.** 🔒 A Manager can **cancel a slip** ("Annuler la fiche"): a paid slip is **reversed in the treasury** and its advances become due again.

> **Month close.** The close blocks while there are slips not validated, or active employees with no slip for the month ([A6](05-accounting-tax-closing.md#a6-close-the-month)). Withholding on salaries (IRPP + CSS), TFP and FOPROLOS feed the monthly tax return ([A4](05-accounting-tax-closing.md#a4-monthly-tax-return)).

<a id="p4"></a>
## P4. Quarterly CNSS declaration

**Where:** *Paie › Déclaration CNSS*. 🔒 Finance, Manager, Administrator.

Choose the **Quarter** and **Year**. The table lists, per employee, the **CNSS number**, the **gross pay of each of the three months**, the **quarter gross** and the **contributions** (employee share, employer share, work accident), with a total row. The deadline is shown: **file and pay by the 15th of the month after the quarter** (15 April, 15 July, 15 October, 15 January).

Only **validated** or **paid** slips are declared. **Alerts** flag what to fix before filing:

- an employee without a **CNSS number** (complete it on the employee record);
- slips of the quarter still **in draft** (validate them, [P3](#p3-run-the-months-payroll));
- the employer's **CNSS affiliation number** missing: enter it once in *Paramétrage › Paramètres › Paie*.

**Export to Excel** produces a summary to carry over to your CNSS return (online or on paper); **Print the declaration** produces a PDF with the company header (name, tax ID, employer number) to keep on file. TFP and FOPROLOS are not part of this declaration: they are paid to the tax office with the monthly return ([A4](05-accounting-tax-closing.md#a4)).

[← Finance guide](README.md) · Previous: [Treasury](03-treasury-banking.md) · Next: [Accounting, tax and closing](05-accounting-tax-closing.md)
