# Production department: user guide

[← All departments](../README.md)

**Menu: Production**: *Ordres de fabrication* (work orders, OF), *Planification* (planning), *Machines & maintenance* (two tabs). Operators and quality have their own guides: [Shop floor](../operator/README.md), [Quality](../quality/README.md), [People](../people/README.md). The live view of the workshop is *Pilotage › Monitoring* ([Home guide](../home/README.md)).

**Who:** the **Workshop chief** (Chef d'atelier) and the **Manager** run production. The **Supervisor** follows work orders, planning and maintenance (read) and can start operations. Quality can read work orders. Operators only see their own operations ([Shop floor](../operator/README.md)).

> Screenshots come from a demo database; the interface is French by default (FR / EN switch on the welcome page).

## The production flow

```
Order line ─► WORK ORDER (OF) ─► operations on machines by operators
                    │                    │
                    │                    ├─ materials taken from stock when production starts
                    │                    └─ quality control / non-conformities
                    ▼
        all operations finished ─► OF "Terminé" ─► delivery note created (draft)
                                                       │
                                  price and costs are FROZEN in a snapshot ─► invoice
```

---

## 1. Work orders (ordres de fabrication)

**Where:** *Production › Ordres de fabrication.*

![Work orders: KPIs (all, in progress, late, urgent) and the list](images/01-workorders-list.png)

The tiles show the number of orders, those **en cours**, **en retard** (late) and **urgents**. An order is **late** when its due date has passed and it is neither completed nor cancelled. Click a row to open it. Search and filter by status, priority and customer.

### Statuses

| Status | Meaning |
|---|---|
| **Brouillon** (DRAFT) | Just created |
| **Approuvé** (APPROVED) | Ready to be produced |
| **En cours** (IN_PROGRESS) | Production started (the first operation started) |
| **Terminé** (COMPLETED) | All operations finished |
| **Annulé** (CANCELLED) | Cancelled with a reason (never physically deleted) |

### Create a work order

Most work orders come from a customer order (*Lancer la production*, see [Sales](../sales/README.md#3-customer-orders-commandes)). To create one yourself:

1. Click **Nouvel ordre de fabrication**.
2. **Produit** and **Quantité**.
3. **Client** (optional but recommended; it links the OF to a sales order for traceability. If you leave the order empty, SOFEM creates a sales order for it automatically, so every OF can be traced), **Priorité** (*Basse, Normale, Haute, Urgente*), **Chef de projet** (a workshop chief), **Atelier**, **Échéance** (due date), **N° de plan**, **Notes**.
4. **Opérations**: **Ajouter une opération**, choose the operation (from the catalogue set in *Administration › Types d'opérations*), the **machine** and the **operator(s)**. The order of the lines is the order of execution.
5. **Matières**: the bill of materials of the product is copied; you can **Ajouter une matière** or change a quantity for this order.
6. **Créer l'ordre**.

![New work order](images/02-workorder-new.png)

For a **configurable product** (variants) the chosen option values are stored on the order with their price supplement and extra materials.

### The work order page

![A finished work order: header, operations with machine, operators and times, materials](images/03-workorder-detail.png)

- **Header**: product, quantity, customer, order, **delivery note**, priority, due date, workshop, project chief.
- **Opérations**: each with its machine, operators, status, start and end times and real duration. An operation can be edited (pencil).
- **Matières**: the materials required, with the current stock.
- **Coûts**: materials, labour, sub-contracting, cost price and the price per unit used for the invoice.
- **Documents**: attach drawings, plans, certificates (upload).

![Lower part: materials, costs, documents](images/04-workorder-detail-scrolled.png)

An order with no operation yet shows the form to add them:

![An order without operations: add the first one](images/04b-workorder-no-operations.png)

### Work with operations

1. **Add an operation:** choose the operation, the machine, tick one or several operators, click **Ajouter**.
2. **Sequence:** an operation can only start when the **previous one has started** (the operator's screen shows "Attend : …").
3. **Start / finish:** operators do it from their own screen; the workshop chief and supervisor can do it from here ("Terminer" on the operation asks the **final duration** in minutes). The first operation started moves the OF to *En cours*.
4. **Pause:** an operation in progress can be paused and resumed; pause time is kept apart.
5. A machine **in maintenance** or out of service **cannot start an operation**; the screen refuses it.

### Materials and stock

- With the default settings, **stock is deducted when production starts**, and production is **never blocked by missing stock** (the stock may go negative).
- Add or change a material on a running order: an increased quantity leaves stock, a removed one is returned. Press **Enregistrer les matières**.
- Missing materials? Check *Stock › Disponibilité* and raise a purchase request ([Purchasing](../purchasing/README.md)).

### Finish a work order

Click **Terminer**. SOFEM refuses while operations are still open ("Terminez d'abord les opérations ouvertes : …", with their names). On success:

- The order becomes **Terminé**.
- Its **price and costs are frozen** in an invoice snapshot, so later price changes never alter it.
- The **delivery note** (BL) is created or updated if it was not already.
- If the company requires it (setting *Exiger un contrôle qualité conforme avant de terminer un OF*), a **conforming quality control** must exist first; another setting can create the control automatically.

### Duplicate, cancel

- **Dupliquer**: copies the order (same product, operations and materials) as a new draft.
- **Annuler l'ordre**: **a reason is mandatory**. The cancellation **cascades** (ISO 9001): the delivery note (if not yet delivered), the **planning slots**, the **purchase requests** and the **draft or sent purchase orders** linked to the order are cancelled; **stock already taken by the order is returned automatically**; received purchase orders only raise a warning; and if an operation had started, SOFEM suggests opening a non-conformity. An OF is never physically deleted ("delete" is a cancellation). A finished or cancelled order can no longer be edited.
- If a finished order has a **zero price in its snapshot**, a Manager or Finance can set the invoice price (see [Finance](../finance/01-customer-receivables.md#c1-issue-a-sales-invoice)).

### Settings that drive production

An Administrator sets them in *Paramètres* ([Administration guide](../administration/README.md)):

| Setting | Default | Effect |
|---|---|---|
| Create the BL automatically with the OF | on | A draft delivery note exists from the start |
| Deduct stock at production start | on | Materials leave stock when the OF starts |
| Allow negative stock | on | Production is never blocked by stock |
| Require a conforming QC before completion | off | Blocks *Terminer* until a control is OK |
| Create the QC ticket automatically on completion | off | Opens a control when the OF finishes |
| Alert before due date | 3 days | Early warning on the home page |
| Make an OF urgent after X days late | 0 (never) | Automatic escalation |
| Workday hours, working days, shifts, daily capacity | 08:00–17:00, Mon–Fri, 1 shift, 8 h | Planning |

---

## 2. Planning (planification)

**Where:** *Production › Planification.* The workshop chief and Manager write; the supervisor reads.

![Planning timeline by machine](images/05-planning-timeline.png)

The planning places **slots** (créneaux) on **machines** and operators. Two views: **Chronologie** (timeline per machine, 7, 14 or 30 days, with the arrows to move) and **Liste**.

![Planning list: slot, machine, operator, start, end, progress](images/06-planning-list.png)

### Add a slot

1. **Nouveau créneau**.
2. **Type**: *Production* or *Maintenance*; **Priorité**.
3. **Ordre de fabrication** (for production) or a **Titre**.
4. **Machine**, **Opérateur**.
5. **Début** and **Fin**. **Enregistrer**.

![New planning slot](images/07-new-slot.png)

**Checks SOFEM makes:** a machine **in maintenance** cannot receive production; two production or maintenance slots cannot **overlap on the same machine**; an operator cannot be in **two slots at once**. A finished or cancelled slot cannot be edited. Slots also appear on the shared **Calendrier** ([Home guide](../home/README.md)).

---

## 3. Machines

**Where:** *Production › Machines & maintenance › Machines.*

![Machines with their workshop, make/model and status](images/08-machines.png)

### Add a machine

1. **Nouvelle machine**: **Nom**, **Type** (welding, bending, cutting, painting…), **Atelier** (workshop name, free text), **Marque**, **Modèle**, **N° de série**, **Date d'acquisition**, **Statut**, notes. The **code** `MCH-000n` is generated if left empty.
2. **Enregistrer**.

![New machine](images/09-new-machine.png)

**Statuses:** *Opérationnelle*, *En maintenance*, *En panne*, *Arrêtée*. The status changes automatically with maintenance orders (below).

> Machines are **never physically deleted** (traceability). A Manager or Administrator **deactivates** it with a reason (refused while it has planned or running maintenance orders). Only the Manager and Workshop chief edit machines.

A machine can be linked to a fixed asset ([Finance](../finance/05-accounting-tax-closing.md#a3-fixed-assets-and-depreciation)) and to expenses (a repair is charged to the machine, see [Finance](../finance/04-expenses-payroll.md#e1-record-an-expense)).

---

## 4. Maintenance

**Where:** *Machines & maintenance › Maintenance.*

![Maintenance orders with KPIs](images/10-maintenance.png)

The tiles show the total, orders **en cours**, **planifiés** and **urgences ouvertes**.

### Create a maintenance order

1. **Nouvel ordre de maintenance**.
2. **Titre**, **Machine**, **Type**: *Préventive*, *Corrective* or *Urgence*.
3. **Priorité**, **Technicien** (an operator), **Date planifiée**, **Durée estimée** (minutes), **Coût estimé**, description.
4. **Enregistrer** (`OM-2026-000n`).

![New maintenance order](images/11-new-maintenance.png)

### Life of a maintenance order

| Status | Effect on the machine |
|---|---|
| **Planifié** | none yet |
| **En cours** | the machine becomes **En maintenance** (and cannot be planned for production) |
| **Terminé** | the machine returns to **Opérationnelle**; the real cost can be recorded |
| **Annulé** | cancelled with a **mandatory reason**; the machine returns to **Opérationnelle** |

Maintenance orders also appear on the planning and the calendar, and the supervisor sees them there.

---

## 5. Operators

**Where:** *Personnel › Employés / Opérateurs* (tab **Opérateurs**; its URL keeps `/production/operators`).

![Operators](images/12-operators.png)

An **operator** is a shop-floor worker who is assigned operations. See the [People guide](../people/README.md) for creating operators, their login and their link to an employee record.

![New operator](images/13-new-operator.png)

---

## 6. Following production live

- **Pilotage › Monitoring**: machines, orders in progress and alerts at a glance.

  ![Monitoring](images/14-monitor.png)

- **Ma journée › Calendrier**: orders, purchase documents, controls, maintenance and planning on one calendar.

  ![Calendar](images/15-calendar.png)

See the [Home guide](../home/README.md).

---

## Quick reference

| Action | Manager | Workshop chief | Supervisor |
|---|:--:|:--:|:--:|
| Create / edit / cancel a work order | ✔ | ✔ | ✔ |
| Start or finish an operation | ✔ | ✔ | ✔ (own or supervised) |
| Plan a slot | ✔ | ✔ | read only |
| Create / edit a machine | ✔ | ✔ | |
| Deactivate a machine | ✔ | | |
| Create a maintenance order | ✔ | ✔ | read only |
| Create an operator, give a login | ✔ (create login: Manager only) | ✔ (operator only) | |
| Attach documents to an order | ✔ | ✔ | |

## Common messages

| Message | Cause | What to do |
|---|---|---|
| "Terminez d'abord les opérations ouvertes : …" | You pressed *Terminer* with open operations | Finish or cancel the operations listed |
| "Machine MCH-0001 en maintenance : elle ne peut pas recevoir de production" | Planning or starting on a machine in maintenance | Pick another machine, or finish the maintenance |
| "Le motif est obligatoire" | Cancelling without a reason | Type the reason |
| An operation will not start | The previous operation has not started | Start the previous one first |
| OF shown "En retard" | Due date passed | Reschedule, or raise the priority |

[← All departments](../README.md)
