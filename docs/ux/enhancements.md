# SOFEM MES: making daily work easier

Workflow review of `frontend-v2/src` (with `backend/` where needed). Visual style and accessibility are out of scope (`ui-ux-expert`).
Paths are relative to `frontend-v2/src` unless they start with `backend/`. Effort: S = about a day or less, M = a few days, L = a week or more.
Findings come from reading the code; the app was not run.

## Status (branch `claude/exciting-thompson-6l011a`)

The suggestions below have been built, or were already in the app (5.1, 6.1, 10.2). These are built only in part:

| # | Built | Not built |
|---|---|---|
| 2.1 | Late work orders, draft invoices, sent quotes, top debtors and low-stock lines open filtered or on the record | A filter for the other dashboard lines |
| 4.3 | Search box, chosen operators on top, specialty shown; assignments are kept | Ordering by matching specialty, marking busy operators |
| 5.4 | Approve several requests; one request for quotes with all lines | Grouping by supplier |
| 7.2 | Ready letter per level, sent by e-mail and recorded | Printing the letter; batch reminders and filters on the list |
| 7.4 | A reminder when the month's charges are not generated | Automatic generation (left to a person on purpose) |
| 8.1 | After adding an operator: create the login and a pre-filled employee record | A single assistant for all three |
| 8.2 | Attendance by day, absentees, fixing a forgotten end of shift | Feeding the totals into payroll; the chef d'atelier has no access (server rule) |
| 9.2 | Choosing the operator fills the name | A PIN-only account from the Users page (the Operators page already creates one) |
| 10.4 | Drawing number, instructions and materials on the job card | The printable work sheet |
| 10.5 | Rejected parts noted on the operation, non-conformity pre-filled | A separate quantity field in the database |

## Top 10 (high benefit, low effort)

| # | Suggestion | Why first | Effort |
|---|---|---|---|
| 1 | [5.1] Save supplier quotes before ordering | Orders can be placed at prices that differ from the screen | S |
| 2 | [4.3] Keep all operators of an operation when editing a work order (searchable multi-select) | Editing silently drops assigned operators | S |
| 3 | [6.1] One Save for a product and its bill of materials | Component rows are lost on Save | S |
| 4 | [10.2] Handle running operations at end of shift | Times and costs keep counting overnight | S |
| 5 | [5.2] Next-step buttons: receipt → invoice → payment | Supplier chosen again at every step | S |
| 6 | [10.1] Sort the operator's next job first | Every operator, every day | S |
| 7 | [4.2] Quality check straight from the work order | Finished orders wait; data retyped | S |
| 8 | [7.1] Auto-allocate payments in Collections | Daily typing; the logic already exists | S |
| 9 | [5.3] E-mail the purchase order from the app | Server side already exists | S |
| 10 | [3.1] New quote, order or delivery note from the customer page | Daily sales path | S |

## 1. Login, shell and navigation

**Who:** every office role; operators for sign-in. **Frequent tasks:** sign in, go to a page, find a document or customer, start a new document.

Already good: remembered username with focus on the password, return to the page after an expired session, Ctrl+K search with recents, favourites, menu badges.

### 1.1 Warn before the inactivity sign-out, and come back to the same page (S)
- **User:** everyone on a shared or interrupted desk.
- **Pain:** the idle timer signs out with no warning (`auth/idleLogout.ts:20`, `auth/AuthProvider.tsx:29`). It uses `signOut`, which does not store the return page; only the expired-token path does (`lib/api.ts:76`). Work on forms that edit a saved record is not autosaved.
- **Change:** a one-minute countdown with "Stay signed in"; on idle sign-out set `sofem-return-to` as `expire()` does.
- **Benefit:** no lost edits, no re-navigating after a phone call.

### 1.2 Create actions in Ctrl+K (S)
- **User:** sales, purchasing, production.
- **Pain:** the palette lists pages and records only (`app/CommandPalette.tsx:17`). "New quote" means going to the list first; `N` works on only 8 lists (`app/useShortcuts.ts:11`).
- **Change:** an "Actions" group (New quote, order, delivery note, invoice, work order, purchase order, customer) filtered by role.
- **Benefit:** any new document in two keystrokes from anywhere.

