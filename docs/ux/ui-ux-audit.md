# SOFEM MES: UI/UX audit (frontend-v2)

## Status (checked 2026-12-22)

Every finding below was compared with the code, and every page was opened in a browser (all seven office roles, the operator screen, phone width, Arabic and English) with test data. The findings are fixed except these:

| Finding | State |
| --- | --- |
| One shared success message for every action | Open. Each page still shows its own banner. |
| One confirmation dialog everywhere | Partly. Some panels (order, user, supplier) confirm inside the panel, with Cancel. |
| Reject a purchase request asks for no reason | Partly. It now asks to confirm; no reason is stored. |
| Wide tables | Partly. Receivables at 1366 px, and financial parameters and cheque layouts on a phone, scroll sideways inside their own box. |
| Cheque and bill printing uses the browser's own drop-down lists | Open (cosmetic). |
| Employees buttons sit in the table toolbar, not the page header | Open (cosmetic). |

## Summary

The app is in good shape in its foundations: shared tables that turn into cards on phones, searchable lists, sensible empty states in most places, no missing translation keys on the pages probed, and a very good shop-floor screen. The weaknesses are mostly consistency and safety.

Fix first:

1. **Actions that change money or stock in one click**: goods receipt, payment-plan cashing, request rejection, work-order approve/start/complete.
2. **Silent data loss**: editing saved documents, drawers without a `<form>`, invoice templates, the stock movement in the article drawer.
3. **Figures that mislead**: inventory alert count, availability "Disponible" below minimum, operator "done today".
4. **Layouts that do not fit**: MRP table at 1366 px, save button on new sales documents on a phone, several cut-off tables and tab bars.
5. **Accessibility and language**: invisible focus on checkboxes and radios, French-only server messages in Arabic and English.

One change helps many screens at once: use one confirmation dialog, one success toast and one unsaved-changes guard everywhere.

**Method.** The app was built from a copy of the repository and run against a throwaway embedded PostgreSQL seeded by the integration checks (no production data). Screens were captured with Playwright as an administrator in French at 1366 px and 390 px and in Arabic at 1366 px. The seed data is thin (few rows, test names). Other roles, the English interface, dark theme and screen readers were not tested in the browser.

Paths are relative to `frontend-v2/src` unless stated otherwise.

While the audit was being written, other uncommitted changes appeared in the working tree (work-order form, products page, RFQ detail, `Drawer`, `LineGrid`, translations). The screens show the code as it was at the start, and line numbers in changed files may move again.

## 1. Login, shell and navigation

The login screen is good: focus lands on the first empty field, errors are announced, the password can be shown, "forgot password" says what to do, and the phone layout is clean. Shared tables have loading, empty and "no match" states. The problems below come from shared components, so each fix helps every module.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | Keyboard focus is invisible on checkboxes and radios. A global rule removes the outline from every `input:focus-visible`, and these have no replacement ring (checked in the browser: outline `none`, no shadow). | `index.css:48` | Limit the rule to text-like inputs, or add an explicit focus ring for checkbox and radio. |
| High | The "close without saving?" guard only works if the fields sit inside a `<form>`. Drawers built from plain fields, such as payment recording, lose typed data on Escape or an outside click with no warning. | `components/Drawer.tsx:28,31`; `features/creances/ClientCreancesDrawer.tsx:176-179`; `features/ventes/payments/AvoirsPage.tsx:116-141`; `features/production/OFDetailPage.tsx:158-159` | Mark the drawer dirty on any input or change inside its body, or wrap these fields in forms. |
| Medium | Destructive confirmations use two looks. Many use the browser's `window.confirm` (buttons in the browser's language, no danger styling) although a styled `ConfirmDialog` exists. | `components/Drawer.tsx:31`; `features/production/OFDetailPage.tsx:256,385`; `features/admin/settings/SigningCertificateCard.tsx:96`; `features/finance/effects/EffectsPrintPage.tsx:278` | Use the shared confirm provider everywhere. |
| Medium | No shared success message. Some pages show a green banner at the top (possibly off screen), others just close the panel, so users cannot be sure the action happened. | e.g. `features/pilotage/approvals/ApprovalsPage.tsx:91`; `features/devis/DevisDetailPage.tsx:107` | Add one toast (`role="status"`) used by every mutation, with the document number. |
| Medium | No skip link (about 30 Tab presses to reach the page content from the dashboard) and every page has the browser title "Sofem", so tabs and history entries cannot be told apart. | `app/Shell.tsx:59-65`; `frontend-v2/index.html` | Add "Skip to content" and set `document.title` from the current nav item and record number. |
| Medium | The phone and tablet slide-in menu is not a dialog: Escape does not close it (verified) and focus is neither moved into it nor trapped. | `app/Shell.tsx:57-62` | Build it on the Radix Dialog already used elsewhere. |
| Low | The rows-per-page picker is announced as "25"; the menu landmark is hardcoded "Menu". | `components/data-table/DataTable.tsx:201`; `app/Sidebar.tsx:112` | Use translated labels ("Rows per page", "Main menu"). |
| Low | The column chooser stays open on an outside click; only Escape inside it or the button closes it. | `components/data-table/DataTable.tsx:135-146` | Use a Radix Popover. |

