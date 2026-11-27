import fr from '../i18n/fr.json'
import en from '../i18n/en.json'
import { NAV, allItems, visibleGroups } from './nav'

test('item paths and ids are unique', () => {
  const items = allItems()
  expect(new Set(items.map((i) => i.path)).size).toBe(items.length)
  expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
})
test('every label key exists in fr and en', () => {
  for (const g of NAV) {
    expect(fr).toHaveProperty([g.labelKey]); expect(en).toHaveProperty([g.labelKey])
    for (const i of g.items) { expect(fr).toHaveProperty([i.labelKey]); expect(en).toHaveProperty([i.labelKey]) }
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
