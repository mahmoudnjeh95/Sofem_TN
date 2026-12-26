# Sales department: user guide

[← All departments](../README.md)

**Menu: Ventes** (Sales): *Devis* (quotes), *Commandes client* (customer orders), *Bons de livraison* (delivery notes), *Factures & avoirs* (invoices and credit notes, covered in the [Finance guide](../finance/01-customer-receivables.md)), *Clients* (customers), *Tarification* (pricing).

**Who:** Manager and Finance work in Sales. The Warehouse manager, Workshop chief and Supervisor can prepare delivery notes. Administrators can do everything.

> The screenshots come from a demo database (fictitious customers and amounts). The interface is French by default; the **FR / EN** switch on the welcome page changes the language.

## The sales chain

```
Customer ─► QUOTE ─► accepted ─► ORDER ─► launch production (one work order per line)
                                    │               │
                                    │               ▼
                                    │         work order finished ─► DELIVERY NOTE ─► delivered
                                    ▼                                                   │
                              (down payment invoice)                                    ▼
                                                                   INVOICE ─► payment (Finance guide)
```

A **service** (installation, transport) skips production: the order's service lines are invoiced directly.

Every document keeps its link to the others, and the page shows a **flow bar** (Devis › Commande › Livraison › Facture › Paiement) so you always see where a job stands.

![Order page with its flow bar](images/07-order-detail.png)

---

## 1. Customers

**Where:** *Ventes › Clients.*

![Customers list](images/10-customers.png)

### Add a customer

1. Click **Nouveau client**.
2. Fill the **Nom**, contact, address, city, country, phone and e-mail.
3. **Matricule fiscal** (tax id): format `1234567A/A/M/000` (7 digits, a letter, then VAT code / category / establishment). An invalid id is refused.
4. **Mode de règlement** (payment method) and **Délai de paiement** (days): used for the due date of invoices. Empty = the company default.
5. **Plafond de crédit** (credit limit, TND): empty means no limit. When it is exceeded, stock deliveries are refused unless a Manager forces them.
6. **Fiscalité**, **Régime TVA**: *Assujetti* (VAT invoiced), *Non assujetti* (private person), *Exonéré* (exempt), *Suspension* (needs the certificate number and an end date), *Export* (no VAT, no FODEC, no stamp). An optional **customer VAT rate** overrides the company rate.
7. Tick **Le client retient l'impôt à la source** for customers who withhold tax (public bodies). See the [Finance guide](../finance/01-customer-receivables.md#c10-customer-withholding-tax-retenue-à-la-source).
8. **Enregistrer**. The code `CLT-00n` is generated.

![New customer drawer](images/11-new-customer.png)

Click a customer to edit it. Files (contracts, certificates) can be attached to the customer. A **statement** (relevé) lists its invoices and payments.

![Edit a customer](images/12-customer-detail.png)

> Only a Manager can delete a customer. Prefer deactivating one that has history.

---

## 2. Quotes (devis)

**Where:** *Ventes › Devis.*

![Quotes list: status of each quote](images/01-quotes-list.png)

### Create a quote

1. Click **Nouveau devis**.
2. Choose the **Client** (the card shows its payment terms), or type a **prospect** name when the customer does not exist yet. The date is today; **Valable jusqu'au** is filled in automatically (30 days) and can be changed.
3. **Lignes**: in the **Article** column type a product name or code. The designation, unit and price come from the catalogue; change them if needed. If the article is not in the catalogue, type its name and choose **Créer « … »**: a new product is created (marked "to complete", a Manager finishes its sheet later in *Stock › Produits*).
4. Enter the quantity. Totals update at the bottom: **Total HT**, **FODEC** (1 % on manufactured goods), **TVA**, **Timbre fiscal**, **Total TTC**. The customer's regime (exempt, export…) is applied.
5. **Aperçu PDF** shows the quote exactly as it will print. **Enregistrer le brouillon** saves it.

![New quote](images/02-quote-new.png)

![Choosing the customer shows its payment terms](images/03-quote-customer-picker.png)

### Quote statuses

| Status | Meaning | Allowed next |
|---|---|---|
| **Brouillon** | Being written. The only editable and deletable state | Envoyé, Accepté, Refusé |
| **Envoyé** | Sent to the customer (its number is known) | Accepté, Refusé, Expiré, back to Brouillon |
| **Accepté** | The customer agreed | Convert to an order, Envoyé, Refusé |
| **Refusé** / **Expiré** | A lost or lapsed deal, kept as a record | Back to Brouillon |
| **Converti en commande** | An order was created from it | none |

Once sent, a quote is **frozen**: the customer has its number. To change it, move it back to *Brouillon* while it is not accepted.

### Convert to an order

On an **accepted** quote, click **Convertir en commande**. The lines are copied; the quote becomes *Converti en commande* and links to the order. Use **Ouvrir la commande** to jump to it. If the quote was saved without a customer, choose one on the quote page first (**Enregistrer le client**); this works at any status.

![Quote detail with its follow-up documents](images/04-quote-detail.png)

Buttons on the quote: **Télécharger le PDF**, **Facture proforma** (the quote printed as a pro-forma invoice; nothing is recorded).

---

## 3. Customer orders (commandes)

**Where:** *Ventes › Commandes client.*

![Orders list](images/05-orders-list.png)

An order is created by **converting a quote**, or directly with **Nouvelle commande** (also **Commande directe (sans devis)** on the quotes page).

