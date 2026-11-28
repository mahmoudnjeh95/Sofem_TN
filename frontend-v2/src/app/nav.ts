import {
  Activity, AlertTriangle, Boxes, Calculator, Calendar, CalendarRange, CheckCheck, CreditCard, Factory, FilePlus,
  FileText, Handshake, HardHat, History, KeyRound, Landmark, Layers, LayoutDashboard, LineChart, Lock, Package,
  PackageCheck, Percent, Puzzle, Radar, Receipt, ReceiptText, Send, Settings, ShieldCheck, ShoppingCart,
  SlidersHorizontal, Tag, Target, Truck, UserRound, Users, UsersRound, Wallet, Warehouse, Wrench, FileBarChart,
  ClipboardList, BadgePercent, Eraser, Undo2, FileMinus, Banknote, CalendarClock, type LucideIcon,
} from 'lucide-react'

export type NavItem = { id: string; labelKey: string; icon: LucideIcon; path: string; roles?: string[] }
export type NavGroup = { id: string; labelKey: string; items: NavItem[] }

const item = (id: string, icon: LucideIcon, path: string, roles?: string[]): NavItem => ({ id, labelKey: `nav.i.${id}`, icon, path, roles })
const group = (id: string, items: NavItem[]): NavGroup => ({ id, labelKey: `nav.${id}`, items })

export const NAV: NavGroup[] = [
  group('monitoring', [
    item('dashboard', LayoutDashboard, '/'),
    item('mySpace', UserRound, '/my-space'),
    item('monitor', Radar, '/monitor'),
    item('calendar', Calendar, '/calendar'),
    item('approvals', CheckCheck, '/approvals'),
    item('analytics', LineChart, '/analytics'),
    item('reports', FileBarChart, '/reports'),
    item('activity', History, '/activity'),
  ]),
  group('sales', [
    item('quotes', FileText, '/sales/quotes'),
    item('orders', ClipboardList, '/sales/orders'),
    item('delivery', Truck, '/sales/delivery'),
    item('invoices', Receipt, '/sales/invoices'),
    item('receivables', Wallet, '/sales/receivables'),
    item('collections', Banknote, '/sales/collections'),
    item('paymentPlans', CalendarClock, '/sales/payment-plans'),
    item('creditNotes', FileMinus, '/sales/credit-notes'),
    item('withholdings', BadgePercent, '/sales/withholdings'),
    item('writeoffs', Eraser, '/sales/write-offs'),
    item('refunds', Undo2, '/sales/refunds'),
    item('customers', Users, '/sales/customers'),
    item('pricing', Tag, '/sales/pricing'),
  ]),
  group('production', [
    item('workOrders', Factory, '/production/work-orders'),
    item('planning', CalendarRange, '/production/planning'),
    item('machines', Activity, '/production/machines'),
    item('maintenance', Wrench, '/production/maintenance'),
    item('operators', HardHat, '/production/operators'),
    item('quality', ShieldCheck, '/production/quality'),
    item('nonConformities', AlertTriangle, '/production/non-conformities'),
  ]),
  group('purchasing', [
    item('mrp', Calculator, '/purchasing/mrp'),
    item('purchaseRequests', FilePlus, '/purchasing/requests'),
    item('purchaseOrders', ShoppingCart, '/purchasing/orders'),
    item('receipts', PackageCheck, '/purchasing/receipts'),
    item('rfq', Send, '/purchasing/rfq'),
    item('purchaseInvoices', ReceiptText, '/purchasing/invoices'),
    item('supplierPayments', CreditCard, '/purchasing/payments'),
    item('suppliers', Handshake, '/purchasing/suppliers'),
  ]),
  group('stock', [
    item('inventory', Boxes, '/stock/inventory'),
    item('warehouses', Warehouse, '/stock/warehouses'),
    item('availability', Target, '/stock/availability'),
    item('materials', Layers, '/stock/materials'),
    item('products', Package, '/stock/products'),
    item('variants', Puzzle, '/stock/variants'),
  ]),
  group('finance', [
    item('accounts', Landmark, '/finance/accounts'),
    item('expenses', ReceiptText, '/finance/expenses'),
    item('payroll', UsersRound, '/finance/payroll'),
    item('closing', Lock, '/finance/closing'),
    item('treasury', Wallet, '/finance/treasury'),
    item('vat', Percent, '/finance/vat'),
  ]),
  group('admin', [
    item('settings', Settings, '/admin/settings', ['admin']),
    item('users', KeyRound, '/admin/users', ['admin']),
    item('operationTypes', SlidersHorizontal, '/admin/operation-types', ['admin']),
  ]),
]

export const allItems = (): NavItem[] => NAV.flatMap((g) => g.items)

export function visibleGroups(role: string): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.roles || i.roles.includes(role)) })).filter((g) => g.items.length > 0)
}

/** Nav item owning a route: exact match, or a nested route under the item's path (e.g. /sales/quotes/3). */
export function itemForPath(pathname: string): NavItem | undefined {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return allItems().find((i) => i.path === clean || (i.path !== '/' && clean.startsWith(i.path + '/')))
}
