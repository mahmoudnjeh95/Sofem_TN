# Payroll — developer notes (phases 0 and 1)

Source of truth: [`ACCOUNTANT_SPEC.md`](ACCOUNTANT_SPEC.md). This file records, per requirement, what was
built, where, how it is tested, the deviations and the questions left for the accountant.

## How to run the tests

```bash
cd backend && pytest -q                                   # unit + database-backed payroll tests (pgserver)
python backend/tests/integration_check.py                 # whole app + browser (built frontend-v2)
python backend/tests/workflow_check.py                    # business flows (section P = payroll)
python backend/tests/usertest_regressions_check.py        # regressions (B* = payroll)
cd frontend-v2 && npm test && npm run lint && npm run build
python scripts/gen_param_catalogue.py                     # after editing backend/payroll/catalogue.py (before release)
python backend/tests/payroll_fixture_tools.py             # after changing the engine or the fixture cases
```

The database-backed payroll tests (`backend/tests/test_payroll_phase0.py`, `test_payroll_phase1.py`) start a
throwaway embedded PostgreSQL through the `pg_app` fixture of `backend/tests/conftest.py` (fictitious
employees only) and call the real API with one user per role.

## Phase 0

| ID | Status | Where | Tests |
|---|---|---|---|
| P0.1 Dated parameters | done (as P0.8 tables) | `backend/payroll/params.py` (`ParamStore`, `param`, `params_at`, `slip_params`), migration `0034_parametres_financiers_paie.sql` | T-P0.1-1/2/3 in `test_payroll_phase0.py` |
| P0.2 CNSS + job-loss insurance | done | `backend/payroll/engine.py` `compute_slip`; columns `perte_emploi_salarie/patronal` | T-P0.2-1/2/3 (API + shared fixtures, pytest and vitest) |
| P0.3 Family deductions | done | `fiscal.calcul_irpp_mensuel` (children only for the head of family, CSS threshold parameter); employee warning | T-P0.3-1 (API, fixtures), T-P0.3-2 (fixtures + existing `test_hr_rules.py`) |
| P0.4 Rate snapshot | done | `salaires.taux_*`, `regime_horaire`, `heures_mensuelles`, `date_reference_fiscale`, `parametres` (JSON of every parameter used) | T-P0.4-1 |
| P0.5 Draft watermark | done | `routes/paie.py` `_watermark`, title "PROJET DE FICHE DE PAIE", signatures only VALIDE/PAYE | T-P0.5-1 |
| P0.6 Declared months locked | done | `routes/paie.py` `_lock_check` (edit, validate, cancel; payment date in a filed month refused) | T-P0.6-1 |
| P0.7 SMIG by regime | done | `engine.smig_alertes` (monthly FTE and hourly), on the employee form and on prepared drafts | T-P0.7-1, fixtures `below-smig*` |
| P0.8 Paramètres financiers | done | see below | T-P0.8-1…6 |

### P0.8 — Finance › Paramètres financiers

* **Catalogue**: `backend/payroll/catalogue.py` is the single source (Appendix C.1–C.10, 139 keys). The
  migration seed block (`parametres_financiers_catalogue` + `parametres_financiers`) is generated from it by
  `scripts/gen_param_catalogue.py`; `test_catalogue_generated_block_matches_migration` fails if they differ.
  Values seeded from the company's current settings (C.10, TFP/FOPROLOS/AT) or from `compta_parametres`
  (C.9 accounts) are read by the migration itself (`COALESCE(setting, default)`).
* **Tables**: `parametres_financiers_catalogue` and `parametres_financiers` (id, cle, date_effet, valeur,
  source, commentaire, a_confirmer, created_by/at, annule/annule_by/at; partial unique index on
  `(cle, date_effet) WHERE NOT annule`). There is no separate `paie_parametres` table: P0.1 is implemented
  directly on `parametres_financiers` as the spec allows.
* **Reading**: `ParamStore` loads the non-cancelled rows once per request; `get(cle, jour)` = greatest
  `date_effet ≤ jour`, typed by the catalogue type; a missing value falls back to the catalogue default with a
  logged warning. `FISCAL_KEYS` (IRPP scale and deductions, CSS, TFP, FOPROLOS) are read on the payment date,
  every other key on the last day of the slip's period.
* **API** (`backend/routes/parametres_financiers.py`, rules in `access_policy.py`): list by sub-section with
  value in force on a date, next scheduled value, À CONFIRMER flags; history; add a value; cancel a future
  value; clear the À CONFIRMER flag. Every write is audited (`entity_type = PARAMETRE_FINANCIER`, old → new).
* **Edit rights** — decided on open question 23: **ADMIN + FINANCE edit every parameter** (legal rates,
  IRPP scale, CSS, SMIG, overtime and leave rules included); MANAGER reads only. One mapping:
  `catalogue.EDIT_ROLES` (the spec's A/AF column is kept as information). Locks of C.11 stay: system
  values are never editable, and a value already used is only superseded by a later-dated one.
* **Locks** (rule 4, `params.blocking_declaration`): a value dated on/before a closed period, a filed monthly
  return, a filed CNSS quarter, or a period / payment date of a VALIDE/PAYE slip is refused (409 naming the
  blocker); the same rule applies to cancelling. Undated parameters (stored at 1900-01-01) are edited by
  cancelling the previous row and inserting the new one (history kept).
* **Validation** (rule 3): numeric bounds from the catalogue (rates 0–100, majorations 0–300), integers for
  counts, IRPP scale strictly increasing with a last `null` bound, accounts must exist in `plan_comptable`,
  `JJ-MM` dates must be real days, ENUM values from the catalogue, CNSS employer number 8+2 digits. A legal
  source is mandatory for a dated parameter that has one in the catalogue.
* **Settings migration** (rule 7): the moved settings (payroll rates, C.10 fiscal keys, TEJ codes) stay
  readable under their old names — `get_all_settings` overlays the parameter value in force today, so existing
  code reading `cfg[...]` keeps working — and are read-only on the settings page with a link "Déplacé vers
  Paramètres financiers". Writing them through `/api/settings` is refused unless the value is unchanged (a
  full JSON export re-imported by the legacy page stays possible).
