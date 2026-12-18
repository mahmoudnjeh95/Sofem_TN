# 7. Financial parameters

[← Finance guide](README.md) · Previous: [Roles, controls, troubleshooting](06-roles-controls-troubleshooting.md)

Menu: **Finance › Comptabilité & fiscalité › Paramètres financiers** (Financial parameters).

Every rate, percentage, scale, ceiling, due date and account that can change with the law or with the company's choices lives here, **with a date**: payroll (CNSS, IRPP scale, CSS, TFP, FOPROLOS, SMIG for 40 h and 48 h, overtime rates, leave), declaration due dates, payroll accounts, sales and purchase taxes (VAT, FODEC, stamp duty, withholdings), TEJ codes, and the list of banks. A change is never typed over the old value: it is a **new value with an effective date**, and the old one stays in the history. Documents already validated keep the value they were made with.

Who:

| | Read | Add a value, confirm, edit banks |
|---|:--:|:--:|
| Finance | ✔ | ✔ |
| Admin | ✔ | ✔ |
| Manager | ✔ | |

The screenshots were taken on 18/12/2026 in a demo database, signed in as Finance (Rim Exemple).

## F1. Read the values in force on a date

![Paramètres financiers: the Paie & CNSS tab](images/f01-financial-parameters.png)

1. **Valeurs en vigueur au** (values in force on): today by default. Choose another date to see the values that applied, or will apply, on that day.
2. One **tab** per subject:

| Tab | What is in it |
|---|---|
| **Paie & CNSS** | CNSS employee and employer rates, job-loss insurance, work accident, CNSS ceiling, company default working-hours regime, working days per month for 48 h and for 40 h (the "Jours travaillés" line of the slip), planned payment day, employer CNSS number and code d'exploitation, collective agreement, signatories (with the attestation signatory's civility M. / Mme), place of issue, payroll bank account, attestation settings |
| **IRPP & CSS** | Annual IRPP scale, professional-expenses deduction, family deductions, CSS rate |
| **Taxes employeur** | TFP, FOPROLOS, exemptions, 13th-month provision |
| **SMIG-SMAG** | Monthly and hourly SMIG for the **48 h** and the **40 h** regime |
| **Heures sup & majorations** | Overtime thresholds and rates per regime, part-time, public holidays, weekly rest |
| **Congés** | Paid leave acquisition and limits |
| **Rubriques & exonérations** | Severance, fixed-term contract cases, exempt items |
| **Échéances déclaratives** | Monthly return, CNSS, employer declaration, corporate tax due dates; TEJ payroll codes; HR alerts |
| **Comptes comptables** | Payroll accounts (salaries, CNSS, IRPP, CSS, staff…) |
| **Fiscalité ventes / achats** | VAT, FODEC, stamp duty, withholding rates and thresholds, cash payment ceiling, expense approval threshold, supplier payment delay |
| **TEJ** | TEJ platform codes for withholdings |
| **Constantes de calcul** | Rules fixed in the program (rounding to the millime, annualisation…): shown for information, never editable |
| **Banques** | The list of banks (F7) |

3. Each row shows the **Valeur** (value), **Depuis le** (in force since), the **Prochaine valeur** (next value already entered, with its date), and the **Source** (legal text, CNSS notice…). The icons on the right open the history (F3) and add a new value (F4).

## F2. The "À CONFIRMER" badge

![The banner "n paramètres à confirmer par le comptable" and the badges](images/f01-financial-parameters.png)

Values that were set up from general knowledge and have not been checked by the accountant carry the **À CONFIRMER** badge, and the yellow banner counts them (click it to list them). When the accountant has checked a value against its source, click **Confirmer** on its row: the badge goes, and the confirmation is written to the audit trail with your name.

If the value is wrong, do not confirm it: add the right value with its date (F4).

## F3. See the history of a value

Click the history icon of a row.

![History of the CSS rate: one value from 2025, one from 01/01/2027](images/f02-parameter-history.png)

