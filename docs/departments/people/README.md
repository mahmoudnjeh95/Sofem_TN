# People department: user guide

[← All departments](../README.md)

**Menu: Personnel**: one entry, **Employés**, with two tabs: **Employés** (the payroll identity of each person) and **Opérateurs** (shop-floor workers). Payroll itself (advances, monthly slips) is in **Finance › Charges & paie** and is described in the [Finance guide](../finance/04-expenses-payroll.md).

**Who:** **Finance** and **Manager** manage employees and payroll. The **Manager** and the **Workshop chief** manage operators. The **Manager** gives an operator a login account. Administrators can do everything.

> Screenshots come from a demo database; the interface is French by default.

## Employee or operator?

| | **Employé** | **Opérateur** |
|---|---|---|
| Purpose | Pay: salary, CIN, CNSS, bank details | Work: assigned to operations on machines, sees the shop-floor screen |
| Who has one | Everybody who is paid | People who work on production |
| Linked | An employee **may be linked** to an operator | An operator may have a login account |
| Used by | Payroll, advances, accounting | Work orders, planning, maintenance, quality, attendance |

The two records are kept apart on purpose: salaries stay in Finance, never on the shop-floor side. **Operators never see prices or customers.**

---

## 1. Employees

**Where:** *Personnel › Employés › Employés.*

![Employees: matricule, name, job, base salary, payment mode, advances in progress](images/01-employees.png)

### Add an employee

1. **Nouvel employé**.
2. **Matricule** (generated if empty), **Nom**, **Prénom**, **Poste** (job title).
3. **CIN** (national id) and **N° CNSS**.
4. **Date d'embauche** (hiring date): a person hired during a month is paid **pro rata** for that month.
5. **Salaire de base** (TND).
6. **Mode de paiement** (transfer, cash, cheque), **Banque** (a drop-down of the managed bank list) and **RIB**: typing the RIB selects the bank from its first two digits, and a warning shows when they disagree.
7. **Régime horaire** (working-hours regime: company default, 48 h, 40 h or part-time).
8. **Situation familiale**: head of family, dependent parents and one line per child; they change the income-tax (IRPP) computation.
9. **Opérateur lié**: link the employee to a shop-floor operator, if they are one.
10. **Actif**. **Enregistrer**.

The full file (identity document, contract, category, cost centre, exit) is described in the Finance guide, [P2](../finance/04-expenses-payroll.md#p2-the-employee-file). 🔒 Creating or changing an employee is for a Manager or Admin.

![New employee](images/02-new-employee.png)

### Import from operators

**Importer depuis les opérateurs** creates one employee for each **active operator who has none yet**. The salary is left to fill in ("renseignez leur salaire de base"). Do this once at the start, then check each salary.

> Each active employee needs a **base salary** before the first payroll; otherwise the month's close warns about missing slips ([Finance guide](../finance/05-accounting-tax-closing.md#a6-close-the-month)).

The list also shows each employee's **advances in progress**.

---

## 2. Operators

**Where:** *Personnel › Employés › Opérateurs* (also reachable from *Production*).

![Operators: name, specialty, role, phone, rate, status](images/03-operators.png)

### Add an operator

1. **Nouvel opérateur**: **Nom**, **Prénom**, **Spécialité** (welder, bender, painter…), **Rôle**, phone, e-mail.
2. **Type de taux**: *Horaire* (hourly) or *À la pièce* (per piece), and the **rate**. The rate feeds the **labour cost** of work orders.
3. **Statut**: **Actif**, **Inactif**, **Congé** (leave) or **Retraité** (retired). Only active operators can be assigned.
4. **Enregistrer**.

Click an operator to edit it: the drawer also shows the **operations assigned** to them and their **login account**.

![An operator: sheet, operations assigned, user account](images/04-operator-detail.png)

### Give an operator a login

🔒 **Manager only.** In the operator's drawer, create the **user account** (role *Opérateur*). Without choosing a PIN yourself, the server generates one (only an Administrator may choose it). The default **identifier** is the initial plus the last name in Latin letters. The account is **linked** to the operator, so the person sees **only their own operations** on the shop-floor screen ([Shop floor guide](../operator/README.md)). **Désactiver** removes the access.

---

## 3. Attendance (shifts)

When a person signs in, SOFEM records the **start of their shift** (first sign-in of the day, once). While they work, the screen sends a regular **heartbeat**, so SOFEM knows they are still there. **Terminer mon shift** on the shop-floor screen ends the shift.

The **Workshop chief** and **Manager** read **attendance for a given day** and **discipline figures** (punctuality, attendance rate, average hours) over the last 30 days. Each person reads their own history.

---

## 4. Payroll in short

The month's cycle is in the Finance guide: **prepare the month** (one draft slip per active employee) → **edit** overtime, bonuses, allowances, absences → **validate** (Manager) → **pay**. Salary advances are paid at once and deducted automatically from the next slips. IRPP, CSS and CNSS are computed automatically from the dated rates and scales in **Paramètres financiers** (Financial parameters). The employee file (contract, children, working-hours regime 40 h / 48 h, bank and RIB) is described in [P2](../finance/04-expenses-payroll.md#p2-the-employee-file).

[Open the Finance payroll guide](../finance/04-expenses-payroll.md#payroll-paie)

---

## Quick reference

| Action | Finance | Manager | Workshop chief |
|---|:--:|:--:|:--:|
| Employee records, payroll | ✔ | ✔ | |
| Import employees from operators | ✔ | ✔ | |
| Create / edit an operator | | ✔ | ✔ |
| Give an operator a login | | ✔ | |
| Read attendance | | ✔ | ✔ |

[← All departments](../README.md)
