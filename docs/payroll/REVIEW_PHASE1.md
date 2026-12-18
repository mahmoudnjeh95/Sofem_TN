# Payroll Phase 1 — accountant's review

| | |
|---|---|
| Reviewed | commit `3531cc1` (Phase 0 review fixes) and commit `d9f64af` (Phase 1), checked against `ACCOUNTANT_SPEC.md` P1.1–P1.8 and `REVIEW_PHASE0.md` R0.1–R0.11 |
| Date | 18 December 2026 |
| Reviewer | Expert-comptable (payroll / social / tax) |
| Read | `docs/payroll/DEV_NOTES.md` (Phase 1, deviations 1–10, Q-DEV-5 to Q-DEV-11); `backend/payroll/{documents,labels,engine,params}.py`; `backend/routes/{paie,paie_documents,tva}.py`; migration `0036_paie_documents.sql`; `tests/test_payroll_phase1.py` and `tests/test_payroll_review0.py` |
| Samples | All 11 PDFs in `docs/payroll/samples/`: rendered to images and checked visually (Arabic zoomed to 200 dpi); text extracted; PDF outline of the bulk print read |
| Tests run | `pytest test_payroll_phase1.py test_payroll_review0.py test_payroll_phase0.py test_payroll_engine.py`: **100 passed**. `vitest src/features/finance/payroll`: **44 passed**. Two extra scenario tests written in the scratchpad only (not in the repository); their results are below (R1.1, R1.2). |

## Verdict: **APPROVED WITH FIXES — one blocking fix for transfer orders**

All eleven Phase 0 findings are fixed or deferred as agreed. R0.1 and R0.2 give my expected figures.

Phase 1 is complete and good:
* the payslip carries all 19 mandatory items;
* every amount I recomputed on the samples is right;
* the documents agree with each other to the millime (payslip, livre de paie, état mensuel, transfer order,
  attestation de salaire).

Two defects concern December salaries paid in January 2027, exactly the case two weeks from now:

* **R1.1 — BLOCKING.** A transfer order can be prepared, and its letter sent to the bank, with a net that
  becomes wrong on the execution date. The error only appears when the order is marked executed, after the
  bank has already paid. Until R1.1 is fixed, **do not create transfer orders with an execution date in 2027
  for slips validated with a 2026 payment date**. Pay those slips with "Payer" instead, which refuses them
  correctly.
* **R1.2 — IMPORTANT.** Since R0.2, the monthly return declares salaries by **payment** month. The lock
  still works by **period** month. Once the December return is filed, a December slip that is still unpaid
  can neither be paid nor recalculated: a dead end, reproduced in a test.

The other findings are minor.

## 1. Phase 0 review — status of each finding