### 1.3 Search the rest of the documents (M)
- **User:** warehouse and purchasing most of all.
- **Pain:** global search covers quotes, orders, invoices, customers and work orders only (`app/useRecordSearch.ts:19`). Delivery notes, purchase orders, receipts, supplier invoices, suppliers, products and materials cannot be found.
- **Change:** add those kinds, preferably through one backend search endpoint.
- **Benefit:** a number read over the phone opens its document directly, for every role.

### 1.4 Notification bell in the top bar (M)
- **User:** managers, chef d'atelier, warehouse.
- **Pain:** alerts from `/api/notifications` appear only on My Space (`features/pilotage/my-space/MySpacePage.tsx:59`); the top bar has search and the user menu only (`app/Topbar.tsx:30`).
- **Change:** a bell with the unread count and the same links as `notifLink`.
- **Benefit:** late orders and stock-outs are seen while working elsewhere.

## 2. Home (dashboard, my day, insights)

**Who:** managers, finance, production leads. **Frequent tasks:** see what needs doing, approve requests, follow the workshop, check alerts and figures.

Already good: a role-aware "To do" card, live refresh, start/finish operations from the monitor.

### 2.1 "To do" lines open the list already filtered (M)
- **User:** everyone with a dashboard.
- **Pain:** "3 late work orders" opens the full work-order list, and the same for draft invoices, expiring quotes and low stock (`features/pilotage/dashboard/DashboardPage.tsx:99-106`). The user filters again by hand. Low-stock and top-debtor rows link to a list, not to the item (`:234`, `:306`), although Receivables already accepts `?client=`.
- **Change:** let lists read a filter from the URL (`?filtre=retard`, `?statut=BROUILLON`) with a removable chip; pass the client id from top debtors.
- **Benefit:** one click from problem to rows. The top-debtor part alone is S.

### 2.2 Make alerts actionable (S)
- **User:** purchasing, chef d'atelier.
- **Pain:** the server sends an action and a link per alert (`features/pilotage/analytics/AlertsTab.tsx:7`, `backend/routes/analytics.py:1329`), but the table shows neither (`AlertsTab.tsx:15`). The stock forecast has days left and no way to order (`:21`).
- **Change:** an action button per alert, mapping the server's keys to routes; "Create purchase request" on forecast rows, material prefilled.
- **Benefit:** the alert becomes the start of the task.

### 2.3 Approve from the list, several at once (M)
- **User:** admin, manager, supervisor.
- **Pain:** each request takes row click, drawer, Approve, confirm (`features/pilotage/approvals/ApprovalsPage.tsx:59`, `:99`).
- **Change:** checkboxes with "Approve selected (n)" and a single confirmation showing the total amount; keep the drawer for rejection reasons.
- **Benefit:** ten approvals go from about 30 clicks to 12.

### 2.4 Monitor alerts that lead somewhere (S)
- **User:** chef d'atelier.
- **Pain:** late-order and broken-machine alerts are plain text (`features/pilotage/monitor/MonitorPage.tsx:119-120`).
- **Change:** link each to the work order or to maintenance with the machine preselected.
- **Benefit:** no searching for the number just read.

### 2.5 Period choice on reports (M)
- **User:** manager, finance.
- **Pain:** three fixed reports with "no parameters" and a separate Generate click (`features/pilotage/reports/ReportsPage.tsx:14`, `:60-63`).
- **Change:** run on selection; add from/to dates on production and operator reports.
- **Benefit:** month-end figures without exporting and filtering in Excel.

## 3. Sales

**Who:** sales, managers, finance. **Frequent tasks:** make and send a quote, turn it into an order, deliver, invoice, look up a customer.

Already good: autofill and engine pricing, draft autosave, duplicate quote, convert to order, "Deliver and invoice", bulk actions, document flow bar.

