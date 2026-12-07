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

import { fmtDate } from './format'
test('fmtDate keeps naive business times and converts zoned ones to Tunis time', () => {
  expect(fmtDate('2026-12-07')).toBe('07/12/2026')
  expect(fmtDate('2026-12-07T10:05:00', true)).toBe('07/12/2026 10:05')
  expect(fmtDate('2026-12-07T01:57:58.157370+00:00', true)).toBe('07/12/2026 02:57')
  expect(fmtDate('2026-12-31T23:30:00Z', true)).toBe('01/01/2027 00:30') // the date rolls over too
  expect(fmtDate('2026-12-31T23:30:00Z')).toBe('01/01/2027')
  expect(fmtDate('n/a')).toBe('n/a')
})
