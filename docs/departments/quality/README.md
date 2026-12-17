# Quality department: user guide

[← All departments](../README.md)

**Menu: Production › Qualité** (page with two tabs: **Contrôles** and **Non-conformités**), plus **Pilotage › Analyses › Qualité** and **Rapports**.

**Who:** the **Quality manager** (Chef qualité) works here, with the **Manager** and the **Supervisor**. The Workshop chief sees planned controls on the calendar. **Anyone on the shop floor can report a defect** (a non-conformity); only the quality roles manage them afterwards. The Quality manager can also read work orders and delivery notes, to inspect them.

> Screenshots come from a demo database; the interface is French by default.

## How quality works in SOFEM

```
Work order ─► QUALITY CONTROL (CQ): checked / conforming / rejected quantities
                    │
                    ├─ conforming ─► the order can be completed and delivered
                    └─ defect found ─► NON-CONFORMITY (NC): analysis, corrective action, follow-up, closure
```

Every control and every NC is **numbered** (`CQ-2026-0001`, `NC-2026-0001`), **dated** and traced in the audit log. A non-conformity keeps a **timeline** of everything that happened to it.

---

## 1. Quality controls (contrôles)

**Where:** *Production › Qualité › Contrôles.*

![Controls: conformity rate, open and critical non-conformities](images/01-controls.png)

The tiles show the **number of controls**, the **conformity rate**, the **open NC** and the **critical NC**.

### Record a control

1. Click **Nouveau contrôle**.
2. Choose the **Ordre de fabrication** being checked, the **Type de contrôle** (*En cours de production* for in-process checks, *Final (réception)* for the finished goods, the default, or *Réception matières* for incoming materials; the type cannot be changed once saved), the **Contrôleur** (an operator) and the **Date du contrôle**.
3. Enter the **quantity controlled**, the **quantity conforming** and the **quantity rejected**.
4. Choose the **Statut**: *En attente* (planned), *En cours*, *Conforme* or *Non conforme*.
5. Notes, then **Enregistrer**.

![New control](images/02-new-control.png)

You can edit a control later (for instance to record the result of a planned one). Planned controls show on the **calendar** so the workshop knows what is coming.

**Linking to production.** An Administrator can require a **conforming control before a work order can be completed**, and can make SOFEM open a control automatically when an order finishes ([Production guide](../production/README.md#settings-that-drive-production)).

---

## 2. Non-conformities (NC)

**Where:** *Production › Qualité › Non-conformités.* The tab shows the number of NC still open.

![Non-conformities: defect, severity, status, work order, linked control, deadline](images/03-nc-list.png)

### Report a non-conformity

Anyone can report one; the quality roles then handle it.

1. Click **Nouvelle non-conformité**.
2. **Défaut constaté** (what is wrong, e.g. "Soudure poreuse").
3. **Gravité**: **Mineure**, **Majeure** or **Critique**. A critical NC is counted in the red tile and sorted first.
4. Link it to the **Ordre de fabrication** and, if relevant, to the **Contrôle** that found it. Name the **Responsable** (who will treat it).
5. **Description** and the proposed **Action corrective**.
6. **Enregistrer** (`NC-2026-0001`, status *Ouverte*).

![New non-conformity](images/04-new-nc.png)

SOFEM **warns about duplicates**: reporting the same defect on the same work order again asks you to confirm.

### Handle a non-conformity

Click the NC in the list.

![An NC: edit it, take charge, close it, read the history](images/05-nc-detail.png)

| Step | Button / field | Result |
|---|---|---|
| 1. Analyse | Complete the description, severity, responsible, **action corrective** | Saved on the NC |
| 2. Take charge | **Prendre en charge** | Status becomes **En cours** |
| 3. Fix | Carry out the corrective action | Keep the history up to date |
| 4. Close | **Clôturer** | Status becomes **Clôturée** |

The **Historique** at the bottom is the NC's timeline (created, taken in charge, edited, closed), with who and when.

An NC that is **not closed** (Ouverte or En cours) is counted in the menu badge and on the home page ("Non-conformités ouvertes"). The **Délai** column shows how long it has been open.

> If production had started when a work order was cancelled, SOFEM suggests opening an NC.

---

## 3. Quality figures

- **Pilotage › Analyses › Qualité**: trends of conformity and non-conformities.
- **Pilotage › Rapports**: monthly production and other reports ([Home guide](../home/README.md)).

![Reports](images/07-reports.png)

The Quality manager's menu is deliberately short: work orders (read), Qualité, delivery notes (read), Rapports and Analyses.

---

## Quick reference

| Action | Quality mgr | Manager | Supervisor | Others |
|---|:--:|:--:|:--:|---|
| Record / edit a control | ✔ | ✔ | ✔ | |
| Report an NC | ✔ | ✔ | ✔ | **Everyone** (workshop chief, operators, warehouse…) |
| Take charge of / close an NC | ✔ | ✔ | ✔ | |
| See planned controls | ✔ | ✔ | ✔ | Workshop chief |
| Quality analytics, reports | ✔ | ✔ | | Finance (reports) |

## Common messages

| Message | Cause | What to do |
|---|---|---|
| A confirmation about a duplicate NC | A similar NC is already open on that order | Open the existing one, or confirm if it is a different defect |
| "Terminer" refused on a work order | The company requires a conforming control first | Record a *Conforme* control for the order |

[← All departments](../README.md)
