# Payroll Phase 0 — accountant's review

| | |
|---|---|
| Reviewed | commit `c419c67` (branch `claude/eager-johnson-3d6xks`) against `ACCOUNTANT_SPEC.md` P0.1–P0.8, Appendix C, C.11 |
| Date | 18 December 2026 |
| Reviewer | Expert-comptable (payroll / social / tax) |
| Read | `docs/payroll/DEV_NOTES.md`, `backend/payroll/{catalogue,engine,params}.py`, `backend/fiscal.py`, `backend/routes/{paie,parametres_financiers,tva,comptabilite}.py`, migration 0034 (via the catalogue), tests and fixtures |
| Tests run | `pytest tests/test_payroll_engine.py tests/test_payroll_phase0.py tests/test_hr_rules.py` → **64 passed** (needs `SECRET_KEY` set in the environment); `vitest payrollMath.test.ts` → **22 passed** |

## Verdict: **APPROVED WITH FIXES**

No legal error in what Phase 0 computes. Every worked example of the spec gives my figures exactly (table
below). The parameter catalogue matches Appendix C (139 keys = C.1–C.10 + 2 additions, see Q-DEV-1); dated
flags, defaults, À CONFIRMER flags and seeds are right; the 2027 CSS rate is seeded at 1.0 % (flagged); the
rate snapshot covers everything the current PDF prints; locks work.

Two IMPORTANT points must be fixed **before the December 2026 salaries are paid in January 2027**
(R0.1, R0.2). R0.3 is a decision SOFEM must take now. The rest is MINOR.

## 1. Acceptance examples recomputed with the developer's engine

Parameters taken from the catalogue seeds, read on the dates the code uses.