![New order](images/06-order-new.png)

Enter customer, date, **Livraison prévue** (expected delivery) and lines, then **Confirmer la commande**. A direct order must have a price on every line.

### The order page

![Order page: flow bar, three status tags, lines, down payments, work orders](images/07-order-detail.png)

Three tags show the order's progress: **Production** (not produced, in production, partly delivered, delivered), **Facturation** (not invoiced, partly, invoiced) and **Paiement** (not paid, partly, paid).

| Button | What it does |
|---|---|
| **Lancer la production** | Creates **one work order per order line**, each linked back to the order. Only when the order has no work order yet. Refused if a line has a zero price ("l'OF serait facturé 0"): fix the price first. The work orders' due date is the order's expected delivery date, otherwise +30 days. |
| **Créer un BL** | Creates a delivery note (see section 4). |
| **Facturer la commande** | One invoice (one stamp) for the finished work orders and the service lines not yet invoiced. See the [Finance guide](../finance/01-customer-receivables.md#c1-issue-a-sales-invoice). |
| **Facture d'acompte** | Down-payment invoice: a percentage of the order or an HT amount, deducted from the final invoice. |
| **Télécharger le PDF** / **Facture proforma** | Print the order. |

### Order statuses

**Confirmée** → **En production** → **Livrée** → **Facturée**, or **Annulée**. Invoiced and cancelled orders are final; "Facturée" comes from an invoice, never from a click.

**Cancel an order:** a **reason is mandatory**. The work orders **not yet started** are cancelled with it.

---

## 4. Delivery notes (bons de livraison, BL)

**Where:** *Ventes › Bons de livraison.* Roles: Manager, Finance, Supervisor, Workshop chief, Warehouse manager prepare them; Quality can read them.

![Delivery notes: type, customer, order, product, quantity, status](images/08-delivery-list.png)

There are two kinds:

- **BL from a work order** (type *Production*): a **draft** BL is created **automatically** with the work order (setting *Créer le BL automatiquement*). It is addressed to the work order's customer.
- **BL from stock** (type *Stock*): a sale of goods you hold in stock (direct sale, or the lines of an order picked by hand).

### Create a stock delivery note

1. **Nouveau bon de livraison**. Choose the **Client** and, optionally, the **Commande** (empty = direct sale).
2. Check the **Destinataire**, **Adresse de livraison** and **Date de livraison**.
3. Add lines: article (the product must be linked to a stock article), quantity. Prices come from the customer's pricing conditions and are recalculated by the server.
4. **Aperçu PDF** to preview, **Enregistrer le brouillon** to save.

![New delivery note](images/09-delivery-new.png)

### Deliver

Open the draft BL and deliver it:

- **Production BL:** enter the recipient, address and date (a partial **quantity delivered** is possible: it is cumulative) and click **Marquer comme livré**.
- **Stock BL:** **Valider la livraison**. Enter the quantity delivered per line; the stock leaves **by lot, oldest expiry first (FEFO)**, or the lots you choose. Stock movements are written.

**Credit-limit check.** When delivering a stock BL, SOFEM compares the customer's exposure plus this delivery with its credit limit. If it is exceeded the delivery is **refused (409)**; a Manager or Administrator may force it, and the forced delivery is recorded in the activity log.

**Cancel a BL** (**Annuler le BL**): a reason is mandatory. A delivered stock BL is cancelled with *Annuler la livraison de stock*, which puts the goods back.

Delivered BLs not yet invoiced are listed when creating an invoice (Finance guide) and counted in the customer's exposure.

---

## 5. Pricing (tarification)

**Where:** *Ventes › Tarification.* Roles: Manager, Finance.

![Pricing conditions and the price calculator](images/13-pricing.png)

A **pricing condition** adjusts the selling price automatically for a customer, a product or a quantity.

1. **Nouvelle condition**, then choose its **type**, the **client** (or all), the **target** (a product or a material), the **minimum quantity**, the **value**, and the **validity period** (*Valable du / jusqu'au*).
2. Save. Conditions can be deleted.

![New pricing condition](images/14-new-pricing-condition.png)

**Calculer le prix** is a calculator: choose a customer, an article and a quantity to see the price the system will apply, including the matching condition.

---

## Quick reference

| Action | Manager | Finance | Others |
|---|:--:|:--:|---|
| Quotes, orders, customers, pricing | ✔ | ✔ | |
| Launch production from an order | ✔ | ✔ | |
| Delete a customer / a customer file | ✔ | | |
| Prepare delivery notes | ✔ | ✔ | Supervisor, Workshop chief, Warehouse manager |
| Cancel a delivery note | ✔ | ✔ | |
| Force a delivery above the credit limit | ✔ (and Admin) | | |

## Common messages

| Message | Cause | What to do |
|---|---|---|
| "Ce devis n'a pas de client : choisissez un client avant de le convertir" | The quote was typed for a prospect | Edit the quote and choose a real customer |
| "Prix manquant sur : … l'OF serait facturé 0" | A line has no price | Correct the price on the order |
| "Des ordres de fabrication existent déjà pour cette commande" | Production was already launched | Open the work orders instead |
| "Matricule fiscal du client invalide" | Wrong tax id format | Use `1234567A/A/M/000` |
| Delivery refused, credit limit exceeded | Exposure + delivery > limit | Collect payment, or ask a Manager to force it |

[← All departments](../README.md)
