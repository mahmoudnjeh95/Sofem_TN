import {
  Activity, AlertTriangle, BookOpen, Building2, Boxes, Calculator, Calendar, CalendarRange, CheckCheck, Cog, Coins, CreditCard, Factory, FilePlus,
  FileText, Gauge, Handshake, HardHat, History, IdCard, KeyRound, Landmark, Layers, LayoutDashboard, LineChart, Lock, Package,
  PackageCheck, Percent, Puzzle, Radar, Receipt, ReceiptText, Send, Settings, ShieldCheck, ShoppingCart,
  SlidersHorizontal, Sun, Tag, Target, Truck, UserRound, Users, UsersRound, Wallet, Warehouse, Wrench, FileBarChart,
  ClipboardList, Sparkles, BadgePercent, Eraser, Undo2, FileMinus, Banknote, CalendarClock, FileCode2, Printer, LayoutTemplate, FileSpreadsheet, ListChecks, Clock, Hourglass, type LucideIcon } from 'lucide-react'
import type { BadgeKind } from './useNavBadges'

/** A routed page. `badge`: a to-do count shown on its menu row / tab (see useNavBadges). `tabLabelKey` is a shorter label used on its workspace tab (the full label stays for titles and Ctrl+K). */
export type NavItem = { id: string; labelKey: string; icon: LucideIcon; path: string; roles?: string[]; tabLabelKey?: string; badge?: BadgeKind }
/**
 * One sidebar row. A workspace (`tabs` set) gathers sibling pages behind a single row: it opens its first tab, and
 * each tab keeps its own URL so bookmarks, the back button and Ctrl+K still reach it directly.
 * `master`: master data (customers, suppliers, articles…), listed after the document flow, below a divider.
 */
export type NavEntry = NavItem & { tabs?: NavItem[]; master?: boolean }
/** `labelKey` null: the unlabelled home block at the top, which cannot be folded. */
export type NavGroup = { id: string; labelKey: string | null; items: NavEntry[] }

const item = (id: string, icon: LucideIcon, path: string, roles?: string[]): NavItem => ({ id, labelKey: `nav.i.${id}`, icon, path, roles })
/** Same page, with a short tab label `nav.t.<id>` (e.g. "Abandons" instead of "Abandons de créance"). */
const short = (i: NavItem): NavItem => ({ ...i, tabLabelKey: `nav.t.${i.id}` })
const master = (e: NavEntry): NavEntry => ({ ...e, master: true })
const workspace = (id: string, icon: LucideIcon, tabs: NavItem[]): NavEntry =>
  ({ id, labelKey: `nav.w.${id}`, icon, path: tabs[0].path, tabs })
const group = (id: string, items: NavEntry[], labelled = true): NavGroup => ({ id, labelKey: labelled ? `nav.${id}` : null, items })