### 3.1 Start a document from the customer page (S)
- **User:** sales.
- **Pain:** the customer page offers only Edit (`features/clients/ClientDetailPage.tsx:93`). A new quote means leaving, opening Quotes and searching the same customer again; the form reads only `?from=` (`features/devis/DevisFormPage.tsx:66`).
- **Change:** "New quote / order / delivery note" buttons passing `?client=`.
- **Benefit:** about 4 steps and one repeated search saved each time.

### 3.2 A customer row should open the customer (S)
- **User:** sales, finance.
- **Pain:** clicking a row opens the edit form (`features/clients/ClientsPage.tsx:54`). History and balance are reached only through the small code link (`:24`).
- **Change:** row click opens the detail page; keep Edit there (or an edit icon on the row).
- **Benefit:** the common task (look up) is the easy one, with fewer accidental edits.

### 3.3 Send by e-mail from the document (M)
- **User:** sales, finance.
- **Pain:** documents can only be previewed or downloaded (`features/devis/DevisDetailPage.tsx:95`, `features/factures/FactureDetailPage.tsx:71`); then the user opens a mail client, attaches, types the address, and clicks "Mark sent" (`DevisDetailPage.tsx:79`). The server already e-mails delivery notes (`backend/routes/bl.py:480`) and purchase orders (`backend/routes/achats/bc.py:418`), and no v2 screen calls them.
- **Change:** an "Send by e-mail" button with the customer's address and a default text prefilled. Start with the two existing endpoints (S), then add quote, order and invoice; mark a quote sent on success. Needs SMTP configured.
- **Benefit:** one dialog instead of download, attach and status change.

### 3.4 "Accepted, create the order" in one step (S)
- **User:** sales.
- **Pain:** on a sent quote the user clicks "Mark accepted", then "Convert", then confirms (`features/devis/DevisDetailPage.tsx:84`, `:88`).
- **Change:** a second button on sent quotes, "Accept and create order", opening the same confirmation panel.
- **Benefit:** removes a step from every won quote.

### 3.5 Choosing an order on a new delivery note fills its lines (M)
- **User:** warehouse, sales.
- **Pain:** on the delivery-note form, picking an order only links it; lines start empty and are retyped (`features/bl/BLFormPage.tsx:38`, `:87`; `features/bl/blRules.ts` has no rule for `commande_id`). The prefilled route exists only as a button on the order page.
- **Change:** load what is left to deliver when an order is chosen, keeping the line link.
- **Benefit:** no retyping, and the order's remaining quantity stays correct.

### 3.6 Edit or copy a pricing condition (S)
- **User:** sales manager.
- **Pain:** an existing condition can only be read or deleted (`features/pricing/PricingPage.tsx:121-122`), so a price or date change means delete and retype all fields.
- **Change:** "Duplicate and change" that opens the new form prefilled, and offers to remove the old one.
- **Benefit:** yearly price updates take a fraction of the time.

## 4. Production

**Who:** chef d'atelier, supervisor, quality manager, managers. **Frequent tasks:** create a work order, assign and follow operations, plan machines, control quality, maintain machines.

Already good: materials prefilled from the product's bill of materials and scaled with quantity, "Launch production" from a sales order, duplicate, inline start/finish with measured minutes, automatic completion when every operation is done, shortage table with purchase requests.

**Defect seen on the way (please fix first):** editing a work order keeps only the first operator of each operation. The form loads `operateurs?.[0]` (`features/production/OFFormPage.tsx:49`) and saves a list of one (`:125`), while the server deletes and recreates all operations (`backend/routes/of/of.py:1227`). Operators added from the detail page are lost on the next edit.

### 4.1 Prefill operations from the last work order of the same product (M)
- **User:** chef d'atelier.
- **Pain:** materials fill in, operations do not: a new order starts with one empty row and each step, machine and operator is chosen again (`features/production/OFFormPage.tsx:51`, `:103`). No routing per product was found in the backend.
- **Change:** on picking a product, copy the operations and machines of its latest work order, editable; later, a saved routing on the product sheet.
- **Benefit:** a repeat product is product, quantity, date, save.

