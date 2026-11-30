// Canned data for the menu (contrast scanner, scripts/scan-samples/): approvals, overdue invoices, low stock, late work
// orders and open non-conformities, so the count badges (rows, workspace tabs, folded group headers) are measured in
// both themes, on every view.
export const SAMPLE = {
  '/api/approvals/pending-count': { count: 3 },
  '/api/factures/stats': { total: 12, brouillon: 2, total_ttc: 5000, total_paye: 3200, total_du: 1800, en_retard: 4 },
  '/api/inventory/low-stock-count': { count: 5 },
  '/api/of/late-count': { count: 2 },
  '/api/qualite/nc/open-count': { count: 1 },
}

export const STATES = [
  ['/my-space (approvals badge on row and tab)', async () => {}],
  ['/sales/receivables (overdue badge on row and tab)', async () => {}],
  ['/stock/availability (low-stock badge on row and tab)', async () => {}],
]
