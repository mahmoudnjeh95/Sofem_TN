import fr from './fr.json'
import en from './en.json'
import i18n, { setLang } from './index'

test('fr and en catalogs have identical keys', () => {
  expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort())
})
test('no empty translations', () => {
  for (const c of [fr, en]) for (const v of Object.values(c)) expect(v.trim()).not.toBe('')
})
test('setLang switches language and persists', () => {
  setLang('en')
  expect(i18n.t('nav.sales')).toBe('Sales')
  expect(localStorage.getItem('sofem-lang')).toBe('en')
  setLang('fr')
  expect(i18n.t('nav.sales')).toBe('Ventes')
})
test('every literal key passed to t() exists in the catalog', () => {
  const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const keys = new Set(Object.keys(fr))
  const plural = new Set([...keys].filter((k) => /_(one|other|zero)$/.test(k)).map((k) => k.replace(/_(one|other|zero)$/, '')))
  const missing: string[] = []
  for (const [file, src] of Object.entries(sources)) {
    for (const m of src.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) if (!keys.has(m[1]) && !plural.has(m[1])) missing.push(`${m[1]} (${file})`)
  }
  expect(Object.keys(sources).length).toBeGreaterThan(100)
  expect(missing).toEqual([])
})
