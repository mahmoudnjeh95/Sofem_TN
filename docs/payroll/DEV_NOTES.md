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
python scripts/gen_param_catalogue.py                     # after editing backend/payroll/catalogue.py (newest migration with the markers)
python backend/tests/payroll_fixture_tools.py             # after changing the engine or the fixture cases
```

The database-backed payroll tests (`backend/tests/test_payroll_phase0.py`, `test_payroll_review0.py`,
`test_payroll_phase1.py`) start a
throwaway embedded PostgreSQL through the `pg_app` fixture of `backend/tests/conftest.py` (fictitious
employees only) and call the real API with one user per role.

## Phase 0

| ID | Status | Where | Tests |
|---|---|---|---|
| P0.1 Dated parameters | done (as P0.8 tables) | `backend/payroll/params.py` (`ParamStore`, `param`, `params_at`, `slip_params`), migration `0034_parametres_financiers_paie.sql` | T-P0.1-1/2/3 in `test_payroll_phase0.py` |
| P0.2 CNSS + job-loss insurance | done | `backend/payroll/engine.py` `compute_slip`; columns `perte_emploi_salarie/patronal` | T-P0.2-1/2/3 (API + shared fixtures, pytest and vitest) |
| P0.3 Family deductions | done | `fiscal.calcul_irpp_mensuel` (children only for the head of family, CSS threshold parameter); employee warning | T-P0.3-1 (API, fixtures), T-P0.3-2 (fixtures + existing `test_hr_rules.py`) |
| P0.4 Rate snapshot | done | `salaires.taux_*`, `regime_horaire`, `heures_mensuelles`, `date_reference_fiscale`, `parametres` (JSON of every parameter used) | T-P0.4-1 |
| P0.5 Draft watermark | done | `payroll/documents.py` `draw_payslip` (was `routes/paie.py` `_watermark` in phase 0), title "PROJET DE FICHE DE PAIE", signatures only VALIDE/PAYE | T-P0.5-1 |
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
   differ from the slip's: see R0.1 below (the `accepter_ecart_fiscal` override was removed).
4. **Legacy slips** (before migration 0034) get their rates back-filled from the settings of the time, with no
   job-loss insurance, so a reprint never shows a later rate.
5. **PARTIEL** regime: hours and SMIG are those of the company default regime × the part-time rate.
6. **Overtime** is typed in hours (`hs_heures`) with the regime's first majoration; the per-week bands of P2.4
   come with phase 2 (the parameters are already in the catalogue). A typed amount (`heures_sup`) still works
   when no hours are typed.
7. **C.10 values** (VAT, FODEC, stamp, withholding…) are dated, but the sales/purchase code still reads the
   value in force *today* through the settings overlay; reading them at the document date is left to the phase
   that reworks those documents.
8. **Monthly return due day**: `declaration_mensuelle_jour` (default 20) for e-filers,
   `declaration_mensuelle_jour_non_teledeclarant` (default 28) when `teledeclaration_adherent` is false (Q-DEV-4).
9. `workflow_check.py` P1/P3 and `usertest_regressions_check.py` B7 expected amounts were updated for the
   job-loss insurance (CNSS 9.68 % in total, deducted from taxable income); `test_finance_rounding.py` now uses a
   setting that did not move to check number normalisation.

## Accountant's review of phase 0 (`REVIEW_PHASE0.md`) — fixes

Commit "Payroll phase 0: review fixes". Tests: `backend/tests/test_payroll_review0.py` (14 tests).

| # | Finding | Status | What was done |
|---|---|---|---|
| R0.1 | Override of the tax drift on payment | **Done** | `accepter_ecart_fiscal` removed. `payer` recomputes in memory (`_at_payment_date`, frozen regime / hourly rate / family of the validated slip) with the payment date's parameters: IRPP, CSS, TFP, FOPROLOS and net unchanged → paid, and the snapshot records the payment date's parameters; otherwise 409 `{"code": "RECALCUL_REQUIS", fiches, date_paiement}` and nothing is paid. New `POST /api/paie/salaires/{id}/recalculer {date_paiement}` (ADMIN/MANAGER): VALIDE unpaid slip → BROUILLON with the planned payment date = that date, recomputed, its advance deductions released, audited `SALAIRE_RECALCULE`. Payroll screen: button "Recalculer à la date de paiement (dd/mm/yyyy)" on the refusal. Tests: spec example (CSS 12.802, net 1 281.757, IRPP 174.227 then paid), same slip paid 31/12/2026 without recompute, drift on `irpp_parent_plafond` only → paid. |
| R0.2 | Monthly return by payment month | **Done** (P4.2 part brought forward) | `tva.compute`: IRPP (`RS_SALAIRES`), CSS (own line `CSS_SALAIRES`), TFP, FOPROLOS = slips PAYE whose `date_paiement` is in the month; bases Σ brut / Σ base_tfp; informative `salaires_valides_non_payes` (shown on the VAT page, not in the total). `workflow_check.py` M6 now pays the month's slips before reading the return. Test: paid 05/01/2027 → January IRPP 174.227, CSS 12.802, TFP 16.262, FOPROLOS 16.262; December 0. |
| R0.3 | 2025-2026 job-loss shortfall | **Done (read-only report)** | `GET /api/paie/rattrapage-perte-emploi?annee=` (ADMIN/MANAGER/FINANCE): per employee and quarter, rate in force × base CNSS − amount withheld, both sides; no entry, no slip. Collapsible panel at the bottom of the payroll screen. Test: 12 months at 1 626.202 → 97.572 each side, nothing written. The decision (recover or bear it) stays with SOFEM. |
| R0.4 | 2027 SMIG seeds | **Done (48 h)** | `smig_horaire_48` 2027-01-01 = 2.800, À CONFIRMER. The 40-hour 2027 values are **not** seeded: no published monthly value to derive them from (inventing one would be a figure without a source); see Q-DEV-5. |
| R0.5 | Due dates read at today | **Done** | `tva.echeances_config(store)` returns functions: monthly return read on the period's last day, CNSS on the quarter's last day, employer and IS returns on 31/12/N−1, instalments on 01/01/N. Tests in memory. |
| R0.6 | Global lock | **Done** | `catalogue.lock_scope`: PAIE (C.1–C.7: closed period, monthly returns, CNSS quarters, slips), FISCAL (C.10/TEJ: closed period, monthly returns), COMPTES (closed period), AUCUN (due dates, alert delays; undated keys). Conservative choice: the closed period (`periode_cloturee_au`) also locks payroll and fiscal values. Test with a validated slip: payroll key 409, due day and account accepted, fiscal key 409 once the return is filed. |
| R0.7 | Undated default regime | **Done** | `paie_regime_horaire_defaut` is dated (read on the period's last day via `paie._regime_defaut`); `irpp_calcul_auto` and `paie_jour_paiement` stay undated. Test: 40 h from 2027-02 → January slip 208 h, February 173.333 h. |
| R0.8 | C.11 not visible | **Done** | Sub-section `systeme` with `precision_monetaire` (3), `arrondi` (HALF_UP), `facteur_annualisation` (12), `methode_css`: `systeme=true`, no stored value, never editable (403), shown read-only with a badge. |
| R0.9 | `paie_compte_virement_id` | **Done** | Validated as the id of an active BANQUE account of `comptes_tresorerie` (400 otherwise; empty allowed). |
| R0.10 | Literals outside payroll | **Deferred** (as allowed) | `fiscal.py` VAT fallback and `tva.py` `tcl_taux` fallbacks stay until the sales/purchase phase (deviation 7). |
| R0.11 | `SECRET_KEY` for tests | **Done** | `conftest.py` sets a dummy test-only key at import. |
| Q-DEV-1 | | **Applied** | `paie_lieu_edition`, `certificat_libre_engagement` kept. |
| Q-DEV-2 | | **Applied** | `irpp_perte_emploi_deductible` stays *true*, À CONFIRMER. |
| Q-DEV-3 | | **Done** | `tva_rate`, `fodec_rate`, `timbre_montant` and every withholding rate refuse a future `date_effet` (409 "valeur datée non encore gérée par les ventes/achats : saisissez-la le jour de son entrée en vigueur"). |
| Q-DEV-4 | | **Done** | Dated `declaration_mensuelle_jour_non_teledeclarant` (28, "DGI — calendrier fiscal"). |
| UI | "Primes" | **Done** | Column label "Primes exceptionnelles uniquement" (FR) / "One-off bonuses only" (EN) with a hint line until phase 2. |

Catalogue migrations: 0034 is released and unchanged; the catalogue (now 144 keys) is re-emitted by
`scripts/gen_param_catalogue.py` into the newest migration that carries the markers —
`0035_parametres_financiers_revue.sql` (idempotent upsert; seed values only when missing, so values already
entered are never touched).

## Phase 1

| ID | Status | Where | Tests |
|---|---|---|---|
| P1.1 Employee master data | done | migration `0036_paie_documents.sql` (employes: identity document type/number, nationality, birth, sex, address, family situation, dependent parents, category/echelon/qualification, convention, cost centre, department, bank, exit date/reason, contract type/end; table `employe_enfants`); `routes/paie.py` `_extra_fields`, `_piece`, `_children`, `_famille`; employee form in `EmployesTab.tsx` (sections, children editor) | T-P1.1-1, T-P1.1-2 (pytest); vitest "P1.1 employee" ×2 |
| P1.2 Employer identity | done | catalogue settings (phase 0) + `payroll/documents.py` `employer_identity`; 409 "Renseignez le n° d'affiliation CNSS de l'employeur" on a validated/paid slip and on every attestation | `test_P1_2_validated_slip_needs_employer_cnss` |
| P1.3 Payslip v2 | done | `payroll/documents.py` (`build_snapshot` frozen at validation in `salaires.snapshot`, `compute_cumuls` in `salaires.cumuls`, `draw_payslip`), labels `payroll/labels.py` (`L`, `AR`, `MENTIONS`), `?lang=FR|FR_AR` | T-P1.3-1/2/3, `test_P1_3_snapshot_frozen`; phase 0 T-P0.4-1/T-P0.5-1 still green |
| P1.4 Bulk print | done | `routes/paie_documents.py` `GET /salaires/fiches.pdf` (one page per slip, outline per employee) and `fiches.zip` (`{numero}_{NOM}.pdf`), limit `paie_impression_max_fiches`, audit `PAIE_IMPRESSION`; "Imprimer les fiches" panel with checkboxes in `SalairesTab.tsx` | T-P1.4-1/2, `test_P1_4_limit_setting`; vitest "P1.3/P1.4" |
| P1.5 Livre de paie | done | `GET /livre?periode=|annee=&format=pdf|xlsx|csv|json` (A4 landscape, gain columns only when used, "À reporter"/"Report", "Page n / N", employer CNSS n° in the header); filed month → stored in `documents_paie` and served as filed ("Livre arrêté le …"); custom XLSX writer `payroll/xlsx.py`, CSV `;` + decimal comma + BOM | T-P1.5-1/2, `test_P1_5_long_register_carries_totals`, `test_P1_5_filed_month_is_archived` |
| P1.6 Transfer order | done | tables `ordres_virement`, `ordres_virement_lignes`; `POST/GET /virements`, `lettre.pdf`, `fichier`, `envoyer`, `executer`, `annuler`; OV-YYYY-NNNN under an advisory lock; RIB key check = warning; rejected list; `payroll/bank_formats.py` (plug-in interface + `GENERIC_CSV`); execution through `paie.pay_slips` (R0.1 tax check kept); grouped movement (`virement_mouvement_groupe`): treasury source `OV` (`tresorerie_comptes.py`) and BQ entry split per employee on 421 with the subledger (`comptabilite.py`) | T-P1.6-1/2/3, `test_P1_6_order_rejects_missing_rib`, `test_P1_6_cancelled_order_frees_slips`, `test_P1_6_grouped_movement_keeps_subledger`; vitest "P1.6" ×2 |
| P1.7 Attestations | done (3 types; reçu pour solde de tout compte = P5.3, attestation de congé = P3.4) | table `attestations` (ATT-YYYY-NNNN continuous per year, `contenu` frozen at issue); `POST/GET /attestations`, `GET /{id}/pdf`, `POST /{id}/annuler` (ADMIN/MANAGER); settings `attestation_salaire_nb_mois`, `paie_signataire_*`, `certificat_libre_engagement` | T-P1.7-1/2/3; vitest "P1.7" |
| P1.8 Monthly summary | done | `GET /recap?periode=&format=pdf|xlsx|json`: totals by item, by cost centre, headcount/entries/exits, net by mode, CNSS/IRPP/CSS/TFP/FOPROLOS with due dates from `tva.echeances_config` (the due-day parameters) | `test_P1_8_recap` |

Also: `access_policy.py` rule for `POST /api/paie/attestations/{aid}/annuler` (ADMIN + MANAGER), the rest under
`/api/paie/*` (ADMIN, MANAGER, FINANCE); `access_matrix.py --update` run (16 new endpoints, diff reviewed).
Frontend: new tabs "Livre & états", "Virements", "Attestations" (`DocumentsTabs.tsx`), payslip language selector,
bulk print panel, 137 FR/EN keys. Check scripts: `usertest_regressions_check.py` B1 sets the employer CNSS
number and reads the new French amount format ("1 200,000").

### Sample documents

`docs/payroll/samples/*.pdf`, generated by `python scripts/gen_payroll_samples.py` on a throwaway embedded
PostgreSQL. Every employee is fictitious ("EXEMPLE Salarié A/B/C", made-up CIN/passport, CNSS and RIB numbers;
signatories "EXEMPLE Gérant"); the company block is the application's default company settings. Files: payslip
draft, paid, validated in FR+AR, bulk print, monthly and annual livre de paie, état mensuel, transfer order,
attestation de travail, attestation de salaire, certificat de travail.
**PDF policy exception**: `*.pdf` is git-ignored ("generated PDFs, don't push"); `.gitignore` now re-includes
`docs/payroll/samples/*.pdf` only, because the review needs the samples in the repository.

### Decisions and deviations (phase 1)

1. **Non-computational settings no longer belong to a slip's parameter set** (bug found while testing P1.6):
   `SLIP_KEYS` included settings such as `virement_mouvement_groupe` or `paie_impression_max_fiches`, so changing
   one made every validated slip look out of date and blocked its payment (409 RECALCUL_REQUIS). They are now
   listed in `params.NON_CALC_KEYS`, excluded from new snapshots and ignored by the drift check. Fixture file
   regenerated (those keys only removed).
2. **Snapshot (D3)**: frozen at validation (`salaires.snapshot`, version 2: employee and employer blocks).
   Slips validated before phase 1 have none: they print from a *legacy snapshot* rebuilt from the `emp_*`
   columns + current employee record for fields that did not exist then. If a frozen snapshot has no employer
   CNSS number (validated before it was entered) the current parameter is printed; still empty → 409.
3. **Cumuls**: stored at validation; when an earlier slip of the same year is cancelled or recomputed, the
   cumuls of the *later* validated slips are refreshed (they are figures of the year, not of the slip). A draft
   prints live cumuls including itself.
4. **Item 14 (days/hours)**: derived from the employment days in the period and `jours_ouvrables_mois` /
   monthly hours until attendance (phase 2/3) exists; absence hours 0; leave "—" (phase 3).
5. **Rates on the payslip** are printed with "%" in the cell ("9,18 %"), the column header is "Taux".
6. **Payslip pages**: one page per slip; the "Page x/y" mention is always 1/1 for now (a second page only
   above 25 lines, which no current slip reaches).
7. **Transfer orders**: a slip in a non-cancelled order cannot be paid, recomputed or cancelled outside the
   order; executing re-checks that every slip is still VALIDE and that the total paid equals the order.
8. **Bank CSV**: amounts with 3 decimals and a **decimal comma**, CRLF, UTF-8 without BOM (generic format until
   the bank's format is known).
9. **Livre de paie PDF**: with every column used (~26) the A4 landscape font goes down to ~3.5 pt; readable
   when printed but dense. XLSX/CSV carry the same columns at full size.
10. **Arabic (FR_AR)**: the Arabic label is printed under each French label (smaller), titles get the Arabic
    after the French; amounts and data stay in French format.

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
   *Answered in the review: yes — done.* (Q-DEV-1 to Q-DEV-3 answered as well, see the review table.)
5. **Q-DEV-5 (R0.4)** — 2027 SMIG for the 40-hour regime (`smig_mensuel_40`, `smig_horaire_40`): not seeded
   until the decree is published (the 2026 values stay in force in the application). Please give the values
   (or confirm SOFEM is on the 48-hour regime, open question 4).
6. **Q-DEV-6 (R0.6)** — The closed period (`periode_cloturee_au`) also locks payroll and fiscal values dated
   in it (more than the review asked): confirm, or limit it to the accounts.
7. **Q-DEV-7 (P1.6)** — Generic bank CSV: decimal comma or point? Which format does SOFEM's bank accept
   (we built the plug-in interface and `GENERIC_CSV` only)?
8. **Q-DEV-8 (P1.3)** — Cumuls of later slips are refreshed when an earlier slip is cancelled/recomputed: confirm
   (the alternative is to keep each slip's cumuls as printed and show the correction on the next slip).
9. **Q-DEV-9 (P1.3)** — Slips validated before phase 1 print with a rebuilt (legacy) snapshot; fields that did
   not exist then (category, contract, family) come from today's employee record. Acceptable, or print "—"?
10. **Q-DEV-10 (P1.3 item 14)** — Days worked/payable derived from the employment days of the period until
    attendance exists: acceptable for the interim?
11. **Q-DEV-11 (P1.5)** — Livre de paie: may the PDF be split into two bands (employee part / employer part) to
    keep a readable font, the XLSX staying complete?