### 4.2 Quality check straight from the work order (S)
- **User:** quality manager, chef d'atelier.
- **Pain:** the page offers "Report non-conformity" but no quality check (`features/production/OFDetailPage.tsx:102`). When a check is required the order waits in progress (`backend/routes/of/operations.py:360`), and the user must open Quality, search the order again and type the quantity (`features/production/QualityPage.tsx:29`, `:110`).
- **Change:** "Add quality check" button and, when all operations are done, a banner "Waiting for quality check". Prefill order, type Final and checked quantity.
- **Benefit:** orders close sooner, fewer quantity typos.

### 4.3 Operator picker that suits a real crew (S)
- **User:** chef d'atelier.
- **Pain:** assigning shows every operator as a checkbox (`features/production/OFDetailPage.tsx:290`, `:301`); the edit form allows only one.
- **Change:** searchable multi-select, operators of the matching specialty first, busy ones marked; same control in the form.
- **Benefit:** faster assignment, and it removes the data loss above.

### 4.4 Plan by clicking the timeline (M)
- **User:** chef d'atelier, supervisor.
- **Pain:** every slot starts from an empty drawer via "New" (`features/production/PlanningPage.tsx:81`); clicking a free space on a machine row does nothing (`:135`). Orders with no slot are not listed.
- **Change:** click a day on a machine row to create a slot with machine and start filled; a "not yet planned" list beside the timeline to pick from.
- **Benefit:** planning becomes point and choose, and nothing is forgotten.

### 4.5 "Create maintenance order" where the need shows (S)
- **User:** chef d'atelier.
- **Pain:** overdue machine hours show as a banner or badge (`features/production/MaintenancePage.tsx:106`, `features/production/MachinesPage.tsx:103`), then the user creates the order from blank and picks the machine again (`MaintenancePage.tsx:72`).
- **Change:** a button on the machine and the banner that opens the form with machine, type Preventive and title filled.
- **Benefit:** preventive work gets booked when it is noticed.

### 4.6 Approve several draft work orders at once (S)
- **User:** manager, chef d'atelier.
- **Pain:** orders launched from a sales order are approved one page at a time (`features/production/OFDetailPage.tsx:91`, `:98`; the list has no selection, `features/production/OFListPage.tsx`).
- **Change:** row checkboxes with "Approve (n)", reusing `useRowSelection`, reporting shortages per order.
- **Benefit:** a morning's launch in one action.

## 5. Purchasing

**Who:** purchasing / warehouse manager, chef d'atelier (requests), accountant (supplier invoices, payments). **Frequent tasks:** turn needs into requests and orders, compare quotes, receive goods, invoice and pay suppliers.

Already good: replenishment plan with ticked suggestions and linked supplier, "Ask for prices" from a request, best price highlighted, draft receipt created when an order is sent, pre-filled reception prices, invoice built from receipts, payment auto-allocated to the oldest invoices with withholding.

**Defect seen on the way:** on a price comparison, "Order" sends only the chosen suppliers (`features/achats/RFQDetailPage.tsx:92`); the server takes prices from the saved offers (`backend/routes/demandes_prix.py:222`). Prices typed but not saved with "Save offer X" are ignored, or replaced by the older saved ones.

### 5.1 One save for quotes, and save before ordering (S)
- **User:** purchasing manager.
- **Pain:** one "Save offer" button per supplier (`features/achats/RFQDetailPage.tsx:85`, `:140`), and the defect above.
- **Change:** "Order" first saves every changed column; add "Save all offers".
- **Benefit:** orders always carry the prices on screen; fewer clicks.

### 5.2 Next step on each purchase document (S)
- **User:** warehouse manager, accountant.
- **Pain:** after confirming a receipt there is only a success message (`features/achats/BRDetailPage.tsx:85`). The invoice form starts with no supplier (`features/achats/FAFormPage.tsx:25`). An unpaid invoice shows a text hint instead of a button (`features/achats/FADetailPage.tsx:56`) and the payment drawer opens blank (`features/achats/SupplierPaymentsPage.tsx:93`).
- **Change:** "Invoice this receipt" (supplier and receipt selected) and "Pay this invoice" (supplier and balance filled).
- **Benefit:** receive, invoice, pay without picking the supplier three times.