| # | Status | Checked |
|---|---|---|
| R0.1 Payment at another tax date | **Fixed.** | `paie.py:918-963` `pay_slips`: the slip is recomputed in memory on the payment date and refused with 409 `RECALCUL_REQUIS` if IRPP, CSS, TFP, FOPROLOS or net change. There is no override. `recalculer` (`paie.py:984`) sends the slip back to draft with the new planned date, releases its advance deductions and refreshes the later cumuls. Test `test_R0_1_payment_in_2027_refused_then_recomputed`: **CSS 12.802, net 1 281.757, IRPP 174.227**, my figures. A drift that changes no amount (`irpp_parent_plafond` only) is paid, which is correct. **Gap:** transfer orders do not check the tax date when the order is prepared; see R1.1. |
| R0.2 Monthly return by payment month | **Fixed.** | `tva.compute`: IRPP (`RS_SALAIRES`), CSS on its own line (`CSS_SALAIRES`), TFP and FOPROLOS come from slips with status PAYE whose `date_paiement` is in the month. Validated but unpaid slips are shown for information only. Test `test_R0_2_return_by_payment_month`: **January IRPP 174.227, CSS 12.802, TFP 16.262, FOPROLOS 16.262; December 0**, my figures. **Consequence not carried through:** the lock and the livre archive still work by period; see R1.2 and R1.3. |
| R0.3 Job-loss insurance shortfall | **Report built.** | Read-only report: 12 months at 1 626.202 → **97.572 on each side**, and nothing is posted. **The decision is still SOFEM's** (see §6). |
| R0.4 2027 SMIG seeds | **Done for the 48-hour regime.** | `smig_horaire_48` = 2.800 from 01/01/2027, flagged À CONFIRMER. The 40-hour regime: see Q-DEV-5. |
| R0.5 Due dates read on their own date | **Fixed.** | `tva.echeances_config(store)`: each due date is read on the date it applies to. |
| R0.6 Lock per sub-section | **Fixed.** | `catalogue.lock_scope`. The closed accounting period also locks payroll and tax values (Q-DEV-6: agreed). |
| R0.7 Default working-hours regime dated | **Fixed.** | |
| R0.8 C.11 values visible | **Fixed.** | Sub-section `systeme`, read-only, 403 on any edit. |
| R0.9 `paie_compte_virement_id` | **Fixed.** | Must be an active BANQUE account of the treasury. |
| R0.10 VAT/TCL literals outside payroll | **Deferred, as agreed.** | Deviation 7. |
| R0.11 `SECRET_KEY` for the tests | **Fixed.** | The documented pytest command now runs as written. |
| Q-DEV-3 | **Done.** | VAT, FODEC, stamp duty and withholding rates refuse a future-dated value. |
| Q-DEV-4 | **Done.** | `declaration_mensuelle_jour_non_teledeclarant` = 28. |

## 2. Sample documents — what I checked

### 2.1 Payslip v2: the 19 mandatory items

Checked on the PAYE sample (EMP-002), the draft (EMP-003) and the validated FR+AR sample (EMP-001):

| # | Item | Present | Remark |
|---|---|---|---|
| 1 | Company name, address, matricule fiscal | ✔ | |
| 2 | Employer CNSS affiliation n° + code d'exploitation | ✔ | "12345678-12 — Code d'exploitation 001". The payslip is refused (409) when the number is empty. |
| 3 | Collective agreement | ✔ | |
| 4 | Name, internal matricule | ✔ | |
| 5 | Identity document with its type | ✔ | "CIN 00000001", "Passeport XX000003" |
| 6 | Employee's CNSS n° | ✔ | |
| 7 | Job, category, échelon | ✔ | "B — Échelon 3" |
| 8 | Hire date, seniority at period end | ✔ | 01/02/2021 → **5 ans 9 mois** at 30/11/2026, correct |
| 9 | Contract type | ✔ | "CDD jusqu'au 30/06/2027" |
| 10 | Head of family, children counted, dependent parents | ✔ | Students and disabled children are shown when there are any (`documents.py:307`) |
| 11 | Working-hours regime | ✔ | |
| 12 | Pay period from … to … | ✔ | Narrowed to the hire or exit date when the month is partial |
| 13 | Payment date and mode, bank + masked RIB | ✔ | "(prévue)" until the slip is paid. "**** **** **** **** 4520" matches the RIB on the transfer order. |
| 14 | Days worked / payable, normal hours, absence hours | ✔ | Derived from employment days until attendance exists (Q-DEV-10) |
| Body | Code, label, base, number, rate, gain, deduction; overtime with hours, hourly rate, majoration % and amount; gross; CNSS base; taxable income; IRPP; CSS with rate; net in figures and words | ✔ | Overtime line: 6 h × 7.212 × 175 % = **75.721** |
| 15 | Year-to-date totals | ✔ | See R1.6 (label of the CNSS cumul) |
| 16 | Leave | ✔ | "—" until Phase 3, as specified |
| 17 | Employer contributions with rates, total employer cost | ✔ | |
| 18 | Footer text `fiche_mention_bas` | ✔ | |
| 19 | Slip n°, "Édité le", page x/y | ✔ | |
| P0.5 | Draft watermark, no signature blocks | ✔ | "PROJET — NON VALABLE", title "PROJET DE BULLETIN DE PAIE" |