// Order inside each module follows the business flow (quote → order → delivery → invoice), master data last.
export const NAV: NavGroup[] = [
  group('home', [
    item('dashboard', LayoutDashboard, '/'),
    workspace('myDay', Sun, [item('mySpace', UserRound, '/my-space'), { ...item('approvals', CheckCheck, '/approvals'), badge: 'approvals' }, item('calendar', Calendar, '/calendar')]),
    workspace('insights', Gauge, [item('monitor', Radar, '/monitor'), item('analytics', LineChart, '/analytics'), item('studio', Sparkles, '/studio', ['admin', 'manager', 'finance']), item('reports', FileBarChart, '/reports')]),
  ], false),
  group('sales', [
    item('quotes', FileText, '/sales/quotes'),
    item('orders', ClipboardList, '/sales/orders'),
    item('delivery', Truck, '/sales/delivery'),
    workspace('invoicing', Receipt, [short(item('invoices', Receipt, '/sales/invoices')), short(item('toInvoice', Hourglass, '/sales/to-invoice')), short(item('creditNotes', FileMinus, '/sales/credit-notes'))]),
    master(item('customers', Users, '/sales/customers')),
    master(item('pricing', Tag, '/sales/pricing')),
  ]),
  group('production', [
    { ...item('workOrders', Factory, '/production/work-orders'), badge: 'lateWorkOrders' },
    item('planning', CalendarRange, '/production/planning'),
    // Maintenance belongs to the machines it services, not between machines and people.
    workspace('machinesWs', Cog, [item('machines', Activity, '/production/machines'), item('maintenance', Wrench, '/production/maintenance')]),
    workspace('qualityWs', ShieldCheck, [short(item('quality', ShieldCheck, '/production/quality')), { ...item('nonConformities', AlertTriangle, '/production/non-conformities'), badge: 'openNonConformities' }]),
  ]),
  group('purchasing', [
    workspace('needs', Calculator, [item('mrp', Calculator, '/purchasing/mrp'), item('purchaseRequests', FilePlus, '/purchasing/requests')]),
    item('rfq', Send, '/purchasing/rfq'),
    item('purchaseOrders', ShoppingCart, '/purchasing/orders'),
    item('receipts', PackageCheck, '/purchasing/receipts'),
    item('purchaseInvoices', ReceiptText, '/purchasing/invoices'),
    master(item('suppliers', Handshake, '/purchasing/suppliers')),
  ]),
  group('stock', [
    workspace('stockLevels', Boxes, [{ ...item('inventory', Boxes, '/stock/inventory'), badge: 'lowStock' }, item('availability', Target, '/stock/availability')]),
    master(workspace('articles', Package, [
      { ...item('products', Package, '/stock/products'), badge: 'productsToComplete' },
      item('variants', Puzzle, '/stock/variants'),
      item('materials', Layers, '/stock/materials'),
    ])),
    master(item('warehouses', Warehouse, '/stock/warehouses')),
  ]),
  group('finance', [
    workspace('receivablesWs', Wallet, [
      { ...short(item('receivables', Wallet, '/sales/receivables')), badge: 'overdueInvoices' },
      item('collections', Banknote, '/sales/collections'),
      short(item('paymentPlans', CalendarClock, '/sales/payment-plans')),
      item('withholdings', BadgePercent, '/sales/withholdings'),
      short(item('writeoffs', Eraser, '/sales/write-offs')),
      short(item('refunds', Undo2, '/sales/refunds')),
    ]),
    item('supplierPayments', CreditCard, '/purchasing/payments'),
    // E-Facture (El Fatoora): TEIF files to upload on the TTN platform, and which invoices were submitted.
    item('eInvoice', FileCode2, '/finance/e-invoice'),
    workspace('bankCash', Landmark, [item('accounts', Landmark, '/finance/accounts'), item('treasury', Wallet, '/finance/treasury'), item('effects', Printer, '/finance/effects')]),
    workspace('spending', Coins, [item('expenses', ReceiptText, '/finance/expenses'), item('payroll', UsersRound, '/finance/payroll')]),
    workspace('taxClosing', Percent, [item('accounting', BookOpen, '/finance/accounting'), item('fixedAssets', Building2, '/finance/fixed-assets'), item('vat', Percent, '/finance/vat'), item('closing', Lock, '/finance/closing'), item('financialParams', SlidersHorizontal, '/finance/parameters')]),
  ]),
  // People: employee records (payroll identity) and shop-floor operators (an employee may be linked to one).
  // Opérateurs keeps its /production URL so bookmarks still work; salaries stay in Finance › Paie.
  group('people', [
    workspace('staff', IdCard, [item('employees', IdCard, '/people/employees'), item('attendance', Clock, '/people/attendance'), item('operators', HardHat, '/production/operators')]),
  ]),
  group('admin', [
    item('users', KeyRound, '/admin/users', ['admin']),
    workspace('config', Settings, [
      item('settings', Settings, '/admin/settings', ['admin']),
      item('invoiceTemplates', LayoutTemplate, '/admin/invoice-templates', ['admin']),
      item('dataHealth', ShieldCheck, '/admin/data-health', ['admin']),
      { ...item('jobs', ListChecks, '/admin/jobs', ['admin']), badge: 'failedJobs' },
      // Bringing a company's existing data in: customers, suppliers, stock (opening quantities), catalogue.
      item('dataImport', FileSpreadsheet, '/admin/import'),
      item('operationTypes', SlidersHorizontal, '/admin/operation-types', ['admin']),
    ]),
    // The audit trail (logins, IPs, every change) is admin-only on the backend (/api/auth/activity-logs).
    item('activity', History, '/activity', ['admin']),
  ]),
]

/**
 * Pages each office role may open (lower-case role → nav item ids). Mirrors the legacy UI's
 * RBAC_CONFIG (frontend/admin/js/core.js) and the backend role guards. ADMIN sees everything,
 * MANAGER everything but admin-only pages (`roles` on the item). OPERATOR has no menu: it only
 * reaches /operator. A role missing here sees the dashboard and its own space only.
 */
