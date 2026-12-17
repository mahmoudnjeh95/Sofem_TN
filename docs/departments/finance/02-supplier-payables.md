# 2. Suppliers: invoices, payments and what we owe

[← Finance guide](README.md) · Previous: [Customers](01-customer-receivables.md) · Next: [Treasury](03-treasury-banking.md)

Roles: **Finance** and **Manager** book and pay supplier invoices. The **Warehouse manager** (Chef magasin) runs purchasing (requests, orders, goods receipts, supplier records) and may see invoices and attach files. Cancelling a payment or a supplier credit note is 🔒 Manager.

> **Two interfaces.** The new interface (React, `/app`) covers the everyday flow: goods receipts → supplier invoices → payments. A few supplier cases (contesting a receipt, direct invoices, issued cheques, supplier credit notes, withholding certificates, ageing) are still on the legacy admin interface (`/admin`, dark theme) or the API. Each case below says where it lives.

## The purchase-to-payment chain

```
Purchase request (DA) ─► approved ─► Purchase order (BC) + Receipt (BR) created
                                          │
        BR confirmed (quantity, price, lot) ─► stock updated, price frozen
                                          │            └─ contested? (litige) ─► not invoiceable
                                          ▼
                    SUPPLIER INVOICE (FA) from one or several BRs
                                          ▼
          PAYMENT (PF): transfer / cash / cheque / traite (+ withholding RS) ─► treasury
                                          ▼
                       Supplier credit note (AVF) if goods go back or a discount is granted
```

Prices are entered **at the goods receipt**, not on the order, and frozen when the receipt is confirmed. The supplier invoice reads those frozen prices, so what you owe is what you received.

![Supplier invoices (new interface)](images/s02-supplier-invoices.png)

---

## S1. Contest a goods receipt (litige)

**Where:** legacy `/admin` › *Bons de réception*, or `POST /api/achats/br/{id}/litige`. **Who:** Manager, Warehouse manager, Finance.

When the delivery is wrong (wrong grade, damaged sheets, short weight), **contest the receipt** with a reason. The receipt stays in stock but **cannot be invoiced** until the dispute is lifted.

![Receipts list: BR-2026-002 carries a "litige" tag and a "Lever litige" button](images/legacy-s17-br-list.png)

1. In the receipt row, click **⚠ Contester** and give the reason.
2. The invoice screen then shows "1 réception en litige, non facturable".
3. When settled with the supplier, click **✓ Lever litige**, then invoice it.

---

## S2. Book a supplier invoice from receipts

**Where:** *Achats › Factures d'achat › Nouvelle facture d'achat*. **Who:** Finance, Manager.

![New supplier invoice form](images/s03-new-supplier-invoice.png)

1. Choose the **Fournisseur** (only suppliers with confirmed, uncontested, not-yet-invoiced receipts appear).
2. Tick the receipts to invoice (one invoice may cover several receipts of the same supplier; a receipt is invoiced once).
3. Enter the supplier's own **invoice number** and the **date**. The **due date** is the date plus the supplier's payment terms (30 days by default).
4. Enter the **total TTC printed on the paper invoice** (and, if it differs, the HT and VAT printed). The screen shows the gap against what SOFEM computed, so a supplier's rounding is visible.
5. VAT: the supplier's default rate, else the company's; you can change it per line. The stamp duty is added.
6. **Créer la facture d'achat**.

![Supplier invoice detail: frozen prices, VAT, payments](images/s04-supplier-invoice-detail.png)

Goods received **without an invoice** are not deductible VAT in the monthly return: they are listed apart as "factures non parvenues" until the invoice is booked.

---

## S3. Book a direct supplier invoice

For a service, a tool or a small purchase with **no purchase order** (transport, a tool, a repair).

**Where:** legacy `/admin` › *Factures d'achat › + Facture Achat › Directe*, or `POST /api/achats/fa`.

Choose the supplier, the **category** (tools, services, supplies, maintenance, other) and the lines (description, quantity, unit price). It appears in the list as "Directe · SERVICES".

![Supplier invoices, legacy view: receipts-based and direct invoices, with "Régler le reste" buttons](images/legacy-s16-fa-list.png)

---

## S4. Pay a supplier

**Where:** *Finance › Règlements fournisseurs › Nouveau règlement*. **Who:** Finance, Manager.

![Supplier payments list](images/s05-supplier-payments.png)

1. Click **Nouveau règlement** and choose the **Fournisseur**. Its open invoices appear.
2. In **Moyens de paiement**, add one line per means: **Virement**, **Espèces**, **Chèque**, **Traite**. Cheques and traites need a **number**, a **bank** and a **due date**.
3. If the supplier is subject to **withholding at source** (ticked on the supplier record), a **Retenue à la source** box appears, pre-checked, showing the rate and amount (e.g. 1 % of 1 487.500 = 14.875). The **withholding is deducted from what you pay the supplier**; you pay it to the tax office with your monthly return.
4. The amount is spread on the oldest invoices first ("empty = oldest due first"). Edit **Affecté** to choose the invoices.
5. **Enregistrer le règlement**.

