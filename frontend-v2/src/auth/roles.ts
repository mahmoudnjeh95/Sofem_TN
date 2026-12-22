export const isManager = (role?: string) => role === 'ADMIN' || role === 'MANAGER'

/** Every role but the shop-floor OPERATOR uses the office app (its menu is filtered per role, see nav.ts ROLE_PAGES). */
export const isOfficeRole = (role?: string) => !!role && role.toUpperCase() !== 'OPERATOR'

/**
 * Roles the backend lets call the endpoints the shell and "My space" poll in the background
 * (mirror of backend/access_policy.py; backend/tests/test_access_policy.py fails if they drift).
 * A role outside a list never sends that request: no 403 noise, no half-broken widget.
 */
export const API_ROLES = {
  approvals: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'FINANCE'],                                   // GET /api/approvals, /pending-count
  invoiceStats: ['ADMIN', 'MANAGER', 'FINANCE'],                                              // GET /api/factures/stats
  lateWorkOrders: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER', 'QUALITY_MANAGER'],      // GET /api/of/late-count
  notifications: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER', 'QUALITY_MANAGER', 'FINANCE'], // GET /api/notifications
  lowStock: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER'],          // GET /api/inventory/low-stock-count
  openNonConformities: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'QUALITY_MANAGER'],                 // GET /api/qualite/nc/open-count
  taxCalendar: ['ADMIN', 'MANAGER', 'FINANCE'],                                               // GET /api/tva/calendrier (dashboard)
  productsToComplete: ['ADMIN', 'MANAGER'],                                                    // GET /api/produits/a-completer/count
  operatorScreens: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER', 'OPERATOR'],            // GET /api/dashboard/operator/{id}/…
  failedJobs: ['ADMIN'],                                                                       // GET /api/admin/jobs (failed count in the menu)
  suppliers: ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER', 'FINANCE'],                             // GET /api/fournisseurs (MRP supplier column)
} as const

export type ApiKey = keyof typeof API_ROLES
/** True when `role` (any case) may call the endpoints behind `key`. */
export const mayCall = (key: ApiKey, role?: string | null) =>
  !!role && (API_ROLES[key] as readonly string[]).includes(role.toUpperCase())
