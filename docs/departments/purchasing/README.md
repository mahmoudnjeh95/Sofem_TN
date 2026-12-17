# Purchasing department: user guide

[← All departments](../README.md)

**Menu: Achats** (Purchasing): *MRP / Besoins* and *Demandes d'achat* (needs), *Demandes de prix* (RFQ), *Bons de commande* (purchase orders), *Bons de réception* (goods receipts), *Factures d'achat* (supplier invoices, see the [Finance guide](../finance/02-supplier-payables.md)), *Fournisseurs* (suppliers).

**Who:** the **Warehouse manager** (Chef magasin) and the **Manager** run purchasing. The **Workshop chief** and the **Supervisor** can ask for material (purchase request) and see purchase documents on the calendar. **Finance** books and pays the supplier invoices. A Supervisor or Manager approves requests.

> Screenshots come from a demo database; the interface is French by default.

## The purchasing chain

```
Need ─► PURCHASE REQUEST (DA) ─► approved ─► PURCHASE ORDER (BC) + RECEIPT (BR) created
 (MRP, workshop)                               │
                                  BC sent to the supplier
                                               │
                    goods arrive ─► BR confirmed: quantity, PRICE, lot ─► stock updated
                                               │
                                  supplier invoice (Finance) ─► payment (Finance)
```

**Prices are entered at the goods receipt, not on the order.** The order says what and how much; the receipt records what really arrived and at what price. That price is **frozen** when the receipt is confirmed and is what Finance invoices.

---

## 1. MRP: what do we need to buy?

**Where:** *Achats › MRP / Besoins.*

![MRP: materials to replenish](images/01-mrp.png)

MRP compares, for each material, what you have with what the open work orders and the reorder rules require:

```
available = in stock + on order (open purchase orders) − reserved for open work orders
if available < reorder point  ─►  suggest buying the missing quantity,
                                   rounded up to a multiple of the reorder quantity
```

1. Click **Recalculer**. By default only materials that need a purchase are listed; tick **Afficher aussi les articles suffisants** to see all of them.
2. On a suggestion, create its purchase request, or create all of them at once ("Créer toutes les DA").

The reorder point and reorder quantity are set per material ([Stock guide](../stock/README.md)). An empty list ("Aucun article à réapprovisionner") means every material is above its reorder point.

---

## 2. Purchase requests (demandes d'achat, DA)

**Where:** *Achats › MRP / Besoins › Demandes d'achat.*

![Purchase requests: urgency, requester, linked order, status](images/02-requests.png)

### Ask for material

1. **Nouvelle demande d'achat**.
2. **Article** (a material from the catalogue), **Désignation**, **Quantité**, **Unité**, **Urgence** (*Normale*, *Urgente*), **Objet**, notes. Link it to a **work order** if it is for one.
3. **Enregistrer** (`DA-2026-00n`). Choose **Brouillon** (draft) if it must not be approved yet.

![New purchase request](images/03-new-request.png)

The Workshop chief, Supervisor, Warehouse manager and Manager can create requests. A request contains **no prices**.

### Statuses

| Status | Meaning |
|---|---|
| **Brouillon** | Typed but not sent for approval |
| **En attente** | Waiting for approval |
| **Approuvée** | Approved: a purchase order and a receipt now exist |
| **Commandée** | Its purchase order was placed |
| **Reçue** | The goods were received |
| **Rejetée** / **Annulée** | Refused / cancelled (a reason is mandatory to cancel) |

### Approve

The **Manager** or **Supervisor** approves with **Approuver** (or **Approuver avec ce fournisseur** to choose the supplier), one by one or many at once (bulk approval). Two company settings may apply: *auto-approve below X TND* (0 = off), and an approval threshold above which only an Administrator can approve.

**Approving a request automatically creates two documents:** a **purchase order (BC)** in draft (quantities only, no price) and a **receipt (BR)** *En attente* (the goods are expected). The supplier is the material's usual supplier, or the one you choose at approval.

> Cancelling a request that has a purchase order or receipt cancels them too (unless the goods were already received).

---

## 3. Requests for quotation (demandes de prix)

Use it to put several suppliers in competition before ordering.

**Where:** *Achats › Demandes de prix.*

![RFQ list](images/04-rfq-list.png)

1. **Nouvelle demande de prix**. Give an **Objet**, a **date limite de réponse**, choose the **suppliers to consult** (tick them) and add the **lines** (material, quantity, unit).
2. Save. For each supplier, print the **PDF request** (materials and quantities, **no prices**) and send it.
3. When answers come back, open the request and **type each supplier's offer** (unit price, lead time). A supplier may quote only some of the lines. The **cheapest offer per line is highlighted**, next to the **last price paid**.
4. Choose the winning supplier for each line and click **Passer les commandes**: SOFEM creates **one draft purchase order per chosen supplier** with the agreed prices.

