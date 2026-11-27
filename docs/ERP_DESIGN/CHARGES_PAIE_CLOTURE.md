# Charges, paie et clôture mensuelle

Step 5 (last) of bringing the Seafood distribution finance features into SOFEM. Steps 1–4:
`VENTES_DEPUIS_STOCK.md`, `CLIENTS_FINANCE.md`, `ACHATS_FINANCE.md`, `TRESORERIE.md`. Overview: `FINANCE_INDEX.md`.

## Charges (Finance › Charges)

| What | Rule | API |
|---|---|---|
| Categories | Seeded for a metal workshop (STEG, SONEDE, gas/oxygen/argon, fuel, machine maintenance, sub-contracting: galvanising/painting/cutting, transport, EPI, rent, insurance, fees, taxes…), each with an accounting code and "TVA déductible". | `GET/POST /api/charges/categories` |
| Expense (DEP-) | HT, VAT rate, timbre, supplier, document number, receipt (photo/PDF ≤ 5 MB), link to an **OF** (job costs) or a **machine** (maintenance), due date. | `POST /api/charges`, `GET /api/charges?mois=&statut=&of_id=`, `GET /api/charges/{id}/justificatif` |
| Approval | Up to `seuil_approbation_charge` TTC (default 500, Paramètres › Finance), or entered by a manager: approved at once; above: **À approuver** until a manager approves/refuses (with a reason). Draft possible. | `POST /api/charges/{id}/soumettre`, `…/decision` |
| Payment | Only an approved expense is paid: cash (cash box), transfer or cheque (bank), at entry or later. Feeds the treasury ledger. | `POST /api/charges/{id}/payer` |
| Cancel | Managers, with a reason; a paid expense is reversed in the treasury. | `POST /api/charges/{id}/annuler` |
| Recurring | Rent, internet, leasing…: generated once per month as approved expenses due on their day; shown in the payment schedule. | `GET /api/charges/recurrentes/liste`, `POST /api/charges/recurrentes`, `POST /api/charges/recurrentes/generer` |
| By category | Monthly totals. | `GET /api/charges/par-categorie` |

Deductible VAT of approved/paid expenses whose category allows it goes into the VAT return (detail rows "charge").

## Paie (Finance › Paie)

- **Employés**: matricule, CIN, CNSS, hiring date, base salary, payment mode, RIB; "Créer depuis les opérateurs" makes one
  employee per shop-floor operator (salary to fill in).
- **Avances** (AVS-): paid at once (cash box or bank → treasury); deducted on the next pay slips, oldest first; a partly
  deducted advance keeps its rest for the next month.
- **Salaires du mois**: "Préparer le mois" = one draft slip per active employee, advances in progress deducted.
  Editable draft: base, overtime, bonuses, allowances, absences, IRPP, other deductions, advance deducted.
  ```
  brut = base + heures sup + primes + indemnités − absences
  CNSS salarié = brut × taux_cnss_salarie %         (Paramètres › Paie, default 9.18)
  net = brut − CNSS − IRPP − autres retenues − avances
  CNSS patronale = brut × taux_cnss_patronal %      (default 16.57; employer cost)
  ```
  **Valider** (managers) locks the slips and records the advance deductions; **Payer** (selection, each employee's mode or
  one mode/account) feeds the treasury; **Annuler** (managers) reverses a paid slip and makes its advances due again;
  payslip PDF.
- **To confirm with the accountant**: CNSS rates, and the IRPP/CSS scale (typed per slip for now, not computed).

## Clôture mensuelle (Finance › Clôture mensuelle)

For each month: management result (sales − credit notes − purchases incl. receptions not invoiced − supplier credit notes
− charges − gross salaries − employer CNSS), margin of stock sales, VAT of the month, treasury per account at month end,
customer/supplier balances; **blocking checks** (draft invoices, expenses not approved, slips not validated, active
employees without a slip) and **warnings** (delivered BLs not invoiced, unreconciled bank movements, cash box without a
cash count, overdue supplier invoices).

- **Clôturer** (managers; an ADMIN can force despite blocking checks, traced): figures stored, the period lock moves to the
  month's last day — nothing dated in the month can be entered any more.
- **Rouvrir** (ADMIN, reason, only the last closed month): the lock goes back to the previous closed month.
- CSV export of the figures (stored ones for a closed month).
- The result excludes stock variation and depreciation: it is a management figure to compare with the accounting result.

API: `GET /api/cloture`, `GET /api/cloture/{AAAA-MM}`, `POST /api/cloture/{AAAA-MM}`, `POST /api/cloture/{AAAA-MM}/rouvrir`,
`GET /api/cloture/{AAAA-MM}/export.csv`.

## Roles

Expenses: entered by ADMIN, MANAGER, FINANCE, SUPERVISOR, CHEF_ATELIER, WAREHOUSE_MANAGER; approved/cancelled by
ADMIN/MANAGER; paid by ADMIN/MANAGER/FINANCE. Payroll: ADMIN/MANAGER/FINANCE only (validation and cancellation:
ADMIN/MANAGER). Closing: ADMIN/MANAGER; reopening: ADMIN.
