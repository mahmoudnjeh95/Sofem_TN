// Canned data for the menu (contrast scanner, scripts/scan-samples/): pending approvals and overdue invoices, so the
// count badges (rows, workspace tabs, folded group headers) are measured in both themes, on every view.
export const SAMPLE = {
  '/api/approvals/pending-count': { count: 3 },
  '/api/factures/stats': { total: 12, brouillon: 2, total_ttc: 5000, total_paye: 3200, total_du: 1800, en_retard: 4 },
}

export const STATES = [
  ['/my-space (approvals badge on row and tab)', async () => {}],
  ['/sales/receivables (overdue badge on row and tab)', async () => {}],
]