## 2. Home (dashboard, my day, insights)

The dashboard is good: a ranked "to do" list, clear figure tiles, live refresh with its age, and it stacks well on a phone. The calendar (agenda by default on phones, filter chips) is also good.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | In Monitoring, operations are started and completed with a 12 px icon inside a small chip, with no confirmation and no way back on this screen. A slip on a desktop or tablet changes the work order. | `features/pilotage/monitor/MonitorPage.tsx:189-198` | Use a labelled button of at least 40 px ("Start" / "Finish") and confirm "Finish". |
| Medium | In Arabic, stock levels are reordered: "-1.5 / 0 kg" renders as "kg 0 / 1.5-" (seen on screen). Actual and minimum read the wrong way round. | `features/pilotage/dashboard/DashboardPage.tsx:235` | Wrap the value in `<bdi dir="ltr">` or `<span dir="ltr">`. |
| Medium | A tile or to-do line counts "late" or "urgent" items but opens the full unfiltered list, so the user has to find them again. | `features/pilotage/dashboard/DashboardPage.tsx:99-106,171-175` | Pass a filter in the URL and show it as an active, removable filter. |
| Medium | Analytics has 11 tabs on one scrolling line. At 1366 px the last ones are cut off; on a phone only three show, with no hint that more exist. | `features/pilotage/analytics/AnalyticsPage.tsx:60` | Group the tabs, or add a "More" menu or a select on narrow screens. |
| Medium | Notification titles and details come from the server in French only, so the Arabic "My space" is mostly French; some lack accents ("OF echeance proche"). | `features/pilotage/my-space/MySpacePage.tsx:120-121`; `backend/routes/notifications.py:125,145,221` | Send a type and parameters and translate in the frontend; fix the French accents. |
| Low | Reports take two clicks (pick, then "Generate") and show "parameters: none" for every report. | `features/pilotage/reports/ReportsPage.tsx` (report card, "rpt.noParams") | Run the report when picked; hide the parameters line when there are none. |
| Low | "My space" gives its first block to internal data (user ID, operator ID); read notifications are faded to 60 %, which weakens contrast. | `features/pilotage/my-space/MySpacePage.tsx:87-94,117` | Put tasks and notifications first, drop the IDs, mark unread with a dot or bold instead of fading. |
| Low | The Approvals tabs have no arrow-key support or tab panel, unlike Analytics. | `features/pilotage/approvals/ApprovalsPage.tsx:52-54` | Extract one shared Tabs component (also make its arrow keys follow RTL). |

## 3. Sales

