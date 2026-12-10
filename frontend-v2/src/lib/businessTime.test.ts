import { businessTimeMs, fmtTime } from './format'

describe('business time (server timestamps are Tunis time, UTC+1)', () => {
  test('a naive timestamp is read as Tunis time, whatever the browser time zone', () => {
    expect(businessTimeMs('2026-12-10T18:14:10')).toBe(Date.UTC(2026, 11, 10, 17, 14, 10))
    expect(businessTimeMs('2026-12-10 18:14:10.628')).toBe(Date.UTC(2026, 11, 10, 17, 14, 10, 628))
  })
  test('a timestamp with a zone is kept as is', () => {
    expect(businessTimeMs('2026-12-10T17:14:10Z')).toBe(Date.UTC(2026, 11, 10, 17, 14, 10))
    expect(businessTimeMs('2026-12-10T18:14:10+01:00')).toBe(Date.UTC(2026, 11, 10, 17, 14, 10))
  })
  test('empty gives NaN / empty text', () => {
    expect(businessTimeMs(null)).toBeNaN()
    expect(fmtTime('')).toBe('')
  })
  test('clock time shown in Tunis time', () => {
    expect(fmtTime('2026-12-10T18:14:10.628305')).toBe('18:14')
    expect(fmtTime('2026-12-10T17:14:00Z')).toBe('18:14')
  })
})
