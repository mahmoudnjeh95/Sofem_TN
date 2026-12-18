# SOFEM — Payroll & HR: accountant's audit and functional specification

| | |
|---|---|
| Author | Expert-comptable (payroll / social / tax, Tunisia) — review for SOFEM |
| Date | 17 December 2026 |
| Scope | `backend/routes/paie.py`, `backend/fiscal.py`, `backend/routes/settings.py` (Paie), `backend/routes/comptabilite.py` (journal PA), `backend/routes/tva.py` (monthly return, calendar, TEJ), `backend/routes/shifts.py`, migrations 0002 / 0013 / 0015 / 0027, `backend/tests/test_hr_rules.py`, `frontend-v2/src/features/finance/payroll/*` |
| Audience | The full-stack developer who implements it (single source of truth) and SOFEM's own accountant (section 5) |
| Status | Specification. No application code was changed. |

## 0. Conventions used in this document

* **Money**: Tunisian dinar, 3 decimals (millimes). Every *stored* amount is `NUMERIC(15,3)`. Every amount
  printed or stored is rounded **half-up to the millime** (`fiscal.r3`). Intermediate values (hourly
  rate, daily rate, annualised income, annual tax) are kept **unrounded** (Python `Decimal`, frontend integer
  millimes + fractions) and only the final line amount is rounded. Rule of thumb: *round once, at the line*.
* **Rates** are percentages stored as text/decimal settings (e.g. `9.18` means 9.18 %).
* **"À CONFIRMER"** = a figure or rule I could not confirm from an official text during this review. It must
  be a **setting** (never a constant), shipped with the default shown, and listed in section 5 for SOFEM's
  accountant. The developer must never hard-code these.
* **Severity**: BLOCKING (legal error producing wrong withholding/contributions or an illegal document),
  IMPORTANT (wrong in some cases, missing legal output, or accounting error), MINOR (quality / robustness).
* Requirement IDs: `P<phase>.<n>`. Acceptance tests: `T-P<phase>.<n>-<k>`; each is written to become a pytest
  case (backend) and, where the frontend mirrors the calc (`payrollMath.ts`), a vitest case.
* Legal references in the form "Code du travail art. N" or "Code IRPP/IS art. N" are given to help the
  reader; where the article number itself was not verified it is marked (art. à vérifier).

---

## 1. Executive summary

SOFEM's payroll module is a clean "simplified payroll": one slip per employee per month, five typed amounts
(base, overtime, bonuses, allowances, absences), automatic IRPP + CSS by annualisation of the 2025 scale,
CNSS, employer taxes, advances, a one-page PDF, a PA journal entry and a line in the monthly tax return.
The engineering is sound (Decimal everywhere, millime rounding, frozen identity on validated slips, audit
log, period locks). **It is not yet a legally complete Tunisian payroll**, and three points produce wrong
amounts today:

1. **CNSS rates are probably out of date** (BLOCKING, à confirmer with CNSS): defaults are 9.18 % / 16.57 %;
   since 1 January 2025 the published rates including the new *assurance perte d'emploi pour motifs
   économiques* contribution (LF 2025) are **9.68 % / 17.07 %** (PwC Tax Summaries, FMC). Every slip since
   January 2025 under-withholds 0.5 % of gross and under-declares 1 % of gross to CNSS.
2. **CSS returns to 1 % on salaries paid from 1 January 2027** (BLOCKING in 15 days): the 0.5 % rate was a
   temporary reduction limited to 2026 by LF 2026 (loi n° 2025-17 du 12/12/2025, art. 87 as reported by the
   press); the code has a single non-dated `css_taux = 0.5`. The January 2027 payroll will be wrong unless
   the rate is changed — and changing it today would also change any 2026 slip recomputed afterwards,
   because **no rate is effective-dated**.
3. **Children deductions are granted to employees who are not "chef de famille"** (BLOCKING): Code IRPP
   art. 40 grants the family deductions (300 D + 100 D per child, 4 children max) to the head of family only.
   `fiscal.calcul_irpp_mensuel` adds the children deduction independently of `chef_famille`.

Beyond these, the module treats **every bonus as a one-off** (under-withholding on recurring bonuses), has
**no hours/days**, **no rubrique catalogue** (no exempt allowances), **no salary history**, **no December or
exit regularisation**, and the **payslip lacks most mandatory mentions** (employer CNSS number, category,
period, hours, overtime detail, cumulative totals, leave balance…). There is no bulk print, no *livre de
paie*, no bank transfer order, no attestations, no leave management, no CNSS quarterly return, no
*déclaration d'employeur*, no withholding certificates for salaries (TEJ is mandatory for salary certificates
from 1 January 2026 according to the DGI/idaraty), no contracts, no exits / *solde de tout compte*, no
reports. On the accounting side, **payments to CNSS and to the tax office have no treasury category**, so
accounts 453 and 4353 are credited every month and never debited (the payments land in 437).

This document specifies, in implementation order:

* **Phase 0** — urgent corrections before the January 2027 payroll (effective-dated rates, CNSS, CSS, family
  deductions, SMIG 2026, draft watermark) and the *Paramètres financiers* section (P0.8): every rate, ceiling,
  threshold, due date and payroll account is a dated, editable parameter (catalogue in Appendix C).
* **Phase 1** — documents: payslip v2, bulk print, livre de paie, bank transfer order, attestations.
* **Phase 2** — calculation engine: rubriques with CNSS / IRPP / TFP flags and exemption ceilings, hours &
  days, overtime majorations, recurring vs exceptional, salary history, rappels, advances & loans.
* **Phase 3** — leave & timekeeping.
* **Phase 4** — declarations: CNSS quarterly, monthly return fixes, TEJ salary certificates, annual
  withholding certificate, déclaration d'employeur (annexe I), payments & lettering.
* **Phase 5** — contracts, exits / solde de tout compte, December regularisation.
* **Phase 6** — reports.

---

## 2. Findings on the existing code

### 2.1 What is correct (verified — keep, and keep the tests)

| Item | Where | Verdict |
|---|---|---|
| IRPP annual scale from 1/1/2025 (0 % ≤ 5 000; 15 %; 25 %; 30 %; 33 %; 36 %; 38 %; 40 % > 70 000) | `fiscal.py:213-222` | Correct. LF 2026 did not change the scale (Deloitte LF 2026 summary). |
| Progressive computation by bracket | `fiscal.py:225-235` | Correct. |
| Annualisation method: 12 × (gross − employee CNSS), − frais professionnels 10 % capped 2 000 D/yr, − family deductions, scale, ÷ 12 | `fiscal.py:238-277` | Correct method (same as PwC worked example). |
| Head of family 300 D/yr, 100 D per dependent child, max 4 | `settings.py:132-133` | Amounts correct (PwC, Code IRPP art. 40). **Condition wrong** — see F03. |
| Deductions applied to the income (not to the tax) | `fiscal.py:261-263` | Correct (PwC example deducts them from taxable income). |
| CSS = rate × whole annual taxable income, nil when annual taxable ≤ 5 000 D | `fiscal.py:265-267` | Correct method (press examples: 1 000 D/month taxable → 5 D at 0.5 %, 10 D at 1 %). Rate: see F02. |
| One-off bonus taxed by the differential method tax(12R + E) − tax(12R) | `fiscal.py:246-276` | Correct method for genuinely exceptional amounts. Misapplied to all bonuses — F04. |
| TFP 1 % (industries manufacturières; 2 % other sectors), FOPROLOS 1 %, both employer-only on gross salaries | `settings.py:126-127` | Correct for a manufacturing company (Rivermate, Africarrières). Note: one secondary source claims FOPROLOS is split 0.5/0.5 — this is wrong; it is an employer tax. |
| Rounding half-up to the millime, one `r3` per amount | `fiscal.py:47-48`, `paie.py:349-367` | Correct. |
| Validated slip freezes the employee identity | `paie.py:541-545`, migration 0027 | Good practice — extend to all printed fields (P1.3). |
| CNSS quarterly due date: 15th of the month following the quarter | `tva.py:603-612` | Correct. |
| Monthly return of a *personne morale*: 28th of the following month | `tva.py:584` | Correct **only** for companies not adhering to e-filing; e-filers: 20th — F11. |
| Unit test 2 500 D, chef + 2 children → 389.483 IRPP | `tests/test_hr_rules.py:12-16` | Arithmetic correct with 9.18 %. Must be re-parameterised (F27). |

### 2.2 Findings

> Each finding: **ID — severity — file:line** · what is wrong · correct rule (source) · requirement that fixes it.