The sales forms are the strongest part of the app: local draft autosave, a leave warning, automatic prices and dates marked "auto", a credit-limit warning, and a totals bar that stays visible.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | Only new documents are protected against leaving. When editing a saved quote, order or delivery note, clicking a menu entry drops the changes without a warning (from code). The work-order edit form has the same setting. | `features/devis/DevisFormPage.tsx:79`; `features/bl/BLFormPage.tsx:42`; `features/production/OFFormPage.tsx:66`; `lib/useDraft.ts:129,144` | Call `useUnsavedGuard` in edit mode too, comparing with the loaded record. |
| High | On a 390 px phone the save button of new quote, order and delivery note is cut off at the right edge ("Enregistrer le brouillo…"); the page scrolls sideways by up to 25 px (seen on screen). | `features/devis/DevisFormPage.tsx:365-383`; `features/bl/BLFormPage.tsx:182-188` | Let the bar wrap (totals above, buttons full width below) or shorten the label on phones. |
| Medium | Required fields are not marked, and validation messages appear at the bottom of a long form instead of beside the field, which is neither focused nor flagged. | `features/devis/DevisFormPage.tsx:216-234,362`; `components/Field.tsx:12-33` | Add a `required` mark to `Field`, use its `error` prop, and focus the first invalid field. |
| Medium | At 1366 px the quotes table is wider than the screen: the Actions column (duplicate, convert to order) is cut off and status badges wrap to three lines. | `features/devis/DevisListPage.tsx:43-58` | Keep Actions visible (sticky end column or a "⋯" menu), prevent badge wrapping, hide "Total HT" by default. |
| Medium | In phone cards the card title is the tick box, because the first column is used as the title; the document number drops into the details. Affects quotes, invoices and delivery notes. | `components/data-table/DataTable.tsx:252,263`; `features/devis/rowSelect.tsx:120-127` | Treat the selection column separately and use the document number as the title. |
| Medium | Important confirmations look different on each screen: an inline panel declared `role="dialog"` that receives no focus (issue invoice), an inline bar (cancel drafts), inline buttons at the page bottom (orders), and the real dialog (bulk credit note). | `features/factures/FactureDetailPage.tsx:86-103`; `features/factures/FacturesListPage.tsx:95-113`; `features/commandes/CommandeDetailPage.tsx:211-219` | Use `ConfirmDialog` for issue, cancel and delete. |
| Medium | The invoice issue date, a fiscal date, uses the browser's native date field (format depends on the device, possibly month first) while every other date uses `DateInput` (jj/mm/aaaa). | `features/factures/FactureDetailPage.tsx:93` | Use `DateInput`. |
| Low | Lists with tick boxes have no "select all". | `features/devis/rowSelect.tsx:120-127` | Add a header checkbox for the visible page. |

## 4. Production

The lists are good (figure tiles, late days in red, useful filters, empty states with a create button), and the material shortage panel on a work order is clear.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | "Approve", "Start" and "Complete" act on a work order in one click with no confirmation, next to other buttons of similar size. | `features/production/OFDetailPage.tsx:69-79,98` | Confirm at least "Complete" (and "Approve") with a short summary of what will happen. |
| Medium | Several destructive steps have no way back: once "Cancel order", "Delete slot" or "Deactivate machine" is pressed, only the confirm button appears. The operator assignment panel has no Cancel either. | `features/production/OFDetailPage.tsx:114-118,287-293`; `features/production/PlanningPage.tsx:185-189`; `features/production/MachinesPage.tsx:121-127` | Use `ConfirmDialog` (it has Cancel and Escape). |
| Medium | In the planning timeline, bars in one machine lane alternate between only two heights, so a third overlapping slot hides the first. | `features/production/PlanningPage.tsx:136-140` | Compute rows from actual overlaps and grow the lane. |
| Medium | The work-order form has two back links one above the other ("Retour à la liste" and "Retour : Ordres de fabrication", seen on screen), and the edit title shows the internal id (`#12`) instead of the order number. | `features/production/OFFormPage.tsx:157-158` | Keep the standard `PageHeader` link; show the order number. |
| Medium | The planning list shows raw dates such as "2026-12-01 00:00" (seen on screen) while the rest of the app uses 01/12/2026. | `features/production/PlanningPage.tsx:104-105` | Format with `fmtDate(value, true)`. |
| Medium | On a phone, work-order detail stacks every action because they are wrapped in one `div`, which defeats the shared "⋯" menu. | `features/production/OFDetailPage.tsx:96-104`; `components/PageHeader.tsx:13-19,29-35` | Pass the buttons as a fragment and keep the status badge next to the title. |
| Low | At 1366 px the quality-check table cuts off the Status column, the most useful one, and wraps the check number. | `features/production/QualityPage.tsx:103` (columns) | Put Status second, hide quantities by default, keep numbers on one line. |
| Low | The small edit-time and delete icons in operation rows are about 21-26 px targets on tablets. | `features/production/OFDetailPage.tsx:248-256` | Make them at least 40 px on touch screens. |

## 5. Purchasing

