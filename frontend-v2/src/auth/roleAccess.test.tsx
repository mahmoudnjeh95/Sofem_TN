/**
 * "Each role sees only what is for it", on the frontend side:
 *   - the exact menu of every role is frozen here (a page appearing or vanishing must be a decision);
 *   - sensitive pages (users, settings, payroll, treasury…) are listed with the only roles allowed;
 *   - detail and form routes follow their page (no typing /sales/invoices/9 to get around the menu);
 *   - background requests (badges, "My space") are only sent by roles the backend serves.
 * The backend side of the same contract: backend/tests/test_access_policy.py (it reads nav.ts and roles.ts).
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createQueryClient } from '../lib/queryClient'
import { mockApi } from '../test/mockApi'
import { allItems, canOpen, visibleGroups } from '../app/nav'
import { useNavBadges } from '../app/useNavBadges'
import { API_ROLES, isManager, isOfficeRole, mayCall, type ApiKey } from './roles'

const ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER', 'WAREHOUSE_MANAGER', 'QUALITY_MANAGER', 'FINANCE', 'OPERATOR'] as const
const pages = (role: string) => visibleGroups(role.toLowerCase()).flatMap((g) => g.items.flatMap((e) => (e.tabs ? e.tabs.map((t) => t.id) : [e.id])))
const pathOf = (id: string) => allItems().find((i) => i.id === id)!.path

// ── 1. Frozen menu per role ────────────────────────────────────────────────────────────────────
const EVERYTHING = allItems().map((i) => i.id)
const ADMIN_PAGES = ['users', 'settings', 'invoiceTemplates', 'dataHealth', 'jobs', 'operationTypes', 'activity']
const MENU: Record<(typeof ROLES)[number], string[]> = {
  ADMIN: EVERYTHING,
  MANAGER: EVERYTHING.filter((id) => !ADMIN_PAGES.includes(id)),
  SUPERVISOR: ['dashboard', 'mySpace', 'approvals', 'calendar', 'monitor', 'delivery', 'workOrders', 'quality', 'nonConformities',
    'inventory', 'materials', 'expenses', 'attendance'],
  CHEF_ATELIER: ['dashboard', 'mySpace', 'calendar', 'monitor', 'delivery', 'workOrders', 'planning', 'machines', 'maintenance', 'mrp',
    'purchaseRequests', 'inventory', 'availability', 'materials', 'warehouses', 'expenses', 'operators'],
  WAREHOUSE_MANAGER: ['dashboard', 'mySpace', 'delivery', 'mrp', 'purchaseRequests', 'rfq', 'purchaseOrders', 'receipts',
    'purchaseInvoices', 'suppliers', 'inventory', 'availability', 'products', 'variants', 'materials', 'warehouses', 'expenses', 'dataImport'],
  QUALITY_MANAGER: ['dashboard', 'mySpace', 'analytics', 'reports', 'delivery', 'workOrders', 'quality', 'nonConformities'],
  FINANCE: ['dashboard', 'mySpace', 'approvals', 'analytics', 'studio', 'reports', 'quotes', 'orders', 'invoices', 'toInvoice', 'creditNotes', 'customers',
    'pricing', 'purchaseInvoices', 'receivables', 'collections', 'paymentPlans', 'withholdings', 'writeoffs', 'refunds',
  'supplierPayments', 'eInvoice', 'accounts', 'treasury', 'effects', 'expenses', 'payroll', 'accounting', 'fixedAssets', 'vat', 'closing', 'financialParams', 'employees', 'dataImport'],
  OPERATOR: [],
}

describe.each(ROLES)('menu of %s', (role) => {
  test('is exactly the frozen list', () => {
    expect([...pages(role)].sort()).toEqual([...MENU[role]].sort())
  })
  test('role name is case-insensitive', () => {
    expect(pages(role.toLowerCase())).toEqual(pages(role))
  })
  test.each(EVERYTHING)(`page %s opens only if it is in the menu`, (id) => {
    expect(canOpen(pathOf(id), role.toLowerCase())).toBe(MENU[role].includes(id))
  })
})

// ── 2. Sensitive pages: the only roles that may open them ──────────────────────────────────────
const ONLY: Record<string, string[]> = {
  users: ['ADMIN'], settings: ['ADMIN'], operationTypes: ['ADMIN'], activity: ['ADMIN'], jobs: ['ADMIN'],
  payroll: ['ADMIN', 'MANAGER', 'FINANCE'], employees: ['ADMIN', 'MANAGER', 'FINANCE'],
  treasury: ['ADMIN', 'MANAGER', 'FINANCE'], accounts: ['ADMIN', 'MANAGER', 'FINANCE'], vat: ['ADMIN', 'MANAGER', 'FINANCE'],
  closing: ['ADMIN', 'MANAGER', 'FINANCE'], invoices: ['ADMIN', 'MANAGER', 'FINANCE'], quotes: ['ADMIN', 'MANAGER', 'FINANCE'],
  customers: ['ADMIN', 'MANAGER', 'FINANCE'], pricing: ['ADMIN', 'MANAGER', 'FINANCE'], supplierPayments: ['ADMIN', 'MANAGER', 'FINANCE'], eInvoice: ['ADMIN', 'MANAGER', 'FINANCE'],
  purchaseInvoices: ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER', 'FINANCE'],
  approvals: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'FINANCE'],
  planning: ['ADMIN', 'MANAGER', 'CHEF_ATELIER'], machines: ['ADMIN', 'MANAGER', 'CHEF_ATELIER'],
  maintenance: ['ADMIN', 'MANAGER', 'CHEF_ATELIER'], operators: ['ADMIN', 'MANAGER', 'CHEF_ATELIER'],
  quality: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'QUALITY_MANAGER'], nonConformities: ['ADMIN', 'MANAGER', 'SUPERVISOR', 'QUALITY_MANAGER'],
  suppliers: ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER'], purchaseOrders: ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER'],
  products: ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER'], variants: ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER'],
  studio: ['ADMIN', 'MANAGER', 'FINANCE'],
  attendance: ['ADMIN', 'MANAGER', 'SUPERVISOR'],
  reports: ['ADMIN', 'MANAGER', 'QUALITY_MANAGER', 'FINANCE'], analytics: ['ADMIN', 'MANAGER', 'QUALITY_MANAGER', 'FINANCE'],
}
describe.each(Object.entries(ONLY))('sensitive page %s', (id, allowed) => {
  test.each(ROLES)('%s', (role) => {
    expect(pages(role).includes(id)).toBe(allowed.includes(role))
  })
})

// ── 3. Detail / form routes follow their page ──────────────────────────────────────────────────
const DEEP: [string, string[]][] = [
  ['/sales/invoices/9', ['ADMIN', 'MANAGER', 'FINANCE']],
  ['/sales/invoices/new', ['ADMIN', 'MANAGER', 'FINANCE']],
  ['/sales/quotes/3/edit', ['ADMIN', 'MANAGER', 'FINANCE']],
  ['/finance/payroll/2026-11', ['ADMIN', 'MANAGER', 'FINANCE']],
  ['/purchasing/orders/4', ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER']],
  ['/purchasing/invoices/7', ['ADMIN', 'MANAGER', 'WAREHOUSE_MANAGER', 'FINANCE']],
  ['/production/work-orders/12', ['ADMIN', 'MANAGER', 'SUPERVISOR', 'CHEF_ATELIER', 'QUALITY_MANAGER']],
  ['/production/machines/5', ['ADMIN', 'MANAGER', 'CHEF_ATELIER']],
  ['/production/non-conformities/8', ['ADMIN', 'MANAGER', 'SUPERVISOR', 'QUALITY_MANAGER']],
  ['/admin/users/3', ['ADMIN']],
  ['/admin/settings/', ['ADMIN']],
  ['/activity', ['ADMIN']],
]
describe.each(DEEP)('deep link %s', (path, allowed) => {
  test.each(ROLES)('%s', (role) => {
    expect(canOpen(path, role.toLowerCase())).toBe(allowed.includes(role))
  })
})

test('a lookalike path does not borrow a page (/sales/invoicesX is not /sales/invoices)', () => {
  expect(canOpen('/sales/invoicesX', 'chef_atelier')).toBe(true) // unknown route → the router shows "not found"
  expect(canOpen('/sales/invoices', 'chef_atelier')).toBe(false)
})
test('an unknown or legacy role gets the empty shell only (dashboard, My space): no business page', () => {
  // The backend refuses these roles on every endpoint anyway (auth.decode_token / RBAC_ROLES).
  expect(pages('')).toEqual([])
  for (const role of ['', 'user', 'quality', 'purchase', 'root', 'Admin ']) {
    expect(pages(role).filter((id) => id !== 'dashboard' && id !== 'mySpace')).toEqual([])
    expect(canOpen('/sales/invoices', role)).toBe(false)
    expect(canOpen('/admin/users', role)).toBe(false)
  }
})
test('the operator has no office page at all', () => {
  for (const id of EVERYTHING) expect(canOpen(pathOf(id), 'operator')).toBe(false)
})
test('dashboard and My space are for every office role', () => {
  for (const role of ROLES.filter((r) => r !== 'OPERATOR')) expect(pages(role).slice(0, 2)).toEqual(['dashboard', 'mySpace'])
})
test('isManager / isOfficeRole', () => {
  expect(ROLES.filter((r) => isManager(r))).toEqual(['ADMIN', 'MANAGER'])
  expect(ROLES.filter((r) => isOfficeRole(r))).toEqual(ROLES.filter((r) => r !== 'OPERATOR'))
  expect(isOfficeRole('')).toBe(false)
  expect(isOfficeRole(undefined)).toBe(false)
  expect(isOfficeRole('operator')).toBe(false)
})

// ── 4. Background requests ─────────────────────────────────────────────────────────────────────
describe.each(Object.keys(API_ROLES) as ApiKey[])('mayCall(%s)', (key) => {
  test.each(ROLES)('%s', (role) => {
    const yes = (API_ROLES[key] as readonly string[]).includes(role)
    expect(mayCall(key, role)).toBe(yes)
    expect(mayCall(key, role.toLowerCase())).toBe(yes)
  })
  test('no role, no call', () => {
    expect(mayCall(key, undefined)).toBe(false)
    expect(mayCall(key, null)).toBe(false)
    expect(mayCall(key, '')).toBe(false)
    expect(mayCall(key, 'USER')).toBe(false)
  })
  test('ADMIN may always call', () => expect(mayCall(key, 'ADMIN')).toBe(true))
})
test('the shop floor only ever polls its own operator screens', () => {
  const keys = (Object.keys(API_ROLES) as ApiKey[]).filter((k) => mayCall(k, 'OPERATOR'))
  expect(keys).toEqual(['operatorScreens'])
})

const BADGE_ENDPOINTS: Record<string, ApiKey> = {
  '/api/approvals/pending-count': 'approvals',
  '/api/factures/stats': 'invoiceStats',
  '/api/of/late-count': 'lateWorkOrders',
  '/api/qualite/nc/open-count': 'openNonConformities',
  '/api/inventory/low-stock-count': 'lowStock',
  '/api/produits/a-completer/count': 'productsToComplete',
  '/api/admin/jobs': 'failedJobs',
}
afterEach(() => vi.unstubAllGlobals())
test.each(ROLES)('menu badges of %s only ask what the role may read', async (role) => {
  const calls = mockApi({
    'GET /api/approvals/pending-count': { count: 2 },
    'GET /api/factures/stats': { en_retard: 1 },
    'GET /api/of/late-count': { count: 3 },
    'GET /api/qualite/nc/open-count': { count: 4 },
    'GET /api/inventory/low-stock-count': { count: 5 },
    'GET /api/produits/a-completer/count': { count: 6 },
    'GET /api/admin/jobs': { stats: { counts: { failed: 2 } }, jobs: [] },
  })
  const client = createQueryClient({ retry: false })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  renderHook(() => useNavBadges(role), { wrapper })
  const expected = Object.entries(BADGE_ENDPOINTS).filter(([, k]) => mayCall(k, role)).map(([p]) => p).sort()
  await waitFor(() => expect([...new Set(calls.map((c) => c.path))].sort()).toEqual(expected))
  // and nothing else, ever
  for (const c of calls) expect(BADGE_ENDPOINTS[c.path] && mayCall(BADGE_ENDPOINTS[c.path], role)).toBe(true)
})