**F01 — BLOCKING (à confirmer CNSS) — `routes/settings.py:123-124`, `routes/paie.py:75,85-86`**
Default CNSS rates 9.18 % (employee) and 16.57 % (employer). Since 1 January 2025 the rates published by
PwC Tax Summaries and FMC Group are **9.68 % / 17.07 %**, the +0.5 % on each side being the new *assurance
pour perte d'emploi pour des raisons économiques* created by LF 2025 (chapter/article 17 per the press;
0.5 % of payroll for each side). One press article (L'Économiste Maghrébin, Oct. 2025) reports the
contribution is collected "without an application decree". **Rule to implement**: two separate,
effective-dated rates per side — `cnss_salarie` 9.18 + `perte_emploi_salarie` 0.50; `cnss_patronal`
16.57 + `perte_emploi_patronal` 0.50 — so that SOFEM's accountant can align on the CNSS notice. Impact
(2026 example T-P0.2-1): gross 1 626.202 → employee CNSS 157.416 instead of 149.285.
Fix: P0.1, P0.2.

**F02 — BLOCKING from 1/1/2027 — `routes/settings.py:134`, `fiscal.py:265-267`**
`css_taux = 0.5`, a single undated value. The 0.5 % rate on salaries and pensions is a *temporary reduction*
of the CSS (normally the IRPP scale + 1 point) for income of 2026 only; LF 2026 (loi 2025-17, art. 87 as
cited by Business News / Tuniscope, Dec. 2026) did not extend it, so **1 % applies to salaries paid from
1 January 2027**, unless LF 2027 decides otherwise (PwC: "1 % from 1 January 2027 unless new changes provided
by the finance law 2027"). Also the exemption threshold reads `BAREME_IRPP_2025[0][0]` (a constant) instead
of a setting. Fix: P0.1 (dated parameter `css_taux` = 0.5 from 2026-01-01, 1.0 from 2027-01-01 — **À
CONFIRMER at publication of LF 2027**), P0.3.

**F03 — BLOCKING — `fiscal.py:257-259`; also `payrollMath.ts:46`**
Children deduction added even when `chef_famille` is false. Code IRPP art. 40: the deductions for family
situation and dependent children are granted to the *chef de famille* only (a married woman is chef de
famille only in the cases provided by the article — husband without income, etc.). Example T-P0.3-1:
gross 2 000, not chef, 3 children → code withholds IRPP 257.850; correct 264.100. Also missing: deduction
for a child student without scholarship (1 000 D), disabled child (2 000 D), dependent parents (5 % of net
income, ceiling per parent — 150 D per the code text cited by chaexpert; a 2020 bill proposed 450 D:
**À CONFIRMER**). Fix: P0.3, P2.8.

**F04 — IMPORTANT — `routes/paie.py:357-359`, `payrollMath.ts:63`**
`exceptionnel_mois = primes`: every bonus is taxed as a one-off (not annualised). For a bonus paid every
month (prime de rendement, présence, ancienneté, transport…) this **under-withholds**: base 1 000 + monthly
bonus 300, no family → 96.012 withheld instead of 118.353 (−22.341/month, −268 D/yr that the employee will
owe). Rule: only amounts that are *not* paid every month (13th month, annual bonus, rappel, leave
indemnity at exit, gratification) are "exceptional"; everything else is part of the regular monthly income
that is annualised. Fix: P2.1, P2.6.

**F05 — IMPORTANT — `routes/paie.py:221-224`**
SMIG check: default `528.320` is the 2025 figure (48-hour regime); the key `smig_mensuel` is not seeded in
`settings.py` so the default always applies; the working-time regime is ignored. **2026**: SMIG 48 h =
**554.736 D/month**, 40 h = **470.251 D/month**; hourly 48 h = 2.667 D (décret n° 67-2026, published
30/04/2026, retroactive to 1/1/2026 — Business News, La Presse, KPMG; one source writes 554.793 for 48 h,
majority 554.736). Scheduled: 582.400 (48 h) in 2027, 611.520 in 2028 (La Presse) — **À CONFIRMER** effective
date. Fix: P0.1 (dated `smig_mensuel_48`, `smig_mensuel_40`, `smig_horaire_48`, `smig_horaire_40`), P2.3.

**F06 — IMPORTANT — `routes/paie.py:622,641,655` (`fiche_paie` calls `_taux(db)`)**
The PDF prints the *current* settings' rates next to amounts computed with the rates in force when the slip
was computed. After any rate change, reprinting an old slip shows e.g. "CNSS salarié (9.68 %)" next to an
amount computed at 9.18 %. A payslip is a legal document that must be reproducible. Fix: P0.4 (rates
snapshot on each slip).

**F07 — IMPORTANT — `routes/paie.py:604-619`**
A BROUILLON (draft) slip prints exactly like a final one (no watermark, no status check). A draft handed to
an employee is a document the employer is bound by. Fix: P0.5.

**F08 — IMPORTANT — `routes/paie.py:628-667`**
Payslip content is incomplete vs the mandatory mentions of the bulletin de paie (Code du travail, chapter on
salary payment, art. 143 et s. — art. à vérifier): no employer CNSS affiliation number, no category /
échelon / convention collective, no pay period dates, no hours or days worked, overtime not broken down
(hours × rate × majoration), no base CNSS / base imposable, no cumulative (YTD) totals, no leave balance, no
contract type, no RIB/bank for transfers, document dated "today" instead of the payment date. Fix: P1.3.

**F09 — IMPORTANT — `routes/tva.py:240-242` (and the CNSS calendar `tva.py:609`)**
The monthly return takes salaries by *periode* (month worked) and status VALIDE/PAYE. Withholding tax is due
for the month in which the salary is **paid** (the withholding is made on payment and declared by the 20th
/ 28th of the following month). A December salary paid on 3 January belongs to the January return. Also a
VALIDE but unpaid slip is declared although no withholding was made yet. Rule: RS salaires, CSS, TFP and
FOPROLOS of month M = slips whose `date_paiement` is in M (status PAYE). Keep a "salaires validés non
payés" informative line. The CNSS quarterly base: salaries **of** the quarter (période d'emploi) —
**À CONFIRMER** with CNSS (some practitioners declare salaries paid in the quarter). Fix: P4.2.

**F10 — MINOR (à confirmer) — `routes/tva.py:250`**
IRPP and CSS on salaries are merged in one line "RS_SALAIRES". The monthly return has a separate line for
the *contribution sociale de solidarité* withheld (à confirmer against the current form) and the
accountant needs them separately for reconciliation and for the annual certificate. Fix: P4.2.

**F11 — IMPORTANT — `routes/tva.py:584`, `tva.py:613-614`**
(a) Monthly return due date hard-coded to the 28th. For a *personne morale adhering to e-filing and
e-payment* it is the **20th** (DGI April 2026 calendar: 20 April for e-filers, 28 April for others).
(b) Annual employer return ("déclaration de l'employeur") due date hard-coded to 28 February; the DGI 2026
calendar lists **30 April** as the deadline for the employer declaration (allAfrica, citing DGI, April 2026)
— **À CONFIRMER** for SOFEM's category. Both must be settings. Fix: P4.2, P4.5.

**F12 — IMPORTANT (accounting) — `routes/comptabilite.py:57-62`, `routes/tresorerie_comptes.py:44-45`**
Treasury categories have `SALAIRES` (→ 425) and `IMPOTS` (→ 437) but nothing for CNSS (453), RS on
salaries (4353), TFP/FOPROLOS (4372). The PA journal credits 453, 4353 and 4372 every month; the payments
are posted to 437 → 453 / 4353 / 4372 grow forever and 437 shows a meaningless debit. Fix: P4.6.

**F13 — MINOR (accounting) — `routes/comptabilite.py:59,379`**
Advances (AVS) are posted D 425 at payment. In the Système Comptable des Entreprises, advances and
instalments to staff go to **421 "Personnel — avances et acomptes"**, cleared when deducted from the slip.
Current treatment nets out on 425 but the trial balance cannot show outstanding advances. Fix: section 4.

**F14 — MINOR (accounting) — `routes/comptabilite.py:340`**
`autres_retenues` credited to 471 (suspense account). Each retenue must have a nature and account
(oppositions/saisies 427, loan repayment 421/2xx, mutual/insurance 4xx…). Fix: P2.11, section 4.

**F15 — MINOR (accounting) — `routes/comptabilite.py:339`**
IRPP and CSS in the same account 4353 → impossible to reconcile each line of the return. Use two sub-accounts
(proposed 43531 IRPP salaires, 43532 CSS salaires — numbering à confirmer). Fix: section 4.

**F16 — IMPORTANT — `routes/paie.py:382-393`; migration 0002 `employes` (no exit fields)**
(a) Hire-month prorata by *calendar days* (base × days/days-in-month). Tunisian practice prorates on
*working days* (jours ouvrables of the company calendar) or hours; calendar-day prorata over-pays a hire on
a Saturday and is inconsistent with absence deductions. Example: base 1 200, hired Tue 16/02/2027, Mon-Fri
calendar: calendar method 557.143, working-day method 540.000. (b) **No exit**: no `date_sortie` /
`motif_sortie`; an employee leaving mid-month is either paid a full month or not at all (`actif=false`
removes him from "Préparer le mois"). Fix: P2.3, P5.3.

**F17 — IMPORTANT — `routes/paie.py:349,450-454`; UI `SalairesTab.tsx`**
Overtime and absences are typed as **amounts**; no hours, no hourly rate, no majoration, no weekly cap. The
payslip must show the number of overtime hours and their rate (Code du travail art. 90: 75 % above 48 h
for full-time workers on the 48-hour regime; 40-hour regime: 25 % for the first 8 extra hours of the week,
50 % beyond, per the 1966 text cited by jurisitetunisie / esperoo — **À CONFIRMER** current wording and the
applicable convention collective; weekly maximum 60 h art. 93). Fix: P2.3, P2.4, P2.5.

**F18 — IMPORTANT — `routes/paie.py:349-367`**
All "indemnités" are added to gross and are subject to CNSS, IRPP, TFP and FOPROLOS. Reimbursement of
justified professional expenses (frais de mission, déplacement) is not salary at all; some allowances may be
exempt or capped by law or convention (transport, panier, outillage…). **I could not confirm from an
official text any statutory exemption ceiling for transport or panier allowances in Tunisia** (searches only
returned Moroccan rules). The engine must therefore carry per-rubrique flags and ceilings, **all defaulting
to "subject"**, and SOFEM's accountant sets exemptions explicitly. Fix: P2.1, P2.7.

**F19 — IMPORTANT — `routes/paie.py:206-212`, `486-490`**
No salary history: `employes.salaire_base` is overwritten; a chief may type another base on a slip without
an amendment. Raises (e.g. the 2026 sector raises retroactive to 1 January, published 30 April 2026) cannot
be traced or recalculated (rappels). Fix: P2.9, P2.10.

**F20 — IMPORTANT — `fiscal.py:238-277` (each month independent)**
No December (annual) regularisation and no exit regularisation. Annualising each month independently is
the standard *monthly* method, but the tax due is on the *actual* annual income: employees hired or leaving
during the year, with unpaid leave, or with variable pay are over/under-withheld. Example: hired 1/7/2026 at
2 000 D, no family: monthly method withholds 264.100 × 6 = 1 584.600 for the year; tax on actual income is
713.184. Fix: P5.4 (method and refund policy configurable, à confirmer).

**F21 — MINOR (à confirmer) — `routes/settings.py:125`**
Accident du travail default 0.5 %. The AT rate is notified by the CNSS per employer according to the risk
class of the activity (0.4 % to 4 % / 5 % per secondary sources). Must be set from SOFEM's CNSS notice and
printed with the rate. No code change other than dating it (P0.1).

**F22 — IMPORTANT — `routes/settings.py` (no key), `pdf_branding.py`**
No employer CNSS affiliation number (n° d'affiliation employeur + clé, code d'exploitation), no employer
activity code, no bank account for salary transfers. Required on the payslip, the CNSS return and the
transfer order. Fix: P1.2.

**F23 — MINOR — `payrollMath.ts:19`**
`pct()` multiplies the rate by 100 and rounds: a rate with 3 decimals (e.g. 0.625 %) is silently rounded to
0.63 %. Use rate × 1000 (or Decimal) and add a test with a 3-decimal rate. Fix: P2.13.

**F24 — IMPORTANT (à confirmer) — `routes/tva.py:488-509`, `efacture/tej.py`**
The TEJ XML only contains supplier withholdings. According to idaraty.tn and press guides, **from 1 January
2026 the withholding certificates for salaries must also be issued through TEJ** (fine 30 % of the
withholding, min. 50 D per certificate). Fix: P4.3 (scope and XML operation code to be confirmed by SOFEM's
accountant on the TEJ platform).

**F25 — MINOR — `routes/paie.py:362,401`**
Advance deduction only checks that net ≥ 0. A ceiling on salary deductions for advances/loans (quotité
cessible / saisissable; Code du travail art. à vérifier) is not enforced. Fix: P2.11 (configurable ceiling,
warning, default à confirmer).

**F26 — MINOR — `routes/paie.py:171-173`**
CIN mandatory format 8 digits; foreign workers (passport / carte de séjour) cannot be recorded, but the
déclaration d'employeur has a separate code for non-resident/foreign employees (DECEMP02 per DGI layout).
Fix: P1.1 (`type_piece`, `numero_piece`).

**F27 — MINOR — `tests/test_hr_rules.py:9-10`**
Test hard-codes 9.18 %. After P0.1 the tests must pass the rate explicitly (they test the IRPP function, not
the rate). Keep the 389.483 / 1 070.633 cases with an explicit `cnss_rate=9.18` argument and add the new ones.

**F28 — IMPORTANT — `routes/paie.py:586-601`**
A VALIDE/PAYE slip can be cancelled after the month's tax return was filed (`declarations_mensuelles`) or
the CNSS quarter declared; only the treasury period lock is checked. Cancelling silently changes declared
figures. Rule: once declared, a slip cannot be cancelled; corrections go through a regularisation slip
(type `REGUL`) in a later open month. Fix: P0.6.

**F29 — MINOR — `fiscal.py:213-222`**
The IRPP scale is a Python constant although the module docstring says "rates and the scale are settings".
Fix: P0.1 (dated scale parameter, JSON).

**F30 — MINOR — `routes/paie.py:389-393`**
An employee hired during the month gets IRPP annualised on the prorated base (×12). Acceptable under the
monthly method only if a December regularisation exists (F20). No change besides P5.4.

**F31 — MINOR — `routes/shifts.py`**
Shifts are per *user* (login) with start/end/last_ping; no link to `employes` except through
`operateurs`; "hours worked" is `COALESCE(end, last_ping) − start` (a forgotten clock-out counts up to the
last ping); no pauses; one shift per day. Usable only as a **proposal** source for the monthly timesheet,
never as payroll truth without validation. Fix: P3.2.

---

## 3. Feature specification

### General design decisions (apply to all phases)

* **D1 — Effective-dated payroll parameters.** New table `paie_parametres(cle, date_effet, valeur, source,
  created_by, created_at, PRIMARY KEY (cle, date_effet))`. Function `param(cle, jour)` returns the value
  with the greatest `date_effet <= jour`. The reference day of a slip is the **payment date** for tax items
  (IRPP, CSS — tax law applies to income *paid*) and the **last day of the period** for social items (CNSS,
  SMIG, majorations). If the payment date is unknown at computation time, use the planned payment date
  setting (`paie_jour_paiement`, default last day of the month). Existing `settings` keys of group *Paie*
  stay as *defaults/UI* only; the engine reads `paie_parametres`. Migration seeds the history below.
  **All parameters are edited in *Finance › Paramètres financiers* (P0.8); the complete list is Appendix C.
  Wherever this document quotes a figure next to a `key`, the figure is only the default/current value of
  that parameter — the code must read the parameter, never the figure.**
* **D2 — Rubrique-based slips.** A slip = header (`salaires`) + lines (`salaire_lignes`). The five legacy
  columns are kept (filled from the lines, for the old screens and the journal) until phase 2 is complete.
* **D3 — Snapshot everything printed.** At validation, the slip stores every rate, base, employee/employer
  identity element and YTD cumul it prints. A validated slip PDF is byte-for-byte reproducible.
* **D4 — One engine, two mirrors.** `backend/payroll/engine.py` (pure functions, no DB) is the reference;
  `frontend-v2/.../payrollMath.ts` mirrors it for the live preview; shared JSON fixtures
  (`frontend-v2/src/features/finance/payroll/fixtures/payroll_cases.json`) feed both pytest and vitest so they cannot diverge.
* **D5 — Nothing silently changes a declared month.** Corrections after declaration = regularisation slip.

### Seed of `paie_parametres` (Phase 0 migration)

| cle | date_effet | valeur | Status / source |
|---|---|---|---|
| `cnss_salarie` | 2019-01-01 | 9.18 | Confirmed (historical) |
| `perte_emploi_salarie` | 2025-01-01 | 0.50 | **À CONFIRMER** (LF 2025; PwC 9.68 total) |
| `cnss_patronal` | 2019-01-01 | 16.57 | Confirmed (historical) |
| `perte_emploi_patronal` | 2025-01-01 | 0.50 | **À CONFIRMER** (PwC 17.07 total) |
| `accident_travail` | 2019-01-01 | current setting value (0.5) | **À CONFIRMER** — CNSS notice of SOFEM |
| `tfp` | 2019-01-01 | 1 | Confirmed for manufacturing (2 % others) |
| `foprolos` | 2019-01-01 | 1 | Confirmed |
| `css_taux` | 2025-01-01 | 0.5 | Confirmed for 2025-2026 |
| `css_taux` | 2027-01-01 | 1.0 | **À CONFIRMER** at LF 2027 publication |
| `css_seuil_exoneration` | 2025-01-01 | 5000 | Confirmed |
| `bareme_irpp` | 2025-01-01 | `[[5000,0],[10000,15],[20000,25],[30000,30],[40000,33],[50000,36],[70000,38],[null,40]]` | Confirmed |
| `irpp_frais_pro_taux` / `_plafond` | 2017-01-01 | 10 / 2000 | Confirmed |
| `irpp_deduction_chef_famille` | 2017-01-01 | 300 | Confirmed |
| `irpp_deduction_enfant` / `irpp_enfants_max` | 2017-01-01 | 100 / 4 | Confirmed |
| `irpp_deduction_etudiant` | 2017-01-01 | 1000 | Secondary sources — **À CONFIRMER** |
| `irpp_deduction_handicape` | 2017-01-01 | 2000 | Secondary sources — **À CONFIRMER** |
| `irpp_parent_taux` / `irpp_parent_plafond` | 2017-01-01 | 5 / 150 | **À CONFIRMER** (450 proposed in 2020) |
| `smig_mensuel_48` / `smig_mensuel_40` | 2025-01-01 | 528.320 / 448.238 | Confirmed (press, KPMG) |
| `smig_mensuel_48` / `smig_mensuel_40` | 2026-01-01 | 554.736 / 470.251 | Confirmed (décret 67-2026) |
| `smig_horaire_48` / `smig_horaire_40` | 2026-01-01 | 2.667 / 2.713 | Press — **À CONFIRMER** |
| `smig_mensuel_48` | 2027-01-01 | 582.400 | **À CONFIRMER** (scheduled, decree 67-2026) |
| `heures_mensuelles_48` / `heures_mensuelles_40` | 2000-01-01 | 208 / 173.333 | Practice (48×52/12, 40×52/12) — **À CONFIRMER** vs convention |
| `jours_ouvrables_mois` | 2000-01-01 | 26 | Practice (6-day week) — used only by method `JOURS_26` |
| `maj_hs_48` | 2000-01-01 | 75 | Code du travail art. 90 (WageIndicator, Lano, esperoo) |
| `maj_hs_40_tranche1` / `maj_hs_40_tranche2` / `hs_40_tranche1_heures` | 2000-01-01 | 25 / 50 / 8 | 1966 text — **À CONFIRMER** |
| `maj_hs_temps_partiel` | 2000-01-01 | 50 | esperoo — **À CONFIRMER** |
| `maj_jour_ferie_travaille` | 2000-01-01 | 100 | **À CONFIRMER** (art. 112 / convention) |
| `hs_max_hebdo_total` | 2000-01-01 | 60 | Code du travail art. 93 |

---

### PHASE 0 — Urgent corrections (deliver before the January 2027 payroll run)

**P0.1 — Effective-dated parameters.**
Data: table `paie_parametres` (D1) + seed above. Backend: `payroll/params.py` with `param(db, cle, jour)`
(cached per request) and `params_at(db, jour) -> dict`. `routes/paie._rates()` becomes `_rates(db, jour)`.
UI: *Paramètres › Paie › Historique des taux*: list per key with date, value, source text; add a new value
with a future date (role ADMIN/FINANCE); a past `date_effet` earlier than the last declared month is refused.
Settings group *Paie* keeps the current-value display (read from `paie_parametres` at today).
Tests:
* T-P0.1-1: `param('css_taux', 2026-12-31)` = 0.5; `param('css_taux', 2027-01-01)` = 1.0.
* T-P0.1-2: `param('smig_mensuel_48', 2026-06-30)` = 554.736; at 2025-12-31 = 528.320.
* T-P0.1-3: inserting `css_taux` dated 2026-11-01 when the November 2026 return is filed → HTTP 409.

**P0.2 — CNSS with job-loss insurance.**
Employee contribution = `r3(base_cnss × cnss_salarie%)` + `r3(base_cnss × perte_emploi_salarie%)`, two
lines on the slip ("CNSS (9,18 %)", "Assurance perte d'emploi (0,50 %)"), stored in `cnss_salarie` (total)
plus `perte_emploi_salarie` (new column). Same on the employer side (`cnss_patronal`, `perte_emploi_patronal`).
Rounding: each line separately, then summed.
Tests:
* T-P0.2-1 (2026): base 1 500.000 + 10 h overtime at 75 % on the 48-h regime (hourly = 1 500/208 =
  7.2115384…; overtime = r3(10 × 7.2115384 × 1.75) = 126.202); gross 1 626.202 → CNSS 149.285 + 8.131 =
  **157.416**; chef de famille + 2 children → annual taxable 15 362.889, **IRPP 174.227, CSS 6.401
  (0.5 %)**, net **1 288.158**; employer CNSS 269.462 + 8.131 = **277.593**, AT 0.5 % 8.131, TFP 16.262,
  FOPROLOS 16.262, total employer cost **1 944.450**.
* T-P0.2-2: same slip with payment date 2027-01-31 → CSS **12.802**, net **1 281.757**, IRPP unchanged.
* T-P0.2-3: with `perte_emploi_*` set to 0 at the slip date → CNSS 149.285, IRPP 176.056, CSS 6.438
  (legacy behaviour, proves the parameter is honoured).

**P0.3 — Family deductions corrected.**
`calcul_irpp_mensuel(...)`: children deduction applies only if `chef_famille` is true. Warning on the employee
form when `nb_enfants > 0` and not chef ("Les déductions pour enfants ne profitent qu'au chef de famille").
CSS threshold read from `css_seuil_exoneration` (not the scale constant).
Tests:
* T-P0.3-1: gross 2 000, CNSS 9.68 % = 193.600, not chef, 3 children → IRPP **264.100**, CSS **8.199**
  (0.5 %) — previously 257.850 / 8.074.
* T-P0.3-2: chef + 2 children, gross 2 500, CNSS 9.18 % → IRPP 389.483 (existing test, kept with explicit rate).

**P0.4 — Rate snapshot on each slip.**
New columns on `salaires`: `taux_cnss_salarie, taux_perte_emploi_salarie, taux_cnss_patronal,
taux_perte_emploi_patronal, taux_accident_travail, taux_tfp, taux_foprolos, taux_css, regime_horaire,
heures_mensuelles, date_reference_fiscale`. Filled at each computation; the PDF prints from them only.
Test T-P0.4-1: compute a slip at 9.68 %, then change the parameter, reprint → PDF text still contains
"9,18 %" and "0,50 %" and the original amounts.

**P0.5 — Draft watermark and print rules.**
`BROUILLON` slips print with a diagonal grey watermark "PROJET — NON VALABLE" and title "PROJET DE FICHE DE
PAIE"; `ANNULE` slips with "ANNULÉE". Only VALIDE/PAYE slips print the signature boxes.
Test T-P0.5-1: PDF of a draft contains the text "PROJET".

**P0.6 — Declared months are locked.**
`annuler_salaire` and `edit_salaire` refuse (409) when the slip's payment month has a filed monthly return,
or its period's CNSS quarter is filed (P4.1), message "Mois déclaré : passez une fiche de régularisation".
Test T-P0.6-1: file the return of 2026-11, cancel a slip paid 2026-11-30 → 409.

**P0.7 — SMIG check by regime.** Warning when (base × 100 / taux_temps_partiel) < `smig_mensuel_<regime>`
at the period end, and when hourly rate < `smig_horaire_<regime>`. Test T-P0.7-1: base 540.000, regime 48,
period 2026-03 → warning mentions 554,736.

**P0.8 — "Paramètres financiers" section (everything that can change is a dated, editable parameter).**
Requirement from SOFEM: every rate, percentage, ceiling, threshold, amount, scale, deduction, majoration,
SMIG/SMAG, exemption ceiling, leave rule, declaration due date and payroll accounting account is a
parameter editable by authorised users in *Finance › Paramètres › Paramètres financiers*, with its
history. Appendix C is the exhaustive catalogue; a figure that is not in the catalogue (or in C.11) may not
appear as a literal in payroll, declaration or payroll-accounting code.

Data model (generalises D1 / P0.1 — `paie_parametres` is implemented directly as `parametres_financiers`):
* `parametres_financiers_catalogue(cle PK, libelle_fr, sous_section, unite, type, date_effet_requise bool,
  defaut, min, max, source_legale, a_confirmer bool, roles_edition, systeme bool, ordre, aide)` — seeded by
  migration from Appendix C; `type` ∈ POURCENT, MONTANT_TND, NOMBRE, HEURES, JOURS, MOIS, DATE_JJ_MM,
  JOUR_DU_MOIS, BOOLEEN, ENUM(values), BAREME_JSON, LISTE_JSON, COMPTE, TEXTE.
* `parametres_financiers(id, cle FK, date_effet, valeur text, source text, commentaire, created_by,
  created_at, annule bool)` — unique (cle, date_effet) among non-cancelled rows. Undated parameters
  (`date_effet_requise` = false) are stored with `date_effet = 1900-01-01`; editing one cancels the
  previous row and inserts a new one, so the history is always kept.
* Tables that are parameters by nature keep their own screens, linked from the same section and dated the
  same way: `rubriques_paie` (flags and ceilings, versioned by `date_effet`), `jours_feries` (by date),
  `grille_salaires`, `preavis_bareme`, `essai_bareme` (by `date_effet`).

Behaviour:
1. `param(cle, jour)` returns the non-cancelled row with the greatest `date_effet ≤ jour`, typed and
   validated; missing → catalogue `defaut` + logged warning. The reference day follows D1.
2. UI: one page per sub-section — Paie & CNSS, IRPP & CSS, Taxes employeur, SMIG-SMAG, Heures sup &
   majorations, Congés, Rubriques & exonérations, Échéances déclaratives, Comptes comptables. Each row:
   label, value in force today, unit, "À CONFIRMER" badge, legal source, next scheduled value; "Historique"
   drawer (date, value, source, author); "Nouvelle valeur" (value + date d'effet + source — source mandatory
   when the catalogue has a legal source); selector "valeurs en vigueur au …". A banner lists parameters
   still flagged À CONFIRMER; only an **A** user clears the flag (audited).
3. Validation per type: `min..max`; rates 0-100; the IRPP scale has strictly increasing bounds and a last
   bound `null`; an account must exist in `plan_comptable`; DATE_JJ_MM must be a valid day.
4. Immutability: a row whose `date_effet` falls in a closed month, a declared month/quarter or a period
   used by a VALIDE/PAYE slip can neither be modified nor cancelled — only superseded by a later-dated row
   (409 naming the blocking declaration). Future rows may be cancelled before they take effect.
5. Every change goes to the activity log (`entity_type = PARAMETRE_FINANCIER`, old → new, date, source).
6. Roles: read = ADMIN, MANAGER, FINANCE; edit per `roles_edition` (**AF** = ADMIN + FINANCE, **A** =
   ADMIN only); `systeme = true` rows are read-only for everybody (C.11).
7. Migration: the current `settings` keys of groups *Paie*, *Finance* and *TEJ* are copied into the
   catalogue (C.10 for the non-payroll ones); the old keys stay readable for compatibility, the settings
   page shows "déplacé vers Paramètres financiers", and no code path reads them any more.
8. Accounting accounts are **dated** too: `comptabilite.py` regenerates entries from the documents on every
   call, so an account change must not rewrite closed periods — use `param('compte_…', date_of_entry)`.

Tests:
* T-P0.8-1: add `css_taux` = 1.0 dated 2027-01-01 → slip paid 2026-12-31 uses 0.5, slip paid 2027-01-05
  uses 1.0; history shows both rows.
* T-P0.8-2: new `cnss_salarie` row dated inside a declared CNSS quarter → 409.
* T-P0.8-3: MANAGER → 403 on any write; FINANCE → 403 on an **A** parameter.
* T-P0.8-4: IRPP scale `[[5000,0],[4000,15],…]` → 400.
* T-P0.8-5 ("no literal" guard): the engine test-suite runs a second time with every numeric parameter
  multiplied by 1.1 through a fixture; every test must produce at least one different result (proves no
  hard-coded copy of a value).
* T-P0.8-6: `compte_irpp_salaires` 4353 until 2026-12-31, 43531 from 2027-01-01 → December 2026 PA entries
  still credit 4353, January 2027 entries credit 43531.

---

### PHASE 1 — Documents: payslip v2, bulk print, livre de paie, transfer order, attestations

#### P1.1 — Employee master data (needed by every document)

Add to `employes` (all nullable unless stated; validation in `_save_employe`):

| Field | Type | Rule |
|---|---|---|
| `type_piece` | enum CIN / PASSEPORT / CARTE_SEJOUR | default CIN; CIN = 8 digits; others free 5-20 alnum |
| `numero_piece` | varchar(20) | replaces `cin` (keep `cin` as a generated/compat column) |
| `nationalite` | varchar(60) | default "Tunisienne" |
| `date_naissance`, `lieu_naissance` | date, varchar | age < 18 → warnings (night work, leave 1.5 d/month — P3.3) |
| `sexe` | M / F | for reports and maternity leave |
| `adresse`, `ville`, `code_postal` | text | printed on certificates; required for annexe I |
| `situation_familiale` | CELIBATAIRE / MARIE / DIVORCE / VEUF | |
| `chef_famille` | bool | existing |
| table `employe_enfants` | `(employe_id, prenom, date_naissance, etudiant_non_boursier bool, handicape bool, a_charge bool, date_fin_charge)` | replaces `nb_enfants` (kept as computed count) |
| `parents_a_charge` | int 0..2 | P2.8 |
| `categorie`, `echelon`, `qualification` | varchar | from the convention grid (P2.9) |
| `convention_collective` | varchar(120) | default setting `paie_convention_collective` |
| `regime_horaire` | 48 / 40 / PARTIEL | default setting `paie_regime_horaire_defaut` (**À CONFIRMER**: SOFEM calendar is Mon-Fri 8 h = 40 h) |
| `taux_temps_partiel` | numeric(5,2) | 100 by default; ≤ 70 for part-time (Code du travail art. 94-2, à vérifier) |
| `centre_cout` / `departement` | varchar | reports, cost allocation |
| `banque`, `rib` | varchar, char(20) | RIB 20 digits; key check (P1.6) |
| `date_sortie`, `motif_sortie` | date, enum (P5.3) | |
| `contrat_actuel_id` | fk | P5.1 |

Employer identity — **P1.2** settings (group *Paie — Employeur*): `employeur_cnss_numero` (8 digits + 2-digit
key, e.g. 12345678-12), `employeur_cnss_code_exploitation` (À CONFIRMER format), `employeur_activite`,
`employeur_code_activite`, `paie_convention_collective`, `paie_compte_virement_id` (treasury account
used for salary transfers), `paie_jour_paiement` (default 0 = last day), `paie_signataire_nom`,
`paie_signataire_qualite` (for attestations). Payslip/attestations refuse to print a VALIDE slip while
`employeur_cnss_numero` is empty (409 "Renseignez le n° d'affiliation CNSS de l'employeur").

Tests: T-P1.1-1 CIN "1234567" → 400; PASSEPORT "AB123456" → OK. T-P1.1-2 child deduction count = children
with `a_charge` true at 1 January of the tax year (**À CONFIRMER** the reference date; setting
`irpp_date_situation_famille` = `01-01`).

#### P1.3 — Payslip v2 (fiche de paie / bulletin de paie)

Endpoint unchanged: `GET /api/paie/salaires/{sid}/fiche` (+ `?lang=FR|FR_AR`). A4 portrait, one page (a
second page only if > 25 lines). Everything is read from the slip snapshot (D3).

**Mandatory mentions** (Code du travail, bulletin de paie — art. à vérifier — plus what the CNSS/IRPP
checks require). Each item below MUST appear; the developer writes one test asserting each label is present:

Header — employer
1. Raison sociale, address, matricule fiscal (existing header).
2. **N° d'affiliation CNSS employeur** (+ code d'exploitation if set).
3. Convention collective applicable.

Employee block
4. Name and first name, internal matricule.
5. CIN (or passport / carte de séjour with its type).
6. N° d'assuré social CNSS.
7. Emploi / poste, **catégorie professionnelle and échelon** (classification).
8. Date d'embauche and seniority (years, months) at period end.
9. Type of contract (CDI, CDD until dd/mm/yyyy, CIVP/SIVP, Karama, apprentissage…).
10. Family situation used for IRPP: chef de famille Oui/Non, number of dependent children counted
    (+ students / disabled), dependent parents.
11. Working-time regime (48 h / 40 h / part-time x %).

Period block
12. **Période de paie: du dd/mm/yyyy au dd/mm/yyyy** (hire/exit dates when partial).
13. Payment date and mode; for transfers: bank and RIB **masked** except last 4 digits (`**** **** 1234`).
14. Days worked / days payable, **hours normal**, hours of absence by type.

Body — one line per rubrique: code, label, base (e.g. hourly rate), number (hours/days), rate %, gain,
retenue. Order: base salary, seniority/other fixed bonuses, overtime by majoration band (**number of hours,
hourly rate, majoration %, amount** — mandatory), variable bonuses, allowances, absences (negative),
paid leave, exceptional items; subtotal **SALAIRE BRUT**; non-subject items; **Base CNSS**, CNSS line(s)
with rate; **Salaire imposable** (monthly), IRPP, CSS with rate; other retenues (advances with their
number AVS-…, loans, oppositions); **NET À PAYER** in figures and in words.

Footer blocks
15. **Cumuls annuels** (January → this period, same calendar year, slips VALIDE/PAYE of this employee
    including this one): brut, base CNSS, CNSS salarié, salaire imposable, IRPP, CSS, net payé, heures
    supplémentaires, jours de congé pris.
16. **Congés**: acquired in the reference period, taken, balance (days) — from P3.3; before phase 3,
    print "—".
17. Employer contributions (informative, recommended): CNSS patronale with rate, perte d'emploi, AT with
    rate, TFP, FOPROLOS, total employer cost.
18. Free text setting `fiche_mention_bas` (e.g. "Bulletin à conserver sans limitation de durée").
19. Document number (`SAL-YYYY-MM-MATRICULE`), "Édité le" date, page x/y.

Cumuls computation (stored at validation in `salaires.cumuls jsonb`):
`cumul_k(slip) = Σ k over slips s of the same employee with s.statut ∈ {VALIDE, PAYE}, year(s.periode) =
year(slip.periode), s.periode ≤ slip.periode` (régularisation and solde slips included). For a draft the
cumul is computed live and the draft watermark applies.
Tests:
* T-P1.3-1: three slips Jan-Mar 2026 with gross 1 000.000 / 1 100.000 / 1 000.000 and IRPP 40.000 /
  50.000 / 40.000 → March cumul brut **3 100.000**, cumul IRPP **130.000**; a cancelled February slip
  excluded → **2 000.000 / 80.000**.
* T-P1.3-2: PDF text contains each of the labels of items 1-19 (French strings fixed in
  `payroll/labels.py`).
* T-P1.3-3: RIB "07012345678901234567" prints as "**** **** **** **** 4567".

#### P1.4 — Bulk print

* `GET /api/paie/salaires/fiches.pdf?periode=YYYY-MM[&ids=1,2,3][&statut=VALIDE,PAYE][&ordre=matricule|nom|centre]`
  → one PDF, one slip per page (reuse the single-slip renderer drawing on a shared canvas), bookmarks per
  employee. Default: all non-cancelled slips of the period, ordered by matricule. Drafts allowed only with
  `&brouillons=1` and are watermarked.
* `GET /api/paie/salaires/fiches.zip?...` → one PDF per employee named `SAL-2026-12-EMP-001_NOM.pdf`.
* Limits: max `paie_impression_max_fiches` (default 500) slips per call; streaming response; audit log "PAIE_IMPRESSION" with count.
* UI: "Imprimer les fiches" button on the period, with selection checkboxes.
Tests: T-P1.4-1 3 slips → PDF with 3 pages; T-P1.4-2 `ids` of another period → ignored (only that period).

#### P1.5 — Livre de paie (registre de paie)

The employer must keep a payroll register (Code du travail — art. à vérifier; archive `archivage_paie_annees` years (default 10) per
commercial/tax retention practice — **À CONFIRMER**). Implement:
* `GET /api/paie/livre?periode=YYYY-MM` (one month) and `?annee=YYYY` (annual recap), formats `pdf`, `xlsx`,
  `csv` (`;` separator, decimal comma, UTF-8 BOM).
* Monthly layout (A4 landscape): one row per slip (VALIDE/PAYE, plus REGUL/SOLDE types): matricule, name,
  CIN, CNSS n°, category, days, hours normal, overtime hours (per band), then one column per rubrique used
  in the month (gains), brut, base CNSS, CNSS salarié, perte d'emploi salarié, imposable, IRPP, CSS, other
  retenues, avances, net; employer columns: CNSS patronale, perte d'emploi patronale, AT, TFP, FOPROLOS,
  total cost. Last row **totals**; page footers with running totals ("à reporter"/"report"); pages numbered
  "page n / N"; header with company identity, CNSS employer number and period.
* Annual layout: one row per employee with the 12 months' brut and the year totals of every column.
* Once the month's return is filed, the monthly PDF is stored (`documents_paie` table: type, période,
  sha256, file) and served as filed ("Livre arrêté le …").