### 5.3 E-mail the purchase order when marking it sent (S)
- **User:** purchasing manager.
- **Pain:** "Send" only changes the status (`features/achats/BCDetailPage.tsx:40`); the PDF is downloaded and mailed by hand although the endpoint exists (`backend/routes/achats/bc.py:418`).
- **Change:** "Send by e-mail" with the supplier's address and PDF, then mark as sent; keep "Mark as sent" for phone or hand delivery.
- **Benefit:** one step, and the order history shows what was sent.

### 5.4 Act on several purchase requests together (M)
- **User:** purchasing manager.
- **Pain:** each request is opened and approved alone (`features/achats/PurchaseRequestsPage.tsx:92`, `:130`), and "Ask for prices" carries a single line (`:157`). A replenishment run creates many at once.
- **Change:** selection with "Approve" and "Ask for prices" (all lines in one request for quotes), grouped by supplier.
- **Benefit:** one quote request per supplier instead of one per material.

## 6. Stock

**Who:** warehouse manager and storekeeper, chef d'atelier, sales (availability). **Frequent tasks:** check stock and shortages, record movements and counts, keep materials and products up to date, reorder.

Already good: scan and CSV counting, low-stock facet, replenishment suggestions merged with the material plan, availability check, creating an article from inside a bill of materials.

### 6.1 One Save for the product and its bill of materials (S)
- **User:** methods / warehouse manager.
- **Pain:** components have their own "Save" button (`features/stock/ProduitsPage.tsx:168`); the drawer's main Save closes it (`:83`) and unsaved component rows are lost. A new product must be saved and reopened before components can be added (`:123`).
- **Change:** one Save for both, show components during creation, warn on unsaved changes.
- **Benefit:** no lost data, one pass per new product.

### 6.2 Reorder from the stock screen (S)
- **User:** storekeeper, purchasing.
- **Pain:** the reorder table only exports a CSV (`features/stock/InventoryPage.tsx:99`); availability rows are not clickable (`features/stock/AvailabilityPage.tsx:70`).
- **Change:** tick rows and "Create purchase requests" with suggested quantities (the call the replenishment page already uses); "Request" action on short availability rows.
- **Benefit:** from shortage to request without retyping.

### 6.3 Movement history on the material sheet (S)
- **User:** storekeeper, chef d'atelier.
- **Pain:** the sheet shows the current quantity and a movement form but no history (`features/stock/MateriauxPage.tsx:412`). Only recent movements for all items appear on the stock dashboard. A movement list endpoint exists and no screen calls it (`backend/routes/materiaux.py:216`).
- **Change:** last 10 movements (date, user, reason, order) under the form, filtered to the item.
- **Benefit:** "why is the stock wrong?" answered in place.

### 6.4 Keep a count in progress (S)
- **User:** storekeeper counting the warehouse.
- **Pain:** counted rows exist only in memory (`features/stock/ScanCountDrawer.tsx:18`), so a reload or leaving the page loses the count; scanning is reachable only from Materials (`features/stock/MateriauxPage.tsx:100`).
- **Change:** autosave the count with "resume", add the Scan button on the stock dashboard, and list items not yet counted.
- **Benefit:** counting can be interrupted safely.

## 7. Finance

**Who:** accountant, finance manager, director. **Frequent tasks:** record collections, chase late payers, enter and pay expenses, payroll, VAT return, month closing.

Already good: auto-allocation from the receivables drawer and supplier payments, withholding proposals, "Pay all" and batch printing in payroll, receipt upload on expenses, recurring charges.

### 7.1 Auto-allocate in Collections too (S)
- **User:** accountant.
- **Pain:** the same payment is allocated to the oldest invoices automatically from Receivables, but in Collections each invoice amount is typed (`features/ventes/payments/AllocGrid.tsx:19`, used by `features/ventes/payments/EncaissementsPage.tsx`; compare `features/creances/ClientCreancesDrawer.tsx`, `PaymentForm`).
- **Change:** use the same allocation (oldest first, editable) for new payments and advances.
- **Benefit:** amount once; no allocation mistakes.