**Amounts recomputed by hand, all correct.**

* **EMP-002**, gross 2 300.000, not head of family:
  * CNSS 211.140 + job-loss insurance 11.500 → taxable income **2 077.360**;
  * IRPP **344.041** (annual 22 928.320 after professional expenses);
  * CSS 0.5 % **9.553**; net **1 723.766**;
  * employer cost **2 750.110** (381.110 + 11.500 + 11.500 + 23.000 + 23.000).
* **EMP-003**, gross 1 000.000: taxable income **903.200**, IRPP **59.432**, CSS **4.064**, net **839.704**.
* **EMP-001**, gross 1 725.721 including a one-off bonus of 150, head of family with 2 children:
  * CNSS 158.421 + 8.629 → taxable income **1 558.671**;
  * IRPP 163.968 on the regular salary + 30.483 differential on the bonus = **194.451**;
  * CSS **6.806**, net **1 357.414**, employer cost **2 063.445**.
* **Cumuls (EMP-001)**: brut 4 725.721 = 1 500 + 1 500 + 1 725.721; IRPP 491.611 = 2 × 148.580 + 194.451.

**Arabic version (FR_AR).** The Arabic is correctly joined and runs right to left. The terms are the
usual Tunisian ones, for example الخطة (job), تاريخ الانتداب (hire date), الأبناء في الكفالة (dependent
children) and الصافي للدفع (net to pay). For gaps and wording see R1.9.

### 2.2 Bulk print
3 pages, one per employee; the PDF outline has one entry per employee ("EMP-001 EXEMPLE Salarié A", …). The
draft is included only with `brouillons=1` and carries the watermark.

### 2.3 Livre de paie
* **Monthly totals** agree with the two payslips (EMP-003's draft is excluded): brut **4 025.721**, CNSS
  employee 369.561 + job-loss 20.129, IRPP **538.492**, CSS **16.359**, net **3 081.180**, employer CNSS
  667.062, AT 20.129, TFP/FOPROLOS 40.257 each, cost **4 813.555**.
* The employer CNSS n° is in the header, the page shows "Page 1 / 1", and a test covers "À reporter" /
  "Report" on a 40-line register.
* **Annual**: one row per employee with the 12 months of gross pay. EMP-001: CNSS 433.821 = 2 × 137.700 +
  158.421; job-loss 23.629. Total cost **16 292.275** = 5 650.545 + 8 250.330 + 2 391.400. Correct.
* The PDF font is too small: see Q-DEV-11.

### 2.4 Transfer order
* The letter has the wording required by the spec, the debit account, each employee's RIB in full (correct:
  the letter is for the bank), the bank code, total **1 357.414** = EMP-001's net, the total in words, the
  number of transfers and two signatories.
* **Defect:** the letter is dated 18/12/2026 but asks for execution on **30/11/2026**, a date already
  passed. This is accepted today; see R1.5.

### 2.5 Attestations
* All three carry the employer's identity (MF, CNSS n°) and the signatory's name and capacity, and use
  continuous numbering ATT-2026-0001 → 0003.
* **Attestation de travail**: "depuis le 01/02/2021 à ce jour en qualité de Comptable, catégorie A",
  contract type, purpose. ✔
* **Attestation de salaire**: amounts taken from the paid slips (09 and 10/2026, gross 1 500.000, net
  **1 200.332**, recomputed by me), with the months listed. ✔
* **Certificat de travail**: entry and exit dates, job held with its dates, "libre de tout engagement". It
  gives **no reason for leaving** and no judgement. ✔
* Wording defects: see R1.7.