The request → price request → order → receipt → invoice chain is visible through the flow bar, the offer comparison highlights the best price, and most lists have useful empty states.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | The MRP table is unreadable at 1366 px: the fixed column widths leave almost nothing for "Article", so its header overlaps "En stock", names wrap into a clipped row and the supplier column is cut off (seen on screen). | `features/achats/MRPPage.tsx:50-61,81` | Give Article a minimum width, raise the table `min-width` to the sum of the columns, and merge the minor quantity columns into a detail line. |
| High | Confirming a goods receipt is one click with quantities already filled with the ordered amounts, and it posts to stock. A partial delivery can be booked as complete by habit. | `features/achats/BRDetailPage.tsx:40-45,72-86,114` | Show a confirmation summary (lines, quantities, partial or complete), or start quantities empty with "receive all". |
| High | "Reject" on a purchase request acts at once: no confirmation and no reason, although "Cancel" just below asks for one. | `features/achats/PurchaseRequestsPage.tsx:102-105,164` | Ask for confirmation and a reason. |
| Medium | Expiry dates on receipts and due dates on supplier payments are free text in "AAAA-MM-JJ", unlike every other date in the app. | `features/achats/BRDetailPage.tsx:64,76`; `features/achats/SupplierPaymentsPage.tsx:83` | Support a date cell in `LineGrid` using `DateInput`. |
| Medium | Deleting a supplier shows only the confirm button, with no Cancel. | `features/fournisseurs/SuppliersPage.tsx:120-130` | Use `ConfirmDialog`. |
| Low | The empty Goods receipts list does not say how a receipt is created (there is no "new" button by design). | `features/achats/BRListPage.tsx:25-28` | Add an empty text linking to Purchase orders. |
| Low | Paper-invoice placeholders use a decimal point ("60.000") while the app shows commas. | `features/achats/FAFormPage.tsx:100-101` | Use `fmtNum` with three decimals. |

## 6. Stock

Lists are consistent and searchable, the movement form checks for insufficient stock and reports "before → after", and the scan drawer is well built for a keyboard-wedge scanner.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | "En alerte" shows 9 of 10 articles while Materials says 2 are below minimum. Articles with no minimum get 100 % and count as alerts, so the figure and the alert table cannot be trusted (seen on screen; the cause is in the backend). | `backend/routes/inventory.py:109-110,177` (repo root); `features/stock/InventoryPage.tsx:48` | Count only articles with a minimum set and stock under it, using the same rule as `MateriauxPage.tsx:21`. |
| High | In the article drawer there are two saves. The footer "Enregistrer" saves the article and closes, silently dropping a typed but unsaved stock movement, which is outside the form and also escapes the discard warning. | `features/stock/MateriauxPage.tsx:108,128-140` | Make "Movement" its own drawer or tab, and pass `dirty` while movement fields are filled. |
| Medium | Availability marks an article "Disponible" when it is far below its minimum (LOW-1: 2 in stock, minimum 10), because the status ignores the minimum shown in the next column. | `features/stock/AvailabilityPage.tsx:17,44-45` | Add a "Below minimum" status. |
| Medium | Materials shows a negative stock (-1.5 kg) as "Suffisant" when no minimum is set. | `features/stock/MateriauxPage.tsx:21,68` | Show negative stock as its own danger level. |
| Medium | In the scan drawer, switching between count and receipt empties the scanned list at once, and Cancel also closes without asking. A long count is easy to lose. | `features/stock/ScanCountDrawer.tsx:78,72` | Confirm when rows exist, or keep a draft. |

## 7. Finance

The strongest module for guidance: pages explain their purpose, configuration gaps are called out with links (e-invoice, payroll), closing and VAT filing ask for confirmation, and reasons are required for cancellations.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | "Encaisser" on a payment-plan instalment records the money received in one click, with no confirmation of amount, date or account. | `features/ventes/payments/EcheanciersPage.tsx:207` | Open a short confirmation showing amount, instalment number and date. |
| Medium | Bank-batch "submit" and "cashed" also act in one click, unlike closing and VAT filing. | `features/finance/treasury/BatchesTab.tsx:111,117` | Use `ConfirmDialog` with the batch total. |
| Medium | Several filters and forms use native date inputs, which follow the browser's language and not the app's (the test browser showed "12/01/2026" inside French screens), while other screens use `DateInput`. | `features/finance/accounting/AccountingPage.tsx:84-85,258`; `features/finance/fixed-assets/FixedAssetsPage.tsx:142-143,210`; `features/finance/expenses/RecurringCharges.tsx:166,169` | Use `DateInput` everywhere. |
| Medium | At 1366 px the receivables table cuts off "Promesse de paiement" and "last reminder", the two columns that drive follow-up (seen on screen). | `features/creances/ReceivablesPage.tsx:29-42` | Freeze the client column and move follow-up information next to the amount due, or combine the ageing buckets. |
| Medium | The financial-parameter tabs run off the right edge at 1366 px with no scroll cue. | `features/finance/parameters/FinancialParamsPage.tsx:100` | Wrap the tabs or group them. |
| Low | The cheque/draft printing page uses native `<select>` lists without search, unlike the rest of the app. | `features/finance/effects/EffectsPrintPage.tsx:133,238,241,252` | Use `SmartSelect`. |

## 8. People

