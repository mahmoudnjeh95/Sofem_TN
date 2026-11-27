import { computeTotals, ratesFromSettings } from './totals'

const R = { tva: 19, fodec: 1, timbre: 1 }

test('matches the server formula: TVA on HT+FODEC, plus timbre', () => {
  expect(computeTotals(100, R)).toEqual({ ht: 100, fodec: 1, tva: 19.19, timbre: 1, ttc: 121.19 })
})
test('zero lines still bills the timbre', () => {
  expect(computeTotals(0, R).ttc).toBe(1)
})
test('rounds every component to 3 decimals like the server', () => {
  const t = computeTotals(33.333, R)
  expect(t.fodec).toBe(0.333)
  expect(t.tva).toBe(6.397)
  expect(t.ttc).toBe(41.063)
})
test('reduced VAT rate and no FODEC', () => {
  expect(computeTotals(200, { tva: 7, fodec: 0, timbre: 0 }).ttc).toBe(214)
})
describe('ratesFromSettings', () => {
  test('reads string values from /api/settings/flat', () => {
    expect(ratesFromSettings({ tva_rate: '13', fodec_rate: '1', timbre_montant: '1.5' })).toEqual({ tva: 13, fodec: 1, timbre: 1.5 })
  })
  test('falls back to the legacy tva_pourcentage key', () => {
    expect(ratesFromSettings({ tva_pourcentage: 7 }).tva).toBe(7)
  })
  test('defaults to 19 / 1 / 1.0 when missing or invalid', () => {
    expect(ratesFromSettings({})).toEqual({ tva: 19, fodec: 1, timbre: 1 })
    expect(ratesFromSettings({ tva_rate: 'abc' }).tva).toBe(19)
  })
})