Every value the parameter has had, with its effective date, its source, the person who entered it and when. A **future** value (effective date after today) that is not used yet can be cancelled from here (**Annuler cette valeur future**); a value already in force is never cancelled, it is replaced by a new dated value. In this example, the CSS rate has a value in force since 2025 and a new one from 01/01/2027: that is what makes the December 2026 salaries depend on their payment date ([P13](04-expenses-payroll.md#p13-december-2026-salaries)).

## F4. Add a new dated value

Click the **+** icon of a row: **Nouvelle valeur** (new value).

![A new value of the 40 h SMIG, effective 01/01/2027 (fictitious figure)](images/f03-new-dated-value.png)

> **Do not enter this value.** The amount in the screenshot is fictitious. Enter a new SMIG only from the published decree, with the effective date the decree gives.

1. **Valeur**: the new value (for the IRPP scale, an editable table: one line per bracket with its annual ceiling and rate; the last bracket has no ceiling).
2. **Date d'effet** (effective date): the value applies from this day. Payslips and returns already validated keep the old value.
3. **Source**: mandatory for a legal value (decree, finance law, CNSS notice…).
4. **Commentaire** (optional), then **Enregistrer la nouvelle valeur**.

Some settings are not dated (a number, a signatory, an account): the new value replaces the current one, which stays in the history.

The values are checked: rates between 0 and 100 %, overtime rates up to 300 %, whole numbers for counts, accounts that exist in the chart of accounts, real dates, the employer CNSS number with its key, an IRPP scale with increasing ceilings.

## F5. Locks

A value **cannot take effect on or before**:

- a **closed period** (month-end close);
- a month whose **tax return is filed**, or a **CNSS quarter filed**;
- the period or payment date of a **validated or paid payslip**.

The line "Dernier jour déclaré : …" under the date says up to which day the values are locked. To change a rate after that day, enter a new value dated after it. The same rule applies to cancelling a value. The message names what blocks it.

## F6. Settings that moved here

The rates and taxes that used to be in *Administration › Paramétrage › Paramètres* (sections *Taxes et retenues*, *Finance*, *Paie*) are now here: VAT, FODEC, stamp duty, customer and supplier withholdings, cash payment confirmation, expense approval threshold, supplier payment delay, CNSS rates, TEJ codes. On the old settings page they are read-only, with the link "Déplacé vers Paramètres financiers". Company information (name, tax id, address) stays on the settings page.

## F7. Banks (Banques)

**Where:** the **Banques** tab (the last one: scroll the tab bar to the right).

![The bank list: code, name, RIB code, BIC, transfer file format, status](images/f04-banks.png)

The banks offered in the **Banque** drop-down of the employee file ([P2](04-expenses-payroll.md#p2-the-employee-file)) and of the treasury account form ([T1](03-treasury-banking.md#t1-open-a-bank-account-or-cash-box)).

| Column | Meaning |
|---|---|
| Code | Short code (ATB, BIAT, STB…) |
| Nom | Bank name |
| Code RIB | The two first digits of a RIB at this bank: used to recognise the bank when a RIB is typed |
| BIC | SWIFT code |
| Format du fichier de virement | The file produced for a salary transfer order. *CSV de contrôle (pas le format de la banque)* is for checking only, until the bank's own format is added |
| Statut | Active or inactive (an inactive bank is no longer offered) |

**Nouvelle banque** adds one; the pencil edits one. The form has the **À CONFIRMER** box.

> **The RIB codes and BICs delivered with the application are marked À CONFIRMER**: they were not checked against an official list, and some are empty. Have the accountant check them against the Central Bank (BCT) list, correct them, then untick À CONFIRMER.

## F8. The payroll set-up checklist

The banner **Configuration de la paie : n points à compléter** is shown here and on the *Paie* page. Its lines link to the parameter to fill (the tab opens and the row is highlighted). See [P1](04-expenses-payroll.md#p1-before-your-first-payroll-the-set-up-checklist).

[← Finance guide](README.md) · Previous: [Roles, controls, troubleshooting](06-roles-controls-troubleshooting.md)