export const ROLE_PAGES: Record<string, string[]> = {
  chef_atelier: ['calendar', 'monitor', 'workOrders', 'planning', 'machines', 'maintenance', 'operators', 'delivery', 'inventory',
    'warehouses', 'availability', 'mrp', 'materials', 'purchaseRequests', 'expenses'],
  warehouse_manager: ['inventory', 'warehouses', 'availability', 'mrp', 'materials', 'products', 'variants', 'purchaseRequests', 'rfq',
    'purchaseOrders', 'receipts', 'purchaseInvoices', 'suppliers', 'delivery', 'expenses', 'dataImport'],
  quality_manager: ['workOrders', 'quality', 'nonConformities', 'delivery', 'reports', 'analytics'],
  finance: ['quotes', 'orders', 'invoices', 'toInvoice', 'creditNotes', 'customers', 'pricing', 'receivables', 'collections', 'paymentPlans',
    'withholdings', 'writeoffs', 'refunds', 'purchaseInvoices', 'supplierPayments', 'eInvoice', 'accounts', 'treasury', 'effects', 'expenses', 'payroll',
  'employees', 'accounting', 'fixedAssets', 'vat', 'closing', 'financialParams', 'reports', 'analytics', 'studio', 'approvals', 'dataImport'],
  supervisor: ['calendar', 'monitor', 'workOrders', 'delivery', 'inventory', 'materials', 'quality', 'nonConformities', 'approvals', 'expenses', 'attendance'],
}
const EVERY_OFFICE_ROLE = new Set(['dashboard', 'mySpace'])

const allowed = (i: NavItem, role: string) => {
  const r = role.toLowerCase()
  if (i.roles && !i.roles.includes(r)) return false
  if (r === 'admin' || r === 'manager') return true
  if (r === 'operator' || !r) return false
  return EVERY_OFFICE_ROLE.has(i.id) || (ROLE_PAGES[r] ?? []).includes(i.id)
}
/** True when `role` may open the page owning `pathname` (detail and form routes included). */
export function canOpen(pathname: string, role: string): boolean {
  const page = itemForPath(pathname)
  return !page || allowed(page, role)
}

/** Every routed page (workspace tabs flattened), in menu order. */
export const allItems = (): NavItem[] => NAV.flatMap((g) => g.items.flatMap((e) => e.tabs ?? [e]))
/** Every sidebar row (workspaces and plain pages). */
export const allEntries = (): NavEntry[] => NAV.flatMap((g) => g.items)

/** Groups as a role sees them: hidden pages removed, workspaces left with no tab removed, then empty groups removed. */
export function visibleGroups(role: string): NavGroup[] {
  return NAV.map((g) => ({
    ...g,
    items: g.items
      .map((e) => (e.tabs ? { ...e, tabs: e.tabs.filter((t) => allowed(t, role)) } : e))
      .filter((e) => (e.tabs ? e.tabs.length > 0 : allowed(e, role)))
      .map((e) => (e.tabs ? { ...e, path: e.tabs[0].path } : e)),
  })).filter((g) => g.items.length > 0)
}

const owns = (path: string, clean: string) => path === clean || (path !== '/' && clean.startsWith(path + '/'))
const cleanPath = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname)

/** Page owning a route: exact match, or a nested route under the page's path (e.g. /sales/quotes/3). */
export function itemForPath(pathname: string): NavItem | undefined {
  const clean = cleanPath(pathname)
  return allItems().find((i) => owns(i.path, clean))
}

/** Sidebar row owning a route: the workspace holding the page, or the page itself. */
export function entryForPath(pathname: string): NavEntry | undefined {
  const page = itemForPath(pathname)
  if (!page) return undefined
  return allEntries().find((e) => e.id === page.id || e.tabs?.some((t) => t.id === page.id))
}

/** True when the route is a workspace tab's own list page (not a detail or form under it). */
export const isTabRoot = (pathname: string, entry: NavEntry) => !!entry.tabs?.some((t) => t.path === cleanPath(pathname))

/** Sidebar row or page by id (favourites may hold either). */
export const findNav = (id: string): NavItem | undefined => allEntries().find((e) => e.id === id) ?? allItems().find((i) => i.id === id)
