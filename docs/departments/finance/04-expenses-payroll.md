# 4. Expenses and payroll

[← Finance guide](README.md) · Previous: [Treasury](03-treasury-banking.md) · Next: [Accounting, tax and closing](05-accounting-tax-closing.md)

Menu: **Finance › Charges & paie**, two tabs: **Charges** (expenses) and **Paie** (payroll). Employees are managed from **Personnel › Employés** (or **Gérer les employés** on the Paie tab).

Roles:

| | Enter | Approve / refuse / cancel | Pay | Payroll |
|---|:--:|:--:|:--:|:--:|
| Finance | ✔ | | ✔ | prepare, edit, pay, print, transfer orders |
| Manager / Admin | ✔ | ✔ | ✔ | + employee files, validate, cancel, recompute |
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

The payroll runs month by month. Every rate, scale, ceiling and due date it uses (CNSS, IRPP scale, CSS, TFP, FOPROLOS, SMIG, overtime rates, accounts) is a **dated financial parameter**: it is read from **Comptabilité & fiscalité › Paramètres financiers** (Financial parameters) at the right date, never typed in this guide or in the code. See [07 Financial parameters](07-financial-parameters.md).

```
Set-up checklist ─► Employee files ─► (advance, paid at once) ─┐
                                                                ▼
 Prepare the month ─► Edit drafts ─► Validate 🔒 ─► Pay (cash / cheque / transfer order) ─► treasury + accounting
                                                       │
                     Payslips, livre de paie, état mensuel, attestations
```

Who does what on the payroll:

| | Finance | Manager / Admin |
|---|:--:|:--:|
| Prepare the month, edit drafts, enter advances | ✔ | ✔ |
| Change a base salary on a draft, create or edit an employee | | 🔒 ✔ |
| Validate drafts, cancel a slip, recompute at the payment date | | 🔒 ✔ |
| Pay, prepare / send / execute a transfer order | ✔ | ✔ |
| Print payslips, livre de paie, état mensuel; issue attestations | ✔ | ✔ |
| Cancel an attestation or an advance | | 🔒 ✔ |
| Edit financial parameters and the bank list | ✔ (Finance) | ✔ (Admin; a Manager reads only) |

The screenshots below were taken on 18/12/2026 in a demo database with fictitious employees ("EXEMPLE Salarié A…D"), signed in as Finance (Rim Exemple) or as a Manager (Sami Exemple) for the 🔒 actions.

## P1. Before your first payroll: the set-up checklist

**Where:** the yellow banner **Configuration de la paie : n points à compléter** (Payroll set-up), at the top of the *Paie* page and of *Paramètres financiers*. Click it to open the list.