![New RFQ](images/05-rfq-new.png)

Statuses: **Ouverte**, **Commandée**, **Annulée**.

---

## 4. Purchase orders (bons de commande, BC)

**Where:** *Achats › Bons de commande.*

![Purchase orders](images/06-orders-list.png)

A purchase order comes from an **approved request**, from an **RFQ**, or from **Nouveau bon de commande**:

1. Choose the **Fournisseur**, the **Livraison prévue** (expected delivery) and the lines (material, description, quantity, unit).
2. **Aperçu PDF** to preview; **Enregistrer le bon de commande**.

![New purchase order](images/08-order-new.png)

### The order page

![A purchase order and its flow bar: request, order, receipt, supplier invoice, payment](images/07-order-detail.png)

- **Télécharger le PDF**, or **Envoyer au fournisseur** (by e-mail).
- Status: **Brouillon** → **Envoyé** (sent to the supplier) → **Reçu partiellement** → **Reçu**, or **Annulé**. You change a status by hand only between *Brouillon*, *Envoyé* and *Annulé*; the receipt sets the rest.
- A received order can no longer be edited. **Cancelling** needs a **reason**; it cancels its pending receipts and releases the request. An order already received cannot be cancelled.

Sending an order moves the request to *Commandée*.

---

## 5. Goods receipts (bons de réception, BR)

**Where:** *Achats › Bons de réception.*

![Receipts: order, supplier, date, HT amount, status](images/09-receipts.png)

A receipt waits (**En attente**) from the moment the request is approved. When the goods arrive:

1. Open the receipt.
2. For each line enter the **quantity received**, the **unit price** (the price agreed on the order is proposed), and, if the material is tracked, the **lot or heat number** and the **expiry date**.
3. Click **Confirmer la réception**.

![A receipt to confirm](images/10-receipt-detail.png)

On confirmation, atomically (all or nothing):

- **Stock increases** by the quantity received, on the lot you entered.
- The **average cost (CMUP / WAC)** of the material is updated with the price.
- The **price is frozen** on the receipt line.
- The receipt becomes **Complet**, or **Partiel** if less than ordered arrived: the **rest stays expected on a new receipt**.
- The order becomes *Reçu* or *Reçu partiellement*; the request becomes *Reçue*.

**If the delivery is wrong** (wrong grade, damaged, short weight): contest the receipt (**litige**) so it cannot be invoiced until settled ([Finance guide](../finance/02-supplier-payables.md#s1-contest-a-goods-receipt-litige)). To correct a mistake, **cancel the receipt** with a reason (the stock movement is reversed).

Then Finance books the supplier invoice from the confirmed receipts ([Finance guide](../finance/02-supplier-payables.md#s2-book-a-supplier-invoice-from-receipts)).

---

## 6. Suppliers (fournisseurs)

**Where:** *Achats › Fournisseurs.*

![Suppliers](images/11-suppliers.png)

### Add a supplier

1. **Nouveau fournisseur**: **Nom**, contact, phone, e-mail, address, city, country, **Matricule fiscal**.
2. **Statut** (*Actif* / *Inactif*), **Mode de règlement**, **Délai de paiement** (days; empty = 30), **TVA par défaut** (empty = company rate).
3. **Retenue à la source sur nos paiements**: tick it if SOFEM must withhold tax when paying this supplier, then choose the **nature** (goods and services, fees, rents, non-resident) and optionally its own rate.
4. **Enregistrer**: the code `FOURN-00n` is generated.

![New supplier](images/12-new-supplier.png)

Files (contracts, certificates) can be attached to a supplier. The supplier's **statement** and **situation** (what we owe) are in the Finance guide.

---

## Quick reference

| Action | Warehouse mgr | Manager | Workshop chief | Supervisor | Finance |
|---|:--:|:--:|:--:|:--:|:--:|
| Create a purchase request | ✔ | ✔ | ✔ | ✔ | |
| Edit a request | ✔ | ✔ | ✔ | | |
| **Approve** requests | | ✔ | | ✔ | |
| RFQ, purchase orders, receipts, suppliers | ✔ | ✔ | | | read |
| Cancel a document (reason) | ✔ | ✔ | | | |
| See purchase documents | ✔ | ✔ | ✔ | ✔ | ✔ |
| Book / pay supplier invoices | | ✔ | | | ✔ |

## Common messages

| Message | Cause | What to do |
|---|---|---|
| "Montant dépasse le seuil d'approbation — validation DIRECTION requise" | The request exceeds the approval threshold | Ask an Administrator to approve |
| "DA approuvée — BC/BR déjà existants" | The order already existed | Nothing: open the order |
| A receipt is not offered for invoicing | It is contested, or not confirmed, or already invoiced | Lift the dispute, confirm it, or look at the invoice |

[← All departments](../README.md)
