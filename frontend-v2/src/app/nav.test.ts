import fr from '../i18n/fr.json'
import en from '../i18n/en.json'
import { NAV, allEntries, allItems, entryForPath, isTabRoot, itemForPath, visibleGroups } from './nav'

test('page paths and all ids (pages and workspaces) are unique', () => {
  const items = allItems()
  expect(new Set(items.map((i) => i.path)).size).toBe(items.length)
  const ids = [...items.map((i) => i.id), ...allEntries().filter((e) => e.tabs).map((e) => e.id)]
  expect(new Set(ids).size).toBe(ids.length)
})
test('every label key exists in fr and en', () => {
  const keys = NAV.flatMap((g) => [
    ...(g.labelKey ? [g.labelKey] : []),
    ...g.items.flatMap((e) => [e.labelKey, ...(e.tabs ?? []).flatMap((t) => [t.labelKey, ...(t.tabLabelKey ? [t.tabLabelKey] : [])])]),
  ])
  for (const k of keys) { expect(fr).toHaveProperty([k]); expect(en).toHaveProperty([k]) }
})
test('the sidebar stays short: at most 7 rows per group, 32 in all', () => {
  for (const g of NAV) expect(g.items.length).toBeLessThanOrEqual(7)
  expect(allEntries().length).toBeLessThanOrEqual(32)
})
test('a workspace has at least two tabs and opens its first one', () => {
  for (const e of allEntries().filter((x) => x.tabs)) {
    expect(e.tabs!.length).toBeGreaterThanOrEqual(2)
    expect(e.path).toBe(e.tabs![0].path)
  }
})
test('admin-only items are hidden for non-admins', () => {
  const ids = (role: string) => visibleGroups(role).flatMap((g) => g.items.map((i) => i.id))
  expect(ids('admin')).toContain('users')
  expect(ids('operator')).not.toContain('users')
})
test('empty groups are dropped', () => {
  expect(visibleGroups('operator').every((g) => g.items.length > 0)).toBe(true)
})

describe('itemForPath', () => {
  test('matches exact and nested routes to their nav item', () => {
    expect(itemForPath('/sales/quotes')?.id).toBe('quotes')
    expect(itemForPath('/sales/quotes/3')?.id).toBe('quotes')
    expect(itemForPath('/sales/quotes/new')?.id).toBe('quotes')
  })
  test('the dashboard only matches the root', () => {
    expect(itemForPath('/')?.id).toBe('dashboard')
    expect(itemForPath('/nowhere')).toBeUndefined()
  })
  test('does not confuse sibling prefixes', () => {
    expect(itemForPath('/sales/quotes-archive')).toBeUndefined()
  })
})

describe('entryForPath', () => {
  test('operators sit with employees under Personnel; maintenance with machines', () => {
    expect(entryForPath('/production/operators')?.id).toBe('staff')
    expect(entryForPath('/people/employees')?.id).toBe('staff')
    expect(entryForPath('/production/maintenance')?.id).toBe('machinesWs')
    expect(NAV.find((g) => g.items.some((e) => e.id === 'staff'))?.id).toBe('people')
  })
  test('a workspace tab and the routes under it belong to the workspace row', () => {
    expect(entryForPath('/sales/collections')?.id).toBe('receivablesWs')
    expect(entryForPath('/sales/credit-notes/4')?.id).toBe('invoicing')
    expect(entryForPath('/sales/quotes/4')?.id).toBe('quotes')
  })
  test('tabs show on list pages only', () => {
    const ws = entryForPath('/sales/invoices')!
    expect(isTabRoot('/sales/invoices', ws)).toBe(true)
    expect(isTabRoot('/sales/invoices/', ws)).toBe(true)
    expect(isTabRoot('/sales/invoices/12', ws)).toBe(false)
  })
})

test('each office role gets its own menu (legacy RBAC), operators none', async () => {
  const { visibleGroups: vg, canOpen } = await import('./nav')
  const ids = (role: string) => vg(role).flatMap((g) => g.items.flatMap((e) => e.tabs?.map((t) => t.id) ?? [e.id]))
  expect(ids('finance')).toEqual(expect.arrayContaining(['invoices', 'receivables', 'vat', 'payroll', 'dashboard']))
  expect(ids('finance')).not.toContain('workOrders')
  expect(ids('chef_atelier')).toEqual(expect.arrayContaining(['workOrders', 'planning', 'machines']))
  expect(ids('chef_atelier')).not.toContain('invoices')
  expect(ids('warehouse_manager')).toEqual(expect.arrayContaining(['receipts', 'inventory', 'suppliers']))
  expect(ids('operator')).toEqual([])
  expect(ids('manager')).not.toContain('users')
  expect(canOpen('/sales/invoices/12', 'CHEF_ATELIER')).toBe(false)
  expect(canOpen('/sales/invoices/12', 'FINANCE')).toBe(true)
})
