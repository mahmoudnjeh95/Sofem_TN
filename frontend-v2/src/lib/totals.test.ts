import { computeDocTotals, computeTotals, r3, ratesFromSettings } from './totals'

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

describe('computeDocTotals (same engine as the server)', () => {
  test('rounds half-up on the decimal value: 12.5 × 176.463 = 2 205.788', () => {
    expect(r3(12.5 * 176.463)).toBe(2205.788)
    expect(r3(2.5 * 333.335)).toBe(833.338)
  })
  test('each line keeps its VAT rate and FODEC flag; FODEC and VAT per rate', () => {
    const t = computeDocTotals([
      { ht: 3703.701, taux_tva: null, soumis_fodec: true },
      { ht: 699.993, taux_tva: 7, soumis_fodec: true },
      { ht: 833.338, taux_tva: 13, soumis_fodec: false },
      { ht: 120, soumis_fodec: false },
    ], R)
    expect(t.fodec).toBe(44.037)
    expect(t.recap.map((g) => g.taux)).toEqual([7, 13, 19])
    expect(t.tva).toBe(r3(r3((3823.701 + 37.037) * 0.19) + r3(706.993 * 0.07) + r3(833.338 * 0.13)))
  })
  test('export customer: no VAT, no FODEC, no stamp', () => {
    expect(computeDocTotals([{ ht: 1000, soumis_fodec: true }], R, { regime_tva: 'EXPORT' })).toMatchObject({ fodec: 0, tva: 0, timbre: 0, ttc: 1000 })
  })
  test("the customer's own rate wins over the product's", () => {
    expect(computeDocTotals([{ ht: 100, taux_tva: 7, soumis_fodec: false }], R, { tva_defaut: 13 }).tva).toBe(13)
  })
})
