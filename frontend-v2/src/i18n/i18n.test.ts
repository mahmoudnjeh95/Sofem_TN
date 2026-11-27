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
