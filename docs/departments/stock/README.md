# Stock department: user guide

[← All departments](../README.md)

**Menu: Stock**: *État du stock* (two tabs: **Inventaire** and **Disponibilité**), *Articles* (three tabs: **Produits**, **Variantes**, **Matériaux**), *Entrepôts* (warehouses).

**Who:** the **Warehouse manager** (Chef magasin) runs stock, with the **Manager**. The Workshop chief and Supervisor read stock levels and availability. Purchasing receipts update stock automatically ([Purchasing guide](../purchasing/README.md)).

> Screenshots come from a demo database; the interface is French by default.

## Two kinds of items

| | **Matériaux** (materials / articles) | **Produits** (products) |
|---|---|---|
| What | What you **buy and hold**: sheet steel, tube, paint, bolts | What you **make and sell**: a chassis, a bracket |
| Has | Stock quantity, minimum, reorder rules, cost, supplier, lots | Selling price, VAT, bill of materials (what it is made of) |
| Code | `RAT-…` | `SOFEM-…` |

A product's **bill of materials (nomenclature)** says which materials, and how much, one unit consumes. A product can also be linked to a stock article, so that it can be **sold straight from stock**.

---

## 1. Stock levels: inventory dashboard

**Where:** *Stock › État du stock › Inventaire.*

![Inventory: KPIs, in and out chart, items below minimum, most moved items](images/01-inventory.png)

- **KPIs:** number of articles, articles in **alert** (below their minimum), stock value, movements, total in, total out, balance.
- Choose the **period**: *Semaine*, *Mois*, *Année*.
- **Entrées et sorties**: the chart of what came in and out.
- **Articles sous le seuil**: what must be replenished. The same count shows as a badge on the menu.
- **Articles les plus mouvementés**, and the latest movements with before / after quantities and the reason.

---

## 2. Availability (disponibilité)

**Where:** *État du stock › Disponibilité.* A planning tool: can we promise it?

![Availability per material: in stock, reserved, net available, expected, projected, minimum](images/02-availability.png)

| Column | Meaning |
|---|---|
| **En stock** | On hand now |
| **Réservé** | Needed by open work orders |
| **Net disponible** | In stock − reserved |
| **Attendu** | On order with suppliers (open purchase orders) |
| **Projeté** | Net available + expected |
| **Situation** | *Disponible* or at risk |

Tick **Seulement les articles à risque** to see only the constrained ones.

**Check a quantity.** In the box at the top choose a material and the **quantity wanted**, then **Vérifier**: SOFEM tells you whether you can promise it **now** (available) and **after the incoming deliveries**.

---

## 3. Materials (matériaux)

**Where:** *Articles › Matériaux.*

![Materials: stock, minimum, level, average cost, supplier](images/07-materials.png)

The **Niveau** badge shows the stock against the minimum.

### Add a material