### 7.2 Reminders that produce and send the letter (M)
- **User:** accountant.
- **Pain:** "Remind" only records level, channel and a note (`features/creances/ClientCreancesDrawer.tsx`, `ReminderForm`); the e-mail or letter is written elsewhere. The list has no facets and clients are handled one by one (`features/creances/ReceivablesPage.tsx`, `DataTable`).
- **Change:** ready text per level with the open invoices, send by e-mail or print, log automatically; level/overdue facet and multi-select for a batch.
- **Benefit:** a weekly chase round in minutes, with a reliable history.

### 7.3 Closing checklist that links to the fix (S)
- **User:** accountant.
- **Pain:** blocking items and warnings are plain text (`features/finance/closing/ClosingPage.tsx:100`); the user finds the right screen and filter alone.
- **Change:** each line carries a link to the filtered list.
- **Benefit:** closing becomes a to-do list.

### 7.4 Generate recurring charges automatically (S)
- **User:** accountant.
- **Pain:** rent, insurance and leasing appear only when someone opens the panel and presses Generate for the month (`features/finance/expenses/RecurringCharges.tsx`; `backend/routes/charges.py:527`).
- **Change:** generate at the start of each month as drafts, with a notification; keep the button.
- **Benefit:** no forgotten charge, accurate cash forecast.

### 7.5 Expense form that remembers the supplier (S)
- **User:** accountant.
- **Pain:** choosing a known supplier fills nothing: category, label, VAT and stamp are entered every time (`features/finance/expenses/ExpenseForm.tsx`, supplier field).
- **Change:** prefill from that supplier's last expense (marked as automatic), plus "Duplicate" on an expense.
- **Benefit:** a repeat expense is amount and receipt.

### 7.6 VAT screen opens on the month to file (S)
- **User:** accountant.
- **Pain:** the return opens on the current, unfinished month (`features/finance/vat/VatPage.tsx:49-51`).
- **Change:** default to the oldest month not yet filed.
- **Benefit:** one less step and no filing on the wrong period.

## 8. People

**Who:** HR / accountant (employees, payroll), chef d'atelier and manager (operators). **Frequent tasks:** register a new person, keep records up to date, know who is present, produce certificates, feed payroll.

Already good: "Import from operators" for employee records, sectioned employee form with RIB handling, monthly payroll preparation and attestations.

### 8.1 "New person" in one flow (M)
- **User:** manager, HR.
- **Pain:** a new shop-floor hire is created as an operator, reopened to create the login and PIN (`features/production/OperatorsPage.tsx`, `Account` shown only for a saved operator), then created again as an employee and linked by hand (`features/finance/payroll/EmployesTab.tsx`, operator field; `features/people/EmployeesPage.tsx`).
- **Change:** one assistant: identity once, then tick "works on the shop floor" (operator, rate) and "needs a login" (PIN).
- **Benefit:** no double entry, no missing link between hours and pay.

### 8.2 Attendance screen from the data already collected (M)
- **User:** chef d'atelier, HR.
- **Pain:** the operator screen records shift start and end (`features/operator/OperatorPage.tsx:238`, `:296`), but no page shows attendance although the endpoint exists (`backend/routes/shifts.py:75`). Payroll absences and overtime are typed by hand (`features/finance/payroll/SalairesTab.tsx:20`).
- **Change:** day/month attendance with missing or unclosed shifts, correctable; offer the totals to payroll preparation.
- **Benefit:** presence visible at a glance, fewer payroll errors.

### 8.3 Remind before a fixed-term contract ends (S)
- **User:** HR, manager.
- **Pain:** the end date is stored (`features/finance/payroll/EmployesTab.tsx:165`) but no alert or list column uses it (`:112-119`).
- **Change:** notification and dashboard to-do 30 days before, plus a "Contract ends" column.
- **Benefit:** no expired contract by oversight.

### 8.4 Actions on the employee sheet (S)
- **User:** HR.
- **Pain:** advances and certificates are recorded in Payroll tabs where the employee is chosen again (`features/finance/payroll/DocumentsTabs.tsx:196`, `AvancesTab.tsx`).
- **Change:** "Work certificate", "New advance" and "Payslips" buttons on the employee sheet, prefilled.
- **Benefit:** answer an employee at the counter in one place.