### 2.6 État mensuel de paie
Totals by item, by cost centre, by payment mode and the CNSS total (**1 369.510** = 486.490 + 857.891 +
25.129) are consistent with the slips, drafts included. That is correct for a document signed before
validation. CNSS due date **15/01/2027** for Q4 is correct. The IRPP, CSS, TFP and FOPROLOS due dates are not
correct: see R1.4.

## 3. Findings

### R1.1 — BLOCKING — transfer order prepared with a net the execution date will refuse
* **Where:** `backend/routes/paie_documents.py:657-712` (`create_virement`); the same gap applies when the
  order is marked "envoyé" to the bank.
* **What is wrong:** R0.1 is applied only at `executer`, which is after the bank has paid.
  * `create_virement` takes `net_a_payer` as computed at validation. It never checks the tax parameters of
    `date_execution`.
  * Reproduced in the scratchpad test: a December 2026 slip validated for 31/12/2026, order created with
    execution 05/01/2027.
    * Result: **201**, letter total = the 2026 net.
    * "Marquer exécuté" then returns **409 RECALCUL_REQUIS** (CSS 6.610 → 13.219, net 1 277.532 →
      1 270.923).
  * By then the bank has transferred the 2026 net. The employee has received 6.609 too much, the CSS is
    under-withheld, and the slip cannot be paid in the application without a manual correction.
* **Correct rule:** the tax is the one in force on the date the salary is paid, and for a transfer that is
  the execution date.
  * When the order is created **and** when it is marked as sent, run the same check as `pay_slips`
    (`_at_payment_date(slip, date_execution)`).
  * A slip whose IRPP, CSS, TFP, FOPROLOS or net would change goes into `rejets` with the reason
    "Recalcul requis à la date d'exécution du dd/mm/yyyy" and the button "Recalculer à la date de
    paiement".
  * If every slip is rejected, answer 409 `RECALCUL_REQUIS`. The bank letter must never show a net that
    the execution will refuse.
  * Changing the execution date at `executer` stays checked as today.
* **Expected numbers** (spec example E1: base 1 500, 10 h at 75 %, head of family with 2 children):
  * slip validated for 31/12/2026, order with execution 05/01/2027 → slip rejected, net shown
    1 288.158 → 1 281.757;
  * after "Recalculer à la date de paiement" (05/01/2027) and validation → order total **1 281.757**, in
    words "mille deux cent quatre-vingt-un dinars et sept cent cinquante-sept millimes";
  * once executed, the January 2027 return shows IRPP 174.227, CSS 12.802, TFP 16.262, FOPROLOS 16.262.
* **Deadline:** before any transfer order is prepared for the December 2026 salaries.

### R1.2 — IMPORTANT — the declared-month lock still works by period, not by payment month
* **Where:** `backend/routes/paie.py:637-649` (`_lock_check`), used by `recalculer`, editing, validating
  and cancelling slips.
* **What is wrong:** a filed monthly return of month M locks every slip whose **period** is M. Since R0.2,
  the return of M declares the salaries **paid** in M. An unpaid slip of period M is not in that return
  at all.
  * Reproduced in the scratchpad test: a December 2026 slip validated for 31/12/2026, unpaid, with the
    December return filed.
    * Paying it on 25/01/2027 → 409 `RECALCUL_REQUIS` (correct).
    * `recalculer` → **409 "Mois déclaré (2026-12) : passez une fiche de régularisation"**.
  * The slip can be neither paid nor recalculated. A late-hire draft for December created after the
    December return was filed is also refused, for no reason.
* **Correct rule:**
  * A filed return of month M locks:
    * (a) slips that are **PAYE with `date_paiement` in M**;
    * (b) any new payment dated in M (already done in `pay_slips`).
  * A filed CNSS quarter locks the slips whose period is in the quarter (already done).
  * The closed accounting period locks as today.
  * A BROUILLON or VALIDE slip that is **unpaid** in a period whose monthly return is filed is **not**
    locked by that return.