Tests: T-P1.5-1 the total row of the month equals `list_salaires(periode).totaux` for brut, CNSS, IRPP,
CSS, net, employer charges; T-P1.5-2 the totals equal the PA journal of the month (debit 640 = Σ brut;
credit 453 = Σ CNSS salarié + patronal + AT + perte d'emploi; credit 4353x = Σ IRPP + CSS).

#### P1.6 — Ordre de virement des salaires (bank transfer order)

* `POST /api/paie/virements` body `{periode, ids?, compte_id, date_execution}` → creates
  `ordres_virement(numero OV-YYYY-NNNN, periode, compte_id, date_execution, total, nb, statut
  PREPARE|ENVOYE|EXECUTE|ANNULE)` + `ordres_virement_lignes(salaire_id, beneficiaire, rib, banque, montant)`.
  Only slips VALIDE with mode VIREMENT and a valid RIB; slips already in a non-cancelled order are
  excluded; employees without RIB are listed as rejected.
* PDF letter to the bank: SOFEM letterhead, bank name/agency (from the treasury account), debit account RIB,
  "Veuillez virer par le débit de notre compte n° … les montants ci-dessous", table (n°, name, RIB in full —
  the letter is for the bank, bank code, amount), **total in figures and in words**, number of transfers,
  execution date, place/date, signature block(s) (setting `paie_signataires_virement`, 1 or 2 names).
* Bank file: CSV generic (`nom;rib;montant;libelle`) + pluggable formats per bank (setting
  `virement_format`: GENERIC_CSV default; bank-specific formats **À CONFIRMER with SOFEM's bank** — the
  developer creates the plugin interface, not the formats).
* RIB control (not a parameter — bank standard, see C.11): 20 digits; key check `97 − ((N18 × 100) mod 97)` where N18 = first 18 digits, must equal the
  last 2 digits — **À CONFIRMER** (Tunisian RIB key); a mismatch is a *warning*, not a block.
* "Marquer exécuté" sets the slips to PAYE with `date_paiement = date_execution`, `reference = OV-…`, one
  treasury movement per slip (existing mechanism) — or one grouped movement per order if setting
  `virement_mouvement_groupe` = true (bank statement shows one debit).
Tests: T-P1.6-1 slips net 1 288.158 (VIREMENT), 950.000 (VIREMENT), 700.000 (ESPECES) → order total
**2 238.158**, 2 lines, words (existing `montant_en_toutes_lettres_fr`) "deux mille deux cent trente-huit
dinars et cent cinquante-huit millimes";
T-P1.6-2 a slip already in an order → excluded; T-P1.6-3 executing the order sets both slips PAYE.

#### P1.7 — Attestations and certificates

Table `attestations(numero ATT-YYYY-NNNN, type, employe_id, date_emission, contenu jsonb, created_by,
annulee)`; PDF from the snapshot; audit log. Types:

| Type | Content (mandatory) | Rules |
|---|---|---|
| `ATTESTATION_TRAVAIL` | Company identity, signatory name/quality, employee name, CIN, CNSS n°, poste, category, date d'embauche, "est employé(e) au sein de notre société depuis le … à ce jour en qualité de …", contract type (optional checkbox), purpose free text, place/date, signature | Only for active employees (date_sortie null or > today). |
| `ATTESTATION_SALAIRE` | Same identity + either current monthly base gross, or average gross and net of the last N months (N = `attestation_salaire_nb_mois`, default 3; 12 as option) with the list of months, "pour servir et valoir ce que de droit" | Months = last N slips PAYE; amounts from slips, not from the employee record. |
| `CERTIFICAT_TRAVAIL` | Company identity, employee identity, **date d'entrée, date de sortie, emploi(s) occupé(s) with periods** (from contract history), "libre de tout engagement" (setting, default on), place/date, signature | Mandatory at the end of every contract (Code du travail — art. à vérifier). Must NOT mention the reason for leaving nor any negative judgement. Only when `date_sortie` set. |
| `RECU_SOLDE_TOUT_COMPTE` | P5.3 | |
| `ATTESTATION_CONGE` | dates of leave approved | P3.4 |

Tests: T-P1.7-1 certificat de travail for an active employee → 409; T-P1.7-2 attestation de salaire with
slips gross 1 000 / 1 100 / 1 200 → average **1 100.000**; T-P1.7-3 numbering continuous per year.

#### P1.8 — État mensuel de paie (récapitulatif)

`GET /api/paie/recap?periode=` PDF/XLSX: totals by rubrique, by centre de coût, employee count (entries,
exits), and the amounts to pay: net salaries (by mode), CNSS of the month (employee + employer + AT + perte
d'emploi), IRPP, CSS, TFP, FOPROLOS, with due dates (P4). This is the document the accountant signs off
before validation.

---

### PHASE 2 — Calculation engine

#### P2.1 — Rubrique catalogue

Table `rubriques_paie`:

| Column | Meaning |
|---|---|
| `code` PK | e.g. `BASE`, `ANCIENNETE`, `HS25`, `HS50`, `HS75`, `HS100`, `PRIME_RENDEMENT`, `PRIME_PRESENCE`, `TRANSPORT`, `PANIER`, `13EME`, `RAPPEL`, `CONGE_PAYE`, `ICP` (indemnité compensatrice de congé), `IND_PREAVIS`, `IND_LICENCIEMENT`, `ABS_NP` (absence non payée), `AVANCE`, `PRET`, `OPPOSITION`, `FRAIS_MISSION` |
| `libelle`, `libelle_ar` | printed labels |
| `sens` | GAIN / RETENUE / INFO |
| `mode` | MONTANT (typed) / QTE_TAUX (quantity × unit rate) / HEURES (hours × hourly × (1+maj)) / JOURS (days × daily) / POURCENT (x % of a base rubrique set) / FORMULE (engine-defined: ANCIENNETE…) |
| `soumis_cnss` | bool — default **true** |
| `soumis_irpp` | bool — default **true** |
| `nature_irpp` | REGULIER / EXCEPTIONNEL — default REGULIER |
| `soumis_tfp_foprolos` | bool — default **true** |
| `plafond_exo_irpp_mensuel` / `plafond_exo_cnss_mensuel` | numeric or null: part ≤ ceiling is exempt, the excess is subject — default null |
| `hors_salaire` | bool: reimbursement of expenses (not salary: no CNSS/IRPP/TFP, not in brut, paid in net) |
| `compte_debit` / `compte_credit` | override accounts (section 4) |
| `ordre_impression`, `imprimer_si_zero`, `actif`, `systeme` (non-deletable) | |

Seed with the codes above, all **subject by default**, `13EME`, `RAPPEL`, `ICP`, `IND_PREAVIS` =
EXCEPTIONNEL; `IND_LICENCIEMENT` = `soumis_cnss=false, soumis_irpp=false` up to the legal amount
(**À CONFIRMER**, see P5.3); `FRAIS_MISSION` = `hors_salaire`. Only ADMIN/FINANCE may change flags; each change
is audited and only applies to slips computed afterwards (snapshotted in lines).

Table `employe_rubriques` (fixed elements): `(employe_id, code, montant|quantite|taux, date_debut,
date_fin)` → "Préparer le mois" creates the lines from the elements valid at period end.

#### P2.2 — Slip lines

`salaire_lignes(id, salaire_id, code, libelle, sens, base numeric(15,6), quantite numeric(10,3), taux
numeric(9,4), montant numeric(15,3), soumis_cnss, soumis_irpp, nature_irpp, soumis_tfp_foprolos,
hors_salaire, part_exoneree_cnss, part_exoneree_irpp, ordre, origine (AUTO|SAISIE|POINTAGE|CONGE|AVANCE))`
— flags copied from the catalogue at creation (snapshot).

**Calculation order (engine `compute_slip(lines, employee, params, history)`; all sums unrounded, each
result r3):**
1. Line amounts: MONTANT as typed; HEURES `r3(h × taux_horaire × (1 + maj/100))`; JOURS `r3(j ×
   taux_journalier)`; POURCENT `r3(base × t/100)`.
2. `brut = Σ gains (non hors_salaire) − Σ absence lines` (absences are GAIN lines with negative amount and
   inherit the base's flags).
3. For each line: `exo_cnss = min(montant, plafond_exo_cnss)` if ceiling else (`montant` if not soumis else
   0); same for IRPP.
4. `base_cnss = Σ (montant − exo_cnss)` over subject lines; `cnss_salarie = r3(base_cnss × cnss_salarie%)`,
   `perte_emploi_salarie = r3(base_cnss × perte_emploi_salarie%)`.
5. `imposable_regulier = Σ (montant − exo_irpp)` of REGULIER lines; `imposable_exceptionnel = Σ ...` of
   EXCEPTIONNEL lines.
6. Employee CNSS deductible from taxable income = total employee CNSS (incl. perte d'emploi when
   `irpp_perte_emploi_deductible` = true — **À CONFIRMER** that the new contribution is deductible like CNSS), split between regular and
   exceptional pro rata of their CNSS-subject amounts.
7. IRPP/CSS: `calcul_irpp_mensuel(regular_net, exceptional_net, family, params)` (existing differential
   method) — or the regularisation method on regularisation months (P5.4).
8. `net = brut − CNSS − perte_emploi − IRPP − CSS − Σ retenues + Σ hors_salaire`.
9. Employer: `cnss_patronal = r3(base_cnss × p%)`, `perte_emploi_patronal`, `accident_travail =
   r3(base_cnss × at%)`, `tfp = r3(base_tfp × tfp%)`, `foprolos = r3(base_tfp × foprolos%)` with
   `base_tfp = Σ lines soumis_tfp_foprolos` (gross salary incl. benefits in kind).
10. Legacy columns: `salaire_base = BASE line`, `heures_sup = Σ HS*`, `primes = Σ EXCEPTIONNEL gains + Σ
    other primes`, `indemnites = Σ allowances`, `absences = −Σ absence lines` (for old screens only).

Tests (pytest + vitest via the shared fixture):
* T-P2.2-1: base 1 200, TRANSPORT 60 (`soumis_cnss` true, `soumis_irpp` false — illustration only, legal
  treatment À CONFIRMER), PANIER 40 (neither) → brut 1 300.000, base CNSS 1 260.000, CNSS 9.68 % **121.968**,
  imposable 1 200.000, IRPP **96.724**, CSS **4.851** (2026), net **1 076.457**, base TFP 1 300.000.
* T-P2.2-2: FRAIS_MISSION 150 hors salaire on base 1 000 → brut 1 000.000, net includes +150.000, CNSS on
  1 000 only.

#### P2.3 — Hours, days and rates

* `taux_horaire = salaire_base_contractuel / heures_mensuelles(regime)` (48 h: 208; 40 h: 173.333 —
  parameters), unrounded; part-time: base and hours are the contractual ones.
* `taux_journalier`: method setting `paie_methode_journalier` — `JOURS_OUVRES_CALENDRIER` (default:
  base / number of working days of the month per the company calendar `usine_jours_travail` minus public
  holidays chômés payés, which are paid) or `JOURS_26` (base / 26) or `JOURS_30` (base / 30). **À CONFIRMER**
  with SOFEM's convention.
* Hire/exit prorata = base × working days present / working days of the month (same method).
* Slip header stores `jours_ouvrables_mois`, `jours_payes`, `heures_normales` (= heures_mensuelles ×
  jours_payes / jours_ouvrables_mois, unless the timesheet gives actual hours).
Tests:
* T-P2.3-1: base 1 200, hired Tue 16/02/2027, calendar Mon-Fri, no holiday → 9 of 20 days → **540.000**
  (calendar-day method would give 557.143; JOURS_26 with Mon-Sat: 11 days → 507.692).
* T-P2.3-2: regime 48, base 1 500 → hourly 7.211538… (6 decimals printed 7.212 on the slip).

#### P2.4 — Overtime with majorations

* Input per employee/month (from timesheet P3.2 or typed): hours per **week**; engine splits each week:
  - regime 48 h: hours above 48 → band 75 % (`maj_hs_48`);
  - regime 40 h: hours above 40: first `hs_40_tranche1_heures` (8) → 25 %, beyond → 50 % (**À CONFIRMER**
    vs convention — it may be that beyond 48 the 75 % applies; make the band table a parameter list
    `[[8,25],[null,50]]`);
  - part-time: hours above the contract → `maj_hs_temps_partiel`;
  - hours on a public holiday chômé payé → `maj_jour_ferie_travaille` (in addition to the holiday pay);
  - weekly rest day worked → setting `maj_repos_hebdo` (**À CONFIRMER**, default 100).
* Refuse a week whose total exceeds `hs_max_hebdo_total` (default 60 h) unless an override reason is typed (audited).
* One slip line per band: `HS25`, `HS50`, `HS75`, `HS100` with hours, hourly rate, majoration, amount.
* Overtime is **REGULIER** for IRPP (annualised with the month) — current practice; keep.
Tests: T-P2.4-1 regime 40, base 1 000 (hourly 5.769231), week of 50 h → HS25 8 h = **57.692**, HS50 2 h =
**17.308**, total 75.000; T-P2.4-2 regime 48, week of 61 h → 400 "60 h maximum"; T-P2.4-3 T-P0.2-1 (10 h at
75 % → 126.202).

#### P2.5 — Absences

Absence types (`types_absence`: code, libelle, payee_employeur bool, compte_conge bool, deduction
method): ABS_NP (non payée), ABS_INJ (injustifiée), MALADIE (unpaid by employer unless convention:
`maladie_jours_payes_employeur` default 0 — CNSS pays the indemnities; **À CONFIRMER** convention), AT
(accident du travail — CNSS), MATERNITE (CNSS; duration parameter **À CONFIRMER**), CONGE_PAYE (P3),
AUTORISATION (paid), MISE_A_PIED. Deduction = days × taux_journalier or hours × taux_horaire (same method
as prorata). Lines are negative GAIN lines labelled with the number of days/hours and dates.
Test T-P2.5-1: base 1 300, JOURS_26, 2 days ABS_NP → −100.000; brut 1 200.000.

#### P2.6 — Recurring vs exceptional

* REGULIER: base, seniority, overtime, monthly bonuses, allowances, absences.
* EXCEPTIONNEL: 13th month, annual/semester bonus, gratification, rappel (P2.10), ICP and préavis at exit.
* A rubrique typed in fewer than `prime_reguliere_min_mois` (default 12 — i.e. used every month) months is
  *not* re-qualified automatically; qualification is the catalogue flag. A warning lists any EXCEPTIONNEL
  rubrique paid in ≥ `prime_alerte_mois_consecutifs` (default 3) consecutive months ("Cette prime semble régulière").
Tests:
* T-P2.6-1: base 1 000 + PRIME_RENDEMENT 300 REGULIER, no family, CNSS 9.68 % = 125.840 → IRPP **118.353**,
  CSS **5.284**. Same amount flagged EXCEPTIONNEL → IRPP 96.012 (documents the difference).
* T-P2.6-2: December, base 2 000 + 13EME 2 000, chef + 1 child, CNSS 9.68 % on 4 000 = 387.200 → IRPP
  **761.527**, CSS **17.064** (2026 rate); a normal month with the same family → IRPP 255.767, CSS 8.032.

#### P2.7 — Exemptions and ceilings

Implemented by the flags/ceilings of P2.1. The spec deliberately ships **no statutory ceiling** because
none could be confirmed (F18). The accountant fills them per rubrique, with the legal reference in a
`fondement` text column printed in the rubrique list. Test T-P2.7-1: TRANSPORT 120 with
`plafond_exo_irpp_mensuel` 80 → 80 exempt, 40 subject (base imposable +40.000).

#### P2.8 — Family deductions (complete)

Annual deduction `ded = (chef ? irpp_deduction_chef_famille + irpp_deduction_enfant × min(n_enfants_a_charge,
irpp_enfants_max) + irpp_deduction_etudiant × n_etudiants_non_boursiers + irpp_deduction_handicape × n_handicapes : 0)
+ parents` (current values 300 / 100 / 4 / 1 000 / 2 000, all dated parameters), with:
* the 4-children cap applying to the *children counted*, students/disabled deductions following the Code
  IRPP rules (whether they count within the 4 — **À CONFIRMER**; parameter `irpp_enfants_speciaux_dans_max`
  default true);
* parents: `min(irpp_parent_taux % × revenu net annuel, irpp_parent_plafond) × parents_a_charge` (**À CONFIRMER**);
* situation assessed at `irpp_date_situation_famille` (default 1 January of the year — **À CONFIRMER**).
Tests: T-P2.8-1 chef, 2 children of which 1 student non-boursier, gross 2 500, CNSS 9.68 % = 242.000 → ded
= 300 + 200 + 1 000 = 1 500 → annual taxable = 12 × 2 258 = 27 096 − 2 000 − 1 500 = 23 596 → IRPP annual
= 750 + 2 500 + 3 596 × 30 % = 4 328.800 → monthly **360.733**; CSS 0.5 % → **9.832**.

#### P2.9 — Salary history and contract amendments

Table `employe_salaires(employe_id, date_effet, salaire_base, categorie, echelon, regime_horaire,
taux_temps_partiel, motif (EMBAUCHE, AUGMENTATION_GENERALE, PROMOTION, AVENANT, CORRECTION), reference
(décret, avenant n°), created_by)`. The slip uses the row valid at period end; a change during the month
splits the base pro rata of days (two BASE lines with dates). `employes.salaire_base` becomes a cached
current value. Mass increase tool: "% or amount, for category X, effective date D" → creates rows, lists
the rappels (P2.10). Grid table `grille_salaires(convention, categorie, echelon, date_effet,
salaire_base_min)` with a warning if the employee's base < grid minimum.
Test T-P2.9-1: base 1 000 until 14/03/2026, 1 100 from 15/03/2026, Mon-Fri calendar (22 working days in
March 2026, 10 before the 15th) → 1 000 × 10/22 + 1 100 × 12/22 = 454.545 + 600.000 = **1 054.545**.

#### P2.10 — Rappels (back pay)

When a salary row is created with a `date_effet` in an already paid month, the tool computes per past month
`Δ = new_base_prorated − old_base_prorated` (+ dependent rubriques: seniority %, overtime hourly rate) and
creates one line `RAPPEL` (EXCEPTIONNEL, subject to CNSS) on the next open slip, with the detail
"Rappel jan.-avr. 2026". CNSS: the rappel is declared in the quarter of payment (**À CONFIRMER**).
Test T-P2.10-1: raise 5 % from 01/01/2026 on base 1 000 decided in May → rappel Jan-Apr = **200.000**.

#### P2.11 — Advances, loans, other retenues

* Advances (existing) keep their flow; accounting moves to 421 (section 4).
* Loans: `prets_personnel(numero PRT-, employe_id, montant, date, nb_echeances, echeance_mensuelle,
  solde)` → automatic `PRET` retenue each month until repaid.
* Oppositions / saisies-arrêts: `oppositions(employe_id, beneficiaire, montant_total|mensuel, reference
  jugement)` → `OPPOSITION` line, account 427.
* Ceiling: total of (advances + loans + oppositions) per slip ≤ `retenue_max_pct_net` % of (net before
  these retenues) — default 100 with warning at `retenue_alerte_pct_net` (default 30) (**À CONFIRMER** quotité
  saisissable rules).
Test T-P2.11-1: net before retenues 900, loan 50/month, advance 200 → net 650.000, warning at 30 % → no
warning (27.8 %).

#### P2.12 — Frontend mirror and preview

`payrollMath.ts` implements the same steps (lines → totals) in integer millimes, reading the parameters
returned by `GET /api/paie/parametres?date=`; the shared fixture `payroll_cases.json` contains every test of
phases 0-2 (inputs and expected outputs) and is executed by pytest and vitest. Fix F23 (rates with up to 4
decimals).

---

### PHASE 3 — Leave and timekeeping

#### P3.1 — Company calendar

Table `jours_feries(date, libelle, chome_paye bool, source)`; yearly seed by the admin (religious holidays
move every year — never computed). The list of *chômés payés* holidays is **À CONFIRMER** (sources mention
six paid holidays; decree of 2011 and Code du travail art. 112 — the developer ships an empty table with an
admin screen, plus a suggested list flagged "à valider"). Working days of a month = days in
`usine_jours_travail` − holidays. A *chômé payé* holiday is paid (no absence) and does not consume leave.

#### P3.2 — Monthly timesheet (pointage)

Table `pointages(employe_id, jour, statut P|A|CP|M|AT|F|R|…, heures_normales, heures_sup, source
SHIFTS|MANUEL|IMPORT, valide_par, valide_le)`.
* "Générer depuis les présences": for employees linked to an operator/user, propose per day from `shifts`:
  present if a shift exists; hours = `min(end_time, planned end) − start_time − pauses` (pauses from
  `operation_pauses` if relevant, else `usine_duree_pause_min`); a shift without `end_time` is flagged "sortie
  non pointée" and gets the planned hours, never `last_ping`.
* A supervisor validates the month (lock). Validated timesheet → slip lines: absences (P2.5), overtime by
  week (P2.4), days/hours on the slip header.
* CSV import (`matricule;date;statut;heures_normales;heures_sup`) for external time clocks.
Tests: T-P3.2-1 shift 08:00-18:30, pause 60 min, planned 08:00-17:00 on Mon-Fri 8 h → normal 8.0, overtime
1.5; T-P3.2-2 shift with no end → flagged, 8 h normal.

#### P3.3 — Leave entitlement (congés payés)

Rules (Code du travail art. 113-121; WageIndicator / Tanitjobs — details **À CONFIRMER** with the
convention, which may be more favourable):
* Accrual: `conge_jours_par_mois` (default 1 jour ouvrable) per month of effective work in the reference
  period (`conge_periode_reference_debut` default 1 January, or 1 July — **À CONFIRMER**); under-18:
  `conge_jours_par_mois_moins18` 2, 18-20: `conge_jours_par_mois_18_20` 1.5 (**À CONFIRMER**); seniority:
  +`conge_anciennete_jours_par_tranche` (1) day per `conge_anciennete_tranche_ans` (5) years, total capped at `conge_max_jours` 18.
* Days assimilated to effective work (paid leave, AT, maternity, …): parameter list; illness is *not*
  assimilated (art. 118 as reported).
* Ledger `conges_mouvements(employe_id, date, type ACQUISITION|PRISE|AJUSTEMENT|PAIEMENT_SOLDE, jours,
  periode_reference, motif)`; balance = Σ. Monthly accrual written by "Préparer le mois"/validation.
Tests: T-P3.3-1 6 months worked → 6.0 days acquired; T-P3.3-2 employee with 10 years seniority, 12 months →
12 + 2 = 14 days; T-P3.3-3 1 month with 10 days illness on 26 → accrual pro rata (**À CONFIRMER** rule:
parameter `conge_prorata_absence` default "mois complet si ≥ 24 jours ouvrables travaillés" — practice).

#### P3.4 — Leave requests

`conges(numero CNG-, employe_id, type, date_debut, date_fin, jours_ouvrables (computed with the
calendar), statut DEMANDE|APPROUVE|REFUSE|ANNULE, approuve_par)`. Approval checks balance (negative
allowed only with `conge_solde_negatif_autorise`). An approved leave writes the timesheet (CP) and the
attestation de congé is printable.

#### P3.5 — Leave pay

`conge_methode_indemnite`: `MAINTIEN` (default — salary maintained, line `CONGE_PAYE` informative of n
days, no deduction) or `DIXIEME` / `MAX(MAINTIEN, DIXIEME)` (1/12 of the remuneration of the reference
period — **À CONFIRMER** art. 117). At exit, `ICP = solde_jours × taux_journalier` (EXCEPTIONNEL).
Test T-P3.5-1: balance 7.5 days, base 1 300, JOURS_26 → ICP **375.000**.

#### P3.6 — Leave on the payslip

Footer block "Congés": acquired (reference period), taken (period), balance after this slip — snapshot.

#### P3.7 — Year-end leave provision

At closing (31/12), `provision = Σ solde_jours × taux_journalier`, plus employer charges on it (CNSS
patronale + perte d'emploi + AT + TFP + FOPROLOS rates). Entry in section 4; reversed on 1 January.
Test T-P3.7-1: 2 employees balances 5 and 10 days, daily 50.000 and 40.000 → provision **650.000**; charges
at 17.07 + 0.5 + 1 + 1 = 19.57 % → **127.205**.

---

### PHASE 4 — Declarations

#### P4.1 — CNSS quarterly declaration (déclaration trimestrielle des salaires — DS)

* `declarations_cnss(annee, trimestre, statut BROUILLON|DEPOSEE, date_depot, reference, totaux jsonb,
  fichier sha256)`; lines `(employe_id, cnss_assure, nom, prenom, piece, salaire_m1, salaire_m2,
  salaire_m3, total)`.
* Base per employee and month = `base_cnss` of the slips of that month (types MENSUEL, REGUL, SOLDE;
  rappels in the month paid — **À CONFIRMER**).
* Contributions = Σ base × (cnss_salarie + perte_emploi_salarie + cnss_patronal + perte_emploi_patronal
  + accident_travail) — computed on the quarter total per employee and compared with Σ of the slips;
  differences > `cnss_tolerance_ecart` (default 0.010) listed ("écart d'arrondi").
* Outputs: (1) PDF état (form-like, `cnss_ds_lignes_par_page` lines per page — default 12, à confirmer — page totals); (2) **télédéclaration file** for the
  CNSS portal "Établir une DS — importer un fichier": fixed-width text. The official record layout was
  **not available** during this review (CNSS "cahier des charges de la télédéclaration" — SOFEM's accountant
  or the CNSS regional office must provide it). The developer implements a layout-driven writer
  (`cnss_layout.json`: list of fields `name, start, length, type N|A, pad, source`) so the layout is data,
  not code; ship a *provisional* layout labelled "NON VALIDÉ" containing: employer number (8) + key (2),
  exploitation code, quarter (1), year (4), page (3), line (2), insured number (8) + key (2), name and
  first name (60), CIN (8), quarterly salary in millimes (10, zero-padded). (3) Payment slip amount.
* Employees without CNSS number → blocking list before deposit.
* Due date: day `cnss_echeance_jour` (default 15) of the month following the quarter — replaces the
  constant in `tva.calendrier`.
Tests: T-P4.1-1 Q4 2026 with 2 employees, bases (1 626.202, 1 626.202, 1 626.202) and (2 000, 2 000, 0 —
exit in December) → totals 4 878.606 and 4 000.000, total base **8 878.606**, contributions at 9.68 + 17.07
+ 0.5 = 27.25 % → **2 419.420** (r3 of 2 419.4201); T-P4.1-2 file lines have constant length; T-P4.1-3 a
slip of the quarter cancelled after deposit → 409 (P0.6).

#### P4.2 — Monthly tax return corrections (`routes/tva.py`)

* RS on salaries, CSS, TFP, FOPROLOS by **payment month** (F09): slips PAYE with `date_paiement` in the month.
* Separate lines: `RS_SALAIRES` (IRPP), `CSS_SALAIRES` (CSS) (F10 — confirm the form wording), `TFP`,
  `FOPROLOS`; base shown = Σ brut of those slips (TFP/FOPROLOS base = Σ base_tfp).
* Informative line: "Salaires validés non payés à fin de mois" (amount, not declared).
* Due day setting `declaration_mensuelle_jour` (20 if `teledeclaration_adherent` = true, else 28) (F11).
* TFP: setting `tfp_exoneree` (bool, default false) for exempt cases (e.g. totally exporting regime or
  first-years incentives — **À CONFIRMER** SOFEM's status) and optional TFP advance deduction (not in scope).
Tests: T-P4.2-1 slip of 2026-12 paid 2027-01-03 → appears in the January 2027 return, not December;
T-P4.2-2 VALIDE unpaid slip → not declared, listed as informative.

#### P4.3 — Salary withholding certificates through TEJ

* Extend `tva.tej_rows` with salary rows: one certificate per employee per payment month (or per payment —
  setting `tej_salaire_certificat_par` = MOIS default), beneficiary = CIN / passport (`TypeIdentifiant`
  per TEJ list), name, address; amounts: gross taxable (MontantHT ≙ brut imposable), MontantRS = IRPP, CSS in
  its own element or operation if TEJ requires it, net served. Operation code setting `tej_code_salaires`
  (and `tej_code_css_salaires` if distinct) — **À CONFIRMER on the TEJ operation list**.
* `check()` must report employees without CIN/address.
Test T-P4.3-1: one PAYE slip in the month → XML contains one `Certificat` with MontantRS = IRPP in millimes.

#### P4.4 — Annual withholding certificate per employee (certificat de retenue d'impôt sur salaires)

PDF per employee and year (bulk too), from the slips PAYE of the year: employer identity (MF, address),
employee identity (CIN, address, family situation), period of employment, totals: gross, benefits in kind,
CNSS deducted, taxable income, IRPP withheld, CSS withheld, net paid; "certifié exact", signature. Must
equal the employee's line of the déclaration d'employeur annexe I.
Test T-P4.4-1: sum of the year's slips = certificate amounts (brut, IRPP, CSS).

#### P4.5 — Déclaration d'employeur (annual) — annexe I (traitements et salaires)

* `GET /api/paie/declaration-employeur/{annee}` → state per employee: identifier type and number, name,
  address, activity/poste, family situation (chef, children), period (start/end), gross taxable salary,
  benefits in kind, taxable income, IRPP withheld, CSS withheld, net; recap totals.
* Electronic file per the DGI layout (files `DECEMP…`/`ANXEMP_1…`, ASCII fixed records; record code
  DECEMP01 for régime commun, DECEMP02 for foreign employees — per the DGI cahier des charges
  "EMPCCA_25V2" published on jibaya.tn, which could not be downloaded from this environment). As for P4.1, the
  writer is layout-driven and the layout must be **validated by SOFEM's accountant** against the official
  cahier des charges of the year.
* Due date setting `declaration_employeur_date` (default 30 April of N+1 — DGI 2026 calendar; **À
  CONFIRMER**) — update `tva.calendrier` to read it (F11).
* Reconciliation check: Σ annexe I IRPP + CSS = Σ RS/CSS salary lines of the 12 filed monthly returns of
  the year → differences listed by month.
Tests: T-P4.5-1 totals equal Σ certificates; T-P4.5-2 an employee with passport → DECEMP02 record.

#### P4.6 — Payment of social and tax liabilities (treasury + accounting)

* New treasury categories: `CNSS` (→ role `cnss` 453), `RS_SALAIRES` (→ 43531), `CSS_SALAIRES` (→ 43532),
  `TFP_FOPROLOS` (→ 4372); a monthly return payment can be split by line (one movement per line, or one
  movement with a breakdown table `mouvements_ventilation`).
* "Payer la déclaration" button on a filed return / CNSS quarter creates the movement(s) with the right
  categories and links (source_type `DECL` / `DCNSS`).
* Lettering report: balance of 453 per quarter and of 43531/43532/4372 per month must be 0 after payment.
Test T-P4.6-1: after PA entries of Oct-Dec and the CNSS payment of Q4, balance of 453 for Q4 = 0.000.

---

### PHASE 5 — Contracts, exits, December regularisation

#### P5.1 — Contracts

`contrats(id, employe_id, numero, type, date_debut, date_fin, periode_essai_fin, renouvellement_essai,
motif_cdd, poste, categorie, echelon, regime_horaire, taux_temps_partiel, salaire_base, dispositif_aide,
aide_reference, aide_date_fin, statut ACTIF|TERMINE|ROMPU, document_pdf)`.
Types: `CDI`; `CDD` (only for the exceptional cases of the new art. 6-4 introduced by **loi n° 2025-9 du
21 mai 2025** — JORT n° 61 of 23/05/2025: any CDD outside those cases is deemed a CDI; the screen requires
choosing the legal case among a list maintained by the accountant and shows a blocking warning otherwise);
`CIVP` (ex-SIVP, décret 2009-349 as amended — State allowance paid by ANETI, company complement; the
social and tax treatment of the complement is **À CONFIRMER**: rubrique flags per dispositif);
`KARAMA` (State participation in salary/contributions — **À CONFIRMER** amounts and durations: modelled as
`aide_*` fields and an *employer* contribution reduction parameter, never as a reduction of the employee's
rights); `APPRENTISSAGE`; `STAGIAIRE` (non-salaried internship — excluded from payroll and CNSS unless
flagged). Labour subcontracting is now prohibited (art. 28 new) — not modelled.
Trial period: duration parameter per category (`essai_mois_execution`, `essai_mois_maitrise`,
`essai_mois_cadre`, renewable once — **À CONFIRMER** the durations introduced by loi 2025-9).
Alerts (P6 dashboard): end of trial in ≤ `alerte_fin_essai_jours` (15), CDD end in ≤ `alerte_fin_cdd_jours`
(30), aid end in ≤ `alerte_fin_aide_jours` (60) days.
Tests: T-P5.1-1 CDD without legal case → 400; T-P5.1-2 slip of an employee whose contract ended before
the period → not prepared.

#### P5.2 — Promotion/amendment

Creating an amendment writes `employe_salaires` (P2.9) and a new contract version; printable "avenant".

#### P5.3 — Exit and solde de tout compte

`sorties(employe_id, date_sortie (last day worked), date_notification, motif DEMISSION | LICENCIEMENT_ECO |
LICENCIEMENT_FAUTE_GRAVE | LICENCIEMENT_AUTRE | FIN_CDD | FIN_ESSAI | RETRAITE | DECES | RUPTURE_AMIABLE,
preavis_jours, preavis_effectue bool, salaire_id_solde, recu_signe bool)`.
"Calculer le solde" creates a slip of type `SOLDE` for the exit month with:
1. salary prorata to `date_sortie` (P2.3);
2. `ICP` = leave balance × daily rate (P3.5);
3. `IND_PREAVIS` if notice not worked and owed by the employer = notice days × daily rate (notice length
   per convention/law — parameter table by category and seniority, **À CONFIRMER**);
4. `IND_LICENCIEMENT` for dismissals other than gross misconduct: **`indemnite_licenciement_jours_par_mois`
   (default 1) day(s) of salary per month of effective service, capped at `indemnite_licenciement_plafond_mois`
   (default 3) months of salary** (Code du travail art. 22 — **À CONFIRMER** current
   text after loi 2025-9 and the convention, which may be higher); exempt from CNSS and IRPP **within the
   legal amount** (**À CONFIRMER**; excess = EXCEPTIONNEL taxable);
5. pending advances/loans deducted (warning if net < 0: the remaining balance becomes a receivable on 421);
6. IRPP by **exit regularisation**: tax on the actual income of the year to date (P5.4 method) minus IRPP
   already withheld in the year (setting `regul_sortie` default true, **À CONFIRMER** practice).
Documents: `RECU_SOLDE_TOUT_COMPTE` (list of the amounts by nature, total net, date, "reçu pour solde de
tout compte" with the employee's signature; the legal value/contestation period of the receipt is **À
CONFIRMER**), `CERTIFICAT_TRAVAIL` (P1.7), CNSS exit (declared in the quarterly DS).
Test T-P5.3-1 (illustrative, with the À CONFIRMER defaults): base 1 300, JOURS_26 (Mon-Sat), hired
01/03/2024, dismissed (non-disciplinary), last day 15/01/2027 (13 of 26 working days), leave balance 7.5
days, notice of one month not worked → salary **650.000**, ICP **375.000**, IND_PREAVIS **1 300.000**,
seniority 34 complete months → IND_LICENCIEMENT 34 × 50.000 = **1 700.000** (< cap 3 900.000), base CNSS
2 325.000, CNSS 9.68 % **225.060**, exit regularisation on actual 2027 income: taxable 2 099.940 − 10 % =
1 889.946 ≤ 5 000 → **IRPP 0.000, CSS 0.000**, net = 2 325.000 − 225.060 + 1 700.000 = **3 799.940**.

#### P5.4 — December (annual) regularisation

Setting `regul_decembre` (default true) and `regul_remboursement_autorise` (default true; **À CONFIRMER**:
some practitioners cap at 0 and let the employee claim the refund). On the December slip (and on a SOLDE
slip):
```
R_year   = Σ over the year's slips (incl. this one) of (imposable_regulier + imposable_exceptionnel − CNSS deductible)
taxable  = max(R_year − min(irpp_frais_pro_taux % × R_year, irpp_frais_pro_plafond) − ded_family_year, 0)
IRPP_dec = irpp_annuel(taxable, bareme@payment date) − Σ IRPP withheld Jan..Nov (same employer, same year)
CSS_dec  = (taxable > css_seuil_exoneration ? taxable × css_taux% : 0) − Σ CSS withheld Jan..Nov
if not remboursement_autorise: IRPP_dec = max(IRPP_dec, 0); CSS_dec = max(CSS_dec, 0)
```
Print on the December slip: "IRPP (régularisation annuelle)" with the detail (annual taxable, annual tax,
already withheld). If the CSS rate changed during the year, CSS is computed per month's rate (not
regularised across rates) — parameter `regul_css` default false (**À CONFIRMER**).
Tests: T-P5.4-1 hired 01/07/2026 at 2 000, no family, CNSS 9.68 %: monthly IRPP 264.100 / CSS 8.199 (Jul-
Nov); December: R_year = 6 × 1 806.400 = 10 838.400, taxable 9 754.560, annual IRPP **713.184**, annual CSS
**48.773** → December IRPP = 713.184 − 1 320.500 = **−607.316** (refund), CSS = 48.773 − 40.995 =
**7.778**; with `regul_remboursement_autorise` = false → IRPP 0.000. T-P5.4-2 full-year employee with
constant salary → December IRPP equals a normal month (difference ≤ 0.012 from rounding).

#### P5.5 — Regularisation slips

Type `REGUL` (correction of a declared month): lines with signed amounts, posted and declared in the open
month, with reference to the corrected slip. CNSS correction declared per CNSS rules (**À CONFIRMER**:
rectificative DS vs next quarter).

---

### PHASE 6 — Reports

| ID | Report | Content | Formats |
|---|---|---|---|
| P6.1 | Masse salariale | per month / year: brut, net, employer charges, cost, by centre de coût, by category; N vs N-1 | screen, XLSX, PDF |
| P6.2 | Effectif | headcount at month end, entries/exits, by contract type, sex, age band, seniority band; turnover | screen, XLSX |
| P6.3 | Coût par OF / atelier | cost per hour of operators (cost / hours worked from timesheet) × hours on OFs (`operations`) — feeds costing | screen, XLSX |
| P6.4 | Heures supplémentaires | by employee/week, alert > `hs_max_hebdo_total` h/week, totals by band | screen, XLSX |
| P6.5 | Absentéisme & congés | absence days by type, leave balances, provisions | screen, XLSX |
| P6.6 | Alertes RH | trial end, CDD end, aid end, missing CNSS/RIB/CIN, base < SMIG/grid, birthdays optional | dashboard |
| P6.7 | Rapprochement paie / compta / déclarations | Σ slips vs PA journal vs monthly returns vs CNSS DS vs annexe I, per month | screen, PDF (for the auditor) |
| P6.8 | Historique salarial d'un employé | base, category, raises, rappels | PDF |

Each report: filters (period, centre, category, contract type), role FINANCE/ADMIN/MANAGER, export
with the same totals as the screen. Test T-P6.7-1: on a consistent dataset all differences are 0.000.

---

## 4. Accounting entries expected

Account numbers follow SOFEM's current `compta_parametres`; new roles are added there and every role is
edited in *Paramètres financiers › Comptes comptables* (P0.8, Appendix C.9) — the generator never writes an
account number literally. Numbers
marked † are **proposals to be confirmed by SOFEM's accountant** against the Système Comptable des
Entreprises (NC 01 chart) and SOFEM's own chart.

New `compta_parametres` roles: `avances_personnel` 421†, `oppositions` 427†, `irpp_salaires` 43531†,
`css_salaires` 43532†, `conges_a_payer` 4282†, `charges_sociales_conges` 4286†, `indemnites_rupture`
640 sub-account 6405†, `prets_personnel` 421 (short term) or 2xx (long term)†.

| Event | Debit | Credit | Notes |
|---|---|---|---|
| E1 Salary advance paid | 421 Personnel — avances (aux. employee) | 532/541 | replaces D 425 (F13) |
| E2 Monthly slip (validation) | 640 brut (by rubrique sub-account optional) | 453 CNSS salarié + perte d'emploi salarié; 43531 IRPP; 43532 CSS; 421 advances deducted; 421 loan instalment; 427 oppositions; 425 net (aux. employee) | `hors_salaire` lines: D 625/6251† (frais de mission) / C 425 |
| E3 Employer charges | 647 CNSS patronale + perte d'emploi patronale + AT | 453 | |
| E4 Employer taxes | 661 TFP + FOPROLOS | 4372 | |
| E5 Net salary paid | 425 | 532/541 | existing (category SALAIRES) |
| E6 CNSS quarterly payment | 453 | 532 | new category CNSS (F12) |
| E7 Monthly return payment (salary part) | 43531, 43532, 4372 | 532 | new categories (F12) |
| E8 December refund (negative IRPP) | 43531 | 425 | IRPP_dec < 0 |
| E9 Solde de tout compte | 640 (salary, ICP, préavis), 6405† (indemnité de licenciement) | 453, 43531, 43532, 421, 425 | + E3/E4 on subject part |
| E10 Leave provision 31/12 | 640 (or 6402†) provision; 647 charges | 4282†; 4286† | reversed 01/01 (contra-entry) |
| E11 Personnel loan granted | 421 / 2xx† | 532 | instalments credited in E2 |
| E12 Rappel | as E2/E3/E4 in the month paid | | |
| E13 Regularisation slip (REGUL) | same accounts, signed amounts | | |
| E14 13th month accrual (if SOFEM accrues monthly) | 640 | 4286†/428† | optional, setting `provision_13eme` |

Rules: entries dated the last day of the period (existing) for E2-E4; payment entries at the movement date.
Every line carries the employee auxiliary on 421/425/427. Test T-4-1: for any month, Σ debit = Σ credit
per entry, and the balance of 425 per employee after payment = 0.000.

---

## 5. Open questions for SOFEM's accountant

1. **CNSS rates 2025-2026**: confirm 9.68 % / 17.07 % (incl. 0.5 % + 0.5 % *perte d'emploi*) from SOFEM's
   CNSS statements; are the two components shown separately on CNSS notices? Is the employee *perte
   d'emploi* part deductible from taxable income like CNSS?
2. **Accident du travail rate** notified to SOFEM (risk class).
3. **CSS 2027**: confirm 1 % once LF 2027 is published (JORT, end of December 2026).
4. **Working-time regime** of SOFEM staff: 48 h (6 days) or 40 h (5 days)? Settings say Mon-Fri 8 h =
   40 h. Determines SMIG, hourly divisor, overtime bands.
5. **Convention collective sectorielle** applicable (title, latest wage agreement), grid of categories /
   échelons, seniority bonus, transport/panier/présence allowances, 13th month, notice periods,
   severance more favourable than the Code, sick-leave pay.
6. **Treatment of each allowance** (transport, panier, outillage, salissure, représentation…): subject to
   CNSS? IRPP? TFP/FOPROLOS? With which ceiling and legal basis? (No statutory ceiling found in this
   review.)
7. **Prorata and daily rate method**: working days of the company calendar, 26 or 30?
8. **Paid leave**: reference period (calendar year or 1 July – 30 June), leave pay method (maintien /
   1/12), rules for illness months, carry-over.
9. **Public holidays chômés payés** list applied by SOFEM and majoration when worked.
10. **December regularisation**: does SOFEM regularise, and does it refund excess withholding through the
    payroll? Same question at exit.
11. **Reference date of the family situation** (1 January?) and parents à charge ceiling (150 D or 450 D?).
12. **Monthly return**: is SOFEM an e-filer (due the 20th) or not (28th)? Is CSS declared on a separate line?
13. **TEJ**: operation code(s) for salaries and CSS; one certificate per month or per payment?
14. **CNSS DS file layout** and employer number / exploitation code; does SOFEM use the CNSS e-declaration?
15. **Déclaration d'employeur**: deadline applicable (30 April per DGI 2026 calendar?) and the year's
    cahier des charges (DECEMP/ANXEMP).
16. **Chart of accounts**: confirm 421, 427, 43531/43532, 4282/4286, 6405 numbering.
17. **Advances/loans**: maximum monthly deduction SOFEM applies; any loans to staff today?
18. **Special contracts**: any CIVP/SIVP, Karama, apprentices today? Their exact aid (amounts, durations,
    contribution relief) and the tax/social treatment of the company complement.
19. **Bank** used for salaries and its bulk-transfer file format.
20. **TFP**: any exemption (regime totalement exportateur, new company incentives)?
21. **SMIG 2027** effective date (582.400 D for 48 h?).
22. **Archiving**: retention period applied to payslips, livre de paie, declarations (parameter `archivage_paie_annees`, proposed 10).
23. **Parameter governance**: who at SOFEM validates and clears the À CONFIRMER flags of Appendix C, and
    should FINANCE users be allowed to edit legal rates (proposed: ADMIN only, column *Edit* = A)?
    **Décidé : ADMIN + FINANCE** — FINANCE may edit every parameter of the catalogue, legal rates, IRPP
    scale, CSS, SMIG, overtime and leave rules included (MANAGER read-only). The C.11 locks stay: a value
    used by a validated/paid slip or a filed declaration is never overwritten, only superseded by a
    later-dated value; methods, rounding and file formats stay non-editable.

---

## Appendix A — Settings added (group *Paie* unless stated) with defaults

> Superseded for implementation by **Appendix C** (complete catalogue, sub-sections, dating, edit rights).
> Kept as a quick index of the non-legal settings introduced by phases 1-6.

| Key | Default | Note |
|---|---|---|
| `employeur_cnss_numero`, `employeur_cnss_code_exploitation`, `employeur_activite`, `employeur_code_activite` | "" | P1.2 — required to print validated slips |
| `paie_convention_collective` | "" | P1.1 |
| `paie_regime_horaire_defaut` | `48` | **À CONFIRMER** (see Q4) |
| `paie_jour_paiement` | `0` (last day) | D1 |
| `paie_compte_virement_id` | null | P1.6 |
| `paie_signataire_nom`, `paie_signataire_qualite`, `paie_signataires_virement` | "" | P1.6, P1.7 |
| `paie_methode_journalier` | `JOURS_OUVRES_CALENDRIER` | P2.3 **À CONFIRMER** |
| `retenue_max_pct_net` / `retenue_alerte_pct_net` | 100 / 30 | P2.11 **À CONFIRMER** |
| `maj_repos_hebdo` | 100 | P2.4 **À CONFIRMER** |
| `maladie_jours_payes_employeur` | 0 | P2.5 **À CONFIRMER** |
| `conge_jours_par_mois`, `_moins18`, `_18_20` | 1 / 2 / 1.5 | P3.3 **À CONFIRMER** |
| `conge_anciennete_tranche_ans` / `conge_max_jours` | 5 / 18 | P3.3 |
| `conge_periode_reference_debut` | `01-01` | P3.3 **À CONFIRMER** |
| `conge_methode_indemnite` | `MAINTIEN` | P3.5 **À CONFIRMER** |
| `conge_solde_negatif_autorise` | false | P3.4 |
| `teledeclaration_adherent` | true | P4.2 **À CONFIRMER** |
| `declaration_mensuelle_jour` | 20 | derived from the previous key |
| `declaration_employeur_date` | `04-30` | P4.5 **À CONFIRMER** |
| `tej_code_salaires`, `tej_code_css_salaires`, `tej_salaire_certificat_par` | "", "", `MOIS` | P4.3 |
| `tfp_exoneree` | false | P4.2 |
| `regul_decembre`, `regul_remboursement_autorise`, `regul_sortie`, `regul_css` | true / true / true / false | P5.4 **À CONFIRMER** |
| `irpp_date_situation_famille` | `01-01` | P2.8 **À CONFIRMER** |
| `irpp_enfants_speciaux_dans_max` | true | P2.8 **À CONFIRMER** |
| `virement_format`, `virement_mouvement_groupe` | `GENERIC_CSV` / false | P1.6 |
| `fiche_mention_bas` | "" | P1.3 |
| `provision_13eme` | false | §4 E14 |

## Appendix C — Catalogue des paramètres financiers

Seed of `parametres_financiers_catalogue` (P0.8). Columns: **Dated** = value + effective-from date with history
(no = single value, history still kept); **À C.** = À CONFIRMER (shipped with the default, badge shown until
the accountant clears it); **Edit** = AF (ADMIN + FINANCE) / A (ADMIN only). Units: % = percentage,
TND = dinars (3 decimals), h, j (days), mois, JJ-MM, n° (day of month), bool, enum, JSON, compte.
"CT" = Code du travail, "CIRPP" = Code de l'IRPP et de l'IS, "LF" = loi de finances. Where a default has
several dated values, each is a seed row (see the D1 seed table).

### C.1 — Paie & CNSS

| Key | Libellé (FR) | Unit | Default | Dated | Legal source | À C. | Edit |
|---|---|---|---|---|---|---|---|
| `cnss_salarie` | Cotisation CNSS salarié | % | 9.18 | yes | Régime CNSS non agricole | | A |
| `perte_emploi_salarie` | Assurance perte d'emploi — part salariale | % | 0.50 (from 2025-01-01) | yes | LF 2025 (art. 17 as reported) | ✔ | A |
| `cnss_patronal` | Cotisation CNSS patronale | % | 16.57 | yes | Régime CNSS non agricole | | A |
| `perte_emploi_patronal` | Assurance perte d'emploi — part patronale | % | 0.50 (from 2025-01-01) | yes | LF 2025 | ✔ | A |
| `accident_travail` | Accident du travail (taux notifié par la CNSS) | % | 0.50 | yes | Notification CNSS (classe de risque) | ✔ | A |
| `cnss_plafond_mensuel` | Plafond mensuel de l'assiette CNSS (vide = pas de plafond) | TND | (empty) | yes | Régime CNSS | ✔ | A |
| `irpp_perte_emploi_deductible` | La cotisation perte d'emploi salariale est déductible du revenu imposable | bool | true | yes | CIRPP art. 25 (cotisations sociales obligatoires) | ✔ | A |
| `paie_regime_horaire_defaut` | Régime horaire par défaut | enum 48/40/PARTIEL | 48 | no | CT art. 79 et s. | ✔ | AF |
| `heures_mensuelles_48` | Heures mensuelles — régime 48 h | h | 208 | yes | Pratique (48×52/12) / convention | ✔ | AF |
| `heures_mensuelles_40` | Heures mensuelles — régime 40 h | h | 173.333 | yes | Pratique (40×52/12) / convention | ✔ | AF |
| `jours_ouvrables_mois` | Jours ouvrables par mois (méthode JOURS_26) | j | 26 | yes | Pratique | | AF |
| `paie_methode_journalier` | Méthode du taux journalier / prorata | enum JOURS_OUVRES_CALENDRIER/JOURS_26/JOURS_30 | JOURS_OUVRES_CALENDRIER | yes | Convention / pratique | ✔ | AF |
| `temps_partiel_max_pct` | Durée maximale du temps partiel (% de la durée normale) | % | 70 | yes | CT art. 94-2 | ✔ | A |
| `paie_jour_paiement` | Jour de paiement prévu (0 = dernier jour du mois) | n° | 0 | no | — | | AF |
| `maladie_jours_payes_employeur` | Jours de maladie maintenus par l'employeur | j | 0 | yes | Convention collective | ✔ | AF |
| `maternite_jours` | Durée du congé de maternité | j | (empty) | yes | CT / loi CNSS | ✔ | A |
| `retenue_max_pct_net` | Retenues (avances, prêts, oppositions) — maximum | % du net | 100 | yes | CT (quotité saisissable) | ✔ | A |
| `retenue_alerte_pct_net` | Retenues — seuil d'alerte | % du net | 30 | no | — | | AF |
| `prime_alerte_mois_consecutifs` | Alerte « prime exceptionnelle qui semble régulière » après | mois | 3 | no | — | | AF |
| `attestation_salaire_nb_mois` | Attestation de salaire : nombre de mois moyennés | mois | 3 | no | — | | AF |
| `paie_impression_max_fiches` | Impression groupée : nombre maximal de fiches | n | 500 | no | — | | A |
| `archivage_paie_annees` | Durée de conservation des documents de paie | ans | 10 | no | CT / Code de commerce | ✔ | A |
| `cnss_tolerance_ecart` | Tolérance d'écart d'arrondi CNSS (fiches vs DS) | TND | 0.010 | no | — | | AF |
| `cnss_ds_lignes_par_page` | Lignes par page de l'état DS | n | 12 | no | Formulaire CNSS | ✔ | AF |
| `employeur_cnss_numero` | N° d'affiliation CNSS employeur (+ clé) | texte | "" | no | CNSS | | A |
| `employeur_cnss_code_exploitation` | Code d'exploitation CNSS | texte | "" | no | CNSS | ✔ | A |
| `employeur_activite` / `employeur_code_activite` | Activité / code activité | texte | "" | no | — | | A |
| `paie_convention_collective` | Convention collective applicable | texte | "" | yes | Convention sectorielle | ✔ | A |
| `paie_compte_virement_id` | Compte bancaire de virement des salaires | compte trésorerie | null | no | — | | AF |
| `paie_signataire_nom` / `paie_signataire_qualite` / `paie_signataires_virement` | Signataires des attestations / ordres de virement | texte | "" | no | — | | A |
| `virement_format` / `virement_mouvement_groupe` | Format du fichier de virement / mouvement groupé | enum / bool | GENERIC_CSV / false | no | Banque | ✔ | AF |
| `fiche_mention_bas` | Mention libre en bas de la fiche de paie | texte | "" | no | — | | AF |

### C.2 — IRPP & CSS

| Key | Libellé (FR) | Unit | Default | Dated | Legal source | À C. | Edit |
|---|---|---|---|---|---|---|---|
| `bareme_irpp` | Barème annuel de l'IRPP (tranches, taux) | JSON | `[[5000,0],[10000,15],[20000,25],[30000,30],[40000,33],[50000,36],[70000,38],[null,40]]` (from 2025-01-01) | yes | CIRPP art. 44, LF 2025 | | A |
| `irpp_calcul_auto` | Calcul automatique de l'IRPP et de la CSS | bool | true | no | — | | AF |
| `irpp_frais_pro_taux` | Abattement frais professionnels | % | 10 | yes | CIRPP art. 25 | | A |
| `irpp_frais_pro_plafond` | Plafond annuel des frais professionnels | TND | 2000 | yes | CIRPP art. 25 | | A |
| `irpp_deduction_chef_famille` | Déduction chef de famille | TND/an | 300 | yes | CIRPP art. 40 | | A |
| `irpp_deduction_enfant` | Déduction par enfant à charge | TND/an | 100 | yes | CIRPP art. 40 | | A |
| `irpp_enfants_max` | Nombre maximal d'enfants ouvrant droit à déduction | n | 4 | yes | CIRPP art. 40 | | A |
| `irpp_deduction_etudiant` | Déduction enfant étudiant non boursier | TND/an | 1000 | yes | CIRPP art. 40 | ✔ | A |
| `irpp_deduction_handicape` | Déduction enfant handicapé | TND/an | 2000 | yes | CIRPP art. 40 | ✔ | A |
| `irpp_enfants_speciaux_dans_max` | Les enfants étudiants / handicapés comptent dans le maximum | bool | true | yes | CIRPP art. 40 | ✔ | A |
| `irpp_parent_taux` | Déduction parents à charge (% du revenu net) | % | 5 | yes | CIRPP art. 40 | ✔ | A |
| `irpp_parent_plafond` | Plafond de la déduction par parent à charge | TND/an | 150 | yes | CIRPP art. 40 (LF 2020 ?) | ✔ | A |
| `irpp_date_situation_famille` | Date d'appréciation de la situation de famille | JJ-MM | 01-01 | no | CIRPP | ✔ | A |
| `css_taux` | Contribution sociale de solidarité — salariés | % du revenu imposable | 0.5 (2025-01-01), 1.0 (2027-01-01) | yes | LF 2018, LF 2025, LF 2026 art. 87 | ✔ (2027) | A |
| `css_seuil_exoneration` | Exonération CSS si revenu annuel imposable ≤ | TND/an | 5000 | yes | LF 2025 / LF 2026 | | A |
| `regul_decembre` | Régularisation annuelle de l'IRPP en décembre | bool | true | no | Pratique | ✔ | A |
| `regul_remboursement_autorise` | La régularisation peut rembourser l'IRPP retenu en trop | bool | true | no | Pratique | ✔ | A |
| `regul_sortie` | Régularisation de l'IRPP au départ du salarié | bool | true | no | Pratique | ✔ | A |
| `regul_css` | Régulariser aussi la CSS (un seul taux annuel) | bool | false | no | — | ✔ | A |

### C.3 — Taxes employeur

| Key | Libellé (FR) | Unit | Default | Dated | Legal source | À C. | Edit |
|---|---|---|---|---|---|---|---|
| `tfp` | Taxe de formation professionnelle (1 % industries manufacturières, 2 % autres) | % | 1 | yes | Loi TFP | | A |
| `tfp_exoneree` | Entreprise exonérée de TFP | bool | false | yes | Régime d'incitation | ✔ | A |
| `foprolos` | FOPROLOS (à la charge de l'employeur) | % | 1 | yes | Loi FOPROLOS | | A |
| `provision_13eme` | Provisionner le 13e mois chaque mois | bool | false | no | — | | AF |

### C.4 — SMIG-SMAG

| Key | Libellé (FR) | Unit | Default | Dated | Legal source | À C. | Edit |
|---|---|---|---|---|---|---|---|
| `smig_mensuel_48` | SMIG mensuel — régime 48 h | TND | 528.320 (2025), 554.736 (2026), 582.400 (2027) | yes | Décret 67-2026 | ✔ (2027) | A |
| `smig_mensuel_40` | SMIG mensuel — régime 40 h | TND | 448.238 (2025), 470.251 (2026) | yes | Décret 67-2026 | | A |
| `smig_horaire_48` | SMIG horaire — régime 48 h | TND/h | 2.667 (2026) | yes | Décret 67-2026 | ✔ | A |
| `smig_horaire_40` | SMIG horaire — régime 40 h | TND/h | 2.713 (2026) | yes | Décret 67-2026 | ✔ | A |
| `smag_journalier` | SMAG journalier (salariés agricoles — non utilisé chez SOFEM) | TND/j | (empty) | yes | Décret SMAG | ✔ | A |
| table `grille_salaires` | Grille des salaires minima (catégorie, échelon) | TND | (empty) | yes | Convention collective | ✔ | AF |

### C.5 — Heures sup & majorations

| Key | Libellé (FR) | Unit | Default | Dated | Legal source | À C. | Edit |
|---|---|---|---|---|---|---|---|
| `maj_hs_48` | Majoration HS au-delà de 48 h (régime 48 h) | % | 75 | yes | CT art. 90 | | A |
| `hs_40_tranche1_heures` | Régime 40 h : heures de la 1re tranche | h/sem. | 8 | yes | CT art. 90 | ✔ | A |
| `maj_hs_40_tranche1` | Régime 40 h : majoration 1re tranche | % | 25 | yes | CT art. 90 | ✔ | A |
| `maj_hs_40_tranche2` | Régime 40 h : majoration au-delà | % | 50 | yes | CT art. 90 | ✔ | A |
| `maj_hs_temps_partiel` | Majoration des heures au-delà de l'horaire contractuel (temps partiel) | % | 50 | yes | CT art. 94-6 | ✔ | A |
| `maj_jour_ferie_travaille` | Majoration jour férié chômé payé travaillé | % | 100 | yes | CT art. 112 / convention | ✔ | A |
| `maj_repos_hebdo` | Majoration jour de repos hebdomadaire travaillé | % | 100 | yes | Convention | ✔ | A |
| `hs_max_hebdo_total` | Durée hebdomadaire maximale (HS comprises) | h | 60 | yes | CT art. 93 | | A |

### C.6 — Congés

| Key | Libellé (FR) | Unit | Default | Dated | Legal source | À C. | Edit |
|---|---|---|---|---|---|---|---|
| `conge_jours_par_mois` | Congé acquis par mois de travail effectif | j | 1 | yes | CT art. 113 | | A |
| `conge_jours_par_mois_moins18` | Idem, salariés de moins de 18 ans | j | 2 | yes | CT art. 113 | ✔ | A |
| `conge_jours_par_mois_18_20` | Idem, salariés de 18 à 20 ans | j | 1.5 | yes | CT art. 113 | ✔ | A |
| `conge_anciennete_tranche_ans` | Ancienneté donnant un jour supplémentaire (par tranche de) | ans | 5 | yes | CT art. 113 | | A |
| `conge_anciennete_jours_par_tranche` | Jours supplémentaires par tranche | j | 1 | yes | CT art. 113 | | A |
| `conge_max_jours` | Plafond annuel du congé | j | 18 | yes | CT art. 113 | | A |
| `conge_periode_reference_debut` | Début de la période de référence | JJ-MM | 01-01 | no | CT / convention | ✔ | A |
| `conge_methode_indemnite` | Méthode de l'indemnité de congé | enum MAINTIEN/DIXIEME/MAX | MAINTIEN | yes | CT art. 117 | ✔ | A |
| `conge_prorata_absence` | Règle d'acquisition en cas d'absence | enum | MOIS_COMPLET_SI_24J | yes | CT art. 118 | ✔ | A |
| `conge_jours_assimiles` | Absences assimilées à du travail effectif | JSON (codes) | `["CP","AT","MATERNITE","FERIE"]` | yes | CT art. 118 | ✔ | A |
| `conge_solde_negatif_autorise` | Autoriser un solde de congé négatif | bool | false | no | — | | AF |
| table `jours_feries` | Jours fériés (chômé payé oui/non) | date | (to enter each year) | per date | CT art. 112, décret 2011 | ✔ | AF |

### C.7 — Rubriques & exonérations

| Key | Libellé (FR) | Unit | Default | Dated | Legal source | À C. | Edit |
|---|---|---|---|---|---|---|---|
| table `rubriques_paie` — per rubrique: `soumis_cnss`, `soumis_irpp`, `nature_irpp`, `soumis_tfp_foprolos`, `hors_salaire` | Assujettissements de chaque rubrique | bool / enum | all subject, REGULIER (except 13EME, RAPPEL, ICP, IND_PREAVIS = EXCEPTIONNEL; IND_LICENCIEMENT exempt within legal amount; FRAIS_MISSION hors salaire) | yes | CIRPP art. 25, régime CNSS, convention | ✔ | A |
| per rubrique: `plafond_exo_irpp_mensuel`, `plafond_exo_cnss_mensuel` | Plafonds d'exonération mensuels | TND | (empty) | yes | to be filled by the accountant with the legal basis | ✔ | A |
| `indemnite_licenciement_jours_par_mois` | Indemnité de licenciement : jours de salaire par mois d'ancienneté | j | 1 | yes | CT art. 22 | ✔ | A |
| `indemnite_licenciement_plafond_mois` | Indemnité de licenciement : plafond | mois de salaire | 3 | yes | CT art. 22 | ✔ | A |
| table `preavis_bareme` | Durée du préavis par catégorie / ancienneté | j | (empty) | yes | CT / convention | ✔ | A |
| table `essai_bareme` (`essai_mois_execution`, `essai_mois_maitrise`, `essai_mois_cadre`, renouvelable) | Durée de la période d'essai | mois | (empty) | yes | Loi 2025-9 | ✔ | A |
| `cdd_cas_autorises` | Cas légaux de recours au CDD | JSON (liste) | (empty) | yes | Loi 2025-9, CT art. 6-4 | ✔ | A |
| per dispositif (CIVP, KARAMA, APPRENTISSAGE): `aide_*` | Prise en charge de l'État / réductions de charges | TND, %, mois | (empty) | yes | Décret 2009-349 modifié, textes Karama | ✔ | A |

### C.8 — Échéances déclaratives

| Key | Libellé (FR) | Unit | Default | Dated | Legal source | À C. | Edit |
|---|---|---|---|---|---|---|---|
| `teledeclaration_adherent` | SOFEM adhère à la télédéclaration / télépaiement | bool | true | yes | DGI | ✔ | A |
| `declaration_mensuelle_jour` | Jour limite de la déclaration mensuelle (20 télédéclarants, 28 autres) | n° | 20 | yes | DGI calendrier fiscal | ✔ | A |
| `cnss_echeance_jour` | Jour limite de la déclaration / paiement CNSS après le trimestre | n° | 15 | yes | Régime CNSS | | A |
| `declaration_employeur_date` | Date limite de la déclaration d'employeur (année N+1) | JJ-MM | 30-04 | yes | DGI calendrier 2026 | ✔ | A |
| `is_declaration_date` | Date limite déclaration IS (existing calendar) | JJ-MM | 25-03 | yes | CIRPP | | A |
| `is_acomptes_dates` | Dates des acomptes provisionnels IS | JSON | `["28-06","28-09","28-12"]` | yes | CIRPP | | A |
| `tej_code_salaires` / `tej_code_css_salaires` | Codes d'opération TEJ salaires / CSS | texte | "" | yes | Plateforme TEJ | ✔ | AF |
| `tej_salaire_certificat_par` | Certificat TEJ salaires : par MOIS ou par PAIEMENT | enum | MOIS | no | Plateforme TEJ | ✔ | AF |
| `alerte_fin_essai_jours` / `alerte_fin_cdd_jours` / `alerte_fin_aide_jours` | Alertes RH avant échéance | j | 15 / 30 / 60 | no | — | | AF |

### C.9 — Comptes comptables (all dated — P0.8 rule 8; † = numbering to confirm)

| Key | Libellé (FR) | Default | À C. | Edit |
|---|---|---|---|---|
| `compte_salaires` | Salaires bruts | 640 | | AF |
| `compte_charges_sociales` | CNSS patronale, perte d'emploi, accident du travail | 647 | | AF |
| `compte_taxes_salaires` | TFP et FOPROLOS (charge) | 661 | | AF |
| `compte_etat_taxes_salaires` | TFP et FOPROLOS à payer | 4372 | | AF |
| `compte_personnel` | Personnel, rémunérations dues | 425 | | AF |
| `compte_avances_personnel` | Personnel, avances et acomptes | 421† | ✔ | AF |
| `compte_prets_personnel` | Prêts au personnel | 421† (court terme) | ✔ | AF |
| `compte_oppositions` | Personnel, oppositions | 427† | ✔ | AF |
| `compte_cnss` | CNSS | 453 | | AF |
| `compte_irpp_salaires` | État, IRPP retenu sur salaires | 4353 (43531† proposed) | ✔ | AF |
| `compte_css_salaires` | État, CSS retenue sur salaires | 4353 (43532† proposed) | ✔ | AF |
| `compte_conges_a_payer` | Dettes provisionnées pour congés payés | 4282† | ✔ | AF |
| `compte_charges_sociales_conges` | Charges sociales sur congés à payer | 4286† | ✔ | AF |
| `compte_indemnites_rupture` | Indemnités de licenciement | 6405† | ✔ | AF |
| `compte_frais_mission` | Frais de mission remboursés (hors salaire) | 6251† | ✔ | AF |
| `compte_provision_13eme` | 13e mois à payer | 4286† | ✔ | AF |
| per rubrique `compte_debit` / `compte_credit` | Override by rubrique (C.7) | (empty) | | AF |

These keys are the payroll subset of `compta_parametres`; that table gains a `date_effet` column and is edited
from this page.

### C.10 — Existing non-payroll finance settings to move into the same section

Same mechanism (dated, history, audit), sub-section "Fiscalité ventes / achats" and "TEJ"; current values
from `routes/settings.py`: `retenue_source_taux` 1 %, `retenue_source_seuil` 1000 TND, `retenue_fournisseur_taux`
1 %, `retenue_fournisseur_seuil` 1000 TND, `retenue_honoraires_taux` 10 %, `retenue_loyers_taux` 10 %,
`retenue_non_resident_taux` 15 %, `retenue_tva_taux` 25 %, `tcl_taux` 0.2 %, FODEC rate, VAT rates, stamp duty
(wherever they are read today), `plafond_especes_fournisseur` 5000, `seuil_approbation_charge` 500,
`delai_paiement_fournisseur_jours` 30, `tej_code_*`, `tej_categorie_declarant`, `tej_acte_depot`, `tej_cnpc`,
`tej_p_charge`. (Not payroll: listed so that the section is complete; their legal check is outside this audit.)

### C.11 — Values that must NOT be user-editable (`systeme = true`, shown read-only or not at all)

| Item | Why |
|---|---|
| Monetary precision (3 decimals) and rounding mode (half-up to the millime, once per line) | Legal unit of account of the dinar; changing it would break every total, the TEJ/CNSS files (amounts in millimes) and reproducibility of issued slips. |
| Annualisation factor 12 and the IRPP methods (annualisation, differential method for exceptional items, CSS on the whole taxable income) | These are the legal *formula*, not a rate; making them editable would let a user produce a non-compliant calculation. A change of law = a code change with tests. |
| Structure of the IRPP scale computation (progressive by bracket) | Same reason; only the bracket bounds and rates (`bareme_irpp`) are parameters. |
| Values already used by a validated/paid slip, a filed return, a filed CNSS quarter or a closed month | Editing them would silently change declared figures (P0.8 rule 4); they can only be superseded by a later-dated row. |
| Rates/flags snapshotted on slip lines (P0.4, P2.2) | They are the evidence of what was applied. |
| RIB key algorithm, CIN format, CNSS number format (8 + 2), file layouts' technical fields (record lengths, padding) | Bank/administration standards, not policy; the CNSS and DGI *layouts* are data files maintained by the developer with the accountant (P4.1/P4.5), not end-user parameters. |
| System rubrique codes (`BASE`, `HS*`, `ICP`, `IND_LICENCIEMENT`, …) | The engine relies on them; their flags/ceilings/labels are editable, their codes are not. |

## Appendix B — Sources consulted (December 2026)

* Deloitte, *Tunisie : les principales mesures de la loi de finances pour 2026* — https://blog.avocats.deloitte.fr/tunisie-les-principales-mesures-de-la-loi-de-finances-pour-2026/
* PwC Tax Summaries, Tunisia — Individual (taxes on personal income, deductions, sample calculation; CNSS 9.68 % / 17.07 % from 1/1/2025; SSC 0.5 % extended to 2026, 1 % from 2027 unless LF 2027) — https://taxsummaries.pwc.com/tunisia/individual , https://taxsummaries.pwc.com/tunisia/individual/sample-personal-income-tax-calculation , https://taxsummaries.pwc.com/Tunisia/Individual/Deductions
* FMC Group, *Comprendre le coût total de l'emploi en Tunisie* — https://fmcgroup.com/fr/total-cost-of-employment-tunisia/
* Business News, *Contribution sociale solidaire : qui paie combien et jusqu'à quand* (24/12/2025) and 10/12/2026, 15/12/2026 articles — https://businessnews.com.tn/2025/12/24/contribution-sociale-solidaire-qui-paie-combien-et-jusqua-quand/1379974/ , https://businessnews.com.tn/2026/12/10/contribution-sociale-solidaire-quand-letat-reprend-dune-main-ce-quil-donne-de-lautre/1433173/
* allAfrica, *Prélèvement de 1 % sur les salaires et les pensions de retraite dès janvier 2027* — https://fr.allafrica.com/stories/202612100615.html ; Tuniscope 10/12/2026 — https://www.tuniscope.com/article/446529/actualites/tunisie/salaires-et-retraites-280610
* Kapitalis / L'Économiste Maghrébin / La Presse on the *fonds d'assurance perte d'emploi* (LF 2025) — https://kapitalis.com/tunisie/?p=15728880 , https://www.leconomistemaghrebin.com/2025/10/04/cotisations-fonds-de-perte-emploi/ , https://www.lapresse.tn/2025/01/11/tunisie-vers-la-creation-dun-systeme-dassurance-pour-la-perte-demploi/
* SMIG 2026 (décret 67-2026): Business News 30/04/2026 — https://businessnews.com.tn/2026/04/30/tunisie-le-smig-revu-a-la-hausse/1399410/ ; La Presse — https://www.lapresse.tn/2026/05/01/smig-a-611-dinars-en-2028-les-principales-evolutions-salariales-en-tunisie/ ; KPMG Tunisie — https://kpmg.com/tn/fr/insights/circulaires-fiscales/Les-dispositions-relatives-aux-augmentations-salariales-dans-les-secteurs-non-agricoles.html
* Overtime (Code du travail art. 90, 93, 94): WageIndicator — https://wageindicator.org/fr-tn/travail-en-tunisie/droit-du-travail/remuneration-et-temps-de-travail ; jurisitetunisie — http://www.jurisitetunisie.com/tunisie/codes/ct/Ct1085.htm ; esperoo — https://esperoo.tn/blog/heures-supplementaires-tunisie ; Code du travail (Imprimerie officielle) — https://paie-tunisie.com/docs/relatedinfo/code-de-travail-2016-6.pdf
* Leave (art. 113-121): WageIndicator — https://wageindicator.org/fr-tn/travail-en-tunisie/droit-du-travail/conge-annuel-et-vacances ; Tanitjobs — https://www.tanitjobs.com/blog/459/ ; Tuniscope (art. 118) — https://www.tuniscope.com/article/442483/actualites/societe/conge-maladie-solde-conge-annuel-253912
* Loi n° 2025-9 du 21 mai 2025 (contrats, sous-traitance): DLA Piper — https://knowledge.dlapiper.com/dlapiperknowledge/globalemploymentlatestdevelopments/2025/New-legislation-overhauling-Tunisias-employment-framework ; Webmanagercenter — https://www.webmanagercenter.com/2025/05/24/546668/tunisie-publication-au-jort-de-la-loi-interdisant-la-sous-traitance-et-renforcant-les-cdi/
* TEJ (certificates incl. salaries from 1/1/2026): idaraty — https://idaraty.tn/fr/procedures/elaboration-certificats-retenue-a-la-source-plateforme-tej ; Webmanagercenter guide — https://www.webmanagercenter.com/2026/01/25/560572/plateforme-tej-tunisie-mode-demploi-guide-pratique-2026/ ; La Presse — https://www.lapresse.tn/2025/11/26/la-plateforme-fiscale-tej-obligatoire-pour-toutes-les-entreprises-des-2026/
* DGI calendar April 2026 (20/28 April monthly return, 30 April employer declaration): allAfrica — https://fr.allafrica.com/stories/202603310704.html , https://fr.allafrica.com/stories/202604040038.html
* Déclaration d'employeur layout (DECEMP/ANXEMP): DGI cahier des charges EMPCCA_25V2 — https://jibaya.tn/wp-content/uploads/2026/01/EMPCCA_25V2.pdf (not downloadable from the review environment)
* CNSS quarterly declaration: idaraty — https://idaraty.tn/public/fr/forms/declaration-trimestrielle-des-salaries-et-des-salaires-cnss ; tele-declaration — https://idaraty.tn/fr/procedures/adhesion-au-service-de-teledeclaration-de-salaires-et-telepaiement-de-cotisations-cnss
* TFP / FOPROLOS: Rivermate — https://rivermate.com/fr/guides/tunisie/calculateur-cout-employe ; Africarrières — https://africarrieres.com/tunisia/fr/guide/employeur-entreprise/employer-taxes
* Family deductions (student 1 000, disabled 2 000, parents): macalculatriceenligne — https://macalculatriceenligne.com/afrique/calcul-ir-tunisie/ ; Code IRPP/IS (chaexpert) — https://chaexpert.com/documents/code%20IRPP-IS%202018.pdf ; Webmanagercenter (PLF 2020 parents 450 D) — https://www.webmanagercenter.com/2019/10/17/440070/
* CIVP/SIVP (décret 2009-349): NATLEX — https://natlex.ilo.org/dyn/natlex2/r/natlex/fe/details?p3_isn=81373

Several official sites (cnss.tn, jibaya.tn, finances.gov.tn, cleiss.fr) could not be fetched from the review
environment; every figure that depends on them is marked **À CONFIRMER** and is a setting.
