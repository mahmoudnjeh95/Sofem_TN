import { addDays, isoToday } from './dates'

test('addDays crosses month and year boundaries', () => {
  expect(addDays('2026-11-27', 30)).toBe('2026-12-27')
  expect(addDays('2026-12-15', 30)).toBe('2027-01-14')
  expect(addDays('2024-02-15', 15)).toBe('2024-03-01')
})
test('addDays is not shifted by the local timezone (DST safe)', () => {
  expect(addDays('2026-03-28', 1)).toBe('2026-03-29')
  expect(addDays('2026-10-24', 2)).toBe('2026-10-26')
})
test('addDays rejects invalid input by returning an empty string', () => {
  expect(addDays('', 30)).toBe('')
  expect(addDays('nope', 30)).toBe('')
})
test('isoToday is a local YYYY-MM-DD date', () => {
  expect(isoToday()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
})
