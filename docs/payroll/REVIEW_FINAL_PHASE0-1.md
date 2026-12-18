# Payroll Phases 0–1 — accountant's final review

| | |
|---|---|
| Reviewed | `7974920` (Phase 1 review fixes and user decisions), `eab232b` (user guide), and the merge of main (PR #48, CNSS declaration) with `4913d67` (shared fixtures moved to `frontend-v2/src/features/finance/payroll/fixtures/`) |
| Against | `REVIEW_PHASE1.md` (R1.1–R1.9, Q-DEV-5…11), `ACCOUNTANT_SPEC.md`, the user's decisions (both working regimes, bank drop-down list, recommended actions) |
| Date | 18 December 2026 |
| Reviewer | Expert-comptable (payroll / social / tax) |
| Tests run | `pytest test_payroll_review1 test_payroll_phase1 test_payroll_review0 test_payroll_phase0 test_payroll_engine`: **123 passed**. I also ran three scenario tests of my own; they are in the scratchpad, not in the repository: the R1.2 dead end, regimes 40 h vs 48 h, and a transfer order dated 2027. |
| Samples and screenshots | All 11 PDFs of `docs/payroll/samples/` regenerated and read. The FR+AR payslip was rendered at 110 and 220 dpi. Screenshots p06b, p09, f03 and f04 inspected. |

## Verdict: **APPROVED — Phases 0 and 1 can go into production**

* **What works:**
  * Every finding of the Phase 1 review is fixed and gives my expected figures.
  * The two working regimes compute correctly.
  * The documents agree with each other.
  * The user guide is accurate on the points that matter legally: tax at the payment date, December 2026,
    job-loss insurance, and locks.
* **One IMPORTANT item, RF.1:** the CNSS quarterly filing cannot be recorded. It is needed before
  15/01/2027.
* **Data to confirm:** the bank codes need the user's confirmation (§4).
* **The rest is minor.**

## 1. Phase 1 findings — verification

| # | Status | Evidence (my expected numbers) |
|---|---|---|
| R1.1 Transfer order checked at execution date | **Fixed** | Test `test_payroll_review1`: the spec E1 slip validated for 31/12/2026, order dated 05/01/2027 → slip rejected, net **1 288.158 → 1 281.757**. After recompute, order total **1 281.757**. Letter: "mille deux cent quatre-vingt-un dinars et sept cent cinquante-sept millimes". The January return shows IRPP 174.227 / CSS 12.802 / TFP 16.262 / FOPROLOS 16.262. Screenshot p09 shows the refusal, the net before and after, and the button "Recalculer à la date de paiement". `envoyer` re-checks. |
| R1.2 Lock by payment month | **Fixed** | My dead-end scenario, re-run: December slip unpaid, December return filed. Pay on 25/01/2027 → 409 `RECALCUL_REQUIS` (correct). `recalculer` → **200** (CSS 13.219, net 1 270.923 for that test employee). Validated, then paid → **200**, status PAYE. |
| R1.3 Livre archive | **Fixed in code** | Archived when the return is filed and no slip is BROUILLON or VALIDE, dated `date_depot`; never on download. The quarterly trigger exists but nothing calls it: see RF.1. |
| R1.4 État mensuel due dates by payment month | **Fixed, figures identical** | Sample: payments of 11/2026 — 344.041 / 9.553 / 23.000 / 23.000, due **20/12/2026**. Payments of 12/2026 — **253.883 / 10.870 / 27.257 / 27.257**, due **20/01/2027**. CNSS 1 369.510, due 15/01/2027. Labels "à retenir"; "Provisoire — contient 1 brouillon(s)". |
| R1.5 Dates against today | **Fixed** | Sample order dated 18/12/2026 now has execution 18/12/2026, not a past date. |
| R1.6 Job-loss cumul | **Fixed** | Payslip cumuls: CNSS salarié **633.420** + Perte d'emploi **34.500** (EMP-002). This matches the livre's two columns. |
| R1.7 Attestation wording | **Fixed** | "Madame … immatriculée … employée … l'intéressée"; "titulaire du passeport n°". See Q-DEV-14 for "Je soussigné(e)". |
| R1.8 Livre subtitle | **Fixed** | "Période du 01/11/2026 au 30/11/2026"; two parts, "Partie salarié" and "Partie employeur", pages 1/2 and 2/2. |
| R1.9 Arabic | **Fixed, with two small points** | Present and correctly joined, right to left: the title بطاقة خلاص 11/2026, the period line (أيام العمل، الأيام الخالصة، الساعات العادية، ساعات الغياب), two-line table headers, the main body lines (الأجر الأساسي، الأجر الخام، الأجر الخاضع للضريبة، مساهمة الضمان الاجتماعي، التأمين على فقدان مواطن الشغل، المساهمة الاجتماعية التضامنية), the net in words, and the corrected terms (الرقم الداخلي، وثيقة الهوية، الأعباء الاجتماعية المحمولة على المؤجر). Two points remain: RF.6. |
| Q-DEV-5, 7, 8, 9, 11 | **Applied as answered** | SMIG-of-the-year warning, CSV for checking only, cumuls refreshed only on unpaid slips, "Duplicata" reprint, livre in two bands. |

## 2. Working regimes (user decision 1) — one employee of each regime

Both employees: base 1 000.000, December 2026, 4 overtime hours, run through the API.

| | 48 h | 40 h |
|---|---|---|
| Monthly hours | 208.000 | 173.333 |
| Hourly rate | 1 000 / 208 = **4.807692** | 1 000 / 173.333 = **5.769242** |
| Overtime majoration | 75 % | 25 % (first band) |
| Overtime amount (4 h) | 4 × 4.807692 × 1.75 = **33.654** | 4 × 5.769242 × 1.25 = **28.846** |
| Gross / net | 1 033.654 / 865.170 | 1 028.846 / 861.823 |
| SMIG monthly / hourly (2026) | 554.736 / 2.667 (= 554.736 / 208) | 470.251 / 2.713 (= 470.251 / 173.333) |

All are correct. A 40 h employee at 450.000 triggers both warnings: "inférieur au SMIG du régime 40 h (470,251)"
and "taux horaire 2,596 < 2,713". The regime is frozen on the slip. A 40 h employee with no 2027 SMIG value
raises the checklist warning from 01/01/2027.

**Legal check on the 40 h bands.** Secondary sources agree with the parameters:

* +25 % for hours between 40 and 48;
* +50 % beyond 48;
* a weekly maximum of 60 hours.

One source cites +75 % beyond 48 h. The parameters therefore stay flagged À CONFIRMER, to be checked against the
consolidated Code du travail and the collective agreement.

**Reminder, not a new finding.** Until P2.4 splits overtime by week, typed hours of a 40 h employee all take the
first band (+25 %). If a 40 h employee works **more than 8 overtime hours in one week**, enter the hours above 8
as an amount at +50 %. Otherwise the employee is underpaid. The user guide should say so (RF.4).

## 3. Findings

### RF.1 — IMPORTANT — the CNSS quarterly filing cannot be recorded, so the quarter lock never applies
* **Where:** no route sets `declarations_cnss.statut = 'DEPOSEE'`. The new screen *Paie › Déclaration CNSS*
  (PR #48, `paie.py` `_cnss_declaration`) only views and exports.
  `paie_documents.archive_livres_trimestre` is never called.
* **Why it matters:**
  * The P0.6 lock "a filed CNSS quarter locks the slips of its months" never triggers. Under R1.2, the
    monthly return no longer locks the period.
  * As a result, after the Q4 2026 CNSS return is filed on 15/01/2027, an unpaid December slip can still be
    recalculated. Its gross and CNSS would then differ from what was declared to the CNSS.
  * The livre de paie of a month that still had unpaid slips at the monthly filing is never archived.
* **Correct rule:** on the CNSS declaration screen, add "Marquer déposée" with a filing date, and
  "Annuler le dépôt" for ADMIN/MANAGER with a reason, both audited. Filing then:
  * locks the slips of the quarter (existing `_lock_check`);
  * calls `archive_livres_trimestre(annee, trimestre, date_depot)`;
  * freezes the declaration as filed (store the PDF in `documents_paie`, like the livre).
* **Deadline:** before the Q4 2026 return is filed (**15/01/2027**). This answers Q-DEV-12.

### RF.2 — MINOR — CNSS quarterly declaration: due day hard-coded, job-loss not shown, outdated path
* **Where:** `paie.py` `_cnss_declaration`.
* **What is wrong:**
  * `fin = date(…, 15)` ignores the parameter `cnss_echeance_jour`. This breaks the R0.5 / P0.8 rule that
    no legal figure is written into the code.
  * The employee and employer contributions include the job-loss insurance without showing it. The CNSS
    return and its reconciliation need the 0.5 % + 0.5 % as a separate column.
  * The declared salary is `brut`. It should be `base_cnss`; the two are equal today, but not from Phase 2
    onwards, once there are items not subject to CNSS.
  * The alert text says "Paramètres › Paie". The parameter is now in *Paramètres financiers › Paie & CNSS*.
* **Correct rule:**
  * Due date = `echeances_config(store)["cnss"](annee, trimestre)`.
  * Show the job-loss columns.
  * Declare `base_cnss`.
  * Fix the path in the alert.

### RF.3 — MINOR — the employee's bank is not proposed from an RIB already on file
* **Where:** `frontend-v2/src/features/finance/payroll/EmployesTab.tsx:103-105` (the bank is chosen only
  while the RIB is **typed**), and migration `0037` (the backfill matches the old bank text only).
* **What is wrong:** screenshot p06b. EMP-002 has RIB `0801…`. BIAT has code `08`, so the code is not
  missing. The drop-down stays empty because the RIB was already stored and was not typed again.
* **Correct rule:**
  * When a file opens with `banque_id` empty and a 20-digit RIB, preselect `bankOfRib(rib)` and show
    "Banque déduite du RIB — vérifiez".
  * In the migration, backfill `banque_id` from `left(rib, 2) = banques.code_rib` when exactly one active
    bank has that code.
  * The API warning "RIB d'une autre banque" stays as it is.

### RF.4 — MINOR — user guide (EN and FR) corrections
1. **Two sections are numbered "P4".** The CNSS declaration section added by PR #48 (anchor `<a id="p4">`) is a
   second "P4. Quarterly CNSS declaration". It also links "validate them" to `#p3-run-the-months-payroll`,
   which does not exist (FR: `#p3`, the advances section).
   * Renumber it **P15**.
   * Link to **P5**.
   * Change "Paramétrage › Paramètres › Paie" to **Paramètres financiers › Paie & CNSS**.
   * State that the contributions include the job-loss insurance.
   * After RF.1, add the step "Marquer déposée".
2. **The calculation box in P4 leaves out the job-loss insurance.** Write it as below (FR: same):

   ```
   CNSS employee   = brut × employee CNSS rate + brut × job-loss rate (employee)
   taxable income  = brut − CNSS employee (job-loss included)
   employer cost   = brut + employer CNSS + job-loss (employer) + work accident + TFP + FOPROLOS
   ```
3. **P13 (December 2026).** Add one sentence: "salaries paid in January 2027 are declared in the **January**
   return, due **20/02/2027**; their CNSS stays in the Q4 2026 return due **15/01/2027**, because CNSS
   follows the period." This is right in the application, but a clerk will not guess it.
4. **P4 overtime, 40 h.** Add the reminder from §2: more than 8 overtime hours in a week → enter the excess
   as an amount at +50 % until weekly overtime arrives.
5. **F4 screenshot.** The fictitious 40 h SMIG value (495.000, "Décret (exemple fictif)") is clearly
   labelled. Add under the image: "**Ne saisissez pas cette valeur** : attendez le décret publié".
6. **Checked and correct, no change needed:**
   * P6/P10: tax at the payment date, no override;
   * P12: job-loss shortfall, check the CNSS notices first, nothing posted;
   * P14: locks as fixed by R1.2;
   * the roles table (ADMIN + FINANCE edit parameters);
   * P1: the checklist;
   * F2/F5/F7: the À CONFIRMER notes on banks.

   The French versions say the same as the English ones.

### RF.5 — MINOR — days worked always 26 for the 40 h regime
* **Where:** `payroll/documents.py` `temps()`. It uses `jours_ouvrables_mois` (26) for every regime.
* **What is wrong:** a 40 h employee working Monday to Friday has about **21.67** working days a month
  (5 × 52 / 12). The payslip prints "Jours travaillés 26" next to "Heures normales 173,33".
* **Correct rule:** dated parameter `jours_ouvrables_mois_40`, default 21.67 (À CONFIRMER, or 22 per the
  agreement). Choose the days by the slip's regime; part-time is pro rata.

### RF.6 — MINOR — Arabic: order of the net in words and the term for "Retenue"
* **Where:** `payroll/labels.py` and the drawing in `payroll/documents.py`.
* **What is wrong:**
  * The Arabic net-in-words line reads, from the right: "ألف وثلاثمائة … مليما : الصافي للدفع بلسان القلم".
    The amount comes **before** its label because the colon is placed by left-to-right logic.
  * The "Retenue" column is labelled الحجز. That word means a seizure (garnishment), not a payroll
    deduction.
  * "و" is written with a space ("و سبعة").
* **Correct rule:**
  * Draw "الصافي للدفع بلسان القلم: " + amount as one right-to-left string, so the label is on the right.
  * Use **الاقتطاعات** for "Retenue".
  * Join "و" to the next word ("وسبعة وخمسون").
  * A native Tunisian HR reader should still validate the list.

### RF.7 — MINOR — bank list data (Q-DEV-13), to apply after the user confirms
Some entries can be confirmed from public sources. The full BCT table could not be opened from this environment
(network blocked), so everything stays **À CONFIRMER** until SOFEM's bank or the BCT list confirms it.

| Bank | RIB code (seed → proposed) | BIC (seed → proposed) | Basis |
|---|---|---|---|
| ATB | 01 | ATBKTNTT | Seed agrees with my knowledge and public SWIFT lists |
| BNA | 03 | BNTETNTT | Confirmed by public SWIFT listings (Wise) |
| Attijari Bank | 04 | BSTUTNTT | Confirmed by public SWIFT listings (Wise) |
| Banque de Tunisie | 05 | BTBKTNTT | Seed agrees with my knowledge |
| Amen Bank | 07 | CFCTTNTT | Seed agrees with my knowledge |
| BIAT | 08 | BIATTNTT | Seed agrees with my knowledge |
| STB | 10 | STBKTNTT | Seed agrees with my knowledge |
| UBCI | 11 | UBCITNTT | Seed agrees with my knowledge |
| UIB | 12 | UIBKTNTT | Seed agrees with my knowledge |
| BH Bank | 14 | BHBKTNTT | Seed agrees with my knowledge |
| Citibank | 16 | CITITNTX | Seed agrees with my knowledge |
| La Poste (CCP) | 17 | — | Code 17 agrees; the BIC is not needed for salary transfers |
| BTK | 20 | BTKOTNTT | Seed agrees with my knowledge |
| BTE | 24 | BTEXTNTT | Seed agrees with my knowledge |
| Banque Zitouna | 25 | BZITTNTT | Code 25 and BIC confirmed by public sources |
| **QNB Tunisia** | 23 | — → **BTQITNTT** | BIC from the juristique.org list of Tunisian SWIFT codes |
| **Al Baraka Bank** | — → **32** | — → **BEITTNTT** | BIC confirmed by several SWIFT directories (XE, Wise, Qonto, Remitly); code 32 per a Tunisian RIB-checking guide (Combium) and my knowledge |
| **ABC Tunisie** | — → **28** (to check) | — → **ABCOTNTT** | BIC from juristique.org. For code 28 the sources conflict: one source shows BTS under the direct-debit issuer number 0028; another list gives 77 |
| Wifak Bank | — → 38? | — | One source only: leave empty until the bank confirms |
| TSB 21, BTL 26 | keep | — | My knowledge agrees; BICs not verified |
| BTS, BFPME | — | — | Not verified: leave empty |

These are **À CONFIRMER** suggestions, not certified data. The developer may pre-fill the bold proposals, still
flagged. SOFEM's accountant should confirm them against the RIB of a real account at each bank SOFEM uses.
In practice, the banks of the employees' RIBs are what matter.

## 4. Answers to the developer's questions

| Q | Answer |
|---|---|
| **Q-DEV-12** — no CNSS quarterly filing yet; a month filed with open slips prints its livre live | **Not for long.** It is acceptable until RF.1 is done, which must happen **before 15/01/2027**. The CNSS declaration screen now exists (PR #48), so add "Marquer déposée" there and call `archive_livres_trimestre`. Until then, a livre printed live carries no "arrêté" mention, which is correct. |
| **Q-DEV-13** — bank RIB codes and BICs | See RF.7. Keep everything À CONFIRMER. Add the bold BICs and codes, still flagged. SOFEM confirms each bank against a real RIB and statement, then unticks the flag. Format files per bank once the bank's specification arrives. |
| **Q-DEV-14** — "Je soussigné(e)" | **Add the undated setting `paie_signataire_civilite`** (M. / Mme, optional, sub-section Paie & CNSS, next to `paie_signataire_nom`) and agree the text: "Je soussigné" / "Je soussignée". Keep "(e)" when it is empty. Apply it to the transfer-order signatories if they are ever named in the text. |

## 5. What the user must decide or provide

1. **Bank data (Q-DEV-13):**
   * confirm which banks SOFEM and its employees use;
   * confirm their RIB codes and BICs (bold proposals in RF.7);
   * provide SOFEM's bank's file format for bulk salary transfers.
2. **Regime per employee:** for each employee, confirm 40 h or 48 h, and the company default. Enter the 2027
   40 h SMIG as soon as the decree is published. Do not enter the fictitious value of the guide screenshot.
3. **December 2026 salaries:** choose the payment date.
   * Paid by **31/12/2026**: CSS 0.5 %.
   * Paid in **January 2027**: CSS 1 %, slips recalculated (example: net 1 288.158 → 1 281.757).

   The application handles both correctly. It is a cash and HR decision.
4. **Job-loss insurance 2025–2026 (R0.3, still open):**
   * check the CNSS notices with the accountant;
   * if the shortfall is due, choose between recovering the employee share and SOFEM bearing it.
5. **Signatory's civility** for attestations (Q-DEV-14), and the other checklist items: employer CNSS n° and
   code d'exploitation, collective agreement, signatories, payroll bank account.
6. **Overtime rates of the 40 h regime** (+25 % then +50 %, À CONFIRMER): confirm against the collective
   agreement SOFEM applies.

## 6. Order of work

1. **RF.1** — before 15/01/2027.
2. RF.3 and RF.4 (guide P4/P15 numbering, the formula, the P13 sentence) — next small commit.
3. RF.2, RF.5, RF.6 — with Phase 2.
4. RF.7 — as soon as the user confirms the bank data.