Both lists are clean, have helpful empty states, and account creation explains the PIN well. The problems are in the two edit drawers.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | The employee drawer is one very long scroll (about 35 fields). Required "Nom" and "Salaire de base" are not marked, and on save the error stays beside its field without scrolling or focusing it, so Save can appear to do nothing. | `features/finance/payroll/EmployesTab.tsx:84-92,139-158` | Mark required fields, focus the first invalid one, and group the sections as tabs or collapsible blocks with the essentials first. |
| Medium | The operator form gives one combined "required" message at the bottom, with no field marked. | `features/production/OperatorsPage.tsx:60,89-91,99` | Show per-field errors and focus the first. |
| Medium | "Deactivate operator" offers only the confirm button, with no way to back out other than closing the drawer. | `features/production/OperatorsPage.tsx:166-171` | Use `ConfirmDialog`. |
| Low | The linked account role is shown as an internal code ("Compte lié (OPERATOR)"). | `features/production/OperatorsPage.tsx:142` | Translate with the `opr.urole.*` labels. |
| Low | On Employees the "new" and "import" buttons sit inside the table toolbar, while every other list puts them in the page header. | `features/people/EmployeesPage.tsx:10-11`; `features/finance/payroll/EmployesTab.tsx:121-126` | Put them in `PageHeader` actions. |

## 9. Administration

Good safeguards in Users (weak-PIN alert, password generator, per-field errors) and in Import (check first, then confirm). Activity has useful filters and a before/after view.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | In Invoice templates, choosing another template in the side list replaces the one being edited, including a hand-drawn layout, without asking. Leaving the page does the same. | `features/admin/templates/InvoiceTemplatesPage.tsx:91,97,165` | Track changes, use `useUnsavedGuard`, and confirm before switching. |
| Medium | Settings knows it has unsaved changes but does not stop you leaving, so edits are lost by clicking a menu entry or tab. | `features/admin/settings/SettingsPage.tsx:80,96-100` | Add `useUnsavedGuard(dirty.length > 0, …)` from `lib/useDraft.ts`. |
| Medium | Settings is a long page whose only Save button is in the header at the top. | `features/admin/settings/SettingsPage.tsx:196-206` | Add a sticky save bar that appears when something changed. |
| Medium | "Delete user" and "Disable MFA" show only the confirm button, with no Cancel, unlike "Deactivate" just above. | `features/admin/users/UsersPage.tsx:258-262,287-292` | Use `ConfirmDialog`. |
| Medium | The activity log shows internal codes such as "COMMANDE_AUTO_FROM_OF" and "COMMANDE_CLIENT" (seen on screen). | `features/pilotage/activity/ActivityPage.tsx:71,73-76` | Add the missing `status.act.*` and `act.entity.*` labels. |
| Low | Data quality lists the records to fix, but they are plain text, so each one has to be searched for by hand. | `features/admin/data-health/DataHealthPage.tsx:29-31` | Link each row to its record. |
| Low | Built-in operation types have English descriptions inside the French interface. | `backend/migrations/0001_baseline.sql:1268` (repo root) | Ship French descriptions. |

## 10. Shop-floor operator screen

This is the best-designed screen for its users: very large buttons, one card per operation, a confirmation step with a pre-filled duration, language switch in the header and an offline queue with a clear banner. It was viewed at tablet width (French and Arabic) and phone width.

| Severity | Problem | Where | Fix |
|---|---|---|---|
| High | Alerts arrive as French sentences from the server, so an operator using Arabic or English reads "Stock faible" and "Tâche en retard" (seen on screen in Arabic). | `backend/routes/operator_dashboard.py:90,108` (repo root); `features/operator/OperatorPage.tsx:373` | Return a type and values, and translate in the app. |
| Medium | On a phone the header squeezes the greeting to "B…" and breaks "Shift depuis" over five lines (seen on screen). | `features/operator/OperatorPage.tsx:76-94` | Put name and shift on their own full-width row below 640 px; move language and theme into a menu. |
| Medium | The "started", "queued offline" and error messages appear at the top of the page. After tapping a card further down, the operator does not see them. | `features/operator/OperatorPage.tsx:328-335` | Use a fixed toast, or show the message on the card. |
| Medium | The section is titled "Terminées aujourd'hui", but it lists every completed operation of still-open work orders, whatever the date, so the count and "Avancement" mislead (from code). | `features/operator/OperatorPage.tsx:33,252-253,355`; `i18n/fr.json:1803` | Filter by completion date, or rename the section. |
| Low | Lateness is given in hours ("61128h de retard" with the test data); beyond a day this is hard to read. | `backend/routes/operator_dashboard.py:90` (repo root) | Show days and hours. |