* **Accounts dated** (rule 8): the PA journal (`routes/comptabilite.py`) reads `compte_*` at the entry date;
  IRPP and CSS go to separate lines when their accounts differ.
* **Due dates**: the fiscal calendar (`routes/tva.py` `echeances_config`) reads the monthly, CNSS, employer,
  corporate-tax and instalment dates from the parameters (`JJ-MM`).
* **Frontend**: `frontend-v2/src/features/finance/parameters/FinancialParamsPage.tsx` (Finance › Fiscalité &
  clôture › Paramètres financiers; FINANCE menu updated): one tab per sub-section, value in force on a chosen
  date, next value, À CONFIRMER badge and banner, history drawer (cancel a future value), new-value drawer with
  an editable table for the IRPP scale.
* **No literal guard (T-P0.8-5)**: `test_payroll_engine.py` runs every shared fixture with all numeric
  parameters × 1.1 (counts + 1, booleans flipped) and checks each result changes; a second test changes each
  parameter alone and checks at least one fixture changes (keys only consumed by later phases are listed).
  `test_no_payroll_rate_literal_left_in_code` greps the old constants (`BAREME_IRPP_2025`, 9.18, 16.57, SMIG,
  208 / 173.333). `BAREME_IRPP_2025` was removed; `fiscal.calcul_irpp_mensuel` falls back on the catalogue
  default only when a caller passes no value.

### Shared engine fixtures (D4)

`backend/tests/fixtures/payroll_cases.json` (generated by `backend/tests/payroll_fixture_tools.py`) holds each
case's full parameter set (as stored on a slip), its input and the expected amounts. The spec cases carry the
accountant's figures (the generator asserts them); the other cases pin current behaviour (40 h, part time,
13th month, 5+ children, CNSS ceiling, TFP exemption, manual IRPP, refusals). pytest (`test_payroll_engine.py`)
and vitest (`payrollMath.test.ts`) both run all cases; `payrollMath.ts` now takes the slip's parameter set
(no rate constant left in the frontend).

### Decisions and deviations (phase 0)

1. **TFP and FOPROLOS** are read on the payment date with the tax items (they follow the salary paid); the
   CNSS family, SMIG, hours and majorations on the last day of the period.
2. **`paie_jour_paiement`**: 0 = last day of the period; N = day N of the following month.
3. **Fiscal drift**: validating a draft whose parameters changed since it was computed recomputes it and leaves
   it in draft (`recalculees` in the answer, shown in the payroll screen); paying on a date whose tax parameters
   differ from the slip's is refused (409) unless `accepter_ecart_fiscal` is sent (audited).
4. **Legacy slips** (before migration 0034) get their rates back-filled from the settings of the time, with no
   job-loss insurance, so a reprint never shows a later rate.
5. **PARTIEL** regime: hours and SMIG are those of the company default regime × the part-time rate.
6. **Overtime** is typed in hours (`hs_heures`) with the regime's first majoration; the per-week bands of P2.4
   come with phase 2 (the parameters are already in the catalogue). A typed amount (`heures_sup`) still works
   when no hours are typed.
7. **C.10 values** (VAT, FODEC, stamp, withholding…) are dated, but the sales/purchase code still reads the
   value in force *today* through the settings overlay; reading them at the document date is left to the phase
   that reworks those documents.
8. **Monthly return due day**: `declaration_mensuelle_jour` (default 20) is used as is;
   `teledeclaration_adherent` is informative (no hidden 28 fallback, which would be a literal).
9. `workflow_check.py` P1/P3 and `usertest_regressions_check.py` B7 expected amounts were updated for the
   job-loss insurance (CNSS 9.68 % in total, deducted from taxable income); `test_finance_rounding.py` now uses a
   setting that did not move to check number normalisation.

## Questions for the accountant

1. **Q-DEV-1 (P0.8)** — Parameters added to the catalogue that were not in Appendix C:
   `paie_lieu_edition` (place printed on documents) and `certificat_libre_engagement` (mention on the work
   certificate). Please confirm or remove.
2. **Q-DEV-2** — Should the job-loss insurance be deducted from the IRPP base like the CNSS
   (`irpp_perte_emploi_deductible`, default *yes*, À CONFIRMER)?
3. **Q-DEV-3** — VAT/FODEC/withholding values are now dated; may sales and purchase documents keep reading the
   value of the day they are computed until those modules are reviewed?
4. **Q-DEV-4** — When `teledeclaration_adherent` is *no*, should the monthly due day switch to another
   parameter (e.g. `declaration_mensuelle_jour_papier` = 28)? Today the single parameter is used.