1. **Nouvel article**: **Code** (empty = generated), **Désignation**, **Unité** (kg, m, L, pcs…), **Fournisseur** usual.
2. **Stock initial** and **Stock minimum**; **Prix unitaire**.
3. **Point de commande** (reorder point) and **Quantité à commander** (reorder quantity): these drive the MRP suggestions ([Purchasing](../purchasing/README.md#1-mrp-what-do-we-need-to-buy)).
4. Options: **Gestion par lots** (lot / heat number and expiry tracking, needed for FEFO and traceability), **Numéros de série**, **valorisation** (default weighted average cost, WAC).
5. **Enregistrer**.

![New material](images/08-new-material.png)

### Open a material

Click a row: the drawer shows the sheet and the **Mouvement de stock** form.

![Material drawer: edit the sheet, record a stock movement](images/09-material-detail.png)

### Record a stock movement

For a stock count correction, a scrap, a manual receipt:

1. Choose the **type**: **Entrée** (in), **Sortie** (out) or **Inventaire** (adjustment to a counted quantity).
2. **Quantité**, **Motif** (the reason, mandatory for traceability), reference, unit cost for an entry.
3. **Enregistrer**. The movement is logged with before and after quantities, who and when.

Receipts from suppliers and consumption by work orders create their own movements automatically.

### Prices

Changing a material's price is **logged** (old, new, who, reason): the **price history** is kept (ISO 9001). Materials are **never physically deleted**; a Manager deactivates one.

---

## 4. Products (produits)

**Where:** *Articles › Produits.* Creating and editing products is for the **Manager**; the Warehouse manager can read them.

![Products catalogue](images/03-products.png)

### Add a product

1. **Nouveau produit**: **Désignation**, **Famille**, **Unité**, **Prix de vente HT**, description.
2. **TVA** (empty = company rate) and **Soumis à la FODEC** (1 % on manufactured goods; not for services or resold items).
3. **Prestation (service)**: tick it for an installation, a transport… It is **never manufactured** and carries no FODEC.
4. **Article de stock lié**: the stock article this product draws from, to sell it **from stock** (delivery from stock, by lot).
5. **Enregistrer**. The code is `SOFEM-00n` (or typed by you, if the company uses manual codes).

![New product](images/04-new-product.png)

### The bill of materials (nomenclature)

Open a product: the drawer lists its **Nomenclature (matières par unité produite)**. **Ajouter une matière**, set the **quantity per unit**, then **Enregistrer la nomenclature**. Work orders copy it when created.

![A product with its bill of materials](images/05-product-detail-bom.png)

### Price changes

Every change of the selling price is logged with the user and reason (price history). Documents already issued keep their frozen price.

### Products to complete

When a salesperson typed a **new article** in a quote or order, SOFEM created a product automatically. The **Manager** sees a badge "produits à compléter" and finishes the sheet (family, VAT, bill of materials).

---

## 5. Variants (variantes)

**Where:** *Articles › Variantes.*

![Variants page](images/06-variants.png)

For **configurable products** (the customer picks options: size, thickness, finish). A product has **characteristics**, each with **values**; each value can add a **price supplement** and **extra materials**. When a work order is created for such a product, the chosen options are resolved into a **variant key**, a price, and the extra bill of materials. The page is empty until a product is made configurable (as here).

---

## 6. Warehouses (entrepôts) and locations

**Where:** *Stock › Entrepôts.*

![Warehouses: bins and total quantity](images/10-warehouses.png)

### Add a warehouse

1. **Nouvel entrepôt**: **Code**, **Nom**, **Adresse**, and tick **Entrepôt par défaut** if relevant.
2. **Enregistrer**.

![New warehouse](images/11-new-warehouse.png)

### Locations (emplacements, bins)

Click a warehouse: the drawer lists its **locations** and the **stock by location and lot**. **Ajouter l’emplacement** (code, zone). Stock inside a warehouse is tracked as **quantities per material, per location and per lot**.

![Warehouse drawer: locations and stock](images/12-warehouse-bins.png)

### Move stock

A **transfer** moves a quantity from one location (or lot) to another. It is **total-neutral**: the stock is only relocated, nothing is created or lost. Warehouse manager, Workshop chief and Manager may do it.

### Trace a lot

In the **Tracer** box at the bottom of the page type a **lot number**: SOFEM shows **where that lot currently sits** and its **history of moves** (batch traceability, from receipt to delivery).

### FEFO

When goods are delivered from stock, SOFEM takes from the lot with the **earliest expiry first (FEFO)**, unless you choose the lots yourself ([Sales guide](../sales/README.md#4-delivery-notes-bons-de-livraison-bl)).

---

## Quick reference

| Action | Warehouse mgr | Manager | Workshop chief | Supervisor |
|---|:--:|:--:|:--:|:--:|
| See stock, availability, movements | ✔ | ✔ | ✔ | ✔ |
| Create / edit materials, record movements | ✔ | ✔ | | |
| Create / edit products, variants | | ✔ | | |
| Warehouses and locations (edit) | ✔ | ✔ | read | |
| Transfer stock between locations | ✔ | ✔ | ✔ | |
| Deactivate a material | | ✔ | | |

## Common messages and tips

| Situation | Explanation |
|---|---|
| Stock goes negative | The default setting allows it (production is never blocked). Fix it with an *Inventaire* movement after counting. |
| An article is in alert | Stock is below its minimum: raise a purchase request, or let MRP do it. |
| A product cannot be sold from stock | It has no linked stock article: open the product and link one. |
| A lot is not offered at delivery | The material is not lot-tracked, or the lot is empty. |

[← All departments](../README.md)