* **Expected numbers:** same slip, December return filed on 15/01/2027:
  * `recalculer` to 25/01/2027 is accepted, giving **CSS 12.802, net 1 281.757** (IRPP 174.227);
  * it is then validated and paid on 25/01/2027;
  * the January return shows IRPP 174.227 / CSS 12.802 / TFP 16.262 / FOPROLOS 16.262, and the filed
    December return is unchanged.
* **Deadline:** before the December 2026 return is filed (20/01/2027). Until then, the workaround is to pay
  every December slip before filing the December return.

### R1.3 — MINOR — the livre de paie archive is triggered by the period's return and dated "now"
* **Where:** `paie_documents.py:412-414` (`_livre_filed`), `:482-492`.
* **What is wrong:**
  * The livre of M is archived the first time someone downloads it after the return of M is filed. With
    R0.2 that return does not cover unpaid slips of M, and once R1.2 is fixed those slips can still be
    recalculated, which would make the archived livre wrong.
  * "Livre arrêté le" prints the download date (`datetime.now()`), not the filing date.
  * If nobody downloads the livre, nothing is ever archived.
* **Correct rule:**
  * Archive the livre of M when the return of M is filed **and** no slip of period M is still
    BROUILLON or VALIDE.
  * Otherwise, archive it when the CNSS quarter containing M is filed.
  * Do it at that event, not on download, and print "Livre arrêté le" with `date_depot` (or the CNSS
    filing date).

### R1.4 — MINOR — état mensuel: a single tax due date taken from the latest planned date
* **Where:** `paie_documents.py:530-543` (`_recap_data`).
* **What is wrong:**
  * One due date applies to all IRPP, CSS, TFP and FOPROLOS, taken from the latest actual or planned
    payment date.
  * A planned date already past is taken as the payment date. In the sample, EMP-001 and EMP-003 are
    planned for 30/11/2026 but unpaid on 18/12/2026, so they will be paid in December at the earliest.
  * The line is labelled "IRPP retenu", but it includes drafts and unpaid slips.
* **Correct rule:**
  * Split the tax lines by the due date that follows from the payment month.
    * PAYE slip: `date_paiement`.
    * Otherwise: the later of `date_paiement_prevue` and today.
  * Due date = day `declaration_mensuelle_jour` of the following month.
  * Label the lines "IRPP à retenir" / "CSS à retenir".
  * Print "Provisoire — contient n brouillon(s)" when drafts are included.
* **Expected numbers on the sample** (today 18/12/2026):
  * EMP-002, paid 30/11: IRPP 344.041, CSS 9.553, TFP 23.000, FOPROLOS 23.000, due **20/12/2026**.
  * EMP-001 + EMP-003: IRPP **253.883**, CSS **10.870**, TFP **27.257**, FOPROLOS **27.257**, due
    **20/01/2027**.
  * CNSS stays at 1 369.510, due 15/01/2027.

### R1.5 — MINOR — payment and execution dates are not checked against today
* **Where:**
  * `paie_documents.py:657` (`create_virement`): `date_execution` is not checked;
  * `:866` (`executer`) and `paie.py:967` (`payer`): no upper limit on the date.
* **What is wrong:**
  * The sample order, created 18/12/2026, asks the bank to execute on 30/11/2026.
  * A slip can be marked paid on a future date, or backdated to an earlier month whose return is not
    filed yet, which declares the tax in the wrong month.
* **Correct rule:**
  * Creating an order: `date_execution` ≥ today.
  * "Payer" and "Marquer exécuté": date ≤ today, because recording a payment records a fact. Warn when
    the date is earlier than the slip's validation date.

