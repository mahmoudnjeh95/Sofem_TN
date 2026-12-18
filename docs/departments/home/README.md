# Home, My day and Insights: user guide

[← All departments](../README.md)

The top of the menu is shared by every office role: **Tableau de bord** (dashboard), **Ma journée** (*Mon espace*, *Approbations*, *Calendrier*) and **Pilotage** (*Monitoring*, *Analyses*, *Rapports*). What each role sees inside them depends on its rights (a Finance user sees money tiles, a workshop chief sees production).

> Screenshots come from a demo database, signed in as a Manager. The interface is French by default.

## Finding your way

- **Menu groups** on the left: *Ventes*, *Production*, *Achats*, *Stock*, *Finance*, *Personnel*, *Administration*. Click a group to fold or open it. A row with several **tabs** (for example *Comptes clients*) opens its first tab; the tabs are at the top of the page.
- **Badges** on menu rows count things waiting for you (late work orders, open non-conformities, products to complete, products under minimum stock, overdue invoices, approvals).
- **Aller à une page ou une action… (Ctrl K)**: the search box at the top is a **command palette**. Press **Ctrl + K**, type a page name, and press Enter.
- **Your name** (top right) opens your menu: language (French, English or Arabic; the choice is remembered in this browser), change password, sign out. After a period of **inactivity** (a company setting) you are signed out automatically.

---

## 1. Dashboard (tableau de bord)

![Dashboard](images/01-dashboard.png)

**"À traiter" (needs attention):** the list of things to do, each a link: overdue invoices, requests waiting for approval, open non-conformities, draft invoices to issue, products to complete, and similar.

**Tiles** (depending on role): **net revenue this month (HT)** compared with last month (net of credit notes), **collected this month**, **treasury** (all accounts), **active work orders**, **urgent**, **stock alerts**, **late**.

**Lower sections:** **Ordres à surveiller** (late or urgent orders), **Stocks sous le minimum**, **Échéances fiscales et sociales** (the monthly return due on the 28th, social security…), and the **work orders created per month** chart.

Click **Tout voir** on a section to open its page. The page says when it was last updated; it refreshes by itself.

---

## 2. My day (Ma journée)

### Mon espace

![My space](images/02-my-space.png)

- **Profil**: your name, role, the operator linked to your account.
- **Notifications**: alerts concerning your role (open non-conformities, maintenance this week, late orders…). **Marquer comme lu** per item, or **Tout marquer comme lu**.
- **Mes tâches** and **Alertes sur mes tâches**: what is assigned to you.
- **Approbations en attente**: shortcut to what you must approve.

### Approbations

![Approvals](images/03-approvals.png)

Documents **parked** because their amount is above someone's approval ceiling wait here (tabs *En attente*, *Historique*, *Toutes*). Click one to see who asked and why, open the document, then **Approuver** or **Refuser**. See the [Finance guide](../finance/06-roles-controls-troubleshooting.md#approvals-documents-above-a-roles-ceiling). Available to Manager, Supervisor and Finance.

### Calendrier

![Calendar](images/04-calendar.png)

One calendar for the whole company: **work orders** (due dates), **purchase requests**, **purchase orders** (expected delivery), **goods receipts**, **quality controls**, **maintenance** and **planning** slots. Switch between **Mois** (month) and **Agenda** (list), move with the arrows or **Aujourd'hui**, and tick or untick the coloured categories to filter. Click an item to open its document.

---

## 3. Insights (Pilotage)

### Monitoring: the workshop live

![Monitoring](images/05-monitor.png)

A live board for the workshop: **machines** with their status (operational, in maintenance, broken), **orders in progress** with their progress, completion rate, operators in post, and alerts (a machine in maintenance, late orders). **Actualiser** refreshes it; **Gérer les machines** opens the machines page. The Workshop chief and the Supervisor use it all day.

### Analyses

![Analytics](images/06-analytics.png)

Tabs: **Vue d'ensemble** (overview), **Production**, **Achats**, **Mouvements de stock**, **Fournisseurs**, **Qualité**, **Opérateurs**, **Trésorerie**, **OEE** (machine efficiency), **Matériaux (CMUP)** (average cost of materials), **Alertes**. They give revenue, margin, orders, purchases, supplier performance, conformity rates, cash flow and trends over a chosen period, with a comparison to the previous period. Available to Manager, Quality manager and Finance.

### Rapports

![Reports](images/07-reports.png)

Ready-made reports, chosen in the catalogue on the left:

| Report | Content |
|---|---|
| **Production mensuelle** | Work orders created and finished over the last 12 months |
| **Performance des opérateurs** | Operations, finished steps and average duration per active operator |
| **Alertes de stock** | Materials whose stock is under the minimum |


---

## Who sees what

| Page | Manager | Finance | Workshop chief | Warehouse mgr | Quality mgr | Supervisor |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| Dashboard, My space | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Approvals | ✔ | ✔ | | | | ✔ |
| Calendar | ✔ | | ✔ | | | ✔ |
| Monitoring | ✔ | | ✔ | | | ✔ |
| Analytics | ✔ | ✔ | | | ✔ | |
| Reports | ✔ | ✔ | | | ✔ | |

[← All departments](../README.md)
