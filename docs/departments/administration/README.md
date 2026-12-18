# Administration: user guide

[← All departments](../README.md)

**Menu: Administration** (visible to **administrators only**): *Utilisateurs* (users), *Paramétrage* (four tabs: **Paramètres**, **Modèles de facture**, **Import de données**, **Types d'opérations**), *Activité* (audit trail).

**Who:** the **Administrator** (the "Administrateur" role). A Manager can read some settings but cannot change them, and cannot manage accounts.

> Screenshots come from a demo database; the interface is French by default.

## Roles at a glance

| Role | Level | Sees in the menu |
|---|:--:|---|
| **Administrateur** (ADMIN) | 5 | Everything, including Administration |
| **Responsable** (MANAGER) | 4 | Everything except Administration |
| **Chef d'atelier** (CHEF_ATELIER) | 3 | Calendar, Monitoring, work orders, planning, machines, maintenance, operators, delivery, stock, MRP, materials, purchase requests, expenses |
| **Chef magasin** (WAREHOUSE_MANAGER) | 3 | Stock, warehouses, availability, MRP, materials, products, variants, purchasing (requests, RFQ, orders, receipts, invoices, suppliers), delivery, expenses |
| **Chef qualité** (QUALITY_MANAGER) | 3 | Work orders, quality, non-conformities, delivery, reports, analytics |
| **Finance** (FINANCE) | 3 | Sales documents, receivables, supplier payments, treasury, expenses, payroll, employees, accounting, tax, closing, reports, approvals |
| **Superviseur** (SUPERVISOR) | 3 | Calendar, monitoring, work orders, delivery, stock, materials, quality, approvals, expenses |
| **Opérateur** (OPERATOR) | 1 | No menu: only the shop-floor screen ([Shop floor guide](../operator/README.md)) |

Every role also sees the **dashboard** and **My space**.

> **Two locks protect every action.** An **access policy** (one reviewable table: which roles may use each area at all) and the **check on the action itself** (for instance "only a Manager may approve"). A route with no rule is refused, even to an Administrator, so a new feature cannot ship unprotected. The role's menu in the app follows the same table. The exact access of each role to each of the 500+ endpoints is listed in `docs/ACCESS_MATRIX.md`; after an intentional change, run `python scripts/access_matrix.py --update` and review the difference.

---

## 1. Users and accounts

**Where:** *Administration › Utilisateurs.*

![Users: name, login, role, linked operator, password state, MFA, status, last login](images/01-users.png)

The list shows each account's **role**, linked **operator**, whether a **password is set**, **MFA** status, whether it is active, and the **last login** (taken from the audit trail). A banner warns about accounts still using a **trivial or published PIN** (1111, 1234…): change them before going live.

### Create an account

1. Click **Nouvel utilisateur**.
2. **Prénom**, **Nom**, **Rôle**.
3. **Identifiant de connexion**: leave empty to generate it from the first and last name.
4. **Mot de passe**: type one, or click **Générer** for a strong temporary password. The user is asked to **choose their own password at first sign-in**.
5. **Opérateur lié**: link the account to a shop-floor operator when the role is *Opérateur* (so they see only their own operations).
6. **PIN atelier** (optional, 4 digits): only for the old shop-floor terminal when PIN login is enabled. It is never displayed afterwards.
7. **Enregistrer**.

![New user](images/02-new-user.png)

### Edit, deactivate, reset

Click a user.

![Edit an account: change role, reset password, MFA, deactivate](images/03-user-detail.png)

- **Role changes and deactivation apply immediately**: every request re-checks the account (within seconds), so a deactivated person is locked out at once.
- **Nouveau mot de passe** (empty keeps the current one) and **Nouveau PIN** to reset. They are never displayed.
- **Désactiver le compte** / **Réactiver le compte**: the person can no longer sign in. Prefer deactivating to deleting, so history keeps its authors.
- **Safeguards:** you cannot deactivate **your own** account, and the **last active administrator** cannot be demoted or deactivated, so nobody can lock the system out. A second administrator can be created at any time.

### Passwords

Minimum **8 characters** (up to 128), not a common password, not the username. Sign-in attempts are **rate-limited** after repeated failures (the counter is shared by all servers).

### Two-factor authentication (MFA)

In the account panel, **Activer le MFA**: SOFEM shows a **secret key** to enter in an authenticator app, and **backup codes**. They are shown **once**: copy them before closing the panel. **Désactiver le MFA** removes it (after a confirmation).

To **require** MFA for some roles (for example Administrator and Finance), set the server variable `MFA_REQUIRED_ROLES=ADMIN,FINANCE`. Do this only **after** those accounts have set MFA up.

### Single sign-on (optional)

If an OIDC identity provider is configured on the server, a sign-in button for SSO is offered on the login page.

---

## 2. Company settings

**Where:** *Administration › Paramétrage › Paramètres.*

![Settings: company information](images/04-settings.png)

Change values and click **Enregistrer** (or **Annuler**). Every change is validated and **audited**. An invoice preview shows the effect of the editing that is not yet saved.

![Further down: taxes and withholdings, TEJ, finance](images/05-settings-scrolled.png)

| Group | Examples |
|---|---|
| **Informations société** | Name, address, city, phone, e-mail, website, **matricule fiscal** (used on every PDF and e-invoice), trade register |
| **Taxes et retenues** | VAT rate, VAT fallback rate, FODEC %, stamp duty, customer and supplier withholding rates and thresholds, VAT withholding by public bodies, TCL |
| **Finance** | Default supplier payment terms, cash limit for supplier payments, expense approval threshold |
| **Paie** | CNSS rates, work accident, TFP, FOPROLOS, IRPP computation and deductions |
| **TEJ** | Declarant category and operation codes for the withholding file |
| **Documents** | Invoice title, language (FR or FR + Arabic), columns, payment terms, bank details, signature box, El Fatoora QR code, PDF colours, logo |
| **Numérotation** | Number formats: `OF-{YYYY}-{NNN}`, `BC-…`, `BL-…`, `DA-…`, `FA-…` |
| **Planification** | Workday start / end, break length, working days, shifts, daily capacity |
| **Alertes** | Days before a work order's due date, automatic stock alerts, escalate to *Urgent* after N days late |
| **Workflow** | Create the BL with the OF, deduct stock at production start, allow negative stock, require a conforming quality control, create the control automatically |
| **Accès** | Auto-approve purchase requests below an amount; role required to approve a DA / cancel an OF; PIN minimum length |
| **Système** | Maintenance mode (blocks users while you work), maximum upload size, session timeout |

The **logo** printed on documents can be replaced (PNG or JPEG, 512 KB at most) or reset to the original.

**Approval ceilings** (the maximum amount a role may validate on its own: purchase requests, purchase orders, invoices, instalment plans, customer payments) are set per role in the administration settings. They are described in the [Finance guide](../finance/06-roles-controls-troubleshooting.md#approvals-documents-above-a-roles-ceiling).

---

## 3. Invoice templates (modèles de facture)

**Where:** *Paramétrage › Modèles de facture.* Lets different customers receive differently presented invoices.

![Templates list](images/06-invoice-templates.png)

1. **Nouveau modèle**, give it a **name**; tick **Modèle par défaut (clients sans modèle)** for the one used when a customer has none.
2. Choose the **presentation**: colours, title, signature label, page footer, column widths, language, logo.
3. Arrange the **layout** as blocks (the designer starts from the standard layout; the layout must contain the lines table; **Repartir du standard** resets it). **Aperçu** and **Aperçu sur plusieurs pages** render a sample invoice with your template without saving anything.
4. **Enregistrer**. Then, on each customer's sheet, choose the template to use ([Sales guide](../sales/README.md#1-customers)).

![New template](images/07-new-template.png)

---

## 4. Data import (import de données)

**Where:** *Paramétrage › Import de données.* To start with your existing data instead of typing it all again: **customers**, **suppliers**, **stock items** (with their **opening stock**) and catalogue **products**, from an **Excel (.xlsx)** or **CSV** file.

| Import | Who can use it |
|---|---|
| Customers | Administrator, Manager, Finance |
| Suppliers | Administrator, Manager, Warehouse manager |
| Stock items | Administrator, Manager, Warehouse manager |
| Products | Administrator, Manager |

The page is also in the Finance menu (customers) and the Warehouse manager's menu (suppliers, stock items); each role sees only the imports open to it.

1. **What do you want to import?** Pick the kind of records.
2. **Prepare the file.** **Download the Excel template** gives a file with the right columns and a sample row; **See the columns** lists each column, whether it is required and the expected format. You can also send your own file: the usual headings (*Raison sociale*, *MF*, *Tél*, *Désignation*, *Qté*…) are recognised; unknown columns are ignored and reported. A CSV may use commas or semicolons. **At most 5 MB and 5,000 rows** per file: split larger ones.
3. **Check the file.** Nothing is saved yet. Each row gets an outcome: **Will be created**, **Already there, skipped** (same tax ID or same name for a customer, same code or same description for a stock item…) or **To fix** with the reason (empty required field, invalid tax ID, duplicate inside the file…). Tick *Show only rows to fix or skipped* to find them quickly.
4. **Import *n* row(s).** Only the "Will be created" rows are saved, each as if it had been entered in its own form (same checks, automatic numbering, e.g. `MAT-…` for a stock item without a code). A row that fails does not stop the others. The result lists the records created, skipped and in error.

> **Existing records are never overwritten.** To correct an existing record, edit it in its own screen. To re-import after a fix, simply send the same file again: rows already created will show as "already there". Each import is recorded in the **Activity log** (action *IMPORT*, with the file name and counts).

**Go-live tip:** import in this order: suppliers, stock items (with the quantity on hand on go-live day), products, then customers. Try a few rows first, check the result in the relevant screen, then import the rest.

---

## 5. Operation types (types d'opérations)

**Where:** *Paramétrage › Types d'opérations.* The **catalogue of operations** offered when building a work order's routing.

![Operation types: order, name, description, status](images/08-operation-types.png)

Examples: Programmation, Usinage, Découpe, Assemblage, Soudage, Peinture, Contrôle, Emballage, Transport, Maintenance.

1. **Nouvelle opération**: **Nom**, **Description**, **Ordre** (position in the list).
2. **Enregistrer**. An operation can be deactivated without breaking old orders.

![New operation type](images/09-new-operation-type.png)

---

## 6. Activity log (audit trail)

**Where:** *Administration › Activité.*

![Audit trail: date, user, action, entity, details](images/10-activity-log.png)

Every important action is recorded (ISO 9001): **who**, **when**, **what** (document and number), **where** (address), the **old and new values** and a **reason** when one is required. Filter by period (24 hours…), user and action; **Charger plus d'entrées** loads older lines.

Each document also keeps its own history (for example the invoice's "Historique" or a non-conformity's timeline). The audit can be switched off only by changing the *Tracer toutes les actions* setting, which should stay on.

---

## 7. Platform operations (server side)

These are not screens, but the administrator of the server should know them. Details are in the repository `README.md`.

| Topic | What to know |
|---|---|
| **Required variables** | `DATABASE_URL` (PostgreSQL) and `SECRET_KEY` (token signing): the app refuses to start without them |
| **Business time zone** | `TZ` / `APP_TIMEZONE`, default `Africa/Tunis` (dates, document numbers, year change) |
| **Backups** | A **nightly encrypted backup** runs from GitHub Actions: it dumps the database, proves the dump restores, encrypts it and keeps 30 days (repository secrets `BACKUP_DATABASE_URL`, `BACKUP_PASSPHRASE`). An Administrator can also download a backup from the app |
| **Own server** | `deploy/` (Docker Compose: PostgreSQL 17, the app, automatic HTTPS, nightly backups). See `deploy/LINUX_SERVER.md` |
| **Monitoring** | Point an uptime monitor at `/api/health`: it answers **503** when the database is unreachable |
| **Errors** | `SENTRY_DSN` (optional) sends server errors with stack traces |
| **API docs** | `/docs` is hidden when `API_ENV=production`; `API_DOCS=1` shows it |
| **Documents' links** | `ALLOW_QUERY_TOKEN=1` (default) allows `?token=` in document URLs for PDF links; set `0` once clients use the Authorization header |
| **Database changes** | The schema is built only by `backend/migrate.py` (numbered migrations, applied once, at start-up) |

## Quick reference

| Action | Admin | Manager |
|---|:--:|:--:|
| Create, edit, deactivate users; MFA; reset passwords | ✔ | |
| Change settings, templates, operation types | ✔ | |
| Read the audit trail | ✔ | read some entity histories |
| Company logo | ✔ | |
| Set approval ceilings | ✔ | |
| Close and reopen months, lock periods | ✔ | close only |
| Download a backup | ✔ | |

## Common messages

| Message | Cause | What to do |
|---|---|---|
| A refusal (400) when deactivating or demoting an administrator | Safeguard: your own account, or the last active administrator | Create or use a second administrator first |
| Account created but cannot sign in | Account inactive, or password not meeting the rules | Reactivate it; use **Générer** |
| Operator sees "Votre compte n'est pas rattaché à un opérateur" | Account not linked to an operator | Choose **Opérateur lié** on the account |
| E-invoice documents blocked | Company tax id invalid | Correct **Matricule fiscal** in *Informations société* |

[← All departments](../README.md)