| Case | Expected (spec) | Engine | OK |
|---|---|---|---|
| T-P0.2-1 base 1 500, 10 h at 75 %, 48 h, chef + 2, paid 31/12/2026 | OT 126.202, brut 1 626.202, CNSS 157.416, IRPP 174.227, CSS 6.401, net 1 288.158, employer CNSS 277.593, AT 8.131, TFP 16.262, FOPROLOS 16.262, cost 1 944.450 | identical | ✔ |
| T-P0.2-2 same, paid 05/01/2027 | CSS 12.802, net 1 281.757 | identical | ✔ |
| T-P0.3-1 gross 2 000, not chef, 3 children | IRPP 264.100, CSS 8.199, CNSS 193.600 | identical | ✔ |
| 13th month 2 000 on base 2 000, chef + 1 (Dec 2026) | CNSS 387.200, IRPP 761.527, CSS 17.064 | identical | ✔ |
| SMIG 554.736, no family, 2026 | IRPP 5.140, CSS 2.255; CNSS 53.699 (9.18 % and 0.50 % rounded line by line: 50.925 + 2.774 — correct per P0.2; my spec draft's 53.698 was a single-rate rounding) | identical | ✔ |
| December 2026 slip paid 10/01/2027 | CSS 1.0 %, SMIG of the period (554.736) | identical | ✔ |
| T-P0.3-2 / existing `test_hr_rules` 2 500 at 9.18 % → 389.483 | | passes | ✔ |

Dates on which parameters are read (`params.slip_params`):
* **Payment date** for the IRPP scale and deductions, CSS, `irpp_perte_emploi_deductible`, TFP, FOPROLOS
  — **correct**: salaries are taxed when paid (IRPP), the 2026 CSS reduction applies to "salaires versés"
  in 2026, and TFP/FOPROLOS are due on salaries paid in the month (deviation 1 accepted).
* **Last day of the period** for CNSS, job-loss insurance, AT, SMIG, hours, majorations — **correct**.

## 2. Findings

### R0.1 — IMPORTANT — `backend/routes/paie.py:692-733` (`payer`, `accepter_ecart_fiscal`)
**What is wrong.** When the payment date falls under different tax parameters than the planned date, the
payment is refused (good) but can be forced with `accepter_ecart_fiscal`. The slip is then paid with the
*old* rates. Concrete case in 2 weeks: December 2026 slips computed for a payment on 31/12/2026 (CSS 0.5 %)
and paid on 05/01/2027 → the law requires CSS 1 % on salaries paid in 2027. On the T-P0.2-1 employee the
override withholds 6.401 instead of 12.802 (−6.401 per employee and per month, owed by the employer as a
withholding not made).
**Correct rule.** The tax withheld is the one in force on the payment date. On drift:
1. recompute the slip in memory with the payment date's parameters;
2. if `irpp`, `css`, `tfp`, `foprolos` and `net_a_payer` are unchanged → pay (the drift is irrelevant);
3. otherwise refuse — there is no override. The UI offers "Recalculer à la date de paiement": the slip goes
   back to BROUILLON with `date_paiement_prevue` = the payment date, is recomputed, then validated and paid.
   This is allowed because a VALIDE slip that has not been paid or declared has not produced any
   withholding yet. Audit the step.
**Expected numbers.** T-P0.2-1 employee, slip planned 31/12/2026, payment requested 05/01/2027:
* payment refused;
* after "Recalculer": CSS **12.802**, net **1 281.757**, IRPP unchanged **174.227**;
* the payment then goes through.

New tests:
* same slip paid 31/12/2026 → paid with no recompute;
* a slip whose drift only touches `irpp_parent_plafond` for an employee with no dependent parent → paid
  (amounts identical).

### R0.2 — IMPORTANT (timing) — `backend/routes/tva.py` `compute()`, salary query (unchanged; ≈ lines 240-250)
**What is wrong.** The monthly return still takes salaries by `periode` with status VALIDE/PAYE (spec
finding F09). The spec scheduled this in P4.2. Phase 0 now reads tax rates on the **payment date**, which
makes the mismatch real from January:
* a December 2026 salary paid in January 2027 is taxed at 2027 rates;
* it is declared in the **December** return (due 20/01/2027), although the withholding is made — and due —
  in **January** (return due 20/02/2027);
* a VALIDE unpaid slip is declared although nothing was withheld.

**Correct rule.** For month M:
* `RS_SALAIRES` (IRPP), `CSS_SALAIRES` (separate line), TFP and FOPROLOS = slips in status PAYE whose
  `date_paiement` is in M;
* the base shown is Σ `brut` / Σ `base_tfp` of those slips;
* show the informative line "Salaires validés non payés".

**Expected numbers.** One slip of period 2026-12 (T-P0.2-1 employee) paid 05/01/2027:
* December 2026 return: RS_SALAIRES 0.000, CSS 0.000, TFP 0.000, FOPROLOS 0.000, informative unpaid line
  = 0 once paid;
* January 2027 return: IRPP **174.227**, CSS **12.802**, TFP **16.262**, FOPROLOS **16.262**.

Please bring P4.2 (only this part, plus the separate CSS line) forward. It must be done before the
December 2026 return is filed (20/01/2027).

### R0.3 — IMPORTANT (decision, no code yet) — legacy slips 2025-2026 (DEV_NOTES deviation 4)
Back-filling old slips with "no job-loss insurance" is the right choice for **reprints**: they show what
was applied. But it confirms that every 2025-2026 slip withheld 9.18 % instead of 9.68 %, and costed the
employer 16.57 % instead of 17.07 %, if the CNSS rates of the spec are confirmed. The CNSS computes the
quarterly contributions on the salaries declared, so SOFEM has probably paid (or owes) both parts of the
0.5 % without having withheld the employee's part.
**To do.**
* SOFEM's accountant checks the 2025-2026 CNSS notices (open question 1).
* If confirmed, the developer adds (Phase 1 report, read-only) an "état de rattrapage perte d'emploi":
  per employee and quarter, `0.5 % × base CNSS` employee side and employer side.
* SOFEM decides whether the employee part is recovered (regularisation slip, within the advance/deduction
  ceiling) or borne by the company (then charge 647, no IRPP effect).

Example: T-P0.2-1 employee, 12 months of 2026 at 1 626.202 → **97.572** employee part (12 × 8.131) and
**97.572** employer part.

### R0.4 — MINOR — `backend/payroll/catalogue.py` (SMIG seeds)
* `smig_mensuel_48` has a 2027 row (582.400, flagged) but `smig_horaire_48` has none. From 01/01/2027 the
  hourly check compares against 2.667 while the monthly check uses 582.400.
* `smig_mensuel_40` / `smig_horaire_40` have no 2027 rows. This matters if SOFEM is on the 40-hour regime
  (open question 4).

Add flagged 2027 rows:
* `smig_horaire_48` = **2.800** (582.400 / 208, À CONFIRMER: the decree may round differently);
* the 40-hour 2027 values left empty-but-flagged until published, or computed the same way and flagged.

### R0.5 — MINOR — `backend/routes/tva.py:551-565` (`echeances_config`)
The due-date parameters are read once at *today* and applied to every year of the calendar (N−1 … N+1).
Read each due date on the day it applies to: the period end for the monthly return, the quarter end for
CNSS, 31/12 of N−1 for the employer return. Then a dated change (e.g. a new deadline from 2027) does not
move past deadlines.

### R0.6 — MINOR — `backend/payroll/params.py:274-307` (`blocking_declaration`)
The lock is global. Any VALIDE payroll slip, or any filed return, at or after the date blocks a new value
for **every** key: VAT, TEJ codes, accounts, alert delays, due dates. It is safe, but it over-blocks; for
example, changing `alerte_fin_cdd_jours` from today is refused as soon as a slip of this month is validated.
Restrict per sub-section:
* payroll keys (C.1–C.7) → payroll slips, CNSS quarters, monthly returns;
* fiscal keys (C.10) → monthly returns;
* accounts (C.9) → closed periods;
* informative keys (alert delays, signatories, formats) → no lock.

### R0.7 — MINOR — undated parameters have no lock and are read at *today*
`irpp_calcul_auto`, `paie_regime_horaire_defaut` and `paie_jour_paiement` are read with `date.today()` in
`paie._ctx`. Slips are snapshotted, so issued slips are safe; but a draft recomputed after a change silently
changes regime or IRPP mode. That is acceptable for undated keys. Make `paie_regime_horaire_defaut`
**dated** (it changes the hourly divisor and the SMIG used; it is a contractual fact with an effective
date).

### R0.8 — MINOR — C.11 not visible
No catalogue row has `systeme = true`. The C.11 items (millime precision, half-up rounding, annualisation
× 12, calculation methods) are correctly code constants (`fiscal.py` uses 12 and `r3`, which is right). The
spec asked that they appear read-only in the section so the accountant sees them. Add 3-4 `systeme` rows
(display only):
* `precision_monetaire` = 3;
* `arrondi` = HALF_UP;
* `facteur_annualisation` = 12;
* `methode_css` = "taux × revenu imposable total si > seuil".

### R0.9 — MINOR — `paie_compte_virement_id` typed TEXTE
It must reference `comptes_tresorerie` (type BANQUE, active). Validate it as such (400 otherwise).

### R0.10 — MINOR — remaining literals outside payroll
`fiscal.py:109,115,130` fall back to `"19"` for VAT; `tva.py` still has `cfg.get("tcl_taux", "0.2")` style
fallbacks. These are covered by deviation 7 / C.10 (accepted for now). Replace them with
`default_of('tva_rate')` etc. when the sales/purchase phase is done.

### R0.11 — MINOR — test environment
`tests/test_hr_rules.py` fails to collect unless `SECRET_KEY` is set (import of `auth` through
`routes.operateurs`). Set a dummy key in `conftest.py` for tests, so the command in DEV_NOTES works as
written.

### Not findings — reminders of later phases (no action in Phase 0)
* All `primes` are still taxed as one-offs (spec F04 → P2.6). This under-withholds recurring bonuses, so
  the payroll screen should keep warning that the "Primes" field is for **exceptional** bonuses only until
  Phase 2. Please add that hint to the field label now (one line of UI).
* `autres_retenues` still go to 471 and advances to 425 (F13/F14 → phase 2/section 4). CNSS and tax
  payments still have no treasury category (F12 → P4.6).

### Checked and correct
* **Engine:** the job-loss insurance lines (employee and employer) are rounded separately and included in
  the CNSS totals of the PA journal and the CNSS calendar amount. Family deductions are given only to the
  chef de famille. The CSS threshold is a parameter.
* **Rate snapshot:** the `taux_*` columns and the JSON of all parameters plus family situation make the
  current PDF reproducible.
* **PDF:** draft watermark and title; signatures only on VALIDE/PAYE slips.
* **Locks:** edit, validate and cancel are blocked on a declared month or CNSS quarter; a payment cannot be
  dated in a filed month.
* **Parameter section:** validation rules (scale, ranges, accounts in the chart, JJ-MM); history, cancel of
  future values only, audit, mandatory source for legal parameters.
* **Accounts:** dated and read at the entry date; IRPP and CSS are split when their accounts differ.
* **Due dates:** read from the parameters.
* **Edit rights:** ADMIN + FINANCE on every parameter, as decided by the user. Acceptable because every
  change is dated, sourced, audited, and cannot touch a used period.

## 3. Answers to the developer's questions

**Q-DEV-1 — `paie_lieu_edition`, `certificat_libre_engagement`.** Keep both. They are needed by P1.7
(place and date on attestations; "libre de tout engagement" on the work certificate, default yes). Both
undated, edit AF, no À CONFIRMER. Add them to Appendix C at the next spec revision.

**Q-DEV-2 — deduct the job-loss insurance from the IRPP base?** Yes, keep the default *true* and keep the
À CONFIRMER flag.
* Code IRPP art. 25 deducts the employee's compulsory social contributions from the gross salary. The
  job-loss contribution is compulsory and is collected by the CNSS with the other contributions, so it
  falls under the same rule.
* I found no DGI note saying otherwise. SOFEM's accountant confirms against the first DGI note or
  instruction on the fund.

**Q-DEV-3 — sales/purchase documents keep reading the value of today?** Accepted until those modules are
reviewed, under two conditions:
1. each document already stores the rate it applied (true for VAT/FODEC on lines);
2. until then, the Paramètres financiers page refuses future-dated values for `tva_rate`, `fodec_rate`,
   `timbre_montant` and the withholding rates, with the message "valeur datée non encore gérée par les
   ventes/achats : saisissez-la le jour de son entrée en vigueur".

Otherwise an invoice dated 31/12 but issued on 02/01 would take the new rate.

**Q-DEV-4 — due day when `teledeclaration_adherent` is no?** Yes. Add the dated parameter
`declaration_mensuelle_jour_non_teledeclarant` (default **28**, source "DGI — calendrier fiscal",
sub-section Échéances déclaratives). Select it when `teledeclaration_adherent` = false; keep
`declaration_mensuelle_jour` (20) for e-filers. A flag that does nothing must not remain in the catalogue.

## 4. Fix list in priority order

| # | Finding | When |
|---|---|---|
| 1 | R0.1 recompute at payment date instead of override | before paying December 2026 salaries |
| 2 | R0.2 monthly return by payment month + separate CSS line | before filing the December 2026 return (20/01/2027) |
| 3 | R0.3 decision + report on the 2025-2026 job-loss contribution | accountant now; report in Phase 1 |
| 4 | Q-DEV-4 parameter, Q-DEV-3 guard | with the next Phase 1 commit |
| 5 | R0.4–R0.11 | Phase 1 |
