# SOFEM user guides by department

🇫🇷 Version française : [fr/README.md](fr/README.md)

Step-by-step guides with screenshots and how-tos, one folder per department. Each guide is a Markdown file (`README.md`) next to its `images/` folder, and is also available as a PDF in [`pdf/`](pdf/). The PDFs are not kept in git: build them with `node scripts/build_guide_pdfs.cjs` (needs pandoc and Playwright).

| Department | Guide | PDF | What it covers |
|---|---|---|---|
| **Home, My day, Insights** | [home/](home/README.md) | [PDF](pdf/Home-and-Insights.pdf) | Dashboard, notifications, approvals, calendar, monitoring, analytics, reports |
| **Sales** | [sales/](sales/README.md) | [PDF](pdf/Sales.pdf) | Customers, quotes, orders, delivery notes, pricing |
| **Production** | [production/](production/README.md) | [PDF](pdf/Production.pdf) | Work orders, operations, planning, machines, maintenance |
| **Quality** | [quality/](quality/README.md) | [PDF](pdf/Quality.pdf) | Controls, non-conformities, corrective actions |
| **Purchasing** | [purchasing/](purchasing/README.md) | [PDF](pdf/Purchasing.pdf) | MRP, purchase requests, RFQ, purchase orders, receipts, suppliers |
| **Stock** | [stock/](stock/README.md) | [PDF](pdf/Stock.pdf) | Inventory, availability, materials, products and BOM, variants, warehouses, lot traceability |
| **Finance** | [finance/](finance/README.md) | [PDF](pdf/Finance.pdf) | 40+ cases: receivables, payables, treasury, expenses, payroll, accounting, tax, month-end close |
| **People** | [people/](people/README.md) | [PDF](pdf/People.pdf) | Employees, operators, logins, attendance |
| **Shop floor (operators)** | [operator/](operator/README.md) | [PDF](pdf/Shop-floor-Operators.pdf) | The operator screen: start, pause, finish, report a problem |
| **Administration** | [administration/](administration/README.md) | [PDF](pdf/Administration.pdf) | Users, roles, MFA, settings, templates, operation types, audit, platform operations |

**Everything in one file:** [SOFEM-User-Guide.pdf](pdf/SOFEM-User-Guide.pdf).

## How the departments work together

```
Sales ──► order ──► Production ──► Quality ──► delivery ──► invoice ──► Finance (payment, accounting, tax)
                       │  ▲
          materials    ▼  │ stock
                 Purchasing ◄──► Stock
People: employees and operators ──► payroll (Finance) and work assignment (Production)
Administration: users, roles, settings, audit for all of the above
```

The screenshots come from a demo database with fictitious data. The interface is French by default; the **FR / EN / عربي** switch on the welcome page (or your name's menu) changes the language. In Arabic the interface runs right to left; amounts, document numbers and phone numbers stay in Latin digits. Some Finance cases (supplier credit notes, issued cheques, opening balances, cash-flow forecast) exist only in the legacy `/admin` interface; the guides say so where it applies.