### R1.6 — MINOR — the "CNSS salarié" cumul on the payslip includes the job-loss insurance; the livre does not
* **Where:** cumul columns in `payroll/documents.py` (item 15).
* **What is wrong:** on EMP-001 the payslip cumul shows **457.450** under "CNSS salarié". The livre shows
  "CNSS sal." **433.821** and "Perte empl. sal." **23.629** separately. The sum is the same, but the two
  documents give two figures under the same label.
* **Correct rule:** either label the payslip column "CNSS salarié (y c. perte d'emploi)", or print a
  separate job-loss cumul, as the livre does (preferred).

### R1.7 — MINOR — attestation wording: grammatical agreement and identity-document article
* **Where:** `paie_documents.py:1075-1105`.
* **What is wrong:**
  * The employee's sex is known, yet the text prints "Madame … immatriculé(e) … employé(e) … l'intéressé(e)".
  * The identity document is preceded by "titulaire de la Passeport n°", which is ungrammatical.
* **Correct rule:**
  * Agree with `sexe`: "immatriculée / employée / l'intéressée" for F, masculine for M. Keep "(e)" only
    when the sex is unknown.
  * Use the right article for each document type: "de la CIN n°", "du passeport n°", "de la carte de
    séjour n°".

### R1.8 — MINOR — livre de paie subtitle incomplete
* **Where:** `paie_documents.py:450`.
* **What is wrong:** the subtitle prints "Période du 01/11/2026 —" with no end date.
* **Correct rule:** "Période du 01/11/2026 au 30/11/2026 — n bulletin(s) validé(s) ou payé(s)".

### R1.9 — MINOR — Arabic version incomplete; some terms to adjust
* **Where:** `payroll/labels.py` (`AR`).
* **What is missing in Arabic:**
  * the title (suggest "بطاقة خلاص" or "ورقة الأجر");
  * the labels of the period line: Jours travaillés أيام العمل, Jours payés الأيام الخالصة, Heures
    normales الساعات العادية, Heures d'absence ساعات الغياب;
  * the table headers;
  * the main body lines: الأجر الأساسي, الساعات الإضافية, الأجر الخام, الأجر الخاضع للضريبة, الضريبة
    على دخل الأشخاص الطبيعيين, المساهمة الاجتماعية التضامنية;
  * the net in words.
* **Terms to change:**
  * "Matricule" is printed as المعرف; use "الرقم الداخلي" (or "رقم التسجيل").
  * "Pièce d'identité" is printed as بطاقة التعريف, which means the CIN only; use "وثيقة الهوية".
  * For "Charges patronales", "الأعباء الاجتماعية المحمولة على المؤجر" is more usual.
* Optional: a native Tunisian HR or payroll reader should validate the final list (À CONFIRMER). The
  joining and right-to-left order are correct.

## 4. Answers to the developer's questions

