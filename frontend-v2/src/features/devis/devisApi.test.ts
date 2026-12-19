import { creditWarning } from './devisApi'

const sit = (plafond: number | null, total: number) => ({ plafond_credit: plafond, encours: { total }, depasse: false })

test('credit warning only when outstanding + this document goes over a set limit', () => {
  expect(creditWarning(undefined, 100)).toBeNull()
  expect(creditWarning(sit(null, 9999), 100)).toBeNull()
  expect(creditWarning(sit(0, 9999), 100)).toBeNull()
  expect(creditWarning(sit(1000, 800), 200)).toBeNull()       // exactly at the limit is fine
  expect(creditWarning(sit(1000, 800), 200.5)).toEqual({ encours: 800, plafond: 1000, apres: 1000.5 })
  expect(creditWarning(sit(1000, 1200), 0)).toEqual({ encours: 1200, plafond: 1000, apres: 1200 })
})