![New supplier payment: supplier chosen, withholding offered](images/s06b-supplier-payment-selected.png)

*Example:* paying FA-2026-001 (TTC 2 285.800) by cheque: 1 % withholding (22.858) is retained, the cheque is written for **2 262.942**, and both settle the invoice (`PF-2026-003`).

Good to know:

- **Cash** above the company limit (5 000 TND by default) asks for confirmation.
- A payment that is not fully allocated leaves an **advance** with the supplier, which you can later use on an invoice.
- A **cheque or traite settles the invoice when issued**, but the **cash leaves the bank only when the bank debits it** (see S5).
- Withholding rates: 1 % for purchases of goods and services at or above 1 000 TND; 10 % fees, commissions and rents; 15 % for non-residents. The supplier record can carry its own nature and rate.
- 🔒 A Manager can cancel a payment (with a reason); the cancellation is a reversing entry.

![Payment detail](images/s07-supplier-payment-detail.png)

The legacy *Règlements* tab lists each payment with its means and the invoices it settled:

![Legacy payments tab: PF-2026-003 = withholding 22.858 + cheque 2 262.942](images/legacy-s11-sp-reglements.png)

---

## S5. An issued cheque or traite is debited or rejected

**Where:** legacy `/admin` › *Règlements fournisseurs › Effets émis*, or `PUT /api/achats/paiements/lignes/{id}/effet`.

![Issued cheques waiting to be debited](images/legacy-s12-sp-effets.png)

- When the bank has debited it, click **Débité**. The money now leaves the account in the treasury journal on that date.
- If the bank returns or the cheque is cancelled, click **Rejeté** (with a reason): the amount is taken back off the invoice, and the supplier is owed again.

Until then the cheque appears in the cash forecast as an outflow on its due date ([T8](03-treasury-banking.md#t8-forecast-cash-in-and-out)).

To print the cheque or traite itself on the bank's form, see [T7](03-treasury-banking.md#t7-print-a-cheque-or-a-traite).

---

## S6. Supplier credit note

**Where:** legacy `/admin` › *Règlements fournisseurs › Avoirs fournisseurs* (button **↩ Avoir fournisseur**), or `POST /api/achats/avoirs`.

Use it when goods go back to the supplier, or the supplier grants a discount.

1. Choose the supplier and (optionally) the invoice it relates to, and the supplier's own credit-note reference.
2. For each line: material, quantity, unit price HT, VAT rate, and the action on goods: **RETOURNER** (sent back, taken out of stock, from a given lot) or **AUCUN** (price reduction only).
3. Save (`AVF-2026-001`). It settles its invoice first; the rest becomes **credit with the supplier** that you can apply to another invoice.

![Supplier credit notes](images/legacy-s13-sp-avoirs.png)

🔒 A Manager can cancel it: goods sent back return to stock and the allocations are removed. Supplier credit notes lower the deductible VAT in the monthly return.

---

## S7. What do we owe, and when

Three views on the legacy *Règlements fournisseurs* page answer it:

**Échéancier** — invoices to pay by due date over 90 days (overdue first) and your issued cheques/traites not yet debited, grouped by week.

![Payment schedule](images/legacy-s10-sp-echeancier.png)

**Balance fournisseurs** — what SOFEM owes each supplier, by age past the due date (not due, 1–30, 31–60, 60+ days). **Relevé** gives a supplier statement with a running balance: invoices (we owe more), payments, credit notes, rejected instruments.

![Supplier balance and ageing](images/legacy-s15-sp-balance.png)

**Retenues à la source** — the withholdings SOFEM made, by month, with the total to declare and a **certificate** (PDF) to hand to each supplier.

![Withholdings made on supplier payments](images/legacy-s14-sp-retenues.png)

---

## Quick reference: supplier side

| Action | Warehouse mgr | Finance | Manager | Interface |
|---|:--:|:--:|:--:|---|
| Request, order, receive goods | ✔ | | ✔ | new |
| Contest / lift a dispute | ✔ | ✔ | ✔ | legacy |
| Book a supplier invoice | | ✔ | ✔ | new |
| Direct invoice | | ✔ | ✔ | legacy |
| Pay a supplier | | ✔ | ✔ | new |
| Issued cheque debited / rejected | | ✔ | ✔ | legacy |
| Supplier credit note | | ✔ | ✔ | legacy |
| Cancel a payment / credit note | | | ✔ | legacy |

[← Finance guide](README.md) · Previous: [Customers](01-customer-receivables.md) · Next: [Treasury](03-treasury-banking.md)