![The set-up checklist: a red point (code d'exploitation), advice points and the checks that are done](images/p13-config-checklist.png)

Each line is a check. A green tick means done; a **red** warning is something that is **printed on validated payslips, attestations or transfer orders** and must be filled before the first payroll; an orange circle is advice. Each line is a link: it opens the parameter to fill (the row is highlighted) or the employee list.

| Check | Where to fill it |
|---|---|
| Employer CNSS affiliation number (N° d'affiliation CNSS employeur) | Paramètres financiers › Paie & CNSS |
| CNSS **code d'exploitation** | Paramètres financiers › Paie & CNSS |
| Collective agreement (Convention collective applicable) | Paramètres financiers › Paie & CNSS |
| Signatory of attestations (name and capacity) | Paramètres financiers › Paie & CNSS |
| Signatories of transfer orders (one or two) | Paramètres financiers › Paie & CNSS |
| Place printed on the documents (Lieu d'édition) — advice: empty prints the company's town | Paramètres financiers › Paie & CNSS |
| Bank account that pays the salaries (Compte bancaire de virement des salaires) — a drop-down of the active bank accounts | Paramètres financiers › Paie & CNSS |
| Payroll parameters still marked **À CONFIRMER** (count in brackets) — have the accountant confirm them | Paramètres financiers (badge on each row) |
| Working-hours regime (**40 h or 48 h**) of each employee — the line counts employees who follow the company default | Personnel › Employés (P2) |
| Bank of each employee paid by transfer | Personnel › Employés (P2) |
| SMIG of the year for each regime | Paramètres financiers › SMIG-SMAG |

**40 h or 48 h.** Both regimes exist side by side. The company default regime is a parameter (*Paie & CNSS*), and each regime has its own dated SMIG and hourly rules (*SMIG-SMAG*, *Heures sup & majorations*). An employee whose **Régime horaire** is set (P2) uses that regime; the others use the company default. The regime is frozen on each payslip. Ask the accountant which regime applies to which employees before the first payroll: it changes the SMIG, the hourly rate and the overtime.

## P2. The employee file

**Where:** *Personnel › Employés* (Employees), or **Gérer les employés** on the *Paie* page. 🔒 Creating or changing an employee is for a Manager or Admin; Finance reads the list.

![Employees: matricule, job, base salary, payment mode, status](images/p03-employees.png)

**Nouvel employé**, or click a row to open the file. The file has four sections:

- **Identité** (identity): matricule (automatic if empty), name, first name, **pièce d'identité** (CIN — 8 digits — passport or residence card) and its number, nationality, sex, date and place of birth, address, CNSS number.
- **Emploi et rémunération** (job and pay): job title, hiring date, **contract type** (CDI, CDD with its end date, CIVP/SIVP, Karama, apprenticeship, trainee), professional category, echelon, qualification, collective agreement (empty = the company's), cost centre, department, **base salary**, **Régime horaire**, payment mode (transfer, cash, cheque), **Banque** and **RIB**, linked shop-floor operator.
- **Situation familiale (IRPP)**: family situation, head of family, dependent parents (0 to 2), and the **children**: one line per child with first name, end of dependency, *à charge*, *étudiant non boursier* (student without grant), *handicapé* (disabled). Children are counted for the income tax at the reference date of the tax year (a financial parameter, 1 January by default). Without children entered, the number of dependent children is used.
- **Sortie** (exit): exit date and reason (needed for the work certificate, P11).

![The employee file: working-hours regime, bank and RIB](images/p06-employee-form.png)

**Régime horaire** (working-hours regime): *Défaut société* (company default), **48 h**, **40 h**, or *Temps partiel* (part-time, with its percentage). Leave *Défaut société* when the employee follows the company regime.

**Banque** is a drop-down of the banks managed in *Paramètres financiers › Banques* (F7). Each bank shows its RIB code (the first two digits of a RIB); a bank whose code is not yet checked shows *à confirmer*.

![The bank drop-down: each bank with its RIB code](images/p06b-bank-dropdown.png)

- Typing the **RIB** selects the bank from its first two digits.
- If the RIB's first two digits belong to another bank, a warning says so: correct the RIB or the bank.
- An employee entered before the list existed shows the old text ("Saisie précédente : …") until a bank is chosen.

**Shop-floor operators:** **Importer depuis les opérateurs** creates one employee for each active operator who has none, with the base salary left to fill in.

## P3. Salary advance

**Where:** *Paie › Avances › Nouvelle avance*.

![Advances](images/p02-advances.png)

Choose the employee, the **amount**, the date, the mode (cash from a cash box, or a bank) and notes. The advance (`AVS-…`) is **paid at once** and leaves the treasury on that date. It is **deducted automatically from the next payslips, oldest first**; a partly deducted advance keeps its remainder for the following month.

🔒 An advance not yet deducted can be cancelled by a Manager (with a reason). Once deducted, cancel the salary slip first.

## P4. Prepare the month and edit the drafts

**Where:** *Paie › Salaires du mois* (Salaries of the month).

![Payroll: the month's totals, the draft slips and the validated ones](images/p01-payroll.png)

**1. Prepare.** Choose the **Mois** (month) and click **Préparer le mois**. One **draft slip** is created for each active employee who has none this month (employees hired during the month are paid pro rata; nobody hired after the month). Advances in progress are deducted. The rates line ("CNSS salarié … %, CNSS patronale … %") and the tiles (brut, CNSS, IRPP, advances, net to pay, employer CNSS, TFP/FOPROLOS/work accident, total employer cost) come from the parameters in force.

The **planned payment date** of the month follows the parameter *Jour de paiement prévu* (0 = last day of the month). The tax of a slip is computed at that date.

**2. Edit the drafts.** For each employee, the draft table takes:

| Column | What to type |
|---|---|
| **Heures sup. (h)** | Overtime **in hours**: the amount is computed from the hourly rate of the employee's regime and the overtime rates in the parameters |
| Heures sup. | An overtime amount, only when it is not computed from hours |
| **Primes exceptionnelles uniquement** | Only exceptional bonuses (13th month, a one-off bonus): they are taxed by annual regularisation. A bonus paid every month will be a pay item of its own (later phase): do not type it here |
| Indemnités | Allowances |
| Absences | The amount deducted for absences |
| Autres retenues | Other deductions |
| Avances | The advance deducted (at most the advances in progress) |
| IRPP | Leave empty: IRPP and CSS are computed automatically. Typing a value fixes it by hand on this slip |
| Salaire de base | 🔒 Manager / Admin only |

Click **Enregistrer les modifications** (save). How a slip is computed:

```
brut            = base + overtime + bonuses + allowances − absences
CNSS employee   = brut × employee CNSS rate + brut × job-loss rate (employee)      (parameters, Paie & CNSS)
taxable income  = brut − CNSS employee (job-loss included)
IRPP, CSS       = annual scale and CSS rate at the planned payment date, applied to the taxable income after
                  the professional-expenses deduction and the family deductions   (parameters, IRPP & CSS)
net             = brut − CNSS employee − IRPP − CSS − other deductions − advances
employer cost   = brut + employer CNSS + job-loss (employer) + work accident + TFP + FOPROLOS
                                                                (parameters, Paie & CNSS and Taxes employeur)
```

> **Overtime of a 40 h employee.** Until overtime is counted week by week (a later phase), the hours typed in **Heures sup. (h)** all take the first 40 h band (+25 %, a parameter). If a 40 h employee worked **more than 8 overtime hours in one week**, type only the first 8 hours of that week in *Heures sup. (h)* and enter the hours above 8 as an **amount** in *Heures sup.*, computed at the second band (+50 %). Otherwise the employee is underpaid.


## P5. Validate the slips

🔒 **Manager / Admin.** Click **Valider les brouillons**, then **Confirmer la validation**.

![The manager's view: "Valider les brouillons" and "Annuler la fiche"](images/p05-payroll-manager.png)

A validated slip is a **snapshot**: it can no longer be edited, the employee, employer and parameter values are frozen on it, and its advances are recorded as deducted. The validation date is kept on the slip.

If a parameter changed since a draft was computed and this changes its figures, that draft is **recomputed and left in draft** instead of being validated; the message lists it ("recalculée(s) avec les paramètres en vigueur, à revoir avant validation"). Look at the new figures, then validate again.

A validated or paid slip cannot be printed while the employer CNSS affiliation number is empty (P1).

## P6. Pay the slips

**Where:** **Payer les fiches validées** (pay the validated slips).

![The payment panel: mode, account, date, reference](images/p04-pay-panel.png)

Choose **Mode de chaque employé** (each employee's own mode) or one mode for all, the **Compte** (cash box for cash, bank for transfer or cheque), the **Date** (today by default; never after today) and a **Référence**. **Confirmer le paiement**: the payment goes to the treasury and the accounting, and the slip becomes **Payée**.

Employees paid by **transfer** are better paid with a transfer order (P10).

**The tax is the one in force on the payment date.** If a tax parameter (IRPP scale, CSS…) is different on the payment date from the one used on the slip, and this changes the slip, **nothing is paid**: the message lists the slips and offers 🔒 **Recalculer à la date de paiement (dd/mm/yyyy)**. A Manager clicks it: the slips go back to **draft**, recomputed at that date. Check them, validate them (P5), then pay. Exception: in a **filed CNSS quarter** the recompute changes the tax only and the slips stay **validated**, ready to pay ([P14](#p14-locks-declared-months-and-closed-periods)). See also [P13](#p13-december-2026-salaries).

A payment dated before the slip's validation date is accepted with a warning.

## P7. Cancel a slip

🔒 **Manager / Admin:** **Annuler la fiche**, with a reason. A paid slip is **reversed in the treasury** and its advances become due again. A slip inside a transfer order is cancelled by cancelling the order first. A slip paid in a declared month cannot be cancelled (P14).

## P8. Print payslips

**One slip:** the document icon on the slip's row. **Langue des fiches** (language) chooses **Français** or **Français + arabe** (each French label with the Arabic under it). A draft prints with the **PROJET** (draft) watermark.

![A payslip in French and Arabic](images/p12-payslip-fr-ar.png)

The payslip shows the employer (name, CNSS number, code d'exploitation, agreement), the employee (matricule, CIN, CNSS number, category, contract, regime, family situation), the pay items with base, rate and amount, the employer charges, the year-to-date totals, the net to pay in figures and in words (in Arabic too on a bilingual slip), and the payment mode. The **Jours travaillés** (days worked) line uses the working days per month of the employee's regime, two dated parameters in *Paramètres financiers › Paie & CNSS*: 26 for 48 h, 21.67 for 40 h (pro rata for part time).

**Several slips:** **Imprimer les fiches** opens the print panel.

![Bulk print: tick the slips, choose the order, PDF or ZIP](images/p07-print-panel.png)

Tick the slips (drafts print with the PROJET watermark), choose the **Ordre** (matricule, name or cost centre), then **PDF (n fiches)** — one file, one page per slip — or **ZIP (un PDF par salarié)** — one file per employee, for e-mailing.

## P9. Livre de paie and état mensuel

**Where:** *Paie › Livre & états* (Register and statements).

![Livre & états: the month's register and statement, and the annual register](images/p08-livre-de-paie.png)

- **Livre de paie** (payroll register) of the month: **PDF**, **Excel** or **CSV**. It lists the validated and paid slips. The PDF is in two bands, "Partie salarié" (employee part) and "Partie employeur" (employer part), so the font stays readable; Excel and CSV carry every column.
- The register is **archived as it is** ("Livre arrêté le …", the filing date) when the month's tax return is filed, if all the month's slips are paid; otherwise when the CNSS quarter is filed. A download never archives: after filing, the archived copy is the one served.
- **État mensuel de paie** (monthly statement), **PDF** or **Excel**: totals per pay item and per cost centre, headcount, entries and exits, net per payment mode, and the amounts to pay with their **due dates** (CNSS, IRPP, CSS, TFP, FOPROLOS). Drafts are included, so it can be checked **before validation**: it then says "Provisoire — contient n brouillon(s)". When the month's slips are paid in different months, the IRPP to withhold is shown per payment month.
- **Récapitulatif annuel**: the annual register (PDF or Excel) for a chosen year.

![The monthly statement: provisional, with the due dates](images/p11-monthly-statement.png)

## P10. Transfer order to the bank

**Where:** *Paie › Virements* (Transfers). The order gathers the validated slips paid by transfer that have a RIB and are not in another order.

![A transfer order refused: two slips need recomputing at the execution date](images/p09-transfer-order.png)

1. **Compte à débiter** (account to debit; default: the payroll bank account parameter) and **Date d'exécution** (execution date, today or later). **Préparer l'ordre**.
2. The order (`OV-…`) is created with one line per employee. **Fiches non reprises** lists the slips left out and why: no RIB, or **Recalcul requis** (recompute needed) with the net before and after, when the tax at the execution date differs from the slip's. 🔒 **Recalculer à la date de paiement** puts that slip back to draft, recomputed at the execution date: validate it, then prepare another order for it. When no slip can go into the order (the screenshot), no order is created and only this list is shown.
3. **Lettre à la banque** (PDF letter with the signatories) and the transfer file. When the debit bank's format is not configured, the file is a **CSV de contrôle (pas le format de la banque)**: it is **for checking only**, not for uploading to the bank.
4. **Marquer envoyé** (sent to the bank). Refused if the parameters changed the slips since the order was prepared.
5. **Marquer exécuté** on or after the day the bank transferred (never a future date): every slip becomes **Payée** on that date, with the order number as reference.
6. Cancelling an order (with a reason) frees its slips.

## P11. Attestations

**Where:** *Paie › Attestations* › **Établir une attestation**.

![Attestations issued: number, type, employee, date](images/p10-attestations.png)

Three types: **Attestation de travail** (employment), **Attestation de salaire** (salary: average of the last paid months — the number of months is a parameter, or the current base salary) and **Certificat de travail** (work certificate, only for an employee whose exit date is entered; it mentions neither the reason for leaving nor any appraisal). Optional **Objet** (e.g. a bank loan file). **Établir et imprimer** gives a numbered PDF (`ATT-…`) signed by the signatory parameter (name, title and civility *M.* / *Mme*, in *Paramètres financiers › Paie & CNSS*; with no civility the text reads "Je soussigné(e)"). The text is frozen at issue. 🔒 A Manager can cancel one.

## P12. Job-loss insurance shortfall report

**Where:** at the bottom of *Salaires du mois*, **État de rattrapage — assurance perte d'emploi** (read-only).

It lists, per employee and quarter, the validated slips that were made **without** the job-loss insurance contribution, with the base and the employee and employer shares at the rates in force. **Nothing is created**: no slip, no accounting entry. Whether the company recovers the employee share or bears it is the company's decision.

> **Before acting on it**, check the CNSS notices (avis) received for those quarters with the accountant: the CNSS may already have charged the contribution, or not.

## P13. December 2026 salaries

The rate of the CSS (social solidarity contribution) changes on **1 January 2027** in the parameters (*IRPP & CSS*, see [F3](07-financial-parameters.md#f3-see-the-history-of-a-value)). The tax withheld is the one **in force on the payment date**, so the same December slip gives two different nets:

- **Paid on or before 31/12/2026** (by *Payer*, or an order executed by 31/12): the 2026 CSS rate. Nothing special.
- **Paid in January 2027** (an order executed on 05/01/2027, for example): the 2027 rate. The application refuses to pay the slips as validated and shows **Recalcul requis**, with the net before and after (in the screenshot of P10: 1 392,545 → 1 385,534). A Manager clicks **Recalculer à la date de paiement**, validates again, and the order is prepared again.

The monthly return of **January 2027** then declares the salaries **paid in January**; it is due on **20/02/2027**. Their **CNSS** stays in the **Q4 2026** CNSS declaration, due on **15/01/2027**, because the CNSS follows the period worked, not the payment date. If the Q4 2026 declaration is already filed when the slips are paid ([P15](#p15-quarterly-cnss-declaration)), the recompute changes the tax only: the slips stay validated and their CNSS amounts stay as declared. The application does not choose for you: decide the payment date with the accountant.

## P14. Locks: declared months and closed periods

- A **closed period** (month-end close) blocks any advance, payroll, payment or cancellation dated in it ([A6](05-accounting-tax-closing.md#a6-close-the-month)).
- A **filed monthly tax return** declares the salaries **paid** in that month. A slip paid in a declared month can no longer be changed, recomputed or cancelled, and no payment can be dated in that month. A slip of that period that is **not yet paid** stays payable in a later month.
- A **filed CNSS quarter** ("Marquer déposée", [P15](#p15-quarterly-cnss-declaration)) locks the slips of its months: they can no longer be edited, recomputed into a draft or cancelled. A validated slip of that quarter that is **not yet paid** stays payable; if the tax of the payment date differs, **Recalculer à la date de paiement** recomputes the tax only and the slip stays validated, with the CNSS amounts as declared.
- A locked slip is corrected by a **regularisation slip** on a later month, never changed.
- Parameters follow the same rule: a value cannot take effect on or before a declared or closed day ([F5](07-financial-parameters.md#f5-locks)).

> **Month close.** The close blocks while there are slips not validated, or active employees with no slip for the month ([A6](05-accounting-tax-closing.md#a6-close-the-month)). Withholding on salaries (IRPP + CSS), TFP and FOPROLOS feed the monthly tax return ([A4](05-accounting-tax-closing.md#a4-monthly-tax-return)).

## P15. Quarterly CNSS declaration

**Where:** *Paie › Déclaration CNSS*. Finance, Manager and Administrator read it; 🔒 **Finance or Administrator** marks it filed.

![The CNSS declaration of Q4 2026: salary subject to CNSS per month, job-loss insurance, contributions, and the filing form](images/p15-cnss-declaration.png)

1. Choose the **Quarter** and **Year**. The table lists, per employee, the **CNSS number**, the **salary subject to CNSS** of each of the three months and of the quarter, the **job-loss insurance** (employee + employer) and the **contributions** due, with a total row. Under the table: the CNSS employee and employer shares, each job-loss share and the work accident, shown apart. The contributions **include the job-loss insurance**. The deadline comes from the parameter *Échéances déclaratives › Jour limite de la déclaration / paiement CNSS* (the 15th of the month after the quarter by default).
2. Only **validated** or **paid** slips are declared. **Alerts** flag what to fix before filing:
   - an employee without a **CNSS number** (complete it on the employee file, [P2](#p2-the-employee-file));
   - slips of the quarter still **in draft** (validate them, [P5](#p5-validate-the-slips), or cancel them);
   - the employer's **CNSS affiliation number** missing: enter it in *Paramètres financiers › Paie & CNSS* ([P1](#p1-before-your-first-payroll-the-set-up-checklist)).
3. **Exporter en Excel** gives the figures to carry over to the CNSS return (online or on paper); **Imprimer la déclaration** gives a PDF with the company header to keep on file. TFP and FOPROLOS are not in this declaration: they are paid to the tax office with the monthly return ([A4](05-accounting-tax-closing.md#a4-monthly-tax-return)).
4. Once the declaration is filed with the CNSS, enter the **Date du dépôt** (filing date: after the end of the quarter, not after today) and an optional **reference**, then **Marquer déposée** (mark as filed). The button stays disabled while slips of the quarter are in draft. Filing:
   - freezes the declaration as it was filed: the screen, the Excel file and the PDF ("Déposée le …") no longer change;
   - **locks the slips of the quarter** ([P14](#p14-locks-declared-months-and-closed-periods));
   - archives the **livre de paie** of each month of the quarter not archived yet, "arrêté" on the filing date ([P9](#p9-livre-de-paie-and-état-mensuel)).
5. 🔒 **Annuler le dépôt** (cancel the filing, Finance or Administrator, with a reason) is possible for the **last** filed quarter only, to file a corrected declaration. The slips are unlocked and the copies archived at that filing are removed. Both actions are written to the audit trail.

[← Finance guide](README.md) · Previous: [Treasury](03-treasury-banking.md) · Next: [Accounting, tax and closing](05-accounting-tax-closing.md)