| Q | Answer |
|---|---|
| **Q-DEV-5** — 40-hour SMIG 2027 | **Do not invent a value.** Leave it unseeded until the decree is published. From 01/01/2027, if any employee is on the 40-hour regime and the only 40-hour SMIG value in force is dated before 2027, show a warning on the payroll screen and on the parameter page: "SMIG 40 h 2027 non saisi". Whether SOFEM is on 48 h or 40 h is **a decision for the user** (open question 4; see §6). |
| **Q-DEV-6** — the closed period also locks payroll and tax values | **Confirmed.** A closed accounting period must not be changed by any dated value, whatever sub-section it belongs to. |
| **Q-DEV-7** — bank CSV, decimal comma or point | Keep `GENERIC_CSV` as built (decimal comma, which is readable in Excel with French settings) for printing and checking only. The file actually uploaded to the bank must follow the bank's own specification. Tunisian bulk-transfer files are often fixed-width with the amount as a whole number of millimes. **Which bank, and its file format, must come from SOFEM** (see §6). Build the bank's plug-in when the specification arrives. |
| **Q-DEV-8** — refreshing the cumuls of later slips | **Partly agreed.** Refresh the stored cumuls only on later slips that are **VALIDE and not yet paid**. A **PAYE** slip has been handed to the employee: its cumuls stay as printed, so a reprint is identical to the original. The correction then shows on the next slip, whose cumuls are computed from the slips as they now stand. Log each refresh in the audit trail. |
| **Q-DEV-9** — legacy snapshot for slips validated before Phase 1 | **No to today's employee record for facts that may have changed.** Take family situation and regime from the slip's own stored values (`parametres`: head of family, number of children, regime). Print **"—"** for category, échelon, contract and collective agreement when they were not frozen. Add the mention "Duplicata — bulletin établi avant la version 2 du bulletin". A reprint must not state facts that were not true in that month. |
| **Q-DEV-10** — days and hours derived from employment days | **Acceptable until attendance tracking exists (phases 2/3).** It is exact for monthly-paid staff and for partial months. Absence hours derived from the absence amount ÷ hourly rate are acceptable. |
| **Q-DEV-11** — livre de paie PDF in two bands | **Yes.** Band A: identity → net. Band B: identity (matricule and name repeated) → employer contributions → total cost. Each band gets its own totals, "À reporter" / "Report" lines and page numbering "n / N" over the whole document. Print band A pages first, then band B. The archived PDF (R1.3) contains both. XLSX and CSV stay as one complete sheet. Minimum font 6 pt. |

## 5. Developer's deviations (Phase 1)

* **Deviation 1** (settings that do not affect the calculation removed from the slip's parameter set): **accepted**.
  It fixes a real problem: changing a display setting no longer blocks payment.
* **Deviation 2** (frozen snapshot): accepted, with the Q-DEV-9 answer for slips validated before Phase 1.
* **Deviation 3** (cumuls refreshed on later slips): see Q-DEV-8.
* **Deviations 4, 5, 6 and 8**: accepted.
* **Deviation 7** (a slip in an order can only be paid by executing that order): accepted, but R1.1 must be
  added.
* **Deviation 9** (livre PDF very dense): see Q-DEV-11.
* **Deviation 10** (Arabic under each French label): accepted, but R1.9 must be added.

## 6. Questions for the user (SOFEM)

1. **R0.3, still open:** SOFEM's accountant should check the CNSS notices for 2025–2026. If the job-loss
   rates are confirmed, decide whether the employee part of the shortfall is **recovered from employees**
   (a correction line on later slips) **or borne by SOFEM**. The amount is shown in the report "Rattrapage
   perte d'emploi"; for example, 97.572 per side for an employee at 1 626.202 over 12 months.
2. **Working-hours regime (Q-DEV-5 / open question 4):** is SOFEM on **48 h** or **40 h** a week? The
   calendar suggests Monday–Friday, 8 h a day, which is 40 h. The answer changes the SMIG, the hourly rate
   and the overtime thresholds.
3. **Bank (Q-DEV-7):** which bank pays the salaries, and does it accept a bulk-transfer file? If so, obtain
   its file specification.
4. **Timing of the December 2026 salaries:**
   * Paid **on or before 31/12/2026**: CSS 0.5 %.
   * Paid **in January 2027**: CSS 1 %; the application will require recalculating at the payment date
     (example: net 1 288.158 → 1 281.757).
   * Until R1.1 and R1.2 are fixed:
     * if paid in January, use "Payer", not a transfer order;
     * pay every December slip before filing the December return.
5. **Data to enter before printing validated slips and attestations:** employer CNSS n° and code
   d'exploitation; collective agreement; signatory and capacity for attestations; the one or two signatories
   of transfer orders; place of issue; debit bank account.

## 7. Order of fixes

1. **R1.1** — before any transfer order for the December 2026 salaries.
2. **R1.2** (with R1.3) — before the December 2026 return is filed (20/01/2027).
3. Q-DEV-8 and Q-DEV-9 answers, R1.4 and R1.5 — next iteration.
4. R1.6 to R1.9 — with Phase 2.
