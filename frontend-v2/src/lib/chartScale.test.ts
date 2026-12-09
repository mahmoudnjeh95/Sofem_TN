import { compactMoney, moneyAxis, niceTicks } from './chartScale'

test('ticks are round steps from 0 to the first round value above the maximum', () => {
  expect(niceTicks(333_684)).toEqual([0, 100_000, 200_000, 300_000, 400_000])
  expect(niceTicks(360_000)).toEqual([0, 100_000, 200_000, 300_000, 400_000])
  expect(niceTicks(1_000)).toEqual([0, 250, 500, 750, 1_000])
  expect(niceTicks(48)).toEqual([0, 20, 40, 60])
  expect(niceTicks(0)).toEqual([0])
  expect(niceTicks(Number.NaN)).toEqual([0])
})

test('amounts on an axis are short and say TND', () => {
  expect(compactMoney(300_000, 'fr').replace(/\s/g, ' ')).toBe('300 k TND')
  expect(compactMoney(1_500_000, 'fr').replace(/\s/g, ' ')).toBe('1,5 M TND')
  expect(compactMoney(300_000, 'en')).toMatch(/^300k TND$/i)
})

test('a money axis starts at 0 and ends on a round value; negative data keeps the automatic ticks', () => {
  const a = moneyAxis([120_000, 333_684, 0], 'fr')
  expect(a.ticks).toEqual([0, 100_000, 200_000, 300_000, 400_000])
  expect(a.domain).toEqual([0, 400_000])
  expect(a.tickFormatter(0)).toBe('0')
  const b = moneyAxis([-5_000, 20_000], 'fr')
  expect(b).not.toHaveProperty('ticks')
  expect(moneyAxis([0, 0], 'fr')).not.toHaveProperty('ticks')
})
