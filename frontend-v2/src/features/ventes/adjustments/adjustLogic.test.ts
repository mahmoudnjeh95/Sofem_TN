import { amountOk, motifOk, r3, retenueAmount, retenueBase } from './adjustLogic'

test('withholding = r3((TTC - timbre) * taux / 100), half up, stamp excluded', () => {
  expect(retenueAmount(1191, 1, 1)).toBe(11.9) // base 1190
  expect(retenueAmount(2380.5, 1, 1.5)).toBe(35.693) // 2379.5 * 1.5% = 35.6925 -> half up
  expect(retenueAmount(301.475, 1, 1)).toBe(3.005) // 300.475 * 1% = 3.00475 -> 3.005
  expect(retenueAmount(1000.001, 0, 1)).toBe(10) // 10.00001 -> 10.000
  expect(retenueAmount(1000.05, 0, 1)).toBe(10.001) // 10.0005 -> half up
  expect(retenueBase(301.475, 1)).toBe(300.475)
  expect(retenueAmount(0.5, 1, 5)).toBe(0)
})
test('r3 and amount rules mirror the API', () => {
  expect(r3(1.0005)).toBe(1.001)
  expect(r3(2.3454)).toBe(2.345)
  expect(amountOk(10, 10)).toBe(true)
  expect(amountOk(10.0004, 10)).toBe(true)
  expect(amountOk(10.001, 10)).toBe(false)
  expect(amountOk(0, 10)).toBe(false)
  expect(motifOk('ab')).toBe(false)
  expect(motifOk(' abc ')).toBe(true)
})
