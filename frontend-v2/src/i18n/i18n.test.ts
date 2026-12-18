import fr from './fr.json'
import en from './en.json'
import ar from './ar.json'
import i18n, { setLang } from './index'

test('fr and en catalogs have identical keys', () => {
  expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort())
})
test('ar catalog has the same keys and placeholders as fr', () => {
  expect(Object.keys(ar).sort()).toEqual(Object.keys(fr).sort())
  const ph = (v: string) => [...new Set([...v.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))].sort()
  const frMap = fr as Record<string, string>
  const bad = Object.entries(ar as Record<string, string>).filter(([k, v]) => {
    const a = ph(frMap[k]), b = ph(v)
    // a singular form may spell out "one" instead of {{count}}
    if (k.endsWith('_one')) return b.some((x) => !a.includes(x)) || a.filter((x) => x !== 'count').some((x) => !b.includes(x))
    return a.join() !== b.join()
  }).map(([k]) => k)
  expect(bad).toEqual([])
  // "(s)" is resolved for French and English only
  expect(Object.entries(ar).filter(([, v]) => /\((s|es|x)\)/.test(v)).map(([k]) => k)).toEqual([])
})
test('Arabic switches the page to right-to-left', () => {
  setLang('ar')
  expect(i18n.t('nav.sales')).toBe('المبيعات')
  expect(document.documentElement.dir).toBe('rtl')
  expect(document.documentElement.lang).toBe('ar')
  expect(i18n.t('np.created', { count: 3 })).toContain('3')
  setLang('fr')
  expect(document.documentElement.dir).toBe('ltr')
})
test('no empty translations', () => {
  for (const c of [fr, en, ar]) for (const v of Object.values(c)) expect(v.trim()).not.toBe('')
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