## 9. Administration

**Who:** administrator, sometimes the manager. **Frequent tasks:** create and reset accounts, change company settings, import data at start-up, check data quality, look up who did what.

Already good: password generator, weak-PIN warning, import with preview before writing, data-quality report, activity log with detail.

### 9.1 Data-quality lines that open the record (S)
- **User:** administrator.
- **Pain:** duplicates and missing tax numbers are listed as plain text (`features/admin/data-health/DataHealthPage.tsx:29`); each record is then searched by hand.
- **Change:** link every line to the customer, supplier or invoice; later a "merge duplicates" action.
- **Benefit:** cleaning goes from a hunt to clicking down a list.

### 9.2 Lighter account creation for operators (S)
- **User:** administrator.
- **Pain:** every new account needs a password, including shop-floor accounts meant to sign in by PIN (`features/admin/users/UsersPage.tsx:83`); choosing the linked operator does not fill the name (`:170`).
- **Change:** pick the operator first to fill name and role; for operators ask only the PIN (needs a server check).
- **Benefit:** an operator account in three fields.

### 9.3 Settings: warn before losing edits, and search (S)
- **User:** administrator.
- **Pain:** edits are held until Save (`features/admin/settings/SettingsPage.tsx:48`, `:84`) and nothing stops leaving the page; there is no search box.
- **Change:** leave warning like the new-document forms, plus a filter over setting names.
- **Benefit:** no silently lost configuration, faster lookup.

### 9.4 Open the record from the activity log (S)
- **User:** administrator, manager.
- **Pain:** the detail shows the entity type and number as text (`features/pilotage/activity/ActivityPage.tsx`, detail list).
- **Change:** "Open" link to the order, invoice or sheet concerned.
- **Benefit:** investigating a change takes one click.

## 10. Shop-floor operator screen

**Who:** operators on a shared tablet or workstation. **Frequent tasks:** find the next operation, start / pause / finish it, report a problem, end the shift.

Already good: large buttons, measured duration prefilled, pauses kept on the server, offline queue for start/finish, waiting-on-previous-step lock, non-conformity report with the running order preselected.

### 10.1 Put the next job first (S)
- **User:** operator.
- **Pain:** waiting operations follow the order list, newest work order first (`features/operator/OperatorPage.tsx`, `normalize` and `pending`; `backend/routes/of/of.py:250`), so urgent or overdue jobs and blocked steps are mixed in.
- **Change:** sort startable first, then urgency and due date; show blocked ones last and label the first card "Next".
- **Benefit:** no asking the chef what to do.

### 10.2 Ask about running operations at end of shift (S)
- **User:** operator, payroll and costing.
- **Pain:** "End shift" closes the shift and signs out (`features/operator/OperatorPage.tsx:295-297`; `backend/routes/shifts.py:47-58`) while operations stay running, so their time keeps counting overnight.
- **Change:** list running operations with "Finish" or "Pause" for each before confirming.
- **Benefit:** true durations and costs.

### 10.3 "Problem" button on each operation (S)
- **User:** operator.
- **Pain:** reporting is one button below all the lists, including finished work, and the order must be checked in a picker (`ReportPanel`).
- **Change:** a button on the card that opens the form with that order set; common defects and messages as one-tap choices.
- **Benefit:** problems get reported when they happen, with almost no typing.

### 10.4 Drawing and work sheet from the card (M)
- **User:** operator.
- **Pain:** the card shows product, quantity and due date but no drawing number, notes or sheet (`OpCard`); materials appear only for the current task.
- **Change:** "Details" showing plan number, instructions, materials and the printable sheet.
- **Benefit:** fewer walks to the office, fewer wrong parts.

### 10.5 Enter good and rejected quantity when finishing (M)
- **User:** operator, quality.
- **Pain:** finishing records duration and notes only (`OpCard`, finish panel).
- **Change:** quantity good (prefilled with the order quantity) and rejected; rejected offers a non-conformity. Needs a server field.
- **Benefit:** scrap is known at the source and the quality check can be prefilled.
